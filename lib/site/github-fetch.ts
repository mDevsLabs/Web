import "server-only";

/**
 * Lecture mise en cache des API publiques de GitHub pour les widgets du site.
 *
 * Le fetch est serveur : la directive `connect-src` de la CSP n'a donc pas à
 * connaître `api.github.com`. Autoriser une origine de plus au navigateur est une
 * décision prise pour toujours ; proxifier garde la politique étroite et apporte
 * au passage le délai, le cache, et l'absence de secret dans le bundle.
 *
 * Le cache n'est pas un confort ici : un appel anonyme à l'API GitHub est plafonné
 * à soixante requêtes par heure et par IP, et tous les visiteurs d'une page
 * vitrine partagent la même IP de serveur. Sans réserve, la page serait à plat au
 * premier pic. Cinq minutes par dépôt, plus un dernier bon instantané servi
 * `stale` en cas d'incident, sont la borne qui garde la page affichable sans
 * faire semblant.
 */

import {
  fetchPublicJson,
  PUBLIC_API_LARGE_MAX_BYTES,
} from "@/lib/plugins/shared/public-api";
import {
  type GithubReleaseCatalog,
  type GithubWidget,
  indisponible,
  normaliserCatalogueReleases,
  normaliserRepoPublicAutorise,
  reponseGithub,
} from "@/lib/site/github-data";

const CACHE_TTL_MS = 5 * 60_000;
const STALE_TTL_MS = 6 * 60 * 60_000;
const DELAI_MS = 5000;
const CATALOG_DELAI_MS = 8000;
export const GITHUB_CACHE_MAX_ENTRIES = 32;
export const GITHUB_CACHE_MAX_BYTES = 8 * 1024 * 1024;

/**
 * En-têtes de l'API GitHub, versionnée. Aucune authentification : le dépôt n'a
 * plus de token GitHub global, et ces lectures ne concernent que des dépôts
 * publics. Un jeton n'y arrangerait rien — exposer une variable `NEXT_PUBLIC_*`
 * au navigateur revient à publier sa valeur dans le bundle.
 */
const EN_TETES_GITHUB: Record<string, string> = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

type Entree<T> = {
  bytes: number;
  expiresAt: number;
  value: T;
};

/**
 * Estime la taille mémoire UTF-8 d'une entrée sérialisable. Retourne `null` si
 * la valeur ne peut pas être mesurée de manière sûre (elle ne sera pas cachée).
 */
function mesurerOctetsJson(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string"
      ? Buffer.byteLength(serialized, "utf8")
      : null;
  } catch {
    return null;
  }
}

/**
 * Cache LRU borné en nombre d'entrées ET en octets, avec purge des entrées
 * expirées. Empêche toute croissance mémoire non bornée même si de grandes
 * réponses catalogue (jusqu'à 4 Mo chacune) sont mises en cache.
 */
export class CacheGithubBorne<T> {
  private readonly entries = new Map<string, Entree<T>>();
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private totalBytes = 0;

  constructor(options?: { maxBytes?: number; maxEntries?: number }) {
    this.maxEntries = Math.max(
      1,
      Math.trunc(options?.maxEntries ?? GITHUB_CACHE_MAX_ENTRIES)
    );
    this.maxBytes = Math.max(
      1,
      Math.trunc(options?.maxBytes ?? GITHUB_CACHE_MAX_BYTES)
    );
  }

  get bytes(): number {
    return this.totalBytes;
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
    this.totalBytes = 0;
  }

  delete(cle: string): void {
    const existing = this.entries.get(cle);
    if (!existing) {
      return;
    }
    this.entries.delete(cle);
    this.totalBytes = Math.max(0, this.totalBytes - existing.bytes);
  }

  get(cle: string, maintenant = Date.now()): T | undefined {
    const entree = this.entries.get(cle);
    if (!entree) {
      return undefined;
    }
    if (entree.expiresAt <= maintenant) {
      this.delete(cle);
      return undefined;
    }
    // Réinsertion en queue pour maintenir l'ordre LRU.
    this.entries.delete(cle);
    this.entries.set(cle, entree);
    return entree.value;
  }

  purgeExpired(maintenant = Date.now()): number {
    let purged = 0;
    for (const [cle, entree] of this.entries) {
      if (entree.expiresAt <= maintenant) {
        this.entries.delete(cle);
        this.totalBytes = Math.max(0, this.totalBytes - entree.bytes);
        purged += 1;
      }
    }
    return purged;
  }

  set(cle: string, value: T, ttlMs: number, maintenant = Date.now()): boolean {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      this.delete(cle);
      return false;
    }
    this.purgeExpired(maintenant);
    const bytes = mesurerOctetsJson(value);
    if (bytes === null || bytes > this.maxBytes) {
      this.delete(cle);
      return false;
    }

    this.delete(cle);
    while (
      this.entries.size > 0 &&
      (this.entries.size >= this.maxEntries ||
        this.totalBytes + bytes > this.maxBytes)
    ) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.delete(oldest);
    }

    if (
      this.entries.size >= this.maxEntries ||
      this.totalBytes + bytes > this.maxBytes
    ) {
      return false;
    }

    this.entries.set(cle, {
      bytes,
      expiresAt: maintenant + ttlMs,
      value,
    });
    this.totalBytes += bytes;
    return true;
  }
}

const instances = new CacheGithubBorne<GithubWidget<unknown>>();
const derniersBons = new CacheGithubBorne<GithubWidget<unknown>>();
const enVol = new Map<string, Promise<GithubWidget<unknown>>>();

/** Réinitialise les caches et promesses en vol (tests unitaires uniquement). */
export function reinitialiserCachesGithubPourTests(): void {
  instances.clear();
  derniersBons.clear();
  enVol.clear();
}

/**
 * Exécute `charger` une seule fois par clé concurrente (déduplication des
 * requêtes en vol contre l'effet stampede sur le quota GitHub).
 */
function executerDedup<T>(
  cle: string,
  charger: () => Promise<GithubWidget<T>>
): Promise<GithubWidget<T>> {
  const existante = enVol.get(cle);
  if (existante) {
    return existante as Promise<GithubWidget<T>>;
  }
  const promesse = charger().finally(() => {
    if (enVol.get(cle) === promesse) {
      enVol.delete(cle);
    }
  });
  enVol.set(cle, promesse as Promise<GithubWidget<unknown>>);
  return promesse;
}

/**
 * Lit une ou plusieurs ressources GitHub et les normalise ensemble.
 *
 * `normaliser` reçoit un tableau de corps dans le même ordre que `urls`, avec
 * `null` à la place de ce qui n'a pas pu être lu : un widget qui a besoin de deux
 * appels (les étoiles ET la dernière version) ne doit pas traiter une moitié
 * absente comme une moitié vide.
 *
 * La `cle` porte la forme de la donnée qu'elle indexe (une clé par route et par
 * dépôt) : le cast de sortie est borné à ce module, et deux formes partageant la
 * même clé seraient un bug de clé, pas de type.
 */
export async function lireGithub<T>(
  cle: string,
  urls: string[],
  normaliser: (bruts: unknown[]) => T | null,
  options?: { maxBytes?: number; timeoutMs?: number }
): Promise<GithubWidget<T>> {
  const maintenant = Date.now();
  const entree = instances.get(cle, maintenant);
  if (entree !== undefined) {
    return entree as GithubWidget<T>;
  }

  return await executerDedup(cle, async () => {
    const cacheApresAttente = instances.get(cle);
    if (cacheApresAttente !== undefined) {
      return cacheApresAttente as GithubWidget<T>;
    }

    const bruts = await Promise.all(
      urls.map(async (url) => {
        const resultat = await fetchPublicJson<unknown>(url, EN_TETES_GITHUB, {
          ...(options?.maxBytes ? { maxBytes: options.maxBytes } : {}),
          timeoutMs: options?.timeoutMs ?? DELAI_MS,
        });
        return resultat.ok ? resultat.data : null;
      })
    );

    // Un appel qui échoue sur deux rend la donnée incomplète : on ne normalise que
    // si TOUTES les sources ont répondu, sinon l'affichage ressemblerait à une
    // mesure (des étoiles sans version, ou l'inverse).
    if (bruts.some((brut) => brut === null)) {
      const dernierBon = derniersBons.get(cle);
      if (dernierBon) {
        return {
          ...dernierBon,
          source: "cache",
          stale: true,
        } as GithubWidget<T>;
      }
      return indisponible<T>(
        "GitHub n'a pas répondu ; la donnée est indisponible."
      );
    }

    const valeur = reponseGithub(normaliser(bruts));
    const horodatage = Date.now();
    instances.set(
      cle,
      valeur as GithubWidget<unknown>,
      CACHE_TTL_MS,
      horodatage
    );
    if (valeur.data !== null) {
      derniersBons.set(
        cle,
        valeur as GithubWidget<unknown>,
        STALE_TTL_MS,
        horodatage
      );
    }
    return valeur;
  });
}

/**
 * Lit et met en cache le catalogue des releases publiques d'un dépôt GitHub.
 *
 * Un seul appel `/releases?per_page=100` suffit dans le cas courant. Si aucune
 * release stable n'y figure (par exemple après 100 préversions bêta), un appel
 * complémentaire tolérant à `/releases/latest` tente de compléter la liste sans
 * faire échouer le catalogue si le dépôt n'a encore que des préversions.
 */
export async function lireGithubCatalogue(
  repo: string
): Promise<GithubWidget<GithubReleaseCatalog>> {
  const repoCanonique = normaliserRepoPublicAutorise(repo);
  if (!repoCanonique) {
    return indisponible<GithubReleaseCatalog>("Dépôt non autorisé.");
  }

  const cle = `releases-catalog:${repoCanonique}`;
  const entree = instances.get(cle);
  if (entree !== undefined) {
    return entree as GithubWidget<GithubReleaseCatalog>;
  }

  return await executerDedup(cle, async () => {
    const cacheApresAttente = instances.get(cle);
    if (cacheApresAttente !== undefined) {
      return cacheApresAttente as GithubWidget<GithubReleaseCatalog>;
    }

    const base = `https://api.github.com/repos/${repoCanonique}`;
    const listeResult = await fetchPublicJson<unknown>(
      `${base}/releases?per_page=100`,
      EN_TETES_GITHUB,
      {
        maxBytes: PUBLIC_API_LARGE_MAX_BYTES,
        timeoutMs: CATALOG_DELAI_MS,
      }
    );

    if (!listeResult.ok) {
      const dernierBon = derniersBons.get(cle);
      if (dernierBon) {
        return {
          ...dernierBon,
          source: "cache",
          stale: true,
        } as GithubWidget<GithubReleaseCatalog>;
      }
      return indisponible<GithubReleaseCatalog>(
        "GitHub n'a pas répondu ; le catalogue des releases est indisponible."
      );
    }

    let catalog = normaliserCatalogueReleases(
      listeResult.data,
      null,
      repoCanonique
    );
    if (!catalog.releases.some((release) => release.channel === "stable")) {
      const latestResult = await fetchPublicJson<unknown>(
        `${base}/releases/latest`,
        EN_TETES_GITHUB,
        { timeoutMs: DELAI_MS }
      );
      if (latestResult.ok) {
        catalog = normaliserCatalogueReleases(
          listeResult.data,
          latestResult.data,
          repoCanonique
        );
      }
    }

    const valeur = reponseGithub(catalog);
    const horodatage = Date.now();
    instances.set(
      cle,
      valeur as GithubWidget<unknown>,
      CACHE_TTL_MS,
      horodatage
    );
    derniersBons.set(
      cle,
      valeur as GithubWidget<unknown>,
      STALE_TTL_MS,
      horodatage
    );
    return valeur;
  });
}

/** En-têtes de cache HTTP communs aux trois routes de widgets. */
export const EN_TETES_CACHE_RESPONSE = {
  "Cache-Control":
    "public, max-age=300, s-maxage=300, stale-while-revalidate=3600",
};
