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
