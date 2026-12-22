---
name: use-fullstackrecipes
description: Build a full stack web app, or add a part of one, by following Full Stack Recipes. Use when starting a Next.js app with sign-in, a database, live data, file uploads, scheduled jobs or an AI assistant on Neon, or when the user mentions fullstackrecipes.com.
---

# Full Stack Recipes

Full Stack Recipes is a numbered series that builds one app, a team project board, with Next.js, Effect, TanStack DB and Neon. Each recipe lists every file it creates or changes.

## Find the recipes

```bash
curl https://fullstackrecipes.com/llms.txt
curl https://fullstackrecipes.com/recipes/<slug>.md
```

## Build the whole app

Follow the recipes in the order of `llms.txt`. Finish the check at the end of each recipe before you start the next one. Later recipes change files from earlier ones, so don't skip any.

Code blocks say what to do with a file:

- `title=path` on a language block: write the file with exactly this content. Replace it if it exists.
- `title=path` on a `diff` block: change the existing file. Lines with `-` go, lines with `+` come in.

Commands that create an account, a Neon project or a Vercel project need the user. Ask before you run them.

## Start from the finished app

```bash
npx tiged andrelandgraf/fullstackrecipes/templates/fullstackrecipe#main my-app
```

The app's own `README.md` and `AGENTS.md` have the setup steps and the rules its code follows.

## Add one part to an existing app

Read the recipe for that part and the recipes it builds on. Keep the project's framework, database client and auth if they already work. Take the pattern from the recipe, and adapt the file names to the project.
