import { and, eq } from "drizzle-orm";

import { Forbidden, NotFound } from "@/shared/api";
import type { Tx } from "./db";
import { members } from "./db/schema";

// Row-level security stays off, because Realtime rejects tables that use it.
// Every write calls one of these first, in the same transaction.

/** The caller's role. Outsiders get "not found", so ids reveal nothing. */
export async function requireMember(
  tx: Tx,
  workspaceId: string,
  userId: string,
) {
  const [member] = await tx
    .select({ role: members.role })
    .from(members)
    .where(
      and(eq(members.workspace_id, workspaceId), eq(members.user_id, userId)),
    )
    // Holds off a concurrent removal until this write commits.
    .for("share");
  if (!member) throw new NotFound({ message: "Workspace not found." });
  return member.role;
}

export async function requireOwner(
  tx: Tx,
  workspaceId: string,
  userId: string,
) {
  if ((await requireMember(tx, workspaceId, userId)) !== "owner") {
    throw new Forbidden({ message: "Only the workspace owner can do that." });
  }
}
