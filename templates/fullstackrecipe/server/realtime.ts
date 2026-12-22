import { createRealtime, type SealedLiveQuery } from "@neon/realtime/server";
import { drizzleAdapter } from "@neon/realtime-drizzle";
import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Config, Context, Effect, Layer, Redacted } from "effect";

import { type LiveQuery, Unavailable } from "@/shared/api";
import { Database, type Db } from "./db";
import { attachments, digests, members, tasks, workspaces } from "./db/schema";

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

const attachmentsQuery = (db: Db, userId: string, workspaceId: string) =>
  db
    .select({
      id: attachments.id,
      workspace_id: attachments.workspace_id,
      task_id: attachments.task_id,
      name: attachments.name,
      size: attachments.size,
      uploaded_by: attachments.uploaded_by,
      created_at: attachments.created_at,
    })
    .from(attachments)
    .innerJoin(me, eq(me.workspace_id, attachments.workspace_id))
    .where(
      and(eq(me.user_id, userId), eq(attachments.workspace_id, workspaceId)),
    );

const digestsQuery = (db: Db, userId: string, workspaceId: string) =>
  db
    .select({
      workspace_id: digests.workspace_id,
      day: digests.day,
      completed: digests.completed,
      open: digests.open,
      overdue: digests.overdue,
    })
    .from(digests)
    .innerJoin(me, eq(me.workspace_id, digests.workspace_id))
    .where(and(eq(me.user_id, userId), eq(digests.workspace_id, workspaceId)));

type Row<Q extends (...args: never[]) => PromiseLike<unknown[]>> = Awaited<
  ReturnType<Q>
>[number];
export type Workspace = Row<typeof workspacesQuery>;
export type Member = Row<typeof membersQuery>;
export type Task = Row<typeof tasksQuery>;
export type Attachment = Row<typeof attachmentsQuery>;
export type Digest = Row<typeof digestsQuery>;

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
  readonly attachments: Live<Attachment>;
  readonly digests: Live<Digest>;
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
            const [members, tasks, attachments, digests] = await Promise.all([
              load(membersQuery(db, userId, workspaceId)),
              load(tasksQuery(db, userId, workspaceId)),
              load(attachmentsQuery(db, userId, workspaceId)),
              load(digestsQuery(db, userId, workspaceId)),
            ]);
            return { members, tasks, attachments, digests };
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
              case "attachments":
                return realtime.seal({
                  query: attachmentsQuery(db, userId, live.workspace_id),
                });
              case "digests":
                return realtime.seal({
                  query: digestsQuery(db, userId, live.workspace_id),
                });
            }
          })
          .pipe(Effect.withSpan("realtime.seal")),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}
