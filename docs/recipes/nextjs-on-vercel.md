You need [Bun](https://bun.sh) 1.4 or later and Node.js 22.18 or later. Bun installs packages and runs scripts. Node.js runs the app, locally and on Vercel.

## Create the project

```bash
bunx create-next-app@16.5.3 my-app --ts --tailwind --app --use-bun --no-eslint --react-compiler --empty --import-alias "@/*" --no-agent-feedback --yes
cd my-app
```

Every path in these recipes is relative to `my-app`.

## Add the scripts

Prettier formats the code and TypeScript checks it. `next typegen` writes the types of your routes, so it has to run before `tsc`.

```bash
bun add -d prettier@^3.6.2
npm pkg set name="project-board" engines.node=">=22.18"
npm pkg set scripts.typecheck="next typegen && tsc --noEmit" scripts.fmt="prettier --write ." scripts.fmt:check="prettier --check ."
```

```text title=.prettierignore
.next
next-env.d.ts
bun.lock
components/ui
server/db/migrations
```

The next recipes create a `.neon` file, which records the Neon branch this folder is linked to, and an `.env.example`. Replace `.gitignore`, so the first stays out of git and the second doesn't:

```text title=.gitignore
# See https://help.github.com/articles/ignoring-files/ for more about ignoring files.

# dependencies
/node_modules
/.pnp
.pnp.*
.yarn/*
!.yarn/patches
!.yarn/plugins
!.yarn/releases
!.yarn/versions

# testing
/coverage

# next.js
/.next/
/out/

# production
/build

# misc
.DS_Store
*.pem

# debug
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.pnpm-debug.log*

# env files (can opt-in for committing if needed)
.env*

# vercel
.vercel

# typescript
*.tsbuildinfo
next-env.d.ts

# neon
.neon

# keep the template
!.env.example
```

## Tell your coding agent the rules

These are the rules the finished app follows. Write them down now, so your agent keeps to them in every later recipe. `next dev` maintains the two marked blocks at the end.

```md title=AGENTS.md
# Working on this app

Read `README.md` for the layout and commands. Next.js, Effect, TanStack DB and Neon Realtime all change quickly, so check the installed version in `node_modules` before you write against an API.

## Rules

- Components read and write collections in `collections/`. They don't call `fetch`. The exceptions are invites and the assistant, which aren't rows.
- Access rules live in queries. Every live query in `server/realtime.ts` joins the user's own `members` row, and every write calls `requireMember` or `requireOwner` in the same transaction. Keep row-level security off: Realtime rejects tables that use it.
- A write returns the transaction id from its own `RETURNING`, or `null` when nothing changed.
- Read the session with `getUser()` in a page or route handler, before any Effect runs. Next.js request functions throw to signal a dynamic page, and an Effect would turn that into a failure.
- Browser code imports only types from `shared/` and `server/`. `bun run check:bundle` fails otherwise.
- `effect` is pinned to an exact version, because its HTTP API modules may change in a minor release.
- Column names and their keys in `server/db/schema.ts` are snake_case. Live rows are keyed by column name.
- After changing `neon.ts`, run `neon deploy`. After changing the schema, run `bun run db:generate` and `bun run db:migrate`.

## Before you finish

Run `bun run typecheck`, `bun run fmt`, and the tests against a running app. Try the change in two browser windows signed in as two people.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

<http://localhost:3000> shows "Hello world!". Keep port 3000 free for this app: sign-in and Realtime both check the address.

Commit the result. A commit after each recipe makes the next one easy to review.
