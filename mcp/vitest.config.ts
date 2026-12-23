import { defineConfig } from "vitest/config";

// Run from here with `npm test`. Vitest itself comes from the repository root;
// these tests need this folder's own dependencies (the MCP SDK), which the root does not install.
export default defineConfig({
  root: import.meta.dirname,
  // Each parity case starts the npm package as a process of its own; a busy machine needs a while for that.
  test: { environment: "node", include: ["test/**/*.test.ts"], testTimeout: 20_000 },
});
