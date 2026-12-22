import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "@/shared/api";
import { CurrentUser } from "./auth";
import { Realtime } from "./realtime";

export const LiveApi = HttpApiBuilder.group(
  Api,
  "live",
  Effect.fnUntraced(function* (handlers) {
    const realtime = yield* Realtime;
    return handlers.handle(
      "seal",
      Effect.fn("live.seal")(function* ({ payload }) {
        const user = yield* CurrentUser;
        return yield* realtime.seal(user.id, payload);
      }),
    );
  }),
);
