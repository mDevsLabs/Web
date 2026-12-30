#!/usr/bin/env node
/**
 * Compile l'application Next.js pour Cloudflare Workers via OpenNext
 * (`@opennextjs/cloudflare`), sans toucher au flux de build Vercel.
 *
 * `opennextjs-cloudflare build` invoque automatiquement `pnpm run build`
 * (CSS Vibe/Site, manifestes statiques, `scripts/build-next.mjs`) avec
 * `BUILD_TARGET=cloudflare` et `NEXT_PUBLIC_DEPLOY_TARGET=cloudflare`, puis
 * assemble le Worker dans `.open-next/worker.js` et les assets statiques dans
 * `.open-next/assets/`.
 */

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const racine = resolve(import.meta.dirname, "..");

const openNextPkgPath = require.resolve("@opennextjs/cloudflare/package.json");
const openNextBin = join(dirname(openNextPkgPath), "dist", "cli", "index.js");
const args = process.argv.slice(2);

const enfant = spawn(process.execPath, [openNextBin, "build", ...args], {
  cwd: racine,
  env: {
    ...process.env,
    BUILD_TARGET: "cloudflare",
    NEXT_PUBLIC_DEPLOY_TARGET: "cloudflare",
  },
  stdio: "inherit",
});

const relayer = (signal) => {
  if (!enfant.killed) {
    enfant.kill(signal);
  }
};
process.on("SIGINT", () => relayer("SIGINT"));
process.on("SIGTERM", () => relayer("SIGTERM"));

enfant.on("error", (erreur) => {
  console.error(`[build-cloudflare] Lancement impossible : ${erreur.message}`);
  process.exitCode = 1;
});

enfant.on("exit", (code, signal) => {
  process.exitCode = signal ? 1 : (code ?? 1);
});
