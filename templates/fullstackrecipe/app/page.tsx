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
