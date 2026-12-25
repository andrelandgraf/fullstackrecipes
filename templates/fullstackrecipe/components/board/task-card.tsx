import { Paperclip } from "lucide-react";

import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";
import { formatDay, useToday } from "@/lib/day";
import type { Member, Task } from "@/server/realtime";

export function TaskCard({
  task,
  assignee,
  fileCount,
  onOpen,
}: {
  readonly task: Task;
  readonly assignee: Member | undefined;
  readonly fileCount: number;
  readonly onOpen: (id: string) => void;
}) {
  const today = useToday();
  const overdue =
    today !== null &&
    task.due_on !== null &&
    task.due_on < today &&
    task.status !== "done";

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
        {(assignee || task.due_on || fileCount > 0) && (
          <span className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
            {task.due_on && (
              <span className={cn(overdue && "font-medium text-destructive")}>
                {overdue ? "Overdue, " : "Due "}
                {formatDay(task.due_on)}
              </span>
            )}
            {fileCount > 0 && (
              <span className="flex items-center gap-1">
                <Paperclip className="size-3.5" aria-label="Files" />
                {fileCount}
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
