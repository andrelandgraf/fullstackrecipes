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
