"use client";

import { useLiveQuery } from "@tanstack/react-db";

import { useBoard } from "@/collections/provider";
import { formatDay } from "@/lib/day";

/** The latest row the scheduled function wrote for this workspace. */
export function DigestLine() {
  const { digests } = useBoard();
  const { data } = useLiveQuery({
    query: (q) =>
      q.from({ digest: digests }).orderBy(({ digest }) => digest.day, "desc"),
  });
  const [digest] = data;
  if (!digest) return null;

  return (
    <p className="px-1 text-sm text-muted-foreground">
      Digest for {formatDay(digest.day)}: {digest.completed} completed,{" "}
      {digest.open} open, {digest.overdue} overdue.
    </p>
  );
}
