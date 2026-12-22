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
    realtime: {
      // Browser origins that may connect. Add the address of your deployed app,
      // then run `neon deploy --update-existing`. A missing one shows no error,
      // only no updates.
      allowedOrigins: ["http://localhost:3000"],
    },
  },
});
