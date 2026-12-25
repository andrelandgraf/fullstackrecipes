"use client";

import { Plus } from "lucide-react";
import type { FormEvent, ReactNode } from "react";

import { useBoard } from "@/collections/provider";
import { track } from "@/lib/track";
import type { Task } from "@/server/realtime";

export function Column(props: {
  readonly status: Task["status"];
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  const { tasks, workspaceId } = useBoard();

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title")).trim();
    if (!title) return;
    form.reset();
    insert({
      id: crypto.randomUUID(),
      workspace_id: workspaceId,
      title,
      status: props.status,
      assignee_id: null,
      due_on: null,
      created_at: new Date(),
    });
  }

  // With the same id each time, so a second try can't add the task twice.
  function insert(task: Task) {
    // An error can also mean that only the answer got lost.
    if (tasks.has(task.id)) return;
    track(tasks.insert(task), { name: task.title, run: () => insert(task) });
  }

  return (
    <section aria-label={props.title} className="space-y-2">
      <h2 className="flex items-baseline gap-2 px-1 text-sm font-medium">
        {props.title}
        <span className="text-muted-foreground tabular-nums">
          {props.count}
        </span>
      </h2>
      <ul className="space-y-2">{props.children}</ul>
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
