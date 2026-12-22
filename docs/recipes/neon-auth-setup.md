Managed Better Auth runs the auth server for you and keeps users and sessions in the `neon_auth` schema of your database. The app has a sign-in form, a route that forwards to that server, and one function that returns the current user. The package handles cookies and tokens.

## Turn it on

```bash
bun add @neon/auth@^0.9.0 server-only@^0.0.1
bun add --exact effect@4.2.1
```

```ts title=neon.ts
import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
});
```

```bash
neon deploy
printf 'NEON_AUTH_COOKIE_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env.local
```

`neon deploy` adds `NEON_AUTH_BASE_URL` to `.env.local` and may print setup steps of its own. Skip those, because this recipe covers them. The cookie secret is yours to create. It signs the cached session. `neon env pull` keeps it when it updates the other variables.

This file lists every variable of the finished app. Commit it, so others know what to set:

```text title=.env.example
# `neon deploy` and `neon env pull` write these to .env.local.
DATABASE_URL=
DATABASE_URL_UNPOOLED=
NEON_AUTH_BASE_URL=
NEON_REALTIME_URL=
NEON_REALTIME_SECRET=
NEON_AI_GATEWAY_BASE_URL=
NEON_AI_GATEWAY_TOKEN=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_ENDPOINT_URL_S3=
AWS_REGION=

# Yours to create, once per environment: openssl rand -base64 32
NEON_AUTH_COOKIE_SECRET=
```

## Read the current user

`CurrentUser` is an Effect service. The next recipe gives it to the API. `getUser` is plain Next.js code, for pages and route handlers.

```ts title=server/auth.ts
import "server-only";

import { createNeonAuth } from "@neon/auth/next/server";
import { Context } from "effect";
import { connection } from "next/server";

export class CurrentUser extends Context.Service<
  CurrentUser,
  { readonly id: string; readonly name: string; readonly email: string }
>()("app/CurrentUser") {}

let instance: ReturnType<typeof createNeonAuth> | undefined;

// Created on first use, so `next build` needs no secrets.
export function getAuth() {
  return (instance ??= createNeonAuth({
    baseUrl: required("NEON_AUTH_BASE_URL"),
    cookies: { secret: required("NEON_AUTH_COOKIE_SECRET") },
  }));
}

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. See .env.example.`);
  return value;
}

/** The signed-in user, or null. Call it outside of Effect. */
export async function getUser(): Promise<CurrentUser["Service"] | null> {
  await connection(); // Stops here while `next build` prerenders the shell.
  const { data, error } = await getAuth().getSession();
  if (error) console.warn("getSession failed", error.code);
  if (!data?.user) return null;
  const { id, name, email } = data.user;
  return { id, name, email };
}
```

## Connect the browser

The form talks to `/api/auth` on your own domain, and this route forwards to Managed Better Auth.

```ts title=app/api/auth/[...path]/route.ts
import { getAuth } from "@/server/auth";

type Handler = ReturnType<ReturnType<typeof getAuth>["handler"]>;

// The Managed Better Auth proxy. The folder must be called [...path].
export const GET: Handler["GET"] = (...args) =>
  getAuth()
    .handler()
    .GET(...args);
export const POST: Handler["POST"] = (...args) =>
  getAuth()
    .handler()
    .POST(...args);
```

```ts title=lib/auth-client.ts
"use client";

import { createAuthClient } from "@neon/auth/next";

export const authClient = createAuthClient();
```

The proxy sends signed-out visitors to the sign-in page and remembers where they wanted to go. It is a convenience. The page and the API still check the session themselves.

```ts title=proxy.ts
import type { NextRequest } from "next/server";

import { getAuth } from "@/server/auth";

// Sends signed-out visitors to the sign-in page. This is not the access check:
// pages and API routes read the session themselves.
export default function proxy(request: NextRequest) {
  const next = encodeURIComponent(request.nextUrl.pathname);
  return getAuth().middleware({ loginUrl: `/sign-in?next=${next}` })(request);
}

export const config = { matcher: ["/", "/w/:path*", "/join/:path*"] };
```

## Build the sign-in page

After signing in, the form loads the next page in full. That way nothing from an earlier session stays in memory.

```tsx title=components/sign-in-form.tsx
"use client";

import { type FormEvent, use, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

export function SignInForm({ next }: { readonly next: Promise<string> }) {
  const target = use(next);
  const [isNew, setIsNew] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setPending(true);
    setError(null);
    try {
      const result = isNew
        ? await authClient.signUp.email({
            email,
            password,
            name: String(form.get("name")),
          })
        : await authClient.signIn.email({ email, password });
      if (result.error) throw new Error(result.error.message);
    } catch (cause) {
      // The client throws for a wrong password, although its types say it
      // returns the error.
      setPending(false);
      setError(cause instanceof Error ? cause.message : "Couldn't sign in.");
      return;
    }
    // A full page load, so nothing of an earlier session stays in memory.
    window.location.assign(safeUrl(target));
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {isNew ? "Create your account" : "Sign in to your board"}
      </h1>
      <FieldGroup className="gap-4">
        {isNew && (
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" autoComplete="name" required />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={isNew ? "new-password" : "current-password"}
            minLength={8}
            required
          />
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" size="lg" disabled={pending}>
          {isNew ? "Create account" : "Sign in"}
        </Button>
      </FieldGroup>
      <p className="text-sm text-muted-foreground">
        {isNew ? "Already have an account?" : "New here?"}{" "}
        <button
          type="button"
          className="font-medium text-foreground underline underline-offset-4"
          onClick={() => {
            setIsNew(!isNew);
            setError(null);
          }}
        >
          {isNew ? "Sign in" : "Create an account"}
        </button>
      </p>
    </form>
  );
}

/** Only pages of this app. `next` comes from the URL, so anyone can set it. */
function safeUrl(next: string) {
  const { origin } = window.location;
  if (!URL.canParse(next, origin)) return "/";
  const url = new URL(next, origin);
  // The full address: a path like "//example.com" would leave the app.
  return url.origin === origin ? url.href : "/";
}
```

```tsx title=app/sign-in/page.tsx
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
```

```tsx title=app/page.tsx
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getUser } from "@/server/auth";

export default function HomePage() {
  return (
    <Suspense>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const user = await getUser();
  if (!user) redirect("/sign-in");
  return (
    <main className="mx-auto w-full max-w-sm px-6 pt-[20dvh]">
      <h1 className="text-2xl font-semibold tracking-tight">
        Hello, {user.name}
      </h1>
    </main>
  );
}
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

1. Open <http://localhost:3000>. You land on `/sign-in`.
2. Create an account. The page greets you by name.
3. In a private window, sign in with a wrong password. The form says so and stays usable.

Password reset, email verification and social sign-in aren't part of this app. [Managed Better Auth](https://neon.com/docs/auth/overview) supports them. Before real people sign up, go through its [production checklist](https://neon.com/docs/auth/production-checklist).
