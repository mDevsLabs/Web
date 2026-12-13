import NextLink from "next/link";
import { describe, expect, it } from "vitest";
import { HostLink, toSitePath } from "@/components/site/router";

/**
 * Le `Link` du site préfixe tout chemin interne avec `/site` : utilisé pour
 * `/login`, il produirait `/site/login` (route inexistante, 404). Les liens
 * d'authentification doivent donc passer par `HostLink` — le `next/link`
 * natif de l'hôte, sans préfixe — avec un `redirectUrl` validé.
 */
describe("Site — lien hôte pour l'authentification", () => {
  it("le routeur du site préfixe bien /login (d'où HostLink)", () => {
    expect(toSitePath("/login")).toBe("/site/login");
    expect(toSitePath("/account/login")).toBe("/site/account/login");
  });

  it("HostLink est le Link natif de Next, sans préfixe /site", () => {
    expect(HostLink).toBe(NextLink);
  });
});
