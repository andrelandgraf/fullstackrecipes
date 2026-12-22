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
