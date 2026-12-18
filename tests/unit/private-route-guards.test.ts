import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * BUG-M33 — `isLiveSessionToken` ne vérifie PAS la signature : c'est un
 * pré-filtre, pas une authentification. La vraie garde des pages et des routes
 * privées est l'appel à `requireUser` / `resolveMaiSession` (ou au garde
 * métier équivalent) dans le handler. Le proxy ne peut donc pas être le seul
 * rempart, et ce test empêche qu'une nouvelle route qui touche la base soit
 * ajoutée sans garde.
 *
 * Règle : tout `route.ts` sous `app/(chat)/api` qui importe la couche base
 * (`@/lib/db`, `@/lib/auth/session`) doit référencer un garde. Les routes
 * réellement publiques sont listées explicitement, avec leur justification.
 */

const API_ROOT = path.join(process.cwd(), "app/(chat)/api");

const GARDE = new RegExp(
  [
    "requireUser",
    "resolveMaiSession",
    "getMaiUser",
    "requireSensitiveUser",
    "requireAuthenticatedTier",
    "requireTier",
    "requirePaidPlan",
    "requireMayAccess",
    "requirePageSession",
    "checkAgentAccess",
    "getMaiSessionToken",
    "auth\\(\\)",
    "verifyCronAuth",
    "x-cron-secret",
    "CRON_SECRET",
  ].join("|")
);

/**
 * Routes publiques par conception : elles ne renvoient aucune donnée de compte
 * et sont sans état d'utilisateur (catalogues, relais de lecture publique).
 */
const ROUTES_PUBLIQUES_ASSUMEES = new Set([
  "agents/templates/route.ts", // catalogue statique de modèles d'agents
  "notifications/digest/unsubscribe/route.ts", // désinscription e-mail authentifiée par jeton HMAC signé
  "site/v1/auth/login/route.ts", // entrée publique de connexion Site (émet le cookie httpOnly après vérification du mot de passe + rate-limit)
  "site/v1/auth/verify-login/route.ts", // validation OTP/TOTP connexion Site (émet le cookie httpOnly + rate-limit)
  "site/v1/auth/verify-register/route.ts", // validation OTP inscription Site (émet le cookie httpOnly + rate-limit)
  "skills/share/[shareId]/route.ts", // skill partagé, lu par son jeton public
]);

function listRouteFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...listRouteFiles(full));
    } else if (entry === "route.ts") {
      files.push(full);
    }
  }
  return files;
}

describe("Audit — les routes privées qui touchent la base appellent un garde", () => {
  const files = listRouteFiles(API_ROOT).filter((file) =>
    /@\/lib\/db|@\/lib\/auth\/session/.test(readFileSync(file, "utf8"))
  );

  it("trouve les routes concernées", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("aucune route non publique n'accède à la base sans garde", () => {
    const sansGarde = files
      .filter((file) => !GARDE.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(API_ROOT, file).replaceAll(path.sep, "/"))
      .filter((relative) => !ROUTES_PUBLIQUES_ASSUMEES.has(relative));

    expect(sansGarde).toEqual([]);
  });

  it("le groupe privé est gardé au niveau du layout", () => {
    // Les pages qui ne résolvent pas la session elles-mêmes (composants
    // client) s'appuient sur cette coque : sans elle, le proxy serait le seul
    // rempart — or il ne vérifie pas la signature du jeton.
    const layout = readFileSync(
      path.join(process.cwd(), "app/(chat)/layout.tsx"),
      "utf8"
    );
    expect(layout).toContain("getMaiUser()");
    expect(layout).toContain("hasDeadSession");
  });

  it("une session morte ouvre une sortie de secours, sans redirection du layout", () => {
    // Contrat retenu (F-06) : le layout ne redirige PAS vers /login. Un cookie
    // mort y est traité comme présent par le proxy ; rediriger vers /login
    // recréait la boucle cookie présent → /login → / qui enfermait
    // l'utilisateur. La sortie est le bloc `SessionRecovery` rendu par la
    // barre latérale (déconnexion puis navigation), avec un état explicite
    // transmis par le layout.
    const layout = readFileSync(
      path.join(process.cwd(), "app/(chat)/layout.tsx"),
      "utf8"
    );
    expect(layout).not.toMatch(/\bredirect\(/);
    expect(layout).toMatch(
      /hasDeadSession[\s\S]*?<AppSidebar\b[^>]*\bhasDeadSession=\{hasDeadSession\}/
    );

    const sidebar = readFileSync(
      path.join(process.cwd(), "components/chat/sidebar-history.tsx"),
      "utf8"
    );
    expect(sidebar).toMatch(/hasDeadSession\s*\?[\s\S]{0,80}<SessionRecovery/);
  });
});
