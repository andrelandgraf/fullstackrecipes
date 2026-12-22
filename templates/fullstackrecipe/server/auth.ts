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
