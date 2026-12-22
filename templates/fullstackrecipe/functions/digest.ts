import { parseTriggerDelivery } from "@neon/functions/triggers";
import { sql } from "drizzle-orm";
import { Effect, ManagedRuntime } from "effect";

import { Database } from "../server/db";
import { digests, tasks, workspaces } from "../server/db/schema";

const runtime = ManagedRuntime.make(Database.layer);

// A Neon Function has a public URL. `parseTriggerDelivery` checks a header that
// only Neon can set, so nobody else can start a run.
export default async function handler(request: Request): Promise<Response> {
  const delivery = await parseTriggerDelivery(request);
  if (!delivery.ok) return new Response(delivery.error, { status: 401 });
  if (delivery.invocation.type !== "schedule") {
    return new Response("Expected a schedule", { status: 400 });
  }
  const at = delivery.invocation.data.scheduledAt;
  const written = await runtime.runPromise(writeDigests(new Date(at)));
  return Response.json({ written });
}

/** One row per workspace and day. A repeated delivery changes nothing. */
const writeDigests = Effect.fn("digest.write")(function* (at: Date) {
  const database = yield* Database;
  const day = at.toISOString().slice(0, 10);
  const since = new Date(at.getTime() - 24 * 60 * 60 * 1000).toISOString();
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
