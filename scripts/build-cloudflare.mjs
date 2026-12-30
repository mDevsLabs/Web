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

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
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

function logMetaBreakdown(label, filePath, maxFiles) {
  if (!existsSync(filePath)) {
    return;
  }
  const raw = readFileSync(filePath);
  const gz = gzipSync(raw, { level: 6 });
  console.log(
    `[build-cloudflare] ${label} : ${formatMiB(raw.byteLength)} brut · ${formatMiB(gz.byteLength)} gzip`
  );

  const metaPath = `${filePath}.meta.json`;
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
    console.log(`[build-cloudflare] Top 15 contributeurs dans ${label} :`);
    for (const [name, bytes] of top) {
      console.log(`  - ${name}: ${formatMiB(bytes)}`);
    }
  }
  const topFiles = [...byFile.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxFiles);
  if (topFiles.length > 0) {
    console.log(`[build-cloudflare] Top ${maxFiles} fichiers dans ${label} :`);
    for (const [inputFile, bytes] of topFiles) {
      console.log(`  - ${inputFile}: ${formatMiB(bytes)}`);
    }
  }
}

/**
 * Mesure localement le temps CPU de démarrage du Worker via `wrangler check startup`
 * en CI Cloudflare (`WORKERS_CI=1`) pour diagnostiquer immédiatement tout
 * dépassement `code: 10021` sans jamais bloquer le build.
 */
function logStartupProfile() {
  if (process.env.WORKERS_CI !== "1") {
    return;
  }
  const profilePath = join(tmpdir(), `cf-startup-${process.pid}.cpuprofile`);
  try {
    const wranglerPkgPath = require.resolve("wrangler/package.json");
    const wranglerBin = join(dirname(wranglerPkgPath), "bin", "wrangler.js");
    const check = spawnSync(
      process.execPath,
      [wranglerBin, "check", "startup", "--outfile", profilePath],
      {
        cwd: racine,
        encoding: "utf8",
        env: process.env,
        timeout: 45_000,
      }
    );
    if (check.stdout) {
      for (const line of check.stdout.split("\n")) {
        if (line.trim()) {
          console.log(`[build-cloudflare:startup] ${line}`);
        }
      }
    }
    if (!existsSync(profilePath)) {
      return;
    }
    const profile = JSON.parse(readFileSync(profilePath, "utf8"));
    const nodes = new Map(
      (profile.nodes ?? []).map((node) => [node.id, node.callFrame ?? {}])
    );
    const samples = profile.samples ?? [];
    const deltas = profile.timeDeltas ?? [];
    const byFrame = new Map();
    for (let i = 0; i < samples.length; i += 1) {
      const frame = nodes.get(samples[i]);
      if (!frame) {
        continue;
      }
      const fnName = frame.functionName || "(anonymous)";
      const loc = frame.url ? `${frame.url}:${frame.lineNumber ?? 0}` : "";
      const key = loc ? `${fnName} (${loc})` : fnName;
      byFrame.set(key, (byFrame.get(key) ?? 0) + (deltas[i] ?? 0));
    }
    const topFrames = [...byFrame.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15);
    if (topFrames.length > 0) {
      console.log("[build-cloudflare:startup] Top 15 fonctions au démarrage :");
      for (const [name, us] of topFrames) {
        console.log(`  - ${(us / 1000).toFixed(1)} ms : ${name}`);
      }
    }
  } catch (error) {
    console.warn(
      `[build-cloudflare:startup] Profilage indisponible : ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    rmSync(profilePath, { force: true });
  }
}

/**
 * Affiche le poids réel du Worker généré et les plus gros contributeurs
 * dans `handler.mjs` et `middleware/handler.mjs`.
 */
function logBundleSummary() {
  try {
    logMetaBreakdown(
      "handler.mjs",
      join(racine, ".open-next", "server-functions", "default", "handler.mjs"),
      20
    );
    logMetaBreakdown(
      "middleware/handler.mjs",
      join(racine, ".open-next", "middleware", "handler.mjs"),
      10
    );

    const workerPath = join(racine, ".open-next", "worker.js");
    if (existsSync(workerPath)) {
      console.log(
        `[build-cloudflare] worker.js : ${formatMiB(statSync(workerPath).size)}`
      );
    }
    logStartupProfile();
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
