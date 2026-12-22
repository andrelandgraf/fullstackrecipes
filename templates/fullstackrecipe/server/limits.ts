import { lt, sql } from "drizzle-orm";

import { LimitReached } from "@/shared/api";
import type { Tx } from "./db";
import { usage } from "./db/schema";

// Anyone can sign up, and each of these costs the owner of the app money. The
// second number holds even when someone creates many accounts.
const PER_DAY = {
  question: { person: 20, everyone: 100 },
  upload: { person: 20, everyone: 500 },
};

/** Counts one use for today (UTC), or refuses it. */
export async function countUse(
  tx: Tx,
  userId: string,
  kind: keyof typeof PER_DAY,
) {
  const { person, everyone } = PER_DAY[kind];
  await count(userId, person, "You've reached your limit for today.");
  await count(
    "everyone",
    everyone,
    "This app has reached its limit for today.",
  );

  async function count(user_id: string, limit: number, message: string) {
    // One statement, so two requests at once can't both take the last one.
    const [row] = await tx
      .insert(usage)
      .values({ day: sql`(now() at time zone 'utc')::date`, kind, user_id })
      .onConflictDoUpdate({
        target: [usage.day, usage.kind, usage.user_id],
        set: { count: sql`${usage.count} + 1` },
        setWhere: lt(usage.count, limit),
      })
      .returning({ count: usage.count });
    if (!row) throw new LimitReached({ message });
  }
}
