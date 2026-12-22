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
