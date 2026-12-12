// Les catégories dédiées de mAI Search (GitHub et Sciences/arXiv).
//
// Ce module est client-safe : il porte le vocabulaire, les types de résultats
// et les schémas de filtres partagés par la route, l'interface et les outils
// d'IA. Les appels réseau vivent dans `github.ts` et `arxiv.ts`, qui sont
// `server-only`.
//
// `arxiv` est le nom TECHNIQUE de la source : le libellé utilisateur est
// « Sciences ». Les deux ne doivent pas être confondus dans l'interface, mais
// le second n'a pas sa place dans les URL ni dans les préférences.

import { z } from "zod";

export const DEDICATED_SEARCH_TABS = {
  arxiv: { label: "Sciences", provider: "arXiv" },
  github: { label: "GitHub", provider: "GitHub" },
} as const;

export type DedicatedSearchSourceKey = keyof typeof DEDICATED_SEARCH_TABS;

export function isDedicatedSearchSource(
  source: string
): source is DedicatedSearchSourceKey {
  return source === "github" || source === "arxiv";
}

/**
 * Les sources de l'onglet « Tout ».
 *
 * GitHub et Sciences ont leurs propres onglets : les mêler au web rendrait le
 * premier onglet illisible, et surtout ferait passer une prépublication pour
 * une page web ordinaire. La synthèse, elle, peut les citer : elle reçoit les
 * tableaux dédiés séparément.
 */
export function sourcesForAllTab<T extends string>(sources: readonly T[]): T[] {
  return sources.filter((source) => !isDedicatedSearchSource(source));
}

/**
 * Un résultat d'une catégorie dédiée.
 *
 * La forme est volontairement autonome : elle ne réutilise pas `SearchWebHit`
 * parce que les métadonnées utiles ne sont pas les mêmes (étoiles et langage
 * pour GitHub, auteurs et catégories pour arXiv). L'interface et la synthèse
 * savent lire les deux formes.
 */
export type SearchDedicatedHit = {
  /** Auteurs arXiv (les douze premiers au plus). */
  authors?: string[];
  /** Catégories arXiv (`cs.AI`, `math.CO`…). */
  categories?: string[];
  /** Ligne de métadonnées déjà formatée pour l'affichage. */
  favicon_url?: string;
  /** Identifiant stable dans la source. */
  id: string;
  /** Nature GitHub ; absente pour arXiv. */
  kind?: "issue" | "pullRequest" | "repository";
  /** Langage principal d'un dépôt GitHub. */
  language?: string | null;
  /** Ligne secondaire compacte : étoiles, auteurs, catégorie, date. */
  meta?: string;
  /** Origine technique de la source. */
  origin: DedicatedSearchSourceKey;
  /** Date de publication ou de dernière mise à jour (ISO 8601). */
  page_age?: string;
  /** Identifiant public arXiv (ex. `2401.12345`). */
  paperId?: string;
  /** URL du PDF, quand la source en expose une. */
  pdfUrl?: string;
  /** Extrait en texte brut. */
  snippet: string;
  /** État d'une issue ou d'une pull request. */
  state?: string;
  /** Nombre d'étoiles d'un dépôt GitHub. */
  stars?: number;
  title: string;
  /** Type de résultat, utilisé par la synthèse (`SummarySourceType`). */
  type: DedicatedSearchSourceKey;
  url: string;
};

export type DedicatedSearchResult = {
  error?: string;
  hits: SearchDedicatedHit[];
  /** Le serveur a rendu moins que demandé ; l'interface le signale. */
  truncated: boolean;
};

// ─────────────────────────────────────────────
// Filtres
// ─────────────────────────────────────────────

/** Langage GitHub : un nom simple, jamais une expression ou une URL. */
const language = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{N}+#. -]{1,40}$/u);

/**
 * Filtres GitHub.
 *
 * `language` et `minStars` ne s'appliquent qu'aux DÉPÔTS : l'API de recherche
 * d'issues ne connaît pas le qualifier `language:`. Les exposer sur les
 * issues produirait un filtre silencieusement ignoré — pire qu'une absence de
 * filtre.
 */
export const githubFiltersSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("repository"),
    language: language.optional(),
    minStars: z.number().int().min(0).max(10_000_000).optional(),
    sort: z.enum(["relevance", "updated", "stars"]).default("relevance"),
  }),
  z.strictObject({
    kind: z.literal("issue"),
    sort: z.enum(["relevance", "updated", "created"]).default("relevance"),
    state: z.enum(["open", "closed"]).optional(),
  }),
  z.strictObject({
    kind: z.literal("pullRequest"),
    sort: z.enum(["relevance", "updated", "created"]).default("relevance"),
    state: z.enum(["open", "closed"]).optional(),
  }),
]);

const date = z.iso.date();

export const arxivFiltersSchema = z
  .strictObject({
    author: z.string().trim().min(1).max(100).optional(),
    category: z
      .string()
      .trim()
      .max(40)
      .regex(/^[a-z][a-z-]*(?:\.[a-z-]+)?$/i)
      .optional(),
    sort: z
      .enum(["relevance", "submittedDate", "lastUpdatedDate"])
      .default("relevance"),
    submitted: z
      .strictObject({ from: date, to: date })
      .refine(({ from, to }) => from <= to, {
        message: "La date de fin doit suivre ou égaler la date de début.",
        path: ["to"],
      })
      .optional(),
  })
  .refine(
    ({ submitted }) => {
      if (!submitted) {
        return true;
      }
      // Un intervalle absurde (plus de dix ans) ne correspond à aucune
      // recherche légitime et ferait travailler l'API pour rien.
      const from = Date.parse(submitted.from);
      const to = Date.parse(submitted.to);
      return Number.isFinite(from) && Number.isFinite(to)
        ? to - from <= 10 * 365 * 24 * 60 * 60 * 1000
        : false;
    },
    {
      message: "La période de dépôt ne peut pas dépasser dix ans.",
      path: ["submitted"],
    }
  );

export const dedicatedSearchFiltersSchema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("github"), filters: githubFiltersSchema }),
  z.strictObject({ source: z.literal("arxiv"), filters: arxivFiltersSchema }),
]);

export type GithubSearchFilters = z.infer<typeof githubFiltersSchema>;
export type ArxivSearchFilters = z.infer<typeof arxivFiltersSchema>;

export const DEFAULT_GITHUB_FILTERS: GithubSearchFilters = {
  kind: "repository",
  sort: "relevance",
};

export const DEFAULT_ARXIV_FILTERS: ArxivSearchFilters = { sort: "relevance" };
