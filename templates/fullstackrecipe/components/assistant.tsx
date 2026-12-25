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
