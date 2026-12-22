import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api, Invalid, NotFound } from "@/shared/api";
import { requireMember } from "./access";
import { CurrentUser } from "./auth";
import { Database, type Tx, txid } from "./db";
import { attachments, members, tasks } from "./db/schema";
import { Storage } from "./storage";

// One request carries every change of one client transaction, and runs in one
// database transaction, so a batch either happens or doesn't.
export const TasksApi = HttpApiBuilder.group(
  Api,
  "tasks",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;
    const storage = yield* Storage;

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
          const removed = yield* database.write(async (tx) => {
            await requireTasks(tx, payload.ids, user.id);
            const files = await tx
              .select({
                id: attachments.id,
                workspace_id: attachments.workspace_id,
              })
              .from(attachments)
              .where(inArray(attachments.task_id, [...payload.ids]));
            const [row] = await tx
              .delete(tasks)
              .where(inArray(tasks.id, [...payload.ids]))
              .returning({ txid });
            return { files, txid: row?.txid ?? null };
          });
          yield* storage.remove(removed.files);
          return { txid: removed.txid };
        }),
        // Deletes the files even if the browser leaves after the rows are gone.
        { uninterruptible: true },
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
