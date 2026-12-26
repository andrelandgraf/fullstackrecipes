Components don't fetch. They read and write [TanStack DB](https://tanstack.com/db) collections, which hold rows in the browser and show a change before the server confirms it. [Neon Realtime](https://neon.com/docs/realtime/overview) keeps the rows current: the server signs a SQL query, the browser subscribes to it, and every committed change arrives on its own.

Realtime is in beta. [Without Realtime](#without-realtime) shows the same collection on top of an API route.

## Turn it on

```ts title=neon.ts
import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  preview: {
    // Each branch has its own list of addresses that may connect. Set it with
    // `neon realtime enable --allowed-origin`. A deploy keeps it.
    realtime: true,
  },
});
```

```bash
neon deploy
bun add @neon/realtime@^0.3.0 @neon/realtime-drizzle@^0.3.0 @neon/realtime-tanstack@^0.4.0 @tanstack/react-db@1.0.0-rc.1.10
```

A new project accepts connections from any address. [The deploy recipe](/recipes/testing#deploy-to-vercel) limits production to the address of your app.

TanStack DB is at its 1.0 release candidate, which is the version the Realtime package supports.

## Sign live queries

A signed query is a pass to one user's data. It lasts about a minute, and the browser asks for a new one before it runs out. The browser can't change what is in it.

Every query joins the user's own `members` row. That join is the access rule: delete the row, and the results disappear from an open page too.

```ts title=server/realtime.ts
import { createRealtime, type SealedLiveQuery } from "@neon/realtime/server";
import { drizzleAdapter } from "@neon/realtime-drizzle";
import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Config, Context, Effect, Layer, Redacted } from "effect";

import { type LiveQuery, Unavailable } from "@/shared/api";
import { Database, type Db } from "./db";
import { members, tasks, workspaces } from "./db/schema";

// Every live query joins the signed-in user's own membership row. That join is
// the access rule: remove the row and the results disappear.
const me = alias(members, "me");

const workspacesQuery = (db: Db, userId: string) =>
  db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      role: me.role,
      created_at: workspaces.created_at,
    })
    .from(workspaces)
    .innerJoin(me, eq(me.workspace_id, workspaces.id))
    .where(eq(me.user_id, userId));

const membersQuery = (db: Db, userId: string, workspaceId: string) =>
  db
    .select({
      workspace_id: members.workspace_id,
      user_id: members.user_id,
      role: members.role,
      name: members.name,
      email: members.email,
    })
    .from(members)
    .innerJoin(me, eq(me.workspace_id, members.workspace_id))
    .where(and(eq(me.user_id, userId), eq(members.workspace_id, workspaceId)));

export const tasksQuery = (db: Db, userId: string, workspaceId: string) =>
  db
    .select({
      id: tasks.id,
      workspace_id: tasks.workspace_id,
      title: tasks.title,
      status: tasks.status,
      assignee_id: tasks.assignee_id,
      due_on: tasks.due_on,
      created_at: tasks.created_at,
    })
    .from(tasks)
    .innerJoin(me, eq(me.workspace_id, tasks.workspace_id))
    .where(and(eq(me.user_id, userId), eq(tasks.workspace_id, workspaceId)));

type Row<Q extends (...args: never[]) => PromiseLike<unknown[]>> = Awaited<
  ReturnType<Q>
>[number];
export type Workspace = Row<typeof workspacesQuery>;
export type Member = Row<typeof membersQuery>;
export type Task = Row<typeof tasksQuery>;

type Query<Row> = PromiseLike<Row[]> & {
  readonly _: { readonly result: Row[] };
  toSQL(): { readonly sql: string; readonly params: unknown[] };
};

/** The rows to render first, and the query that keeps them live. */
export type Live<Row> = {
  readonly rows: Row[];
  readonly query: SealedLiveQuery<Row>;
};
export type Board = {
  readonly members: Live<Member>;
  readonly tasks: Live<Task>;
};

export class Realtime extends Context.Service<
  Realtime,
  {
    readonly url: string;
    readonly loadWorkspaces: (
      userId: string,
    ) => Effect.Effect<Live<Workspace>, Unavailable>;
    readonly loadBoard: (
      userId: string,
      workspaceId: string,
    ) => Effect.Effect<Board, Unavailable>;
    /** Signs a live query for one user again, before the last one expires. */
    readonly seal: (
      userId: string,
      live: LiveQuery,
    ) => Effect.Effect<SealedLiveQuery<object>, Unavailable>;
  }
>()("app/Realtime", {
  make: Effect.gen(function* () {
    const database = yield* Database;
    const databaseUrl = yield* Config.Redacted("DATABASE_URL");
    const secret = yield* Config.Redacted("NEON_REALTIME_SECRET");
    const url = yield* Config.String("NEON_REALTIME_URL");
    const realtime = createRealtime({
      secret: Redacted.value(secret),
      db: new URL(Redacted.value(databaseUrl)).pathname.slice(1),
      adapter: drizzleAdapter(),
    });

    // Reads the rows, and signs the same query so the browser can follow it.
    const load = async <Row>(query: Query<Row>): Promise<Live<Row>> => {
      const [rows, sealed] = await Promise.all([
        query,
        realtime.seal({ query }),
      ]);
      return { rows, query: sealed };
    };

    return {
      url,
      loadWorkspaces: (userId) =>
        database
          .read((db) => load(workspacesQuery(db, userId)))
          .pipe(Effect.withSpan("realtime.load_workspaces")),
      loadBoard: (userId, workspaceId) =>
        database
          .read(async (db) => {
            const [members, tasks] = await Promise.all([
              load(membersQuery(db, userId, workspaceId)),
              load(tasksQuery(db, userId, workspaceId)),
            ]);
            return { members, tasks };
          })
          .pipe(Effect.withSpan("realtime.load_board")),
      seal: (userId, live) =>
        database
          .read(async (db): Promise<SealedLiveQuery<object>> => {
            switch (live.collection) {
              case "workspaces":
                return realtime.seal({ query: workspacesQuery(db, userId) });
              case "members":
                return realtime.seal({
                  query: membersQuery(db, userId, live.workspace_id),
                });
              case "tasks":
                return realtime.seal({
                  query: tasksQuery(db, userId, live.workspace_id),
                });
            }
          })
          .pipe(Effect.withSpan("realtime.seal")),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}
```

```ts title=server/live.ts
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "@/shared/api";
import { CurrentUser } from "./auth";
import { Realtime } from "./realtime";

export const LiveApi = HttpApiBuilder.group(
  Api,
  "live",
  Effect.fnUntraced(function* (handlers) {
    const realtime = yield* Realtime;
    return handlers.handle(
      "seal",
      Effect.fn("live.seal")(function* ({ payload }) {
        const user = yield* CurrentUser;
        return yield* realtime.seal(user.id, payload);
      }),
    );
  }),
);
```

## Handle tasks

TanStack DB can send several changes in one transaction. The API runs them in one database transaction, so either all of them happen or none.

```ts title=server/tasks.ts
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api, Invalid, NotFound } from "@/shared/api";
import { requireMember } from "./access";
import { CurrentUser } from "./auth";
import { Database, type Tx, txid } from "./db";
import { members, tasks } from "./db/schema";

// One request carries every change of one client transaction, and runs in one
// database transaction, so a batch either happens or doesn't.
export const TasksApi = HttpApiBuilder.group(
  Api,
  "tasks",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;

    return handlers
      .handle(
        "create",
        Effect.fn("tasks.create")(function* ({ payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            for (const id of new Set(
              payload.tasks.map((t) => t.workspace_id),
            )) {
              await requireMember(tx, id, user.id);
            }
            for (const task of payload.tasks) await requireAssignee(tx, task);
            const [row] = await tx
              .insert(tasks)
              .values(
                payload.tasks.map((task) => ({
                  ...task,
                  completed_at: task.status === "done" ? sql`now()` : null,
                })),
              )
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      )
      .handle(
        "update",
        Effect.fn("tasks.update")(function* ({ payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            const found = await requireTasks(
              tx,
              payload.updates.map(({ id }) => id),
              user.id,
            );
            let written: string | null = null;
            for (const { id, changes } of payload.updates) {
              if (Object.keys(changes).length === 0) continue;
              await requireAssignee(tx, {
                workspace_id: found.get(id) ?? "",
                assignee_id: changes.assignee_id ?? null,
              });
              const [row] = await tx
                .update(tasks)
                .set({
                  ...changes,
                  ...(changes.status && {
                    completed_at:
                      changes.status === "done"
                        ? sql`coalesce(${tasks.completed_at}, now())`
                        : null,
                  }),
                })
                .where(eq(tasks.id, id))
                .returning({ txid });
              written = row?.txid ?? written;
            }
            return { txid: written };
          });
        }),
      )
      .handle(
        "remove",
        Effect.fn("tasks.remove")(function* ({ payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await requireTasks(tx, payload.ids, user.id);
            const [row] = await tx
              .delete(tasks)
              .where(inArray(tasks.id, [...payload.ids]))
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      );
  }),
);

/** Locks the tasks and returns the workspace of each. */
async function requireTasks(tx: Tx, ids: readonly string[], userId: string) {
  const unique = [...new Set(ids)];
  const found = await tx
    .select({ id: tasks.id, workspace_id: tasks.workspace_id })
    .from(tasks)
    .innerJoin(
      members,
      and(
        eq(members.workspace_id, tasks.workspace_id),
        eq(members.user_id, userId),
      ),
    )
    .where(inArray(tasks.id, unique))
    .for("update", { of: tasks });
  if (found.length !== unique.length) {
    throw new NotFound({ message: "That task no longer exists." });
  }
  return new Map(found.map((task) => [task.id, task.workspace_id]));
}

async function requireAssignee(
  tx: Tx,
  task: { workspace_id: string; assignee_id: string | null },
) {
  if (task.assignee_id === null) return;
  const [member] = await tx
    .select({ user_id: members.user_id })
    .from(members)
    .where(
      and(
        eq(members.workspace_id, task.workspace_id),
        eq(members.user_id, task.assignee_id),
      ),
    );
  if (!member) {
    throw new Invalid({ message: "The assignee isn't in this workspace." });
  }
}
```

Add both to the API definition and the server:

```diff title=shared/api.ts
-import { Schema } from "effect";
+import { Schema, Struct } from "effect";
 import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

@@
 const text = (max: number) =>
   Schema.Trimmed.check(Schema.isMinLength(1), Schema.isMaxLength(max));
+const batch = <S extends Schema.Top>(item: S) =>
+  Schema.Array(item).check(Schema.isMinLength(1), Schema.isMaxLength(100));
+const Day = Schema.String.check(
+  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
+  // Turns February 31 into March, so it no longer matches.
+  Schema.makeFilter((day) => {
+    const date = new Date(`${day}T00:00:00Z`);
+    return (
+      Number.isFinite(date.getTime()) && date.toISOString().startsWith(day)
+    );
+  }),
+);

 /** What every write returns. `null` when no row changed. */
@@
 export type Written = typeof Written.Type;

+// Live queries
+
+export const LiveQuery = Schema.Union([
+  Schema.Struct({ collection: Schema.Literal("workspaces") }),
+  Schema.Struct({
+    collection: Schema.Literals(["members", "tasks"]),
+    workspace_id: Id,
+  }),
+]);
+export type LiveQuery = typeof LiveQuery.Type;
+
+const live = HttpApiGroup.make("live").add(
+  HttpApiEndpoint.post("seal", "/live", {
+    payload: LiveQuery,
+    success: Schema.Unknown,
+    error,
+  }),
+);
+
 // Workspaces

@@
   );

-export const Api = HttpApi.make("app").add(workspaces).prefix("/api");
+// Tasks
+
+const taskFields = {
+  title: text(200),
+  status: Schema.Literals(["todo", "doing", "done"]),
+  assignee_id: Schema.NullOr(Schema.String),
+  due_on: Schema.NullOr(Day),
+};
+export const NewTask = Schema.Struct({
+  id: Id,
+  workspace_id: Id,
+  ...taskFields,
+  // From the browser, so tasks keep the order they were typed in.
+  created_at: Schema.Date,
+});
+export type NewTask = typeof NewTask.Type;
+export const TaskUpdate = Schema.Struct({
+  id: Id,
+  changes: Schema.Struct(taskFields).mapFields(Struct.map(Schema.optional)),
+});
+export type TaskUpdate = typeof TaskUpdate.Type;
+
+const tasks = HttpApiGroup.make("tasks")
+  .add(
+    HttpApiEndpoint.post("create", "/tasks", {
+      payload: Schema.Struct({ tasks: batch(NewTask) }),
+      success: Written,
+      error,
+    }),
+  )
+  .add(
+    HttpApiEndpoint.patch("update", "/tasks", {
+      payload: Schema.Struct({ updates: batch(TaskUpdate) }),
+      success: Written,
+      error,
+    }),
+  )
+  .add(
+    HttpApiEndpoint.post("remove", "/tasks/delete", {
+      payload: Schema.Struct({ ids: batch(Id) }),
+      success: Written,
+      error,
+    }),
+  );
+
+export const Api = HttpApi.make("app")
+  .add(live)
+  .add(workspaces)
+  .add(tasks)
+  .prefix("/api");
```

```diff title=server/api.ts
 import { CurrentUser } from "./auth";
 import { Database } from "./db";
+import { LiveApi } from "./live";
+import { Realtime } from "./realtime";
+import { TasksApi } from "./tasks";
 import { WorkspacesApi } from "./workspaces";

+const Services = Realtime.layer.pipe(Layer.provideMerge(Database.layer));
+
+const Handlers = Layer.mergeAll(LiveApi, WorkspacesApi, TasksApi);
+
 /** Runs effects for Server Components. Layers build on first use. */
-export const runtime = ManagedRuntime.make(Database.layer);
+export const runtime = ManagedRuntime.make(Services);

 const web = HttpRouter.toWebHandler(
   HttpApiBuilder.layer(Api).pipe(
-    Layer.provide(WorkspacesApi),
-    Layer.provide(Database.layer),
+    Layer.provide(Handlers),
+    Layer.provide(Services),
     Layer.provide(HttpServer.layerServices),
   ),
```

## Create the collections

`client.ts` has what they share. `synced` waits until the live query contains the change. If that takes longer than ten seconds, the change is saved but not visible yet, and that is a different message from "couldn't save".

```ts title=collections/client.ts
import type { SealedLiveQuery } from "@neon/realtime/client";

import type { LiveQuery, Written } from "@/shared/api";

/** The database has the change, but it hasn't come back over Realtime yet. */
export class NotSyncedYetError extends Error {
  constructor(cause: unknown) {
    super("Saved. It will appear when live updates reconnect.", { cause });
  }
}

// A browser can keep a whole page in memory and bring it back with the Back
// button, including the rows of someone who has signed out. So a page hides
// when it's left, and loads again when it comes back.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    document.body.hidden = true;
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
}

let leaving = false;

/**
 * Leaves with a full page load. That drops every row, the Realtime connection
 * and any pending change of the previous user.
 */
export function leaveSession() {
  leaving = true;
  window.location.assign("/");
}

export async function api<T>(
  userId: string,
  method: "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  // Realtime retries a failed renewal every second. Stop once signed out.
  if (leaving) throw new Error("Signed out");
  const response = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", "x-user-id": userId },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) leaveSession();
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    // Input that breaks the schema is a 400 without a message.
    const fallback =
      response.status === 400 ? "That isn't valid." : "Something went wrong.";
    throw new Error(problem?.message ?? fallback);
  }
  return response.json();
}

export const renew = <Row>(userId: string, live: LiveQuery) =>
  api<SealedLiveQuery<Row>>(userId, "POST", "/live", live);

// While a handler waits, TanStack DB holds back other people's changes to the
// same collection, so keep this short.
const SYNC_TIMEOUT_MS = 10_000;

/** Keeps the optimistic change on screen until the live query contains it. */
export async function synced(
  { txid }: Written,
  collection: {
    utils: { awaitTxId: (txid: string, timeout?: number) => Promise<boolean> };
  },
) {
  if (txid === null) return;
  await collection.utils.awaitTxId(txid, SYNC_TIMEOUT_MS).catch((cause) => {
    throw new NotSyncedYetError(cause);
  });
}
```

```ts title=collections/workspaces.ts
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { realtimeCollectionOptions } from "@neon/realtime-tanstack";
import { collectionOptions } from "@tanstack/react-db";

import type { Workspace } from "@/server/realtime";
import type { NewWorkspace, Written } from "@/shared/api";
import { api, renew, synced } from "./client";

export function workspacesCollection(
  userId: string,
  query: SealedLiveQuery<Workspace>,
) {
  const id = `workspaces:${userId}`;
  return collectionOptions(id, (db) =>
    realtimeCollectionOptions({
      id,
      query,
      client: db.requireDependency<RealtimeClient>("realtime"),
      getKey: (workspace) => workspace.id,
      gcTime: 0,
      refreshQuery: () =>
        renew<Workspace>(userId, { collection: "workspaces" }),
      onInsert: async ({ transaction, collection }) => {
        for (const { modified } of transaction.mutations) {
          const body: NewWorkspace = { id: modified.id, name: modified.name };
          await synced(
            await api<Written>(userId, "POST", "/workspaces", body),
            collection,
          );
        }
      },
      onUpdate: async ({ transaction, collection }) => {
        for (const { key, modified } of transaction.mutations) {
          await synced(
            await api<Written>(userId, "PATCH", `/workspaces/${key}`, {
              name: modified.name,
            }),
            collection,
          );
        }
      },
      onDelete: async ({ transaction, collection }) => {
        for (const { key } of transaction.mutations) {
          await synced(
            await api<Written>(userId, "DELETE", `/workspaces/${key}`),
            collection,
          );
        }
      },
    }),
  );
}
```

```ts title=collections/members.ts
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { realtimeCollectionOptions } from "@neon/realtime-tanstack";
import { collectionOptions } from "@tanstack/react-db";

import type { Member } from "@/server/realtime";
import type { Written } from "@/shared/api";
import { api, renew, synced } from "./client";

// People join through an invite link, so this collection has no `onInsert`.
export function membersCollection(
  userId: string,
  workspaceId: string,
  query: SealedLiveQuery<Member>,
) {
  const id = `members:${userId}:${workspaceId}`;
  return collectionOptions(id, (db) =>
    realtimeCollectionOptions({
      id,
      query,
      client: db.requireDependency<RealtimeClient>("realtime"),
      getKey: (member) => member.user_id,
      gcTime: 0,
      refreshQuery: () =>
        renew<Member>(userId, {
          collection: "members",
          workspace_id: workspaceId,
        }),
      onDelete: async ({ transaction, collection }) => {
        for (const { key } of transaction.mutations) {
          await synced(
            await api<Written>(
              userId,
              "DELETE",
              `/workspaces/${workspaceId}/members/${key}`,
            ),
            collection,
          );
        }
      },
    }),
  );
}
```

```ts title=collections/tasks.ts
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { realtimeCollectionOptions } from "@neon/realtime-tanstack";
import { collectionOptions } from "@tanstack/react-db";

import type { Task } from "@/server/realtime";
import type { NewTask, TaskUpdate, Written } from "@/shared/api";
import { api, renew, synced } from "./client";

export function tasksCollection(
  userId: string,
  workspaceId: string,
  query: SealedLiveQuery<Task>,
) {
  const id = `tasks:${userId}:${workspaceId}`;
  return collectionOptions(id, (db) =>
    realtimeCollectionOptions({
      id,
      query,
      client: db.requireDependency<RealtimeClient>("realtime"),
      getKey: (task) => task.id,
      // Never dropped while the page is open. A collection built again later
      // would start from a live query that has long expired.
      gcTime: 0,
      refreshQuery: () =>
        renew<Task>(userId, { collection: "tasks", workspace_id: workspaceId }),
      // One request per transaction, with every change in it.
      onInsert: async ({ transaction, collection }) => {
        const tasks = transaction.mutations.map(
          ({ modified }): NewTask => modified,
        );
        await synced(
          await api<Written>(userId, "POST", "/tasks", { tasks }),
          collection,
        );
      },
      onUpdate: async ({ transaction, collection }) => {
        const updates = transaction.mutations.map(
          ({ modified, changes }): TaskUpdate => ({
            id: modified.id,
            changes,
          }),
        );
        await synced(
          await api<Written>(userId, "PATCH", "/tasks", { updates }),
          collection,
        );
      },
      onDelete: async ({ transaction, collection }) => {
        const ids = transaction.mutations.map(({ key }) => key);
        await synced(
          await api<Written>(userId, "POST", "/tasks/delete", { ids }),
          collection,
        );
      },
    }),
  );
}
```

The provider creates the collections. It runs after the server has checked the session, because a signed query only works for the user it was made for. Never create a collection when a module loads.

```tsx title=collections/provider.tsx
"use client";

import { createRealtimeClient } from "@neon/realtime/client";
import { drizzleParsers } from "@neon/realtime-drizzle/client";
import { DbClient, DbProvider } from "@tanstack/react-db";
import { createContext, type ReactNode, use, useState } from "react";

import type { CurrentUser } from "@/server/auth";
import type { Board, Live, Workspace } from "@/server/realtime";
import { membersCollection } from "./members";
import { tasksCollection } from "./tasks";
import { workspacesCollection } from "./workspaces";

type User = CurrentUser["Service"];

type Props = {
  readonly user: User;
  readonly realtimeUrl: string;
  readonly workspaces: Live<Workspace>;
};

// The server resolved the session before it rendered these, so every
// collection belongs to `user`. Nothing here runs at module load. Render them
// with `key={user.id + workspaceId}`, so a different page starts clean.

function createClient({ user, realtimeUrl, workspaces }: Props) {
  const db = new DbClient({
    // Connects when the first collection starts to sync, in the browser only.
    realtime: createRealtimeClient({
      url: realtimeUrl,
      parsers: { ...drizzleParsers },
    }),
  });
  const collection = db.collection(
    workspacesCollection(user.id, workspaces.query),
    { initialData: workspaces.rows },
  );
  return { db, user, workspaces: collection };
}

function createBoard(props: Props & { workspaceId: string; board: Board }) {
  const { board, user, workspaceId } = props;
  const client = createClient(props);
  return {
    ...client,
    workspaceId,
    members: client.db.collection(
      membersCollection(user.id, workspaceId, board.members.query),
      { initialData: board.members.rows },
    ),
    tasks: client.db.collection(
      tasksCollection(user.id, workspaceId, board.tasks.query),
      { initialData: board.tasks.rows },
    ),
  };
}

const AccountContext = createContext<ReturnType<typeof createClient> | null>(
  null,
);
const BoardContext = createContext<ReturnType<typeof createBoard> | null>(null);

export function AccountProvider({
  children,
  ...props
}: Props & { readonly children: ReactNode }) {
  const [value] = useState(() => createClient(props));
  return (
    <DbProvider client={value.db}>
      <AccountContext value={value}>{children}</AccountContext>
    </DbProvider>
  );
}

export function BoardProvider({
  children,
  ...props
}: Props & {
  readonly workspaceId: string;
  readonly board: Board;
  readonly children: ReactNode;
}) {
  const [value] = useState(() => createBoard(props));
  return (
    <DbProvider client={value.db}>
      <AccountContext value={value}>
        <BoardContext value={value}>{children}</BoardContext>
      </AccountContext>
    </DbProvider>
  );
}

/** The signed-in user and their workspaces. */
export function useAccount() {
  const value = use(AccountContext);
  if (!value) throw new Error("Render this inside a provider.");
  return value;
}

/** Everything on the open board. */
export function useBoard() {
  const value = use(BoardContext);
  if (!value) throw new Error("Render this inside <BoardProvider>.");
  return value;
}
```

## Check

```bash
bun run fmt
bun run typecheck
bun run build
```

The build has to pass without errors. The next recipe puts the collections on screen.

You can watch a query from the terminal in the meantime. Leave this running, create a workspace as in the last recipe, and the row appears:

```bash
neon realtime subscribe "SELECT id, name FROM workspaces"
```

## Without Realtime

The same collection can load its rows from an API route. You lose instant updates from other people: this version asks again every ten seconds. Components stay the same.

This is how to change `tasks`. The other collections work the same way.

```bash
bun add @tanstack/query-db-collection@^1.5.5 @tanstack/query-core@^5.108.8
```

1. In `shared/api.ts`, add an endpoint to the `tasks` group:

   ```ts
   .add(
     HttpApiEndpoint.get("list", "/workspaces/:id/tasks", {
       params: { id: Id },
       error,
     }),
   )
   ```

2. In `server/tasks.ts`, handle it with the query you already have. Import `HttpServerResponse` from `effect/http` and `tasksQuery` from `./realtime`:

   ```ts
   .handle(
     "list",
     Effect.fn("tasks.list")(function* ({ params }) {
       const user = yield* CurrentUser;
       const rows = yield* database.read((db) =>
         tasksQuery(db, user.id, params.id),
       );
       return HttpServerResponse.jsonUnsafe(rows);
     }),
   )
   ```

3. In `collections/client.ts`, allow `"GET"` as a method of `api`.

4. Replace `collections/tasks.ts`. No live query brings a change back, so each handler loads the rows again before the optimistic change goes away:

   ```ts
   import { QueryClient } from "@tanstack/query-core";
   import { queryCollectionOptions } from "@tanstack/query-db-collection";
   import { collectionOptions } from "@tanstack/react-db";

   import type { Task } from "@/server/realtime";
   import type { NewTask, TaskUpdate, Written } from "@/shared/api";
   import { api } from "./client";

   export function tasksCollection(userId: string, workspaceId: string) {
     const id = `tasks:${userId}:${workspaceId}`;
     return collectionOptions(id, () =>
       queryCollectionOptions({
         id,
         queryKey: [id],
         queryClient: new QueryClient(),
         queryFn: async () => {
           const rows = await api<
             (Omit<Task, "created_at"> & { created_at: string })[]
           >(userId, "GET", `/workspaces/${workspaceId}/tasks`);
           // JSON has no dates.
           return rows.map((row): Task => ({
             ...row,
             created_at: new Date(row.created_at),
           }));
         },
         refetchInterval: 10_000,
         getKey: (task) => task.id,
         // No live query brings the change back, so each handler loads the rows
         // again before the optimistic change goes away.
         onInsert: async ({ transaction, collection }) => {
           const tasks = transaction.mutations.map(
             ({ modified }): NewTask => modified,
           );
           await api<Written>(userId, "POST", "/tasks", { tasks });
           await collection.utils.refetch();
         },
         onUpdate: async ({ transaction, collection }) => {
           const updates = transaction.mutations.map(
             ({ modified, changes }): TaskUpdate => ({
               id: modified.id,
               changes,
             }),
           );
           await api<Written>(userId, "PATCH", "/tasks", { updates });
           await collection.utils.refetch();
         },
         onDelete: async ({ transaction, collection }) => {
           const ids = transaction.mutations.map(({ key }) => String(key));
           await api<Written>(userId, "POST", "/tasks/delete", { ids });
           await collection.utils.refetch();
         },
       }),
     );
   }
   ```

5. In `collections/provider.tsx`, drop the last argument: `tasksCollection(user.id, workspaceId)`.
