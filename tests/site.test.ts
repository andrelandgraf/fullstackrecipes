import { describe, expect, it } from "bun:test";

import { GET as getRecipe } from "@/app/api/recipes/[slug]/route";
import { GET as getIndex } from "@/app/llms.txt/route";
import { GET as getMarkdown } from "@/app/md/[[...path]]/route";
import { GET as getRegistryFile } from "@/app/r/[file]/route";
import { findPage, pages, recipes, removed, SITE_URL } from "@/lib/recipes";
import published from "./published-slugs.json";

const markdown = (...path: string[]) =>
  getMarkdown(new Request(SITE_URL), { params: Promise.resolve({ path }) });
const api = (slug: string, accept?: string) =>
  getRecipe(
    new Request(SITE_URL, { headers: accept ? { Accept: accept } : {} }),
    { params: Promise.resolve({ slug }) },
  );

describe("current pages", () => {
  for (const { slug, title } of pages) {
    it(`serves ${slug} as Markdown and through the API`, async () => {
      const response = await markdown("recipes", `${slug}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(
        "text/markdown; charset=utf-8",
      );
      const text = await response.text();
      expect(text).toStartWith(`# ${title}\n`);
      expect(await (await api(slug)).json()).toEqual({ content: text });
      expect(await (await api(slug, "text/markdown")).text()).toBe(text);
    });
  }

  it("lists every recipe in llms.txt and index.md", async () => {
    const text = await (await getIndex()).text();
    for (const { slug } of recipes) {
      expect(text).toContain(`${SITE_URL}/recipes/${slug}.md`);
    }
    expect(await (await markdown("index")).text()).toBe(text);
  });
});

// Every slug the site served before the recipes were rewritten, including the
// older names that already redirected.
describe("published slugs", () => {
  for (const slug of published) {
    it(`still answers ${slug}`, async () => {
      expect(findPage(slug) ?? slug in removed).toBeTruthy();
      const replacement = findPage(slug) ?? findPage(removed[slug] ?? "");
      const status = replacement ? 200 : 410;
      const response = await markdown(slug);
      expect(response.status).toBe(status);
      const text = await response.text();
      if (findPage(slug)) expect(text).toStartWith(`# ${replacement?.title}\n`);
      else if (replacement)
        expect(text).toContain(`\n# ${replacement.title}\n`);
      else expect(text).toContain(`${SITE_URL}/recipes/`);
      expect((await api(slug)).status).toBe(status);
    });
  }

  it("points removed slugs at pages that exist", () => {
    for (const replacement of Object.values(removed)) {
      if (replacement) expect(findPage(replacement)).toBeDefined();
    }
  });

  it("answers 404 for a slug that never existed", async () => {
    expect((await markdown("never-existed")).status).toBe(404);
    expect((await api("never-existed")).status).toBe(404);
  });
});

describe("shadcn registry", () => {
  const get = (file: string) =>
    getRegistryFile(new Request(SITE_URL), {
      params: Promise.resolve({ file }),
    });

  for (const file of [
    "assert.json",
    "durable-agent.json",
    "logger.json",
    "registry.json",
    "use-resumable-chat.json",
    "workflow-stream.json",
  ]) {
    it(`says that ${file} is gone`, async () => {
      const response = await get(file);
      expect(response.status).toBe(410);
      expect((await response.json()).message).toContain(`${SITE_URL}/llms.txt`);
    });
  }

  it("answers 404 for a file that never existed", async () => {
    expect((await get("never-existed.json")).status).toBe(404);
  });
});
