import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{core,packages/*,modules/*,apps/*}/tests/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
  },
});
