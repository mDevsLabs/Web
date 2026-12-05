import "server-only";

import { desc, type SQL, sql } from "drizzle-orm";
import type {
  SearchSourceKey,
  SourceResult,
  SourceSearchContext,
} from "@/lib/search/types";

//
// ── Trois règles que toutes les sources respectent ──────────────────────────
//
// 1. `count(*) OVER ()` dans la MÊME requête que les lignes. Une source coûte
//    donc une requête, pas deux, et le total reste exact même quand on ne
//    renvoie que `limit` lignes. Sans cela, la pastille « Skills (34) » serait
//    soit fausse, soit le prix d'une seconde requête par source.
//
// 2. Chaque token doit être trouvé (ET logique), et l'ordre de pertinence
//    commence par un titre qui COMMENCE par le terme : « migration » doit
//    remonter « Migration Postgres » avant une discussion qui en parle trois
//    fois au milieu d'un paragraphe.
//
// 3. Le périmètre d'identité est une liste de variantes liées paramètre par
//    paramètre. `userId` est un `text` libre : la même personne a écrit des
//    lignes sous son identifiant, sous son email, et parfois sous son pseudo.
//    `= ANY(${userIds})` est INTERDIT ici — Drizzle sérialise un tableau en
//    constructeur de ligne et Postgres répond `22P02 malformed array literal`.
//
// ── Ce qui n'est délibérément pas indexé ────────────────────────────────────
//
// Les journaux d'appels MCP (`McpLog.inputPayload` / `outputPayload`). Indexés
// en clair, ils réintroduiraient dans une page de recherche les secrets que
// `lib/mcp/dto.ts` retire à la lecture. Un index doit être filtré à L'ENTRÉE ;
// ce n'est pas fait, donc la source n'existe pas.

/** Un terme de recherche : un motif SQL, un motif de pertinence, son texte. */
export type SearchTerm = {
  like: string;
  prefix: string;
  raw: string;
};

/**
 * Découpe une saisie en termes.
 *
 * Les jokers saisis par l'utilisateur (`%`, `_`) sont échappés : sans cela,
 * « 50% » chercherait « 50 suivi de n'importe quoi » et ramènerait un compte
 * entier. Les doublons sont écartés, et l'ordre est conservé : c'est lui qui
 * départage les résultats de pertinence égale.
 */
export function toSearchTerms(query: string): SearchTerm[] {
  const seen = new Set<string>();
  const terms: SearchTerm[] = [];

  for (const raw of query.split(/\s+/u)) {
    const token = raw.trim();
    if (!token) {
      continue;
    }
    const key = token.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const escaped = token.replace(/[%_\\]/gu, (char) => `\\${char}`);
    terms.push({ like: `%${escaped}%`, prefix: `${escaped}%`, raw: token });
  }

  return terms;
}

/** Colonne comptant les lignes de la sélection courante, en un seul passage. */
export function totalColumn() {
  return sql<number>`count(*) OVER ()::int`;
}

/**
 * Tous les termes doivent être trouvés (ET logique), chacun sur ses colonnes.
 *
 * `sql.join` est utilisé SANS parenthèses autour de ses éléments : Drizzle les
 * rend côte à côte, et c'est `and()` qui pose les parenthèses de grouping. Or
 * un `OR` nu change la portée du `AND` : sans elles, la clause devient
 *
 *   userId IN (…) AND titre ILIKE $4 OR tags ILIKE $5 AND titre ILIKE $6
 *
 * qui se lit comme `(userId AND titre OU tags) AND titre` — donc une ligne dont
 * seul un TAG contient le second terme passerait le filtre, alors qu'elle ne
 * contient pas le premier. C'est un contournement du périmètre d'identité : il
 * suffit d'avoir un tag forgé. Chaque groupe est donc parenthesé.
 */
export function matchAllTerms(
  terms: SearchTerm[],
  columnsFor: (term: SearchTerm) => SQL[]
): SQL | undefined {
  if (terms.length === 0) {
    return;
  }
  const perTerm = terms.map(
    (term) => sql`(${sql.join(columnsFor(term), sql` OR `)})`
  );
  return sql.join(perTerm, sql` AND `);
}

/**
 * Ordre de pertinence : préfixe d'abord, puis n'importe où, puis le plus
 * récent.
 *
 * Un `CASE` sur la colonne principale suffit ; les autres colonnes ne rendent
 * la ligne éligible, elle ne la classent pas. Compter les correspondances
 * (`regexp_count` par colonne) coûterait un calcul par terme pour un ordre
 * réel à peine meilleur.
 */
export function relevance(column: SQL, terms: SearchTerm[]) {
  const rank = sql.join(
    terms.map(
      (term, index) =>
        sql`CASE WHEN ${column} ILIKE ${term.prefix} THEN ${index} ELSE ${terms.length} END`
    ),
    sql` + `
  );
  return [sql`${rank}`, desc(column)];
}

/** Une date en ISO, ou `undefined` quand elle est absente ou illisible. */
export function toDate(
  value: Date | string | null | undefined
): string | undefined {
  if (!value) {
    return;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function excerpt(value: string, length = 140): string {
  const text = value.replace(/\s+/gu, " ").trim();
  if (text.length <= length) {
    return text;
  }
  const cut = text.slice(0, length);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > length * 0.6 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export const EMPTY: SourceResult = { capped: false, hits: [], total: 0 };

/** Concatène les variantes d'identité en liste liée : `IN ($1, $2, $3)`. */
export function identityList(userIds: string[]): SQL {
  return sql.join(
    userIds.map((userId) => sql`${userId}`),
    sql`, `
  );
}

export type SourceResolver = {
  key: SearchSourceKey;
  search: (
    ctx: SourceSearchContext,
    terms: SearchTerm[]
  ) => Promise<SourceResult>;
};
