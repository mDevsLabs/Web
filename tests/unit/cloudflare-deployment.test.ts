import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalDevFallbackAllowed } from "@/lib/auth/jwt-secret";
import {
  buildAuthOAuthRedirect,
  consumeAuthOAuthCallbackState,
} from "@/lib/auth/oauth/state";
import {
  assertProductionRevocationConfigured,
  checkTokenRevocationInRedis,
} from "@/lib/auth/session-revocation";
import { getRedisClient } from "@/lib/cache/redis-client";
import { getCronBaseUrl } from "@/lib/cron/base-url";
import { withoutChannelBinding } from "@/lib/db/connection-string";
import {
  dbReady,
  getDb,
  getRawClient,
  resetDbClientsForTests,
} from "@/lib/db/queries/connection";
import { isDevPreviewEnabled } from "@/lib/dev/preview";
import { markdownToPdf } from "@/lib/export/document-export/pdf";
import { getFallbackBrowserDaemonBase64 } from "@/lib/may/computer/daemon-fallback";
import { getClientIp } from "@/lib/net/client-ip";
import { resolveRequestGeolocation } from "@/lib/net/geolocation";
import { callbackUriFor } from "@/lib/plugins/core/oauth-state";
import {
  hasCloudflareEnvMarker,
  isCloudflarePreview,
  isCloudflareRuntime,
  isVercelRuntime,
  resolveDeployTarget,
} from "@/lib/runtime/platform";
import { isDeployedRuntime } from "@/lib/security/cron-auth";
import { resolveCanonicalOrigin } from "@/lib/seo/canonical-origin";
import { getSiteContentManifest } from "@/lib/site/content-manifest";
import {
  isCloudflareBuildTarget,
  maskInstantExports,
} from "@/scripts/cloudflare-instant-mask.mjs";

const MANAGED_ENV_KEYS = [
  "BUILD_TARGET",
  "CF_PAGES",
  "CF_PAGES_BRANCH",
  "CF_PAGES_URL",
  "CLOUDFLARE",
  "DATABASE_URL",
  "MAI_DEPLOY_ENV",
  "MAI_DEV_PREVIEW",
  "MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS",
  "MAI_SITE_LIVE_FS_SCAN",
  "MCP_ENCRYPTION_KEY",
  "REDIS_URL",
  "TRUST_CF_CONNECTING_IP",
  "VERCEL",
  "VERCEL_ENV",
  "WORKERS_CI",
  "WORKERS_CI_BRANCH",
] as const;

const originalEnv = new Map<string, string | undefined>(
  MANAGED_ENV_KEYS.map((key) => [key, process.env[key]])
);

function restoreEnv(): void {
  for (const key of MANAGED_ENV_KEYS) {
    const prev = originalEnv.get(key);
    if (prev === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = prev;
    }
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  restoreEnv();
});

describe("Déploiement dual Vercel + Cloudflare Workers", () => {
  describe("Détection de plateforme (lib/runtime/platform)", () => {
    it("identifie Cloudflare via variables d'environnement ou userAgent", () => {
      expect(hasCloudflareEnvMarker({ CLOUDFLARE: "1" })).toBe(true);
      expect(hasCloudflareEnvMarker({ WORKERS_CI: "1" })).toBe(true);
      expect(hasCloudflareEnvMarker({ CF_PAGES: "1" })).toBe(true);
      expect(hasCloudflareEnvMarker({ BUILD_TARGET: "cloudflare" })).toBe(true);
      expect(hasCloudflareEnvMarker({})).toBe(false);

      expect(isCloudflareRuntime({}, "Cloudflare-Workers")).toBe(true);
      expect(isCloudflareRuntime({}, "Node.js")).toBe(false);
      expect(resolveDeployTarget({ CLOUDFLARE: "1" })).toBe("cloudflare");
      expect(resolveDeployTarget({ VERCEL: "1" })).toBe("vercel");
      expect(resolveDeployTarget({})).toBe("node");
    });

    it("distingue Vercel et les previews Cloudflare", () => {
      expect(isVercelRuntime({ VERCEL: "1" })).toBe(true);
      expect(isVercelRuntime({ VERCEL_ENV: "preview" })).toBe(true);
      expect(isVercelRuntime({ CLOUDFLARE: "1" })).toBe(false);

      expect(
        isCloudflarePreview({ CLOUDFLARE: "1", MAI_DEPLOY_ENV: "preview" })
      ).toBe(true);
      expect(
        isCloudflarePreview({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "canary" })
      ).toBe(true);
      expect(
        isCloudflarePreview({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" })
      ).toBe(false);
    });
  });

  describe("IP client et géolocalisation", () => {
    it("lit cf-connecting-ip uniquement sur Cloudflare ou opt-in explicite", () => {
      const headers = new Headers({
        "cf-connecting-ip": "203.0.113.42",
        "x-forwarded-for": "198.51.100.7",
      });

      delete process.env.CLOUDFLARE;
      delete process.env.TRUST_CF_CONNECTING_IP;
      expect(getClientIp(headers)).toBe("198.51.100.7");

      process.env.CLOUDFLARE = "1";
      expect(getClientIp(headers)).toBe("203.0.113.42");
    });

    it("retombe sur x-forwarded-for si cf-connecting-ip est invalide", () => {
      process.env.CLOUDFLARE = "1";
      const headers = new Headers({
        "cf-connecting-ip": "not-an-ip",
        "x-forwarded-for": "198.51.100.9",
      });
      expect(getClientIp(headers)).toBe("198.51.100.9");
    });

    it("résout la géolocalisation depuis les en-têtes Cloudflare puis Vercel", () => {
      const cfReq = new Request("https://canary-mai.example.workers.dev/", {
        headers: {
          "cf-ipcity": "Paris",
          "cf-ipcountry": "FR",
          "cf-iplatitude": "48.8566",
          "cf-iplongitude": "2.3522",
        },
      });
      expect(resolveRequestGeolocation(cfReq)).toEqual({
        city: "Paris",
        country: "FR",
        latitude: "48.8566",
        longitude: "2.3522",
      });

      const vercelReq = new Request("https://mai-preview.vercel.app/", {
        headers: {
          "x-vercel-ip-city": "Lyon",
          "x-vercel-ip-country": "FR",
        },
      });
      expect(resolveRequestGeolocation(vercelReq)).toMatchObject({
        city: "Lyon",
        country: "FR",
      });
    });
  });

  describe("Gardes de sécurité fail-closed sur Cloudflare", () => {
    it("traite les marqueurs Cloudflare comme un environnement déployé", () => {
      expect(
        isDeployedRuntime({ CLOUDFLARE: "1", NODE_ENV: "development" })
      ).toBe(true);
      expect(
        isDeployedRuntime({ WORKERS_CI: "1", NODE_ENV: "development" })
      ).toBe(true);

      vi.stubEnv("NODE_ENV", "development");
      process.env.CLOUDFLARE = "1";
      process.env.MAI_DEV_PREVIEW = "true";
      expect(isLocalDevFallbackAllowed()).toBe(false);
      expect(isDevPreviewEnabled()).toBe(false);
    });

    it("résout les origines canoniques et CRON avec URL Cloudflare", () => {
      expect(
        resolveCanonicalOrigin({
          CF_PAGES_URL: "https://canary-mai.pages.dev",
        })
      ).toBe("https://canary-mai.pages.dev");
      expect(
        getCronBaseUrl({
          CF_PAGES_URL: "https://canary-mai.pages.dev/",
        })
      ).toBe("https://canary-mai.pages.dev");
    });
  });

  describe("Adaptations runtime Workers (sans disque ni socket TCP globale)", () => {
    it("expose le manifeste Site précompilé sans accès disque", () => {
      delete process.env.MAI_SITE_LIVE_FS_SCAN;
      const manifest = getSiteContentManifest();
      expect(manifest).not.toBeNull();
      expect(manifest?.articles.length).toBeGreaterThan(0);
      expect(manifest?.docs.length).toBeGreaterThan(0);
      expect(manifest?.rootChangelogVersions.length).toBeGreaterThan(0);
      expect(Object.keys(manifest?.modelReadmes ?? {}).length).toBeGreaterThan(
        0
      );
    });

    it("dégrade proprement Redis TCP, export PDF et daemon disque sur Cloudflare", async () => {
      process.env.CLOUDFLARE = "1";
      process.env.REDIS_URL = "redis://127.0.0.1:6379";

      await expect(getRedisClient()).resolves.toBeNull();
      expect(getFallbackBrowserDaemonBase64()).toBeNull();
      await expect(markdownToPdf("# Test")).rejects.toThrow(
        "Cloudflare Workers"
      );
    });

    it("valide le contrat wrangler.jsonc pour le worker mai", () => {
      const wranglerRaw = readFileSync(
        path.join(process.cwd(), "wrangler.jsonc"),
        "utf8"
      );
      const wrangler = JSON.parse(wranglerRaw) as {
        assets?: { binding?: string; directory?: string };
        compatibility_flags?: string[];
        find_additional_modules?: boolean;
        keep_names?: boolean;
        keep_vars?: boolean;
        main?: string;
        name?: string;
        no_bundle?: boolean;
        observability?: { enabled?: boolean; traces?: { enabled?: boolean } };
        previews?: {
          observability?: {
            enabled?: boolean;
            traces?: { enabled?: boolean };
          };
          services?: Array<{ binding?: string; service?: string }>;
          vars?: Record<string, string>;
        };
        rules?: Array<{ globs?: string[]; type?: string }>;
        services?: Array<{ binding?: string; service?: string }>;
        upload_source_maps?: boolean;
      };

      expect(wrangler.name).toBe("mai");
      expect(wrangler.main).toBe(".open-next/cf-dist/worker.js");
      expect(wrangler.no_bundle).toBe(true);
      expect(wrangler.find_additional_modules).toBe(true);
      expect(wrangler.keep_names).toBe(false);
      expect(wrangler.upload_source_maps).toBe(false);
      expect(wrangler.keep_vars).toBe(true);
      expect(wrangler.rules).toContainEqual({
        globs: ["**/*.mjs", "**/*.js"],
        type: "ESModule",
      });
      expect(wrangler.compatibility_flags).toContain("nodejs_compat");
      expect(wrangler.assets).toEqual({
        binding: "ASSETS",
        directory: ".open-next/assets",
      });
      expect(wrangler.services).toContainEqual({
        binding: "WORKER_SELF_REFERENCE",
        service: "mai",
      });
      expect(wrangler.observability?.enabled).toBe(true);
      expect(wrangler.observability?.traces?.enabled).toBe(true);
      expect(wrangler.previews?.vars).toEqual({
        CLOUDFLARE: "1",
        MAI_DEPLOY_ENV: "preview",
      });
      expect(wrangler.previews?.services).toContainEqual({
        binding: "WORKER_SELF_REFERENCE",
        service: "mai",
      });
      expect(wrangler.previews?.observability?.enabled).toBe(true);
      expect(wrangler.previews?.observability?.traces?.enabled).toBe(true);
    });

    it("désactive cacheComponents sur Cloudflare tout en conservant useCache et allowedOrigins", () => {
      const nextConfigRaw = readFileSync(
        path.join(process.cwd(), "next.config.ts"),
        "utf8"
      );
      expect(nextConfigRaw).toContain("cacheComponents: !isCloudflareTarget");
      expect(nextConfigRaw).toContain("useCache: true");
      expect(nextConfigRaw).toContain("allowedOrigins");
      expect(nextConfigRaw).toContain('"*.workers.dev"');
    });

    it("masque et restaure `export const instant = false` sur tous les flux de build Cloudflare (build:cf et pnpm build)", () => {
      expect(isCloudflareBuildTarget({ BUILD_TARGET: "cloudflare" })).toBe(
        true
      );
      expect(isCloudflareBuildTarget({ WORKERS_CI: "1" })).toBe(true);
      expect(isCloudflareBuildTarget({ CF_PAGES: "1" })).toBe(true);
      expect(isCloudflareBuildTarget({ VERCEL: "1" })).toBe(false);
      expect(isCloudflareBuildTarget({ NETLIFY: "true" })).toBe(false);
      expect(isCloudflareBuildTarget({})).toBe(false);

      const buildNextRaw = readFileSync(
        path.join(process.cwd(), "scripts", "build-next.mjs"),
        "utf8"
      );
      const buildCfRaw = readFileSync(
        path.join(process.cwd(), "scripts", "build-cloudflare.mjs"),
        "utf8"
      );
      expect(buildNextRaw).toContain("cloudflare-instant-mask.mjs");
      expect(buildNextRaw).toContain("isCloudflareBuildTarget");
      expect(buildCfRaw).toContain("cloudflare-instant-mask.mjs");

      const tempRoot = mkdtempSync(path.join(tmpdir(), "mai-cf-instant-"));
      try {
        const vibeDir = path.join(tempRoot, "app", "(chat)", "vibe");
        const quizzlyDir = path.join(tempRoot, "app", "(quizzly)", "quizzly");
        mkdirSync(vibeDir, { recursive: true });
        mkdirSync(quizzlyDir, { recursive: true });

        const lfFile = path.join(vibeDir, "page.tsx");
        const crlfFile = path.join(quizzlyDir, "page.tsx");
        const untouchedFile = path.join(quizzlyDir, "helper.ts");

        const lfOriginal =
          'import { View } from "./view";\n\nexport const instant = false;\n\nexport default function Page() { return null; }\n';
        const crlfOriginal =
          "export const instant = false;\r\nexport default function Page() { return null; }\r\n";
        const untouchedOriginal = "export const value = 42;\n";

        writeFileSync(lfFile, lfOriginal, "utf8");
        writeFileSync(crlfFile, crlfOriginal, "utf8");
        writeFileSync(untouchedFile, untouchedOriginal, "utf8");

        const outer = maskInstantExports(tempRoot, {
          label: "test-outer",
          silent: true,
        });
        expect(outer.maskedCount).toBe(2);
        expect(readFileSync(lfFile, "utf8")).toContain(
          "// [cloudflare-build] export const instant = false;"
        );
        expect(readFileSync(lfFile, "utf8")).not.toMatch(
          /^export const instant/m
        );
        expect(readFileSync(crlfFile, "utf8")).toBe(
          "// [cloudflare-build] export const instant = false;\r\nexport default function Page() { return null; }\r\n"
        );
        expect(readFileSync(untouchedFile, "utf8")).toBe(untouchedOriginal);

        // Appel imbriqué (`build-cloudflare.mjs` → `build-next.mjs`) :
        // ne modifie rien et sa restauration ne doit pas démasquer avant l'externe.
        const inner = maskInstantExports(tempRoot, {
          label: "test-inner",
          silent: true,
        });
        expect(inner.maskedCount).toBe(0);
        inner.restore();
        expect(readFileSync(lfFile, "utf8")).not.toMatch(
          /^export const instant/m
        );

        // Restauration exacte à l'octet près (et idempotente).
        outer.restore();
        outer.restore();
        expect(readFileSync(lfFile, "utf8")).toBe(lfOriginal);
        expect(readFileSync(crlfFile, "utf8")).toBe(crlfOriginal);
        expect(readFileSync(untouchedFile, "utf8")).toBe(untouchedOriginal);
      } finally {
        rmSync(tempRoot, { force: true, recursive: true });
      }
    });

    it("retire channel_binding des URL Postgres pour cloudflare:sockets", () => {
      expect(
        withoutChannelBinding(
          "postgresql://user:pass@ep-demo-pooler.neon.tech/db?sslmode=require&channel_binding=require"
        )
      ).toBe(
        "postgresql://user:pass@ep-demo-pooler.neon.tech/db?sslmode=require"
      );
      expect(
        withoutChannelBinding("postgresql://user:pass@localhost:5432/db")
      ).toBe("postgresql://user:pass@localhost:5432/db");
    });

    it("utilise Neon HTTP et un Pool WebSocket pour les transactions sur Cloudflare", async () => {
      process.env.CLOUDFLARE = "1";
      process.env.DATABASE_URL =
        "postgresql://user:pass@ep-demo.eu-central-1.aws.neon.tech/neondb?sslmode=require";
      resetDbClientsForTests();

      const cfDb = getDb();
      const cfReadyDb = await dbReady();
      const cfRaw = getRawClient();

      expect(cfDb).toBe(cfReadyDb);
      expect(typeof cfDb.select).toBe("function");
      expect(typeof cfDb.transaction).toBe("function");
      expect(typeof cfRaw).toBe("function");
      expect(typeof cfRaw?.unsafe).toBe("function");

      resetDbClientsForTests();
    });

    it("autorise l'absence de REDIS_URL en production sur Cloudflare Workers mais reste strict hors Cloudflare", async () => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PHASE", "");
      vi.stubEnv("VITEST", "");
      delete process.env.REDIS_URL;

      delete process.env.CLOUDFLARE;
      delete process.env.WORKERS_CI;
      delete process.env.CF_PAGES;
      delete process.env.BUILD_TARGET;
      expect(() => assertProductionRevocationConfigured()).toThrow(
        "REDIS_URL est obligatoire en production"
      );

      process.env.CLOUDFLARE = "1";
      expect(() => assertProductionRevocationConfigured()).not.toThrow();
      await expect(
        checkTokenRevocationInRedis("sample-session-token")
      ).resolves.toBe("unavailable");
    });

    it("autorise les callbacks OAuth sur *.workers.dev en preview Cloudflare et scelle la transaction sans Redis", async () => {
      process.env.CLOUDFLARE = "1";
      process.env.MAI_DEPLOY_ENV = "preview";
      process.env.MCP_ENCRYPTION_KEY =
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

      expect(
        callbackUriFor({
          protocol: "https:",
          requestUrl:
            "https://canary-mai.example.workers.dev/api/auth/oauth/google/connect",
        })
      ).toBe(
        "https://canary-mai.example.workers.dev/api/auth/oauth/google/callback"
      );

      expect(() =>
        callbackUriFor({
          protocol: "https:",
          requestUrl: "https://evil.example/api/auth/oauth/google/connect",
        })
      ).toThrow();

      const built = await buildAuthOAuthRedirect({
        forwardedHost: "canary-mai.example.workers.dev",
        host: "canary-mai.example.workers.dev",
        mode: "login",
        protocol: "https",
        requestUrl:
          "https://canary-mai.example.workers.dev/api/auth/oauth/google/connect",
        returnTo: "/",
        spec: {
          allowedHosts: ["accounts.google.com"],
          authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
          clientId: "test-client-id",
          clientSecret: "test-client-secret",
          id: "google",
          scopes: ["openid", "email"],
          tokenAuthMethod: "body",
          tokenUrl: "https://oauth2.googleapis.com/token",
          usePkce: true,
        },
      });
      expect(built.ok).toBe(true);
      if (!built.ok) {
        return;
      }
      const stateParam = new URL(built.authorizeUrl).searchParams.get("state");
      const firstConsume = await consumeAuthOAuthCallbackState({
        provider: "google",
        rawNonceCookie: built.nonceCookieValue,
        rawState: stateParam,
      });
      expect(firstConsume.ok).toBe(true);
      if (firstConsume.ok) {
        expect(firstConsume.codeVerifier).toBeTruthy();
        expect(firstConsume.mode).toBe("login");
      }

      // Anti-rejeu : la seconde consommation du même state doit échouer.
      const replayConsume = await consumeAuthOAuthCallbackState({
        provider: "google",
        rawNonceCookie: built.nonceCookieValue,
        rawState: stateParam,
      });
      expect(replayConsume.ok).toBe(false);
    });
  });
});
