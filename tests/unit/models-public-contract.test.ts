// Contrat de `GET /api/models` : route PUBLIQUE, donc liste blanche de champs.
// Le test échoue si un futur ajout expose une tarification interne, un secret
// de fournisseur ou un quota privé.
import { describe, expect, it } from "vitest";
import { FALLBACK_MODELS } from "@/lib/ai/models";
import { buildPublicModelsPayload } from "@/lib/ai/models-public";

const FORBIDDEN_KEYS = new Set(
  [
    "apikey",
    "api_key",
    "cost",
    "internal",
    "internal_cost",
    "markup",
    "password",
    "price",
    "pricing",
    "provider_key",
    "quota",
    "quotas",
    "secret",
    "token",
    "upstream_key",
  ].map((key) => key.toLowerCase())
);

/** Clés sensibles rencontrées, avec leur chemin JSON. */
function findForbiddenKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findForbiddenKeys(item, `${path}[${index}]`)
    );
  }
  if (!value || typeof value !== "object") {
    return [];
  }
  const found: string[] = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
      found.push(`${path}.${key}`);
    }
    found.push(...findForbiddenKeys(child, `${path}.${key}`));
  }
  return found;
}

describe("contrat minimisé de /api/models (authentifié via proxy.ts)", () => {
  const payload = buildPublicModelsPayload(FALLBACK_MODELS);

  it("n'expose que les trois clés documentées", () => {
    expect(Object.keys(payload).sort()).toEqual([
      "capabilities",
      "entries",
      "models",
    ]);
  });

  it("n'expose aucun champ sensible", () => {
    expect(findForbiddenKeys(payload)).toEqual([]);
  });

  it("ne contient aucune valeur ressemblant à une clé d'API", () => {
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toMatch(/\bsk-[A-Za-z0-9]{16,}/);
    expect(serialized).not.toMatch(/\bmai_[A-Za-z0-9]{16,}/);
  });

  it("conserve l'identité et les capacités des modèles", () => {
    expect(payload.models.length).toBeGreaterThan(0);
    expect(payload.entries.length).toBe(payload.models.length);
    for (const model of payload.models) {
      expect(typeof model.id).toBe("string");
      expect(payload.capabilities[model.id]).toBeDefined();
    }
  });
});

describe("cohérence proxy.ts / /api/models (I-02)", () => {
  it("protège /api/models derrière proxy.ts (absent de estRouteApiAutonome)", async () => {
    const { estRouteApiAutonome } = await import("@/lib/security/proxy-policy");
    expect(estRouteApiAutonome("/api/models", "")).toBe(false);
    expect(estRouteApiAutonome("/api/models/images", "")).toBe(false);
  });

  it("route /api/models et page /blackline conservent leurs contrats durcis", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const routeSrc = fs.readFileSync(
      path.join(process.cwd(), "app/(chat)/api/models/route.ts"),
      "utf8"
    );
    expect(routeSrc).not.toContain("la route n'exige aucune authentification");
    expect(routeSrc).toContain("proxy.ts");

    const blacklineSrc = fs.readFileSync(
      path.join(process.cwd(), "app/(chat)/blackline/page.tsx"),
      "utf8"
    );
    expect(blacklineSrc).toContain(
      'redirect("/site?connexion=1&redirectUrl=%2Fblackline")'
    );
  });
});
