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
  created_at: new Date(),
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

  it("keeps invite links when a member leaves", async () => {
    const id = await createWorkspace(owner);
    const inviteId = await join(owner, member, id);
    await member.call("DELETE", `/workspaces/${id}/members/${member.id}`);
    const joined = await outsider.call("POST", `/invites/${inviteId}`);
    expect(joined.status).toBe(200);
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
  const attach = async (person: Person, taskId: string) =>
    (await attachAndKeepAddress(person, taskId)).id;

  /** Uploads "hello", and returns a function that uploads again. */
  const uploadPending = async (
    person: Person,
    file: { id: string; workspace_id: string },
  ) => {
    const signed = await person.call("POST", "/attachments/sign", {
      ...file,
      content_type: "text/plain",
    });
    const { url, fields } = await signed.json();
    const upload = (text: string) => {
      const form = new FormData();
      for (const [name, value] of Object.entries<string>(fields)) {
        form.append(name, value);
      }
      form.append("file", new Blob([text], { type: "text/plain" }));
      return fetch(url, { method: "POST", body: form });
    };
    expect((await upload("hello")).ok).toBe(true);
    return upload;
  };

  const attachAndKeepAddress = async (person: Person, taskId: string) => {
    const file = { id: crypto.randomUUID(), workspace_id: workspaceId };
    const upload = await uploadPending(person, file);
    const created = await person.call("POST", "/attachments", {
      ...file,
      task_id: taskId,
      name: "hello.txt",
    });
    expect(created.status).toBe(200);
    return { id: file.id, upload };
  };

  it("keeps a file as it was when the address is used again", async () => {
    const task = await addTask(owner);
    const { id, upload } = await attachAndKeepAddress(member, task.id);
    await upload("replaced");
    const response = await owner.call("GET", `/attachments/${id}`);
    const file = await fetch(response.headers.get("location") ?? "");
    expect(await file.text()).toBe("hello");
  });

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

  it("attaches a file once when two requests race", async () => {
    const task = await addTask(owner);
    const file = { id: crypto.randomUUID(), workspace_id: workspaceId };
    await uploadPending(member, file);
    const attachOnce = () =>
      member.call("POST", "/attachments", {
        ...file,
        task_id: task.id,
        name: "hello.txt",
      });
    const responses = await Promise.all([attachOnce(), attachOnce()]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 422]);
    const download = await owner.call("GET", `/attachments/${file.id}`);
    const stored = await fetch(download.headers.get("location") ?? "");
    expect(await stored.text()).toBe("hello");
  });

  it("keeps an upload that was refused, for another try", async () => {
    const task = await addTask(owner);
    const file = { id: crypto.randomUUID(), workspace_id: workspaceId };
    await uploadPending(member, file);
    const attach = (task_id: string) =>
      member.call("POST", "/attachments", { ...file, task_id, name: "a.txt" });
    expect((await attach(crypto.randomUUID())).status).toBe(404);
    expect((await attach(task.id)).status).toBe(200);
  });

  it("refuses a file for a task that is gone", async () => {
    const task = await addTask(owner);
    const file = { id: crypto.randomUUID(), workspace_id: workspaceId };
    await uploadPending(member, file);
    await owner.call("POST", "/tasks/delete", { ids: [task.id] });
    const response = await member.call("POST", "/attachments", {
      ...file,
      task_id: task.id,
      name: "hello.txt",
    });
    expect(response.status).toBe(404);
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

  it("stops one person from uploading without end", async () => {
    const person = await signUp("Uploader");
    const workspace_id = await createWorkspace(person);
    // All at once, so this also shows that nobody slips past the limit.
    const responses = await Promise.all(
      Array.from({ length: 25 }, () =>
        person.call("POST", "/attachments/sign", {
          id: crypto.randomUUID(),
          workspace_id,
          content_type: "text/plain",
        }),
      ),
    );
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(20);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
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

One more test needs no app and no database. A task is overdue by the day where the user is, and the test covers two time zones:

```ts title=tests/day.test.ts
import { expect, it } from "vitest";

import { dayOf } from "../lib/day";

it("takes the day from the user's time zone", () => {
  const instant = new Date("2026-12-23T20:00:00Z");
  process.env.TZ = "Pacific/Kiritimati"; // UTC+14
  expect(dayOf(instant)).toBe("2026-12-24");
  process.env.TZ = "America/Los_Angeles"; // UTC-8
  expect(dayOf(new Date("2026-12-24T03:00:00Z"))).toBe("2026-12-23");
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

A new branch has a copy of the data, and its own sign-in, bucket and Realtime. Commit your work and stop `bun run dev` first. `neon checkout` changes `.env.local` to the new branch, and a running server keeps the old values.

```bash
neon checkout test --create
neon neon-auth domain allow-localhost enable --branch test
bun run db:migrate
bun run build
bun run check:bundle
bun run start
```

In a second terminal:

```bash
bun run test
```

Every test passes. Stop the server, go back, and delete the branch:

```bash
neon checkout main
neon branches delete test
```

## Tell your coding agent the rules

You have seen the reasons for these rules in the recipes. Your agent hasn't, once you start a new session. `next dev` maintains the two marked blocks at the end.

```md title=AGENTS.md
# Working on this app

Next.js, Effect, TanStack DB and Neon Realtime all change quickly, so check the installed version in `node_modules` before you write against an API.

## Rules

- Components read and write collections in `collections/`. They don't call `fetch`. The exceptions are invites and the assistant, which aren't rows.
- Access rules live in queries. Every live query in `server/realtime.ts` joins the user's own `members` row, and every write calls `requireMember` or `requireOwner` in the same transaction. Keep row-level security off: Realtime rejects tables that use it.
- A write returns the transaction id from its own `RETURNING`, or `null` when nothing changed.
- Read the session with `getUser()` in a page or route handler, before any Effect runs. Next.js request functions throw to signal a dynamic page, and an Effect would turn that into a failure.
- Browser code imports only types from `shared/` and `server/`. `bun run check:bundle` fails otherwise.
- `effect` is pinned to an exact version, because its HTTP API modules may change in a minor release.
- Column names and their keys in `server/db/schema.ts` are snake_case. Live rows are keyed by column name.
- After changing `neon.ts`, run `neon deploy`. After changing the schema, run `bun run db:generate` and `bun run db:migrate`.

## Before you finish

Run `bun run typecheck`, `bun run fmt`, and `bun run test` against a running app. Try the change in two browser windows signed in as two people.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
```

## Deploy to Vercel

You have developed on the `main` branch of your Neon project so far. From here on, it is production. Keep working on a branch of your own, which you create with `neon checkout dev --create`.

1. Push the repository to GitHub and import it at [vercel.com/new](https://vercel.com/new).
2. Add the variables from `.env.example` to the Vercel project for Production, except `DATABASE_URL_UNPOOLED`, which is only for migrations. Take the values from `.env.local` while `main` is checked out, and create a new `NEON_AUTH_COOKIE_SECRET`.
3. In the project settings, choose the function region closest to your Neon project. For `aws-us-east-2` that is `cle1`. Every request talks to the database several times, so distance adds up.
4. Deploy, and note the address.
5. Tell Neon about the address:

   ```bash
   neon checkout main
   neon neon-auth domain add https://my-app.vercel.app
   neon neon-auth domain allow-localhost disable
   neon realtime enable --allowed-origin https://my-app.vercel.app
   ```

   Sign-in and Realtime on `main` now work on this address only, and later deploys keep it. Your `dev` branch still allows localhost, because you created it before. A branch you create from now on copies the settings from `main`. On your machine, sign-in then fails with "Invalid origin", and live updates don't arrive. Allow localhost right after you create one:

   ```bash
   neon neon-auth domain allow-localhost enable --branch my-new-branch
   neon realtime enable --branch my-new-branch --allowed-origin http://localhost:3000
   ```

6. For later changes, check out `main` first. Run `bun run db:migrate` when the schema changed, before you deploy the code that needs it. Run `neon deploy --update-existing` when `neon.ts` or the digest changed, because Vercel doesn't deploy those. `--update-existing` lets the deploy change a setting the branch already has.

### Preview deployments

Give previews a Neon branch of their own, so they never write to production data:

```bash
neon branch create --name preview --parent main
neon credentials create --branch preview --name vercel-preview \
  --scope storage:read --scope storage:write --scope ai_gateway:invoke
neon env pull --branch preview --file .env.preview
```

Add the values from `.env.preview` to the Vercel project for Preview, with another new `NEON_AUTH_COOKIE_SECRET`. `neon env pull` writes the storage and AI Gateway credentials of `main`, which also reach production. Replace them with the ones `neon credentials create` printed, which only work on `preview`: the token id is `AWS_ACCESS_KEY_ID`, the S3 secret is `AWS_SECRET_ACCESS_KEY`, and the API token is `NEON_AI_GATEWAY_TOKEN`.

Sign-in and Realtime only work on addresses you add. Vercel gives each Git branch an address that stays the same, such as `my-app-git-my-branch-my-team.vercel.app`. Add that one to the `preview` branch:

```bash
neon neon-auth domain add https://my-app-git-my-branch-my-team.vercel.app --branch preview
neon realtime enable --branch preview --allowed-origin https://my-app-git-my-branch-my-team.vercel.app
```

The second command replaces the list, so repeat `--allowed-origin` for every address you still need. When a branch changes the schema, check out `preview` and run `bun run db:migrate` there too.

## Check

Open the deployed app and go through the check of [the board recipe](/recipes/project-board) again. If changes only appear after a reload, Realtime doesn't allow the address. Run `neon realtime enable` with it, as in step 5.

That is the whole app. Nothing updates it from here, so change whatever you like.
