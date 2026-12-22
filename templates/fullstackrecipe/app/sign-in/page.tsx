import { Suspense } from "react";

import { SignInForm } from "@/components/sign-in-form";

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 py-12">
      <Suspense>
        <SignInForm
          next={searchParams.then(({ next }) =>
            typeof next === "string" ? next : "/",
          )}
        />
      </Suspense>
    </main>
  );
}
