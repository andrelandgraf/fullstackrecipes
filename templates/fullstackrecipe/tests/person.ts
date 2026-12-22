import type { NewTask } from "@/shared/api";

// A signed-in person, talking to the running app like a browser does.
export const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export type Person = Awaited<ReturnType<typeof signUp>>;

export async function signUp(name: string) {
  const response = await fetch(`${APP_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_URL },
    body: JSON.stringify({
      name,
      email: `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`,
      password: crypto.randomUUID(),
    }),
  });
  if (!response.ok) throw new Error(await response.text());
  const { user } = await response.json();
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  return {
    id: String(user.id),
    cookie,
    call: (method: string, path: string, body?: unknown, userId = user.id) =>
      fetch(`${APP_URL}/api${path}`, {
        method,
        redirect: "manual",
        headers: {
          cookie,
          "content-type": "application/json",
          "x-user-id": userId,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
  };
}

export async function createWorkspace(owner: Person) {
  const id = crypto.randomUUID();
  const response = await owner.call("POST", "/workspaces", {
    id,
    name: "Test",
  });
  if (!response.ok) throw new Error(await response.text());
  return id;
}

export async function join(owner: Person, person: Person, workspaceId: string) {
  const invite = await owner.call("POST", `/workspaces/${workspaceId}/invites`);
  const { id } = await invite.json();
  const response = await person.call("POST", `/invites/${id}`);
  if (!response.ok) throw new Error(await response.text());
  return String(id);
}

export const newTask = (workspace_id: string, title = "A task"): NewTask => ({
  id: crypto.randomUUID(),
  workspace_id,
  title,
  status: "todo",
  assignee_id: null,
  due_on: null,
  created_at: new Date(),
});
