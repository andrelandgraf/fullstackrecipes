import Image from "next/image";
import Link from "next/link";

import { CopyButton } from "@/components/copy-button";
import {
  CLONE_COMMAND,
  cookbook,
  recipes,
  REPO_URL,
  SITE_URL,
  skill,
  STARTER_PATH,
} from "@/lib/recipes";
import boardDark from "../../public/board-dark.png";
import boardLight from "../../public/board-light.png";

const PROMPT = `Build the app from ${SITE_URL}/llms.txt in this folder. Follow the recipes in order and run the check at the end of each one before you start the next.`;

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-20 px-5 pt-14 pb-24">
      <section className="space-y-8">
        <div className="max-w-2xl space-y-4">
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Recipes your coding agent can build a full stack app from
          </h1>
          <p className="text-lg text-pretty text-muted-foreground">
            {recipes.length} steps lead from an empty folder to a team project
            board with sign-in, live tasks, private files, a daily digest and an
            assistant. It runs on Next.js, Effect, TanStack DB and Neon, and the
            code is yours.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Snippet title="Give your agent this prompt" text={PROMPT} />
          <Snippet
            title="Or start from the finished app"
            text={CLONE_COMMAND}
          />
        </div>
        <a
          href={`${REPO_URL}/tree/main/${STARTER_PATH}`}
          className="block overflow-hidden rounded-xl border"
        >
          {[
            { src: boardLight, className: "dark:hidden" },
            { src: boardDark, className: "hidden dark:block" },
          ].map(({ src, className }) => (
            <Image
              key={src.src}
              src={src}
              className={className}
              alt="The project board, with tasks in three columns and a daily digest"
              sizes="(min-width: 1024px) 984px, 100vw"
            />
          ))}
        </a>
      </section>

      <section id="recipes" className="scroll-mt-8 space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight">The recipes</h2>
        <ol className="divide-y border-y">
          {recipes.map((recipe, index) => (
            <li key={recipe.slug}>
              <Link
                href={`/recipes/${recipe.slug}`}
                className="group grid grid-cols-[2rem_1fr] gap-x-2 py-4 sm:grid-cols-[2rem_15rem_1fr]"
              >
                <span className="text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <span className="font-medium group-hover:underline group-hover:underline-offset-4">
                  {recipe.title}
                </span>
                <span className="col-start-2 text-pretty text-muted-foreground sm:col-start-3">
                  {recipe.description}
                </span>
              </Link>
            </li>
          ))}
        </ol>
        <p className="text-muted-foreground">
          Every page is also Markdown: add <code>.md</code> to its address.{" "}
          <Link href={`/recipes/${cookbook.slug}`} className="link">
            All recipes on one page
          </Link>
          , and{" "}
          <Link href={`/recipes/${skill.slug}`} className="link">
            a skill for your agent
          </Link>
          .
        </p>
      </section>
    </main>
  );
}

function Snippet({
  title,
  text,
}: {
  readonly title: string;
  readonly text: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-medium">{title}</h2>
        <CopyButton text={text} />
      </div>
      <p className="font-mono text-sm break-words text-muted-foreground">
        {text}
      </p>
    </div>
  );
}
