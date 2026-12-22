"use client";

import { useLiveQuery } from "@tanstack/react-db";
import { Users } from "lucide-react";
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
import { track } from "@/lib/track";

export function MembersDialog({ isOwner }: { readonly isOwner: boolean }) {
  const { members, user, workspaceId } = useBoard();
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
      await navigator.clipboard.writeText(
        `${window.location.origin}/join/${id}`,
      );
      toast.success("Invite link copied. It works for 7 days.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Couldn't copy.");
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
              Anyone with an invite link can join as a member.
            </DialogDescription>
          )}
        </DialogHeader>
        <ul className="space-y-3">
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
                    onClick={() => track(members.delete(person.user_id))}
                  >
                    {person.user_id === user.id ? "Leave" : "Remove"}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
        {isOwner && (
          <DialogFooter>
            <Button onClick={copyInvite}>Copy invite link</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
