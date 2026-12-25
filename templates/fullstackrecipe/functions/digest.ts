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
