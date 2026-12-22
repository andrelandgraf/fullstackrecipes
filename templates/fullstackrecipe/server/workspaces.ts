import { and, eq, gt, ne } from "drizzle-orm";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api, Invalid, NotFound } from "@/shared/api";
import { requireMember, requireOwner } from "./access";
import { CurrentUser } from "./auth";
import { Database, txid } from "./db";
import { attachments, invites, members, tasks, workspaces } from "./db/schema";
import { Storage } from "./storage";

const INVITE_DAYS = 7;

export const WorkspacesApi = HttpApiBuilder.group(
  Api,
  "workspaces",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;
    const storage = yield* Storage;

    return handlers
      .handle(
        "create",
        Effect.fn("workspaces.create")(function* ({ payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await tx.insert(workspaces).values(payload);
            const [row] = await tx
              .insert(members)
              .values({
                workspace_id: payload.id,
                user_id: user.id,
                role: "owner",
                name: user.name,
                email: user.email,
              })
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      )
      .handle(
        "rename",
        Effect.fn("workspaces.rename")(function* ({ params, payload }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await requireOwner(tx, params.id, user.id);
            const [row] = await tx
              .update(workspaces)
              .set({ name: payload.name })
              .where(eq(workspaces.id, params.id))
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
        }),
      )
      .handle(
        "remove",
        Effect.fn("workspaces.remove")(function* ({ params }) {
          const user = yield* CurrentUser;
          const removed = yield* database.write(async (tx) => {
            // Attaching a file locks the caller's row, so this waits until running
            // ones are done. The list then has their files.
            await tx
              .select({ user_id: members.user_id })
              .from(members)
              .where(eq(members.workspace_id, params.id))
              .for("update");
            await requireOwner(tx, params.id, user.id);
            const files = await tx
              .select({ key: attachments.file_key })
              .from(attachments)
              .where(eq(attachments.workspace_id, params.id));
            const [row] = await tx
              .delete(workspaces)
              .where(eq(workspaces.id, params.id))
              .returning({ txid });
            return { files, txid: row?.txid ?? null };
          });
          yield* storage.remove(removed.files.map((file) => file.key));
          return { txid: removed.txid };
        }),
        // Deletes the files even if the browser leaves after the rows are gone.
        { uninterruptible: true },
      )
      .handle(
        "invite",
        Effect.fn("workspaces.invite")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            await requireOwner(tx, params.id, user.id);
            const expires_at = new Date();
            expires_at.setDate(expires_at.getDate() + INVITE_DAYS);
            const [invite] = await tx
              .insert(invites)
              .values({ workspace_id: params.id, expires_at })
              .returning({ id: invites.id });
            if (!invite) throw new Error("The insert returned no row.");
            return invite;
          });
        }),
      )
      .handle(
        "join",
        Effect.fn("workspaces.join")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            const [invite] = await tx
              .select({ workspace_id: invites.workspace_id })
              .from(invites)
              .where(
                and(
                  eq(invites.id, params.id),
                  gt(invites.expires_at, new Date()),
                ),
              )
              // Waits for a removal that is about to delete this link.
              .for("share");
            if (!invite) {
              throw new NotFound({ message: "This invite has expired." });
            }
            await tx
              .insert(members)
              .values({
                workspace_id: invite.workspace_id,
                user_id: user.id,
                role: "member",
                name: user.name,
                email: user.email,
              })
              .onConflictDoNothing();
            return invite;
          });
        }),
      )
      .handle(
        "removeMember",
        Effect.fn("workspaces.remove_member")(function* ({ params }) {
          const user = yield* CurrentUser;
          return yield* database.write(async (tx) => {
            // Members may leave. Only the owner may remove someone else.
            if (params.user_id === user.id) {
              await requireMember(tx, params.id, user.id);
            } else {
              await requireOwner(tx, params.id, user.id);
              // They may still have a link, and could use it to come back.
              await tx
                .delete(invites)
                .where(eq(invites.workspace_id, params.id));
            }
            await tx
              .update(tasks)
              .set({ assignee_id: null })
              .where(
                and(
                  eq(tasks.workspace_id, params.id),
                  eq(tasks.assignee_id, params.user_id),
                ),
              );
            const [row] = await tx
              .delete(members)
              .where(
                and(
                  eq(members.workspace_id, params.id),
                  eq(members.user_id, params.user_id),
                  ne(members.role, "owner"),
                ),
              )
              .returning({ txid });
            if (!row) {
              throw new Invalid({ message: "The owner can't be removed." });
            }
            return row;
          });
        }),
      );
  }),
);
