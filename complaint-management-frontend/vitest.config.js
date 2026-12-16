import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.js"],
    include: ["tests/components/**/*.test.{js,jsx}"],
    globals: false,
    css: false,
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "json-summary", "lcov", "html"],
      include: [
        "src/components/AuthDialog.jsx",
        "src/components/ChatbotWidget.jsx",
        "src/components/ComplaintFormDialog.jsx",
        "src/components/ComplaintTable.jsx",
        "src/components/FilterToolbar.jsx",
        "src/components/ModalDialog.jsx",
        "src/services/offlineQueue.js",
        "src/i18n/translations.js",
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
