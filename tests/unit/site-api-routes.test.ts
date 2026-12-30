import { describe, expect, it } from "vitest";
import { SITE_API_ROUTES } from "@/lib/site/api-routes";

describe("Routes API Site (SITE_API_ROUTES)", () => {
  it("définit uniquement les routes conservées et toutes préfixées par /api/site/", () => {
    expect(SITE_API_ROUTES.accountPlan).toBe("/api/site/v1/plan");
    expect(SITE_API_ROUTES.accountUsage).toBe("/api/site/v1/usage");
    expect(SITE_API_ROUTES.authLogout).toBe("/api/site/v1/auth/logout");
    expect(SITE_API_ROUTES.status).toBe("/api/site/v1/status");
    expect(SITE_API_ROUTES.supportUpload).toBe("/api/site/support/upload");
    expect(SITE_API_ROUTES.githubReleasesCatalog("owner/repo")).toBe(
      "/api/site/github/releases?repo=owner%2Frepo&mode=catalog"
    );

    const record = SITE_API_ROUTES as Record<string, unknown>;
    expect(record.devices).toBeUndefined();
    expect(record.githubActivity).toBeUndefined();
    expect(record.githubReleases).toBeUndefined();
    expect(record.githubStats).toBeUndefined();
    expect(record.device).toBeUndefined();
    expect(record.devicesOthers).toBeUndefined();
    expect(record.accountSettings).toBeUndefined();
    expect(record.authLogin).toBeUndefined();
    expect(record.authRegister).toBeUndefined();
    expect(record.authResendCode).toBeUndefined();
    expect(record.authVerifyLogin).toBeUndefined();
    expect(record.authVerifyRegister).toBeUndefined();
    expect(record.devKeys).toBeUndefined();
    expect(record.apiExecutor).toBeUndefined();
    expect(record.models).toBeUndefined();
    expect(record.modelsAudio).toBeUndefined();
    expect(record.modelsImages).toBeUndefined();
    expect(record.modelsMai).toBeUndefined();
  });
});
