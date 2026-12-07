import { defineConfig } from "vitest/config";

// Isolated UI helper tests: no server setup, database imports, browser, or full suite.
export default defineConfig({
  root: process.cwd(),
  test: {
    environment: "node",
    include: ["client/src/components/campaigns/campaignUi.test.ts"],
  },
});
