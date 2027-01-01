import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createMaintenanceBypassToken,
  generateMaintenanceAccessCode,
  isMaintenanceBypassValid,
  MaintenanceBypassNotConfiguredError,
  resetMaintenanceBypassSecretForTests,
} from "@/lib/maintenance/maintenance-bypass";
import {
  estExempteDeMaintenance,
  estPageMaintenance,
  MESSAGE_MAINTENANCE_API,
  PREFIXES_EXEMPTES_MAINTENANCE,
} from "@/lib/maintenance/maintenance-policy";
import { resolveMaintenancePhase } from "@/lib/maintenance/maintenance-service";
import { checkMaintenanceBypassAttempt } from "@/lib/ratelimit";

describe("Politique de maintenance — exemptions strictes", () => {
  it("contient les préfixes critiques indispensables à la page de maintenance", () => {
    expect(PREFIXES_EXEMPTES_MAINTENANCE).toContain("/maintenance");
    expect(PREFIXES_EXEMPTES_MAINTENANCE).toContain("/api/maintenance/status");
    expect(PREFIXES_EXEMPTES_MAINTENANCE).toContain("/api/maintenance/bypass");
    expect(PREFIXES_EXEMPTES_MAINTENANCE).toContain("/_next/");
    expect(PREFIXES_EXEMPTES_MAINTENANCE).toContain("/ping");
    expect(PREFIXES_EXEMPTES_MAINTENANCE).toContain("/api/app-version");
  });

  it("autorise la page de maintenance et ses APIs de diagnostic et bypass", () => {
    expect(estExempteDeMaintenance("/maintenance")).toBe(true);
    expect(estExempteDeMaintenance("/api/maintenance/status")).toBe(true);
    expect(estExempteDeMaintenance("/api/maintenance/bypass")).toBe(true);
    expect(estExempteDeMaintenance("/api/app-version")).toBe(true);
    expect(estExempteDeMaintenance("/ping")).toBe(true);
  });

  it("autorise les assets statiques indispensables (images, css, polices)", () => {
    expect(estExempteDeMaintenance("/logo.png")).toBe(true);
    expect(estExempteDeMaintenance("/favicon.ico")).toBe(true);
    expect(estExempteDeMaintenance("/favicon.png")).toBe(true);
    expect(estExempteDeMaintenance("/_next/static/chunks/app.js")).toBe(true);
    expect(
      estExempteDeMaintenance("/_next/image?url=%2Flogo.png&w=128&q=75")
    ).toBe(true);
    expect(estExempteDeMaintenance("/models/openai.svg")).toBe(true);
  });

  it("bloque strictement toutes les pages de l'application", () => {
    expect(estExempteDeMaintenance("/")).toBe(false);
    expect(estExempteDeMaintenance("/chat")).toBe(false);
    expect(estExempteDeMaintenance("/chat/12345")).toBe(false);
    expect(estExempteDeMaintenance("/settings")).toBe(false);
    expect(estExempteDeMaintenance("/login")).toBe(false);
    expect(estExempteDeMaintenance("/register")).toBe(false);
    expect(estExempteDeMaintenance("/vibe")).toBe(false);
    expect(estExempteDeMaintenance("/quizzly")).toBe(false);
    expect(estExempteDeMaintenance("/site")).toBe(false);
  });

  it("bloque strictement toutes les routes API applicatives", () => {
    expect(estExempteDeMaintenance("/api/chat")).toBe(false);
    expect(estExempteDeMaintenance("/api/agent/run")).toBe(false);
    expect(estExempteDeMaintenance("/api/site/v1/chat/completions")).toBe(
      false
    );
    expect(estExempteDeMaintenance("/api/cron/agent")).toBe(false);
    expect(estExempteDeMaintenance("/api/vibe/posts")).toBe(false);
  });

  it("gère correctement le basePath (/demo)", () => {
    expect(estExempteDeMaintenance("/demo/maintenance", "/demo")).toBe(true);
    expect(estExempteDeMaintenance("/demo/chat", "/demo")).toBe(false);
    expect(estExempteDeMaintenance("/demo/api/chat", "/demo")).toBe(false);
  });

  it("définit le message d'erreur 503 exact demandé par l'utilisateur", () => {
    expect(MESSAGE_MAINTENANCE_API).toBe(
      "Une maintenance est en cours. Nous faisons tout notre possible pour rétablir les services au plus vite."
    );
  });
});

describe("Garde de maintenance — la page /maintenance est terminale (pas de boucle)", () => {
  // Rejoue la garde de maintenance du proxy pour une NAVIGATION (hors API),
  // avec les helpers réels. `active` = maintenance en cours, `bypassed` = jeton
  // de contournement valide.
  type Decision = "render" | "redirect" | "continue";
  function garde(
    pathname: string,
    { active, bypassed }: { active: boolean; bypassed: boolean }
  ): Decision {
    if (!active) {
      // Pas de maintenance : /maintenance renvoie à l'accueil.
      return estPageMaintenance(pathname) ? "redirect" : "continue";
    }
    if (bypassed) {
      return "continue";
    }
    if (estExempteDeMaintenance(pathname)) {
      // Page de maintenance exemptée : rendue, jamais redirigée.
      return estPageMaintenance(pathname) ? "render" : "continue";
    }
    return "redirect";
  }

  it("reconnaît la page de maintenance avec et sans basePath", () => {
    expect(estPageMaintenance("/maintenance")).toBe(true);
    expect(estPageMaintenance("/demo/maintenance", "/demo")).toBe(true);
    expect(estPageMaintenance("/maintenance/extra")).toBe(false);
    expect(estPageMaintenance("/site")).toBe(false);
  });

  it("rend /maintenance au lieu de le rediriger vers l'accueil quand la maintenance est active", () => {
    expect(garde("/maintenance", { active: true, bypassed: false })).toBe(
      "render"
    );
  });

  it("redirige /site vers /maintenance, sans que /maintenance renvoie vers /site", () => {
    // La paire exacte qui produisait « vous a redirigé à de trop nombreuses reprises ».
    expect(garde("/site", { active: true, bypassed: false })).toBe("redirect");
    expect(garde("/maintenance", { active: true, bypassed: false })).toBe(
      "render"
    );
  });

  it("termine en un nombre borné d'étapes pour un visiteur non connecté partant de /", () => {
    // Simule la chaîne de redirections du proxy (côté page) : chaque « redirect »
    // suit la cible, « render »/« continue » termine.
    const etapes: string[] = [];
    let courant = "/";
    for (let i = 0; i < 10; i += 1) {
      if (etapes.includes(courant)) {
        throw new Error(
          `Boucle détectée sur ${courant} : ${etapes.join(" → ")}`
        );
      }
      etapes.push(courant);
      const decision = garde(courant, { active: true, bypassed: false });
      if (decision === "render") {
        break;
      }
      if (decision === "redirect") {
        courant = "/maintenance";
        continue;
      }
      break;
    }
    expect(etapes.at(-1)).toBe("/maintenance");
    expect(new Set(etapes).size).toBe(etapes.length);
  });

  it("sans maintenance, /maintenance renvoie bien à l'accueil", () => {
    expect(garde("/maintenance", { active: false, bypassed: false })).toBe(
      "redirect"
    );
  });
});

describe("Service de maintenance — calcul des phases", () => {
  const refTime = new Date("2026-11-15T12:00:00Z");

  it("détecte une maintenance annulée", () => {
    const phase = resolveMaintenancePhase(
      {
        endAt: new Date("2026-11-15T14:00:00Z"),
        isActive: false,
        startAt: new Date("2026-11-15T10:00:00Z"),
      },
      refTime
    );
    expect(phase).toBe("cancelled");
  });

  it("détecte une maintenance planifiée dans le futur", () => {
    const phase = resolveMaintenancePhase(
      {
        endAt: new Date("2026-11-15T16:00:00Z"),
        isActive: true,
        startAt: new Date("2026-11-15T14:00:00Z"),
      },
      refTime
    );
    expect(phase).toBe("scheduled");
  });

  it("détecte une maintenance en cours", () => {
    const phase = resolveMaintenancePhase(
      {
        endAt: new Date("2026-11-15T13:00:00Z"),
        isActive: true,
        startAt: new Date("2026-11-15T11:00:00Z"),
      },
      refTime
    );
    expect(phase).toBe("in_progress");
  });

  it("détecte une maintenance terminée (date de fin dépassée)", () => {
    const phase = resolveMaintenancePhase(
      {
        endAt: new Date("2026-11-15T10:00:00Z"),
        isActive: true,
        startAt: new Date("2026-11-15T08:00:00Z"),
      },
      refTime
    );
    expect(phase).toBe("completed");
  });
});

describe("Contournement de maintenance (Bypass) — Un code = Une maintenance", () => {
  const previousSecret = process.env.MAINTENANCE_BYPASS_SECRET;
  const previousAuthSecret = process.env.AUTH_SECRET;
  const previousNextAuthSecret = process.env.NEXTAUTH_SECRET;

  beforeAll(() => {
    process.env.MAINTENANCE_BYPASS_SECRET = "test-maintenance-bypass-secret";
    resetMaintenanceBypassSecretForTests();
  });

  afterAll(() => {
    if (previousSecret === undefined) {
      delete process.env.MAINTENANCE_BYPASS_SECRET;
    } else {
      process.env.MAINTENANCE_BYPASS_SECRET = previousSecret;
    }
    if (previousAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = previousAuthSecret;
    }
    if (previousNextAuthSecret === undefined) {
      delete process.env.NEXTAUTH_SECRET;
    } else {
      process.env.NEXTAUTH_SECRET = previousNextAuthSecret;
    }
    resetMaintenanceBypassSecretForTests();
  });

  it("génère des codes de 128 bits sans préfixe prévisible", () => {
    const code = generateMaintenanceAccessCode();
    // 16 octets en base64url = 22 caractères, sans préfixe MAI-MAINT-
    expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(code.startsWith("MAI-MAINT-")).toBe(false);
    expect(generateMaintenanceAccessCode()).not.toBe(code);
  });

  it("est fail-closed sans aucun secret de signature", () => {
    delete process.env.MAINTENANCE_BYPASS_SECRET;
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
    resetMaintenanceBypassSecretForTests();

    expect(
      isMaintenanceBypassValid("maint-1.deadbeef", "maint-1", "code")
    ).toBe(false);
    expect(() => createMaintenanceBypassToken("maint-1", "code")).toThrow(
      MaintenanceBypassNotConfiguredError
    );

    // Restaure le secret pour les tests suivants.
    process.env.MAINTENANCE_BYPASS_SECRET = "test-maintenance-bypass-secret";
    resetMaintenanceBypassSecretForTests();
  });

  it("valide un jeton valide pour une maintenance et son code exact", () => {
    const maintId = "maint-12345";
    const accessCode = "MAI-MAINT-ABCD1234";

    const token = createMaintenanceBypassToken(maintId, accessCode);
    expect(isMaintenanceBypassValid(token, maintId, accessCode)).toBe(true);
    // Insensible à la casse de saisie
    expect(
      isMaintenanceBypassValid(token, maintId, accessCode.toLowerCase())
    ).toBe(true);
  });

  it("valide un jeton via l'ID canonique local (`bypassId`) lors d'une fusion Instatus + DB tout en refusant une autre maintenance", () => {
    const instatusId = "instatus:upd-100";
    const localDbId = "db-maint-uuid-1";
    const unrelatedId = "db-maint-uuid-2";
    const accessCode = "bNkwqPlifOM6B-ff6HpqMg";

    const tokenLocal = createMaintenanceBypassToken(localDbId, accessCode);
    expect(
      isMaintenanceBypassValid(tokenLocal, instatusId, accessCode, localDbId)
    ).toBe(true);
    expect(isMaintenanceBypassValid(tokenLocal, localDbId, accessCode)).toBe(
      true
    );
    expect(
      isMaintenanceBypassValid(tokenLocal, instatusId, accessCode, unrelatedId)
    ).toBe(false);
  });

  it("invalide le jeton si la maintenance change (règle un code = une maintenance)", () => {
    const maint1 = "maint-1";
    const maint2 = "maint-2";
    const code = "MAI-MAINT-ABCD1234";

    const tokenMaint1 = createMaintenanceBypassToken(maint1, code);
    expect(isMaintenanceBypassValid(tokenMaint1, maint1, code)).toBe(true);
    // Tentative d'utiliser le token de maint-1 sur maint-2 : refus strict
    expect(isMaintenanceBypassValid(tokenMaint1, maint2, code)).toBe(false);
  });

  it("invalide le jeton si le code de la maintenance change", () => {
    const maintId = "maint-12345";
    const code1 = "MAI-MAINT-CODE1";
    const code2 = "MAI-MAINT-CODE2";

    const token = createMaintenanceBypassToken(maintId, code1);
    expect(isMaintenanceBypassValid(token, maintId, code2)).toBe(false);
  });

  it("refuse tout jeton falsifié ou corrompu", () => {
    const maintId = "maint-12345";
    const code = "MAI-MAINT-SECRET";

    expect(isMaintenanceBypassValid(null, maintId, code)).toBe(false);
    expect(isMaintenanceBypassValid("", maintId, code)).toBe(false);
    expect(
      isMaintenanceBypassValid("invalid-token-format", maintId, code)
    ).toBe(false);
    expect(isMaintenanceBypassValid(`${maintId}.tampered`, maintId, code)).toBe(
      false
    );
  });

  it("bloque une IP au-delà du seuil de tentatives", async () => {
    const ip = "198.51.100.77";
    const results: Awaited<ReturnType<typeof checkMaintenanceBypassAttempt>>[] =
      [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      results.push(await checkMaintenanceBypassAttempt(ip));
    }
    expect(results.slice(0, 5).every((result) => result.allowed)).toBe(true);
    expect(results[5]?.allowed).toBe(false);
    expect(results[5]?.retryAfterSeconds).toBeGreaterThan(0);
  });
});
