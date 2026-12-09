/** Nombre de tendances affichées sur l'accueil de mAI Search. */
export const TREND_COUNT = 4;

export type TrendCategoryKey =
  | "actualites"
  | "tech"
  | "science"
  | "productivite"
  | "creation";

export type TrendCategoryFilter = "all" | TrendCategoryKey;

export type TrendItem = {
  id: string;
  title: string;
  query: string;
  description: string;
  category: TrendCategoryKey;
  badge?: "À la une" | "Tendance" | "Guide" | "Récent";
};

export type RecentTrendSignal = {
  pinned?: boolean;
  query: string;
  title?: string | null;
};

export const TREND_CATEGORIES: readonly {
  id: TrendCategoryFilter;
  label: string;
}[] = [
  { id: "all", label: "Tout" },
  { id: "actualites", label: "Actualités" },
  { id: "tech", label: "Tech & IA" },
  { id: "science", label: "Science" },
  { id: "productivite", label: "Productivité" },
  { id: "creation", label: "Création" },
];

export const TREND_CATEGORY_LABELS: Record<TrendCategoryKey, string> = {
  actualites: "Actualités",
  creation: "Création",
  productivite: "Productivité",
  science: "Science",
  tech: "Tech & IA",
};

/**
 * Tire `count` sujets distincts pour l'accueil.
 *
 * Le lot déjà affiché est écarté tant que le catalogue contient assez
 * d'autres sujets : Rafraîchir doit changer la rangée, pas la rejouer.
 * Un catalogue plus court que `count` est rendu tel quel.
 */
export function pickTrends(
  catalog: readonly string[],
  previous: readonly string[] = [],
  count = TREND_COUNT,
  random: () => number = Math.random
): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of catalog) {
    const label = item.trim();
    if (!label || seen.has(label)) {
      continue;
    }
    seen.add(label);
    unique.push(label);
  }
  if (unique.length <= count) {
    return unique;
  }
  const excluded = new Set(previous);
  const pool = unique.filter((item) => !excluded.has(item));
  const source = pool.length >= count ? pool : unique;
  return shuffle(source, random).slice(0, count);
}

/**
 * Sélection initiale déterministe (sans aléa) pour garantir l'identité SSR/CSR
 * lors de l'hydratation de l'accueil.
 */
export function selectInitialTrendItems(
  catalog: readonly TrendItem[],
  category: TrendCategoryFilter = "all",
  count = TREND_COUNT
): TrendItem[] {
  const filtered = filterTrendItemsByCategory(catalog, category);
  if (category !== "all" || filtered.length <= count) {
    return filtered.slice(0, count);
  }
  // Panache au moins une carte de catégories différentes dès le premier affichage.
  const picked: TrendItem[] = [];
  const seenCategories = new Set<TrendCategoryKey>();
  for (const item of filtered) {
    if (!seenCategories.has(item.category)) {
      picked.push(item);
      seenCategories.add(item.category);
      if (picked.length === count) {
        return picked;
      }
    }
  }
  const pickedIds = new Set(picked.map((p) => p.id));
  for (const item of filtered) {
    if (!pickedIds.has(item.id)) {
      picked.push(item);
      if (picked.length === count) {
        break;
      }
    }
  }
  return picked;
}

/**
 * Renouvelle un lot de cartes de tendances en évitant le lot courant si le
 * catalogue filtré offre suffisamment d'alternatives.
 */
export function pickTrendItems(
  catalog: readonly TrendItem[],
  previousIds: readonly string[] = [],
  category: TrendCategoryFilter = "all",
  count = TREND_COUNT,
  random: () => number = Math.random
): TrendItem[] {
  const filtered = filterTrendItemsByCategory(catalog, category);
  if (filtered.length <= count) {
    return filtered;
  }
  const excluded = new Set(previousIds);
  const pool = filtered.filter((item) => !excluded.has(item.id));
  const source = pool.length >= count ? pool : filtered;
  return shuffle(source, random).slice(0, count);
}

/**
 * Fusionne au maximum `maxRecent` recherches récentes/épinglées de
 * l'utilisateur avec les tendances éditoriales sans réveil réseau supplémentaire.
 */
export function mergeTrendsWithRecent(
  curated: readonly TrendItem[],
  recent: readonly RecentTrendSignal[],
  maxRecent = 2
): TrendItem[] {
  if (!recent.length || maxRecent <= 0) {
    return [...curated];
  }
  const normalizedQueries = new Set(
    curated.map((item) => item.query.trim().toLocaleLowerCase())
  );
  const orderedRecent = [...recent].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );

  const personalItems: TrendItem[] = [];
  for (const entry of orderedRecent) {
    const query = entry.query?.trim();
    if (!query || query.length < 3) {
      continue;
    }
    const key = query.toLocaleLowerCase();
    if (normalizedQueries.has(key)) {
      continue;
    }
    normalizedQueries.add(key);
    const title = entry.title?.trim() || query;
    personalItems.push({
      badge: "Récent",
      category: "productivite",
      description: entry.pinned
        ? "Recherche épinglée dans votre historique."
        : "Issu de vos recherches récentes.",
      id: `recent-${personalItems.length + 1}`,
      query,
      title: title.length > 48 ? `${title.slice(0, 45).trimEnd()}…` : title,
    });
    if (personalItems.length >= maxRecent) {
      break;
    }
  }

  return [...personalItems, ...curated];
}

function filterTrendItemsByCategory(
  catalog: readonly TrendItem[],
  category: TrendCategoryFilter
): TrendItem[] {
  if (category === "all") {
    return [...catalog];
  }
  return catalog.filter((item) => item.category === category);
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = copy[index];
    const other = copy[swap];
    if (current === undefined || other === undefined) {
      continue;
    }
    copy[index] = other;
    copy[swap] = current;
  }
  return copy;
}
