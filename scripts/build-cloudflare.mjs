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
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const racine = resolve(import.meta.dirname, "..");
const NODE_MODULE_RE =
  /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/;
const LAZY_SERVER_IMPORT_RE =
  /import\(\s*["']\.\/server-functions\/default\/handler\.mjs["']\s*\)/g;
const LAZY_IMPORT_MARKER = "__MAI_LAZY_SERVER_HANDLER_IMPORT__";
const LAZY_IMPORT_MARKER_CALL_RE = /__MAI_LAZY_SERVER_HANDLER_IMPORT__\(\s*\)/g;
const INSTANT_EXPORT_LINE_RE = /^export const instant\s*=\s*false;\s*$/gm;
const INSTANT_EXPORT_MASKED_LINE =
  "// [cloudflare-build] export const instant = false;";

const openNextPkgPath = require.resolve("@opennextjs/cloudflare/package.json");
const openNextBin = join(dirname(openNextPkgPath), "dist", "cli", "index.js");
const wranglerPkgPath = require.resolve("wrangler/package.json");
const wranglerBin = join(dirname(wranglerPkgPath), "bin", "wrangler.js");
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

function runWranglerBundlePass(entryPath, configPath, outDir, label) {
  rmSync(outDir, { force: true, recursive: true });
  mkdirSync(outDir, { recursive: true });
  const result = spawnSync(
    process.execPath,
    [
      wranglerBin,
      "deploy",
      entryPath,
      "--config",
      configPath,
      "--dry-run",
      "--outdir",
      outDir,
    ],
    {
      cwd: racine,
      env: process.env,
      stdio: "inherit",
    }
  );
  if (result.status !== 0) {
    throw new Error(
      `Échec de l'assemblage Wrangler (${label}, code ${result.status ?? 1}).`
    );
  }
}

function findPrimaryJsFile(dirPath, preferredBasenames) {
  const entries = readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
  for (const preferred of preferredBasenames) {
    if (entries.includes(preferred)) {
      return preferred;
    }
  }
  const fallback = entries.find(
    (name) =>
      (name.endsWith(".js") || name.endsWith(".mjs")) && !name.endsWith(".map")
  );
  if (!fallback) {
    throw new Error(
      `Aucun module JS produit dans ${dirPath} (trouvés : ${entries.join(", ")}).`
    );
  }
  return fallback;
}

function copyAuxFiles(fromDir, toDir, excludeName) {
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name === excludeName) {
      continue;
    }
    if (entry.name.endsWith(".map")) {
      continue;
    }
    copyFileSync(join(fromDir, entry.name), join(toDir, entry.name));
  }
}

/**
 * Découpe le Worker final en deux modules ESM distincts dans `.open-next/cf-dist/` :
 *   1. `worker.js` (~0,95 MiB) : point d'entrée léger + middleware `proxy.ts`,
 *      évalué seul au démarrage du Worker (`workerd` ne parse pas le serveur
 *      complet lors de la validation de déploiement `code: 10021`).
 *   2. `server-handler.mjs` (~38 MiB) : gestionnaire Next.js complet pré-bundlé
 *      avec `nodejs_compat`, chargé paresseusement via `import("./server-handler.mjs")`
 *      uniquement dans `fetch()`.
 *
 * Sans cette séparation, Wrangler (`bundle: true`) fusionne `handler.mjs` dans
 * `worker.js` et le seul parsing V8 du fichier unique (~704 ms en CI) dépasse
 * le budget CPU de démarrage Cloudflare (`code: 10021`).
 */
function buildSplitWorkerModules() {
  const openNextDir = join(racine, ".open-next");
  const sourceWorkerPath = join(openNextDir, "worker.js");
  const sourceHandlerPath = join(
    openNextDir,
    "server-functions",
    "default",
    "handler.mjs"
  );
  if (!existsSync(sourceWorkerPath) || !existsSync(sourceHandlerPath)) {
    throw new Error(
      "Sortie OpenNext incomplète : worker.js ou server-functions/default/handler.mjs introuvable."
    );
  }

  const wranglerConfig = JSON.parse(
    readFileSync(join(racine, "wrangler.jsonc"), "utf8")
  );
  const distDir = join(openNextDir, "cf-dist");
  const serverOutDir = join(openNextDir, "cf-dist-server");
  const entryOutDir = join(openNextDir, "cf-dist-entry");
  const tempConfigPath = join(openNextDir, "cf-bundle-tmp.json");
  const tempEntryPath = join(openNextDir, "worker-split-entry.js");

  rmSync(distDir, { force: true, recursive: true });
  mkdirSync(distDir, { recursive: true });

  writeFileSync(
    tempConfigPath,
    JSON.stringify(
      {
        compatibility_date: wranglerConfig.compatibility_date,
        compatibility_flags: wranglerConfig.compatibility_flags,
        keep_names: false,
        minify: true,
        name: wranglerConfig.name ?? "mai",
        upload_source_maps: false,
      },
      null,
      2
    )
  );

  try {
    console.log(
      "[build-cloudflare] Assemblage séparé de server-handler.mjs (chargé à la demande)…"
    );
    runWranglerBundlePass(
      sourceHandlerPath,
      tempConfigPath,
      serverOutDir,
      "server-handler.mjs"
    );
    const serverMainFile = findPrimaryJsFile(serverOutDir, [
      "handler.mjs",
      "handler.js",
    ]);
    copyFileSync(
      join(serverOutDir, serverMainFile),
      join(distDir, "server-handler.mjs")
    );
    copyAuxFiles(serverOutDir, distDir, serverMainFile);

    const workerSource = readFileSync(sourceWorkerPath, "utf8");
    const patchedWorkerSource = workerSource.replace(
      LAZY_SERVER_IMPORT_RE,
      `${LAZY_IMPORT_MARKER}()`
    );
    if (patchedWorkerSource === workerSource) {
      throw new Error(
        'Import dynamique "./server-functions/default/handler.mjs" introuvable dans .open-next/worker.js.'
      );
    }
    writeFileSync(tempEntryPath, patchedWorkerSource);

    console.log(
      "[build-cloudflare] Assemblage séparé du point d'entrée léger worker.js…"
    );
    runWranglerBundlePass(
      tempEntryPath,
      tempConfigPath,
      entryOutDir,
      "worker.js"
    );
    const entryMainFile = findPrimaryJsFile(entryOutDir, [
      "worker-split-entry.js",
      "worker-split-entry.mjs",
    ]);
    const bundledEntry = readFileSync(join(entryOutDir, entryMainFile), "utf8");
    const restoredEntry = bundledEntry.replace(
      LAZY_IMPORT_MARKER_CALL_RE,
      'import("./server-handler.mjs")'
    );
    if (restoredEntry === bundledEntry) {
      throw new Error(
        `Marqueur ${LAZY_IMPORT_MARKER}() introuvable après assemblage de worker.js.`
      );
    }
    writeFileSync(join(distDir, "worker.js"), restoredEntry);
    copyAuxFiles(entryOutDir, distDir, entryMainFile);

    const entryRaw = readFileSync(join(distDir, "worker.js"));
    const entryGz = gzipSync(entryRaw, { level: 6 });
    const serverRaw = readFileSync(join(distDir, "server-handler.mjs"));
    const serverGz = gzipSync(serverRaw, { level: 6 });
    console.log(
      `[build-cloudflare] cf-dist/worker.js (démarrage) : ${formatMiB(entryRaw.byteLength)} brut · ${formatMiB(entryGz.byteLength)} gzip`
    );
    console.log(
      `[build-cloudflare] cf-dist/server-handler.mjs (lazy) : ${formatMiB(serverRaw.byteLength)} brut · ${formatMiB(serverGz.byteLength)} gzip`
    );
  } finally {
    rmSync(tempConfigPath, { force: true });
    rmSync(tempEntryPath, { force: true });
    rmSync(serverOutDir, { force: true, recursive: true });
    rmSync(entryOutDir, { force: true, recursive: true });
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

/**
 * Masque temporairement `export const instant = false;` dans `app/` pendant
 * le build Cloudflare (`cacheComponents: false` + `experimental.useCache: true`).
 *
 * Next.js 16 rejette la directive de segment `export const instant = false`
 * lorsque `cacheComponents` est désactivé (`get-page-static-info.js`). Ce
 * masquage est strictement limité à la durée du build Cloudflare et restauré
 * à l'octet près dès la fin du processus (y compris sur erreur ou signal),
 * sans jamais toucher au comportement Vercel (`cacheComponents: true`).
 */
const maskedInstantFiles = new Map();

function maskInstantExportsForCloudflare() {
  const appDir = join(racine, "app");
  if (!existsSync(appDir)) {
    return;
  }
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
        continue;
      }
      if (!(entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
        continue;
      }
      const original = readFileSync(fullPath, "utf8");
      if (!original.includes("export const instant")) {
        continue;
      }
      const patched = original.replace(
        INSTANT_EXPORT_LINE_RE,
        INSTANT_EXPORT_MASKED_LINE
      );
      if (patched !== original) {
        maskedInstantFiles.set(fullPath, original);
        writeFileSync(fullPath, patched, "utf8");
      }
    }
  };
  visit(appDir);
  if (maskedInstantFiles.size > 0) {
    console.log(
      `[build-cloudflare] ${maskedInstantFiles.size} exports \`instant = false\` masqués pour le build Cloudflare (cacheComponents désactivé).`
    );
  }
}

function restoreInstantExports() {
  if (maskedInstantFiles.size === 0) {
    return;
  }
  for (const [filePath, original] of maskedInstantFiles.entries()) {
    try {
      writeFileSync(filePath, original, "utf8");
    } catch (error) {
      console.error(
        `[build-cloudflare] Restauration impossible pour ${filePath} : ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  maskedInstantFiles.clear();
}

maskInstantExportsForCloudflare();
process.on("exit", restoreInstantExports);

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
  restoreInstantExports();
};
process.on("SIGINT", () => relayer("SIGINT"));
process.on("SIGTERM", () => relayer("SIGTERM"));

enfant.on("error", (erreur) => {
  restoreInstantExports();
  console.error(`[build-cloudflare] Lancement impossible : ${erreur.message}`);
  process.exitCode = 1;
});

enfant.on("exit", (code, signal) => {
  restoreInstantExports();
  const exitCode = signal ? 1 : (code ?? 1);
  if (exitCode === 0) {
    try {
      buildSplitWorkerModules();
      logBundleSummary();
    } catch (error) {
      console.error(
        `[build-cloudflare] Échec de la préparation du Worker découpé : ${error instanceof Error ? error.message : String(error)}`
      );
      process.exitCode = 1;
      return;
    }
  }
  process.exitCode = exitCode;
});
