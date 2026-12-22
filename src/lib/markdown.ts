import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  CLONE_COMMAND,
  cookbook,
  findPage,
  type Recipe,
  recipes,
  removed,
  SITE_URL,
  skill,
  SKILL_COMMAND,
} from "./recipes";

// Literal folders, so Next.js knows which files to deploy.
const readRecipe = (slug: string) =>
  readFile(path.join(process.cwd(), "docs", "recipes", `${slug}.md`), "utf-8");
const readSkill = (slug: string) =>
  readFile(path.join(process.cwd(), "skills", slug, "SKILL.md"), "utf-8");

const urlOf = (page: Recipe) => `${SITE_URL}/recipes/${page.slug}.md`;

const recipeList = () =>
  recipes
    .map(
      (recipe, index) =>
        `${index + 1}. [${recipe.title}](${urlOf(recipe)}): ${recipe.description}`,
    )
    .join("\n");

/** A page without its title, as Markdown. */
export async function loadBody(page: Recipe): Promise<string> {
  if (page === cookbook) {
    const parts = await Promise.all(
      recipes.map(async (recipe, index) => {
        const body = await loadBody(recipe);
        // One level down, so the recipe titles are the sections of this page.
        const nested = outsideFences(body, (line) =>
          line.replace(/^(#+) /, "#$1 "),
        );
        return `## ${index + 1}. ${recipe.title}\n\n${nested}`;
      }),
    );
    return parts.join("\n\n");
  }
  if (page === skill) {
    const source = await readSkill(skill.slug);
    return `Install it with:\n\n\`\`\`bash\n${SKILL_COMMAND}\n\`\`\`\n\n${source
      .replace(/^---\n[\s\S]*?\n---\n+/, "")
      .replace(/^# .*\n+/, "")
      .trim()}`;
  }
  return (await readRecipe(page.slug)).trim();
}

function outsideFences(text: string, change: (line: string) => string) {
  let inside = false;
  return text
    .split("\n")
    .map((line) => {
      if (line.startsWith("```")) inside = !inside;
      return inside ? line : change(line);
    })
    .join("\n");
}

export async function loadPage(page: Recipe): Promise<string> {
  const index = recipes.indexOf(page);
  const previous = recipes[index - 1];
  const next = recipes[index + 1];
  return [
    `# ${page.title}`,
    page.description,
    previous &&
      `This is step ${index + 1} of ${recipes.length}. It continues from [${previous.title}](${urlOf(previous)}).`,
    await loadBody(page),
    next && index >= 0 && `Next: [${next.title}](${urlOf(next)})`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The home page for agents: /llms.txt and /index.md. */
export async function loadIndex(): Promise<string> {
  return `# Full Stack Recipes

> Step-by-step instructions that take a coding agent from an empty folder to a working full stack app: Next.js, Effect, TanStack DB, and Neon.

The recipes build one app, a team project board with sign-in, workspaces, live tasks, private files, a daily digest and an assistant. Follow them in order. Each one lists every file it creates or changes.

## Start from the finished app

\`\`\`bash
${CLONE_COMMAND}
\`\`\`

## Recipes

${recipeList()}

[${cookbook.title}](${urlOf(cookbook)}) has all of them on one page.

## Skill

\`\`\`bash
${SKILL_COMMAND}
\`\`\``;
}

export type Lookup =
  | { readonly status: 200 | 410; readonly markdown: string }
  | { readonly status: 404 };

/**
 * What a machine-readable URL answers. Published commands use `curl` without
 * following redirects, so a removed slug answers with its replacement.
 */
export async function lookup(slug: string): Promise<Lookup> {
  const page = findPage(slug);
  if (page) return { status: 200, markdown: await loadPage(page) };
  const replacement = findPage(removed[slug] ?? "");
  if (replacement) {
    const notice = `> The recipe "${slug}" was removed. This one covers the topic now. It is one step of a series and changes files from the steps before it. Start at ${SITE_URL}/llms.txt.`;
    return {
      status: 200,
      markdown: `${notice}\n\n${await loadPage(replacement)}`,
    };
  }
  if (slug in removed) {
    return {
      status: 410,
      markdown: `# This recipe was removed\n\n"${slug}" is no longer part of Full Stack Recipes. These are the current recipes:\n\n${recipeList()}`,
    };
  }
  return { status: 404 };
}
