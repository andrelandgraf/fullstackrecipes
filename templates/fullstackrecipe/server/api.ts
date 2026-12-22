import "server-only";

import { Context, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "@/shared/api";
import { AssistantApi } from "./assistant";
import { AttachmentsApi } from "./attachments";
import { CurrentUser } from "./auth";
import { Database } from "./db";
import { LiveApi } from "./live";
import { Realtime } from "./realtime";
import { Storage } from "./storage";
import { TasksApi } from "./tasks";
import { WorkspacesApi } from "./workspaces";

const Services = Layer.mergeAll(Realtime.layer, Storage.layer).pipe(
  Layer.provideMerge(Database.layer),
);

const Handlers = Layer.mergeAll(
  LiveApi,
  WorkspacesApi,
  TasksApi,
  AttachmentsApi,
  AssistantApi,
);

/** Runs effects for Server Components. Layers build on first use. */
export const runtime = ManagedRuntime.make(Services);

const web = HttpRouter.toWebHandler(
  HttpApiBuilder.layer(Api).pipe(
    Layer.provide(Handlers),
    Layer.provide(Services),
    Layer.provide(HttpServer.layerServices),
  ),
  // Shares one connection pool with `runtime`.
  { memoMap: runtime.memoMap },
);

export const handleApi = (request: Request, user: CurrentUser["Service"]) =>
  web.handler(request, Context.make(CurrentUser, user));
