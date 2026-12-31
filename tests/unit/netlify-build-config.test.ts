import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("Configuration de build Netlify (prévention OOM + scan de secrets)", () => {
  it("conserve SECRETS_SCAN_OMIT_KEYS et borne la mémoire dans netlify.toml sans écraser [build]", () => {
    const netlifyToml = readFileSync(path.join(ROOT, "netlify.toml"), "utf8");

    expect(netlifyToml).not.toMatch(/^\[build\]\s*$/m);
    expect(netlifyToml).toContain("[build.environment]");
    expect(netlifyToml).toContain("SECRETS_SCAN_OMIT_KEYS =");
    expect(netlifyToml).toContain("S3_REGION");
    expect(netlifyToml).toContain('MAI_DISABLE_BUILD_CACHE = "1"');
    expect(netlifyToml).toContain('MAI_BUILD_WORKERS = "2"');
    expect(netlifyToml).toContain('NODE_OPTIONS = "--max-old-space-size=4096"');
    expect(netlifyToml).toContain('GOMEMLIMIT = "1536MiB"');
    expect(netlifyToml).toContain('GOGC = "50"');
    expect(netlifyToml).toContain('GOMAXPROCS = "1"');
  });

  it("désactive le cache disque Turbopack et les source maps de pré-rendu sur Netlify dans next.config.ts", () => {
    const nextConfigRaw = readFileSync(
      path.join(ROOT, "next.config.ts"),
      "utf8"
    );

    expect(nextConfigRaw).toContain(
      'const isNetlifyTarget = process.env.NETLIFY === "true";'
    );
    expect(nextConfigRaw).toContain(
      "enablePrerenderSourceMaps: !isNetlifyTarget"
    );
    expect(nextConfigRaw).toContain("!isNetlifyTarget");
  });

  it("borne TypeScript 7 (Go) et journalise les signaux OOM dans scripts/build-next.mjs", () => {
    const buildNextRaw = readFileSync(
      path.join(ROOT, "scripts", "build-next.mjs"),
      "utf8"
    );

    expect(buildNextRaw).toContain('envBase.NETLIFY !== "true"');
    expect(buildNextRaw).toContain("GOMEMLIMIT");
    expect(buildNextRaw).toContain("GOMAXPROCS");
    expect(buildNextRaw).toContain("GOGC");
    expect(buildNextRaw).toContain("interrompu par le signal");
  });
});
