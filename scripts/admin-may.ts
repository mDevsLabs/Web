import type * as readline from "node:readline/promises";
import { sql, waitEnter } from "./admin-shared.ts";
import { tui } from "./admin-tui.ts";

/**
 * Gestionnaire CLI des feature flags May (`bun admin may-flags`).
 *
 * Permet d'activer May pour un compte pilote (dogfooding), un forfait
 * (`plus` | `pro` | `max`) ou globalement, sans jamais lire le contenu d'un fil.
 */

export async function runMayFlagsManager(
  rl?: readline.Interface,
  args: string[] = []
): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS "MayFeatureFlag" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "scope" varchar(16) NOT NULL,
      "targetKey" text NOT NULL,
      "enabled" boolean NOT NULL DEFAULT true,
      "note" text,
      "updatedBy" text,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )
  `;

  if (args.length >= 2) {
    const [action, scope, targetKey] = args;
    if (
      (action === "enable" || action === "disable") &&
      (scope === "global" || scope === "tier" || scope === "user") &&
      targetKey
    ) {
      const cleanKey = targetKey.trim().toLowerCase();
      if (scope === "tier" && !["plus", "pro", "max"].includes(cleanKey)) {
        console.error(
          tui.err(
            "Seuls les forfaits plus, pro ou max sont autorisés (jamais free)."
          )
        );
        return;
      }
      const enabled = action === "enable";
      await sql`
        INSERT INTO "MayFeatureFlag" ("scope", "targetKey", "enabled", "updatedBy", "updatedAt")
        VALUES (${scope}, ${cleanKey}, ${enabled}, 'cli-admin', now())
        ON CONFLICT ("scope", "targetKey")
        DO UPDATE SET "enabled" = ${enabled}, "updatedBy" = 'cli-admin', "updatedAt" = now()
      `;
      console.log(
        tui.ok(
          `Flag May mis à jour : ${scope}:${cleanKey} = ${enabled ? "activé" : "désactivé"}`
        )
      );
      return;
    }
  }

  const rows = await sql<
    Array<{
      enabled: boolean;
      note: string | null;
      scope: string;
      targetKey: string;
      updatedAt: Date;
    }>
  >`
    SELECT "scope", "targetKey", "enabled", "note", "updatedAt"
    FROM "MayFeatureFlag"
    ORDER BY "scope" ASC, "targetKey" ASC
  `;

  console.log(
    `\n${tui.bold("Feature flags May (aucun contenu de fil exposé)")}`
  );
  if (rows.length === 0) {
    console.log(
      tui.dim(
        "  Aucun flag enregistré en base (variables MAY_ALLOWED_* utilisées)."
      )
    );
  } else {
    for (const row of rows) {
      const badge = row.enabled ? tui.ok("ACTIF") : tui.warn("INACTIF");
      console.log(
        `  - [${row.scope}] ${row.targetKey} : ${badge}${row.note ? ` (${row.note})` : ""}`
      );
    }
  }

  console.log(
    tui.dim(
      "\nUsage direct : bun admin may-flags enable|disable user|tier|global <cible>"
    )
  );

  if (rl) {
    await waitEnter(rl);
  }
}

/**
 * Supervision CLI de l'ordinateur cloud de May (`bun admin may-computer`).
 *
 * Confidentialité stricte : aucun contenu d'espace utilisateur, aucun fichier,
 * aucune commande brute n'est jamais lisible ou affiché ici.
 */
export async function runMayComputerManager(
  rl?: readline.Interface,
  args: string[] = []
): Promise<void> {
  if (args[0] === "resolve") {
    const resolved = await sql`
      UPDATE "MayComputerIncident"
      SET "status" = 'resolved', "resolvedAt" = now(), "resolvedBy" = 'cli-admin', "updatedAt" = now()
      WHERE "status" = 'open'
      RETURNING "id"
    `;
    console.log(
      tui.ok(`${resolved.length} incident(s) ordinateur marqué(s) résolu(s).`)
    );
    return;
  }

  const [wsStats, sessCount, queueCount, incidents] = await Promise.all([
    sql<Array<{ active_count: string; used_bytes: string; throttled: string }>>`
      SELECT
        COUNT(*) FILTER (WHERE "status" = 'active')::text AS active_count,
        COALESCE(SUM("usedBytes") FILTER (WHERE "status" = 'active'), 0)::text AS used_bytes,
        COUNT(*) FILTER (WHERE "abusePenaltyLevel" > 0)::text AS throttled
      FROM "MayComputerWorkspace"
    `.catch(() => [{ active_count: "0", throttled: "0", used_bytes: "0" }]),
    sql<Array<{ cnt: string }>>`
      SELECT COUNT(*)::text AS cnt
      FROM "MayComputerSession"
      WHERE "status" IN ('queued', 'starting', 'active')
    `.catch(() => [{ cnt: "0" }]),
    sql<Array<{ cnt: string }>>`
      SELECT COUNT(*)::text AS cnt
      FROM "MayComputerQueueEntry"
      WHERE "status" = 'waiting'
    `.catch(() => [{ cnt: "0" }]),
    sql<
      Array<{
        detectedAt: Date;
        id: string;
        kind: string;
        severity: string;
        status: string;
      }>
    >`
      SELECT "id", "kind", "severity", "status", "detectedAt"
      FROM "MayComputerIncident"
      ORDER BY "detectedAt" DESC
      LIMIT 15
    `.catch(() => []),
  ]);

  const stats = wsStats[0] ?? {
    active_count: "0",
    throttled: "0",
    used_bytes: "0",
  };
  const usedMb = (Number(stats.used_bytes) / (1024 * 1024)).toFixed(1);

  console.log(
    `\n${tui.bold("Ordinateur cloud de May — État VM Instabox (20 Go partagés)")}`
  );
  console.log(
    `  Clé Instabox configurée : ${process.env.INSTABOX_API_KEY?.trim() ? tui.ok("oui") : tui.warn("non")}`
  );
  console.log(
    `  Espaces actifs (base)   : ${stats.active_count} (${usedMb} Mo cumulés)`
  );
  console.log(`  Sessions actives/file   : ${sessCount[0]?.cnt ?? "0"}`);
  console.log(`  File d'attente          : ${queueCount[0]?.cnt ?? "0"}`);
  console.log(`  Comptes ralentis (abus) : ${stats.throttled}`);

  if (incidents.length === 0) {
    console.log(tui.dim("  Aucun incident enregistré."));
  } else {
    console.log("\n  Derniers incidents :");
    for (const inc of incidents) {
      const badge =
        inc.status === "open" ? tui.err("OUVERT") : tui.ok("RÉSOLU");
      console.log(
        `  - [${badge}] ${inc.kind} (${inc.severity}) · ${new Date(inc.detectedAt).toISOString()}`
      );
    }
  }

  console.log(tui.dim("\nUsage direct : bun admin may-computer [resolve]"));

  if (rl) {
    await waitEnter(rl);
  }
}
