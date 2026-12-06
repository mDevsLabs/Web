import { groupChatsByDate } from "@/lib/chat/history-groups";

/**
 * Logique d'affichage de l'historique mAI Search.
 *
 * Le filtrage, le tri et le regroupement sont PURS : le popover ne fait que
 * rendre le résultat. Cela permet de tester les règles sans monter React.
 */

export type SearchHistoryFilter = "all" | "pinned" | "summary";
export type SearchHistorySort = "oldest" | "recent" | "title";

export type SearchHistoryViewItem = {
  createdAt: string;
  hasSummary: boolean;
  id: string;
  pinned: boolean;
  query: string;
  resultsCount?: number;
  title: string | null;
};

export type SearchHistorySection<T extends SearchHistoryViewItem> = {
  items: T[];
  key: string;
  label: string;
};

const GROUP_LABELS: Record<string, string> = {
  lastMonth: "30 derniers jours",
  lastWeek: "7 derniers jours",
  older: "Plus ancien",
  pinned: "Épinglées",
  today: "Aujourd'hui",
  yesterday: "Hier",
};

function labelOf(item: SearchHistoryViewItem): string {
  return item.title?.trim() || item.query;
}

/** Filtre puis trie sans muter la liste reçue du serveur. */
export function filterAndSortSearchHistory<T extends SearchHistoryViewItem>(
  items: readonly T[],
  {
    filter,
    search,
    sort,
  }: {
    filter: SearchHistoryFilter;
    search: string;
    sort: SearchHistorySort;
  }
): T[] {
  const terme = search.trim().toLocaleLowerCase("fr");
  const filtered = items.filter((item) => {
    if (filter === "pinned" && !item.pinned) return false;
    if (filter === "summary" && !item.hasSummary) return false;
    if (!terme) return true;
    return `${labelOf(item)} ${item.query}`
      .toLocaleLowerCase("fr")
      .includes(terme);
  });

  return [...filtered].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (sort === "oldest") return a.createdAt.localeCompare(b.createdAt);
    if (sort === "title") {
      return labelOf(a).localeCompare(labelOf(b), "fr", {
        sensitivity: "base",
      });
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/**
 * Groupes de l'historique, épinglés d'abord.
 *
 * `groupChatsByDate` fait autorité pour les bornes calendaires ; on ne
 * réimplémente pas ici une seconde notion de « aujourd'hui ».
 */
export function groupSearchHistory<T extends SearchHistoryViewItem>(
  items: T[],
  referenceNow: Date = new Date()
): SearchHistorySection<T>[] {
  const grouped = groupChatsByDate(items, referenceNow);
  const order: Array<keyof typeof grouped> = [
    "pinned",
    "today",
    "yesterday",
    "lastWeek",
    "lastMonth",
    "older",
  ];
  return order
    .map((key) => ({
      items: grouped[key],
      key,
      label: GROUP_LABELS[key] ?? key,
    }))
    .filter((section) => section.items.length > 0);
}
