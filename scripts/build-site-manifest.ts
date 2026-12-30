/**
 * Précompile le manifeste du contenu éditorial du Site et du journal des
 * versions dans `lib/site/content-manifest.generated.json`.
 *
 * POURQUOI CE SCRIPT
 *
 * Sur Cloudflare Workers il n'existe pas de système de fichiers runtime
 * (`node:fs`), et sur Workers Free le budget CPU est plafonné à 10 ms par
 * requête. Précompiler les articles, la documentation, les fiches modèles et
 * les journaux de version au moment du build supprime toute lecture disque et
 * tout parsing Markdown/YAML synchrone à l'exécution (sur Cloudflare comme sur
 * Vercel).
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";
import {
  parseProjectChangelog,
  parseRootChangelogVersions,
} from "../lib/site/changelog-parser";
import type {
  GeneratedSiteContentManifest,
  ManifestNewsArticle,
  ManifestNewsAttachment,
} from "../lib/site/content-manifest-types";
import { modelsData } from "../lib/site/models-data";
import { type DocMetadata, formatFileSizeFr } from "../lib/site/text-utils";

const ROOT = process.cwd();
const OUTPUT_PATH = path.resolve(
  ROOT,
  "lib",
  "site",
  "content-manifest.generated.mjs"
);
const OUTPUT_DTS_PATH = path.resolve(
  ROOT,
  "lib",
  "site",
  "content-manifest.generated.d.mts"
);

const DEFAULT_IMAGE = "https://upload.fs.fr/6iSzjnfokS.png";
const ATTACHMENT_FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/i;
const CATEGORY_ORDER_MAP: Record<string, number> = {
  Applications: 1,
  Architecture: 5,
  "Fiches modèles": 3,
  Guides: 4,
  "Modèles d'IA": 2,
};

function isSafeSlug(baseDir: string, slug: string): boolean {
  if (!slug || slug.length > 160) {
    return false;
  }
  if (
    slug.includes("/") ||
    slug.includes("\\") ||
    slug.includes("..") ||
    slug.includes("\0")
  ) {
    return false;
  }
  const resolved = path.resolve(path.join(baseDir, slug));
  return resolved.startsWith(path.resolve(baseDir) + path.sep);
}

function readNewsAttachment(
  newsAssetsDir: string,
  slug: string,
  raw: unknown
): ManifestNewsAttachment | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const { detail, file, label } = raw as Record<string, unknown>;
  if (typeof file !== "string") {
    return null;
  }
  const fileName = file.trim();
  if (!ATTACHMENT_FILE_PATTERN.test(fileName)) {
    return null;
  }

  let fileSize = 0;
  try {
    const stats = statSync(path.join(newsAssetsDir, slug, fileName));
    if (stats.isFile()) {
      fileSize = stats.size;
    }
  } catch {
    // Asset PDF absent : la mention de taille est simplement omise.
  }

  const mentions: string[] = [];
  if (typeof detail === "string" && detail.trim()) {
    mentions.push(detail.trim());
  }
  const sizeLabel = formatFileSizeFr(fileSize);
  if (sizeLabel) {
    mentions.push(sizeLabel);
  }

  return {
    detail: mentions.length > 0 ? mentions.join(" · ") : undefined,
    fileName,
    label:
      typeof label === "string" && label.trim()
        ? label.trim()
        : "Télécharger le PDF",
    url: `/site/news/${encodeURIComponent(slug)}/${fileName}`,
  };
}

function collectNewsArticles(): ManifestNewsArticle[] {
  const newsDir = path.join(ROOT, "lib", "content", "site", "news");
  const newsAssetsDir = path.join(ROOT, "public", "site", "news");
  if (!existsSync(newsDir)) {
    return [];
  }

  const articles: ManifestNewsArticle[] = [];
  for (const slug of readdirSync(newsDir)) {
    if (!isSafeSlug(newsDir, slug)) {
      continue;
    }
    const articleDir = path.join(newsDir, slug);
    if (!statSync(articleDir).isDirectory()) {
      continue;
    }
    const jsonPath = path.join(articleDir, "index.json");
    const mdPath = path.join(articleDir, "index.md");
    if (!(existsSync(jsonPath) && existsSync(mdPath))) {
      continue;
    }
    try {
      const metadata = JSON.parse(readFileSync(jsonPath, "utf8")) as Record<
        string,
        unknown
      >;
      const attachment = readNewsAttachment(newsAssetsDir, slug, metadata.pdf);
      const visibility =
        metadata.visibility === "featured" ||
        metadata.visibility === "standard" ||
        metadata.visibility === "hidden"
          ? metadata.visibility
          : undefined;
      articles.push({
        attachment: attachment ?? undefined,
        category:
          (typeof metadata.category === "string" && metadata.category) ||
          (typeof metadata.label === "string" ? metadata.label : undefined),
        content: readFileSync(mdPath, "utf8"),
        date:
          typeof metadata.date === "string" && metadata.date
            ? metadata.date
            : "Date inconnue",
        description:
          typeof metadata.description === "string" ? metadata.description : "",
        image:
          typeof metadata.image === "string" && metadata.image
            ? metadata.image
            : DEFAULT_IMAGE,
        imageType: metadata.imageType === "video" ? "video" : undefined,
        label: typeof metadata.label === "string" ? metadata.label : undefined,
        pinned: metadata.pinned === true,
        slug,
        title:
          typeof metadata.title === "string" && metadata.title
            ? metadata.title
            : "Sans titre",
        visibility,
      });
    } catch (error) {
      console.error(
        `[site-manifest] Article ignoré (index.json illisible) : ${slug}`,
        error
      );
    }
  }

  return articles.sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date)
  );
}

function walkDocsDir(dir: string, baseDir: string): DocMetadata[] {
  const docs: DocMetadata[] = [];
  if (!existsSync(dir)) {
    return docs;
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      docs.push(...walkDocsDir(fullPath, baseDir));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      try {
        const raw = readFileSync(fullPath, "utf8");
        const { content, data } = matter(raw);
        const relativePath = path.relative(baseDir, fullPath);
        let category = typeof data.category === "string" ? data.category : "";
        if (!category) {
          const dirname = path.dirname(relativePath);
          if (dirname === ".") {
            category = "Général";
          } else {
            category = dirname
              .replace(/\\/g, "/")
              .split("/")
              .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
              .join(" - ");
          }
        }
        docs.push({
          category,
          content,
          description:
            typeof data.description === "string" ? data.description : "",
          order: typeof data.order === "number" ? data.order : 999,
          slug: relativePath.replace(/\\/g, "/").replace(/\.md$/, ""),
          title:
            typeof data.title === "string" && data.title
              ? data.title
              : entry.name.replace(/\.md$/, ""),
        });
      } catch (error) {
        console.error(
          `[site-manifest] Document ignoré (lecture impossible) : ${fullPath}`,
          error
        );
      }
    }
  }
  return docs;
}

function collectDocs(): DocMetadata[] {
  const docsDir = path.join(ROOT, "lib", "content", "documentation");
  const docs = walkDocsDir(docsDir, docsDir);
  return docs.sort((a, b) => {
    const catOrderA = CATEGORY_ORDER_MAP[a.category] ?? 99;
    const catOrderB = CATEGORY_ORDER_MAP[b.category] ?? 99;
    if (catOrderA !== catOrderB) {
      return catOrderA - catOrderB;
    }
    if (a.order !== b.order) {
      return a.order - b.order;
    }
    return a.title.localeCompare(b.title, "fr");
  });
}

function collectModelReadmes(): Record<string, string> {
  const siteContentDir = path.join(ROOT, "lib", "content", "site");
  const readmes: Record<string, string> = {};
  for (const model of modelsData) {
    const readmePath = path.join(siteContentDir, model.id, "README.md");
    readmes[model.id] = existsSync(readmePath)
      ? readFileSync(readmePath, "utf8")
      : "";
  }
  return readmes;
}

function collectSiteChangelogs() {
  const readRaw = (folder: string): string => {
    const filePath = path.join(
      ROOT,
      "lib",
      "content",
      "site",
      folder,
      "changelog",
      "CHANGELOG.md"
    );
    return existsSync(filePath) ? readFileSync(filePath, "utf8") : "";
  };

  const mAIRaw = readRaw("mai");
  const mSearchRaw = readRaw("msearch");
  return {
    mAI: parseProjectChangelog(
      mAIRaw,
      "mAI",
      "text-purple-600",
      "bg-purple-50"
    ),
    mAIRaw,
    mSearch: parseProjectChangelog(
      mSearchRaw,
      "mSearch",
      "text-blue-600",
      "bg-blue-50"
    ),
    mSearchRaw,
  };
}

function collectRootChangelog() {
  const changelogPath = path.join(ROOT, "CHANGELOG.md");
  if (!existsSync(changelogPath)) {
    return [];
  }
  const markdown = readFileSync(changelogPath, "utf8");
  return parseRootChangelogVersions(markdown);
}

async function main() {
  const manifest: GeneratedSiteContentManifest = {
    articles: collectNewsArticles(),
    changelogs: collectSiteChangelogs(),
    docs: collectDocs(),
    generatedAt: new Date().toISOString(),
    modelReadmes: collectModelReadmes(),
    rootChangelogVersions: collectRootChangelog(),
  };

  const mjsSource = `// Fichier généré automatiquement par scripts/build-site-manifest.ts — ne pas éditer à la main.\nexport const siteContentManifest = ${JSON.stringify(manifest)};\n`;
  const dtsSource = `// Fichier généré automatiquement par scripts/build-site-manifest.ts — ne pas éditer à la main.\nimport type { GeneratedSiteContentManifest } from "./content-manifest-types";\n\nexport declare const siteContentManifest: GeneratedSiteContentManifest;\n`;

  await writeFile(OUTPUT_PATH, mjsSource, "utf8");
  await writeFile(OUTPUT_DTS_PATH, dtsSource, "utf8");
  console.log(
    `[site-manifest] Généré ${path.relative(ROOT, OUTPUT_PATH)} (${manifest.articles.length} articles, ${manifest.docs.length} docs, ${Object.keys(manifest.modelReadmes).length} fiches modèles, ${manifest.rootChangelogVersions.length} versions).`
  );
}

main().catch((error) => {
  console.error("[site-manifest] Échec de génération :", error);
  process.exit(1);
});
