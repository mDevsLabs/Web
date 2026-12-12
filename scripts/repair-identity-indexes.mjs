#!/usr/bin/env node
/**
 * Script autonome et idempotent de réparation des index avalés
 * (migrations 0113 et 0096).
 *
 * POURQUOI CE SCRIPT EXISTE
 *
 * Les migrations `0113_users_identity_unique.sql` et `0096_neon_cu_indexes.sql`
 * tolèrent respectivement `unique_violation` et `OTHERS` pour ne pas bloquer
 * un déploiement existant ; le watermark Drizzle avance donc même si ces index
 * n'ont pas pu être créés. Ce script inspecte la base cible, rapporte les
 * doublons d'identité normalisés (`lower(email)`, `lower(username)`) et
 * permet, après déduplication guidée explicite, de recréer les index uniques
 * et les index CU manquants sans modifier 0113 ni `_journal.json`.
 *
 * Usage :
 *   node scripts/repair-identity-indexes.mjs                  # mode dry-run (lecture seule)
 *   node scripts/repair-identity-indexes.mjs --apply          # crée les index manquants sans toucher aux lignes
 *   node scripts/repair-identity-indexes.mjs --apply --dedupe # déduplique les comptes puis crée les index
 *   node scripts/repair-identity-indexes.mjs [fichier-env] [--apply] [--dedupe]
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { resolveWorkingSchema } from "../lib/db/working-schema.ts";
import { warnOnInsecureEnvFiles } from "../lib/security/env-permissions.ts";

function quoteIdent(identifier) {
  return `"${String(identifier).replaceAll('"', '""')}"`;
}

function sanitizeIdForSuffix(rawId) {
  const cleaned = String(rawId ?? "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/g, "")
    .slice(0, 12);
  return cleaned || "row";
}

/**
 * Construit un e-mail de remplacement unique déterministe pour dédupliquer
 * une ligne secondaire sans effacer le compte ni perdre l'adresse d'origine.
 */
export function buildDeduplicatedEmail(email, rowId, takenLowerEmails) {
  const trimmed = String(email ?? "").trim();
  const atIndex = trimmed.lastIndexOf("@");
  const suffixBase = sanitizeIdForSuffix(rowId);

  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const tag =
      attempt === 0 ? `dup-${suffixBase}` : `dup-${suffixBase}-${attempt}`;
    const candidate =
      atIndex > 0
        ? `${trimmed.slice(0, atIndex)}+${tag}${trimmed.slice(atIndex)}`
        : `${trimmed}.${tag}@dedup.local`;
    const normalized = candidate.toLowerCase();
    if (!takenLowerEmails.has(normalized)) {
      takenLowerEmails.add(normalized);
      return candidate;
    }
  }
  throw new Error(
    `Impossible de générer un e-mail unique pour la ligne ${rowId}.`
  );
}

/**
 * Construit un pseudonyme unique valide (`^(?=.*[a-z_])[a-z0-9_]{2,30}$`)
 * pour dédupliquer une ligne secondaire sans collision ni pseudonyme numérique.
 */
export function buildDeduplicatedUsername(
  username,
  rowId,
  takenLowerUsernames
) {
  const normalizedBase = String(username ?? "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9_]/g, "_");
  const suffixBase = sanitizeIdForSuffix(rowId);

  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const suffix =
      attempt === 0 ? `_dup_${suffixBase}` : `_dup_${suffixBase}_${attempt}`;
    const maxPrefixLen = Math.max(1, 30 - suffix.length);
    let prefix = normalizedBase.slice(0, maxPrefixLen).replace(/^_+/, "");
    if (!prefix || /^[0-9]+$/.test(prefix)) {
      prefix = "u";
    }
    const candidate = `${prefix}${suffix}`.slice(0, 30);
    if (!takenLowerUsernames.has(candidate)) {
      takenLowerUsernames.add(candidate);
      return candidate;
    }
  }
  throw new Error(
    `Impossible de générer un pseudonyme unique pour la ligne ${rowId}.`
  );
}

async function listSchemaTables(sql, schema) {
  const rows = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = ${schema}
  `;
  return new Set(rows.map((r) => r.table_name));
}

async function listSchemaColumns(sql, schema, table) {
  const rows = await sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = ${schema}
      AND table_name = ${table}
  `;
  return new Set(rows.map((r) => r.column_name));
}

async function listSchemaIndexes(sql, schema) {
  const rows = await sql`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = ${schema}
  `;
  return new Set(rows.map((r) => r.indexname));
}

async function findNormalizedDuplicates(sql, schema, columnName, hasCreatedAt) {
  const qSchema = quoteIdent(schema);
  const qCol = quoteIdent(columnName);
  const orderExpr = hasCreatedAt
    ? "created_at ASC NULLS LAST, id ASC"
    : "id ASC";

  const dupGroups = await sql.unsafe(`
    SELECT lower(${qCol}) AS normalized_value, COUNT(*)::int AS total
    FROM ${qSchema}."users"
    WHERE ${qCol} IS NOT NULL
    GROUP BY lower(${qCol})
    HAVING COUNT(*) > 1
    ORDER BY total DESC, normalized_value ASC
  `);

  const details = [];
  for (const group of dupGroups) {
    const rows = await sql.unsafe(
      `
        SELECT id::text AS id, ${qCol} AS raw_value
        FROM ${qSchema}."users"
        WHERE lower(${qCol}) = $1
        ORDER BY ${orderExpr}
      `,
      [group.normalized_value]
    );
    details.push({
      normalizedValue: group.normalized_value,
      rows: rows.map((r) => ({ id: r.id, rawValue: r.raw_value })),
    });
  }
  return details;
}

/**
 * Inspecte et (en mode `--apply`) répare les index d'identité (0113) et les
 * index CU-hours (0096) sur le schéma porteur résolu.
 */
export async function repairIdentityAndCuIndexes(sql, options = {}) {
  const apply = Boolean(options.apply);
  const dedupe = Boolean(options.dedupe);
  const log = options.log ?? ((msg) => console.log(msg));
  const warn = options.warn ?? ((msg) => console.warn(msg));

  const schema = options.schema || (await resolveWorkingSchema(sql));
  const qSchema = quoteIdent(schema);

  log(
    `[repair-indexes] Schéma porteur : ${schema} · mode : ${
      apply ? (dedupe ? "APPLY + DEDUPE" : "APPLY") : "DRY-RUN"
    }`
  );

  // S'assurer que le search_path vise le schéma porteur.
  await sql`SELECT set_config('search_path', ${`${qSchema}, public`}, false)`;

  const tables = await listSchemaTables(sql, schema);
  const existingIndexes = await listSchemaIndexes(sql, schema);

  const report = {
    schema,
    apply,
    dedupe,
    emailDuplicates: [],
    usernameDuplicates: [],
    dedupedRows: [],
    createdIndexes: [],
    skippedIndexes: [],
    missingIndexesBefore: [],
    missingIndexesAfter: [],
    unblocked: true,
  };

  if (tables.has("users")) {
    const userCols = await listSchemaColumns(sql, schema, "users");
    const hasCreatedAt = userCols.has("created_at");

    if (userCols.has("email")) {
      report.emailDuplicates = await findNormalizedDuplicates(
        sql,
        schema,
        "email",
        hasCreatedAt
      );
    }
    if (userCols.has("username")) {
      report.usernameDuplicates = await findNormalizedDuplicates(
        sql,
        schema,
        "username",
        hasCreatedAt
      );
    }

    if (report.emailDuplicates.length > 0) {
      log(
        `[repair-indexes] ${report.emailDuplicates.length} groupe(s) d'e-mails dupliqués (insensible à la casse) :`
      );
      for (const group of report.emailDuplicates) {
        log(
          `  - "${group.normalizedValue}" : ids=[${group.rows.map((r) => r.id).join(", ")}] (conservé prioritaire : ${group.rows[0]?.id})`
        );
      }
    }

    if (report.usernameDuplicates.length > 0) {
      log(
        `[repair-indexes] ${report.usernameDuplicates.length} groupe(s) de pseudonymes dupliqués (insensible à la casse) :`
      );
      for (const group of report.usernameDuplicates) {
        log(
          `  - "${group.normalizedValue}" : ids=[${group.rows.map((r) => r.id).join(", ")}] (conservé prioritaire : ${group.rows[0]?.id})`
        );
      }
    }

    if (
      apply &&
      dedupe &&
      (report.emailDuplicates.length > 0 ||
        report.usernameDuplicates.length > 0)
    ) {
      await sql.begin(async (tx) => {
        if (report.emailDuplicates.length > 0) {
          const allEmails = await tx.unsafe(
            `SELECT lower(email) AS val FROM ${qSchema}."users" WHERE email IS NOT NULL`
          );
          const takenEmails = new Set(allEmails.map((r) => r.val));
          for (const group of report.emailDuplicates) {
            for (const loser of group.rows.slice(1)) {
              const replacement = buildDeduplicatedEmail(
                loser.rawValue,
                loser.id,
                takenEmails
              );
              await tx.unsafe(
                `UPDATE ${qSchema}."users" SET email = $1 WHERE id::text = $2`,
                [replacement, loser.id]
              );
              report.dedupedRows.push({
                column: "email",
                id: loser.id,
                from: loser.rawValue,
                to: replacement,
              });
              log(
                `[repair-indexes] Déduplication users.email id=${loser.id} : "${loser.rawValue}" -> "${replacement}"`
              );
            }
          }
        }

        if (report.usernameDuplicates.length > 0) {
          const allUsernames = await tx.unsafe(
            `SELECT lower(username) AS val FROM ${qSchema}."users" WHERE username IS NOT NULL`
          );
          const takenUsernames = new Set(allUsernames.map((r) => r.val));
          for (const group of report.usernameDuplicates) {
            for (const loser of group.rows.slice(1)) {
              const replacement = buildDeduplicatedUsername(
                loser.rawValue,
                loser.id,
                takenUsernames
              );
              await tx.unsafe(
                `UPDATE ${qSchema}."users" SET username = $1 WHERE id::text = $2`,
                [replacement, loser.id]
              );
              report.dedupedRows.push({
                column: "username",
                id: loser.id,
                from: loser.rawValue,
                to: replacement,
              });
              log(
                `[repair-indexes] Déduplication users.username id=${loser.id} : "${loser.rawValue}" -> "${replacement}"`
              );
            }
          }
        }
      });
    }
  } else {
    warn(
      `[repair-indexes] Table ${schema}.users absente : index 0113 ignorés.`
    );
  }

  // Définition des index 0113 et 0096 applicables selon les tables présentes.
  const specs = [];
  if (tables.has("users")) {
    specs.push({
      name: "uq_users_email_lower",
      blockedByDuplicates: !dedupe && report.emailDuplicates.length > 0,
      ddl: `CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_email_lower" ON ${qSchema}."users" (lower(email))`,
    });
    specs.push({
      name: "uq_users_username_lower",
      blockedByDuplicates: !dedupe && report.usernameDuplicates.length > 0,
      ddl: `CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_username_lower" ON ${qSchema}."users" (lower(username))`,
    });
  }
  if (tables.has("WakiesNotification")) {
    specs.push({
      name: "WakiesNotification_createdAt_idx",
      blockedByDuplicates: false,
      ddl: `CREATE INDEX IF NOT EXISTS "WakiesNotification_createdAt_idx" ON ${qSchema}."WakiesNotification" ("createdAt")`,
    });
  }
  if (tables.has("WakiesMessage")) {
    specs.push({
      name: "WakiesMessage_parts_trgm_idx",
      requiresTrgm: true,
      blockedByDuplicates: false,
      buildDdl: (opClass) =>
        `CREATE INDEX IF NOT EXISTS "WakiesMessage_parts_trgm_idx" ON ${qSchema}."WakiesMessage" USING gin ((parts::text) ${opClass})`,
    });
  }
  if (tables.has("Message_v2")) {
    specs.push({
      name: "Message_v2_parts_trgm_idx",
      requiresTrgm: true,
      blockedByDuplicates: false,
      buildDdl: (opClass) =>
        `CREATE INDEX IF NOT EXISTS "Message_v2_parts_trgm_idx" ON ${qSchema}."Message_v2" USING gin ((parts::text) ${opClass})`,
    });
  }

  for (const spec of specs) {
    if (!existingIndexes.has(spec.name)) {
      report.missingIndexesBefore.push(spec.name);
    }
  }

  if (apply) {
    const needsTrgm = specs.some(
      (s) => s.requiresTrgm && !existingIndexes.has(s.name)
    );
    let trgmOpClass = null;
    if (needsTrgm) {
      try {
        try {
          await sql.unsafe(
            "CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public"
          );
        } catch {
          await sql.unsafe("CREATE EXTENSION IF NOT EXISTS pg_trgm");
        }
        log("[repair-indexes] Extension pg_trgm vérifiée/activée.");
      } catch (error) {
        warn(
          `[repair-indexes] Extension pg_trgm indisponible : ${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
      const [opRow] = await sql`
        SELECT n.nspname AS schema
        FROM pg_opclass oc
        JOIN pg_namespace n ON n.oid = oc.opcnamespace
        WHERE oc.opcname = 'gin_trgm_ops'
        LIMIT 1
      `;
      if (opRow?.schema) {
        trgmOpClass = `${quoteIdent(opRow.schema)}.gin_trgm_ops`;
      }
    }

    for (const spec of specs) {
      if (existingIndexes.has(spec.name)) {
        report.skippedIndexes.push(spec.name);
        log(`[repair-indexes] Index déjà présent (inchangé) : ${spec.name}`);
        continue;
      }
      if (spec.blockedByDuplicates) {
        report.unblocked = false;
        report.missingIndexesAfter.push(spec.name);
        warn(
          `[repair-indexes] Index ${spec.name} non créé : des doublons subsistent. Relancez avec --apply --dedupe ou fusionnez les comptes listés ci-dessus.`
        );
        continue;
      }
      if (spec.requiresTrgm && !trgmOpClass) {
        report.skippedIndexes.push(spec.name);
        warn(
          `[repair-indexes] Index ${spec.name} ignoré : classe d'opérateur gin_trgm_ops introuvable.`
        );
        continue;
      }
      const ddl = spec.buildDdl ? spec.buildDdl(trgmOpClass) : spec.ddl;
      await sql.unsafe(ddl);
      report.createdIndexes.push(spec.name);
      log(`[repair-indexes] Index créé : ${spec.name}`);
    }
  } else {
    for (const spec of specs) {
      if (existingIndexes.has(spec.name)) {
        log(`[repair-indexes] [DRY-RUN] Index déjà présent : ${spec.name}`);
      } else {
        log(`[repair-indexes] [DRY-RUN] Index manquant à créer : ${spec.name}`);
      }
    }
    report.missingIndexesAfter = [...report.missingIndexesBefore];
  }

  return report;
}

function resolveDatabaseUrl(argEnvFiles) {
  let databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  databaseUrl = databaseUrl
    .trim()
    .replace(/^("')+/, "")
    .replace(/(["'])+$/, "")
    .trim();
  if (databaseUrl) return databaseUrl;

  const envFiles =
    argEnvFiles.length > 0 ? argEnvFiles : [".env.local", ".env"];
  for (const file of envFiles) {
    if (!existsSync(file)) continue;
    const content = readFileSync(file, "utf8");
    const match = content.match(
      /(?:DATABASE_URL|POSTGRES_URL)\s*=\s*"?([^"\n]+)"?/
    );
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return "";
}

async function main() {
  const args = process.argv.slice(2);
  let apply = false;
  let dedupe = false;
  let schemaOverride = "";
  const envFiles = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--apply") {
      apply = true;
    } else if (arg === "--dedupe") {
      dedupe = true;
    } else if (arg === "--schema" && args[i + 1]) {
      schemaOverride = args[i + 1];
      i += 1;
    } else if (!arg.startsWith("-")) {
      envFiles.push(arg);
    }
  }

  if (dedupe && !apply) {
    console.error(
      "::error::--dedupe exige explicitement --apply (aucune écriture en dry-run)."
    );
    process.exit(1);
  }

  warnOnInsecureEnvFiles(process.cwd());
  const databaseUrl = resolveDatabaseUrl(envFiles);
  if (!databaseUrl) {
    console.error(
      "::error::DATABASE_URL/POSTGRES_URL introuvable (environnement ni fichiers env)."
    );
    process.exit(1);
  }

  const sql = postgres(databaseUrl, { max: 1, prepare: false });
  try {
    const report = await repairIdentityAndCuIndexes(sql, {
      apply,
      dedupe,
      schema: schemaOverride || undefined,
    });
    if (
      !apply &&
      (report.missingIndexesBefore.length > 0 ||
        report.emailDuplicates.length > 0 ||
        report.usernameDuplicates.length > 0)
    ) {
      console.log(
        "[repair-indexes] [DRY-RUN] Aucune modification appliquée. Relancez avec --apply" +
          (report.emailDuplicates.length > 0 ||
          report.usernameDuplicates.length > 0
            ? " --dedupe"
            : "") +
          " pour réparer."
      );
    } else if (apply && !report.unblocked) {
      process.exitCode = 1;
    } else {
      console.log("[repair-indexes] Terminé.");
    }
  } finally {
    await sql.end();
  }
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  pathToFileURL(realpathSync(path.resolve(process.argv[1]))).href ===
    import.meta.url;

if (isEntrypoint) {
  main().catch((error) => {
    console.error(
      `::error::Échec de réparation des index : ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    process.exit(1);
  });
}
