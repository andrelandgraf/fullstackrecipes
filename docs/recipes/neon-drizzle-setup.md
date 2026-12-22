The database is Lakebase Postgres on [Neon](https://neon.com). You develop against a real Neon branch instead of a database on your machine, so sign-in, live queries and files behave the same as in production.

## Link a Neon project

```bash
npm install -g neon
neon login
neon projects create --name my-app --region-id aws-us-east-2
neon link
```

Use `aws-us-east-2`, or another region that has [Realtime, Object Storage, Functions and the AI Gateway](https://neon.com/docs/introduction/regions#product-availability). You can't move a project later. `neon link` asks which project to use, records it in `.neon`, and writes the connection strings to `.env.local`. A script or a coding agent can't answer, so it runs `neon link --org-id <org-id> --project-id <project-id> -y`.

`neon.ts` declares which Neon services the app uses. It is empty for now, because every branch has Postgres. The next recipes add to it, and `neon deploy` applies it.

```bash
bun add @neon/config@^1.18.2
```

```ts title=neon.ts
import { defineConfig } from "@neon/config/v1";

export default defineConfig({});
```

## Add Drizzle

```bash
bun add drizzle-orm@^0.45.4 pg@^8.23.1
bun add -d drizzle-kit@^0.31.11 @types/pg@^8.15.6 @next/env@16.5.3
npm pkg set scripts.db:generate="drizzle-kit generate" scripts.db:migrate="drizzle-kit migrate"
```

Migrations use the direct connection. The pooled one, `DATABASE_URL`, is for the app.

```ts title=drizzle.config.ts
import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";

loadEnvConfig(process.cwd());

const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) {
  throw new Error("DATABASE_URL_UNPOOLED is missing. Run `neon env pull`.");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/db/schema.ts",
  out: "./server/db/migrations",
  // What pg already does for `require`, spelled out so it stops warning.
  dbCredentials: { url: url.replace("sslmode=require", "sslmode=verify-full") },
});
```

## Describe the tables

This is the data model of the whole app:

- `members` connects people to workspaces. Its row decides what someone may see, so every other table has a `workspace_id` to join on.
- Ids of workspaces, tasks and attachments come from the browser. A new task can be on screen under its final id before the server has it.
- `tasks.assignee_id` references a member of the same workspace, not just any user.
- `digests` has one row per workspace and day, so writing it twice changes nothing.
- `usage` counts what costs you money, such as uploads and questions to the assistant.

```ts title=server/db/schema.ts
import {
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Keys are snake_case like the columns. A live query returns rows keyed by
// column name, so a camelCase key would differ between server and live rows.
const created_at = timestamp({ withTimezone: true }).notNull().defaultNow();

export const workspaces = pgTable("workspaces", {
  id: uuid().primaryKey(),
  name: text().notNull(),
  created_at,
});

const workspace_id = uuid()
  .notNull()
  .references(() => workspaces.id, { onDelete: "cascade" });

export const members = pgTable(
  "members",
  {
    workspace_id,
    // The Managed Better Auth user id, always taken from the session.
    user_id: text().notNull(),
    role: text({ enum: ["owner", "member"] }).notNull(),
    name: text().notNull(),
    email: text().notNull(),
    created_at,
  },
  (t) => [
    primaryKey({ columns: [t.workspace_id, t.user_id] }),
    index().on(t.user_id),
  ],
);

export const invites = pgTable(
  "invites",
  {
    // Random and unguessable: whoever has the link can join.
    id: uuid().primaryKey().defaultRandom(),
    workspace_id,
    expires_at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.workspace_id)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid().primaryKey(),
    workspace_id,
    title: text().notNull(),
    status: text({ enum: ["todo", "doing", "done"] }).notNull(),
    assignee_id: text(),
    due_on: date({ mode: "string" }),
    completed_at: timestamp({ withTimezone: true }),
    created_at,
  },
  (t) => [
    // Lets attachments reference a task together with its workspace.
    unique().on(t.workspace_id, t.id),
    foreignKey({
      columns: [t.workspace_id, t.assignee_id],
      foreignColumns: [members.workspace_id, members.user_id],
    }),
  ],
);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid().primaryKey(),
    workspace_id,
    task_id: uuid().notNull(),
    name: text().notNull(),
    // Where the file is in the bucket.
    file_key: text().notNull(),
    size: integer().notNull(),
    uploaded_by: text().notNull(),
    created_at,
  },
  (t) => [
    index().on(t.workspace_id),
    index().on(t.task_id),
    foreignKey({
      columns: [t.workspace_id, t.task_id],
      foreignColumns: [tasks.workspace_id, tasks.id],
    }).onDelete("cascade"),
  ],
);

export const digests = pgTable(
  "digests",
  {
    workspace_id,
    day: date({ mode: "string" }).notNull(),
    completed: integer().notNull(),
    open: integer().notNull(),
    overdue: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspace_id, t.day] })],
);

// How often someone used what costs money, per day. See server/limits.ts.
export const usage = pgTable(
  "usage",
  {
    day: date({ mode: "string" }).notNull(),
    kind: text().notNull(),
    user_id: text().notNull(),
    count: integer().notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.day, t.kind, t.user_id] })],
);
```

Row-level security stays off. Neon Realtime rejects tables that use it, so the server checks access in its queries instead.

## Check

```bash
bun run db:generate --name init
bun run db:migrate
neon psql -- -c "\dt"
```

The list has `workspaces`, `members`, `invites`, `tasks`, `attachments`, `digests` and `usage`. Commit `server/db/migrations` together with the schema.
