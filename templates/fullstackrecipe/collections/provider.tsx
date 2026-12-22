"use client";

import { createRealtimeClient } from "@neon/realtime/client";
import { drizzleParsers } from "@neon/realtime-drizzle/client";
import { DbClient, DbProvider } from "@tanstack/react-db";
import { createContext, type ReactNode, use, useState } from "react";

import type { CurrentUser } from "@/server/auth";
import type { Board, Live, Workspace } from "@/server/realtime";
import { attachmentsCollection } from "./attachments";
import { digestsCollection } from "./digests";
import { membersCollection } from "./members";
import { tasksCollection } from "./tasks";
import { workspacesCollection } from "./workspaces";

type User = CurrentUser["Service"];

type Props = {
  readonly user: User;
  readonly realtimeUrl: string;
  readonly workspaces: Live<Workspace>;
};

// The server resolved the session before it rendered these, so every
// collection belongs to `user`. Nothing here runs at module load. Render them
// with `key={user.id + workspaceId}`, so a different page starts clean.

function createClient({ user, realtimeUrl, workspaces }: Props) {
  const db = new DbClient({
    // Connects when the first collection starts to sync, in the browser only.
    realtime: createRealtimeClient({
      url: realtimeUrl,
      parsers: { ...drizzleParsers },
    }),
  });
  const collection = db.collection(
    workspacesCollection(user.id, workspaces.query),
    { initialData: workspaces.rows },
  );
  return { db, user, workspaces: collection };
}

function createBoard(props: Props & { workspaceId: string; board: Board }) {
  const { board, user, workspaceId } = props;
  const client = createClient(props);
  return {
    ...client,
    workspaceId,
    members: client.db.collection(
      membersCollection(user.id, workspaceId, board.members.query),
      { initialData: board.members.rows },
    ),
    tasks: client.db.collection(
      tasksCollection(user.id, workspaceId, board.tasks.query),
      { initialData: board.tasks.rows },
    ),
    attachments: client.db.collection(
      attachmentsCollection(user.id, workspaceId, board.attachments.query),
      { initialData: board.attachments.rows },
    ),
    digests: client.db.collection(
      digestsCollection(user.id, workspaceId, board.digests.query),
      { initialData: board.digests.rows },
    ),
  };
}

const AccountContext = createContext<ReturnType<typeof createClient> | null>(
  null,
);
const BoardContext = createContext<ReturnType<typeof createBoard> | null>(null);

export function AccountProvider({
  children,
  ...props
}: Props & { readonly children: ReactNode }) {
  const [value] = useState(() => createClient(props));
  return (
    <DbProvider client={value.db}>
      <AccountContext value={value}>{children}</AccountContext>
    </DbProvider>
  );
}

export function BoardProvider({
  children,
  ...props
}: Props & {
  readonly workspaceId: string;
  readonly board: Board;
  readonly children: ReactNode;
}) {
  const [value] = useState(() => createBoard(props));
  return (
    <DbProvider client={value.db}>
      <AccountContext value={value}>
        <BoardContext value={value}>{children}</BoardContext>
      </AccountContext>
    </DbProvider>
  );
}

/** The signed-in user and their workspaces. */
export function useAccount() {
  const value = use(AccountContext);
  if (!value) throw new Error("Render this inside a provider.");
  return value;
}

/** Everything on the open board. */
export function useBoard() {
  const value = use(BoardContext);
  if (!value) throw new Error("Render this inside <BoardProvider>.");
  return value;
}
