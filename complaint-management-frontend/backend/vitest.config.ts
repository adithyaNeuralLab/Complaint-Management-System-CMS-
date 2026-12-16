import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globals: false,
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: "forks",
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      SKIP_AUTO_DB_CONNECT: "true",
    },
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "json-summary", "lcov", "html"],
      include: [
        "middleware/**/*.ts",
        "models/**/*.ts",
        "routes/**/*.ts",
        "schemas/**/*.ts",
        "services/**/*.ts",
        "utils/**/*.ts",
      ],
      exclude: [
        "config/**",
        "dist/**",
        "tests/**",
        "scripts/**",
        "seed.ts",
        "seedData.ts",
        "server.ts",
        "vitest.config.ts",
      ],
      thresholds: {
        lines: 80,
        statements: 80,
        functions: 75,
        branches: 65,
      },
    },
  },
});
