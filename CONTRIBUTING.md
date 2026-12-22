# Contributing

## Layout

```
docs/recipes/               the recipes, one Markdown file per step
templates/fullstackrecipe/  the starter app, with its own README and AGENTS.md
src/                        the website
src/lib/recipes.ts          titles, order, and where removed pages point
scripts/recipes.ts          compares the recipes with the starter
skills/                     published agent skills
public/r/                   published shadcn registry files
```

## The website

It needs no environment variables.

```bash
bun install
bun run dev
bun run test
```

## The starter and its recipes

The recipes and the starter have to stay identical. Change both in the same commit, then run:

```bash
bun run recipes:check
```

In a recipe, a code block with a `title` is a file:

- ` ```ts title=server/auth.ts ` writes that file with exactly this content.
- ` ```diff title=neon.ts ` changes a file from an earlier recipe. Separate hunks with a line that says `@@`. Each hunk has to match exactly one place.

To see the app as it is after a recipe, write the files into a folder that has the generated ones (`package.json`, `components/ui`):

```bash
bun run recipes:apply ../my-app realtime-collections
```

Every step has to pass its own check, so the app must typecheck after each recipe.

To run the starter, follow `templates/fullstackrecipe/README.md`.

## Published addresses

People and agents have these addresses in prompts and scripts:

- `/recipes/<slug>`, `/recipes/<slug>.md` and `/api/recipes/<slug>`. When you remove a recipe, add its slug to `removed` in `src/lib/recipes.ts`.
- `/r/*.json` and the older folders in `skills/`. They belong to an earlier version of the recipes. The site doesn't link to them anymore, but they still install.
- `templates/fullstackrecipe`, which the clone command, the deploy button and the demo deployment use.
