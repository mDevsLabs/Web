#!/usr/bin/env node
/**
 * Compilateur ESM (.js), CommonJS (.cjs), déclarations (.d.ts) et assets
 * (CSS / polices) pour les paquets @mdevs/icons et @mdevs/ui.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const targetArg = process.argv[2];

if (!targetArg) {
  console.error("Usage: node scripts/build-mdevs-packages.mjs <package-dir>");
  process.exit(1);
}

const pkgDir = path.resolve(targetArg);
const srcDir = path.join(pkgDir, "src");
const distDir = path.join(pkgDir, "dist");
const tsconfigPath = path.join(pkgDir, "tsconfig.json");
const tscBin = path.join(rootDir, "node_modules/.bin/tsc");

function collectSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const DIRECTIVE_LINE_RE =
  /^[ \t]*(["'])(use client|use strict)\1;?[ \t]*(?:\r?\n|$)/;
const CJS_RELATIVE_REQUIRE_RE = /require\((['"])(\.[^'"]+)\.js\1\)/g;

/**
 * Garantit que `"use client";` figure en toute première ligne des modules ESM et
 * CommonJS générés (avant `"use strict";` en CJS), sans duplication.
 * Sans cette directive sur les barils et réexports générés avec `bundle: false`,
 * Next.js RSC traite ces fichiers comme des Server Components et échoue lors du
 * passage de références clients (ex. `createIcon` ou primitives UI).
 */
function ensureUseClientDirective(code) {
  let rest = code;
  let hasUseStrict = false;

  while (true) {
    const match = DIRECTIVE_LINE_RE.exec(rest);
    if (!match) {
      break;
    }
    if (match[2] === "use strict") {
      hasUseStrict = true;
    }
    rest = rest.slice(match[0].length);
  }

  return hasUseStrict
    ? `"use client";\n"use strict";\n${rest}`
    : `"use client";\n${rest}`;
}

/**
 * Crée un plugin esbuild qui post-traite les fichiers générés en mémoire :
 *  - ajoute `"use client";` en première ligne de chaque sortie `.js` et `.cjs` ;
 *  - réécrit les spéculateurs relatifs `.js` en `.cjs` pour CommonJS.
 */
function createOutputPostProcessPlugin({ isCjs }) {
  return {
    name: isCjs ? "cjs-post-process" : "esm-post-process",
    setup(pluginBuild) {
      pluginBuild.onEnd((result) => {
        for (const file of result.outputFiles ?? []) {
          let content = file.text;
          if (isCjs) {
            if (!file.path.endsWith(".cjs")) {
              continue;
            }
            content = content.replace(
              CJS_RELATIVE_REQUIRE_RE,
              "require($1$2.cjs$1)"
            );
          } else if (!file.path.endsWith(".js")) {
            continue;
          }

          content = ensureUseClientDirective(content);
          fs.mkdirSync(path.dirname(file.path), { recursive: true });
          fs.writeFileSync(file.path, content, "utf8");
        }
      });
    },
  };
}

const entryPoints = collectSourceFiles(srcDir);
if (entryPoints.length === 0) {
  console.error(`Aucun fichier source dans ${srcDir}`);
  process.exit(1);
}

// 1. Vérification TypeScript stricte & émission des fichiers `.d.ts`
execFileSync(tscBin, ["-p", tsconfigPath], {
  cwd: pkgDir,
  stdio: "inherit",
});

// 2. Sortie ESM (.js) sans bundle pour préserver les exports par sous-chemin
await build({
  bundle: false,
  entryPoints,
  format: "esm",
  jsx: "automatic",
  outdir: distDir,
  outbase: srcDir,
  platform: "neutral",
  plugins: [createOutputPostProcessPlugin({ isCjs: false })],
  target: "es2022",
  write: false,
});

// 3. Sortie CommonJS (.cjs) pour les consommateurs `require()`
await build({
  bundle: false,
  entryPoints,
  format: "cjs",
  jsx: "automatic",
  outExtension: { ".js": ".cjs" },
  outdir: distDir,
  outbase: srcDir,
  platform: "neutral",
  plugins: [createOutputPostProcessPlugin({ isCjs: true })],
  target: "es2022",
  write: false,
});

// 4. Assets complémentaires de @mdevs/ui (polices et CSS)
const srcFonts = path.join(srcDir, "fonts");
const distFonts = path.join(distDir, "fonts");
if (fs.existsSync(srcFonts)) {
  fs.cpSync(srcFonts, distFonts, { force: true, recursive: true });
}

const srcStyles = path.join(srcDir, "styles.css");
const srcExtensions = path.join(srcDir, "extensions.css");
if (fs.existsSync(srcStyles) && fs.existsSync(srcExtensions)) {
  const styles = fs.readFileSync(srcStyles, "utf8");
  const extensions = fs.readFileSync(srcExtensions, "utf8");
  fs.writeFileSync(
    path.join(distDir, "styles.css"),
    `/* @mdevs/ui — Liquid Glass Design System */\n${styles}\n\n/* Extensions */\n${extensions}\n`,
    "utf8"
  );
}

console.log(
  `[OK] [build-mdevs-packages] ${path.basename(pkgDir)} compilé (${entryPoints.length} fichiers).`
);
