import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CopyButton } from "@/components/copy-button";
import { Markdown } from "@/components/markdown";
import { loadBody, loadPage } from "@/lib/markdown";
import { findPage, pages, recipes } from "@/lib/recipes";

type Props = PageProps<"/recipes/[slug]">;

export const dynamicParams = false;

export function generateStaticParams() {
  return pages.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = findPage(slug);
  return {
    title: page?.title,
    description: page?.description,
    alternates: { canonical: `/recipes/${slug}` },
  };
}

export default async function RecipePage({ params }: Props) {
  const page = findPage((await params).slug);
  if (!page) notFound();
  const index = recipes.indexOf(page);
  const next = index >= 0 ? recipes[index + 1] : undefined;

  return (
    <main className="mx-auto w-full max-w-3xl px-5 pt-10 pb-24">
      <div className="mb-10 space-y-4 border-b pb-8">
        {index >= 0 && (
          <p className="text-sm text-muted-foreground">
            Step {index + 1} of {recipes.length}
          </p>
        )}
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {page.title}
        </h1>
        <p className="text-lg text-pretty text-muted-foreground">
          {page.description}
        </p>
        <CopyButton text={await loadPage(page)}>Copy as Markdown</CopyButton>
      </div>
      <Markdown content={await loadBody(page)} />
      {next && (
        <Link
          href={`/recipes/${next.slug}`}
          className="mt-14 block rounded-xl border p-5 hover:bg-card"
        >
          <span className="text-sm text-muted-foreground">Next step</span>
          <span className="block font-medium">{next.title}</span>
        </Link>
      )}
    </main>
  );
}
