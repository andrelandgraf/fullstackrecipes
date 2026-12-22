import Link from "next/link";

import { REPO_URL } from "@/lib/recipes";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader() {
  return (
    <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5 text-sm">
      <Link href="/" className="font-semibold tracking-tight">
        Full Stack Recipes
      </Link>
      <nav className="flex items-center gap-5 text-muted-foreground">
        <a href={REPO_URL} className="hover:text-foreground">
          GitHub
        </a>
        <ThemeToggle />
      </nav>
    </header>
  );
}
