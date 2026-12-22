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

Later recipes create a `.neon` file, which records the Neon branch this folder is linked to, and an `.env.example`. Replace `.gitignore`, so the first stays out of git and the second doesn't:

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

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

<http://localhost:3000> shows "Hello world!". Keep port 3000 free for this app: sign-in and Realtime both check the address.

Commit the result. A commit after each recipe makes the next one easy to review. If the folder has no repository yet, because it is inside another one, run `git init` first.

```bash
git add -A
git commit -m "Create the app"
```
