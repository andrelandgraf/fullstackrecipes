The assistant answers questions about the open board. The model runs behind the [Neon AI Gateway](https://neon.com/docs/ai-gateway/overview), so you don't need an account with a model provider. The [AI SDK](https://ai-sdk.dev) runs the tool loop and streams the answer.

The gateway uses prepaid credits. Buy some on the Billing page of the [Neon Console](https://console.neon.tech) first. Without them, the chat says that it can't answer, and the rest of the app keeps working.

## Turn it on

```diff title=neon.ts
 export default defineConfig({
   auth: true,
+  aiGateway: true,
   buckets: { attachments: {} },
   preview: {
```

```bash
bun add ai@^7.1.14 @ai-sdk/react@^4.0.210 @neon/ai-sdk-provider@^1.9.2
neon deploy
```

## Define the endpoint

```diff title=shared/api.ts
   );

+// Assistant
+
+// Text only. An AI SDK message can also carry file URLs, which the server would
+// download, and tool results, which a caller could make up.
+export const ChatRequest = Schema.Struct({
+  workspace_id: Id,
+  // Where the user is. Without it, the server uses the day in UTC.
+  today: Schema.optional(Day),
+  messages: Schema.Array(
+    Schema.Struct({
+      role: Schema.Literals(["user", "assistant"]),
+      content: Schema.String.check(Schema.isMaxLength(8_000)),
+    }),
+    // The model reads all of it again for every step, so keep it short.
+  ).check(Schema.isMinLength(1), Schema.isMaxLength(9)),
+});
+export type ChatRequest = typeof ChatRequest.Type;
+
+const assistant = HttpApiGroup.make("assistant").add(
+  HttpApiEndpoint.post("chat", "/assistant", {
+    payload: ChatRequest,
+    error,
+  }),
+);
+
 export const Api = HttpApi.make("app")
   .add(live)
@@
   .add(tasks)
   .add(attachments)
+  .add(assistant)
   .prefix("/api");
```

## Answer questions

The model gets one tool, which lists the tasks of this board. The server decides which board that is. The model can't ask for another one.

Every question costs you credits, and anyone can sign up. So `countUse`, from the last recipe, allows 20 questions per person and 100 in total each day. The endpoint also limits how long a chat and an answer can get. Change the numbers in `server/limits.ts` when you know what your users need. The gateway has a [daily spend limit](https://neon.com/docs/ai-gateway/prepaid-credits#usage-limits) of its own, but it covers your whole organization.

```ts title=server/assistant.ts
import { neon } from "@neon/ai-sdk-provider";
import {
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
} from "ai";
import { and, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api, NotFound } from "@/shared/api";
import { CurrentUser } from "./auth";
import { Database } from "./db";
import { members, tasks, workspaces } from "./db/schema";
import { countUse } from "./limits";

// Any model id from https://neon.com/models. Calls use your AI Gateway credits.
const MODEL = "claude-haiku-5-5";
const MAX_TASKS = 200;

const TaskFilter = Schema.Struct({
  status: Schema.NullOr(Schema.Literals(["todo", "doing", "done"])).annotate({
    description: "Only tasks in this column. Null for all of them.",
  }),
});

export const AssistantApi = HttpApiBuilder.group(
  Api,
  "assistant",
  Effect.fnUntraced(function* (handlers) {
    const database = yield* Database;

    return handlers.handle(
      "chat",
      Effect.fn("assistant.chat")(function* ({ payload, request }) {
        const user = yield* CurrentUser;
        const [workspace] = yield* database.read((db) =>
          db
            .select({ id: workspaces.id, name: workspaces.name })
            .from(workspaces)
            .innerJoin(members, eq(members.workspace_id, workspaces.id))
            .where(
              and(
                eq(workspaces.id, payload.workspace_id),
                eq(members.user_id, user.id),
              ),
            ),
        );
        if (!workspace) {
          return yield* new NotFound({ message: "Workspace not found." });
        }
        yield* database.write((tx) => countUse(tx, user.id, "question"));

        const today = payload.today ?? new Date().toISOString().slice(0, 10);
        const result = streamText({
          model: neon(MODEL),
          system: [
            `You answer questions about the project board "${workspace.name}".`,
            `You are talking to ${user.name}. Today is ${today}. All times are UTC.`,
            "Look tasks up before you answer. Be brief, and write plain text without Markdown.",
            "You can only read the board.",
            // Lookups aren't sent back with the history. Without this line, the
            // model apologizes for earlier answers that seem to have no source.
            "Your earlier answers were based on lookups that you no longer see.",
          ].join("\n"),
          messages: [...payload.messages],
          tools: {
            listTasks: tool({
              description: "Lists the tasks on this board.",
              inputSchema: Schema.toStandardJSONSchemaV1(
                Schema.toStandardSchemaV1(TaskFilter),
              ),
              // The workspace comes from the server, never from the model. The
              // join checks membership again on every call.
              execute: async ({ status }) => {
                const found = await Effect.runPromise(
                  database.read((db) => {
                    const me = db
                      .select({ workspace_id: members.workspace_id })
                      .from(members)
                      .where(eq(members.user_id, user.id))
                      .as("me");
                    return db
                      .select({
                        title: tasks.title,
                        status: tasks.status,
                        assignee: members.name,
                        due_on: tasks.due_on,
                        completed_at: tasks.completed_at,
                      })
                      .from(tasks)
                      .innerJoin(me, eq(me.workspace_id, tasks.workspace_id))
                      .leftJoin(
                        members,
                        and(
                          eq(members.workspace_id, tasks.workspace_id),
                          eq(members.user_id, tasks.assignee_id),
                        ),
                      )
                      .where(
                        and(
                          eq(tasks.workspace_id, workspace.id),
                          status ? eq(tasks.status, status) : undefined,
                        ),
                      )
                      .limit(MAX_TASKS + 1);
                  }),
                );
                return {
                  tasks: found.slice(0, MAX_TASKS),
                  // So the model says that it didn't see everything.
                  incomplete: found.length > MAX_TASKS,
                };
              },
            }),
          },
          // With server/limits.ts, these cap what a day of questions can cost.
          stopWhen: isStepCount(3),
          maxOutputTokens: 1_000,
          // Stops paying for the answer when the reader presses Stop or leaves.
          abortSignal:
            request.source instanceof Request
              ? request.source.signal
              : undefined,
        });

        return HttpServerResponse.fromWeb(
          createUIMessageStreamResponse({
            stream: toUIMessageStream({
              stream: result.stream,
              onError: (error) => {
                // The full error carries the prompt, so only log its message.
                console.error(
                  "Assistant failed:",
                  error instanceof Error ? error.message : error,
                );
                return "The assistant is unavailable. Please try again.";
              },
            }),
          }),
        );
      }),
    );
  }),
);
```

```diff title=server/api.ts

 import { Api } from "@/shared/api";
+import { AssistantApi } from "./assistant";
 import { AttachmentsApi } from "./attachments";
 import { CurrentUser } from "./auth";
@@
   TasksApi,
   AttachmentsApi,
+  AssistantApi,
 );

```

## Add the chat

```tsx title=components/assistant.tsx
"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowUp, Sparkles, Square } from "lucide-react";
import { type FormEvent, useState } from "react";

import { useBoard } from "@/collections/provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { dayOf } from "@/lib/day";
import { cn } from "@/lib/utils";
import type { ChatRequest } from "@/shared/api";

const textOf = (parts: UIMessage["parts"]) =>
  parts.map((part) => (part.type === "text" ? part.text : "")).join("");

/** The API answers with JSON. Other failures get a general message. */
function messageOf(error: Error) {
  try {
    const { message } = JSON.parse(error.message);
    if (typeof message === "string") return message;
  } catch {
    // Not JSON, for example when the connection failed.
  }
  return "The assistant couldn't answer.";
}

/** The chat lives in memory: closing the sheet keeps it, a reload clears it. */
export function Assistant() {
  const { user, workspaceId } = useBoard();
  const [transport] = useState(
    () =>
      new DefaultChatTransport({
        api: "/api/assistant",
        headers: { "x-user-id": user.id },
        prepareSendMessagesRequest: ({ messages }) => {
          const body: ChatRequest = {
            workspace_id: workspaceId,
            today: dayOf(new Date()),
            // The recent turns, starting and ending with a question.
            messages: messages.slice(-9).flatMap(({ role, parts }) => {
              const content = textOf(parts);
              return role === "system" || !content ? [] : [{ role, content }];
            }),
          };
          return { body };
        },
      }),
  );
  const { messages, sendMessage, status, stop, error, regenerate } = useChat({
    transport,
  });
  const busy = status === "submitted" || status === "streaming";

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get("text")).trim();
    if (!text || busy) return;
    form.reset();
    sendMessage({ text });
  }

  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button variant="ghost">
            <Sparkles />
            <span className="max-sm:sr-only">Assistant</span>
          </Button>
        }
      />
      <SheetContent className="gap-0">
        <SheetHeader>
          <SheetTitle>Assistant</SheetTitle>
          <SheetDescription>
            Ask about the tasks on this board.
          </SheetDescription>
        </SheetHeader>
        {/* column-reverse keeps the newest message in view while it streams. */}
        <div className="flex flex-1 flex-col-reverse overflow-y-auto px-4">
          <ol aria-live="polite" className="space-y-4 py-2">
            {messages.map((message) => (
              <li
                key={message.id}
                className={cn(
                  "text-sm leading-relaxed whitespace-pre-wrap",
                  message.role === "user" &&
                    "ml-auto w-fit max-w-[85%] rounded-lg bg-secondary px-3 py-2",
                )}
              >
                {textOf(message.parts)}
              </li>
            ))}
            {status === "submitted" && (
              <li className="text-sm text-muted-foreground">Thinking</li>
            )}
            {error && (
              <li role="alert" className="space-y-2 text-sm">
                <p>{messageOf(error)}</p>
                <Button variant="outline" onClick={() => regenerate()}>
                  Try again
                </Button>
              </li>
            )}
          </ol>
        </div>
        <form onSubmit={send} className="flex gap-2 border-t p-4">
          <Input
            name="text"
            aria-label="Message"
            placeholder="What is overdue?"
            maxLength={2000}
            autoComplete="off"
            className="h-9"
          />
          {busy ? (
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-label="Stop"
              onClick={() => stop()}
            >
              <Square />
            </Button>
          ) : (
            <Button type="submit" size="icon-lg" aria-label="Send">
              <ArrowUp />
            </Button>
          )}
        </form>
      </SheetContent>
    </Sheet>
  );
}
```

```diff title=components/board/board.tsx

 import { useBoard } from "@/collections/provider";
+import { Assistant } from "@/components/assistant";
 import { Column } from "@/components/board/column";
 import { MembersDialog } from "@/components/board/members-dialog";
@@
         <div className="ml-auto flex items-center gap-1">
           <MembersDialog isOwner={workspace.role === "owner"} />
+          <Assistant />
           <UserMenu />
         </div>
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

1. Open **Assistant** and ask "What is overdue?". The answer names tasks from this board and appears while it is being written.
2. Ask for something long and press **Stop**. The answer ends there, and you can ask the next question.

A different model is a different `MODEL` in `server/assistant.ts`. Pick an id from [neon.com/models](https://neon.com/models).

Two files use the AI SDK: `server/assistant.ts` and `components/assistant.tsx`. To use another agent framework, replace those.
