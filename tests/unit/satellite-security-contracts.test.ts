import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const BEARER_AUTH_RE = /Bearer\s+\$\{/;
const GET_TOKEN_FN_RE = /\bgetToken\b/;
const SET_ITEM_JWT_RE = /setItem\([^)]*vibe_jwt_token/;
const SET_TOKEN_FN_RE = /\bsetToken\b/;

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("F-24 — durcissement de l'arbre satellite apps/vibe", () => {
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
