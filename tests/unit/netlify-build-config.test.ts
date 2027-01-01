import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalDevFallbackAllowed } from "@/lib/auth/jwt-secret";
import { getCronBaseUrl } from "@/lib/cron/base-url";
import { isDevPreviewEnabled } from "@/lib/dev/preview";
import { getClientIp } from "@/lib/net/client-ip";
import { resolveRequestGeolocation } from "@/lib/net/geolocation";
import {
  callbackUriFor,
  OAuthRedirectConfigError,
} from "@/lib/plugins/core/oauth-state";
import {
  isNetlifyPreview,
  isNetlifyRuntime,
  isServerlessPreview,
  isVercelRuntime,
  resolveDeployTarget,
} from "@/lib/runtime/platform";
import { isDeployedRuntime } from "@/lib/security/cron-auth";
import { resolveCanonicalOrigin } from "@/lib/seo/canonical-origin";

const ROOT = process.cwd();

const MANAGED_ENV_KEYS = [
  "BRANCH",
  "BUILD_TARGET",
  "CONTEXT",
  "DEPLOY_PRIME_URL",
  "DEPLOY_URL",
  "MAI_DEPLOY_ENV",
  "MAI_DEV_PREVIEW",
  "MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS",
  "MAI_OAUTH_REDIRECT_BASE_URL",
  "MCP_ENCRYPTION_KEY",
  "NETLIFY",
  "NEXT_PHASE",
  "NEXT_PUBLIC_DEPLOY_TARGET",
  "NEXT_PUBLIC_NETLIFY_BRANCH",
  "NEXT_PUBLIC_NETLIFY_CONTEXT",
  "NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL",
  "NEXT_PUBLIC_NETLIFY_DEPLOY_URL",
  "REDIS_URL",
  "URL",
  "VERCEL",
  "VERCEL_ENV",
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
  vi.resetModules();
  restoreEnv();
});

describe("Déploiement Netlify (build, runtime, sécurité) + préservation Vercel", () => {
  it("déclare le build Next.js (.next), le scan de secrets et le plafond mémoire dans netlify.toml sans altérer vercel.json", () => {
    const netlifyToml = readFileSync(path.join(ROOT, "netlify.toml"), "utf8");
    const vercelJson = JSON.parse(
      readFileSync(path.join(ROOT, "vercel.json"), "utf8")
    ) as { fluid?: boolean; framework?: string };

    expect(netlifyToml).toMatch(/^\[build\]\s*$/m);
    expect(netlifyToml).toContain('command = "pnpm run build"');
    expect(netlifyToml).toContain('publish = ".next"');
    expect(netlifyToml).toContain("[build.environment]");
    expect(netlifyToml).toContain('NEXT_PUBLIC_DEPLOY_TARGET = "netlify"');
    expect(netlifyToml).toContain("SECRETS_SCAN_OMIT_KEYS =");
    const omitKeysMatch = netlifyToml.match(
      /^\s*SECRETS_SCAN_OMIT_KEYS = "([^"]+)"$/m
    );
    expect(omitKeysMatch).not.toBeNull();
    const omitKeys = (omitKeysMatch?.[1] ?? "").split(",");
    expect(omitKeys).toContain("S3_REGION");
    expect(omitKeys).toContain("S3_BUCKET_1");
    expect(omitKeys).toContain("S3_ENDPOINT_6");
    expect(omitKeys).toContain("S3_PUBLIC_URL_1");
    expect(omitKeys).toContain("PGDATABASE");
    expect(omitKeys).toContain("POSTGRES_USER");
    // Aucun vrai secret ne doit jamais être exclu du scan Netlify.
    for (const key of omitKeys) {
      expect(key).not.toMatch(
        /SECRET|PASSWORD|KEY|TOKEN|DATABASE_URL|POSTGRES_URL/
      );
    }
    expect(netlifyToml).toContain('MAI_DISABLE_BUILD_CACHE = "1"');
    expect(netlifyToml).toContain('MAI_BUILD_WORKERS = "2"');
    expect(netlifyToml).toContain('NODE_OPTIONS = "--max-old-space-size=4096"');
    expect(netlifyToml).toContain('GOMEMLIMIT = "1536MiB"');
    expect(netlifyToml).toContain('GOGC = "50"');
    expect(netlifyToml).toContain('GOMAXPROCS = "1"');
    expect(netlifyToml).toContain("[context.deploy-preview.environment]");
    expect(netlifyToml).toContain("[context.branch-deploy.environment]");
    expect(netlifyToml).toContain('MAI_DEPLOY_ENV = "preview"');
    expect(omitKeys).toContain("MAI_DEPLOY_ENV");

    // Vercel reste inchangé et opérationnel.
    expect(vercelJson.framework).toBe("nextjs");
    expect(vercelJson.fluid).toBe(true);
  });

  it("isole Netlify dans next.config.ts et instrumentation-client.ts tout en conservant BotID et SRI sur Vercel", () => {
    const nextConfigRaw = readFileSync(
      path.join(ROOT, "next.config.ts"),
      "utf8"
    );
    const instrumentationClientRaw = readFileSync(
      path.join(ROOT, "instrumentation-client.ts"),
      "utf8"
    );
    const siteAssistantRaw = readFileSync(
      path.join(ROOT, "app/(chat)/api/site/assistant/route.ts"),
      "utf8"
    );

    expect(nextConfigRaw).toContain('process.env.NETLIFY === "true"');
    expect(nextConfigRaw).toContain('? "netlify"');
    expect(nextConfigRaw).toContain(
      "enablePrerenderSourceMaps: !isNetlifyTarget"
    );
    expect(nextConfigRaw).toContain('"*.netlify.app"');
    expect(nextConfigRaw).toContain('"**.netlify.app"');
    expect(nextConfigRaw).toContain("NEXT_PUBLIC_NETLIFY_CONTEXT");
    expect(nextConfigRaw).toContain("NEXT_PUBLIC_NETLIFY_DEPLOY_URL");
    expect(nextConfigRaw).toContain("process.env.DEPLOY_ID");

    // Next.js / Turbopack DefinePlugin ne remplace `nextConfig.env` QUE sur des
    // accès littéraux directs `process.env.<NOM>` (jamais `env.<NOM>` ni
    // `readEnv("NEXT_PUBLIC_...")`). Sans cet invariant, les Functions Netlify
    // lisent `undefined` au runtime et `isNetlifyPreview()` renvoie `false`.
    const platformRaw = readFileSync(
      path.join(ROOT, "lib/runtime/platform.ts"),
      "utf8"
    );
    const oauthStateRaw = readFileSync(
      path.join(ROOT, "lib/plugins/core/oauth-state.ts"),
      "utf8"
    );
    const canonicalOriginRaw = readFileSync(
      path.join(ROOT, "lib/seo/canonical-origin.ts"),
      "utf8"
    );
    expect(platformRaw).toContain("process.env.NEXT_PUBLIC_DEPLOY_TARGET");
    expect(platformRaw).toContain("process.env.NEXT_PUBLIC_NETLIFY_CONTEXT");
    expect(platformRaw).toContain("process.env.NEXT_PUBLIC_NETLIFY_BRANCH");
    expect(oauthStateRaw).toContain(
      "process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL"
    );
    expect(oauthStateRaw).toContain(
      "process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_URL"
    );
    expect(oauthStateRaw).not.toContain('readEnv("NEXT_PUBLIC_NETLIFY_');
    expect(canonicalOriginRaw).toContain(
      "process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL"
    );
    expect(canonicalOriginRaw).toContain(
      "process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_URL"
    );
    expect(nextConfigRaw).toContain(
      "export default isCloudflareTarget || isNetlifyTarget"
    );
    expect(nextConfigRaw).toContain(": withBotId(nextConfig);");

    expect(instrumentationClientRaw).toContain('deployTarget === "netlify"');
    expect(siteAssistantRaw).toContain("isNetlifyRuntime()");

    // `proxy.ts` importe `runtime-cache.ts` via `maintenance-service.ts`.
    // Un import statique de `@vercel/functions` évalue `@vercel/oidc` au
    // démarrage et appelle `os.hostname()`, ce qui fait échouer le bundling
    // Edge Function Deno de Netlify (`NotCapable: Requires sys access to "hostname"`).
    const runtimeCacheRaw = readFileSync(
      path.join(ROOT, "lib/cache/runtime-cache.ts"),
      "utf8"
    );
    expect(runtimeCacheRaw).not.toMatch(
      /^import\s+\{[^}]*\}\s+from\s+["']@vercel\/functions["']/m
    );
    expect(runtimeCacheRaw).toContain('import("@vercel/functions")');
    expect(runtimeCacheRaw).toContain(
      'process.env.NEXT_PUBLIC_DEPLOY_TARGET === "netlify"'
    );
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

  it("détecte Netlify et ses previews sans interférer avec Vercel", () => {
    expect(isNetlifyRuntime({ NETLIFY: "true" })).toBe(true);
    expect(isNetlifyRuntime({ NEXT_PUBLIC_DEPLOY_TARGET: "netlify" })).toBe(
      true
    );
    expect(isNetlifyRuntime({ VERCEL: "1" })).toBe(false);
    expect(isVercelRuntime({ NETLIFY: "true" })).toBe(false);
    expect(isVercelRuntime({ VERCEL: "1" })).toBe(true);

    expect(resolveDeployTarget({ NETLIFY: "true" })).toBe("netlify");
    expect(resolveDeployTarget({ VERCEL: "1" })).toBe("vercel");
    expect(resolveDeployTarget({})).toBe("node");

    expect(
      isNetlifyPreview({ CONTEXT: "branch-deploy", NETLIFY: "true" })
    ).toBe(true);
    expect(
      isNetlifyPreview({ CONTEXT: "deploy-preview", NETLIFY: "true" })
    ).toBe(true);
    expect(
      isNetlifyPreview({
        NEXT_PUBLIC_DEPLOY_TARGET: "netlify",
        NEXT_PUBLIC_NETLIFY_CONTEXT: "deploy-preview",
      })
    ).toBe(true);
    expect(
      isNetlifyPreview({
        NEXT_PUBLIC_DEPLOY_TARGET: "netlify",
        NEXT_PUBLIC_NETLIFY_BRANCH: "canary",
      })
    ).toBe(true);
    expect(isNetlifyPreview({ CONTEXT: "production", NETLIFY: "true" })).toBe(
      false
    );
    expect(
      isServerlessPreview({
        NEXT_PUBLIC_DEPLOY_TARGET: "netlify",
        NEXT_PUBLIC_NETLIFY_CONTEXT: "branch-deploy",
      })
    ).toBe(true);
    expect(
      isServerlessPreview({ CONTEXT: "production", NETLIFY: "true" })
    ).toBe(false);
  });

  it("autorise le bypass de maintenance, la connexion OAuth, les passkeys et la révocation DB sans Redis sur Netlify preview", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "");
    vi.stubEnv("VITEST", "");
    delete process.env.REDIS_URL;
    process.env.NEXT_PUBLIC_DEPLOY_TARGET = "netlify";
    process.env.NEXT_PUBLIC_NETLIFY_CONTEXT = "deploy-preview";
    process.env.NEXT_PUBLIC_NETLIFY_DEPLOY_URL =
      "https://6b365689c845085dc5fbbaa2--mai-officiel.netlify.app";
    process.env.MCP_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    vi.resetModules();
    const [ratelimitMod, revocationMod, oauthStateMod, passkeyMod] =
      await Promise.all([
        import("@/lib/ratelimit"),
        import("@/lib/auth/session-revocation"),
        import("@/lib/auth/oauth/state"),
        import("@/lib/auth/passkey/challenge-store"),
      ]);
    ratelimitMod.clearKeyedRateLimitsForTests();

    // 1. Révocation de session : pas de crash au chargement sans Redis en preview
    //    et bascule vers PostgreSQL (`unavailable`).
    expect(() =>
      revocationMod.assertProductionRevocationConfigured()
    ).not.toThrow();
    await expect(
      revocationMod.checkTokenRevocationInRedis("sample-netlify-preview-token")
    ).resolves.toBe("unavailable");

    // 2. Contournement de maintenance : utilise le repli mémoire borné (plus de 503).
    const attempt =
      await ratelimitMod.checkMaintenanceBypassAttempt("203.0.113.88");
    expect(attempt.allowed).toBe(true);
    expect(attempt.ipAttempts).toBe(1);

    // 3. Connexion OAuth sur permalien de déploiement Netlify preview sans Redis.
    const built = await oauthStateMod.buildAuthOAuthRedirect({
      forwardedHost: "6b365689c845085dc5fbbaa2--mai-officiel.netlify.app",
      host: "6b365689c845085dc5fbbaa2--mai-officiel.netlify.app",
      mode: "login",
      protocol: "https",
      requestUrl: "http://127.0.0.1:3000/api/auth/oauth/google/connect",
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
    expect(built.redirectUri).toBe(
      "https://6b365689c845085dc5fbbaa2--mai-officiel.netlify.app/api/auth/oauth/google/callback"
    );
    const stateParam = new URL(built.authorizeUrl).searchParams.get("state");
    const firstConsume = await oauthStateMod.consumeAuthOAuthCallbackState({
      provider: "google",
      rawNonceCookie: built.nonceCookieValue,
      rawState: stateParam,
    });
    expect(firstConsume.ok).toBe(true);
    // Anti-rejeu strict sur le second passage du même nonce.
    const replayConsume = await oauthStateMod.consumeAuthOAuthCallbackState({
      provider: "google",
      rawNonceCookie: built.nonceCookieValue,
      rawState: stateParam,
    });
    expect(replayConsume.ok).toBe(false);

    // 4. Origines autorisées avec en-tête `Host` seul derrière proxy TLS ou
    //    joker explicite `MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS`.
    expect(
      callbackUriFor({
        host: "6b365689c845085dc5fbbaa2--mai-officiel.netlify.app",
        protocol: "https",
        requestUrl: "http://127.0.0.1:3000/api/auth/oauth/github/connect",
      })
    ).toBe(
      "https://6b365689c845085dc5fbbaa2--mai-officiel.netlify.app/api/auth/oauth/github/callback"
    );
    process.env.MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS = "https://*.netlify.app";
    expect(
      callbackUriFor({
        protocol: "https",
        requestUrl:
          "http://preview-42--mai-officiel.netlify.app/api/auth/oauth/github/connect",
      })
    ).toBe(
      "https://preview-42--mai-officiel.netlify.app/api/auth/oauth/github/callback"
    );
    expect(() =>
      callbackUriFor({
        protocol: "https",
        requestUrl: "https://evil.example/api/auth/oauth/github/connect",
      })
    ).toThrow(OAuthRedirectConfigError);

    // 5. Défis Passkey utilisables sans Redis en preview Netlify.
    const createdChallenge = await passkeyMod.createPasskeyChallenge({
      flow: "authenticate",
      origin: "https://6b365689c845085dc5fbbaa2--mai-officiel.netlify.app",
      rpId: "6b365689c845085dc5fbbaa2--mai-officiel.netlify.app",
      userId: "user-netlify-1",
    });
    expect(createdChallenge).not.toBeNull();
    if (createdChallenge) {
      const consumedChallenge = await passkeyMod.consumePasskeyChallenge({
        challengeId: createdChallenge.challengeId,
        flow: "authenticate",
        userId: "user-netlify-1",
      });
      expect(consumedChallenge?.challenge).toBe(createdChallenge.challenge);
    }

    // 6. En production Netlify (hors preview), le contournement reste fail-closed.
    process.env.CONTEXT = "production";
    process.env.NEXT_PUBLIC_NETLIFY_CONTEXT = "production";
    delete process.env.BRANCH;
    delete process.env.NEXT_PUBLIC_NETLIFY_BRANCH;
    delete process.env.MAI_DEPLOY_ENV;
    await expect(
      ratelimitMod.checkMaintenanceBypassAttempt("203.0.113.89")
    ).rejects.toBeInstanceOf(ratelimitMod.RateLimitUnavailableError);
  });

  it("désactive le déploiement Vercel dans build.yml sur toutes les branches sauf main", () => {
    const workflow = readFileSync(
      path.join(ROOT, ".github/workflows/build.yml"),
      "utf8"
    );
    const deployMatch = workflow.match(
      /^ {2}deploy-vercel:\n([\s\S]*?)^ {2}desktop:/m
    );
    expect(deployMatch).not.toBeNull();
    const deploySection = deployMatch?.[1] ?? "";
    const ifLine = deploySection.match(/^\s+if:\s*(.+)$/m)?.[1] ?? "";
    expect(ifLine).toContain("github.ref == 'refs/heads/main'");
    expect(ifLine).not.toContain("refs/heads/canary");
    expect(ifLine).not.toContain("refs/tags/v");
    expect(deploySection).toContain("DEPLOY_TARGET: production");
  });

  it("applique les gardes fail-closed et résout URLs, IP, géolocalisation et OAuth preview sur Netlify", () => {
    expect(
      isDeployedRuntime({ NETLIFY: "true", NODE_ENV: "development" })
    ).toBe(true);

    vi.stubEnv("NODE_ENV", "development");
    process.env.NETLIFY = "true";
    process.env.MAI_DEV_PREVIEW = "true";
    expect(isLocalDevFallbackAllowed()).toBe(false);
    expect(isDevPreviewEnabled()).toBe(false);

    expect(
      resolveCanonicalOrigin({
        DEPLOY_PRIME_URL: "https://canary--mai-officiel.netlify.app",
        NETLIFY: "true",
      })
    ).toBe("https://canary--mai-officiel.netlify.app");
    expect(
      getCronBaseUrl({
        NETLIFY: "true",
        URL: "https://mai-officiel.netlify.app/",
      })
    ).toBe("https://mai-officiel.netlify.app");

    const headers = new Headers({
      "x-forwarded-for": "198.51.100.7",
      "x-nf-client-connection-ip": "203.0.113.55",
    });
    expect(getClientIp(headers)).toBe("203.0.113.55");

    const encodedGeo = Buffer.from(
      JSON.stringify({
        city: "Bordeaux",
        country: { code: "FR", name: "France" },
        latitude: 44.8378,
        longitude: -0.5792,
      }),
      "utf8"
    ).toString("base64");
    const geoReq = new Request("https://canary--mai-officiel.netlify.app/", {
      headers: { "x-nf-geo": encodedGeo },
    });
    expect(resolveRequestGeolocation(geoReq)).toEqual({
      city: "Bordeaux",
      country: "FR",
      latitude: "44.8378",
      longitude: "-0.5792",
    });

    process.env.CONTEXT = "branch-deploy";
    process.env.DEPLOY_PRIME_URL = "https://canary--mai-officiel.netlify.app";
    expect(
      callbackUriFor({
        protocol: "https:",
        requestUrl:
          "https://canary--mai-officiel.netlify.app/api/auth/oauth/google/connect",
      })
    ).toBe(
      "https://canary--mai-officiel.netlify.app/api/auth/oauth/google/callback"
    );
    expect(() =>
      callbackUriFor({
        protocol: "https:",
        requestUrl: "https://evil.example/api/auth/oauth/google/connect",
      })
    ).toThrow(OAuthRedirectConfigError);
  });
});
