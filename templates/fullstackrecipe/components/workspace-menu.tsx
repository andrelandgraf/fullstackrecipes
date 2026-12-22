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
