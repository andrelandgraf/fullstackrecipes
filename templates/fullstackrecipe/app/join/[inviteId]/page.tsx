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
