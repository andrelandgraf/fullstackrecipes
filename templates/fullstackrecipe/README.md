# Project board

A team project board to start your own app from: sign-in, workspaces with owners and members, live tasks, private files, a daily digest, and an assistant that answers questions about the board.

Next.js on Vercel, Effect for the backend, TanStack DB for data in the browser, and [Neon](https://neon.com) for everything behind it: Lakebase Postgres, Managed Better Auth, Realtime, Object Storage, Functions and the AI Gateway.

The code is yours to change. [Full Stack Recipes](https://fullstackrecipes.com) builds this app step by step and explains each part.

## Start

You need [Bun](https://bun.sh), Node.js 22.18 or later, and a Neon account.

```bash
npx tiged andrelandgraf/fullstackrecipes/templates/fullstackrecipe#main my-app
cd my-app
bun install
npm install -g neon

neon login
neon link        # create a project in aws-us-east-2
neon deploy      # turns on the services in neon.ts and writes .env.local
printf 'NEON_AUTH_COOKIE_SECRET=%s\n' "$(openssl rand -base64 32)" >> .env.local
bun run db:migrate
bun run dev
```

Open <http://localhost:3000> and create an account. The port matters: `neon.ts` lists the origins that may connect to Realtime.

The assistant needs AI Gateway credits, which you buy on the Billing page of the Neon Console. Everything else works without them.

Realtime is in beta. The [query collection fallback](https://fullstackrecipes.com/recipes/realtime-collections#without-realtime) loads the same collections from an API route.

## Where things are

```
neon.ts            the Neon services this app uses
proxy.ts           sends signed-out visitors to the sign-in page
app/               pages, and two API routes: auth and everything else
shared/api.ts      the API: paths, inputs, outputs and errors
server/            the backend, one file per part of the API
server/access.ts   who may do what
server/db/         schema, migrations and the Database service
collections/       one TanStack DB collection per file
components/        the interface
functions/         code that runs as a Neon Function
tests/             API tests that run against a real branch
```

## Commands

| Command                                 | What it does                                              |
| --------------------------------------- | --------------------------------------------------------- |
| `bun run dev`                           | Starts the app on port 3000                               |
| `bun run db:generate`                   | Writes a migration after you change `server/db/schema.ts` |
| `bun run db:migrate`                    | Applies migrations to the linked branch                   |
| `bun run test`                          | Runs the API tests against the running app                |
| `bun run typecheck`                     | Checks types                                              |
| `bun run build && bun run check:bundle` | Builds, and checks that Effect stays on the server        |

[Test and deploy](https://fullstackrecipes.com/recipes/testing) covers test branches and the Vercel setup.
