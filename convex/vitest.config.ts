import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["**/*.mutations.test.ts"], exclude: ["**/node_modules/**", "**/test-results/**"] },
});
