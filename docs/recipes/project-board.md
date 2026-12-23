The interface is one page per workspace. The server reads the rows and signs the live queries, so the board is in the first HTML. In the browser, the collections take over.

## Report what happened to a change

Every change is on screen before it is saved, so something has to say when saving fails.

```ts title=lib/track.ts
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
```

```ts title=lib/day.ts
import { useSyncExternalStore } from "react";

// Days are plain "2026-12-31" strings. They are formatted in one fixed locale
// and time zone, so the server and the browser render the same text.
const format = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const formatDay = (day: string) =>
  format.format(new Date(`${day}T00:00:00Z`));

/** The day it is at that moment where the user is. */
export const dayOf = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);

// A tab that stayed open overnight shows the new day when someone returns.
function subscribe(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** Null while the server renders, because it doesn't know the time zone. */
export const useToday = () =>
  useSyncExternalStore(
    subscribe,
    () => dayOf(new Date()),
    () => null,
  );
```

## Add the shared parts

```tsx title=components/person-avatar.tsx
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export function PersonAvatar({ name }: { readonly name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return (
    <Avatar size="sm" title={name}>
      <AvatarFallback className="text-[0.65rem] font-medium">
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
```

```tsx title=components/user-menu.tsx
"use client";

import { useTheme } from "next-themes";
import { toast } from "sonner";

import { leaveSession } from "@/collections/client";
import { useAccount } from "@/collections/provider";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function UserMenu() {
  const { user } = useAccount();
  const { theme, setTheme } = useTheme();

  async function signOut() {
    // Loaded on demand. It is a large package, and only this button needs it.
    try {
      const { authClient } = await import("@/lib/auth-client");
      const { error } = await authClient.signOut();
      if (error) throw new Error(error.message);
      leaveSession();
    } catch {
      toast.error("Couldn't sign out. Please try again.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" aria-label="Account">
            <PersonAvatar name={user.name} />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">
            {user.email}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={signOut}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
```

```tsx title=components/new-workspace-form.tsx
"use client";

import { type FormEvent, useState } from "react";

import { NotSyncedYetError } from "@/collections/client";
import { useAccount } from "@/collections/provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { track } from "@/lib/track";

export function NewWorkspaceForm() {
  const { workspaces } = useAccount();
  const [pending, setPending] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (!name) return;
    const id = crypto.randomUUID();
    setPending(true);
    try {
      await track(
        workspaces.insert({ id, name, role: "owner", created_at: new Date() }),
      ).when("settled");
    } catch (cause) {
      if (!(cause instanceof NotSyncedYetError)) {
        setPending(false);
        return;
      }
    }
    window.location.assign(`/w/${id}`);
  }

  return (
    <form onSubmit={create} className="flex gap-2">
      <Input
        name="name"
        aria-label="Workspace name"
        placeholder="Acme launch"
        maxLength={60}
        className="h-9"
        required
      />
      <Button type="submit" size="lg" disabled={pending}>
        Create
      </Button>
    </form>
  );
}
```

```tsx title=components/workspace-menu.tsx
"use client";

import { useLiveQuery } from "@tanstack/react-db";
import { ChevronsUpDown } from "lucide-react";
import { type FormEvent, useState } from "react";

import { useBoard } from "@/collections/provider";
import { NewWorkspaceForm } from "@/components/new-workspace-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { track } from "@/lib/track";
import type { Workspace } from "@/server/realtime";

export function WorkspaceMenu({
  workspace,
}: {
  readonly workspace: Workspace;
}) {
  const { workspaces } = useBoard();
  const [dialog, setDialog] = useState<"new" | "settings" | null>(null);
  const { data: mine } = useLiveQuery({
    query: (q) => q.from({ w: workspaces }).orderBy(({ w }) => w.name),
  });

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    setDialog(null);
    if (!name || name === workspace.name) return;
    track(
      workspaces.update(workspace.id, (draft) => {
        draft.name = name;
      }),
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" className="-ml-2.5 min-w-0 text-base">
              <span className="truncate font-semibold">{workspace.name}</span>
              <ChevronsUpDown className="text-muted-foreground" />
            </Button>
          }
        />
        <DropdownMenuContent className="w-60">
          {mine.map(({ id, name }) => (
            <DropdownMenuItem
              key={id}
              // A full load, so the previous board's collections go away.
              onClick={() => window.location.assign(`/w/${id}`)}
            >
              <span className="truncate">{name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setDialog("new")}>
            New workspace
          </DropdownMenuItem>
          {workspace.role === "owner" && (
            <DropdownMenuItem onClick={() => setDialog("settings")}>
              Workspace settings
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={dialog === "new"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New workspace</DialogTitle>
          </DialogHeader>
          <NewWorkspaceForm />
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === "settings"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Workspace settings</DialogTitle>
            <DialogDescription>
              Deleting a workspace deletes its tasks and files for everyone.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={rename} className="flex gap-2">
            <Input
              name="name"
              aria-label="Workspace name"
              defaultValue={workspace.name}
              maxLength={60}
              required
            />
            <Button type="submit">Rename</Button>
          </form>
          <DialogFooter>
            <Button
              variant="destructive"
              onClick={() => {
                setDialog(null);
                track(workspaces.delete(workspace.id));
              }}
            >
              Delete workspace
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
```

## Build the board

```tsx title=components/board/task-card.tsx
import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";
import { formatDay, useToday } from "@/lib/day";
import type { Member, Task } from "@/server/realtime";

export function TaskCard({
  task,
  assignee,
  onOpen,
}: {
  readonly task: Task;
  readonly assignee: Member | undefined;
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
        {(assignee || task.due_on) && (
          <span className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
            {task.due_on && (
              <span className={cn(overdue && "font-medium text-destructive")}>
                {overdue ? "Overdue, " : "Due "}
                {formatDay(task.due_on)}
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
```

```tsx title=components/board/column.tsx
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
```

```tsx title=components/board/task-dialog.tsx
"use client";

import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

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
import type { Task } from "@/server/realtime";

const STATUSES: { value: Task["status"]; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "doing", label: "In progress" },
  { value: "done", label: "Done" },
];

export function TaskDialog({
  task,
  onClose,
}: {
  readonly task: Task;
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
```

An invite is a secret link, not a row that members can see. So this dialog calls the API directly, unlike everything else on the board.

```tsx title=components/board/members-dialog.tsx
"use client";

import { useLiveQuery } from "@tanstack/react-db";
import { Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { api } from "@/collections/client";
import { useBoard } from "@/collections/provider";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { track } from "@/lib/track";

export function MembersDialog({ isOwner }: { readonly isOwner: boolean }) {
  const { members, user, workspaceId } = useBoard();
  const [link, setLink] = useState<string | null>(null);
  const { data: people } = useLiveQuery({
    query: (q) =>
      q.from({ member: members }).orderBy(({ member }) => member.name),
  });

  // An invite is a secret link, not a row anyone can see, so it isn't in a
  // collection.
  async function copyInvite() {
    try {
      const { id } = await api<{ id: string }>(
        user.id,
        "POST",
        `/workspaces/${workspaceId}/invites`,
      );
      const link = `${window.location.origin}/join/${id}`;
      setLink(link);
      await copy(link);
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Couldn't create a link.",
      );
    }
  }

  // Browsers may refuse, for example when creating the link took too long
  // after the click. The dialog shows the link as well.
  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Invite link copied.");
    } catch {
      toast.info("Your browser didn't allow copying. Select the link instead.");
    }
  }

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost">
            <Users />
            {people.length}
            <span className="sr-only">
              {people.length === 1 ? "member" : "members"}
            </span>
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Members</DialogTitle>
          {isOwner && (
            <DialogDescription>
              Anyone with an invite link can join as a member. A link works for
              7 days, or until you remove someone.
            </DialogDescription>
          )}
        </DialogHeader>
        <ul className="min-w-0 space-y-3">
          {people.map((person) => (
            <li key={person.user_id} className="flex items-center gap-3">
              <PersonAvatar name={person.name} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{person.name}</p>
                <p className="truncate text-muted-foreground">{person.email}</p>
              </div>
              {person.role === "owner" ? (
                <span className="text-sm text-muted-foreground">Owner</span>
              ) : (
                (isOwner || person.user_id === user.id) && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      // The server deletes every invite link with the member.
                      setLink(null);
                      track(members.delete(person.user_id));
                    }}
                  >
                    {person.user_id === user.id ? "Leave" : "Remove"}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
        {link && (
          <Input
            readOnly
            aria-label="Invite link"
            value={link}
            onFocus={({ currentTarget }) => currentTarget.select()}
          />
        )}
        {isOwner && (
          <DialogFooter>
            <Button onClick={copyInvite}>Copy invite link</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
```

```tsx title=components/board/skeleton.tsx
import { Skeleton } from "@/components/ui/skeleton";

export function BoardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the board" className="p-4 sm:p-6">
      <Skeleton className="h-8 w-48" />
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {["todo", "doing", "done"].map((column) => (
          <Skeleton key={column} className="h-64 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
```

```tsx title=components/board/board.tsx
"use client";

import { useLiveQuery } from "@tanstack/react-db";
import { useState } from "react";

import { useBoard } from "@/collections/provider";
import { Column } from "@/components/board/column";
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
  const { members, tasks, workspaces, workspaceId } = useBoard();
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const { data: rows, ...taskState } = useLiveQuery({
    query: (q) =>
      q.from({ task: tasks }).orderBy(({ task }) => task.created_at, "asc"),
  });
  // Queried once here and passed down, instead of once per card.
  const { data: people, ...memberState } = useLiveQuery({
    query: (q) => q.from({ member: members }),
  });
  const { data: mine, ...workspaceState } = useLiveQuery({
    query: (q) => q.from({ workspace: workspaces }),
  });
  const stopped = [taskState, memberState, workspaceState].some(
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
          <UserMenu />
        </div>
      </header>
      {stopped && (
        <p role="alert" className="bg-destructive/10 px-6 py-2 text-sm">
          Live updates stopped. Reload the page to reconnect.
        </p>
      )}
      <main className="flex-1 space-y-5 px-4 py-5 sm:px-6">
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
          onClose={() => setOpenTaskId(null)}
        />
      )}
    </div>
  );
}
```

## Add the pages

```tsx title=app/w/[workspaceId]/page.tsx
import { Effect } from "effect";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { BoardProvider } from "@/collections/provider";
import { Board } from "@/components/board/board";
import { BoardSkeleton } from "@/components/board/skeleton";
import { runtime } from "@/server/api";
import { getUser } from "@/server/auth";
import { Realtime } from "@/server/realtime";

export default function BoardPage({ params }: PageProps<"/w/[workspaceId]">) {
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <LoadBoard workspaceId={params.then((p) => p.workspaceId)} />
    </Suspense>
  );
}

async function LoadBoard(props: { readonly workspaceId: Promise<string> }) {
  const user = await getUser();
  if (!user) redirect("/sign-in");
  const workspaceId = await props.workspaceId;
  const { url, workspaces } = await runtime.runPromise(
    Realtime.use((realtime) =>
      realtime
        .loadWorkspaces(user.id)
        .pipe(Effect.map((workspaces) => ({ url: realtime.url, workspaces }))),
    ),
  );
  if (!workspaces.rows.some(({ id }) => id === workspaceId)) notFound();
  const board = await runtime.runPromise(
    Realtime.use((realtime) => realtime.loadBoard(user.id, workspaceId)),
  );

  return (
    <BoardProvider
      key={user.id + workspaceId}
      user={user}
      realtimeUrl={url}
      workspaces={workspaces}
      workspaceId={workspaceId}
      board={board}
    >
      <Board />
    </BoardProvider>
  );
}
```

```tsx title=components/join-button.tsx
"use client";

import { useState } from "react";

import { api } from "@/collections/client";
import { Button } from "@/components/ui/button";

export function JoinButton(props: {
  readonly userId: string;
  readonly inviteId: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setPending(true);
    setError(null);
    try {
      const { workspace_id } = await api<{ workspace_id: string }>(
        props.userId,
        "POST",
        `/invites/${props.inviteId}`,
      );
      window.location.assign(`/w/${workspace_id}`);
    } catch (cause) {
      setPending(false);
      setError(cause instanceof Error ? cause.message : "Couldn't join.");
    }
  }

  return (
    <div className="space-y-3">
      <Button size="lg" onClick={join} disabled={pending}>
        Join workspace
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
```

```tsx title=app/join/[inviteId]/page.tsx
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { JoinButton } from "@/components/join-button";
import { getUser } from "@/server/auth";

export default function JoinPage({ params }: PageProps<"/join/[inviteId]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        You&apos;re invited to a workspace
      </h1>
      <Suspense>
        <Join inviteId={params.then((p) => p.inviteId)} />
      </Suspense>
    </main>
  );
}

async function Join(props: { readonly inviteId: Promise<string> }) {
  const user = await getUser();
  if (!user) redirect("/sign-in");
  return (
    <>
      <p className="text-muted-foreground">You&apos;ll join as {user.email}.</p>
      <JoinButton userId={user.id} inviteId={await props.inviteId} />
    </>
  );
}
```

```tsx title=app/page.tsx
import { Effect } from "effect";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { AccountProvider } from "@/collections/provider";
import { NewWorkspaceForm } from "@/components/new-workspace-form";
import { UserMenu } from "@/components/user-menu";
import { runtime } from "@/server/api";
import { getUser } from "@/server/auth";
import { Realtime } from "@/server/realtime";

export default function HomePage() {
  return (
    <Suspense>
      <Home />
    </Suspense>
  );
}

// Opens the oldest workspace, or asks for the first one.
async function Home() {
  const user = await getUser();
  if (!user) redirect("/sign-in");
  const { url, workspaces } = await runtime.runPromise(
    Realtime.use((realtime) =>
      realtime
        .loadWorkspaces(user.id)
        .pipe(Effect.map((workspaces) => ({ url: realtime.url, workspaces }))),
    ),
  );
  const [first] = workspaces.rows.toSorted(
    (a, b) => a.created_at.getTime() - b.created_at.getTime(),
  );
  if (first) redirect(`/w/${first.id}`);

  return (
    <AccountProvider
      key={user.id}
      user={user}
      realtimeUrl={url}
      workspaces={workspaces}
    >
      <header className="flex justify-end p-4">
        <UserMenu />
      </header>
      <main className="mx-auto w-full max-w-sm space-y-6 px-6 pt-[15dvh]">
        <h1 className="text-2xl font-semibold tracking-tight">
          Name your first workspace
        </h1>
        <NewWorkspaceForm />
      </main>
    </AccountProvider>
  );
}
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

Use two browsers, or one normal and one private window:

1. Create an account and a workspace. Add a few tasks and open one to change it.
2. Open **Members** and copy the invite link. Open it in the second browser, create another account, and join.
3. Add a task in one window. It appears in the other within about a second.
4. In the second browser, open <http://localhost:3000/sign-in> in a new tab and create a third account. Go back to the old tab and add a task. Nothing is saved, and the tab loads the new account.
5. Sign in as the second person again and open the board. In the first browser, remove them under **Members**. Their board closes.
