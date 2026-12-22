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
