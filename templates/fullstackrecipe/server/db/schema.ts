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
