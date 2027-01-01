/**
 * Masquage temporaire des directives `export const instant = false;` sous
 * `app/` pour toute compilation ciblant Cloudflare (`cacheComponents: false`).
 *
 * POURQUOI CE MODULE PARTAGÉ
 *
 * Sur Cloudflare Workers / Pages (`BUILD_TARGET=cloudflare`, `WORKERS_CI=1` ou
 * `CF_PAGES=1`), `next.config.ts` désactive `cacheComponents` pour éviter le
 * blocage `workerd` de l'ordonnanceur `createAtomicTimerGroup`. Or Next.js 16
 * rejette la directive de segment `export const instant = false` dès lors que
 * `cacheComponents` est désactivé.
 *
 * Historiquement, seul `scripts/build-cloudflare.mjs` (`pnpm run build:cf`)
 * appliquait ce masquage. Lorsque Cloudflare Pages ou Workers Builds exécute
 * directement `pnpm run build` (`scripts/build-next.mjs`), `next.config.ts`
 * détectait quand même la cible Cloudflare sans que les 29 fichiers concernés
 * soient masqués, faisant échouer Turbopack.
 *
 * Centraliser la détection et le masquage ici garantit un comportement
 * identique pour `build:cf` et `build`, et reste sans effet lors d'appels
 * imbriqués (`build-cloudflare.mjs` → `opennextjs-cloudflare` → `build-next.mjs`) :
 * l'appel interne ne modifie aucun fichier déjà masqué et ne restaure donc pas
 * prématurément les fichiers gérés par l'appel externe.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const INSTANT_EXPORT_LINE_RE =
  /^export const instant\s*=\s*false;[ \t]*(\r?)$/gm;
const INSTANT_EXPORT_MASKED_LINE =
  "// [cloudflare-build] export const instant = false;$1";

/**
 * Miroir exact du prédicat `isCloudflareTarget` de `next.config.ts`.
 */
export function isCloudflareBuildTarget(env = process.env) {
  return (
    env.BUILD_TARGET?.trim().toLowerCase() === "cloudflare" ||
    env.WORKERS_CI === "1" ||
    env.CF_PAGES === "1"
  );
}

/**
 * Masque temporairement chaque `export const instant = false;` dans `app/`
 * sous `rootDir` et renvoie une fonction `restore()` idempotente qui rétablit
 * chaque fichier modifié à l'octet près.
 */
export function maskInstantExports(rootDir, options = {}) {
  const label = options.label ?? "build-cloudflare";
  const maskedFiles = new Map();
  const appDir = join(rootDir, "app");

  if (existsSync(appDir)) {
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
          maskedFiles.set(fullPath, original);
          writeFileSync(fullPath, patched, "utf8");
        }
      }
    };
    visit(appDir);
  }

  const maskedCount = maskedFiles.size;
  if (maskedCount > 0 && !options.silent) {
    console.log(
      `[${label}] ${maskedCount} exports \`instant = false\` masqués pour le build Cloudflare (cacheComponents désactivé).`
    );
  }

  const restore = () => {
    if (maskedFiles.size === 0) {
      return;
    }
    for (const [filePath, original] of maskedFiles.entries()) {
      try {
        writeFileSync(filePath, original, "utf8");
      } catch (error) {
        console.error(
          `[${label}] Restauration impossible pour ${filePath} : ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    maskedFiles.clear();
  };

  return { maskedCount, restore };
}
