shadcn/ui copies components into `components/ui`, where you can change them. They are built on Base UI, which handles focus, keyboard control and screen readers.

## Install the components

```bash
bunx shadcn@4.24.1 init -b base -p nova -y
bunx shadcn@4.24.1 add button input label dialog dropdown-menu select avatar badge sonner sheet skeleton field -y
```

## Set the theme

Components take their colors from CSS variables. Replace the generated stylesheet with this one, which has a light and a dark set. To make the app yours, start with `--primary`.

```css title=app/globals.css
@import "tailwindcss";
@source not "../node_modules";
@import "tw-animate-css";
@import "shadcn/tailwind.css";

@custom-variant dark (&:is(.dark *));

@theme inline {
  --font-heading: var(--font-sans);
  --font-sans: var(--font-sans);
  --color-sidebar-ring: var(--sidebar-ring);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar: var(--sidebar);
  --color-chart-5: var(--chart-5);
  --color-chart-4: var(--chart-4);
  --color-chart-3: var(--chart-3);
  --color-chart-2: var(--chart-2);
  --color-chart-1: var(--chart-1);
  --color-ring: var(--ring);
  --color-input: var(--input);
  --color-border: var(--border);
  --color-destructive: var(--destructive);
  --color-accent-foreground: var(--accent-foreground);
  --color-accent: var(--accent);
  --color-muted-foreground: var(--muted-foreground);
  --color-muted: var(--muted);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-secondary: var(--secondary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary: var(--primary);
  --color-popover-foreground: var(--popover-foreground);
  --color-popover: var(--popover);
  --color-card-foreground: var(--card-foreground);
  --color-card: var(--card);
  --color-foreground: var(--foreground);
  --color-background: var(--background);
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);
}

:root {
  --background: oklch(0.984 0.003 165);
  --foreground: oklch(0.21 0.015 170);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.21 0.015 170);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.21 0.015 170);
  --primary: oklch(0.47 0.1 163);
  --primary-foreground: oklch(0.99 0.005 165);
  --secondary: oklch(0.955 0.008 165);
  --secondary-foreground: oklch(0.28 0.02 170);
  --muted: oklch(0.955 0.006 165);
  --muted-foreground: oklch(0.5 0.015 170);
  --accent: oklch(0.945 0.015 165);
  --accent-foreground: oklch(0.28 0.02 170);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0.905 0.008 165);
  --input: oklch(0.88 0.01 165);
  --ring: oklch(0.6 0.1 163);
  --chart-1: oklch(0.87 0 0);
  --chart-2: oklch(0.556 0 0);
  --chart-3: oklch(0.439 0 0);
  --chart-4: oklch(0.371 0 0);
  --chart-5: oklch(0.269 0 0);
  --radius: 0.625rem;
  --sidebar: oklch(0.985 0 0);
  --sidebar-foreground: oklch(0.145 0 0);
  --sidebar-primary: oklch(0.205 0 0);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.97 0 0);
  --sidebar-accent-foreground: oklch(0.205 0 0);
  --sidebar-border: oklch(0.922 0 0);
  --sidebar-ring: oklch(0.708 0 0);
}

.dark {
  --background: oklch(0.17 0.008 170);
  --foreground: oklch(0.96 0.005 165);
  --card: oklch(0.215 0.01 170);
  --card-foreground: oklch(0.96 0.005 165);
  --popover: oklch(0.235 0.011 170);
  --popover-foreground: oklch(0.96 0.005 165);
  --primary: oklch(0.79 0.13 163);
  --primary-foreground: oklch(0.19 0.03 165);
  --secondary: oklch(0.28 0.012 170);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.255 0.01 170);
  --muted-foreground: oklch(0.72 0.015 168);
  --accent: oklch(0.3 0.018 168);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.704 0.191 22.216);
  --border: oklch(1 0 0 / 10%);
  --input: oklch(1 0 0 / 15%);
  --ring: oklch(0.65 0.1 163);
  --chart-1: oklch(0.87 0 0);
  --chart-2: oklch(0.556 0 0);
  --chart-3: oklch(0.439 0 0);
  --chart-4: oklch(0.371 0 0);
  --chart-5: oklch(0.269 0 0);
  --sidebar: oklch(0.205 0 0);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-primary: oklch(0.488 0.243 264.376);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.269 0 0);
  --sidebar-accent-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(1 0 0 / 10%);
  --sidebar-ring: oklch(0.556 0 0);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
  html {
    @apply font-sans;
  }
}
```

## Set the font and dark mode

`ThemeProvider` puts a `dark` class on `<html>`. It follows the system setting until someone chooses. `suppressHydrationWarning` is there because the class is set before React starts.

```tsx title=app/layout.tsx
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { ThemeProvider } from "next-themes";

import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geist = Geist({ variable: "--font-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Project board",
  description: "Plan work with your team on a live board.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={geist.variable} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <ThemeProvider attribute="class" disableTransitionOnChange>
          {children}
          <Toaster position="bottom-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
```

```tsx title=app/not-found.tsx
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-sm space-y-4 px-6 pt-[20dvh]">
      <h1 className="text-2xl font-semibold tracking-tight">
        This page doesn&apos;t exist, or you don&apos;t have access to it
      </h1>
      <Link href="/" className="underline underline-offset-4">
        Go to your board
      </Link>
    </main>
  );
}
```

Replace the start page for now. A later recipe turns it into the board.

```tsx title=app/page.tsx
import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-sm space-y-6 px-6 pt-[20dvh]">
      <h1 className="text-2xl font-semibold tracking-tight">Project board</h1>
      <Button size="lg">It works</Button>
    </main>
  );
}
```

## Check

```bash
bun run fmt
bun run typecheck
bun run dev
```

The page shows a green button. Switch your system between light and dark, and the page follows.
