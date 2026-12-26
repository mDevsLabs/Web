import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  callbackUriFor,
  OAuthRedirectConfigError,
} from "@/lib/plugins/core/oauth-state";

describe("OAuth callbackUriFor — support sécurisé des Previews Vercel", () => {
  const keys = [
    "VERCEL_ENV",
    "VERCEL_URL",
    "VERCEL_BRANCH_URL",
    "MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS",
    "MAI_OAUTH_REDIRECT_BASE_URL",
    "APP_URL",
    "NEXTAUTH_URL",
    "NEXT_PUBLIC_APP_URL",
  ] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of keys) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of keys) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  });

  it("autorise dynamiquement VERCEL_BRANCH_URL en mode preview même si MAI_OAUTH_REDIRECT_BASE_URL est posé", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_BRANCH_URL = "mai-git-canary-mdevslabs.vercel.app";
    process.env.MAI_OAUTH_REDIRECT_BASE_URL = "https://mai-officiel.vercel.app";

    expect(
      callbackUriFor({
        protocol: "https:",
        requestUrl:
          "https://mai-git-canary-mdevslabs.vercel.app/api/integration/google/oauth/connect",
      })
    ).toBe(
      "https://mai-git-canary-mdevslabs.vercel.app/api/integration/google/oauth/callback"
    );
  });

  it("autorise les origines explicites de MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS en mode preview", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS =
      "https://preview-1.vercel.app, https://preview-2.vercel.app";
    process.env.MAI_OAUTH_REDIRECT_BASE_URL = "https://mai-officiel.vercel.app";

    expect(
      callbackUriFor({
        protocol: "https:",
        requestUrl:
          "https://preview-2.vercel.app/api/integration/google/oauth/callback",
      })
    ).toBe(
      "https://preview-2.vercel.app/api/integration/google/oauth/callback"
    );
  });

  it("ignore les origines preview lorsque VERCEL_ENV vaut production", () => {
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_BRANCH_URL = "mai-git-canary-mdevslabs.vercel.app";
    process.env.MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS =
      "https://preview-1.vercel.app";

    expect(() =>
      callbackUriFor({
        protocol: "https:",
        requestUrl:
          "https://preview-1.vercel.app/api/integration/google/oauth/connect",
      })
    ).toThrow(OAuthRedirectConfigError);
  });

  it("autorise x-forwarded-host en mode preview lorsqu'il correspond à VERCEL_BRANCH_URL", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_BRANCH_URL = "mai-git-canary-mdevslabs.vercel.app";
    process.env.MAI_OAUTH_REDIRECT_BASE_URL = "https://mai-officiel.vercel.app";

    expect(
      callbackUriFor({
        forwardedHost: "mai-git-canary-mdevslabs.vercel.app",
        protocol: "https",
        requestUrl:
          "https://internal-deployment.vercel.app/api/integration/supabase/oauth/connect",
      })
    ).toBe(
      "https://mai-git-canary-mdevslabs.vercel.app/api/integration/supabase/oauth/callback"
    );
  });

  it("retombe sur MAI_OAUTH_REDIRECT_BASE_URL pour un hôte preview inconnu (fail-closed contre Host falsifié)", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "real-preview.vercel.app";
    process.env.MAI_OAUTH_REDIRECT_BASE_URL = "https://mai-officiel.vercel.app";

    expect(
      callbackUriFor({
        protocol: "https:",
        requestUrl: "https://evil.example/api/integration/google/oauth/connect",
      })
    ).toBe(
      "https://mai-officiel.vercel.app/api/integration/google/oauth/callback"
    );
  });
});
