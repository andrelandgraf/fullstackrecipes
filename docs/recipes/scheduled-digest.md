Once a day, a job counts what happened on each board and writes one row per workspace. The board shows the latest one. The same job deletes uploads that were never attached to a task.

The job is a [Neon Function](https://neon.com/docs/compute/functions/overview) with a cron trigger. It runs next to the database and uses the same `Database` and `Storage` services as the app. Neon gives it the variables for both.

## Declare the function and its schedule

The schedule is in UTC, and so is the day of a digest. The board marks a task as overdue by the day where the user is, so the two can differ for a few hours.

```bash
bun add @neon/functions@^0.11.0
```

```diff title=neon.ts
   aiGateway: true,
   buckets: { attachments: {} },
+  functions: {
+    digest: { name: "Daily digest", source: "functions/digest.ts" },
+  },
+  triggers: {
+    "daily-digest": {
+      type: "schedule",
+      function: "digest",
+      cron: "0 13 * * *",
+    },
+  },
   preview: {
     realtime: {
```

## Write the function

```ts title=functions/digest.ts
import { parseTriggerDelivery } from "@neon/functions/triggers";
import { sql } from "drizzle-orm";
import { Effect, Layer, ManagedRuntime } from "effect";

import { Database } from "../server/db";
import { digests, tasks, workspaces } from "../server/db/schema";
import { Storage } from "../server/storage";

const runtime = ManagedRuntime.make(Layer.merge(Database.layer, Storage.layer));
const DAY_MS = 24 * 60 * 60 * 1000;

// A Neon Function has a public URL. `parseTriggerDelivery` checks a header that
// only Neon can set, so nobody else can start a run.
export default async function handler(request: Request): Promise<Response> {
  const delivery = await parseTriggerDelivery(request);
  if (!delivery.ok) return new Response(delivery.error, { status: 401 });
  if (delivery.invocation.type !== "schedule") {
    return new Response("Expected a schedule", { status: 400 });
  }
  const at = new Date(delivery.invocation.data.scheduledAt);
  return Response.json(await runtime.runPromise(runDaily(at)));
}

const runDaily = Effect.fn("digest.run")(function* (at: Date) {
  const storage = yield* Storage;
  const dayBefore = new Date(at.getTime() - DAY_MS);
  const written = yield* writeDigests(at, dayBefore);
  // Files that were uploaded, but never attached to a task.
  const removed = yield* storage.removeUploads(dayBefore);
  return { written, removed };
});

/** One row per workspace and day. A repeated delivery changes nothing. */
const writeDigests = Effect.fn("digest.write")(function* (
  at: Date,
  dayBefore: Date,
) {
  const database = yield* Database;
  const day = at.toISOString().slice(0, 10);
  const since = dayBefore.toISOString();
  return yield* database.write(async (tx) => {
    const rows = await tx
      .insert(digests)
      .select(
        tx
          .select({
            workspace_id: workspaces.id,
            day: sql<string>`${day}::date`.as("day"),
            completed:
              sql<number>`count(*) filter (where ${tasks.completed_at} >= ${since}::timestamptz and ${tasks.completed_at} < ${at.toISOString()}::timestamptz)`.as(
                "completed",
              ),
            open: sql<number>`count(*) filter (where ${tasks.status} <> 'done')`.as(
              "open",
            ),
            overdue:
              sql<number>`count(*) filter (where ${tasks.status} <> 'done' and ${tasks.due_on} < ${day}::date)`.as(
                "overdue",
              ),
          })
          .from(workspaces)
          .leftJoin(tasks, sql`${tasks.workspace_id} = ${workspaces.id}`)
          .groupBy(workspaces.id),
      )
      .onConflictDoNothing()
      .returning({ workspace_id: digests.workspace_id });
    return rows.length;
  });
});
```

## Show it on the board

The function writes a row, and Realtime delivers it like any other change. The app needs no code for the moment it arrives.

```diff title=server/realtime.ts
 import { type LiveQuery, Unavailable } from "@/shared/api";
 import { Database, type Db } from "./db";
-import { attachments, members, tasks, workspaces } from "./db/schema";
+import { attachments, digests, members, tasks, workspaces } from "./db/schema";

 // Every live query joins the signed-in user's own membership row. That join is
@@
     );

+const digestsQuery = (db: Db, userId: string, workspaceId: string) =>
+  db
+    .select({
+      workspace_id: digests.workspace_id,
+      day: digests.day,
+      completed: digests.completed,
+      open: digests.open,
+      overdue: digests.overdue,
+    })
+    .from(digests)
+    .innerJoin(me, eq(me.workspace_id, digests.workspace_id))
+    .where(and(eq(me.user_id, userId), eq(digests.workspace_id, workspaceId)));
+
 type Row<Q extends (...args: never[]) => PromiseLike<unknown[]>> = Awaited<
   ReturnType<Q>
@@
 export type Task = Row<typeof tasksQuery>;
 export type Attachment = Row<typeof attachmentsQuery>;
+export type Digest = Row<typeof digestsQuery>;

 type Query<Row> = PromiseLike<Row[]> & {
@@
   readonly tasks: Live<Task>;
   readonly attachments: Live<Attachment>;
+  readonly digests: Live<Digest>;
 };

@@
         database
           .read(async (db) => {
-            const [members, tasks, attachments] = await Promise.all([
+            const [members, tasks, attachments, digests] = await Promise.all([
               load(membersQuery(db, userId, workspaceId)),
               load(tasksQuery(db, userId, workspaceId)),
               load(attachmentsQuery(db, userId, workspaceId)),
+              load(digestsQuery(db, userId, workspaceId)),
             ]);
-            return { members, tasks, attachments };
+            return { members, tasks, attachments, digests };
           })
           .pipe(Effect.withSpan("realtime.load_board")),
@@
                   query: attachmentsQuery(db, userId, live.workspace_id),
                 });
+              case "digests":
+                return realtime.seal({
+                  query: digestsQuery(db, userId, live.workspace_id),
+                });
             }
           })
```

```diff title=shared/api.ts
   Schema.Struct({ collection: Schema.Literal("workspaces") }),
   Schema.Struct({
-    collection: Schema.Literals(["members", "tasks", "attachments"]),
+    collection: Schema.Literals(["members", "tasks", "attachments", "digests"]),
     workspace_id: Id,
   }),
```

```ts title=collections/digests.ts
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { realtimeCollectionOptions } from "@neon/realtime-tanstack";
import { collectionOptions } from "@tanstack/react-db";

import type { Digest } from "@/server/realtime";
import { renew } from "./client";

// Only the scheduled function writes digests, so there are no handlers.
export function digestsCollection(
  userId: string,
  workspaceId: string,
  query: SealedLiveQuery<Digest>,
) {
  const id = `digests:${userId}:${workspaceId}`;
  return collectionOptions(id, (db) =>
    realtimeCollectionOptions({
      id,
      query,
      client: db.requireDependency<RealtimeClient>("realtime"),
      getKey: (digest) => digest.day,
      gcTime: 0,
      refreshQuery: () =>
        renew<Digest>(userId, {
          collection: "digests",
          workspace_id: workspaceId,
        }),
    }),
  );
}
```

```diff title=collections/provider.tsx
 import type { Board, Live, Workspace } from "@/server/realtime";
 import { attachmentsCollection } from "./attachments";
+import { digestsCollection } from "./digests";
 import { membersCollection } from "./members";
 import { tasksCollection } from "./tasks";
@@
       { initialData: board.attachments.rows },
     ),
+    digests: client.db.collection(
+      digestsCollection(user.id, workspaceId, board.digests.query),
+      { initialData: board.digests.rows },
+    ),
   };
 }
```

```tsx title=components/board/digest-line.tsx
"use client";

import { useLiveQuery } from "@tanstack/react-db";

import { useBoard } from "@/collections/provider";
import { formatDay } from "@/lib/day";

/** The latest row the scheduled function wrote for this workspace. */
export function DigestLine() {
  const { digests } = useBoard();
  const { data } = useLiveQuery({
    query: (q) =>
      q.from({ digest: digests }).orderBy(({ digest }) => digest.day, "desc"),
  });
  const [digest] = data;
  if (!digest) return null;

  return (
    <p className="px-1 text-sm text-muted-foreground">
      Digest for {formatDay(digest.day)}: {digest.completed} completed,{" "}
      {digest.open} open, {digest.overdue} overdue.
    </p>
  );
}
```

```diff title=components/board/board.tsx
 import { Assistant } from "@/components/assistant";
 import { Column } from "@/components/board/column";
+import { DigestLine } from "@/components/board/digest-line";
 import { MembersDialog } from "@/components/board/members-dialog";
 import { TaskCard } from "@/components/board/task-card";
@@
       )}
       <main className="flex-1 space-y-5 px-4 py-5 sm:px-6">
+        <DigestLine />
         <div className="grid items-start gap-5 md:grid-cols-3">
           {COLUMNS.map((column) => {
```

## Check

```bash
bun run fmt
bun run typecheck
neon deploy
neon triggers list
```

The list has `daily-digest` and the time of its next run. To see it work now, let it run every minute for a moment. Use the id from the list and the name of your branch:

```bash
neon triggers update <trigger-id> --branch main --cron "* * * * *"
```

Keep the board open. Within a minute, a line such as "Digest for Dec 21: 2 completed, 5 open, 1 overdue." appears above the columns. Then set the schedule back:

```bash
neon triggers update <trigger-id> --branch main --cron "0 13 * * *"
```

`neon functions get digest` prints the address of the function. A request to it returns 401. Only Neon can send the header that starts a run.
