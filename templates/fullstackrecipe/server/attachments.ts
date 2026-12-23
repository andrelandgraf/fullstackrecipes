import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api, Forbidden, Invalid, NotFound } from "@/shared/api";
import { requireMember } from "./access";
import { CurrentUser } from "./auth";
import { Database, type Tx, txid } from "./db";
import { attachments, members, tasks } from "./db/schema";
import { countUse } from "./limits";
import { Storage } from "./storage";

export const AttachmentsApi = HttpApiBuilder.group(
  Api,
  "attachments",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;
    const storage = yield* Storage;

    return handlers
      .handle(
        "sign",
        Effect.fn("attachments.sign")(function* ({ payload }) {
          const user = yield* CurrentUser;
          yield* database.write(async (tx) => {
            await requireNewFile(tx, payload, user.id);
            await countUse(tx, user.id, "upload");
          });
          return yield* storage.signUpload(payload, payload.content_type);
        }),
      )
      .handle(
        // Called after the browser uploaded the file.
        "create",
        Effect.fn("attachments.create")(function* ({ payload }) {
          const user = yield* CurrentUser;
          yield* database.write(async (tx) => {
            await requireNewFile(tx, payload, user.id);
            await requireTask(tx, payload);
          });
          const { key, size } = yield* storage.accept(payload);
          const attach = database.write(async (tx) => {
            // Checked again, because copying the file took a while.
            await requireMember(tx, payload.workspace_id, user.id);
            await requireTask(tx, payload);
            const [row] = await tx
              .insert(attachments)
              .values({ ...payload, file_key: key, size, uploaded_by: user.id })
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
          // The upload stays until the row exists, so a refused call can be
          // sent again.
          return yield* attach.pipe(
            Effect.tapErrorTag(["Invalid", "NotFound"], () =>
              storage.remove([key]),
            ),
            Effect.tap(() => storage.removeUpload(payload)),
          );
        }),
        // Finishes even if the browser leaves after the file was copied.
        { uninterruptible: true },
      )
      .handle(
        "download",
        Effect.fn("attachments.download")(function* ({ params }) {
          const user = yield* CurrentUser;
          const [file] = yield* database.read((db) =>
            db
              .select({
                file_key: attachments.file_key,
                name: attachments.name,
              })
              .from(attachments)
              .innerJoin(
                members,
                and(
                  eq(members.workspace_id, attachments.workspace_id),
                  eq(members.user_id, user.id),
                ),
              )
              .where(eq(attachments.id, params.id)),
          );
          if (!file) {
            return yield* new NotFound({ message: "File not found." });
          }
          return HttpServerResponse.redirect(
            yield* storage.signDownload(file.file_key, file.name),
            { headers: { "cache-control": "private, no-store" } },
          );
        }),
      )
      .handle(
        "remove",
        Effect.fn("attachments.remove")(function* ({ params }) {
          const user = yield* CurrentUser;
          const removed = yield* database.write(async (tx) => {
            const [file] = await tx
              .select()
              .from(attachments)
              .where(eq(attachments.id, params.id));
            if (!file) throw new NotFound({ message: "File not found." });
            const role = await requireMember(tx, file.workspace_id, user.id);
            if (role !== "owner" && file.uploaded_by !== user.id) {
              throw new Forbidden({
                message: "Only the uploader or the owner can delete a file.",
              });
            }
            const [row] = await tx
              .delete(attachments)
              .where(eq(attachments.id, params.id))
              .returning({ txid });
            return { file, txid: row?.txid ?? null };
          });
          yield* storage.remove([removed.file.file_key]);
          return { txid: removed.txid };
        }),
        // Deletes the file even if the browser leaves after the row is gone.
        { uninterruptible: true },
      );
  }),
);

/** A member may add files, but not replace one that is already attached. */
async function requireNewFile(
  tx: Tx,
  file: { readonly id: string; readonly workspace_id: string },
  userId: string,
) {
  await requireMember(tx, file.workspace_id, userId);
  const [existing] = await tx
    .select({ id: attachments.id })
    .from(attachments)
    .where(eq(attachments.id, file.id));
  if (existing) throw new Invalid({ message: "That already exists." });
}

async function requireTask(
  tx: Tx,
  file: { readonly task_id: string; readonly workspace_id: string },
) {
  const [task] = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, file.task_id),
        eq(tasks.workspace_id, file.workspace_id),
      ),
    )
    .for("share");
  if (!task) throw new NotFound({ message: "That task no longer exists." });
}
