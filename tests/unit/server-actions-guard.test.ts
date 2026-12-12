/**
 * BUG-H03 — toute fonction exportée d'un fichier `"use server"` est un
 * endpoint POST réseau. `purgeInactiveTickets` n'appelait aucune garde et
 * n'était importée par aucune interface : une surface destructive vivante
 * côté réseau pour du code mort côté client.
 *
 * Ce test inventorie les exports réels et exige un marqueur d'authentification
 * ou d'autorisation dans chaque corps. Les actions intrinsèquement publiques
 * (connexion, inscription, préférence de cookie sans donnée) sont explicitement
 * listées : une nouvelle action doit être gardée ou ajoutée ici en connaissance
 * de cause.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

const SERVER_ACTION_FILES = [
  "app/(auth)/actions.ts",
  "app/(chat)/actions.ts",
  "app/(chat)/site/actions/admin-users.ts",
  "app/(chat)/site/actions/image-usage.ts",
  "app/(chat)/site/actions/support.ts",
  "apps/site/app/actions/admin-users.ts",
  "apps/site/app/actions/api-keys.ts",
  "apps/site/app/actions/api-stats.ts",
  "apps/site/app/actions/image-usage.ts",
  "apps/site/app/actions/resets.ts",
  "apps/site/app/actions/support.ts",
];

// Actions sans donnée de compte à protéger, ou parcours d'authentification
// lui-même (une garde y serait circulaire).
const PUBLIC_ACTIONS = new Set([
  "app/(auth)/actions.ts::loginAction",
  "app/(auth)/actions.ts::verifyLoginAction",
  "app/(auth)/actions.ts::registerAction",
  "app/(auth)/actions.ts::verifyRegisterAction",
  "app/(auth)/actions.ts::resendCodeAction",
  "app/(auth)/actions.ts::logoutAction",
  "app/(chat)/actions.ts::saveChatModelAsCookie",
  "app/(chat)/actions.ts::generateTitleFromUserMessage",
]);

// `resolveTargetUserIds` (apps/site/app/actions/resets.ts) est un helper LOCAL
// qui appelle `getSessionIdentity` et renvoie `null` sans session : l'action
// est gardée, même si le mot-clé n'apparaît pas dans son propre corps.
const GUARD_MARKERS =
  /\b(requireUser|requireAuthenticatedTier|requireSensitiveUser|getMaiUser|getMaiUserStrict|getRequiredSupportUser|resolveSupportUserFast|getSessionIdentity|getSessionIdentityStrict|isAdminUser|resolveTargetUserIds|CRON_SECRET|AUTH_REQUIRED|requireProjectAccess|requireProjectOwner|unauthorized:chat|unauthorized:api)\b/;

type ActionExport = { body: string; name: string };

function exportedActions(file: string): ActionExport[] {
  const source = readFileSync(path.join(ROOT, file), "utf8");
  const matches = [
    ...source.matchAll(/export\s+async\s+function\s+([A-Za-z0-9_]+)/g),
  ];
  return matches.map((match, index) => {
    const start = match.index ?? 0;
    const end =
      index + 1 < matches.length
        ? (matches[index + 1].index ?? source.length)
        : source.length;
    return { body: source.slice(start, end), name: match[1] };
  });
}

describe("BUG-H03 — inventaire des Server Actions", () => {
  it("purgeInactiveTickets n'est plus exportée par les fichiers use server", () => {
    for (const file of [
      "app/(chat)/site/actions/support.ts",
      "apps/site/app/actions/support.ts",
    ]) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      expect(source, file).not.toContain(
        "export async function purgeInactiveTickets"
      );
    }
    // La route cron conserve son propre contrôle CRON_SECRET en temps constant.
    const cron = readFileSync(
      path.join(ROOT, "app/(chat)/api/site/cron/purge-support/route.ts"),
      "utf8"
    );
    expect(cron).toContain("CRON_SECRET");
    expect(cron).toContain("timingSafeCompare");
  });

  it("chaque action exportée porte un marqueur de garde", () => {
    const missing: string[] = [];
    for (const file of SERVER_ACTION_FILES) {
      for (const action of exportedActions(file)) {
        const key = `${file}::${action.name}`;
        if (PUBLIC_ACTIONS.has(key)) {
          continue;
        }
        if (!GUARD_MARKERS.test(action.body)) {
          missing.push(key);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("les fichiers inventoriés commencent bien par use server", () => {
    for (const file of SERVER_ACTION_FILES) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      expect(source.trimStart().startsWith('"use server";'), file).toBe(true);
    }
  });
});
