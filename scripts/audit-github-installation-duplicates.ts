#!/usr/bin/env tsx
/**
 * Audit en LECTURE SEULE des installations GitHub App partagées entre plusieurs
 * comptes actifs dans `IntegrationConnection` (R-01d).
 *
 * Ce script n'effectue AUCUNE écriture, mise à jour ou révocation : il produit
 * un rapport anonymisé par compte et une proposition de révocation (conserver
 * le propriétaire actif le plus ancien, révoquer les autres) en attente de
 * validation humaine explicite avant d'appliquer la migration 0153.
 *
 * Usage :
 *   pnpm exec tsx scripts/audit-github-installation-duplicates.ts [--json]
 */

import { createHash } from "node:crypto";
import postgres from "postgres";

export type DuplicateInstallationRow = {
  accountLabel: string | null;
  connectionId: string;
  createdAt: Date | string;
  installationId: string;
  userId: string;
};

export type AnonymizedDuplicateReport = {
  duplicateInstallationCount: number;
  generatedAt: string;
  installations: Array<{
    activeConnections: Array<{
      accountHash: string;
      accountLabel: string | null;
      connectionId: string;
      createdAt: string;
      proposedAction: "keep_oldest" | "revoke_pending_approval";
    }>;
    distinctUserCount: number;
    installationId: string;
  }>;
  proposedRevocationCount: number;
};

/** Pseudonymise de façon déterministe un userId sans exposer d'identifiant brut. */
export function anonymizeAccountId(userId: string): string {
  const digest = createHash("sha256")
    .update(`mai-gh-audit-v1:${userId}`)
    .digest("hex")
    .slice(0, 12);
  return `acct_${digest}`;
}

/**
 * Regroupe les lignes actives partageant un même `installationId` entre
 * plusieurs comptes distincts et construit la proposition de révocation.
 */
export function buildDuplicateInstallationReport(
  rows: readonly DuplicateInstallationRow[],
  now: Date = new Date()
): AnonymizedDuplicateReport {
  const byInstallation = new Map<string, DuplicateInstallationRow[]>();
  for (const row of rows) {
    const id = row.installationId.trim();
    if (!id) continue;
    const list = byInstallation.get(id) ?? [];
    list.push(row);
    byInstallation.set(id, list);
  }

  const installations: AnonymizedDuplicateReport["installations"] = [];
  let proposedRevocationCount = 0;

  for (const [installationId, entries] of byInstallation.entries()) {
    const distinctUsers = new Set(entries.map((entry) => entry.userId));
    if (distinctUsers.size <= 1) {
      continue;
    }
    const sorted = [...entries].sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const keeperUserId = sorted[0]?.userId;
    const activeConnections = sorted.map((entry, index) => {
      const keep = index === 0 || entry.userId === keeperUserId;
      if (!keep) {
        proposedRevocationCount += 1;
      }
      return {
        accountHash: anonymizeAccountId(entry.userId),
        accountLabel: entry.accountLabel ?? null,
        connectionId: entry.connectionId,
        createdAt: new Date(entry.createdAt).toISOString(),
        proposedAction: keep
          ? ("keep_oldest" as const)
          : ("revoke_pending_approval" as const),
      };
    });

    installations.push({
      activeConnections,
      distinctUserCount: distinctUsers.size,
      installationId,
    });
  }

  return {
    duplicateInstallationCount: installations.length,
    generatedAt: now.toISOString(),
    installations,
    proposedRevocationCount,
  };
}

async function main() {
  const dbUrl =
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim();
  if (!dbUrl) {
    console.error(
      "Erreur : définissez DATABASE_URL ou POSTGRES_URL (lecture seule)."
    );
    process.exit(1);
  }

  const asJson = process.argv.includes("--json");
  const sql = postgres(dbUrl, { max: 1, prepare: false });

  try {
    const rows = await sql<DuplicateInstallationRow[]>`
      SELECT
        ic."id"::text AS "connectionId",
        ic."installationId" AS "installationId",
        ic."userId" AS "userId",
        ic."accountLabel" AS "accountLabel",
        ic."createdAt" AS "createdAt"
      FROM "IntegrationConnection" ic
      WHERE ic."provider" = 'github'
        AND ic."installationId" IS NOT NULL
        AND ic."revokedAt" IS NULL
        AND ic."installationId" IN (
          SELECT "installationId"
          FROM "IntegrationConnection"
          WHERE "provider" = 'github'
            AND "installationId" IS NOT NULL
            AND "revokedAt" IS NULL
          GROUP BY "installationId"
          HAVING COUNT(DISTINCT "userId") > 1
        )
      ORDER BY ic."installationId" ASC, ic."createdAt" ASC
    `;

    const report = buildDuplicateInstallationReport(rows);

    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    console.log(
      `=== Audit liaisons GitHub App croisées (${report.generatedAt}) ===`
    );
    console.log(
      `Installations en doublon actif : ${report.duplicateInstallationCount}`
    );
    console.log(
      `Révocations proposées (en attente de validation humaine) : ${report.proposedRevocationCount}`
    );
    if (report.installations.length === 0) {
      console.log(
        "Aucun doublon actif détecté. La migration 0153 peut être appliquée."
      );
      return;
    }
    for (const inst of report.installations) {
      console.log(
        `\n- Installation #${inst.installationId} (${inst.distinctUserCount} comptes actifs) :`
      );
      for (const conn of inst.activeConnections) {
        const actionLabel =
          conn.proposedAction === "keep_oldest"
            ? "CONSERVER (plus ancien)"
            : "PROPOSER RÉVOCATION";
        console.log(
          `  • ${conn.accountHash} | conn=${conn.connectionId} | créé=${conn.createdAt} | ${actionLabel}`
        );
      }
    }
    console.log(
      "\nAucune donnée n'a été modifiée. Validez explicitement chaque révocation avant d'appliquer 0153."
    );
  } finally {
    await sql.end();
  }
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  process.argv[1].endsWith("audit-github-installation-duplicates.ts");

if (isDirectExecution) {
  main().catch((error) => {
    console.error(
      "Échec audit liaisons GitHub App :",
      error instanceof Error ? error.message : String(error)
    );
    process.exit(1);
  });
}
