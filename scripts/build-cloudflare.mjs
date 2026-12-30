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
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const racine = resolve(import.meta.dirname, "..");
const NODE_MODULE_RE =
  /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/;

const openNextPkgPath = require.resolve("@opennextjs/cloudflare/package.json");
const openNextBin = join(dirname(openNextPkgPath), "dist", "cli", "index.js");
const args = process.argv.slice(2);

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

/**
 * Affiche le poids réel du Worker généré et les 15 plus gros paquets inclus
 * dans `.open-next/server-functions/default/handler.mjs.meta.json` afin de
 * diagnostiquer immédiatement tout dépassement de taille d'upload Cloudflare.
 */
function logBundleSummary() {
  try {
    const handlerPath = join(
      racine,
      ".open-next",
      "server-functions",
      "default",
      "handler.mjs"
    );
    if (!existsSync(handlerPath)) {
      return;
    }
    const raw = readFileSync(handlerPath);
    const gz = gzipSync(raw, { level: 6 });
    console.log(
      `[build-cloudflare] handler.mjs : ${formatMiB(raw.byteLength)} brut · ${formatMiB(gz.byteLength)} gzip`
    );

    const metaPath = `${handlerPath}.meta.json`;
    if (!existsSync(metaPath)) {
      return;
    }
    const meta = JSON.parse(readFileSync(metaPath, "utf8"));
    const byPkg = new Map();
    const byFile = new Map();
    for (const output of Object.values(meta.outputs ?? {})) {
      for (const [inputPath, info] of Object.entries(output.inputs ?? {})) {
        const bytes = Number(info?.bytesInOutput ?? 0);
        if (bytes <= 0) {
          continue;
        }
        const normalized = inputPath.replace(/\\/g, "/");
        const nmMatch = NODE_MODULE_RE.exec(normalized);
        const key = nmMatch
          ? nmMatch[1]
          : normalized.split("/").slice(0, 3).join("/");
        byPkg.set(key, (byPkg.get(key) ?? 0) + bytes);
        byFile.set(normalized, (byFile.get(normalized) ?? 0) + bytes);
      }
    }
    const top = [...byPkg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
    if (top.length > 0) {
      console.log("[build-cloudflare] Top 15 contributeurs dans handler.mjs :");
      for (const [name, bytes] of top) {
        console.log(`  - ${name}: ${formatMiB(bytes)}`);
      }
    }
    const topFiles = [...byFile.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20);
    if (topFiles.length > 0) {
      console.log("[build-cloudflare] Top 20 fichiers dans handler.mjs :");
      for (const [filePath, bytes] of topFiles) {
        console.log(`  - ${filePath}: ${formatMiB(bytes)}`);
      }
    }

    const workerPath = join(racine, ".open-next", "worker.js");
    if (existsSync(workerPath)) {
      console.log(
        `[build-cloudflare] worker.js : ${formatMiB(statSync(workerPath).size)}`
      );
    }
  } catch (error) {
    console.warn(
      `[build-cloudflare] Résumé de taille indisponible : ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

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
  const exitCode = signal ? 1 : (code ?? 1);
  if (exitCode === 0) {
    logBundleSummary();
  }
  process.exitCode = exitCode;
});
