export type Recipe = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
};

export const SITE_URL = "https://fullstackrecipes.com";
export const REPO_URL = "https://github.com/andrelandgraf/fullstackrecipes";
// The Vercel project of the live demo and the published clone command both
// point at this path.
export const STARTER_PATH = "templates/fullstackrecipe";
export const CLONE_COMMAND = `npx tiged andrelandgraf/fullstackrecipes/${STARTER_PATH}#main my-app`;
export const SKILL_COMMAND =
  "npx skills add andrelandgraf/fullstackrecipes/skills -s use-fullstackrecipes";

/** In build order. Each recipe starts from the result of the one before it. */
export const recipes: readonly Recipe[] = [
  {
    slug: "nextjs-on-vercel",
    title: "Create the app",
    description:
      "A Next.js app with TypeScript, Bun as the package manager, Prettier, and instructions for your coding agent.",
  },
  {
    slug: "shadcn-ui-setup",
    title: "Add the UI kit",
    description:
      "shadcn/ui on Base UI and Tailwind CSS, with a theme, a font and dark mode.",
  },
  {
    slug: "neon-drizzle-setup",
    title: "Add the database",
    description:
      "A Neon branch declared in neon.ts, and the app's tables as a Drizzle schema with migrations.",
  },
  {
    slug: "neon-auth-setup",
    title: "Add sign-in",
    description:
      "Email and password accounts with Managed Better Auth, a sign-in page, and one function that returns the current user.",
  },
  {
    slug: "effect-api",
    title: "Build the API",
    description:
      "An Effect backend behind one Next.js route: a Database service, typed errors, and workspaces with owners, members and invite links.",
  },
  {
    slug: "realtime-collections",
    title: "Sync data to the browser",
    description:
      "TanStack DB collections kept live by Neon Realtime, with optimistic writes. Includes a fallback without Realtime.",
  },
  {
    slug: "project-board",
    title: "Build the board",
    description:
      "The project board itself: columns, task details, members, and a workspace switcher, all reading from collections.",
  },
  {
    slug: "file-attachments",
    title: "Attach private files",
    description:
      "Uploads straight from the browser to a private Object Storage bucket, and downloads only for workspace members.",
  },
  {
    slug: "ai-sdk-setup",
    title: "Add the assistant",
    description:
      "A streaming chat about the open board, using the AI SDK and the Neon AI Gateway.",
  },
  {
    slug: "scheduled-digest",
    title: "Schedule a daily digest",
    description:
      "A Neon Function on a cron schedule that writes one summary row per workspace and day.",
  },
  {
    slug: "testing",
    title: "Test and deploy",
    description:
      "API tests against a throwaway Neon branch, a check that keeps Effect out of the browser, and the Vercel setup.",
  },
];

/** All recipes on one page, for an agent that builds the app in one go. */
export const cookbook: Recipe = {
  slug: "base-app-setup",
  title: "Build the whole app",
  description:
    "Every recipe in order. The result is the project board starter.",
};

export const skill: Recipe = {
  slug: "use-fullstackrecipes",
  title: "The Full Stack Recipes skill",
  description:
    "A skill that tells your coding agent where the recipes are and how to follow them.",
};

export const pages: readonly Recipe[] = [cookbook, skill, ...recipes];

export const findPage = (slug: string) =>
  pages.find((page) => page.slug === slug);

/**
 * Every slug this site has published and since removed, with the page that
 * covers the topic now. `null` means nothing here does.
 */
export const removed: Readonly<Record<string, string | null>> = {
  "agent-setup": "nextjs-on-vercel",
  "ai-agent-workflow": "ai-sdk-setup",
  "ai-chat": "ai-sdk-setup",
  "ai-chat-persistence": "ai-sdk-setup",
  "analytics-best-practices": null,
  assert: null,
  authentication: "neon-auth-setup",
  "authentication-best-practices": "neon-auth-setup",
  "better-auth-components": "neon-auth-setup",
  "better-auth-emails": "neon-auth-setup",
  "better-auth-profile": "neon-auth-setup",
  "better-auth-protected-routes": "neon-auth-setup",
  "better-auth-setup": "neon-auth-setup",
  "bun-testing": "testing",
  "chat-list": "ai-sdk-setup",
  "chat-naming": "ai-sdk-setup",
  "code-health-setup": "nextjs-on-vercel",
  "code-style-setup": "nextjs-on-vercel",
  "config-schema-setup": "neon-drizzle-setup",
  "custom-durable-agent": "ai-sdk-setup",
  "drizzle-queries": "effect-api",
  "env-config": "neon-drizzle-setup",
  "env-management": "neon-drizzle-setup",
  "env-validation": "neon-drizzle-setup",
  "env-workflow-vercel": "testing",
  "feature-flags-setup": null,
  "integration-tests": "testing",
  "logging-best-practices": "effect-api",
  "neon-test-branches": "testing",
  "nuqs-setup": null,
  "observability-monitoring": null,
  "og-image-generation": null,
  "pino-logging-setup": "effect-api",
  "playwright-tests": "testing",
  "ralph-loop": null,
  "ralph-loop-workflow": null,
  "ralph-setup": null,
  "resend-setup": null,
  "resumable-ai-streams": "ai-sdk-setup",
  "sentry-best-practices": null,
  "sentry-setup": null,
  "shiki-code-blocks": null,
  "stripe-subscriptions": null,
  "stripe-sync": null,
  "testing-best-practices": "testing",
  "unit-tests": "testing",
  "url-state-management": null,
  "url-state-patterns": null,
  "user-stories-setup": null,
  "using-analytics": null,
  "using-authentication": "neon-auth-setup",
  "using-drizzle-queries": "effect-api",
  "using-logging": "effect-api",
  "using-nuqs": null,
  "using-ralph-loop": null,
  "using-sentry": null,
  "using-tests": "testing",
  "using-user-stories": null,
  "using-workflows": "ai-sdk-setup",
  "vercel-analytics-setup": null,
  "workflow-best-practices": "ai-sdk-setup",
  "workflow-setup": "ai-sdk-setup",
};
