import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAdminEmails,
  getSupportAdminEmail,
  isAdminUser,
} from "@/lib/auth/admin-policy";

/**
 * Une seule politique d'administration, fail-closed : sans rôle `admin` ni
 * allowlist non vide, personne n'est administrateur. Et plus aucune adresse
 * personnelle dans le code source (CWE-798).
 */

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("politique d'administration — fail-closed", () => {
  it("n'accorde aucun droit quand les allowlists sont vides et le rôle absent", () => {
    vi.stubEnv("MAI_ADMIN_EMAILS", "");
    vi.stubEnv("ADMIN_EMAILS", "");
    vi.stubEnv("MAI_ADMIN_USER_IDS", "");
    vi.stubEnv("ADMIN_USER_IDS", "");

    expect(isAdminUser("personne@exemple.fr")).toBe(false);
    expect(isAdminUser({ email: "personne@exemple.fr", role: "user" })).toBe(
      false
    );
    expect(isAdminUser(null)).toBe(false);
    expect(getAdminEmails()).toEqual([]);
    expect(getSupportAdminEmail()).toBeNull();
  });

  it("reconnaît le rôle `admin` en base, quel que soit l'e-mail", () => {
    vi.stubEnv("MAI_ADMIN_EMAILS", "");
    expect(isAdminUser({ email: "autre@exemple.fr", role: "admin" })).toBe(
      true
    );
    expect(isAdminUser({ email: "autre@exemple.fr", role: "Admin" })).toBe(
      true
    );
  });

  it("reconnaît une adresse ou un UUID des allowlists, sans casse imposée", () => {
    vi.stubEnv("MAI_ADMIN_EMAILS", "admin@exemple.fr, seconde@exemple.fr");
    expect(isAdminUser("ADMIN@exemple.fr")).toBe(true);
    expect(isAdminUser("inconnu@exemple.fr")).toBe(false);

    vi.stubEnv("MAI_ADMIN_USER_IDS", "0f8fad5b-d9cb-469f-a165-70867728950e");
    expect(
      isAdminUser({ userId: "0F8FAD5B-D9CB-469F-A165-70867728950E" })
    ).toBe(true);
  });

  it("privilégie SUPPORT_ADMIN_EMAIL pour la boîte de notification", () => {
    vi.stubEnv("MAI_ADMIN_EMAILS", "admin@exemple.fr");
    vi.stubEnv("SUPPORT_ADMIN_EMAIL", "support@exemple.fr");
    expect(getSupportAdminEmail()).toBe("support@exemple.fr");
  });
});

describe("aucune adresse administrative personnelle dans le code", () => {
  const files = [
    "lib/auth/admin-policy.ts",
    "app/(chat)/site/actions/support-utils.ts",
    "app/(chat)/site/actions/support.ts",
    "app/(chat)/site/actions/admin-users.ts",
    "app/api/admin/cache/revalidate/route.ts",
    "apps/site/app/actions/support-utils.ts",
  ];

  it.each(files)(
    "%s ne contient ni l'adresse historique ni constante ADMIN_EMAIL",
    (file) => {
      const source = readFileSync(path.resolve(process.cwd(), file), "utf8");
      expect(source).not.toMatch(/mathias\.tss2012/i);
      // Une adresse littérale réintroduite, quelle qu'elle soit, est refusée :
      // l'administration se pilote par rôle ou allowlist d'environnement.
      expect(source).not.toMatch(/ADMIN_EMAIL\s*=\s*["'][^"']+@/);
    }
  );
});
