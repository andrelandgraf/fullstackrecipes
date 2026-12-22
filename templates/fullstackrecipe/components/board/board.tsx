"use client";

import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { useBoard } from "@/collections/provider";
import { Assistant } from "@/components/assistant";
import { Column } from "@/components/board/column";
import { DigestLine } from "@/components/board/digest-line";
import { MembersDialog } from "@/components/board/members-dialog";
import { TaskCard } from "@/components/board/task-card";
import { TaskDialog } from "@/components/board/task-dialog";
import { Button } from "@/components/ui/button";
import { UserMenu } from "@/components/user-menu";
import { WorkspaceMenu } from "@/components/workspace-menu";
import type { Task } from "@/server/realtime";

const COLUMNS: { status: Task["status"]; title: string }[] = [
  { status: "todo", title: "To do" },
  { status: "doing", title: "In progress" },
  { status: "done", title: "Done" },
];

export function Board() {
  const { attachments, members, tasks, workspaces, workspaceId } = useBoard();
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const { data: rows, ...taskState } = useLiveQuery({
    query: (q) =>
      q.from({ task: tasks }).orderBy(({ task }) => task.created_at, "asc"),
  });
  // Queried once here and passed down, instead of once per card.
  const { data: people, ...memberState } = useLiveQuery({
    query: (q) => q.from({ member: members }),
  });
  const { data: files, ...fileState } = useLiveQuery({
    query: (q) => q.from({ file: attachments }),
  });
  const { data: mine, ...workspaceState } = useLiveQuery({
    query: (q) => q.from({ workspace: workspaces }),
  });
  const stopped = [taskState, memberState, fileState, workspaceState].some(
    ({ status, isSyncError }) => status === "error" || isSyncError,
  );
  const workspace = mine.find(({ id }) => id === workspaceId);
  const openTask = rows.find(({ id }) => id === openTaskId);

  // The live query drops the workspace when it's deleted or you're removed.
  if (!workspace) {
    return (
      <main className="mx-auto max-w-sm space-y-4 px-6 pt-[20dvh]">
        <h1 className="text-2xl font-semibold tracking-tight">
          This workspace was deleted, or you were removed from it
        </h1>
        <Button size="lg" onClick={() => window.location.assign("/")}>
          Open another workspace
        </Button>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-1 border-b px-4 py-2.5 sm:px-6">
        <WorkspaceMenu workspace={workspace} />
        <div className="ml-auto flex items-center gap-1">
          <MembersDialog isOwner={workspace.role === "owner"} />
          <Assistant />
          <UserMenu />
        </div>
      </header>
      {stopped && (
        <p role="alert" className="bg-destructive/10 px-6 py-2 text-sm">
          Live updates stopped. Reload the page to reconnect.
        </p>
      )}
      <main className="flex-1 space-y-5 px-4 py-5 sm:px-6">
        <DigestLine />
        <div className="grid items-start gap-5 md:grid-cols-3">
          {COLUMNS.map((column) => {
            const cards = rows.filter(({ status }) => status === column.status);
            return (
              <Column key={column.status} {...column} count={cards.length}>
                {cards.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    assignee={people.find(
                      (p) => p.user_id === task.assignee_id,
                    )}
                    fileCount={
                      files.filter((f) => f.task_id === task.id).length
                    }
                    onOpen={setOpenTaskId}
                  />
                ))}
              </Column>
            );
          })}
        </div>
      </main>
      {openTask && (
        <TaskDialog
          key={openTask.id}
          task={openTask}
          isOwner={workspace.role === "owner"}
          onClose={() => setOpenTaskId(null)}
        />
      )}
    </div>
  );
}
