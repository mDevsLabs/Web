import { describe, expect, it } from "vitest";
import {
  authorizeCronRequest,
  isDeployedRuntime,
} from "@/lib/security/cron-auth";

/**
 * I-01 — les ticks cron ne doivent JAMAIS être ouverts par accident.
 *
 * Le défaut d'origine : sans `CRON_SECRET`, seule la production refusait. Une
 * preview Vercel exécute un bundle de production, mais un staging lancé en mode
 * développement — ou tout déploiement dont `NODE_ENV` n'est pas `production` —
 * laissait les routes ouvertes : n'importe qui pouvait déclencher un run Agent
 * ou publier des messages planifiés.
 */

function request(
  url = "http://localhost:3000/api/cron/agent",
  headers: Record<string, string> = {}
): Request {
  return new Request(url, { headers });
}

const LOCAL = { NODE_ENV: "development" };
const DEPLOYED = { NODE_ENV: "production" };

describe("Cron — fail-closed par défaut", () => {
  it("refuse un environnement déployé sans CRON_SECRET", () => {
    expect(isDeployedRuntime(DEPLOYED)).toBe(true);
    expect(authorizeCronRequest(request(), DEPLOYED)).toEqual({
      ok: false,
      reason: "missing_secret",
    });
  });

  it("refuse aussi une preview Vercel en mode développement", () => {
    // Le cas qui échappait à la garde : `NODE_ENV` développement + déploiement.
    const env = { NODE_ENV: "development", VERCEL: "1", VERCEL_ENV: "preview" };
    expect(isDeployedRuntime(env)).toBe(true);
    expect(authorizeCronRequest(request(), env)).toEqual({
      ok: false,
      reason: "missing_secret",
    });
  });

  it("refuse en CI et en staging", () => {
    for (const env of [
      { NODE_ENV: "development", CI: "true" },
      { NODE_ENV: "development", STAGING: "true" },
    ]) {
      expect(authorizeCronRequest(request(), env)).toEqual({
        ok: false,
        reason: "missing_secret",
      });
    }
  });

  it("refuse en local sans le drapeau explicite", () => {
    expect(authorizeCronRequest(request(), LOCAL)).toEqual({
      ok: false,
      reason: "bypass_refused",
    });
  });

  it("refuse un drapeau sans hôte loopback", () => {
    const env = { ...LOCAL, ALLOW_LOCAL_CRON_BYPASS: "true" };
    expect(
      authorizeCronRequest(request("https://exemple.fr/api/cron/agent"), env)
    ).toEqual({
      ok: false,
      reason: "bypass_refused",
    });
  });

  it("accepte le bypass explicite sur loopback uniquement", () => {
    const envWithoutBind = { ...LOCAL, ALLOW_LOCAL_CRON_BYPASS: "true" };
    expect(
      authorizeCronRequest(
        request("http://localhost:3000/api/cron/agent"),
        envWithoutBind
      )
    ).toEqual({
      ok: false,
      reason: "bypass_refused",
    });

    const env = {
      ...LOCAL,
      ALLOW_LOCAL_CRON_BYPASS: "true",
      MAI_DEV_BIND_HOST: "127.0.0.1",
    };
    for (const url of [
      "http://localhost:3000/api/cron/agent",
      "http://127.0.0.1:3000/api/cron/agent",
      "http://[::1]:3000/api/cron/agent",
    ]) {
      expect(authorizeCronRequest(request(url), env)).toEqual({ ok: true });
    }
  });

  it("n'accepte que la valeur littérale `true` pour le drapeau", () => {
    for (const flag of ["1", "yes", "TRUE "]) {
      const env = { ...LOCAL, ALLOW_LOCAL_CRON_BYPASS: flag };
      expect(authorizeCronRequest(request(), env)).toEqual({
        ok: false,
        reason: "bypass_refused",
      });
    }
  });

  it("le secret configuré reste la seule autorité", () => {
    const env = { ...DEPLOYED, CRON_SECRET: "s3cr3t" };
    expect(
      authorizeCronRequest(
        request(undefined, { authorization: "Bearer s3cr3t" }),
        env
      )
    ).toEqual({ ok: true });
    expect(
      authorizeCronRequest(
        request(undefined, { authorization: "Bearer faux" }),
        env
      )
    ).toEqual({ ok: false, reason: "invalid_secret" });
    // Le drapeau local ne contourne pas un secret configuré.
    expect(
      authorizeCronRequest(request("http://localhost:3000/api/cron/agent"), {
        ...env,
        ALLOW_LOCAL_CRON_BYPASS: "true",
      })
    ).toEqual({ ok: false, reason: "invalid_secret" });
  });
});
