/**
 * Contrats et normalisation des widgets GitHub du site vitrine.
 *
 * Ces composants affichaient des données publiées : ils appellent aujourd'hui un
 * proxy interne (`/api/site/github/**`) plutôt que `api.github.com` directement.
 * Deux raisons, toutes deux vérifiées dans le dépôt :
 *
 *  1. la CSP (`next.config.ts`, directive `connect-src`) n'autorise pas cette
 *     origine — le fetch navigateur échouait donc SYSTÉMATIQUEMENT, et chaque
 *     composant rendait alors une valeur par défaut comme si c'était une donnée lue ;
 *  2. les trois lectures de `process.env.NEXT_PUBLIC_GITHUB_TOKEN` n'ont aucun
 *     consommateur : la variable n'existe ni dans `.env.example` ni dans le code,
 *     et le dépôt a acté « plus de token GitHub global ». Une variable
 *     `NEXT_PUBLIC_*` est de plus inlinée dans le bundle — un jeton y serait
 *     publié.
 *
 * La règle qui en découle et que ce module rend impossible à rater : une donnée
 * absente est `null`, jamais `0`, jamais une chaîne vide, jamais un statut
 * optimiste. Un nombre zéro est une mesure ; `null` est l'aveu qu'on ne sait pas.
 *
 * Module sans dépendance serveur ni cliente : les types servent aux routes (qui
 * normalisent) et aux composants (qui rendent).
 */

/**
 * Forme d'un dépôt public `organisation/nom`, même contrainte que le connecteur
 * GitHub, en interdisant explicitement les segments de traversée `.` et `..`.
 */
export const REPO_PUBLIC =
  /^(?!\.{1,2}\/)[A-Za-z0-9_.-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;

/**
 * Liste blanche serveur des dépôts GitHub publics interrogables via
 * `/api/site/github/**`. Évite qu'un client n'épuise le quota anonyme GitHub
 * (60 req/h par IP serveur) ou ne fasse croître le cache avec des dépôts
 * arbitraires.
 */
export const PUBLIC_GITHUB_REPOS_AUTORISES = ["mDevsLabs/Web"] as const;

const PUBLIC_GITHUB_REPOS_CANONIQUES = new Map<string, string>(
  PUBLIC_GITHUB_REPOS_AUTORISES.map((repo) => [repo.toLowerCase(), repo])
);

/**
 * Valide la forme `organisation/nom` et renvoie le nom canonique si le dépôt
 * figure dans la liste blanche serveur, ou `null` sinon.
 */
export function normaliserRepoPublicAutorise(repo: string): string | null {
  const value = repo.trim();
  if (!REPO_PUBLIC.test(value)) {
    return null;
  }
  return PUBLIC_GITHUB_REPOS_CANONIQUES.get(value.toLowerCase()) ?? null;
}

export type GithubSource = "cache" | "github" | "indisponible";

/**
 * Enveloppe de réponse d'un widget. `data === null` signifie « on ne sait pas » :
 * le composant ne rend alors RIEN. `stale` prévient que ce qui s'affiche est un
 * instantané déjà ancien, conservé parce qu'une valeur vieille vaut mieux
 * qu'aucune — mais ne doit jamais passer pour une confirmation en direct.
 */
export type GithubWidget<T> = {
  data: T | null;
  error?: string;
  source: GithubSource;
  stale: boolean;
  updatedAt: string;
};

export type GithubStats = {
  /** Identifiant du tag de la dernière version, `null` si le dépôt n'en publie pas. */
  release: string | null;
  /** Étoiles réellement lues. Une absence se rend `data: null`, pas `0`. */
  stars: number;
};

export type GithubReleases = {
  latest: string | null;
  prerelease: string | null;
};

export type GithubReleaseChannel = "stable" | "beta";

export type GithubReleaseAssetItem = {
  name: string;
  size: number;
  url: string;
};

export type GithubReleaseCatalogItem = {
  assets: GithubReleaseAssetItem[];
  channel: GithubReleaseChannel;
  htmlUrl: string;
  name: string;
  prerelease: boolean;
  publishedAt: string;
  tagName: string;
  version: string;
};

export type GithubReleaseCatalog = {
  releases: GithubReleaseCatalogItem[];
};

const ALLOWED_GITHUB_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

export function isAllowedGithubDownloadUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" &&
      ALLOWED_GITHUB_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function isAllowedGithubReleaseUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === "github.com"
    );
  } catch {
    return false;
  }
}

export function isSafeAssetName(raw: unknown): raw is string {
  if (typeof raw !== "string") {
    return false;
  }
  const value = raw.trim();
  if (value.length === 0 || value.length > 255) {
    return false;
  }
  if (value.includes("/") || value.includes("\\") || value.includes("\0")) {
    return false;
  }
  return value !== "." && value !== "..";
}

function extraireVersionTag(tagName: string): string {
  return tagName.replace(/^(?:stable\.|beta\.|v)/i, "");
}

function normaliserRecherche(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function normaliserUneRelease(
  entree: unknown,
  repo: string
): GithubReleaseCatalogItem | null {
  if (!isRecord(entree) || entree.draft === true) {
    return null;
  }
  const tagName = asString(entree.tag_name);
  if (!tagName) {
    return null;
  }
  const lowerTag = tagName.toLowerCase();
  if (lowerTag.startsWith("pr.")) {
    return null;
  }
  const prerelease = entree.prerelease === true;
  const channel: GithubReleaseChannel =
    lowerTag.startsWith("beta.") || prerelease ? "beta" : "stable";
  const publishedAt =
    asString(entree.published_at) ?? asString(entree.created_at) ?? "";
  const htmlUrl = isAllowedGithubReleaseUrl(entree.html_url)
    ? entree.html_url
    : `https://github.com/${repo}/releases/tag/${encodeURIComponent(tagName)}`;

  const assets: GithubReleaseAssetItem[] = [];
  if (Array.isArray(entree.assets)) {
    for (const rawAsset of entree.assets) {
      if (!isRecord(rawAsset)) {
        continue;
      }
      const name = asString(rawAsset.name);
      const size = asCount(rawAsset.size);
      const url = rawAsset.browser_download_url;
      if (
        !name ||
        !isSafeAssetName(name) ||
        size === null ||
        !isAllowedGithubDownloadUrl(url)
      ) {
        continue;
      }
      assets.push({ name, size, url });
    }
  }

  return {
    assets,
    channel,
    htmlUrl,
    name: asString(entree.name) ?? tagName,
    prerelease,
    publishedAt,
    tagName,
    version: extraireVersionTag(tagName),
  };
}

/**
 * Normalise la liste publique des releases GitHub en un catalogue filtrable
 * (stables et bêtas uniquement : brouillons et builds `pr.*` exclus).
 */
export function normaliserCatalogueReleases(
  brutListe: unknown,
  brutLatest: unknown,
  repo: string
): GithubReleaseCatalog {
  const byTag = new Map<string, GithubReleaseCatalogItem>();

  if (Array.isArray(brutListe)) {
    for (const entree of brutListe) {
      const release = normaliserUneRelease(entree, repo);
      if (release && !byTag.has(release.tagName)) {
        byTag.set(release.tagName, release);
      }
    }
  }

  const latest = normaliserUneRelease(brutLatest, repo);
  if (latest && !byTag.has(latest.tagName)) {
    byTag.set(latest.tagName, latest);
  }

  const releases = [...byTag.values()].sort((a, b) => {
    const timeA = Date.parse(a.publishedAt);
    const timeB = Date.parse(b.publishedAt);
    const validA = Number.isFinite(timeA);
    const validB = Number.isFinite(timeB);
    if (validA && validB && timeA !== timeB) {
      return timeB - timeA;
    }
    if (validA !== validB) {
      return validA ? -1 : 1;
    }
    return b.tagName.localeCompare(a.tagName);
  });

  return { releases };
}

/** Filtre un catalogue de releases par canal (`stable` / `beta`) et texte libre. */
export function filtrerCatalogueReleases(
  catalog: GithubReleaseCatalog,
  options: { channel?: GithubReleaseChannel; query?: string } = {}
): GithubReleaseCatalog {
  const query = options.query ? normaliserRecherche(options.query) : "";
  const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

  const releases = catalog.releases.filter((release) => {
    if (options.channel && release.channel !== options.channel) {
      return false;
    }
    if (tokens.length === 0) {
      return true;
    }
    const haystack = normaliserRecherche(
      `${release.tagName} ${release.name} ${release.version} ${release.publishedAt}`
    );
    return tokens.every((token) => haystack.includes(token));
  });

  return { releases };
}

export type GithubActivityItem = {
  author: string;
  date: string;
  id: string;
  message: string;
  url: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : null;
}

/** Première ligne d'un message de commit : le sujet, pas le corps. */
function sujet(message: unknown): string | null {
  const texte = asString(message);
  if (!texte) {
    return null;
  }
  return texte.split("\n")[0]?.trim() || null;
}

/**
 * `GET /repos/{repo}` et `GET /repos/{repo}/releases/latest`.
 *
 * `null` est rendu quand le corps ne ressemble pas à un dépôt : l'appelant ne doit
 * surtout pas déduire « 0 étoile » d'une réponse illisible (c'était le défaut du
 * composant, qui affichait « 0 Stars » comme un chiffre exact après un échec).
 */
export function normaliserStats(
  brutDepot: unknown,
  brutVersion: unknown
): GithubStats | null {
  if (!isRecord(brutDepot)) {
    return null;
  }
  const stars = asCount(brutDepot.stargazers_count);
  if (stars === null) {
    return null;
  }
  const release = isRecord(brutVersion) ? asString(brutVersion.tag_name) : null;
  return { release, stars };
}

/** Dernière version et, si demandée, première préversion d'un dépôt. */
export function normaliserVersions(
  brutLatest: unknown,
  brutListe: unknown
): GithubReleases {
  const latest = isRecord(brutLatest) ? asString(brutLatest.tag_name) : null;
  let prerelease: string | null = null;
  if (Array.isArray(brutListe)) {
    for (const entree of brutListe) {
      if (isRecord(entree) && entree.prerelease === true) {
        prerelease = asString(entree.tag_name);
        break;
      }
    }
  }
  return { latest, prerelease };
}

function item(
  id: string | null,
  message: string | null,
  author: string | null,
  date: string | null,
  url: string | null
): GithubActivityItem | null {
  if (!id || !message || !url) {
    return null;
  }
  return {
    author: author ?? "Auteur inconnu",
    date: date ?? new Date().toISOString(),
    id,
    message,
    url,
  };
}

/** `GET /repos/{repo}/commits?per_page=5` — cinq sujets, dans l'ordre amont. */
export function normaliserCommits(brut: unknown): GithubActivityItem[] {
  if (!Array.isArray(brut)) {
    return [];
  }
  const items: GithubActivityItem[] = [];
  for (const entree of brut) {
    if (!isRecord(entree)) {
      continue;
    }
    const commit = isRecord(entree.commit) ? entree.commit : {};
    const auteur = isRecord(commit.author) ? commit.author : {};
    const poussee = item(
      asString(entree.sha),
      sujet(commit.message),
      asString(auteur.name),
      asString(auteur.date),
      asString(entree.html_url)
    );
    if (poussee) {
      items.push(poussee);
    }
    if (items.length === 5) {
      break;
    }
  }
  return items;
}

/**
 * `GET /users/{compte}/events/public` — PushEvents seulement.
 *
 * Une préversion (« v1.2.3 — 4 commits ») est la somme de plusieurs commits :
 * l'identifiant est donc celui du push ET de la ligne, et l'URL de commit est
 * reconstruite depuis le dépôt de l'événement.
 */
export function normaliserEvenements(brut: unknown): GithubActivityItem[] {
  if (!Array.isArray(brut)) {
    return [];
  }
  const items: GithubActivityItem[] = [];
  for (const entree of brut) {
    if (!isRecord(entree) || entree.type !== "PushEvent") {
      continue;
    }
    const payload = isRecord(entree.payload) ? entree.payload : {};
    const commits = Array.isArray(payload.commits) ? payload.commits : [];
    const acteur = isRecord(entree.actor) ? entree.actor : {};
    const nomDepot = isRecord(entree.repo) ? asString(entree.repo.name) : null;
    const depot = nomDepot?.split("/")[1];
    for (const poussée of commits) {
      if (!isRecord(poussée)) {
        continue;
      }
      const sha = asString(poussée.sha);
      const ligne = item(
        sha,
        sujet(poussée.message),
        asString(acteur.login) ?? asString(acteur.display_login),
        asString(entree.created_at),
        sha && depot ? `https://github.com/${depot}/commit/${sha}` : null
      );
      if (ligne) {
        items.push(ligne);
      }
      if (items.length === 5) {
        break;
      }
    }
    if (items.length === 5) {
      break;
    }
  }
  return items;
}

/** Enveloppe d'un succès : la valeur vient d'être lue, elle n'est pas ancienne. */
export function reponseGithub<T>(data: T | null): GithubWidget<T> {
  return {
    data,
    source: data === null ? "indisponible" : "github",
    stale: false,
    updatedAt: new Date().toISOString(),
  };
}

/** Enveloppe d'un échec de lecture, sans donnée — le composant ne rendra rien. */
export function indisponible<T>(motif: string): GithubWidget<T> {
  return {
    data: null,
    error: motif,
    source: "indisponible",
    stale: false,
    updatedAt: new Date().toISOString(),
  };
}

/*
 * Validateurs de charge utile. Le client ne fait pas confiance à la forme qu'il
 * reçoit : une réponse HTML d'erreur (page de déploiement, proxy d'entreprise)
 * passe par `response.json()` et lève, et une réponse JSON d'un autre service
 * passerait sans la garde — avec, dans les deux cas, un rendu qui pretendrait
 * avoir lu une mesure.
 */

function estChaineOuNul(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function estStats(value: unknown): value is GithubStats {
  return (
    isRecord(value) &&
    typeof value.stars === "number" &&
    Number.isFinite(value.stars) &&
    estChaineOuNul(value.release)
  );
}

export function estVersions(value: unknown): value is GithubReleases {
  return (
    isRecord(value) &&
    estChaineOuNul(value.latest) &&
    estChaineOuNul(value.prerelease)
  );
}

export function estCatalogueReleases(
  value: unknown
): value is GithubReleaseCatalog {
  return (
    isRecord(value) &&
    Array.isArray(value.releases) &&
    value.releases.every(
      (release) =>
        isRecord(release) &&
        typeof release.tagName === "string" &&
        typeof release.name === "string" &&
        typeof release.version === "string" &&
        (release.channel === "stable" || release.channel === "beta") &&
        typeof release.prerelease === "boolean" &&
        typeof release.publishedAt === "string" &&
        isAllowedGithubReleaseUrl(release.htmlUrl) &&
        Array.isArray(release.assets) &&
        release.assets.every(
          (asset) =>
            isRecord(asset) &&
            isSafeAssetName(asset.name) &&
            typeof asset.size === "number" &&
            Number.isFinite(asset.size) &&
            asset.size >= 0 &&
            isAllowedGithubDownloadUrl(asset.url)
        )
    )
  );
}

export function estActivite(value: unknown): value is GithubActivityItem[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entree) =>
        isRecord(entree) &&
        typeof entree.id === "string" &&
        typeof entree.message === "string" &&
        typeof entree.url === "string" &&
        typeof entree.date === "string" &&
        typeof entree.author === "string"
    )
  );
}
