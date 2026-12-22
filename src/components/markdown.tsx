import { Marked } from "marked";
import { codeToHtml } from "shiki";

import { CopyButtons } from "./copy-button";

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>|&[^;]+;|[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** Renders this repo's own Markdown, so the HTML can be trusted. */
export async function Markdown({ content }: { readonly content: string }) {
  const code = new Map<string, string>();
  const ids = new Map<string, number>();
  const marked = new Marked({
    async: true,
    async walkTokens(token) {
      if (token.type !== "code") return;
      const [language = "text"] = (token.lang ?? "").split(" ");
      code.set(
        token.raw,
        await codeToHtml(token.text, {
          lang: language || "text",
          themes: { light: "github-light", dark: "github-dark-default" },
          defaultColor: false,
        }),
      );
    },
    renderer: {
      code({ raw, lang }) {
        const title = /title=(\S+)/.exec(lang ?? "")?.[1];
        const verb = lang?.startsWith("diff") ? "Change" : "Write";
        const caption = title
          ? `${verb} <b>${escape(title)}</b>`
          : lang === "bash"
            ? "Run"
            : "";
        return `<figure><figcaption><span>${caption}</span><button type="button" data-copy>Copy</button></figcaption>${code.get(raw) ?? ""}</figure>`;
      },
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        // "Check" appears once per recipe on the page with all of them.
        const slug = slugify(text);
        const count = (ids.get(slug) ?? 0) + 1;
        ids.set(slug, count);
        const id = count === 1 ? slug : `${slug}-${count}`;
        return `<h${depth} id="${id}"><a href="#${id}">${text}</a></h${depth}>`;
      },
    },
  });
  const html = await marked.parse(content);
  return (
    <CopyButtons>
      <article className="prose" dangerouslySetInnerHTML={{ __html: html }} />
    </CopyButtons>
  );
}
