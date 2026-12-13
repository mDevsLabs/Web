import type { SearchDedicatedHit } from "../dedicated-sources";

export interface SearchWebHit {
  favicon_url?: string;
  /**
   * Le résultat est-il une page de DÉSAMBIGUÏSATION ?
   *
   * Une page de désambiguïsation est un index d'homonymes, pas un article :
   * elle est repoussée en fin de liste, et l'interface peut le signaler.
   */
  isDisambiguation?: boolean;
  /**
   * Origine du résultat.
   *
   * `wikipedia` distingue un article d'encyclopédie d'une page web
   * ordinaire : l'interface l'affiche avec un badge, et la synthèse cite
   * la source correcte.
   */
  origin?: SearchResultOrigin;
  page_age?: string;
  snippet: string;
  thumbnail_url?: string;
  title: string;
  url: string;
}

/** Origines possibles d'un résultat de recherche. */
export type SearchResultOrigin = "wikipedia" | "you.com";

/**
 * Service d'icônes : voir `lib/search/favicon.ts`.
 *
 * Le calcul de l'URL vit dans un module client-safe, et non ici : le moteur
 * (serveur) et l'interface (client) doivent produire exactement la même URL,
 * et une seule des deux doit être autorisée par la CSP `img-src`.
 */

export interface SearchImageHit {
  image_url: string;
  page_url: string;
  thumbnail: string;
  title: string;
}

export interface SearchNewsHit {
  favicon_url?: string;
  page_age?: string;
  snippet: string;
  source?: string;
  thumbnail_url?: string;
  title: string;
  url: string;
}

export interface SearchVideoHit {
  duration?: string;
  favicon_url?: string;
  page_url: string;
  platform?: string;
  thumbnail?: string;
  title: string;
}

export interface SearchResponse {
  /** Prépublications arXiv de la catégorie Sciences. */
  arxiv: SearchDedicatedHit[];
  cached?: boolean;
  /** La recherche a-t-elle été menée en mode approfondi ? */
  deep?: boolean;
  /**
   * Erreurs par source dédiée (limite GitHub, arXiv indisponible).
   *
   * Une source muette ne fait pas échouer la recherche : l'interface peut
   * afficher la raison au lieu d'un onglet vide inexpliqué.
   */
  errors?: { arxiv?: string; github?: string };
  /** Dépôts, issues et pull requests GitHub de la catégorie GitHub. */
  github: SearchDedicatedHit[];
  images: SearchImageHit[];
  news: SearchNewsHit[];
  /**
   * Moteurs qui ont répondu.
   *
   * `mixed` quand plusieurs sources ont produit des résultats : c'est le
   * cas normal depuis que Wikipédia est une source à part entière. La
   * valeur reste une chaîne pour ne pas casser les consommateurs
   * existants, qui l'affichaient telle quelle.
   */
  provider: "fallback" | "mixed" | "wikipedia" | "you.com";
  query: string;
  results: SearchWebHit[];
  success: boolean;
  /**
   * `true` quand au moins une source a rendu moins de liens que demandé.
   *
   * Le moteur tronque, et certaines sources sont muettes : l'interface doit
   * alors dire ce qu'elle a obtenu, plutôt que de laisser croire à une
   * recherche exhaustive.
   */
  truncated?: boolean;
  videos: SearchVideoHit[];
  /**
   * `true` quand la requête ressemble à une recherche factuelle et que les
   * articles d'encyclopédie sont remontés en tête de liste.
   */
  wikiFirst?: boolean;
}
