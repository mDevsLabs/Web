import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Garde-fou du journal Drizzle (`lib/db/migrations/meta/_journal.json`).
 *
 * Un fichier `.sql` absent du journal est un no-op silencieux au déploiement
 * (`AGENTS.md` §6.1). Seule exception historique : `0014_notifications_and_memory.sql`,
 * volontairement non journalisé (voir `lib/db/migrate.ts`) afin que sa contrainte
 * `Notification_type_check` à 7 types ne rétrécisse pas la contrainte à 12 types
 * posée par la réparation préalable.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const MIGRATIONS_DIR = path.join(ROOT, "lib/db/migrations");
const JOURNAL_PATH = path.join(MIGRATIONS_DIR, "meta/_journal.json");

const ALLOWED_ORPHAN_SQL_FILES = new Set(["0014_notifications_and_memory.sql"]);

type JournalEntry = {
  breakpoints?: boolean;
  idx: number;
  tag: string;
  version?: string;
  when: number;
};

type Journal = {
  dialect: string;
  entries: JournalEntry[];
  version: string;
};

function loadState() {
  const journal = JSON.parse(readFileSync(JOURNAL_PATH, "utf8")) as Journal;
  const sqlFiles = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  return { journal, sqlFiles };
}

describe("Journal des migrations Drizzle", () => {
  it("journalise tous les fichiers .sql sauf l'orphelin assumé 0014", () => {
    const { journal, sqlFiles } = loadState();
    const journalFiles = new Set(journal.entries.map((e) => `${e.tag}.sql`));

    const orphans = sqlFiles.filter((file) => !journalFiles.has(file));
    expect(orphans.sort()).toEqual([...ALLOWED_ORPHAN_SQL_FILES].sort());

    // Vérifie aussi que l'allowlist ne conserve aucune entrée obsolète.
    for (const allowed of ALLOWED_ORPHAN_SQL_FILES) {
      expect(sqlFiles).toContain(allowed);
    }
  });

  it("ne contient aucune entrée pointant vers un fichier .sql manquant", () => {
    const { journal, sqlFiles } = loadState();
    const sqlSet = new Set(sqlFiles);

    const missing = journal.entries
      .filter((entry) => !sqlSet.has(`${entry.tag}.sql`))
      .map((entry) => entry.tag);
    expect(missing).toEqual([]);
  });

  it("n'a aucun doublon de tag, d'idx ni de préfixe numérique à 4 chiffres", () => {
    const { journal, sqlFiles } = loadState();

    const tags = journal.entries.map((e) => e.tag);
    expect(new Set(tags).size).toBe(tags.length);

    const indices = journal.entries.map((e) => e.idx);
    expect(new Set(indices).size).toBe(indices.length);

    const seenPrefixes = new Map<string, string[]>();
    for (const file of sqlFiles) {
      const match = /^(\d{4})_/.exec(file);
      expect(match, `préfixe 4 chiffres attendu pour ${file}`).not.toBeNull();
      const prefix = match?.[1] ?? "";
      seenPrefixes.set(prefix, [...(seenPrefixes.get(prefix) ?? []), file]);
    }
    const duplicates = [...seenPrefixes.entries()].filter(
      ([, files]) => files.length > 1
    );
    expect(duplicates).toEqual([]);
  });

  it("maintient idx contigu (0..n-1) et when strictement croissant", () => {
    const { journal } = loadState();
    expect(journal.entries.length).toBeGreaterThan(0);

    for (let i = 0; i < journal.entries.length; i += 1) {
      const current = journal.entries[i];
      expect(current.idx, `idx attendu à la position ${i}`).toBe(i);
      if (i > 0) {
        const previous = journal.entries[i - 1];
        expect(
          current.when,
          `when non strictement croissant entre ${previous.tag} (${previous.when}) et ${current.tag} (${current.when})`
        ).toBeGreaterThan(previous.when);
      }
    }
  });
});
