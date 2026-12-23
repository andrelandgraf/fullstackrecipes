"use client";

import { eq, useLiveQuery } from "@tanstack/react-db";
import { Paperclip, Trash2 } from "lucide-react";
import { type ChangeEvent, useState } from "react";

import { useBoard } from "@/collections/provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { track } from "@/lib/track";
import type { Attachment, Task } from "@/server/realtime";

const STATUSES: { value: Task["status"]; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "doing", label: "In progress" },
  { value: "done", label: "Done" },
];

export function TaskDialog({
  task,
  isOwner,
  onClose,
}: {
  readonly task: Task;
  readonly isOwner: boolean;
  readonly onClose: () => void;
}) {
  const { members, tasks } = useBoard();
  // Only set while typing, so someone else's rename shows up here too.
  const [draft, setDraft] = useState<string | null>(null);
  const { data: people } = useLiveQuery({
    query: (q) =>
      q.from({ member: members }).orderBy(({ member }) => member.name),
  });

  const change = (changes: Partial<Task>) =>
    track(tasks.update(task.id, (draft) => void Object.assign(draft, changes)));

  function saveTitle() {
    const title = draft?.trim();
    if (title && title !== task.title) change({ title });
    setDraft(null);
  }

  function close() {
    // Escape closes the dialog without a blur event.
    saveTitle();
    onClose();
  }

  function remove() {
    onClose();
    track(tasks.delete(task.id));
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit task</DialogTitle>
        </DialogHeader>
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="title">Title</FieldLabel>
            <Input
              id="title"
              value={draft ?? task.title}
              maxLength={200}
              onChange={({ currentTarget }) => setDraft(currentTarget.value)}
              onBlur={saveTitle}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="status">Status</FieldLabel>
              <Select
                items={STATUSES}
                value={task.status}
                onValueChange={(status) => status && change({ status })}
              >
                <SelectTrigger id="status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="assignee">Assignee</FieldLabel>
              <Select
                items={[
                  { value: null, label: "Nobody" },
                  ...people.map((p) => ({ value: p.user_id, label: p.name })),
                ]}
                value={task.assignee_id}
                onValueChange={(assignee_id) => change({ assignee_id })}
              >
                <SelectTrigger id="assignee" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={null}>Nobody</SelectItem>
                  {people.map((person) => (
                    <SelectItem key={person.user_id} value={person.user_id}>
                      {person.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="due">Due</FieldLabel>
              <Input
                id="due"
                type="date"
                value={task.due_on ?? ""}
                onChange={({ currentTarget }) =>
                  change({ due_on: currentTarget.value || null })
                }
              />
            </Field>
          </div>
          <Files task={task} isOwner={isOwner} />
        </FieldGroup>
        <DialogFooter>
          <Button variant="destructive" onClick={remove}>
            Delete task
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Files({
  task,
  isOwner,
}: {
  readonly task: Task;
  readonly isOwner: boolean;
}) {
  const { attachments, user } = useBoard();
  const { data: files } = useLiveQuery({
    query: (q) =>
      q
        .from({ file: attachments })
        .where(({ file }) => eq(file.task_id, task.id))
        .orderBy(({ file }) => file.created_at),
  });

  function attach(event: ChangeEvent<HTMLInputElement>) {
    for (const file of event.currentTarget.files ?? []) {
      insert(file, {
        id: crypto.randomUUID(),
        workspace_id: task.workspace_id,
        task_id: task.id,
        name: file.name.slice(-200).trim() || "File",
        size: file.size,
        uploaded_by: user.id,
        created_at: new Date(),
      });
    }
    event.currentTarget.value = "";
  }

  function insert(file: File, row: Attachment) {
    // An error can also mean that only the answer got lost.
    if (attachments.has(row.id)) return;
    track(attachments.insert(row, { metadata: { file } }), {
      name: row.name,
      run: () => insert(file, row),
    });
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Files</p>
      {files.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {files.map((file) => (
            <li
              key={file.id}
              className="flex items-center gap-2 py-1.5 pr-1.5 pl-3"
            >
              {file.$hasPendingWrites ? (
                <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                  Uploading {file.name}
                </span>
              ) : (
                <a
                  href={`/api/attachments/${file.id}`}
                  className="min-w-0 flex-1 truncate text-sm underline-offset-4 hover:underline"
                >
                  {file.name}
                </a>
              )}
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatSize(file.size)}
              </span>
              {(isOwner || file.uploaded_by === user.id) && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${file.name}`}
                  disabled={file.$hasPendingWrites}
                  onClick={() => track(attachments.delete(file.id))}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border bg-background px-2.5 text-sm font-medium focus-within:ring-3 focus-within:ring-ring/50 hover:bg-muted">
        <Paperclip className="size-4" />
        Attach files
        <input type="file" multiple className="sr-only" onChange={attach} />
      </label>
    </div>
  );
}

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
