import { describe, expect, it, vi } from "vitest";
import { isDevPreviewEnabled } from "@/lib/dev/preview";
import {
  authorizeCronRequest,
  authorizeCronRequestAsync,
} from "@/lib/security/cron-auth";

describe("Prompt 1/3 — Régressions sécurité web (SEC-35, SEC-36, SEC-40)", () => {
  it("SEC-36 : bypass cron local refusé si MAI_DEV_BIND_HOST absent ou non loopback", () => {
    const req = new Request("http://localhost:3000/api/cron/hourly", {
      headers: { host: "localhost:3000" },
    });
    expect(
      authorizeCronRequest(req, {
        NODE_ENV: "development",
        ALLOW_LOCAL_CRON_BYPASS: "true",
      })
    ).toEqual({ ok: false, reason: "bypass_refused" });

    expect(
      authorizeCronRequest(req, {
        NODE_ENV: "development",
        ALLOW_LOCAL_CRON_BYPASS: "true",
        MAI_DEV_BIND_HOST: "0.0.0.0",
      })
    ).toEqual({ ok: false, reason: "bypass_refused" });

    expect(
      authorizeCronRequest(req, {
        NODE_ENV: "development",
        ALLOW_LOCAL_CRON_BYPASS: "true",
        MAI_DEV_BIND_HOST: "127.0.0.1",
      })
    ).toEqual({ ok: true });
  });

  it("SEC-36 : aperçu dev refusé sans MAI_DEV_BIND_HOST loopback ni MAI_DEV_PREVIEW_SECRET", () => {
    try {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("MAI_DEV_PREVIEW", "true");
      vi.stubEnv("DATABASE_URL", "postgres://user:pass@127.0.0.1:5432/mai");
      // Neutralise tous les marqueurs de déploiement, CI, conteneur et test
      // pour que le résultat ne dépende que de MAI_DEV_BIND_HOST / SECRET.
      for (const envKey of [
        "VERCEL",
        "VERCEL_ENV",
        "CLOUDFLARE",
        "WORKERS_CI",
        "CF_PAGES",
        "BUILD_TARGET",
        "CI",
        "STAGING",
        "RAILWAY_ENVIRONMENT",
        "FLY_APP_NAME",
        "RENDER",
        "HEROKU_APP_NAME",
        "K_SERVICE",
        "KUBERNETES_SERVICE_HOST",
        "ECS_CONTAINER_METADATA_URI",
        "ECS_CONTAINER_METADATA_URI_V4",
        "CONTAINER",
        "DOCKER_CONTAINER",
        "VITEST",
        "PLAYWRIGHT",
        "PLAYWRIGHT_TEST_BASE_URL",
        "CI_PLAYWRIGHT",
        "MAI_DEV_BIND_HOST",
        "MAI_DEV_PREVIEW_SECRET",
      ]) {
        vi.stubEnv(envKey, "");
      }
      expect(isDevPreviewEnabled()).toBe(false);

      vi.stubEnv("MAI_DEV_BIND_HOST", "127.0.0.1");
      expect(isDevPreviewEnabled()).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("SEC-35 : authorizeCronRequestAsync refuse un corps QStash surdimensionné avant vérification", async () => {
    const huge = "x".repeat(3 * 1024 * 1024);
    const req = new Request("https://mai-officiel.vercel.app/api/cron/hourly", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "upstash-signature": "fake.signature.value",
      },
      body: huge,
    });
    const decision = await authorizeCronRequestAsync(req, {
      NODE_ENV: "production",
      QSTASH_CURRENT_SIGNING_KEY: "dummy-current-key",
      CRON_BASE_URL: "https://mai-officiel.vercel.app",
      NEXT_PUBLIC_APP_URL: "https://mai-officiel.vercel.app",
    });
    expect(decision).toEqual({ ok: false, reason: "invalid_secret" });
  });
});
