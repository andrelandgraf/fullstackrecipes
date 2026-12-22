# Working on this repository

Read `CONTRIBUTING.md` for the layout, the recipe format and the published addresses. In `templates/fullstackrecipe/`, follow that folder's own `AGENTS.md`.

## Rules

- The recipes and the starter are one thing. Change both together and run `bun run recipes:check`.
- One example app. A new topic either becomes part of the project board or stays out.
- A recipe builds on the ones before it and on nothing else. It ends with a check that someone can run and see pass.
- Write for an agent that has only the recipe: exact commands, complete files, and the reason for each decision that isn't obvious.
- Only use released packages and documented features. This repository is public.
- `skills/` other than `use-fullstackrecipes`, and `public/r/`, are published files for an earlier version. Leave them unchanged.

## Code style

- TypeScript: named exports, no barrel files, no `enum`, no casts to `any`.
- React: small components, and `useEffect` only when nothing else works.
- Comments say why, not what.

## Before you finish

Run `bun run typecheck`, `bun run fmt`, `bun run test` and `bun run recipes:check`. For a change to the starter, also run its checks and try it in a browser. For a change to the site, look at the page in light, dark and on a phone.

Pushing to `main` deploys the site and the starter's demo to production.
