import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Pure logic runs in node; component tests opt into jsdom with a @vitest-environment docblock.
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
