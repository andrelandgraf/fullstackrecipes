# Full Stack Recipes

[fullstackrecipes.com](https://fullstackrecipes.com) has step-by-step instructions that take a coding agent from an empty folder to a working full stack app.

There is one app, a team project board, and it exists twice:

- **The recipes** in `docs/recipes/` build it in eleven steps. Each one lists every file it creates or changes.
- **The starter** in `templates/fullstackrecipe/` is the result.

```bash
npx tiged andrelandgraf/fullstackrecipes/templates/fullstackrecipe#main my-app
```

The app uses Next.js on Vercel, Effect, Drizzle, TanStack DB, Tailwind CSS and shadcn/ui, with [Neon](https://neon.com) for Lakebase Postgres, Managed Better Auth, Realtime, Object Storage, Functions and the AI Gateway.

## For agents

```bash
curl https://fullstackrecipes.com/llms.txt
npx skills add andrelandgraf/fullstackrecipes/skills -s use-fullstackrecipes
```

Every page on the site is also Markdown at its address plus `.md`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

MIT licensed.
