Files go from the browser straight to a private [Object Storage](https://neon.com/docs/storage/overview) bucket. The bucket's credential can read everything in it, so it stays on the server. The browser gets an address for one file, for a short time.

1. The browser asks for an upload address. The server checks membership and signs one that accepts up to 10 MB.
2. The browser uploads the file.
3. The browser asks for the row. The server checks membership again, reads the size from the stored file instead of believing the browser, and copies the file to its final place. The upload address keeps working for two minutes, and it can't reach that place. The upload itself goes away once the row exists, so a request that failed can be sent again.

## Create the bucket

```diff title=neon.ts
 export default defineConfig({
   auth: true,
+  buckets: { attachments: {} },
   preview: {
     realtime: {
```

```bash
neon deploy
bun add files-sdk@^3.2.2 @aws-sdk/client-s3 @aws-sdk/s3-presigned-post @aws-sdk/s3-request-presigner
```

## Add the storage service

```ts title=server/storage.ts
import { Context, Effect, Layer } from "effect";
import { Files, FilesError } from "files-sdk";
import { neon } from "files-sdk/neon";

import { Invalid, Unavailable } from "@/shared/api";

const MAX_BYTES = 10 * 1024 * 1024;

type FileRef = { readonly id: string; readonly workspace_id: string };

// An upload address works more than once until it expires. So uploads land
// here, and `accept` copies them to a key that no browser can write to. The
// server checked the workspace id, so a file uploaded to one workspace can't
// be attached in another.
const PENDING = "pending/";
const pendingKeyOf = (file: FileRef) =>
  `${PENDING}${file.workspace_id}/${file.id}`;

// The bucket is private and its credential can read everything in it, so the
// browser only ever gets a URL for one file, for a short time.
export class Storage extends Context.Service<
  Storage,
  {
    readonly signUpload: (
      file: FileRef,
      contentType: string,
    ) => Effect.Effect<
      { url: string; fields: Record<string, string> },
      Unavailable
    >;
    /** Copies an uploaded file to its own key. */
    readonly accept: (
      file: FileRef,
    ) => Effect.Effect<{ key: string; size: number }, Invalid | Unavailable>;
    readonly signDownload: (
      key: string,
      name: string,
    ) => Effect.Effect<string, Unavailable>;
    readonly remove: (keys: readonly string[]) => Effect.Effect<void>;
    readonly removeUpload: (file: FileRef) => Effect.Effect<void>;
    /** Deletes uploads from before `date` that were never attached. */
    readonly removeUploads: (date: Date) => Effect.Effect<number, Unavailable>;
  }
>()("app/Storage", {
  make: Effect.gen(function* () {
    // Reads the AWS_* variables that `neon env pull` writes.
    const files = yield* Effect.sync(
      () => new Files({ adapter: neon({ bucket: "attachments" }) }),
    );
    const call = <A>(run: () => Promise<A>) =>
      Effect.tryPromise({ try: run, catch: (cause) => cause }).pipe(
        Effect.tapError((cause) =>
          Effect.logError("Storage failed", describe(cause)),
        ),
        Effect.mapError(
          () => new Unavailable({ message: "File storage is unavailable." }),
        ),
      );

    const deleteAll = async (keys: string[]) => {
      if (keys.length === 0) return;
      const { errors } = await files.delete(keys);
      if (errors?.length) throw errors;
    };
    // The rows are settled, so a failure here only leaves unused bytes.
    const remove = (keys: readonly string[]) =>
      call(() => deleteAll([...keys])).pipe(
        Effect.ignore,
        Effect.withSpan("storage.remove"),
      );

    return {
      signUpload: (file, contentType) =>
        call(async () => {
          const target = await files.signedUploadUrl(pendingKeyOf(file), {
            expiresIn: 120,
            contentType,
            minSize: 1,
            maxSize: MAX_BYTES,
          });
          // A size limit needs a POST policy. A PUT URL can't carry one.
          if (target.method !== "POST") throw new Error("Expected a POST URL.");
          return { url: target.url, fields: target.fields };
        }).pipe(Effect.withSpan("storage.sign_upload")),
      accept: (file) =>
        call(async () => {
          // A new key each time, so two calls for one upload can't replace
          // each other's file.
          const key = `${file.workspace_id}/${crypto.randomUUID()}`;
          try {
            const { size } = await files.head(pendingKeyOf(file));
            await files.copy(pendingKeyOf(file), key);
            return { key, size };
          } catch (cause) {
            if (cause instanceof FilesError && cause.code === "NotFound") {
              return null;
            }
            throw cause;
          }
        }).pipe(
          Effect.flatMap((accepted) =>
            accepted
              ? Effect.succeed(accepted)
              : Effect.fail(new Invalid({ message: "The upload is missing." })),
          ),
          Effect.withSpan("storage.accept"),
        ),
      signDownload: (key, name) =>
        call(() =>
          files.url(key, {
            expiresIn: 60,
            // Always a download, so an uploaded HTML file never renders.
            responseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
          }),
        ).pipe(Effect.withSpan("storage.sign_download")),
      remove,
      removeUpload: (file) => remove([pendingKeyOf(file)]),
      removeUploads: (date) =>
        call(async () => {
          const old: string[] = [];
          for await (const file of files.listAll({ prefix: PENDING })) {
            const { key, lastModified } = file;
            if (lastModified !== undefined && lastModified < date.getTime()) {
              old.push(key);
            }
          }
          await deleteAll(old);
          return old.length;
        }).pipe(Effect.withSpan("storage.remove_uploads")),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}

// The full error also carries the request that was sent.
const describe = (cause: unknown) =>
  cause instanceof FilesError
    ? { code: cause.code, message: cause.message }
    : cause;
```

## Limit what one person can use

Stored files cost money, and anyone can sign up. This counts the upload addresses the app hands out, per person and day, in the `usage` table, and the assistant in the next recipe uses it too. The limit for everyone together matters because one person can create many accounts.

```ts title=server/limits.ts
import { lt, sql } from "drizzle-orm";

import { LimitReached } from "@/shared/api";
import type { Tx } from "./db";
import { usage } from "./db/schema";

// Anyone can sign up, and each of these costs the owner of the app money. The
// second number holds even when someone creates many accounts.
const PER_DAY = {
  question: { person: 20, everyone: 100 },
  upload: { person: 20, everyone: 500 },
};

/** Counts one use for today (UTC), or refuses it. */
export async function countUse(
  tx: Tx,
  userId: string,
  kind: keyof typeof PER_DAY,
) {
  const { person, everyone } = PER_DAY[kind];
  await count(userId, person, "You've reached your limit for today.");
  await count(
    "everyone",
    everyone,
    "This app has reached its limit for today.",
  );

  async function count(user_id: string, limit: number, message: string) {
    // One statement, so two requests at once can't both take the last one.
    const [row] = await tx
      .insert(usage)
      .values({ day: sql`(now() at time zone 'utc')::date`, kind, user_id })
      .onConflictDoUpdate({
        target: [usage.day, usage.kind, usage.user_id],
        set: { count: sql`${usage.count} + 1` },
        setWhere: lt(usage.count, limit),
      })
      .returning({ count: usage.count });
    if (!row) throw new LimitReached({ message });
  }
}
```

## Handle attachments

A download goes through the app. It checks membership, then redirects to an address that works for a minute.

```ts title=server/attachments.ts
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api, Forbidden, Invalid, NotFound } from "@/shared/api";
import { requireMember } from "./access";
import { CurrentUser } from "./auth";
import { Database, type Tx, txid } from "./db";
import { attachments, members, tasks } from "./db/schema";
import { countUse } from "./limits";
import { Storage } from "./storage";

export const AttachmentsApi = HttpApiBuilder.group(
  Api,
  "attachments",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;
    const storage = yield* Storage;

    return handlers
      .handle(
        "sign",
        Effect.fn("attachments.sign")(function* ({ payload }) {
          const user = yield* CurrentUser;
          yield* database.write(async (tx) => {
            await requireNewFile(tx, payload, user.id);
            await countUse(tx, user.id, "upload");
          });
          return yield* storage.signUpload(payload, payload.content_type);
        }),
      )
      .handle(
        // Called after the browser uploaded the file.
        "create",
        Effect.fn("attachments.create")(function* ({ payload }) {
          const user = yield* CurrentUser;
          yield* database.write(async (tx) => {
            await requireNewFile(tx, payload, user.id);
            await requireTask(tx, payload);
          });
          const { key, size } = yield* storage.accept(payload);
          const attach = database.write(async (tx) => {
            // Checked again, because copying the file took a while.
            await requireMember(tx, payload.workspace_id, user.id);
            await requireTask(tx, payload);
            const [row] = await tx
              .insert(attachments)
              .values({ ...payload, file_key: key, size, uploaded_by: user.id })
              .returning({ txid });
            return { txid: row?.txid ?? null };
          });
          // The upload stays until the row exists, so a refused call can be
          // sent again.
          return yield* attach.pipe(
            Effect.tapErrorTag(["Invalid", "NotFound"], () =>
              storage.remove([key]),
            ),
            Effect.tap(() => storage.removeUpload(payload)),
          );
        }),
        // Finishes even if the browser leaves after the file was copied.
        { uninterruptible: true },
      )
      .handle(
        "download",
        Effect.fn("attachments.download")(function* ({ params }) {
          const user = yield* CurrentUser;
          const [file] = yield* database.read((db) =>
            db
              .select({
                file_key: attachments.file_key,
                name: attachments.name,
              })
              .from(attachments)
              .innerJoin(
                members,
                and(
                  eq(members.workspace_id, attachments.workspace_id),
                  eq(members.user_id, user.id),
                ),
              )
              .where(eq(attachments.id, params.id)),
          );
          if (!file) {
            return yield* new NotFound({ message: "File not found." });
          }
          return HttpServerResponse.redirect(
            yield* storage.signDownload(file.file_key, file.name),
            { headers: { "cache-control": "private, no-store" } },
          );
        }),
      )
      .handle(
        "remove",
        Effect.fn("attachments.remove")(function* ({ params }) {
          const user = yield* CurrentUser;
          const removed = yield* database.write(async (tx) => {
            const [file] = await tx
              .select()
              .from(attachments)
              .where(eq(attachments.id, params.id));
            if (!file) throw new NotFound({ message: "File not found." });
            const role = await requireMember(tx, file.workspace_id, user.id);
            if (role !== "owner" && file.uploaded_by !== user.id) {
              throw new Forbidden({
                message: "Only the uploader or the owner can delete a file.",
              });
            }
            const [row] = await tx
              .delete(attachments)
              .where(eq(attachments.id, params.id))
              .returning({ txid });
            return { file, txid: row?.txid ?? null };
          });
          yield* storage.remove([removed.file.file_key]);
          return { txid: removed.txid };
        }),
        // Deletes the file even if the browser leaves after the row is gone.
        { uninterruptible: true },
      );
  }),
);

/** A member may add files, but not replace one that is already attached. */
async function requireNewFile(
  tx: Tx,
  file: { readonly id: string; readonly workspace_id: string },
  userId: string,
) {
  await requireMember(tx, file.workspace_id, userId);
  const [existing] = await tx
    .select({ id: attachments.id })
    .from(attachments)
    .where(eq(attachments.id, file.id));
  if (existing) throw new Invalid({ message: "That already exists." });
}

async function requireTask(
  tx: Tx,
  file: { readonly task_id: string; readonly workspace_id: string },
) {
  const [task] = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, file.task_id),
        eq(tasks.workspace_id, file.workspace_id),
      ),
    )
    .for("share");
  if (!task) throw new NotFound({ message: "That task no longer exists." });
}
```

```diff title=shared/api.ts
   Schema.Struct({ collection: Schema.Literal("workspaces") }),
   Schema.Struct({
-    collection: Schema.Literals(["members", "tasks"]),
+    collection: Schema.Literals(["members", "tasks", "attachments"]),
     workspace_id: Id,
   }),
@@
   );

+// Attachments
+
+export const NewAttachment = Schema.Struct({
+  id: Id,
+  workspace_id: Id,
+  task_id: Id,
+  name: text(200),
+});
+export type NewAttachment = typeof NewAttachment.Type;
+export const UploadTarget = Schema.Struct({
+  url: Schema.String,
+  fields: Schema.Record(Schema.String, Schema.String),
+});
+export type UploadTarget = typeof UploadTarget.Type;
+
+const attachments = HttpApiGroup.make("attachments")
+  .add(
+    HttpApiEndpoint.post("sign", "/attachments/sign", {
+      payload: Schema.Struct({
+        id: Id,
+        workspace_id: Id,
+        content_type: text(200),
+      }),
+      success: UploadTarget,
+      error,
+    }),
+  )
+  .add(
+    HttpApiEndpoint.post("create", "/attachments", {
+      payload: NewAttachment,
+      success: Written,
+      error,
+    }),
+  )
+  .add(
+    HttpApiEndpoint.get("download", "/attachments/:id", {
+      params: { id: Id },
+      error,
+    }),
+  )
+  .add(
+    HttpApiEndpoint.delete("remove", "/attachments/:id", {
+      params: { id: Id },
+      success: Written,
+      error,
+    }),
+  );
+
 export const Api = HttpApi.make("app")
   .add(live)
   .add(workspaces)
   .add(tasks)
+  .add(attachments)
   .prefix("/api");
```

```diff title=server/api.ts

 import { Api } from "@/shared/api";
+import { AttachmentsApi } from "./attachments";
 import { CurrentUser } from "./auth";
 import { Database } from "./db";
 import { LiveApi } from "./live";
 import { Realtime } from "./realtime";
+import { Storage } from "./storage";
 import { TasksApi } from "./tasks";
 import { WorkspacesApi } from "./workspaces";

-const Services = Realtime.layer.pipe(Layer.provideMerge(Database.layer));
+const Services = Layer.mergeAll(Realtime.layer, Storage.layer).pipe(
+  Layer.provideMerge(Database.layer),
+);

-const Handlers = Layer.mergeAll(LiveApi, WorkspacesApi, TasksApi);
+const Handlers = Layer.mergeAll(
+  LiveApi,
+  WorkspacesApi,
+  TasksApi,
+  AttachmentsApi,
+);

 /** Runs effects for Server Components. Layers build on first use. */
```

Deleting a task or a workspace deletes its rows by itself. The files need a call:

```diff title=server/tasks.ts
 import { CurrentUser } from "./auth";
 import { Database, type Tx, txid } from "./db";
-import { members, tasks } from "./db/schema";
+import { attachments, members, tasks } from "./db/schema";
+import { Storage } from "./storage";

 // One request carries every change of one client transaction, and runs in one
@@
   Effect.fnUntraced(function* (handlers) {
     const database = yield* Database;
+    const storage = yield* Storage;

     return handlers
@@
         Effect.fn("tasks.remove")(function* ({ payload }) {
           const user = yield* CurrentUser;
-          return yield* database.write(async (tx) => {
+          const removed = yield* database.write(async (tx) => {
             await requireTasks(tx, payload.ids, user.id);
+            const files = await tx
+              .select({ key: attachments.file_key })
+              .from(attachments)
+              .where(inArray(attachments.task_id, [...payload.ids]));
             const [row] = await tx
               .delete(tasks)
               .where(inArray(tasks.id, [...payload.ids]))
               .returning({ txid });
-            return { txid: row?.txid ?? null };
+            return { files, txid: row?.txid ?? null };
           });
+          yield* storage.remove(removed.files.map((file) => file.key));
+          return { txid: removed.txid };
         }),
+        // Deletes the files even if the browser leaves after the rows are gone.
+        { uninterruptible: true },
       );
   }),
```

```diff title=server/workspaces.ts
 import { CurrentUser } from "./auth";
 import { Database, txid } from "./db";
-import { invites, members, tasks, workspaces } from "./db/schema";
+import { attachments, invites, members, tasks, workspaces } from "./db/schema";
+import { Storage } from "./storage";

 const INVITE_DAYS = 7;
@@
   Effect.fnUntraced(function* (handlers) {
     const database = yield* Database;
+    const storage = yield* Storage;

     return handlers
@@
         Effect.fn("workspaces.remove")(function* ({ params }) {
           const user = yield* CurrentUser;
-          return yield* database.write(async (tx) => {
+          const removed = yield* database.write(async (tx) => {
+            // Attaching a file locks the caller's row, so this waits until running
+            // ones are done. The list then has their files.
+            await tx
+              .select({ user_id: members.user_id })
+              .from(members)
+              .where(eq(members.workspace_id, params.id))
+              .for("update");
             await requireOwner(tx, params.id, user.id);
+            const files = await tx
+              .select({ key: attachments.file_key })
+              .from(attachments)
+              .where(eq(attachments.workspace_id, params.id));
             const [row] = await tx
               .delete(workspaces)
               .where(eq(workspaces.id, params.id))
               .returning({ txid });
-            return { txid: row?.txid ?? null };
+            return { files, txid: row?.txid ?? null };
           });
+          yield* storage.remove(removed.files.map((file) => file.key));
+          return { txid: removed.txid };
         }),
+        // Deletes the files even if the browser leaves after the rows are gone.
+        { uninterruptible: true },
       )
       .handle(
```

## Add the collection

```diff title=server/realtime.ts
 import { type LiveQuery, Unavailable } from "@/shared/api";
 import { Database, type Db } from "./db";
-import { members, tasks, workspaces } from "./db/schema";
+import { attachments, members, tasks, workspaces } from "./db/schema";

 // Every live query joins the signed-in user's own membership row. That join is
@@
     .where(and(eq(me.user_id, userId), eq(tasks.workspace_id, workspaceId)));

+const attachmentsQuery = (db: Db, userId: string, workspaceId: string) =>
+  db
+    .select({
+      id: attachments.id,
+      workspace_id: attachments.workspace_id,
+      task_id: attachments.task_id,
+      name: attachments.name,
+      size: attachments.size,
+      uploaded_by: attachments.uploaded_by,
+      created_at: attachments.created_at,
+    })
+    .from(attachments)
+    .innerJoin(me, eq(me.workspace_id, attachments.workspace_id))
+    .where(
+      and(eq(me.user_id, userId), eq(attachments.workspace_id, workspaceId)),
+    );
+
 type Row<Q extends (...args: never[]) => PromiseLike<unknown[]>> = Awaited<
   ReturnType<Q>
@@
 export type Member = Row<typeof membersQuery>;
 export type Task = Row<typeof tasksQuery>;
+export type Attachment = Row<typeof attachmentsQuery>;

 type Query<Row> = PromiseLike<Row[]> & {
@@
   readonly members: Live<Member>;
   readonly tasks: Live<Task>;
+  readonly attachments: Live<Attachment>;
 };

@@
         database
           .read(async (db) => {
-            const [members, tasks] = await Promise.all([
+            const [members, tasks, attachments] = await Promise.all([
               load(membersQuery(db, userId, workspaceId)),
               load(tasksQuery(db, userId, workspaceId)),
+              load(attachmentsQuery(db, userId, workspaceId)),
             ]);
-            return { members, tasks };
+            return { members, tasks, attachments };
           })
           .pipe(Effect.withSpan("realtime.load_board")),
@@
                   query: tasksQuery(db, userId, live.workspace_id),
                 });
+              case "attachments":
+                return realtime.seal({
+                  query: attachmentsQuery(db, userId, live.workspace_id),
+                });
             }
           })
```

`onInsert` uploads the file before it creates the row. The attachment is on screen the whole time, marked as pending.

```ts title=collections/attachments.ts
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { realtimeCollectionOptions } from "@neon/realtime-tanstack";
import { collectionOptions } from "@tanstack/react-db";

import type { Attachment } from "@/server/realtime";
import type { NewAttachment, UploadTarget, Written } from "@/shared/api";
import { api, renew, synced } from "./client";

export function attachmentsCollection(
  userId: string,
  workspaceId: string,
  query: SealedLiveQuery<Attachment>,
) {
  const id = `attachments:${userId}:${workspaceId}`;
  return collectionOptions(id, (db) =>
    realtimeCollectionOptions({
      id,
      query,
      client: db.requireDependency<RealtimeClient>("realtime"),
      getKey: (attachment) => attachment.id,
      gcTime: 0,
      refreshQuery: () =>
        renew<Attachment>(userId, {
          collection: "attachments",
          workspace_id: workspaceId,
        }),
      // The file travels as the mutation's metadata:
      // attachments.insert(row, { metadata: { file } })
      onInsert: async ({ transaction, collection }) => {
        for (const { modified, metadata } of transaction.mutations) {
          if (!hasFile(metadata)) throw new Error("Pass the file as metadata.");
          const { file } = metadata;
          await upload(userId, modified, file);
          const attachment: NewAttachment = {
            id: modified.id,
            workspace_id: modified.workspace_id,
            task_id: modified.task_id,
            name: modified.name,
          };
          await synced(
            await api<Written>(userId, "POST", "/attachments", attachment),
            collection,
          );
        }
      },
      onDelete: async ({ transaction, collection }) => {
        for (const { key } of transaction.mutations) {
          await synced(
            await api<Written>(userId, "DELETE", `/attachments/${key}`),
            collection,
          );
        }
      },
    }),
  );
}

const hasFile = (metadata: unknown): metadata is { file: File } =>
  typeof metadata === "object" &&
  metadata !== null &&
  "file" in metadata &&
  metadata.file instanceof File;

/** Sends the file straight to the bucket. It never passes through the app. */
async function upload(userId: string, attachment: Attachment, file: File) {
  const contentType = file.type || "application/octet-stream";
  const target = await api<UploadTarget>(userId, "POST", "/attachments/sign", {
    id: attachment.id,
    workspace_id: attachment.workspace_id,
    content_type: contentType,
  });
  const form = new FormData();
  for (const [name, value] of Object.entries(target.fields)) {
    form.append(name, value);
  }
  form.append("file", file);
  const response = await fetch(target.url, { method: "POST", body: form });
  if (!response.ok)
    throw new Error("Couldn't upload. Files can be up to 10 MB.");
}
```

```diff title=collections/provider.tsx
 import type { CurrentUser } from "@/server/auth";
 import type { Board, Live, Workspace } from "@/server/realtime";
+import { attachmentsCollection } from "./attachments";
 import { membersCollection } from "./members";
 import { tasksCollection } from "./tasks";
@@
       { initialData: board.tasks.rows },
     ),
+    attachments: client.db.collection(
+      attachmentsCollection(user.id, workspaceId, board.attachments.query),
+      { initialData: board.attachments.rows },
+    ),
   };
 }
```

## Show the files

```diff title=components/board/task-card.tsx
+import { Paperclip } from "lucide-react";
+
 import { PersonAvatar } from "@/components/person-avatar";
 import { cn } from "@/lib/utils";
@@
   task,
   assignee,
+  fileCount,
   onOpen,
 }: {
   readonly task: Task;
   readonly assignee: Member | undefined;
+  readonly fileCount: number;
   readonly onOpen: (id: string) => void;
 }) {
@@
           {task.title}
         </span>
-        {(assignee || task.due_on) && (
+        {(assignee || task.due_on || fileCount > 0) && (
           <span className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
             {task.due_on && (
@@
               </span>
             )}
+            {fileCount > 0 && (
+              <span className="flex items-center gap-1">
+                <Paperclip className="size-3.5" aria-label="Files" />
+                {fileCount}
+              </span>
+            )}
             {assignee && (
               <span className="ml-auto">
```

```diff title=components/board/task-dialog.tsx
 "use client";

-import { useLiveQuery } from "@tanstack/react-db";
-import { useState } from "react";
+import { eq, useLiveQuery } from "@tanstack/react-db";
+import { Paperclip, Trash2 } from "lucide-react";
+import { type ChangeEvent, useState } from "react";

 import { useBoard } from "@/collections/provider";
@@
 import { track } from "@/lib/track";
-import type { Task } from "@/server/realtime";
+import type { Attachment, Task } from "@/server/realtime";

@@
 export function TaskDialog({
   task,
+  isOwner,
   onClose,
 }: {
   readonly task: Task;
+  readonly isOwner: boolean;
   readonly onClose: () => void;
 }) {
@@
             </Field>
           </div>
+          <Files task={task} isOwner={isOwner} />
         </FieldGroup>
         <DialogFooter>
@@
   );
 }
+
+function Files({
+  task,
+  isOwner,
+}: {
+  readonly task: Task;
+  readonly isOwner: boolean;
+}) {
+  const { attachments, user } = useBoard();
+  const { data: files } = useLiveQuery({
+    query: (q) =>
+      q
+        .from({ file: attachments })
+        .where(({ file }) => eq(file.task_id, task.id))
+        .orderBy(({ file }) => file.created_at),
+  });
+
+  function attach(event: ChangeEvent<HTMLInputElement>) {
+    for (const file of event.currentTarget.files ?? []) {
+      insert(file, {
+        id: crypto.randomUUID(),
+        workspace_id: task.workspace_id,
+        task_id: task.id,
+        name: file.name.slice(-200).trim() || "File",
+        size: file.size,
+        uploaded_by: user.id,
+        created_at: new Date(),
+      });
+    }
+    event.currentTarget.value = "";
+  }
+
+  function insert(file: File, row: Attachment) {
+    // An error can also mean that only the answer got lost.
+    if (attachments.has(row.id)) return;
+    track(attachments.insert(row, { metadata: { file } }), {
+      name: row.name,
+      run: () => insert(file, row),
+    });
+  }
+
+  return (
+    <div className="space-y-2">
+      <p className="text-sm font-medium">Files</p>
+      {files.length > 0 && (
+        <ul className="divide-y rounded-lg border">
+          {files.map((file) => (
+            <li
+              key={file.id}
+              className="flex items-center gap-2 py-1.5 pr-1.5 pl-3"
+            >
+              {file.$hasPendingWrites ? (
+                <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
+                  Uploading {file.name}
+                </span>
+              ) : (
+                <a
+                  href={`/api/attachments/${file.id}`}
+                  className="min-w-0 flex-1 truncate text-sm underline-offset-4 hover:underline"
+                >
+                  {file.name}
+                </a>
+              )}
+              <span className="text-xs text-muted-foreground tabular-nums">
+                {formatSize(file.size)}
+              </span>
+              {(isOwner || file.uploaded_by === user.id) && (
+                <Button
+                  variant="ghost"
+                  size="icon-sm"
+                  aria-label={`Delete ${file.name}`}
+                  disabled={file.$hasPendingWrites}
+                  onClick={() => track(attachments.delete(file.id))}
+                >
+                  <Trash2 />
+                </Button>
+              )}
+            </li>
+          ))}
+        </ul>
+      )}
+      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border bg-background px-2.5 text-sm font-medium focus-within:ring-3 focus-within:ring-ring/50 hover:bg-muted">
+        <Paperclip className="size-4" />
+        Attach files
+        <input type="file" multiple className="sr-only" onChange={attach} />
+      </label>
+    </div>
+  );
+}
+
+const formatSize = (bytes: number) =>
+  bytes < 1024 * 1024
+    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
+    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
```

```diff title=components/board/board.tsx

 export function Board() {
-  const { members, tasks, workspaces, workspaceId } = useBoard();
+  const { attachments, members, tasks, workspaces, workspaceId } = useBoard();
   const [openTaskId, setOpenTaskId] = useState<string | null>(null);
   const { data: rows, ...taskState } = useLiveQuery({
@@
     query: (q) => q.from({ member: members }),
   });
+  const { data: files, ...fileState } = useLiveQuery({
+    query: (q) => q.from({ file: attachments }),
+  });
   const { data: mine, ...workspaceState } = useLiveQuery({
     query: (q) => q.from({ workspace: workspaces }),
   });
-  const stopped = [taskState, memberState, workspaceState].some(
+  const stopped = [taskState, memberState, fileState, workspaceState].some(
     ({ status, isSyncError }) => status === "error" || isSyncError,
   );
@@
                       (p) => p.user_id === task.assignee_id,
                     )}
+                    fileCount={
+                      files.filter((f) => f.task_id === task.id).length
+                    }
                     onOpen={setOpenTaskId}
                   />
@@
           key={openTask.id}
           task={openTask}
+          isOwner={workspace.role === "owner"}
           onClose={() => setOpenTaskId(null)}
         />
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

1. Attach a file to a task. It says "Uploading", then becomes a link that downloads it.
2. Attach a file over 10 MB. It disappears again, with a message.
3. Copy the link of a file and open it in a browser that is signed in as someone outside the workspace. The answer is 404.

If someone closes the page after the upload and before the row, the file stays under `pending/` in the bucket. [The daily job](/recipes/scheduled-digest) deletes those.
