import { attachDatabasePool } from "@vercel/functions";
import { DrizzleQueryError, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Config, Context, Effect, Layer, Redacted } from "effect";
import { DatabaseError, Pool } from "pg";

import {
  Forbidden,
  Invalid,
  LimitReached,
  NotFound,
  Unavailable,
} from "@/shared/api";

export type Db = NodePgDatabase;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Thrown inside a transaction to roll it back and answer the caller.
type Rejection = Forbidden | Invalid | LimitReached | NotFound;

/** The id a live query reports once it contains this write. */
export const txid = sql<string>`pg_current_xact_id()::text`;

export class Database extends Context.Service<
  Database,
  {
    readonly read: <A>(
      run: (db: Db) => Promise<A>,
    ) => Effect.Effect<A, Unavailable>;
    readonly write: <A>(
      run: (tx: Tx) => Promise<A>,
    ) => Effect.Effect<A, Unavailable | Rejection>;
  }
>()("app/Database", {
  make: Effect.gen(function* () {
    const url = new URL(Redacted.value(yield* Config.Redacted("DATABASE_URL")));
    // What pg already does for `require`, spelled out so it stops warning.
    url.searchParams.set("sslmode", "verify-full");

    const pool = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const pool = new Pool({ connectionString: url.toString(), max: 5 });
        // Neon closes idle connections when a compute suspends.
        pool.on("error", (error) => console.warn("Idle connection", error));
        // `pg` doesn't tell the pool about a connection in use, and Node exits on
        // an error that nobody handles. The transaction fails on its own.
        pool.on("connect", (client) => client.on("error", () => {}));
        attachDatabasePool(pool);
        return pool;
      }),
      (pool) => Effect.promise(() => pool.end()),
    );
    const db = drizzle(pool);

    // Drizzle 0.45 never gives a connection back to the pool when `begin` fails.
    const transaction = async <A>(run: (tx: Tx) => Promise<A>) => {
      const client = await pool.connect();
      try {
        const result = await drizzle(client).transaction(run);
        client.release();
        return result;
      } catch (error) {
        // A refused write was rolled back. After any other error, close the
        // connection: it can be broken, or still in the transaction.
        client.release(!isRejection(error));
        throw error;
      }
    };

    const unavailable = (cause: unknown) =>
      Effect.logError("Database call failed", describe(cause)).pipe(
        Effect.andThen(
          Effect.fail(new Unavailable({ message: "Please try again." })),
        ),
      );

    return {
      read: (run) =>
        Effect.tryPromise({ try: () => run(db), catch: (cause) => cause }).pipe(
          Effect.catch(unavailable),
          Effect.withSpan("database.read"),
        ),
      write: (run) =>
        Effect.tryPromise({
          try: () => transaction(run),
          catch: (cause) => cause,
        }).pipe(
          Effect.catch(
            (cause): Effect.Effect<never, Unavailable | Rejection> =>
              isRejection(cause)
                ? Effect.fail(cause)
                : isDuplicate(cause)
                  ? Effect.fail(
                      new Invalid({ message: "That already exists." }),
                    )
                  : unavailable(cause),
          ),
          Effect.withSpan("database.write"),
        ),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}

const postgresError = (cause: unknown) =>
  cause instanceof DrizzleQueryError ? cause.cause : cause;

// The full errors contain query parameters, such as emails and invite ids.
const describe = (cause: unknown) => {
  const error = postgresError(cause);
  if (!(error instanceof DatabaseError)) return error;
  const { code, table, constraint, routine } = error;
  return { code, table, constraint, routine };
};

const isDuplicate = (cause: unknown) => {
  const error = postgresError(cause);
  return error instanceof DatabaseError && error.code === "23505";
};

const isRejection = (cause: unknown): cause is Rejection =>
  cause instanceof NotFound ||
  cause instanceof Forbidden ||
  cause instanceof LimitReached ||
  cause instanceof Invalid;
