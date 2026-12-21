import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  // JSX in tests uses the automatic runtime (no explicit React import needed).
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "e2e-acceptance/**/*.test.ts"],
    // Node for pure logic; happy-dom (a real DOM) for component/tsx tests.
    environmentMatchGlobs: [
      ["src/**/*.test.tsx", "happy-dom"],
    ],
    environment: "node",
    // Node 25+ has its own `localStorage` global, which hides the DOM environment's one; switch it off in the workers.
    poolOptions: {
      forks: { execArgv: process.allowedNodeEnvironmentFlags.has("--no-experimental-webstorage") ? ["--no-experimental-webstorage"] : [] },
    },
    setupFiles: ["./src/test/setup.ts"],
  },
});
