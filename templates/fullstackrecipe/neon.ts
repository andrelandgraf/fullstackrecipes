import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  aiGateway: true,
  buckets: { attachments: {} },
  functions: {
    digest: { name: "Daily digest", source: "functions/digest.ts" },
  },
  triggers: {
    "daily-digest": {
      type: "schedule",
      function: "digest",
      cron: "0 13 * * *",
    },
  },
  preview: {
    // Each branch has its own list of addresses that may connect. Set it with
    // `neon realtime enable --allowed-origin`. A deploy keeps it.
    realtime: true,
  },
});
