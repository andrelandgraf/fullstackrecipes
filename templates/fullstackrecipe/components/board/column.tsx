"use client";

import { Plus } from "lucide-react";
import type { FormEvent } from "react";

import { useBoard } from "@/collections/provider";
import { TaskCard } from "@/components/board/task-card";
import { track } from "@/lib/track";
import type { Task } from "@/server/realtime";

export function Column(props: {
  readonly status: Task["status"];
  readonly title: string;
  readonly tasks: readonly Task[];
  readonly onOpen: (id: string) => void;
}) {
  const { tasks, workspaceId } = useBoard();

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title")).trim();
    if (!title) return;
    form.reset();
    track(
      tasks.insert({
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        title,
        status: props.status,
        assignee_id: null,
        due_on: null,
        created_at: new Date(),
      }),
    );
  }

  return (
    <section aria-label={props.title} className="space-y-2">
      <h2 className="flex items-baseline gap-2 px-1 text-sm font-medium">
        {props.title}
        <span className="text-muted-foreground tabular-nums">
          {props.tasks.length}
        </span>
      </h2>
      <ul className="space-y-2">
        {props.tasks.map((task) => (
          <TaskCard key={task.id} task={task} onOpen={props.onOpen} />
        ))}
      </ul>
      <form onSubmit={add} className="relative">
        <Plus className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          name="title"
          aria-label={`Add a task to ${props.title}`}
          placeholder="Add a task"
          maxLength={200}
          autoComplete="off"
          className="h-10 w-full rounded-lg border border-transparent bg-transparent pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground hover:bg-muted focus:border-input focus:bg-card focus:ring-3 focus:ring-ring/30"
        />
      </form>
    </section>
  );
}
