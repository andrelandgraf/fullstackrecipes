import type { Transaction } from "@tanstack/react-db";
import { toast } from "sonner";

import { NotSyncedYetError } from "@/collections/client";

/**
 * Reports what happened to a change that is already on screen. A rejected
 * change has been rolled back. A `NotSyncedYetError` is saved.
 */
export function track(transaction: Transaction) {
  transaction.when("settled").catch((cause: unknown) => {
    if (cause instanceof NotSyncedYetError) toast.info(cause.message);
    else toast.error(cause instanceof Error ? cause.message : "Couldn't save.");
  });
  return transaction;
}
