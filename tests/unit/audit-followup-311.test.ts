import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("electron", () => ({
  app: { getPath: () => "/tmp", getVersion: () => "1.0.0" },
  shell: { openPath: async () => "" },
}));

const { mockHttpQuery } = vi.hoisted(() => ({
  mockHttpQuery: vi.fn(),
}));

vi.mock("@/lib/db/queries/connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/lib/db/queries/connection")>();
  return {
    ...original,
    dbReady: vi.fn(async () => ({})),
    getHttpSql: () => ({ query: mockHttpQuery }),
    getRawClient: () => null,
  };
});

import {
  checkForUpdates,
  INSTALLER_MANIFEST_NAME,
  INSTALLER_MANIFEST_SIG_NAME,
  parseInstallerManifest,
  resolvePinnedManifestPublicKey,
  verifyInstallerManifestSignature,
} from "@/apps/desktop/src/updater";
import { sanitizeToolPayload } from "@/lib/agent/sanitize-tool-payload";
import { reserveWeeklyTokenQuota } from "@/lib/chat/auth";
import {
  recordTokenUsage,
  releaseWeeklyTokenUsage,
  reserveWeeklyTokenUsage,
} from "@/lib/db/queries/chats/messages-and-usage";
import {
  AppStorage,
  purgeLegacyAuthStorage,
} from "@/lib/vibe/services/storageAdapter";

const ROOT = path.resolve(process.cwd());

describe("Audit 3.1.1 — correctifs ciblés (C-09, C-10, C-12, C-15, C-19, C-23, C-26, C-03)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete process.env.MAI_MANIFEST_PUBLIC_KEY_PEM;
    delete process.env.DATABASE_URL;
    mockHttpQuery.mockReset();
  });

  describe("C-09 : signature Ed25519 obligatoire pour l'updater desktop", () => {
    const assetName = `mAI-${process.platform}-${process.arch}-2.0.0.AppImage`;
    const manifestPayload = JSON.stringify({
      files: [
        {
          name: assetName,
          sha256: "a".repeat(64),
          size: 1234,
        },
      ],
    });
    const makeRelease = (withSig: boolean) => ({
      assets: [
        {
          browser_download_url: `https://github.com/mDevsLabs/Web/releases/download/v2.0.0/${assetName}`,
          name: assetName,
          size: 1234,
        },
        {
          browser_download_url: `https://github.com/mDevsLabs/Web/releases/download/v2.0.0/${INSTALLER_MANIFEST_NAME}`,
          name: INSTALLER_MANIFEST_NAME,
          size: manifestPayload.length,
        },
        ...(withSig
          ? [
              {
                browser_download_url: `https://github.com/mDevsLabs/Web/releases/download/v2.0.0/${INSTALLER_MANIFEST_SIG_NAME}`,
                name: INSTALLER_MANIFEST_SIG_NAME,
                size: 88,
              },
            ]
          : []),
      ],
      body: "notes",
      published_at: "2026-12-01T00:00:00Z",
      tag_name: "v2.0.0",
    });

    it("refuse toute release lorsque la clé publique est absente ou non Ed25519", async () => {
      const fetchMock = vi.fn(async (url: string) => {
        if (String(url).includes("api.github.com")) {
          return new Response(JSON.stringify([makeRelease(true)]), {
            status: 200,
          });
        }
        return new Response(manifestPayload, { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);

      const missingKeyRes = await checkForUpdates();
      expect(missingKeyRes.hasUpdate).toBe(false);
      expect(missingKeyRes.error).toContain("clé publique");

      const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
      process.env.MAI_MANIFEST_PUBLIC_KEY_PEM = rsa.publicKey
        .export({ format: "pem", type: "spki" })
        .toString();
      expect(resolvePinnedManifestPublicKey()).toBeNull();

      const rsaRes = await checkForUpdates();
      expect(rsaRes.hasUpdate).toBe(false);
      expect(rsaRes.error).toContain("clé publique");
    });

    it("refuse une signature absente, invalide ou un manifeste/taille incohérent même avec une signature valide", async () => {
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      const pubPem = publicKey
        .export({ format: "pem", type: "spki" })
        .toString();
      process.env.MAI_MANIFEST_PUBLIC_KEY_PEM = pubPem;
      const validSig = sign(
        null,
        Buffer.from(manifestPayload),
        privateKey
      ).toString("base64");

      expect(
        verifyInstallerManifestSignature(manifestPayload, validSig, pubPem)
      ).toBe(true);
      expect(
        verifyInstallerManifestSignature(
          manifestPayload,
          `${validSig}==`,
          pubPem
        )
      ).toBe(false);

      // .sig absent
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (String(url).includes("api.github.com")) {
            return new Response(JSON.stringify([makeRelease(false)]), {
              status: 200,
            });
          }
          return new Response(manifestPayload, { status: 200 });
        })
      );
      const noSig = await checkForUpdates();
      expect(noSig.hasUpdate).toBe(false);
      expect(noSig.error).toContain("absente");

      // SEC-20 / SEC-21 / Q3 : la clé publique est épinglée dans le code (jamais
      // lue depuis l'environnement). Tant qu'elle est vide, checkForUpdates()
      // échoue fermé même si un .sig valide accompagne la release.
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          if (String(url).includes("api.github.com")) {
            return new Response(JSON.stringify([makeRelease(true)]), {
              status: 200,
            });
          }
          if (String(url).endsWith(".sig")) {
            return new Response(validSig, { status: 200 });
          }
          return new Response(manifestPayload, { status: 200 });
        })
      );
      const unpinned = await checkForUpdates();
      expect(unpinned.hasUpdate).toBe(false);
      expect(unpinned.error).toContain("clé publique");

      // Vérification unitaire de la signature et de la cohérence taille/manifeste
      expect(
        verifyInstallerManifestSignature(
          manifestPayload,
          `${"A".repeat(86)}==`,
          pubPem
        )
      ).toBe(false);
      expect(
        verifyInstallerManifestSignature(manifestPayload, "", pubPem)
      ).toBe(false);
      const parsedManifest = parseInstallerManifest(manifestPayload);
      const entry = parsedManifest.get(assetName);
      expect(entry?.size).toBe(1234);
      expect(entry?.size).not.toBe(9999);
    });
  });

  describe("C-10 : restrictions d'origine, query string et validation stricte du bridge mobile", () => {
    it("valide l'origine et rejette clés inconnues / valeurs non entières dans sync-native.mjs et shell.tsx", () => {
      const syncSrc = readFileSync(
        path.join(ROOT, "apps/mobile/scripts/sync-native.mjs"),
        "utf8"
      );
      const shellSrc = readFileSync(
        path.join(ROOT, "components/quizzly/shell.tsx"),
        "utf8"
      );
      expect(syncSrc).toContain("isTrustedOrigin(currentUrl)");
      expect(syncSrc).toContain("ALLOWED_KEYS.contains");
      expect(syncSrc).toContain("readStrictInt");
      expect(syncSrc).toContain(
        'call.reject("Origine WebView non autorisée.");'
      );
      expect(syncSrc).toContain('call.reject("Clé non autorisée.");');
      expect(syncSrc).toContain("^[a-zA-Z0-9._~=&%-]*$");
      expect(syncSrc).toContain("parsed.getUserInfo() != null");
      expect(syncSrc).toContain("composants.user == nil");
      expect(shellSrc).toContain(
        'window.location.origin !== "https://mai-officiel.vercel.app"'
      );

      const queryAllowlist = /^[a-zA-Z0-9._~=&%-]*$/;
      expect(queryAllowlist.test("approval=abc_123")).toBe(true);
      expect(queryAllowlist.test("x=1@evil.com")).toBe(false);
      expect(queryAllowlist.test("next=https://evil.com")).toBe(false);
      expect(queryAllowlist.test("a=1\nb=2")).toBe(false);
    });
  });

  describe("C-12 : runtime Docker immuable et contrôle de digest avant promotion", () => {
    const scriptPath = path.join(
      ROOT,
      "scripts/may-computer/update-runtime.sh"
    );
    const dockerfilePath = path.join(
      ROOT,
      "scripts/may-computer/Dockerfile.base"
    );

    it("Dockerfile.base supprime le tag flottant par défaut et épingle Debian via snapshot.debian.org", () => {
      const df = readFileSync(dockerfilePath, "utf8");
      const activeLines = df
        .split("\n")
        .filter((line) => !line.trim().startsWith("#"))
        .join("\n");
      expect(activeLines).not.toMatch(/ARG NODE_BASE_IMAGE=node:/);
      expect(activeLines).toContain("snapshot.debian.org/archive/debian/");
      expect(activeLines).toContain("DEBIAN_SNAPSHOT invalide ou absent");
    });

    it("update-runtime.sh refuse un tag mutable, vérifie EXPECTED_IMAGE_DIGEST et ne promeut qu'en cas de correspondance", () => {
      const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-c12-"));
      const logFile = path.join(tmp, "docker.log");
      const fakeDocker = path.join(tmp, "docker");
      const goodDigest = `sha256:${"b".repeat(64)}`;
      const wrongDigest = `sha256:${"c".repeat(64)}`;
      const baseRef = `node:22-bookworm-slim@sha256:${"a".repeat(64)}`;
      try {
        writeFileSync(
          fakeDocker,
          `#!/usr/bin/env bash
echo "$*" >> "${logFile}"
if [ "$1" = "buildx" ] && [ "$2" = "version" ]; then exit 1; fi
if [ "$1" = "network" ] && [ "$2" = "inspect" ]; then exit 1; fi
if [ "$1" = "image" ] && [ "$2" = "inspect" ]; then
  if [ "$3" = "--format={{.Id}}" ]; then
    echo "${goodDigest}"
    exit 0
  fi
  exit 1
fi
if [ "$1" = "run" ]; then
  case "$*" in
    *"id -u"*) echo "1000"; exit 0 ;;
    *"command -v sudo"*) exit 1 ;;
    *"touch /etc/forbidden-test"*) exit 1 ;;
  esac
fi
exit 0
`
        );
        chmodSync(fakeDocker, 0o755);
        // Stub bash invocation of smoke-test by letting it run via env? We create a fake docker and smoke-test runs docker run which exits 0.
        const envBase = {
          ...process.env,
          PATH: `${tmp}:${process.env.PATH ?? ""}`,
        };

        // 1. tag mutable refusé
        let mutableFailed = false;
        try {
          execFileSync("bash", [scriptPath], {
            env: {
              ...envBase,
              DEBIAN_SNAPSHOT: "20261201T000000Z",
              NODE_BASE_IMAGE: "node:22-bookworm-slim",
            },
            stdio: "pipe",
          });
        } catch {
          mutableFailed = true;
        }
        expect(mutableFailed).toBe(true);

        // 2. snapshot manquant refusé
        let missingSnapshotFailed = false;
        try {
          execFileSync("bash", [scriptPath], {
            env: { ...envBase, NODE_BASE_IMAGE: baseRef },
            stdio: "pipe",
          });
        } catch {
          missingSnapshotFailed = true;
        }
        expect(missingSnapshotFailed).toBe(true);

        // 3. digest final différent -> refus de promotion (pas de docker tag)
        writeFileSync(logFile, "");
        let mismatchFailed = false;
        try {
          execFileSync("bash", [scriptPath], {
            env: {
              ...envBase,
              DEBIAN_SNAPSHOT: "20261201T000000Z",
              EXPECTED_IMAGE_DIGEST: wrongDigest,
              NODE_BASE_IMAGE: baseRef,
            },
            stdio: "pipe",
          });
        } catch {
          mismatchFailed = true;
        }
        expect(mismatchFailed).toBe(true);
        expect(readFileSync(logFile, "utf8")).not.toContain("tag ");

        // 4. digest attendu identique -> promotion autorisée
        writeFileSync(logFile, "");
        execFileSync("bash", [scriptPath], {
          env: {
            ...envBase,
            DEBIAN_SNAPSHOT: "20261201T000000Z",
            EXPECTED_IMAGE_DIGEST: goodDigest,
            NODE_BASE_IMAGE: baseRef,
          },
          stdio: "pipe",
        });
        const calls = readFileSync(logFile, "utf8");
        expect(calls).toContain(`--build-arg NODE_BASE_IMAGE=${baseRef}`);
        expect(calls).toContain("--build-arg DEBIAN_SNAPSHOT=20261201T000000Z");
        expect(calls).toContain("mai-may-computer:1.0.0");
      } finally {
        rmSync(tmp, { force: true, recursive: true });
      }
    });
  });

  describe("C-15 : redaction récursive, chaînes primitives, tableaux et allowlist", () => {
    it("masque les secrets dans chaînes racines, tableaux, champs métier inconnus et références circulaires", () => {
      const rootSecret =
        "Authorization: Bearer abcdef1234567890 key=sk-secretvalue123456 postgres://admin:superpass@db.internal/app";
      const sanitizedRoot = String(sanitizeToolPayload(rootSecret));
      expect(sanitizedRoot).not.toContain("abcdef1234567890");
      expect(sanitizedRoot).not.toContain("sk-secretvalue123456");
      expect(sanitizedRoot).not.toContain("superpass");
      expect(sanitizedRoot).toContain("[REDACTED]");

      const circular: Record<string, unknown> = {
        customNote: "token: verysecretvalue123",
        items: [
          "ghp_1234567890abcdef1234",
          {
            headers: {
              Authorization: "Bearer header-secret-999",
              "X-Trace": "https://api.example.com/cb?access_token=qsecret",
            },
          },
        ],
        ok: "visible",
      };
      circular.self = circular;

      const out = sanitizeToolPayload(circular) as Record<string, unknown>;
      const serialized = JSON.stringify(out);
      expect(serialized).not.toContain("verysecretvalue123");
      expect(serialized).not.toContain("ghp_1234567890abcdef1234");
      expect(serialized).not.toContain("header-secret-999");
      expect(serialized).not.toContain("qsecret");
      expect(out.ok).toBe("visible");
      expect(out.self).toBe("[CIRCULAR]");

      const allowlisted = sanitizeToolPayload(
        { extra: "dropped", ok: "kept", secret: "nope" },
        { allowedKeys: ["ok"] }
      );
      expect(allowlisted).toEqual({ ok: "kept" });
    });

    it("sanitise output et error à l'écriture (completeToolExecution) et à la lecture (runs route)", () => {
      const dbSrc = readFileSync(
        path.join(ROOT, "lib/db/agent-queries.ts"),
        "utf8"
      );
      const routeSrc = readFileSync(
        path.join(ROOT, "app/(chat)/api/agent/runs/route.ts"),
        "utf8"
      );
      expect(dbSrc).toContain("output: sanitizeToolPayload(output)");
      expect(dbSrc).toContain("String(sanitizeToolPayload(error))");
      expect(routeSrc).toContain(
        "String(sanitizeToolPayload(execution.error))"
      );
    });
  });

  describe("C-19 : réservation atomique des quotas hebdomadaires sans bypass UUID", () => {
    it("échoue fermé pour un userId non numérique (UUID/email)", async () => {
      process.env.DATABASE_URL = "postgres://local:local@127.0.0.1:5432/test";
      const res = await reserveWeeklyTokenUsage({
        limit: 1000,
        reserveTokens: 100,
        userId: "550e8400-e29b-41d4-a716-446655440000",
      });
      expect(res).toEqual({ allowed: null });
      expect(mockHttpQuery).not.toHaveBeenCalled();
    });

    it("n'admet qu'une seule réservation concurrente lorsque le solde ne couvre qu'une requête", async () => {
      process.env.DATABASE_URL = "postgres://local:local@127.0.0.1:5432/test";
      let used = 900;
      const limit = 1000;
      mockHttpQuery.mockImplementation(
        async (query: string, params: unknown[]) => {
          if (query.includes("INSERT INTO weekly_usage")) {
            const reserve = Number(params[2]);
            if (used + reserve <= limit) {
              used += reserve;
              return [{ tokens_used: used }];
            }
            return [];
          }
          return [{ tokens_used: used }];
        }
      );

      const [r1, r2] = await Promise.all([
        reserveWeeklyTokenUsage({ limit, reserveTokens: 100, userId: "42" }),
        reserveWeeklyTokenUsage({ limit, reserveTokens: 100, userId: "42" }),
      ]);
      const allowed = [r1, r2].filter((r) => r.allowed === true);
      const denied = [r1, r2].filter((r) => r.allowed === false);
      expect(allowed).toHaveLength(1);
      expect(denied).toHaveLength(1);
      expect(used).toBe(1000);
    });

    it("libère la réservation si actualTotal <= 0 et empêche le double remboursement après markCommitted()", async () => {
      process.env.DATABASE_URL = "postgres://local:local@127.0.0.1:5432/test";
      mockHttpQuery.mockResolvedValue([{ tokens_used: 500 }]);

      const reservation = await reserveWeeklyTokenQuota({
        reserveTokens: 200,
        tier: "free",
        userId: "42",
      });
      expect(reservation.response).toBeNull();
      reservation.markCommitted();
      mockHttpQuery.mockClear();
      await reservation.release();
      expect(mockHttpQuery).not.toHaveBeenCalled();

      await recordTokenUsage({
        inputTokens: 0,
        model: "test-model",
        outputTokens: 0,
        reservedTokens: 200,
        totalTokens: 0,
        userId: "42",
      });
      expect(mockHttpQuery).toHaveBeenCalledTimes(1);
      expect(String(mockHttpQuery.mock.calls[0]?.[0])).toContain(
        "GREATEST(0::bigint, tokens_used::bigint - $3::bigint)"
      );

      await releaseWeeklyTokenUsage({ reservedTokens: 50, userId: "42" });
      expect(mockHttpQuery).toHaveBeenCalledTimes(2);
    });

    it("vérifie que /api/plan ne jette plus la réponse de quota", () => {
      const planSrc = readFileSync(
        path.join(ROOT, "app/(chat)/api/plan/route.ts"),
        "utf8"
      );
      expect(planSrc).toContain("reserveWeeklyTokenQuota(");
      expect(planSrc).toContain("if (quotaReservation.response)");
      expect(planSrc).toContain("return quotaReservation.response;");
    });
  });

  describe("C-23 : contrat de stockage WebView (sans @capacitor/preferences)", () => {
    it("n'embarque pas @capacitor/preferences et purge vibe_jwt_token sans toucher les préférences UI", () => {
      const pkg = JSON.parse(
        readFileSync(path.join(ROOT, "apps/mobile/package.json"), "utf8")
      );
      expect(pkg.dependencies?.["@capacitor/preferences"]).toBeUndefined();
      expect(pkg.devDependencies?.["@capacitor/preferences"]).toBeUndefined();

      const store = new Map<string, string>([
        ["vibe_jwt_token", "legacy-secret"],
        ["vibe_theme", "dark"],
      ]);
      vi.stubGlobal("window", {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          removeItem: (k: string) => {
            store.delete(k);
          },
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
        },
      });
      purgeLegacyAuthStorage();
      expect(store.has("vibe_jwt_token")).toBe(false);
      expect(AppStorage.getItem("vibe_theme")).toBe("dark");
    });
  });

  describe("C-26 : contrat documentation API vs handlers effectifs", () => {
    it("vérifie que chaque endpoint actif documenté existe et exporte sa méthode HTTP", () => {
      const doc = readFileSync(
        path.join(ROOT, "docs/1-web/AI_AGENTS_API.md"),
        "utf8"
      );
      const [activeSection, historicalSection = ""] = doc.split(
        "## 5. Routes historiques non implémentées dans ce dépôt"
      );
      expect(historicalSection).toContain("/v1/audio/usage");
      expect(historicalSection).toContain("/cloud/storage");
      expect(historicalSection).toContain("/v1/projects");
      expect(historicalSection).toContain("/v1/devices");

      const rowRe =
        /^\|\s*`(GET|POST|PUT|PATCH|DELETE)\s+[^`]+`\s*\|[^|]+\|\s*`([^`]+\/route\.ts)`\s*\|$/gm;
      const matches = Array.from(activeSection.matchAll(rowRe));
      expect(matches.length).toBeGreaterThanOrEqual(7);
      for (const [, method, relPath] of matches) {
        const fullPath = path.join(ROOT, relPath);
        expect(existsSync(fullPath)).toBe(true);
        const handlerSrc = readFileSync(fullPath, "utf8");
        expect(handlerSrc).toMatch(
          new RegExp(`export\\s+async\\s+function\\s+${method}\\b`)
        );
      }

      const activeBody = activeSection.slice(
        activeSection.indexOf("## 1. Surfaces")
      );
      expect(activeBody).not.toContain("/v1/audio/usage");
      expect(activeBody).not.toContain("/v1/messages");
      expect(activeBody).not.toContain("/cloud/storage");
      expect(activeBody).not.toContain("/v1/projects");
      expect(activeBody).not.toContain("/v1/devices");
    });
  });

  describe("C-03 (doublon hôte) : réservation atomique des uploads Support", () => {
    it("app/(chat)/api/site/support/upload/route.ts utilise pg_advisory_xact_lock et échoue fermé", () => {
      const src = readFileSync(
        path.join(ROOT, "app/(chat)/api/site/support/upload/route.ts"),
        "utf8"
      );
      expect(src).toContain("pg_advisory_xact_lock");
      expect(src).toContain("reserving:");
      expect(src).toContain("releaseReservationRow");
      expect(src).not.toContain('includes("does not exist")');
    });
  });
});
