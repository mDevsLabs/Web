import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const BEARER_AUTH_RE = /Bearer\s+\$\{/;
const GET_TOKEN_FN_RE = /\bgetToken\b/;
const HOSTNAME_RE = /hostname:\s*"([^"]+)"/g;
const PATHNAME_RE = /pathname:\s*"([^"]+)"/g;
const SET_ITEM_JWT_RE = /setItem\([^)]*vibe_jwt_token/;
const SET_TOKEN_FN_RE = /\bsetToken\b/;

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("F-24 — durcissement des arbres satellites apps/site et apps/vibe", () => {
  it("apps/site/next.config.ts déclare une Content-Security-Policy et borne tous les remotePatterns", () => {
    const cfg = readRepoFile("apps/site/next.config.ts");

    expect(cfg).toContain('"Content-Security-Policy"');
    expect(cfg).toContain("default-src 'self'");
    expect(cfg).toContain("object-src 'none'");
    expect(cfg).toContain("frame-ancestors 'none'");
    expect(cfg).toContain("base-uri 'self'");

    // Aucun hôte non-image dans remotePatterns.
    expect(cfg).not.toContain('"files.bpcontent.cloud"');
    expect(cfg).not.toContain('"mai.instatus.com"');
    expect(cfg).not.toContain('"openrouter.ai"');

    // Chaque entrée `remotePatterns` doit déclarer un `pathname` explicite.
    const rpStart = cfg.indexOf("remotePatterns:");
    const rpEnd = cfg.indexOf("],", rpStart);
    const rpBlock = cfg.slice(rpStart, rpEnd);
    const hostnames = [...rpBlock.matchAll(HOSTNAME_RE)];
    const pathnames = [...rpBlock.matchAll(PATHNAME_RE)];
    expect(hostnames.length).toBeGreaterThanOrEqual(4);
    expect(pathnames).toHaveLength(hostnames.length);
  });

  it("apps/vibe ne stocke aucun JWT en localStorage, n'envoie pas Bearer ni ?token= et utilise credentials: 'include'", () => {
    const apiSrc = [
      readRepoFile("apps/vibe/src/services/api.ts"),
      readRepoFile("apps/vibe/src/services/api-base.ts"),
      readRepoFile("apps/vibe/src/services/api-social.ts"),
    ].join("\n");
    const realtimeSrc = readRepoFile(
      "apps/vibe/src/services/realtimeService.ts"
    );
    const authCtxSrc = readRepoFile("apps/vibe/src/context/AuthContext.tsx");
    const storageSrc = readRepoFile("apps/vibe/src/services/storageAdapter.ts");

    expect(apiSrc).not.toMatch(SET_ITEM_JWT_RE);
    expect(apiSrc).not.toMatch(SET_TOKEN_FN_RE);
    expect(apiSrc).not.toMatch(GET_TOKEN_FN_RE);
    expect(apiSrc).not.toMatch(BEARER_AUTH_RE);
    expect(apiSrc).toContain("AppStorage.removeItem('vibe_jwt_token')");
    expect(apiSrc).toContain("credentials: 'include'");

    expect(realtimeSrc).not.toContain("?token=");
    expect(realtimeSrc).not.toContain("encodeURIComponent(token)");
    expect(realtimeSrc).toContain("withCredentials: true");

    expect(storageSrc).toContain("purgeLegacyAuthStorage");
    expect(authCtxSrc).toContain("purgeLegacyAuthStorage");
    expect(authCtxSrc).not.toContain("loginWithToken");
  });
});

describe("F-18 — contrôle des permissions .env* dans les scripts de vérification", () => {
  it("dev.mjs, check-db-schema.mjs et print-db-target.mjs invoquent warnOnInsecureEnvFiles", () => {
    for (const scriptPath of [
      "scripts/dev.mjs",
      "scripts/check-db-schema.mjs",
      "scripts/print-db-target.mjs",
    ]) {
      const src = readRepoFile(scriptPath);
      expect(src).toContain("warnOnInsecureEnvFiles");
    }
  });
});
