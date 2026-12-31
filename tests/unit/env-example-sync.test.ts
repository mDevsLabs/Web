import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Garde de cohérence entre les lectures `process.env.X` du code Web racine et
 * `.env.example` (CFG-03 / CFG-04).
 *
 * Les variables injectées par l'environnement d'exécution (Vercel, CI, Node,
 * Vitest/Playwright, terminaux) ou réservées aux tests figurent dans une
 * allowlist explicite pour ne pas polluer le contrat de déploiement.
 */
const ROOT = process.cwd();

const SYSTEM_OR_TEST_ALLOWLIST = new Set([
  "BRANCH",
  "CI",
  "CI_PLAYWRIGHT",
  "COMMIT_REF",
  "CONTAINER",
  "CONTEXT",
  "DEPLOY_ID",
  "DEPLOY_PRIME_URL",
  "DEPLOY_URL",
  "DOCKER_CONTAINER",
  "ECS_CONTAINER_METADATA_URI",
  "ECS_CONTAINER_METADATA_URI_V4",
  "FLY_APP_NAME",
  "GITHUB_ACTIONS",
  "GITHUB_SHA",
  "GOGC",
  "GOMAXPROCS",
  "GOMEMLIMIT",
  "HEROKU_APP_NAME",
  "KUBERNETES_SERVICE_HOST",
  "K_SERVICE",
  "NETLIFY",
  "NETLIFY_IMAGES_CDN_DOMAIN",
  "NETLIFY_LOCAL",
  "NEXT_PHASE",
  "NEXT_PUBLIC_BASE_PATH",
  "NEXT_PUBLIC_MAI_WEB_BUILD_ID",
  "NEXT_PUBLIC_NETLIFY_BRANCH",
  "NEXT_PUBLIC_NETLIFY_CONTEXT",
  "NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL",
  "NEXT_PUBLIC_NETLIFY_DEPLOY_URL",
  "NEXT_PUBLIC_VIBE_MEDIA_HOSTS",
  "NODE_ENV",
  "NODE_OPTIONS",
  "NO_COLOR",
  "P",
  "PATH",
  "PLAYWRIGHT",
  "PLAYWRIGHT_TEST_BASE_URL",
  "RAILWAY_ENVIRONMENT",
  "RENDER",
  "STAGING",
  "TERM",
  // Drapeau de test lu seulement sous `process.env.VITEST` (voir rapport CFG-04).
  "TEST_WITH_REAL_DB",
  "TURBO_TASKS_AVAILABLE_PARALLELISM",
  "URL",
  "VERCEL",
  "VERCEL_BRANCH_URL",
  "VERCEL_DEPLOYMENT_ID",
  "VERCEL_ENV",
  "VERCEL_GIT_COMMIT_SHA",
  "VERCEL_OIDC_TOKEN",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
  "VITEST",
]);

const CODE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const PROCESS_ENV_RE =
  /\bprocess\.env(?:\.([A-Z_][A-Z0-9_]*)|\[["']([A-Z_][A-Z0-9_]*)["']\])/g;
const ENV_EXAMPLE_KEY_RE = /^\s*(?:#\s*)?([A-Z][A-Z0-9_]+)\s*=/;

function collectFiles(relDir: string, out: string[]) {
  const abs = join(ROOT, relDir);
  if (!existsSync(abs)) {
    return;
  }
  for (const entry of readdirSync(abs)) {
    const rel = join(relDir, entry);
    const full = join(ROOT, rel);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === "node_modules" || entry === ".next") {
        continue;
      }
      collectFiles(rel, out);
    } else if (CODE_EXT_RE.test(entry) && !entry.endsWith(".test.ts")) {
      out.push(rel);
    }
  }
}

describe(".env.example synchronisé avec le code Web", () => {
  const lines = readFileSync(join(ROOT, ".env.example"), "utf8").split("\n");
  const documented = new Map<string, number>();
  for (const line of lines) {
    const match = ENV_EXAMPLE_KEY_RE.exec(line);
    if (match) {
      const key = match[1];
      documented.set(key, (documented.get(key) ?? 0) + 1);
    }
  }

  it("ne contient aucun doublon ni référence aux apps supprimées", () => {
    const duplicates = [...documented.entries()]
      .filter(([, count]) => count > 1)
      .map(([key]) => key);
    expect(duplicates).toEqual([]);
    const raw = lines.join("\n");
    expect(raw).not.toMatch(/apps\/coder\b/);
    expect(raw).not.toMatch(/apps\/site\b/);
  });

  it("documente chaque variable process.env.X lue par le code Web racine", () => {
    const files = [
      "proxy.ts",
      "next.config.ts",
      "instrumentation.ts",
      "drizzle.config.ts",
    ].filter((file) => existsSync(join(ROOT, file)));
    for (const dir of ["app", "components", "lib", "hooks", "scripts"]) {
      collectFiles(dir, files);
    }

    const missing = new Set<string>();
    for (const file of files) {
      // Ignore les commentaires ligne/bloc afin d'éviter les faux positifs
      // sur les variables retirées mentionnées en documentation.
      const content = readFileSync(join(ROOT, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      for (const match of content.matchAll(PROCESS_ENV_RE)) {
        const key = match[1] ?? match[2];
        if (!key || SYSTEM_OR_TEST_ALLOWLIST.has(key)) {
          continue;
        }
        if (!documented.has(key)) {
          missing.add(`${key} (${file})`);
        }
      }
    }

    expect([...missing].sort()).toEqual([]);
  });
});
