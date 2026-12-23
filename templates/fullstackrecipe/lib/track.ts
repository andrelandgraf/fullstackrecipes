import type { Transaction } from "@tanstack/react-db";
import { toast } from "sonner";

import { NotSyncedYetError } from "@/collections/client";

/**
 * Reports what happened to a change that is already on screen. A rejected
 * change has been rolled back. A `NotSyncedYetError` is saved.
 *
 * Pass `retry` when the rollback takes something the user would have to enter
 * again. The message then stays, names it, and offers another try.
 */
export function track(
  transaction: Transaction,
  retry?: { readonly name: string; readonly run: () => void },
) {
  transaction.when("settled").catch((cause: unknown) => {
    if (cause instanceof NotSyncedYetError) {
      toast.info(cause.message);
      return;
    }
    const message = cause instanceof Error ? cause.message : "Couldn't save.";
    if (!retry) {
      toast.error(message);
      return;
    }
    toast.error(`"${retry.name}" wasn't saved.`, {
      description: message,
      action: { label: "Try again", onClick: retry.run },
      duration: Infinity,
      closeButton: true,
    });
  });
  return transaction;
}
