import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Verrous du quota de stories.
 *
 * Contrat vérifié directement sur le source du backend Vibe (`lib/vibe/server/api/backend/`),
 * comme `agents-quota-models.test.ts` le fait déjà pour `config.ts`.
 */

const RACINE = path.resolve(import.meta.dirname, "..", "..");

function source(chemin: string): string {
  return readFileSync(path.join(RACINE, chemin), "utf8");
}

const config = source("lib/vibe/server/api/backend/config.ts");
const stories = [
  source("lib/vibe/server/api/backend/stories/helpers.ts"),
  source("lib/vibe/server/api/backend/stories/routes.ts"),
].join("\n");

describe("Quota journalier des stories", () => {
  it("accorde 1 story au Free, 5 à Plus, 10 à Pro, et nil à Max", () => {
    const table = config.slice(
      config.indexOf("TIER_DAILY_STORY_LIMITS"),
      config.indexOf("getTierDailyStoryLimit")
    );
    expect(table).toContain("Free: 1");
    expect(table).toContain("Plus: 5");
    expect(table).toContain("Pro: 10");
    // `null` et non un grand nombre : Max n'a aucune vérification à effectuer.
    expect(table).toContain("Max: null");
    expect(config).toMatch(
      /TIER_DAILY_STORY_LIMITS: Record<Tier, number \| null>/
    );
  });

  it("ne code aucun plafond en dur dans le module", () => {
    // Le getter du backend est la seule source du nombre. Un `if (used >= 1)`
    // réapparaîtrait invisible pour les forfaits payants.
    expect(stories).toContain("getTierDailyStoryLimit(tier)");
    expect(stories).not.toMatch(/used\s*>=\s*\d/);
    expect(stories).not.toMatch(/limit\s*===?\s*\d/);
  });

  it("laisse getTierDailyStoryLimit à null (publication illimitée, compteur conservé)", () => {
    expect(config).toContain(
      "export function getTierDailyStoryLimit(_tier?: string | null): number | null"
    );
    expect(config).toContain("normalizeTier");
    expect(stories).toContain("limit,");
  });

  it("utilise un compteur dédié et non celui des images", () => {
    // Melanger les deux corromprait les deux quotas : une story n'est pas une
    // image generee par l'IA.
    expect(stories).toContain("vibe_story_usage_daily");
    expect(stories).not.toContain("daily_image_usage");
  });

  it("borne le jour en heure de Paris, jamais par CURRENT_DATE", () => {
    // CURRENT_DATE est UTC côté Postgres : le quota se renouvelerait à 1 h ou 2 h
    // du matin pour un francophone. La clé de jour est donc calculée dans le
    // module et passée explicitement à l'upsert.
    expect(stories).toContain("timeZone: STORY_TIME_ZONE");
    expect(stories).toContain('STORY_TIME_ZONE = "Europe/Paris"');
    expect(stories).toMatch(/\$\{dayKey\}::date/);
    expect(stories).not.toMatch(/usage_date\s*=\s*CURRENT_DATE/);
  });

  it("expose la réinitialisation à minuit heure de Paris et l'état d'usage", () => {
    expect(stories).toContain("resetsInMs: getMsUntilStoryReset()");
    expect(stories).toContain("timeZone: STORY_TIME_ZONE");
    expect(stories).toContain("used,");
  });
});
