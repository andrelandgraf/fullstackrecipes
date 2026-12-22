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
          ({ modified: { created_at: _, ...task } }): NewTask => task,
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
