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
