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
