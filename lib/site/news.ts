import fs from "node:fs";
import path from "node:path";
import { cacheLife, cacheTag } from "next/cache";
import { getSiteContentManifest } from "@/lib/site/content-manifest";
import { formatFileSizeFr } from "@/lib/site/text-utils";

const DEFAULT_IMAGE = "https://upload.fs.fr/6iSzjnfokS.png";

export type NewsVisibility = "featured" | "standard" | "hidden";

/** Document attaché à un article (dossier de presse, PDF de l'annonce). */
export type NewsAttachment = {
  /** Nom proposé au téléchargement (valeur de l'attribut `download`). */
  fileName: string;
  /** Libellé du bouton. */
  label: string;
  /** Mention secondaire : format et poids réels du fichier. */
  detail?: string;
  /** URL publique du fichier, servie par `public/site/news`. */
  url: string;
};

export type NewsArticle = {
  slug: string;
  title: string;
  description: string;
  date: string;
  label?: string;
  /** Catégorie de l'article (repli sur `label` si absente). */
  category?: string;
  visibility?: NewsVisibility;
  /** Article épinglé : mis à l'avant (tri `pinned` d'abord, puis date décroissante). */
  pinned: boolean;
  image?: string;
  /** Force le type de média de couverture (sinon détection par extension). */
  imageType?: "image" | "video";
  /** Document téléchargeable, absent si l'article n'en déclare pas. */
  attachment?: NewsAttachment;
  content: string;
};

const newsDirectory = path.join(process.cwd(), "lib/content/site/news");
/**
 * Les documents joints sont des assets statiques, pas des fichiers lus par le
 * loader : ils vivent dans `public/site/news/<slug>/` et sont donc servis par
 * le serveur de fichiers. Les deux arbres sont parallèles par construction
 * (`lib/content/site/news/<slug>/index.json` décrit, `public/site/news/<slug>/`
 * expose), et seul le second est déployé.
 */
const newsAssetsDirectory = path.join(process.cwd(), "public/site/news");

/**
 * Nom de fichier strictement plat : il est concaténé dans une URL publique, donc
 * un séparateur ou un `..` ferait remonter la requête hors de `/site/news`.
 * Interdit aussi le point initial, qui ne servirait qu'à cacher le fichier.
 */
const attachmentFilePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/i;

export function isSafeNewsSlug(slug: string): boolean {
  if (!slug || slug.length > 160) return false;
  if (
    slug.includes("/") ||
    slug.includes("\\") ||
    slug.includes("..") ||
    slug.includes("\0")
  )
    return false;
  const resolved = path.resolve(path.join(newsDirectory, slug));
  return resolved.startsWith(path.resolve(newsDirectory) + path.sep);
}

/** Poids réel du fichier, ou `null` s'il est absent du build (asset non tracé). */
function attachmentSize(slug: string, fileName: string): number | null {
  try {
    const stats = fs.statSync(path.join(newsAssetsDirectory, slug, fileName));
    return stats.isFile() ? stats.size : null;
  } catch {
    return null;
  }
}

/**
 * Lit le bloc `pdf` d'un `index.json`.
 *
 * Une entrée illisible retire le bouton, elle ne fait jamais tomber l'article :
 * les métadonnées sont éditoriales, mais `file` devient une URL publique et un
 * contenu tronqué ou malformé ne doit pas rendre `/news/<slug>` illisible. Le
 * poids affiché est mesuré sur le disque plutôt que recopié dans le JSON, pour
 * qu'un PDF remplacé ne laisse pas un « 388 Ko » faux sous le bouton.
 */
function readAttachment(slug: string, raw: unknown): NewsAttachment | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const { file, label, detail } = raw as Record<string, unknown>;
  if (typeof file !== "string") {
    return null;
  }
  const fileName = file.trim();
  if (!attachmentFilePattern.test(fileName)) {
    return null;
  }

  const mentions: string[] = [];
  if (typeof detail === "string" && detail.trim()) {
    mentions.push(detail.trim());
  }
  const size = formatFileSizeFr(attachmentSize(slug, fileName) ?? 0);
  if (size) {
    mentions.push(size);
  }

  return {
    detail: mentions.length > 0 ? mentions.join(" · ") : undefined,
    fileName,
    label:
      typeof label === "string" && label.trim()
        ? label.trim()
        : "Télécharger le PDF",
    // `slug` a déjà été validé par `isSafeNewsSlug`, `fileName` par le motif ci-dessus.
    url: `/site/news/${encodeURIComponent(slug)}/${fileName}`,
  };
}

function readArticle(slug: string): NewsArticle | null {
  if (!isSafeNewsSlug(slug)) return null;
  const articlePath = path.join(newsDirectory, slug);

  if (!fs.existsSync(articlePath) || !fs.statSync(articlePath).isDirectory()) {
    return null;
  }

  const jsonPath = path.join(articlePath, "index.json");
  const mdPath = path.join(articlePath, "index.md");

  if (!fs.existsSync(jsonPath) || !fs.existsSync(mdPath)) {
    return null;
  }

  try {
    const metadata = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    return {
      attachment: readAttachment(slug, metadata.pdf) ?? undefined,
      category: metadata.category || metadata.label,
      content: fs.readFileSync(mdPath, "utf8"),
      date: metadata.date || "Date inconnue",
      description: metadata.description || "",
      image: metadata.image || DEFAULT_IMAGE,
      imageType: metadata.imageType === "video" ? "video" : undefined,
      label: metadata.label,
      slug,
      title: metadata.title || "Sans titre",
      // Épinglé : booléen strict. `true` uniquement ; absent/illisible = false.
      pinned: metadata.pinned === true,
      visibility: metadata.visibility,
    };
  } catch (e) {
    console.error(`Failed to parse index.json for article ${slug}`, e);
    return null;
  }
}

/**
 * Articles lus et parsés une seule fois par processus.
 *
 * `getNewsArticles()` est appelé par le layout `/site` à chaque requête ; les
 * relire et re-parser le disque (JSON + Markdown par article) ne pouvait rien
 * apprendre avant le déploiement suivant. `null` distingue « pas encore lu »
 * d'un dossier réellement vide.
 */
let cachedArticles: NewsArticle[] | null = null;

function loadAllNewsArticles(): NewsArticle[] {
  if (cachedArticles) {
    return cachedArticles;
  }
  const manifest = getSiteContentManifest();
  if (manifest && manifest.articles.length > 0) {
    cachedArticles = manifest.articles;
    return cachedArticles;
  }
  try {
    if (!fs.existsSync(newsDirectory)) {
      cachedArticles = [];
      return cachedArticles;
    }

    const articles: NewsArticle[] = [];
    for (const slug of fs.readdirSync(newsDirectory)) {
      const article = readArticle(slug);
      if (article) articles.push(article);
    }

    // Tri STABLE : articles épinglés d'abord (« mise à l'avant »), puis date
    // ISO décroissante. L'ordre relatif intra-groupe est préservé.
    cachedArticles = articles.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date)
    );
    return cachedArticles;
  } catch {
    cachedArticles = [];
    return cachedArticles;
  }
}

/**
 * Indique si une date d'article ISO (`YYYY-MM-DD`) est publiable à l'instant
 * donné (Q4 / NET-17 : pas d'affichage anticipé des articles futurs). Les dates
 * invalides ou absentes restent considérées comme non filtrées.
 */
export function isPublishedNewsDate(
  date: string,
  now: Date = new Date()
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return true;
  }
  const todayIso = now.toISOString().slice(0, 10);
  return date <= todayIso;
}

/** Tous les articles, y compris les articles masqués (visibility: hidden). */
export function getAllNewsArticles(): NewsArticle[] {
  return loadAllNewsArticles();
}

/** Articles visibles dans les listes (les articles `hidden` ou futurs sont exclus). */
export function getNewsArticles(now: Date = new Date()): NewsArticle[] {
  return getAllNewsArticles().filter(
    (article) =>
      article.visibility !== "hidden" && isPublishedNewsDate(article.date, now)
  );
}

/** Variante mise en cache Next `"use cache"` (profil `hours`, tag `news`). */
export async function getCachedNewsArticles(): Promise<NewsArticle[]> {
  "use cache";
  if (!process.env.VITEST) {
    cacheLife("hours");
    cacheTag("news");
  }
  return getNewsArticles();
}

export function getNewsArticle(slug: string): NewsArticle | null {
  return loadAllNewsArticles().find((article) => article.slug === slug) ?? null;
}

/** Catégories uniques des articles visibles, triées alphabétiquement. */
export function getNewsCategories(): string[] {
  const categories = new Set<string>();
  for (const article of getNewsArticles()) {
    if (article.category) categories.add(article.category);
  }
  return [...categories].sort((a, b) => a.localeCompare(b, "fr"));
}
