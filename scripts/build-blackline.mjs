#!/usr/bin/env node
/**
 * ============================================================================
 * CONSTRUCTION ATOMIQUE DES ARTEFACTS BLACKLINE POUR L'HÔTE mAI
 * ============================================================================
 *
 * Étapes :
 *  1. Vérifie les dépendances Vite locales (`apps/blackline`) ;
 *  2. Exécute le build Vite (sauf `--skip-build`) ;
 *  3. Vérifie la présence de l'entrée stable `blackline.js` et exécute
 *     `apps/blackline/scripts/check-bundle.mjs` (budgets stricts & zéro fuite) ;
 *  4. Prépare `public/.blackline-staging-<pid>` en excluant les artefacts HTML/entrée
 *     morts (`main*`, `mount*.css`), avec empreinte de contenu sur `blackline.woff` ;
 *  5. Remplace `public/blackline` par renommage atomique ;
 *  6. Déclenche le ré-ancrage CSS (`.blackline-root`) sur la feuille critique et
 *     les feuilles différées dans `public/blackline/assets/`.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";

const RACINE = resolve(import.meta.dirname, "..");
const JEU = resolve(RACINE, "apps/blackline");
const DIST = resolve(JEU, "dist");
const PUBLIC = resolve(RACINE, "public/blackline");

/** Le chunk d'entrée porte un nom FIXE : voir l'en-tête du script. */
const CHUNK_ENTREE = "blackline.js";
const DOSSIER_ASSETS = "assets";

function echouer(message) {
  console.error(`✗ build Blackline : ${message}`);
  process.exit(1);
}

// ── 1. Les dépendances du jeu ──────────────────────────────────────────────
if (!existsSync(resolve(JEU, "node_modules/vite"))) {
  echouer(
    "dépendances du jeu absentes.\n" +
      "    Lancez : pnpm install --frozen-lockfile"
  );
}

// ── 2. Le build Vite ───────────────────────────────────────────────────────
const args = process.argv.slice(2);
const sauterBuild = args.includes("--skip-build");

if (!sauterBuild) {
  console.log("▸ Build du jeu (Vite)…");
  try {
    execFileSync(
      process.execPath,
      [resolve(JEU, "node_modules/vite/bin/vite.js"), "build"],
      { cwd: JEU, stdio: "inherit" }
    );
  } catch {
    echouer("le build Vite a échoué (voir la sortie ci-dessus).");
  }
}

if (!existsSync(resolve(DIST, DOSSIER_ASSETS))) {
  echouer(
    `build absent : ${resolve(DIST, DOSSIER_ASSETS)}\n` +
      "    Relancez sans --skip-build."
  );
}

// ── 3. Contrôle de l'entrée et des budgets stricts (check-bundle.mjs) ──────
const chunks = readdirSync(resolve(DIST, DOSSIER_ASSETS)).filter((nom) =>
  nom.endsWith(".js")
);
const entree = chunks.find((nom) => nom === CHUNK_ENTREE);
if (!entree) {
  echouer(
    `chunk d'entrée introuvable : « ${CHUNK_ENTREE} » absent de ${DOSSIER_ASSETS}/\n` +
      `    Chunks produits : ${chunks.join(", ")}`
  );
}

console.log("▸ Vérification des budgets de bundle…");
try {
  execFileSync(process.execPath, [resolve(JEU, "scripts/check-bundle.mjs")], {
    cwd: JEU,
    stdio: "inherit",
  });
} catch {
  echouer("le contrôle du bundle (`check-bundle.mjs`) a échoué.");
}

// ── 4. Préparation dans un dossier temporaire puis bascule atomique ────────
console.log("▸ Préparation atomique vers public/blackline/…");
const STAGING = resolve(RACINE, "public", `.blackline-staging-${process.pid}`);
const BACKUP = resolve(RACINE, "public", `.blackline-old-${process.pid}`);
rmSync(STAGING, { force: true, recursive: true });
rmSync(BACKUP, { force: true, recursive: true });
mkdirSync(resolve(STAGING, DOSSIER_ASSETS), { recursive: true });

const REGEX_MOUNT_CSS_DEP = /(["'])(?:\.\/)?mount(?:-[A-Za-z0-9_-]+)?\.css\1/g;
const REGEX_VITE_MAP_DEPS =
  /(m\.f=\[[^\]]*?\])(\)\)\)=>[A-Za-z_$][\w$]*\.map\([A-Za-z_$][\w$]*=>[A-Za-z_$][\w$]*\[[A-Za-z_$][\w$]*\]\))/g;

/**
 * Retire la référence à `mount*.css` dans `__vite__mapDeps` des chunks JS
 * copiés vers `public/blackline/assets/`, puisque cette feuille critique est
 * servie côté Next.js via `components/blackline/blackline.css` et omise du
 * dossier public (sinon `__vitePreload` provoque un 404 et rejette `import()`).
 */
function nettoyerRefsMountCss(contenuJs) {
  if (!REGEX_MOUNT_CSS_DEP.test(contenuJs)) return contenuJs;
  REGEX_MOUNT_CSS_DEP.lastIndex = 0;
  return contenuJs
    .replace(REGEX_MOUNT_CSS_DEP, '""')
    .replace(REGEX_VITE_MAP_DEPS, "$1$2.filter(Boolean)");
}

try {
  const chunksACopier = chunks.filter(
    (nom) => nom !== "main.js" && !nom.startsWith("main-")
  );
  const fichiersAssets = readdirSync(resolve(DIST, DOSSIER_ASSETS));
  for (const nom of fichiersAssets) {
    // Exclut les entrées autonomes (`main*`) et la feuille d'entrée critique
    // (`mount*.css` : déjà servie via components/blackline/blackline.css).
    if (nom === "main.js" || nom.startsWith("main-")) continue;
    if (/^mount(?:-[^.]+)?\.css$/.test(nom)) continue;
    const src = resolve(DIST, DOSSIER_ASSETS, nom);
    const dst = resolve(STAGING, DOSSIER_ASSETS, nom);
    if (nom.endsWith(".js")) {
      writeFileSync(
        dst,
        nettoyerRefsMountCss(readFileSync(src, "utf8")),
        "utf8"
      );
    } else {
      cpSync(src, dst);
    }
  }

  const policesPubliques = [];
  if (existsSync(resolve(DIST, "fonts"))) {
    mkdirSync(resolve(STAGING, "fonts"), { recursive: true });
    for (const f of readdirSync(resolve(DIST, "fonts"))) {
      const src = resolve(DIST, "fonts", f);
      if (f === "blackline.woff") {
        const octets = readFileSync(src);
        const hash = createHash("sha256")
          .update(octets)
          .digest("hex")
          .slice(0, 8);
        const nomHache = `blackline-${hash}.woff`;
        writeFileSync(resolve(STAGING, "fonts", nomHache), octets);
        policesPubliques.push(`/blackline/fonts/${nomHache}`);
      } else {
        cpSync(src, resolve(STAGING, "fonts", f), { recursive: true });
      }
    }
  }
  if (existsSync(resolve(DIST, "favicon.svg"))) {
    cpSync(resolve(DIST, "favicon.svg"), resolve(STAGING, "favicon.svg"));
  }

  const sortedChunks = chunksACopier.sort();
  const chunkMap = {};
  for (const file of sortedChunks) {
    if (file === CHUNK_ENTREE) {
      chunkMap.blackline = file;
      continue;
    }
    const base = file.replace(/-[A-Za-z0-9_-]+\.js$/, "");
    if (!chunkMap[base]) chunkMap[base] = file;
  }
  const manifeste = {
    chunks: sortedChunks,
    chunkMap,
    entry: `/blackline/${DOSSIER_ASSETS}/${CHUNK_ENTREE}`,
    fonts: policesPubliques,
  };
  writeFileSync(
    resolve(STAGING, "manifest.json"),
    `${JSON.stringify(manifeste, null, 2)}\n`
  );

  mkdirSync(resolve(RACINE, "public"), { recursive: true });
  const avaitPublic = existsSync(PUBLIC);
  if (avaitPublic) renameSync(PUBLIC, BACKUP);
  try {
    renameSync(STAGING, PUBLIC);
  } catch (err) {
    if (avaitPublic && !existsSync(PUBLIC) && existsSync(BACKUP)) {
      renameSync(BACKUP, PUBLIC);
    }
    throw err;
  }
  rmSync(BACKUP, { force: true, recursive: true });

  console.log(
    `✓ public/blackline/ — ${chunksACopier.length} chunk(s) JS, entrée « ${CHUNK_ENTREE} », police « ${policesPubliques[0] ?? "aucune"} ».`
  );
} catch (error) {
  rmSync(STAGING, { force: true, recursive: true });
  echouer(error instanceof Error ? error.message : String(error));
}

// ── 5. Ré-ancrage CSS des feuilles critique et différées ───────────────────
execFileSync(
  process.execPath,
  [resolve(RACINE, "scripts/build-blackline-css.mjs")],
  { cwd: RACINE, stdio: "inherit" }
);
