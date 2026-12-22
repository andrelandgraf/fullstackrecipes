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
