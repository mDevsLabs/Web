import path from "node:path";
import { defineConfig } from "vitest/config";

// Suite d'intégration PostgreSQL dédiée (`I-07`).
// N'importe PAS `tests/unit/setup.ts` afin d'autoriser les connexions SQL vers
// l'instance PostgreSQL éphémère locale ou CI (`PG_IT_DATABASE_URL`), avec un
// budget d'exécution borné à 120 s par test.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
      electron: path.resolve(import.meta.dirname, "tests/stubs/electron.ts"),
      "node-pty": path.resolve(import.meta.dirname, "tests/stubs/node-pty.ts"),
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/empty.ts"),
    },
  },
  test: {
    environment: "node",
    fileParallelism: false,
    hookTimeout: 120_000,
    include: ["tests/integration/**/*.integration.test.ts"],
    testTimeout: 120_000,
  },
});
