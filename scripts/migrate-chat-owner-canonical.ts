/**
 * Migration canonique des colonnes propriétaires.
 *
 * Plusieurs tables historiques stockent dans `user_id`/`"userId"` tantôt
 * `users.id`, tantôt l'e-mail, tantôt le pseudonyme. Ce script **vérifie** cet
 * état (mode par défaut) puis, avec `--apply`, réécrit les valeurs héritées vers
 * l'ID canonique.
 *
 * Garde-fous :
 * - une valeur n'est réécrite que si elle correspond à **un seul** compte
 *   (e-mail ou pseudonyme, insensible à la casse) ;
 * - une valeur ambiguë est signalée et laissée intacte ;
 * - `user_quota_boosts.user_id = 'all'` est une cible globale, jamais touchée.
 *
 * Usage :
 *   pnpm exec tsx scripts/migrate-chat-owner-canonical.ts          # audit
 *   pnpm exec tsx scripts/migrate-chat-owner-canonical.ts --apply  # migration
 */

import { c, sql } from "./admin-shared";

type OwnerColumn = { column: string; table: string };

const OWNER_COLUMNS: OwnerColumn[] = [
  { column: "userId", table: "Chat" },
  { column: "userId", table: "Project" },
  { column: "userId", table: "ProjectMember" },
  { column: "userId", table: "Page" },
  { column: "user_id", table: "cloud_files" },
  { column: "user_id", table: "cloud_storage_usage" },
  { column: "user_id", table: "weekly_usage" },
  { column: "user_id", table: "weekly_speech_usage" },
  { column: "user_id", table: "mprojects_api_keys" },
  { column: "user_id", table: "user_quota_boosts" },
];

const apply = process.argv.includes("--apply");

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function main() {
  const users = (await sql`
    SELECT id::text AS id, email, username FROM users
  `) as Array<{ email: string | null; id: string; username: string | null }>;

  const byEmail = new Map<string, Set<string>>();
  const byUsername = new Map<string, Set<string>>();
  const canonicalIds = new Set(users.map((u) => u.id));

  const add = (
    map: Map<string, Set<string>>,
    key: string | null,
    id: string
  ) => {
    if (!key) return;
    const normalized = key.trim().toLowerCase();
    if (!normalized) return;
    const bucket = map.get(normalized) ?? new Set<string>();
    bucket.add(id);
    map.set(normalized, bucket);
  };
  for (const user of users) {
    add(byEmail, user.email, user.id);
    add(byUsername, user.username, user.id);
  }

  const resolve = (value: string): string | null => {
    const normalized = value.trim().toLowerCase();
    const candidates = new Set<string>([
      ...(byEmail.get(normalized) ?? []),
      ...(byUsername.get(normalized) ?? []),
    ]);
    return candidates.size === 1 ? [...candidates][0] : null;
  };

  // 1. Pseudonymes purement numériques : à renommer avant tout durcissement.
  const numeric = (await sql`
    SELECT id::text AS id, username, email
    FROM users
    WHERE username ~ '^[0-9]+$'
    ORDER BY id
  `) as Array<{ email: string | null; id: string; username: string }>;

  // 2. Doublons insensibles à la casse : l'invariant UNIQUE n'est pas encore posé.
  const duplicateEmails = (await sql`
    SELECT lower(email) AS value, COUNT(*)::int AS count
    FROM users
    WHERE email IS NOT NULL
    GROUP BY lower(email)
    HAVING COUNT(*) > 1
  `) as Array<{ count: number; value: string }>;
  const duplicateUsernames = (await sql`
    SELECT lower(username) AS value, COUNT(*)::int AS count
    FROM users
    WHERE username IS NOT NULL
    GROUP BY lower(username)
    HAVING COUNT(*) > 1
  `) as Array<{ count: number; value: string }>;

  console.log(`\n${c.bold}Audit d'identité canonique${c.reset}`);
  console.log(`Comptes : ${users.length}`);
  console.log(`Pseudonymes numériques : ${numeric.length}`);
  if (numeric.length > 0) {
    for (const user of numeric.slice(0, 20)) {
      console.log(
        `  ${c.yellow}${user.username}${c.reset} — id ${user.id} (${user.email ?? "sans e-mail"})`
      );
    }
    if (numeric.length > 20) {
      console.log(`  … et ${numeric.length - 20} autre(s).`);
    }
  }
  console.log(`Doublons e-mail (casse ignorée) : ${duplicateEmails.length}`);
  for (const row of duplicateEmails) {
    console.log(`  ${c.red}${row.value}${c.reset} × ${row.count}`);
  }
  console.log(
    `Doublons pseudonyme (casse ignorée) : ${duplicateUsernames.length}`
  );
  for (const row of duplicateUsernames) {
    console.log(`  ${c.red}${row.value}${c.reset} × ${row.count}`);
  }

  let totalLegacy = 0;
  let totalUpdated = 0;
  let totalAmbiguous = 0;

  for (const { column, table } of OWNER_COLUMNS) {
    let values: Array<{ owner: string | null }> = [];
    try {
      values = (await sql.query(
        `SELECT DISTINCT ${quoteIdent(column)}::text AS owner
         FROM ${quoteIdent(table)}
         WHERE ${quoteIdent(column)} IS NOT NULL
           AND ${quoteIdent(column)}::text <> 'all'`
      )) as Array<{ owner: string | null }>;
    } catch {
      // Table ou colonne absente de cet environnement : rien à migrer.
      continue;
    }

    const legacyValues = values
      .map((row) => row.owner)
      .filter((value): value is string => Boolean(value));

    if (legacyValues.length === 0) continue;
    totalLegacy += legacyValues.length;

    for (const value of legacyValues) {
      const canonicalId = resolve(value);

      // La valeur est déjà un ID canonique. Si elle correspond AUSSI au
      // pseudonyme ou à l'e-mail d'un autre compte, c'est exactement la
      // collision « ID 42 / pseudonyme 42 » : ne rien réécrire, signaler.
      if (canonicalIds.has(value)) {
        if (canonicalId && canonicalId !== value) {
          totalAmbiguous++;
          console.log(
            `  ${c.red}collision${c.reset} ${table}.${column} = ${value} ` +
              `(ID canonique ET identité du compte ${canonicalId})`
          );
        }
        continue;
      }

      if (!canonicalId) {
        totalAmbiguous++;
        console.log(
          `  ${c.yellow}ambigu${c.reset} ${table}.${column} = ${value}`
        );
        continue;
      }
      console.log(
        `${apply ? "→" : "·"} ${table}.${column} : ${value} → ${canonicalId}`
      );
      if (apply) {
        await sql.query(
          `UPDATE ${quoteIdent(table)}
           SET ${quoteIdent(column)} = $1::text
           WHERE ${quoteIdent(column)}::text = $2::text
             AND ${quoteIdent(column)}::text <> 'all'`,
          [canonicalId, value]
        );
        totalUpdated++;
      }
    }
  }

  console.log(
    `\n${c.bold}Résultat${c.reset} : ${totalLegacy} valeur(s) héritée(s), ` +
      `${totalUpdated} réécrite(s), ${totalAmbiguous} ambiguë(s).`
  );
  if (!apply && totalLegacy > 0) {
    console.log(
      `${c.yellow}Relancer avec --apply après avoir vérifié l'audit.${c.reset}\n`
    );
  }
}

main().catch((error) => {
  console.error(`${c.red}Échec de la migration canonique :${c.reset}`, error);
  process.exit(1);
});
