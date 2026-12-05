/**
 * Catalogue de la boutique Quizzly.
 *
 * Les prix sont fixes : le client les affiche, le serveur les relit ici
 * avant de débiter. Un prix envoyé par le navigateur n'est jamais utilisé.
 */

export type ShopKind =
  | "badge"
  | "boost"
  | "daily"
  | "frame"
  | "freeze"
  | "hearts"
  | "shield"
  | "title";

export type ShopItem = {
  /** Durée personnalisée en ms pour un booster d'XP (défaut : 10 minutes). */
  boostMs?: number;
  description: string;
  /** Nombre de gels ajoutés par un pack (défaut : 1). */
  freezeAmount?: number;
  /** Nombre de cœurs rendus (défaut : recharge complète). */
  heartsAmount?: number;
  id: string;
  kind: ShopKind;
  label: string;
  price: number;
};

export const SHOP_ITEMS: readonly ShopItem[] = [
  {
    description: "Cinq gemmes, une fois par jour. Minuit, heure de Paris.",
    id: "offre-jour",
    kind: "daily",
    label: "Offre du jour",
    price: 0,
  },
  {
    description:
      "Double l'XP des quiz pendant 10 minutes. L'achat active le booster, jusqu'à 30 minutes.",
    id: "booster-xp",
    kind: "boost",
    label: "Booster d'XP",
    price: 80,
  },
  {
    boostMs: 20 * 60 * 1000,
    description:
      "Double l'XP des quiz pendant 20 minutes, dans la limite de 30 minutes actives.",
    id: "booster-xp-long",
    kind: "boost",
    label: "Booster d'XP prolongé",
    price: 140,
  },
  {
    boostMs: 30 * 60 * 1000,
    description:
      "Active ou complète immédiatement le double XP jusqu'au plafond de 30 minutes.",
    id: "mega-booster-xp",
    kind: "boost",
    label: "Méga booster d'XP",
    price: 190,
  },
  {
    description:
      "Évite une descente de ligue pour la semaine en cours. Un bouclier à la fois.",
    id: "bouclier-ligue",
    kind: "shield",
    label: "Bouclier de ligue",
    price: 350,
  },
  {
    description: "Protège la série si un jour est manqué. Deux gels au plus.",
    id: "gel-serie",
    kind: "freeze",
    label: "Gel de série",
    price: 200,
  },
  {
    description:
      "Ajoute deux gels d'un coup pour sécuriser ta série (deux gels au plus).",
    freezeAmount: 2,
    id: "double-gel-serie",
    kind: "freeze",
    label: "Pack 2 gels de série",
    price: 360,
  },
  {
    description: "Rend immédiatement 1 cœur pour repartir en quiz.",
    heartsAmount: 1,
    id: "coeur-unite",
    kind: "hearts",
    label: "Soin d'un cœur",
    price: 25,
  },
  {
    description: "Rend les cinq cœurs immédiatement.",
    id: "recharge-coeurs",
    kind: "hearts",
    label: "Recharge de cœurs",
    price: 100,
  },
  {
    description: "Un anneau discret autour de l'avatar.",
    id: "cadre-ardoise",
    kind: "frame",
    label: "Cadre ardoise",
    price: 80,
  },
  {
    description: "Un anneau vert autour de l'avatar.",
    id: "cadre-laurier",
    kind: "frame",
    label: "Cadre laurier",
    price: 180,
  },
  {
    description: "Un anneau rouge rubis plein d'énergie autour de l'avatar.",
    id: "cadre-rubis",
    kind: "frame",
    label: "Cadre rubis",
    price: 260,
  },
  {
    description: "Un anneau bleu saphir profond autour de l'avatar.",
    id: "cadre-saphir",
    kind: "frame",
    label: "Cadre saphir",
    price: 320,
  },
  {
    description: "Un anneau doré autour de l'avatar.",
    id: "cadre-or",
    kind: "frame",
    label: "Cadre or",
    price: 420,
  },
  {
    description: "Un anneau vert émeraude lumineux autour de l'avatar.",
    id: "cadre-emeraude",
    kind: "frame",
    label: "Cadre émeraude",
    price: 460,
  },
  {
    description: "Un anneau violet pourpre éclatant.",
    id: "cadre-amethyste",
    kind: "frame",
    label: "Cadre améthyste",
    price: 500,
  },
  {
    description: "Un anneau cyan scintillant pour les passionnés.",
    id: "cadre-diamant",
    kind: "frame",
    label: "Cadre diamant",
    price: 600,
  },
  {
    description: "Un anneau doré flamboyant à halo chaleureux.",
    id: "cadre-solaire",
    kind: "frame",
    label: "Cadre solaire",
    price: 750,
  },
  {
    description: "Un anneau indigo cosmique pour les maîtres du parcours.",
    id: "cadre-nebuleuse",
    kind: "frame",
    label: "Cadre nébuleuse",
    price: 950,
  },
  {
    description:
      "Affiche le titre « Esprit curieux » sur ton profil et dans les ligues.",
    id: "titre-curieux",
    kind: "title",
    label: "Esprit curieux",
    price: 120,
  },
  {
    description:
      "Affiche le titre « Élève assidu » pour récompenser ta régularité.",
    id: "titre-assidu",
    kind: "title",
    label: "Élève assidu",
    price: 240,
  },
  {
    description: "Affiche le titre « Érudit du parcours » sous ton nom.",
    id: "titre-erudit",
    kind: "title",
    label: "Érudit du parcours",
    price: 400,
  },
  {
    description:
      "Affiche le titre « Maître des quiz » en ligue et sur ton profil.",
    id: "titre-maitre-quiz",
    kind: "title",
    label: "Maître des quiz",
    price: 650,
  },
  {
    description: "Le titre honorifique ultime réservé aux élèves infatigables.",
    id: "titre-legende",
    kind: "title",
    label: "Légende de Quizzly",
    price: 950,
  },
  {
    description:
      "Épingle une flamme vive à côté de ton nom en ligue et sur ton profil.",
    id: "badge-flamme",
    kind: "badge",
    label: "Insigne Flamme vive",
    price: 150,
  },
  {
    description: "Épingle la boussole des explorateurs sur ton profil Quizzly.",
    id: "badge-boussole",
    kind: "badge",
    label: "Insigne Boussole",
    price: 220,
  },
  {
    description:
      "Épingle une plume littéraire sur ton profil et en classement.",
    id: "badge-plume",
    kind: "badge",
    label: "Insigne Plume d'élite",
    price: 320,
  },
  {
    description:
      "Épingle l'insigne de l'atome sur ton profil et dans les ligues.",
    id: "badge-atome",
    kind: "badge",
    label: "Insigne Esprit scientifique",
    price: 480,
  },
  {
    description: "Épingle une couronne royale prestigieuse à côté de ton nom.",
    id: "badge-couronne",
    kind: "badge",
    label: "Insigne Couronne royale",
    price: 850,
  },
];

export type QuizzlyGift = {
  claimed: boolean;
  claimedAt?: string;
  gems?: number;
  hearts?: number;
  id: string;
  itemId?: string;
  itemLabel?: string;
  message?: string;
  recipientId: string;
  senderDisplayName: string;
  senderId: string;
  senderUsername: string;
  sentAt: string;
  xp?: number;
};

export const SHOP_KINDS: readonly ShopKind[] = [
  "badge",
  "boost",
  "daily",
  "frame",
  "freeze",
  "hearts",
  "shield",
  "title",
];

export function estKindBoutique(valeur: string): valeur is ShopKind {
  return (SHOP_KINDS as readonly string[]).includes(valeur);
}

/**
 * Fusionne le catalogue statique et les articles persistés par l'administration.
 * Le client peut passer une liste déjà lue ; le serveur y ajoute la table.
 */
export function listerArticlesBoutique(
  customs: readonly ShopItem[] = []
): readonly ShopItem[] {
  const uniques = new Map<string, ShopItem>();
  for (const art of SHOP_ITEMS) {
    uniques.set(art.id, art);
  }
  for (const art of customs) {
    uniques.set(art.id, art);
  }
  return Array.from(uniques.values());
}

export function articleBoutique(
  id: string,
  extraItems: readonly ShopItem[] = []
): ShopItem | undefined {
  return (
    SHOP_ITEMS.find((article) => article.id === id) ||
    extraItems.find((article) => article.id === id)
  );
}

export function libelleArticle(
  id: string | null | undefined,
  extraItems: readonly ShopItem[] = []
): string | null {
  if (!id) {
    return null;
  }
  return articleBoutique(id, extraItems)?.label ?? id;
}

const CLASSES_CADRES: Record<string, string> = {
  "cadre-amethyste": "ring-2 ring-purple-500",
  "cadre-ardoise": "ring-2 ring-q-level",
  "cadre-diamant": "ring-2 ring-cyan-400",
  "cadre-emeraude": "ring-2 ring-emerald-500",
  "cadre-laurier": "ring-2 ring-q-xp",
  "cadre-nebuleuse":
    "ring-2 ring-indigo-500 shadow-[0_0_12px_rgba(99,102,241,0.45)]",
  "cadre-or": "ring-2 ring-q-streak",
  "cadre-rubis": "ring-2 ring-rose-500",
  "cadre-saphir": "ring-2 ring-blue-500",
  "cadre-solaire":
    "ring-2 ring-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.45)]",
};

export function classeCadre(id: string | null): string {
  if (id && CLASSES_CADRES[id]) {
    return CLASSES_CADRES[id];
  }
  return "ring-1 ring-border";
}
