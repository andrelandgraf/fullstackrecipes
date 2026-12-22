import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { realtimeCollectionOptions } from "@neon/realtime-tanstack";
import { collectionOptions } from "@tanstack/react-db";

import type { Attachment } from "@/server/realtime";
import type { NewAttachment, UploadTarget, Written } from "@/shared/api";
import { api, renew, synced } from "./client";

export function attachmentsCollection(
  userId: string,
  workspaceId: string,
  query: SealedLiveQuery<Attachment>,
) {
  const id = `attachments:${userId}:${workspaceId}`;
  return collectionOptions(id, (db) =>
    realtimeCollectionOptions({
      id,
      query,
      client: db.requireDependency<RealtimeClient>("realtime"),
      getKey: (attachment) => attachment.id,
      gcTime: 0,
      refreshQuery: () =>
        renew<Attachment>(userId, {
          collection: "attachments",
          workspace_id: workspaceId,
        }),
      // The file travels as the mutation's metadata:
      // attachments.insert(row, { metadata: { file } })
      onInsert: async ({ transaction, collection }) => {
        for (const { modified, metadata } of transaction.mutations) {
          if (!hasFile(metadata)) throw new Error("Pass the file as metadata.");
          const { file } = metadata;
          await upload(userId, modified, file);
          const attachment: NewAttachment = {
            id: modified.id,
            workspace_id: modified.workspace_id,
            task_id: modified.task_id,
            name: modified.name,
          };
          await synced(
            await api<Written>(userId, "POST", "/attachments", attachment),
            collection,
          );
        }
      },
      onDelete: async ({ transaction, collection }) => {
        for (const { key } of transaction.mutations) {
          await synced(
            await api<Written>(userId, "DELETE", `/attachments/${key}`),
            collection,
          );
        }
      },
    }),
  );
}

const hasFile = (metadata: unknown): metadata is { file: File } =>
  typeof metadata === "object" &&
  metadata !== null &&
  "file" in metadata &&
  metadata.file instanceof File;

/** Sends the file straight to the bucket. It never passes through the app. */
async function upload(userId: string, attachment: Attachment, file: File) {
  const contentType = file.type || "application/octet-stream";
  const target = await api<UploadTarget>(userId, "POST", "/attachments/sign", {
    id: attachment.id,
    workspace_id: attachment.workspace_id,
    content_type: contentType,
  });
  const form = new FormData();
  for (const [name, value] of Object.entries(target.fields)) {
    form.append(name, value);
  }
  form.append("file", file);
  const response = await fetch(target.url, { method: "POST", body: form });
  if (!response.ok)
    throw new Error("Couldn't upload. Files can be up to 10 MB.");
}
