The backend is written with [Effect](https://effect.website). Three things make that worthwhile here: every endpoint lists the errors it can answer with, services such as the database are created once and shared, and input is checked against a schema before your code sees it.

Effect's HTTP API modules may change in a minor release. That is why `effect` is installed at an exact version. Upgrade it on purpose, and run the type check when you do.

```bash
bun add @vercel/functions@^4.0.4
```

## Define the API

One file describes every path, input, output and error. The browser uses its types, and never its values. A value import would add Effect to the browser bundle.

A write returns the id of its database transaction. The next recipe uses it to recognize the change when it comes back over Realtime.

```ts title=shared/api.ts
import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

// The API definition. Browser code may import types from this file, never
// values: a value import would pull Effect into the browser bundle.

const message = { message: Schema.String };

export class Forbidden extends Schema.TaggedError<Forbidden>()(
  "Forbidden",
  message,
  { httpApiStatus: 403 },
) {}
export class NotFound extends Schema.TaggedError<NotFound>()(
  "NotFound",
  message,
  { httpApiStatus: 404 },
) {}
export class Invalid extends Schema.TaggedError<Invalid>()("Invalid", message, {
  httpApiStatus: 422,
}) {}
export class LimitReached extends Schema.TaggedError<LimitReached>()(
  "LimitReached",
  message,
  { httpApiStatus: 429 },
) {}
export class Unavailable extends Schema.TaggedError<Unavailable>()(
  "Unavailable",
  message,
  { httpApiStatus: 503 },
) {}

const error = [
  Forbidden,
  NotFound,
  Invalid,
  LimitReached,
  Unavailable,
] as const;

const Id = Schema.String.check(Schema.isUUID());
const text = (max: number) =>
  Schema.Trimmed.check(Schema.isMinLength(1), Schema.isMaxLength(max));

/** What every write returns. `null` when no row changed. */
export const Written = Schema.Struct({ txid: Schema.NullOr(Schema.String) });
export type Written = typeof Written.Type;

// Workspaces

export const NewWorkspace = Schema.Struct({ id: Id, name: text(60) });
export type NewWorkspace = typeof NewWorkspace.Type;

const workspaces = HttpApiGroup.make("workspaces")
  .add(
    HttpApiEndpoint.post("create", "/workspaces", {
      payload: NewWorkspace,
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.patch("rename", "/workspaces/:id", {
      params: { id: Id },
      payload: Schema.Struct({ name: text(60) }),
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.delete("remove", "/workspaces/:id", {
      params: { id: Id },
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.post("invite", "/workspaces/:id/invites", {
      params: { id: Id },
      success: Schema.Struct({ id: Schema.String }),
      error,
    }),
  )
  .add(
    HttpApiEndpoint.post("join", "/invites/:id", {
      params: { id: Id },
      success: Schema.Struct({ workspace_id: Schema.String }),
      error,
    }),
  )
  .add(
    HttpApiEndpoint.delete("removeMember", "/workspaces/:id/members/:user_id", {
      params: { id: Id, user_id: Schema.String },
      success: Written,
      error,
    }),
  );

export const Api = HttpApi.make("app").add(workspaces).prefix("/api");
```

## Add the database service

`read` runs a query. `write` runs a transaction, and rolls it back when your code throws one of the API's errors. Everything unexpected is logged, and the caller gets `Unavailable`. That includes a connection that drops during a transaction. The server keeps running, and the pool discards the broken connection.

```ts title=server/db/index.ts
import { attachDatabasePool } from "@vercel/functions";
import { DrizzleQueryError, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Config, Context, Effect, Layer, Redacted } from "effect";
import { DatabaseError, Pool } from "pg";

import {
  Forbidden,
  Invalid,
  LimitReached,
  NotFound,
  Unavailable,
} from "@/shared/api";

export type Db = NodePgDatabase;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Thrown inside a transaction to roll it back and answer the caller.
type Rejection = Forbidden | Invalid | LimitReached | NotFound;

/** The id a live query reports once it contains this write. */
export const txid = sql<string>`pg_current_xact_id()::text`;

export class Database extends Context.Service<
  Database,
  {
    readonly read: <A>(
      run: (db: Db) => Promise<A>,
    ) => Effect.Effect<A, Unavailable>;
    readonly write: <A>(
      run: (tx: Tx) => Promise<A>,
    ) => Effect.Effect<A, Unavailable | Rejection>;
  }
>()("app/Database", {
  make: Effect.gen(function* () {
    const url = new URL(Redacted.value(yield* Config.Redacted("DATABASE_URL")));
    // What pg already does for `require`, spelled out so it stops warning.
    url.searchParams.set("sslmode", "verify-full");

    const pool = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const pool = new Pool({ connectionString: url.toString(), max: 5 });
        // Neon closes idle connections when a compute suspends.
        pool.on("error", (error) => console.warn("Idle connection", error));
        // `pg` doesn't tell the pool about a connection in use, and Node exits on
        // an error that nobody handles. The transaction fails on its own.
        pool.on("connect", (client) => client.on("error", () => {}));
        attachDatabasePool(pool);
        return pool;
      }),
      (pool) => Effect.promise(() => pool.end()),
    );
    const db = drizzle(pool);

    // Drizzle 0.45 never gives a connection back to the pool when `begin` fails.
    const transaction = async <A>(run: (tx: Tx) => Promise<A>) => {
      const client = await pool.connect();
      try {
        const result = await drizzle(client).transaction(run);
        client.release();
        return result;
      } catch (error) {
        // A refused write was rolled back. After any other error, close the
        // connection: it can be broken, or still in the transaction.
        client.release(!isRejection(error));
        throw error;
      }
    };

    const unavailable = (cause: unknown) =>
      Effect.logError("Database call failed", describe(cause)).pipe(
        Effect.andThen(
          Effect.fail(new Unavailable({ message: "Please try again." })),
        ),
      );

    return {
      read: (run) =>
        Effect.tryPromise({ try: () => run(db), catch: (cause) => cause }).pipe(
          Effect.catch(unavailable),
          Effect.withSpan("database.read"),
        ),
      write: (run) =>
        Effect.tryPromise({
          try: () => transaction(run),
          catch: (cause) => cause,
        }).pipe(
          Effect.catch(
            (cause): Effect.Effect<never, Unavailable | Rejection> =>
              isRejection(cause)
                ? Effect.fail(cause)
                : isDuplicate(cause)
                  ? Effect.fail(
                      new Invalid({ message: "That already exists." }),
                    )
                  : unavailable(cause),
          ),
          Effect.withSpan("database.write"),
        ),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}

const postgresError = (cause: unknown) =>
  cause instanceof DrizzleQueryError ? cause.cause : cause;

// The full errors contain query parameters, such as emails and invite ids.
const describe = (cause: unknown) => {
  const error = postgresError(cause);
  if (!(error instanceof DatabaseError)) return error;
  const { code, table, constraint, routine } = error;
  return { code, table, constraint, routine };
};

const isDuplicate = (cause: unknown) => {
  const error = postgresError(cause);
  return error instanceof DatabaseError && error.code === "23505";
};

const isRejection = (cause: unknown): cause is Rejection =>
  cause instanceof NotFound ||
  cause instanceof Forbidden ||
  cause instanceof LimitReached ||
  cause instanceof Invalid;
```

## Write the access rules

Two functions decide who may do what. Every write calls one of them inside its own transaction.

```ts title=server/access.ts
import { and, eq } from "drizzle-orm";

import { Forbidden, NotFound } from "@/shared/api";
import type { Tx } from "./db";
import { members } from "./db/schema";

// Row-level security stays off, because Realtime rejects tables that use it.
// Every write calls one of these first, in the same transaction.

/** The caller's role. Outsiders get "not found", so ids reveal nothing. */
export async function requireMember(
  tx: Tx,
  workspaceId: string,
  userId: string,
) {
  const [member] = await tx
    .select({ role: members.role })
    .from(members)
    .where(
      and(eq(members.workspace_id, workspaceId), eq(members.user_id, userId)),
    )
    // Holds off a concurrent removal until this write commits.
    .for("share");
  if (!member) throw new NotFound({ message: "Workspace not found." });
  return member.role;
}

export async function requireOwner(
  tx: Tx,
  workspaceId: string,
  userId: string,
) {
  if ((await requireMember(tx, workspaceId, userId)) !== "owner") {
    throw new Forbidden({ message: "Only the workspace owner can do that." });
  }
}
```

## Handle workspaces

Whoever creates a workspace owns it. Others join through an invite link that works for seven days. When the owner removes someone, the open links are deleted too, because that person may still have one.

```ts title=server/workspaces.ts
import { and, eq, gt, ne } from "drizzle-orm";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api, Invalid, NotFound } from "@/shared/api";
import { requireMember, requireOwner } from "./access";
import { CurrentUser } from "./auth";
import { Database, txid } from "./db";
import { invites, members, tasks, workspaces } from "./db/schema";

const INVITE_DAYS = 7;

export const WorkspacesApi = HttpApiBuilder.group(
  Api,
  "workspaces",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;

    return handlers
      .handle(
        "create",
        Effect.fn("workspaces.create")(function* ({ payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await tx.insert(workspaces).values(payload);
            const [row] = await tx
              .insert(members)
              .values({
                workspace_id: payload.id,
                user_id: user.id,
                role: "owner",
                name: user.name,
                email: user.email,
              })
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      )
      .handle(
        "rename",
        Effect.fn("workspaces.rename")(function* ({ params, payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await requireOwner(tx, params.id, user.id);
            const [row] = await tx
              .update(workspaces)
              .set({ name: payload.name })
              .where(eq(workspaces.id, params.id))
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      )
      .handle(
        "remove",
        Effect.fn("workspaces.remove")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await requireOwner(tx, params.id, user.id);
            const [row] = await tx
              .delete(workspaces)
              .where(eq(workspaces.id, params.id))
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      )
      .handle(
        "invite",
        Effect.fn("workspaces.invite")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await requireOwner(tx, params.id, user.id);
            const expires_at = new Date();
            expires_at.setDate(expires_at.getDate() + INVITE_DAYS);
            const [invite] = await tx
              .insert(invites)
              .values({ workspace_id: params.id, expires_at })
              .returning({ id: invites.id });
            if (!invite) throw new Error("The insert returned no row.");
            return invite;
          });
        }),
      )
      .handle(
        "join",
        Effect.fn("workspaces.join")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            const [invite] = await tx
              .select({ workspace_id: invites.workspace_id })
              .from(invites)
              .where(
                and(
                  eq(invites.id, params.id),
                  gt(invites.expires_at, new Date()),
                ),
              )
              // Waits for a removal that is about to delete this link.
              .for("share");
            if (!invite) {
              throw new NotFound({ message: "This invite has expired." });
            }
            await tx
              .insert(members)
              .values({
                workspace_id: invite.workspace_id,
                user_id: user.id,
                role: "member",
                name: user.name,
                email: user.email,
              })
              .onConflictDoNothing();
            return invite;
          });
        }),
      )
      .handle(
        "removeMember",
        Effect.fn("workspaces.remove_member")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            // Members may leave. Only the owner may remove someone else.
            if (params.user_id === user.id) {
              await requireMember(tx, params.id, user.id);
            } else {
              await requireOwner(tx, params.id, user.id);
              // They may still have a link, and could use it to come back.
              await tx
                .delete(invites)
                .where(eq(invites.workspace_id, params.id));
            }
            await tx
              .update(tasks)
              .set({ assignee_id: null })
              .where(
                and(
                  eq(tasks.workspace_id, params.id),
                  eq(tasks.assignee_id, params.user_id),
                ),
              );
            const [row] = await tx
              .delete(members)
              .where(
                and(
                  eq(members.workspace_id, params.id),
                  eq(members.user_id, params.user_id),
                  ne(members.role, "owner"),
                ),
              )
              .returning({ txid });
            if (!row) {
              throw new Invalid({ message: "The owner can't be removed." });
            }
            return row;
          });
        }),
      );
  }),
);
```

## Mount it in Next.js

```ts title=server/api.ts
import "server-only";

import { Context, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "@/shared/api";
import { CurrentUser } from "./auth";
import { Database } from "./db";
import { WorkspacesApi } from "./workspaces";

/** Runs effects for Server Components. Layers build on first use. */
export const runtime = ManagedRuntime.make(Database.layer);

const web = HttpRouter.toWebHandler(
  HttpApiBuilder.layer(Api).pipe(
    Layer.provide(WorkspacesApi),
    Layer.provide(Database.layer),
    Layer.provide(HttpServer.layerServices),
  ),
  // Shares one connection pool with `runtime`.
  { memoMap: runtime.memoMap },
);

export const handleApi = (request: Request, user: CurrentUser["Service"]) =>
  web.handler(request, Context.make(CurrentUser, user));
```

Next.js work happens in the route: it reads the session, and compares it with the `x-user-id` header. Each page sends the user it was loaded for. When someone signs in as another user in a second tab, the first tab still shows the old account, and this check stops it from writing into the new one. Other websites can't send the header, so it also blocks cross-site requests.

```ts title=app/api/[...path]/route.ts
import { handleApi } from "@/server/api";
import { getUser } from "@/server/auth";

// Next.js work happens here and everything else in Effect. `getUser` throws to
// tell Next.js that a page is dynamic, and an Effect would catch that.
async function handler(request: Request) {
  const user = await getUser();
  // Each page sends the user it was rendered for. If another tab signed in as
  // someone else, this page's changes must not land in that account. Links
  // can't send the header, so GET routes only read.
  const stale =
    request.method !== "GET" && request.headers.get("x-user-id") !== user?.id;
  if (!user || stale) {
    return Response.json({ message: "Please sign in." }, { status: 401 });
  }
  return handleApi(request, user);
}

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST };
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

A request without a session is refused:

```bash
curl -i -X POST http://localhost:3000/api/workspaces
# HTTP/1.1 401 Unauthorized
# {"message":"Please sign in."}
```

To see it work, sign in at <http://localhost:3000> and run this in the browser console. Use your own user id, which `/api/auth/get-session` returns:

```js
const { user } = await (await fetch("/api/auth/get-session")).json();
const response = await fetch("/api/workspaces", {
  method: "POST",
  headers: { "content-type": "application/json", "x-user-id": user.id },
  body: JSON.stringify({ id: crypto.randomUUID(), name: "Test" }),
});
await response.json(); // { txid: "1234" }
```

Run it again with `"x-user-id": "someone-else"`, and the answer is 401. A name of only spaces answers 400, because it breaks the schema.
