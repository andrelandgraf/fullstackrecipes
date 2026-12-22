The tests are about access: who can see and change what. They sign up real people and send real requests to the running app, on a Neon branch you throw away. Nothing is mocked, because the rules live in the queries.

## Add the tests

```bash
bun add -d vitest@^5.1.2
npm pkg set scripts.test="vitest run" scripts.check:bundle="node scripts/check-bundle.mts"
```

```ts title=vitest.config.mts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000 },
});
```

```ts title=tests/person.ts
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
});
```

```ts title=tests/api.test.ts
import { beforeAll, describe, expect, it } from "vitest";

import {
  APP_URL,
  createWorkspace,
  join,
  newTask,
  type Person,
  signUp,
} from "./person";

let owner: Person;
let member: Person;
let outsider: Person;
let workspaceId: string;

beforeAll(async () => {
  [owner, member, outsider] = await Promise.all([
    signUp("Owner"),
    signUp("Member"),
    signUp("Outsider"),
  ]);
  workspaceId = await createWorkspace(owner);
  await join(owner, member, workspaceId);
});

const addTask = async (person: Person, task = newTask(workspaceId)) => {
  const response = await person.call("POST", "/tasks", { tasks: [task] });
  expect(response.status).toBe(200);
  return task;
};

describe("session", () => {
  it("rejects a request without a session", async () => {
    const response = await fetch(`${APP_URL}/api/tasks`, { method: "POST" });
    expect(response.status).toBe(401);
  });

  it("rejects a page that was loaded for another user", async () => {
    const body = { tasks: [newTask(workspaceId)] };
    const response = await owner.call("POST", "/tasks", body, member.id);
    expect(response.status).toBe(401);
  });

  it("keeps concurrent requests of two users apart", async () => {
    const theirs = await createWorkspace(outsider);
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        i % 2
          ? owner.call("POST", "/tasks", { tasks: [newTask(workspaceId)] })
          : outsider.call("POST", "/tasks", { tasks: [newTask(theirs)] }),
      ),
    );
    expect(new Set(results.map(({ status }) => status))).toEqual(
      new Set([200]),
    );
  });
});

describe("tasks", () => {
  it("writes a batch in one transaction", async () => {
    const tasks = [newTask(workspaceId), newTask(workspaceId)];
    const response = await member.call("POST", "/tasks", { tasks });
    expect(await response.json()).toEqual({
      txid: expect.stringMatching(/^\d+$/),
    });
  });

  it("writes nothing when one item of a batch is refused", async () => {
    const mine = newTask(workspaceId);
    const foreign = newTask(crypto.randomUUID());
    const refused = await owner.call("POST", "/tasks", {
      tasks: [mine, foreign],
    });
    expect(refused.status).toBe(404);
    const missing = await owner.call("PATCH", "/tasks", {
      updates: [{ id: mine.id, changes: { title: "Changed" } }],
    });
    expect(missing.status).toBe(404);
  });

  it("hides a workspace from people outside it", async () => {
    const task = await addTask(owner);
    const create = await outsider.call("POST", "/tasks", {
      tasks: [newTask(workspaceId)],
    });
    const update = await outsider.call("PATCH", "/tasks", {
      updates: [{ id: task.id, changes: { title: "Mine now" } }],
    });
    const remove = await outsider.call("POST", "/tasks/delete", {
      ids: [task.id],
    });
    expect([create.status, update.status, remove.status]).toEqual([
      404, 404, 404,
    ]);
  });

  it("only assigns people in the workspace", async () => {
    const task = await addTask(owner);
    const assign = (assignee_id: string) =>
      owner.call("PATCH", "/tasks", {
        updates: [{ id: task.id, changes: { assignee_id } }],
      });
    expect((await assign(member.id)).status).toBe(200);
    expect((await assign(outsider.id)).status).toBe(422);
  });

  it("rejects input that breaks the schema", async () => {
    const response = await owner.call("POST", "/tasks", {
      tasks: [newTask(workspaceId, "   ")],
    });
    expect(response.status).toBe(400);
    const impossible = await owner.call("POST", "/tasks", {
      tasks: [{ ...newTask(workspaceId), due_on: "2026-02-31" }],
    });
    expect(impossible.status).toBe(400);
  });

  it("refuses an id that is already taken", async () => {
    const task = await addTask(owner);
    const again = await owner.call("POST", "/tasks", { tasks: [task] });
    expect(again.status).toBe(422);
  });

  it("reports an empty change as unchanged", async () => {
    const task = await addTask(owner);
    const response = await owner.call("PATCH", "/tasks", {
      updates: [{ id: task.id, changes: {} }],
    });
    expect(await response.json()).toEqual({ txid: null });
  });
});

describe("workspaces", () => {
  it("lets only the owner rename, invite and delete", async () => {
    const path = `/workspaces/${workspaceId}`;
    const responses = await Promise.all([
      member.call("PATCH", path, { name: "Taken over" }),
      member.call("POST", `${path}/invites`),
      member.call("DELETE", path),
      member.call("DELETE", `${path}/members/${owner.id}`),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
  });

  it("refuses an unknown invite", async () => {
    const response = await outsider.call(
      "POST",
      `/invites/${crypto.randomUUID()}`,
    );
    expect(response.status).toBe(404);
  });

  it("cuts off a removed member, their tasks and the invite link", async () => {
    const id = await createWorkspace(owner);
    const inviteId = await join(owner, member, id);
    await addTask(owner, { ...newTask(id), assignee_id: member.id });
    const removed = await owner.call(
      "DELETE",
      `/workspaces/${id}/members/${member.id}`,
    );
    expect(removed.status).toBe(200);
    const after = await member.call("POST", "/tasks", { tasks: [newTask(id)] });
    expect(after.status).toBe(404);
    const rejoin = await member.call("POST", `/invites/${inviteId}`);
    expect(rejoin.status).toBe(404);
  });

  it("keeps the owner in the workspace", async () => {
    const response = await owner.call(
      "DELETE",
      `/workspaces/${workspaceId}/members/${owner.id}`,
    );
    expect(response.status).toBe(422);
  });
});

describe("attachments", () => {
  const attach = async (person: Person, taskId: string) => {
    const file = { id: crypto.randomUUID(), workspace_id: workspaceId };
    const signed = await person.call("POST", "/attachments/sign", {
      ...file,
      content_type: "text/plain",
    });
    const { url, fields } = await signed.json();
    const form = new FormData();
    for (const [name, value] of Object.entries<string>(fields)) {
      form.append(name, value);
    }
    form.append("file", new Blob(["hello"], { type: "text/plain" }));
    expect((await fetch(url, { method: "POST", body: form })).ok).toBe(true);
    const created = await person.call("POST", "/attachments", {
      ...file,
      task_id: taskId,
      name: "hello.txt",
    });
    expect(created.status).toBe(200);
    return file.id;
  };

  it("serves a file to members only", async () => {
    const id = await attach(member, (await addTask(owner)).id);
    const allowed = await owner.call("GET", `/attachments/${id}`);
    expect(allowed.status).toBe(302);
    const file = await fetch(allowed.headers.get("location") ?? "");
    expect(await file.text()).toBe("hello");
    expect(file.headers.get("content-disposition")).toContain("attachment");
    const denied = await outsider.call("GET", `/attachments/${id}`);
    expect(denied.status).toBe(404);
  });

  it("won't replace a file that exists", async () => {
    const id = await attach(owner, (await addTask(owner)).id);
    const response = await member.call("POST", "/attachments/sign", {
      id,
      workspace_id: workspaceId,
      content_type: "text/plain",
    });
    expect(response.status).toBe(422);
  });

  it("lets a member delete only their own file", async () => {
    const task = await addTask(owner);
    const theirs = await attach(owner, task.id);
    const mine = await attach(member, task.id);
    const refused = await member.call("DELETE", `/attachments/${theirs}`);
    const deleted = await member.call("DELETE", `/attachments/${mine}`);
    expect([refused.status, deleted.status]).toEqual([403, 200]);
  });

  it("refuses a row without an uploaded file", async () => {
    const response = await owner.call("POST", "/attachments", {
      id: crypto.randomUUID(),
      workspace_id: workspaceId,
      task_id: (await addTask(owner)).id,
      name: "missing.txt",
    });
    expect(response.status).toBe(422);
  });

  it("won't sign uploads for outsiders", async () => {
    const response = await outsider.call("POST", "/attachments/sign", {
      id: crypto.randomUUID(),
      workspace_id: workspaceId,
      content_type: "text/plain",
    });
    expect(response.status).toBe(404);
  });
});

describe("assistant", () => {
  it("won't talk about someone else's board", async () => {
    const response = await outsider.call("POST", "/assistant", {
      workspace_id: workspaceId,
      messages: [{ role: "user", content: "What is overdue?" }],
    });
    expect(response.status).toBe(404);
  });

  it("only accepts text", async () => {
    const response = await owner.call("POST", "/assistant", {
      workspace_id: workspaceId,
      messages: [
        { role: "user", content: [{ type: "file", url: "http://localhost" }] },
      ],
    });
    expect(response.status).toBe(400);
  });
});
```

This script reads the production build and fails when Effect is in it:

```ts title=scripts/check-bundle.mts
// Fails when Effect ends up in the browser bundle. That happens when browser
// code imports a value, instead of a type, from shared/ or server/.
import { readdir, readFile } from "node:fs/promises";

const root = ".next/static";
const leaks: string[] = [];
for (const file of await readdir(root, { recursive: true })) {
  if (!file.endsWith(".js")) continue;
  if ((await readFile(`${root}/${file}`, "utf8")).includes("~effect/")) {
    leaks.push(file);
  }
}
if (leaks.length > 0) {
  console.error("Effect is in the browser bundle:", leaks.join(", "));
  process.exit(1);
}
console.log("The browser bundle has no Effect in it.");
```

## Run them on a throwaway branch

A new branch has a copy of the data, and its own sign-in, bucket and Realtime. Commit your work first. `neon checkout` changes `.env.local` to the new branch.

```bash
neon checkout test --create
bun run db:migrate
bun run build
bun run check:bundle
bun run start
```

In a second terminal:

```bash
bun run test
```

Every test passes. Then go back and delete the branch:

```bash
neon checkout main
neon branches delete test
```

## Deploy to Vercel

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

1. Push the repository to GitHub and import it at [vercel.com/new](https://vercel.com/new).
2. Add every variable from `.env.example` to the Vercel project. Take the values from `.env.local`, and create a new `NEON_AUTH_COOKIE_SECRET` for production. `DATABASE_URL_UNPOOLED` is only for migrations, so the app doesn't need it.
3. Deploy, and note the address.
4. Add the address to `allowedOrigins` in `neon.ts`, then tell Neon about it:

   ```bash
   neon deploy
   neon neon-auth domain add https://my-app.vercel.app
   ```

5. When the schema changes, run `bun run db:migrate` against the production branch before you deploy the code that needs it.

Preview deployments get a new address each time. Realtime and sign-in only work on the ones you add.

## Check

Open the deployed app and go through the check of [the board recipe](/recipes/project-board) again. If changes only appear after a reload, the address is missing from `allowedOrigins`.

That is the whole app. Change what you like: the code is yours, and nothing updates it from here.
