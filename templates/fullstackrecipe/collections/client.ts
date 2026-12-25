import type { SealedLiveQuery } from "@neon/realtime/client";

import type { LiveQuery, Written } from "@/shared/api";

/** The database has the change, but it hasn't come back over Realtime yet. */
export class NotSyncedYetError extends Error {
  constructor(cause: unknown) {
    super("Saved. It will appear when live updates reconnect.", { cause });
  }
}

// A browser can keep a whole page in memory and bring it back with the Back
// button, including the rows of someone who has signed out. So a page hides
// when it's left, and loads again when it comes back.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    document.body.hidden = true;
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
}

let leaving = false;

/**
 * Leaves with a full page load. That drops every row, the Realtime connection
 * and any pending change of the previous user.
 */
export function leaveSession() {
  leaving = true;
  window.location.assign("/");
}

export async function api<T>(
  userId: string,
  method: "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  // Realtime retries a failed renewal every second. Stop once signed out.
  if (leaving) throw new Error("Signed out");
  const response = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", "x-user-id": userId },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) leaveSession();
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    // Input that breaks the schema is a 400 without a message.
    const fallback =
      response.status === 400 ? "That isn't valid." : "Something went wrong.";
    throw new Error(problem?.message ?? fallback);
  }
  return response.json();
}

export const renew = <Row>(userId: string, live: LiveQuery) =>
  api<SealedLiveQuery<Row>>(userId, "POST", "/live", live);

// While a handler waits, TanStack DB holds back other people's changes to the
// same collection, so keep this short.
const SYNC_TIMEOUT_MS = 10_000;

/** Keeps the optimistic change on screen until the live query contains it. */
export async function synced(
  { txid }: Written,
  collection: {
    utils: { awaitTxId: (txid: string, timeout?: number) => Promise<boolean> };
  },
) {
  if (txid === null) return;
  await collection.utils.awaitTxId(txid, SYNC_TIMEOUT_MS).catch((cause) => {
    throw new NotSyncedYetError(cause);
  });
}
