import { describe, expect, it } from "vitest";
import {
  estExempteDeMaintenance,
  estExempteLectureMaintenance,
} from "@/lib/maintenance/maintenance-policy";
import {
  estCheminStatiquePublic,
  estPrefixeApiAutonome,
} from "@/lib/security/proxy-policy";

/**
 * BUG-M33 — le proxy exemptait tout chemin hors `/api/` terminé par une
 * extension d'image. Une route DYNAMIQUE (`/chat/mon-id.png`) traversait donc
 * la garde de session : aucune session n'était exigée, et le handler rendait
 * la page privée. Un asset se reconnaît à son répertoire de publication, pas
 * à son suffixe.
 */

describe("Proxy — exemption statique par répertoire, jamais par extension", () => {
  it("exempte les répertoires d'assets déclarés", () => {
    expect(estCheminStatiquePublic("/_next/static/chunks/app.js")).toBe(true);
    expect(estCheminStatiquePublic("/_next/image")).toBe(true);
    expect(estCheminStatiquePublic("/images/hero.webp")).toBe(true);
    expect(estCheminStatiquePublic("/icons/logo.svg")).toBe(true);
    expect(estCheminStatiquePublic("/favicon.ico")).toBe(true);
    expect(estCheminStatiquePublic("/logo.png")).toBe(true);
    expect(estCheminStatiquePublic("/music.png")).toBe(true);
    expect(estExempteLectureMaintenance("/music.png")).toBe(true);
    expect(estExempteDeMaintenance("/music.png")).toBe(true);
    // Vidéo de /login et logo de repli : régression — l'exemption par
    // répertoire avait oublié ces deux fichiers publics, le proxy
    // redirigeait le <video> vers /site?connexion=1 (HTML, pas un mp4).
    expect(estCheminStatiquePublic("/preview.mp4")).toBe(true);
    expect(estExempteLectureMaintenance("/preview.mp4")).toBe(true);
    expect(estExempteDeMaintenance("/preview.mp4")).toBe(true);
    expect(estCheminStatiquePublic("/site/logo.png")).toBe(true);
    expect(estCheminStatiquePublic("/models/openai.svg")).toBe(true);
    expect(estCheminStatiquePublic("/api/auth/session")).toBe(true);
  });

  it("n'exempte plus une route applicative déguisée en fichier", () => {
    expect(estCheminStatiquePublic("/chat/test.png")).toBe(false);
    expect(estCheminStatiquePublic("/chat/mon-id.mp4")).toBe(false);
    expect(estCheminStatiquePublic("/settings/avatar.svg")).toBe(false);
    expect(estCheminStatiquePublic("/api/chats/1/export.png")).toBe(false);
    expect(estCheminStatiquePublic("/images/../chat/test.png")).toBe(false);
  });

  it("applique la même règle à la maintenance", () => {
    // Ces deux fonctions court-circuitent le proxy AVANT la garde de session :
    // une exemption trop large y rendait `/chat/test.png` accessible sans
    // cookie, sans même passer par la vérification de maintenance.
    expect(estExempteLectureMaintenance("/chat/test.png")).toBe(false);
    expect(estExempteDeMaintenance("/chat/test.png")).toBe(false);
    expect(estExempteDeMaintenance("/images/hero.webp")).toBe(true);
  });
});

describe("Proxy — le contournement de maintenance reste joignable", () => {
  it("exempte exactement /api/maintenance/bypass", () => {
    // Un visiteur non connecté doit pouvoir saisir le code pendant une
    // maintenance : sans cette exemption, le proxy répondait 401 avant que le
    // handler (rate-limité) n'ait lu le code.
    expect(estPrefixeApiAutonome("/api/maintenance/bypass")).toBe(true);
  });

  it("n'étend pas l'exemption aux chemins voisins", () => {
    expect(estPrefixeApiAutonome("/api/maintenance/bypass/extra")).toBe(false);
    expect(estPrefixeApiAutonome("/api/maintenance/status")).toBe(false);
    expect(estPrefixeApiAutonome("/api/maintenance/../chats")).toBe(false);
  });
});
