import { Schema, Struct } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

// The API definition. Browser code may import types from this file, never
// values: a value import would pull Effect into the browser bundle.

const message = { message: Schema.String };

export class Forbidden extends Schema.TaggedError<Forbidden>()(
  "Forbidden",
  message,
  { httpApiStatus: 403 },
) {}
export class NotFound extends Schema.TaggedError<NotFound>()(
  "NotFound",
  message,
  { httpApiStatus: 404 },
) {}
export class Invalid extends Schema.TaggedError<Invalid>()("Invalid", message, {
  httpApiStatus: 422,
}) {}
export class LimitReached extends Schema.TaggedError<LimitReached>()(
  "LimitReached",
  message,
  { httpApiStatus: 429 },
) {}
export class Unavailable extends Schema.TaggedError<Unavailable>()(
  "Unavailable",
  message,
  { httpApiStatus: 503 },
) {}

const error = [
  Forbidden,
  NotFound,
  Invalid,
  LimitReached,
  Unavailable,
] as const;

const Id = Schema.String.check(Schema.isUUID());
const text = (max: number) =>
  Schema.Trimmed.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const batch = <S extends Schema.Top>(item: S) =>
  Schema.Array(item).check(Schema.isMinLength(1), Schema.isMaxLength(100));
const Day = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
  // Turns February 31 into March, so it no longer matches.
  Schema.makeFilter((day) => {
    const date = new Date(`${day}T00:00:00Z`);
    return (
      Number.isFinite(date.getTime()) && date.toISOString().startsWith(day)
    );
  }),
);

/** What every write returns. `null` when no row changed. */
export const Written = Schema.Struct({ txid: Schema.NullOr(Schema.String) });
export type Written = typeof Written.Type;

// Live queries

export const LiveQuery = Schema.Union([
  Schema.Struct({ collection: Schema.Literal("workspaces") }),
  Schema.Struct({
    collection: Schema.Literals(["members", "tasks", "attachments", "digests"]),
    workspace_id: Id,
  }),
]);
export type LiveQuery = typeof LiveQuery.Type;

const live = HttpApiGroup.make("live").add(
  HttpApiEndpoint.post("seal", "/live", {
    payload: LiveQuery,
    success: Schema.Unknown,
    error,
  }),
);

// Workspaces

export const NewWorkspace = Schema.Struct({ id: Id, name: text(60) });
export type NewWorkspace = typeof NewWorkspace.Type;

const workspaces = HttpApiGroup.make("workspaces")
  .add(
    HttpApiEndpoint.post("create", "/workspaces", {
      payload: NewWorkspace,
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.patch("rename", "/workspaces/:id", {
      params: { id: Id },
      payload: Schema.Struct({ name: text(60) }),
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.delete("remove", "/workspaces/:id", {
      params: { id: Id },
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.post("invite", "/workspaces/:id/invites", {
      params: { id: Id },
      success: Schema.Struct({ id: Schema.String }),
      error,
    }),
  )
  .add(
    HttpApiEndpoint.post("join", "/invites/:id", {
      params: { id: Id },
      success: Schema.Struct({ workspace_id: Schema.String }),
      error,
    }),
  )
  .add(
    HttpApiEndpoint.delete("removeMember", "/workspaces/:id/members/:user_id", {
      params: { id: Id, user_id: Schema.String },
      success: Written,
      error,
    }),
  );

// Tasks

const taskFields = {
  title: text(200),
  status: Schema.Literals(["todo", "doing", "done"]),
  assignee_id: Schema.NullOr(Schema.String),
  due_on: Schema.NullOr(Day),
};
export const NewTask = Schema.Struct({
  id: Id,
  workspace_id: Id,
  ...taskFields,
  // From the browser, so tasks keep the order they were typed in.
  created_at: Schema.Date,
});
export type NewTask = typeof NewTask.Type;
export const TaskUpdate = Schema.Struct({
  id: Id,
  changes: Schema.Struct(taskFields).mapFields(Struct.map(Schema.optional)),
});
export type TaskUpdate = typeof TaskUpdate.Type;

const tasks = HttpApiGroup.make("tasks")
  .add(
    HttpApiEndpoint.post("create", "/tasks", {
      payload: Schema.Struct({ tasks: batch(NewTask) }),
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.patch("update", "/tasks", {
      payload: Schema.Struct({ updates: batch(TaskUpdate) }),
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.post("remove", "/tasks/delete", {
      payload: Schema.Struct({ ids: batch(Id) }),
      success: Written,
      error,
    }),
  );

// Attachments

export const NewAttachment = Schema.Struct({
  id: Id,
  workspace_id: Id,
  task_id: Id,
  name: text(200),
});
export type NewAttachment = typeof NewAttachment.Type;
export const UploadTarget = Schema.Struct({
  url: Schema.String,
  fields: Schema.Record(Schema.String, Schema.String),
});
export type UploadTarget = typeof UploadTarget.Type;

const attachments = HttpApiGroup.make("attachments")
  .add(
    HttpApiEndpoint.post("sign", "/attachments/sign", {
      payload: Schema.Struct({
        id: Id,
        workspace_id: Id,
        content_type: text(200),
      }),
      success: UploadTarget,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.post("create", "/attachments", {
      payload: NewAttachment,
      success: Written,
      error,
    }),
  )
  .add(
    HttpApiEndpoint.get("download", "/attachments/:id", {
      params: { id: Id },
      error,
    }),
  )
  .add(
    HttpApiEndpoint.delete("remove", "/attachments/:id", {
      params: { id: Id },
      success: Written,
      error,
    }),
  );

// Assistant

// Text only. An AI SDK message can also carry file URLs, which the server would
// download, and tool results, which a caller could make up.
export const ChatRequest = Schema.Struct({
  workspace_id: Id,
  // Where the user is. Without it, the server uses the day in UTC.
  today: Schema.optional(Day),
  messages: Schema.Array(
    Schema.Struct({
      role: Schema.Literals(["user", "assistant"]),
      content: Schema.String.check(Schema.isMaxLength(8_000)),
    }),
    // The model reads all of it again for every step, so keep it short.
  ).check(Schema.isMinLength(1), Schema.isMaxLength(9)),
});
export type ChatRequest = typeof ChatRequest.Type;

const assistant = HttpApiGroup.make("assistant").add(
  HttpApiEndpoint.post("chat", "/assistant", {
    payload: ChatRequest,
    error,
  }),
);

export const Api = HttpApi.make("app")
  .add(live)
  .add(workspaces)
  .add(tasks)
  .add(attachments)
  .add(assistant)
  .prefix("/api");
