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
