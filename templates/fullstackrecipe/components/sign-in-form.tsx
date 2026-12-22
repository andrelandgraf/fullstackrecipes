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
