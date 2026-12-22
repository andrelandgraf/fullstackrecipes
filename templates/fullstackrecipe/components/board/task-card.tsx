"use client";

import { eq, useLiveQuery } from "@tanstack/react-db";
import { Paperclip } from "lucide-react";

import { useBoard } from "@/collections/provider";
import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";
import { formatDay, isPast } from "@/lib/day";
import type { Task } from "@/server/realtime";

export function TaskCard({
  task,
  onOpen,
}: {
  readonly task: Task;
  readonly onOpen: (id: string) => void;
}) {
  const { attachments, members } = useBoard();
  const { data: people } = useLiveQuery({
    query: (q) => q.from({ member: members }),
  });
  const { data: files } = useLiveQuery({
    query: (q) =>
      q
        .from({ file: attachments })
        .where(({ file }) => eq(file.task_id, task.id)),
  });
  const assignee = people.find(({ user_id }) => user_id === task.assignee_id);
  const overdue =
    task.due_on !== null && task.status !== "done" && isPast(task.due_on);

  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(task.id)}
        className="w-full rounded-lg border bg-card px-3 py-2.5 text-left text-sm shadow-xs outline-none hover:border-ring/60 focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        <span
          className={cn(
            "block break-words",
            task.status === "done" && "text-muted-foreground line-through",
          )}
        >
          {task.title}
        </span>
        {(assignee || task.due_on || files.length > 0) && (
          <span className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
            {task.due_on && (
              <span className={cn(overdue && "font-medium text-destructive")}>
                {overdue ? "Overdue, " : "Due "}
                {formatDay(task.due_on)}
              </span>
            )}
            {files.length > 0 && (
              <span className="flex items-center gap-1">
                <Paperclip className="size-3.5" aria-label="Files" />
                {files.length}
              </span>
            )}
            {assignee && (
              <span className="ml-auto">
                <PersonAvatar name={assignee.name} />
              </span>
            )}
          </span>
        )}
      </button>
    </li>
  );
}
