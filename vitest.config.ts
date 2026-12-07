import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

// Extends vite.config.ts so tests get the same SvelteKit options (remote functions, async Svelte)
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      projects: [
        {
          extends: true,
          test: { name: "unit", include: ["tests/unit/**/*.test.ts"] },
        },
        {
          extends: true,
          test: {
            name: "integration",
            include: ["tests/integration/**/*.test.ts"],
            // One Postgres container per run; each file gets its own database
            globalSetup: ["tests/utils/global-setup.ts"],
            hookTimeout: 30_000,
          },
        },
      ],
    },
  }),
);
