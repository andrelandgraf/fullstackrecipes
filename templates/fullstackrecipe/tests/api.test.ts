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
      today: "2026-12-31",
      messages: [{ role: "user", content: "What is overdue?" }],
    });
    expect(response.status).toBe(404);
  });

  it("only accepts text", async () => {
    const response = await owner.call("POST", "/assistant", {
      workspace_id: workspaceId,
      today: "2026-12-31",
      messages: [
        { role: "user", content: [{ type: "file", url: "http://localhost" }] },
      ],
    });
    expect(response.status).toBe(400);
  });
});
