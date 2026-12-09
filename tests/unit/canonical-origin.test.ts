import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CANONICAL_ORIGIN_FALLBACK,
  resolveCanonicalOrigin,
} from "@/lib/seo/canonical-origin";

/**
 * F-52 — `metadataBase` pointait sur `https://mai.val.run`, le backend Val Town
 * en décommissionnement. Les prévisualiseurs de partage recevaient donc des
 * URL absolues vers un service qui n'héberge pas les pages.
 */

describe("Origine canonique", () => {
  it("n'utilise jamais l'ancien backend Val Town", () => {
    expect(resolveCanonicalOrigin({})).toBe(CANONICAL_ORIGIN_FALLBACK);
    expect(resolveCanonicalOrigin({ AUTH_URL: "https://mai.val.run" })).toBe(
      CANONICAL_ORIGIN_FALLBACK
    );
    expect(resolveCanonicalOrigin({})).not.toContain("mai.val.run");
  });

  it("privilégie l'URL explicite et en garde l'origine", () => {
    expect(
      resolveCanonicalOrigin({
        NEXT_PUBLIC_APP_URL: "https://exemple.fr/sous/",
      })
    ).toBe("https://exemple.fr");
    // `APP_URL` sert de repli quand la variable publique est absente.
    expect(resolveCanonicalOrigin({ APP_URL: "https://app.exemple.fr" })).toBe(
      "https://app.exemple.fr"
    );
  });

  it("retombe sur l'URL du déploiement Vercel", () => {
    expect(
      resolveCanonicalOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "m-ai.fr" })
    ).toBe("https://m-ai.fr");
  });

  it("ignore une valeur illisible au lieu de produire une URL cassée", () => {
    expect(
      resolveCanonicalOrigin({
        APP_URL: "pas une url",
        NEXT_PUBLIC_APP_URL: "javascript:alert(1)",
      })
    ).toBe(CANONICAL_ORIGIN_FALLBACK);
  });

  it("est bien la source de metadataBase", () => {
    const layout = readFileSync(
      path.resolve(import.meta.dirname, "..", "..", "app", "layout.tsx"),
      "utf8"
    );
    expect(layout).toContain("metadataBase: new URL(resolveCanonicalOrigin())");
    expect(layout).not.toContain('new URL("https://mai.val.run")');
  });
});
