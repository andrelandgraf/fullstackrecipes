// Keeps the recipes and the starter identical.
//
//   bun run recipes:check                     follow every recipe, compare with the starter
//   bun run recipes:apply <dir> [last-slug]   write the files of the recipes into <dir>
//
// It only writes files. Commands in a recipe, such as `bun add`, are yours to run.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { recipes, STARTER_PATH } from "../src/lib/recipes";

const ROOT = path.join(import.meta.dirname, "..");

// Written by the commands in the recipes, so the recipes don't list them.
const GENERATED = [
  /^bun\.lock$/,
  /^components\.json$/,
  /^components\/ui\//,
  /^lib\/utils\.ts$/,
  /^next\.config\.ts$/,
  /^package\.json$/,
  /^server\/db\/migrations\//,
  /^tsconfig\.json$/,
  /^app\/favicon\.ico$/,
];
// Written about the starter as a whole.
const STARTER_ONLY = [/^README\.md$/];

type Block = {
  readonly file: string;
  readonly isDiff: boolean;
  readonly text: string;
};

function parse(markdown: string): Block[] {
  const fences = /^```(\S+) title=(\S+)\n([\s\S]*?)^```$/gm;
  return [...markdown.matchAll(fences)].map(([, language, file, text]) => {
    if (!file || text === undefined) throw new Error("Broken code fence");
    return { file, isDiff: language === "diff", text };
  });
}

/** Applies a diff whose hunks are separated by `@@` lines. */
function patch(source: string, { file, text }: Block): string {
  let result = source;
  for (const hunk of text.split(/^@@.*\n/m).filter((hunk) => hunk.trim())) {
    const lines = hunk.replace(/\n$/, "").split("\n");
    const side = (drop: string) =>
      lines
        .filter((line) => !line.startsWith(drop))
        .map((line) => `${line.slice(1)}\n`)
        .join("");
    const before = side("+");
    const matches = result.split(before).length - 1;
    if (matches !== 1) {
      throw new Error(`${file}: a hunk matches ${matches} places:\n${hunk}`);
    }
    result = result.replace(before, () => side("-"));
  }
  return result;
}

async function apply(directory: string, last?: string): Promise<Set<string>> {
  const files = new Set<string>();
  for (const { slug } of recipes) {
    const source = path.join(ROOT, "docs", "recipes", `${slug}.md`);
    for (const block of parse(await readFile(source, "utf-8"))) {
      const target = path.join(directory, block.file);
      try {
        const text = block.isDiff
          ? patch(await readFile(target, "utf-8"), block)
          : block.text;
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, text);
      } catch (cause) {
        throw new Error(`docs/recipes/${slug}.md: ${block.file}`, { cause });
      }
      files.add(block.file);
    }
    if (slug === last) break;
  }
  return files;
}

async function check() {
  const starter = path.join(ROOT, STARTER_PATH);
  const directory = await mkdtemp(path.join(tmpdir(), "recipes-"));
  try {
    const problems: string[] = [];
    const written = await apply(directory);
    for (const file of written) {
      const expected = await readFile(path.join(starter, file), "utf-8").catch(
        () => null,
      );
      const actual = await readFile(path.join(directory, file), "utf-8");
      if (expected === null) problems.push(`${file} is not in the starter`);
      else if (expected !== actual) problems.push(`${file} differs`);
    }
    for (const file of await starterFiles(starter)) {
      if (!written.has(file)) problems.push(`${file} is in no recipe`);
    }
    if (problems.length > 0) {
      console.error(problems.join("\n"));
      process.exitCode = 1;
      return;
    }
    console.log(`${written.size} files in the recipes match the starter.`);
  } finally {
    await rm(directory, { recursive: true });
  }
}

async function starterFiles(starter: string) {
  const git = Bun.spawnSync(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "."],
    { cwd: starter },
  );
  if (!git.success) throw new Error(git.stderr.toString());
  return git.stdout
    .toString()
    .split("\n")
    .filter(Boolean)
    .filter((file) =>
      [...GENERATED, ...STARTER_ONLY].every((pattern) => !pattern.test(file)),
    );
}

const [command, directory, last] = process.argv.slice(2);
if (command === "check") {
  await check();
} else if (command === "apply" && directory) {
  if (last && !recipes.some(({ slug }) => slug === last)) {
    throw new Error(`There is no recipe called ${last}`);
  }
  const files = await apply(path.resolve(directory), last);
  console.log(`Wrote ${files.size} files to ${directory}`);
} else {
  console.error("Usage: recipes.ts check | apply <dir> [last-slug]");
  process.exit(1);
}
