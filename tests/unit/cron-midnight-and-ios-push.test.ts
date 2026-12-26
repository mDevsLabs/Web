import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isMayBriefingTierEligible } from "@/lib/may/briefing";
import { buildQuotaRefreshedNotificationContent } from "@/lib/notifications/quota-refresh";
import {
  applicationServerKeysMatch,
  detectWebPushSupport,
  formatPushSubscribeError,
} from "@/lib/notifications/web-push-client";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

describe("CRON minuit — Briefing May & notifications quotas actualisés", () => {
  it("n'autorise que les forfaits Plus, Pro et Max pour le briefing May", () => {
    expect(isMayBriefingTierEligible("plus")).toBe(true);
    expect(isMayBriefingTierEligible("pro")).toBe(true);
    expect(isMayBriefingTierEligible("max")).toBe(true);
    expect(isMayBriefingTierEligible("Pro")).toBe(true);

    expect(isMayBriefingTierEligible("free")).toBe(false);
    expect(isMayBriefingTierEligible("gratuit")).toBe(false);
    expect(isMayBriefingTierEligible(null)).toBe(false);
    expect(isMayBriefingTierEligible(undefined)).toBe(false);
    expect(isMayBriefingTierEligible("unknown")).toBe(false);
  });

  it("produit le contenu quotidien (images) et hebdomadaire le lundi (tokens, audio, images)", () => {
    // Mardi 2026-12-22 00:00 UTC -> quota quotidien d'images
    const tuesday = new Date("2026-12-22T00:00:00.000Z");
    const daily = buildQuotaRefreshedNotificationContent(tuesday);
    expect(daily.isWeeklyReset).toBe(false);
    expect(daily.dedupeSuffix).toBe("2026-12-22:daily");
    expect(daily.title).toBe("Quotas actualisés");
    expect(daily.body).toContain("quotidien");

    // Lundi 2026-12-21 00:00 UTC -> quotas hebdomadaires + quotidien
    const monday = new Date("2026-12-21T00:00:00.000Z");
    const weekly = buildQuotaRefreshedNotificationContent(monday);
    expect(weekly.isWeeklyReset).toBe(true);
    expect(weekly.dedupeSuffix).toBe("2026-12-21:weekly");
    expect(weekly.body).toContain("hebdomadaires");
    expect(weekly.body).toContain("quotidien");
  });

  it("conserve un seul cron horaire dans cron-hourly.yml et déclenche May + quotas à minuit UTC", () => {
    const workflow = readFileSync(
      path.join(ROOT, ".github/workflows/cron-hourly.yml"),
      "utf8"
    );
    const schedules = workflow.match(/-\s*cron:/g) ?? [];
    expect(schedules).toHaveLength(1);
    expect(workflow).toContain('"0 * * * *"');
    expect(workflow).toContain('UTC_HOUR="$(date -u +%H)"');
    expect(workflow).toContain('"action":"daily_briefing"');
    expect(workflow).toContain("/api/cron/may");
    expect(workflow).toContain('"action":"quota_refreshed"');
    expect(workflow).toContain("/api/cron/notifications");
  });
});

describe("Web Push iOS / écran d'accueil", () => {
  it("priorise les APIs réelles sur la détection standalone iOS pour ne pas bloquer une PWA installée", () => {
    // Cas iOS 27.3 ajouté à l'écran d'accueil mais matchMedia standalone renvoie false
    expect(
      detectWebPushSupport({
        hasNotification: true,
        hasPushManager: true,
        hasServiceWorker: true,
        isIOS: true,
        isStandalone: false,
        permission: "default",
      })
    ).toBe("ready");

    // Permission refusée
    expect(
      detectWebPushSupport({
        hasNotification: true,
        hasPushManager: true,
        hasServiceWorker: true,
        isIOS: true,
        isStandalone: true,
        permission: "denied",
      })
    ).toBe("denied");

    // Vrai onglet Safari hors écran d'accueil sans PushManager
    expect(
      detectWebPushSupport({
        hasNotification: false,
        hasPushManager: false,
        hasServiceWorker: true,
        isIOS: true,
        isStandalone: false,
        permission: null,
      })
    ).toBe("ios_not_installed");

    // Navigateur non compatible
    expect(
      detectWebPushSupport({
        hasNotification: false,
        hasPushManager: false,
        hasServiceWorker: false,
        isIOS: false,
        isStandalone: false,
        permission: null,
      })
    ).toBe("unsupported");
  });

  it("détecte une clé VAPID obsolète et renvoie des messages d'erreur clairs en français", () => {
    const keyBytes = new Uint8Array([4, 1, 2, 3]);
    const b64url = Buffer.from(keyBytes).toString("base64url");
    expect(applicationServerKeysMatch(keyBytes.buffer, b64url)).toBe(true);

    const otherBytes = new Uint8Array([4, 9, 9, 9]);
    expect(applicationServerKeysMatch(otherBytes.buffer, b64url)).toBe(false);

    expect(formatPushSubscribeError({ name: "NotAllowedError" })).toContain(
      "iOS"
    );
    expect(formatPushSubscribeError({ name: "InvalidStateError" })).toContain(
      "service worker"
    );
  });

  it("expose la balise apple-mobile-web-app-capable dans app/layout.tsx et durcit public/sw.js", () => {
    const layout = readFileSync(path.join(ROOT, "app/layout.tsx"), "utf8");
    expect(layout).toContain('"apple-mobile-web-app-capable": "yes"');

    const sw = readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    const catchIndex = sw.indexOf(".catch(() => undefined)");
    const skipIndex = sw.indexOf(".then(() => self.skipWaiting())");
    expect(catchIndex).toBeGreaterThan(-1);
    expect(skipIndex).toBeGreaterThan(catchIndex);

    // Le gestionnaire push doit toujours afficher une notification même sans payload
    const pushStart = sw.indexOf('self.addEventListener("push"');
    const pushBlock = sw.slice(pushStart, pushStart + 900);
    expect(pushBlock).not.toContain("if (!event.data) {\n    return;\n  }");
    expect(pushBlock).toContain("self.registration.showNotification");
  });
});
