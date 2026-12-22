import type { NextConfig } from "next";

import { removed } from "./src/lib/recipes";

// Routes of the demo app that used to live on this site.
const demoRoutes = [
  "/chats/:path*",
  "/profile",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async redirects() {
    return [
      { source: "/recipes", destination: "/#recipes", permanent: false },
      ...demoRoutes.map((source) => ({
        source,
        destination: "/",
        permanent: false,
      })),
      ...Object.entries(removed).map(([slug, replacement]) => ({
        source: `/recipes/${slug}`,
        destination: replacement ? `/recipes/${replacement}` : "/#recipes",
        permanent: false,
      })),
    ];
  },
  async rewrites() {
    return [
      { source: "/index.md", destination: "/md" },
      { source: "/.md", destination: "/md" },
      { source: "/:path*.md", destination: "/md/:path*" },
    ];
  },
};

export default nextConfig;
