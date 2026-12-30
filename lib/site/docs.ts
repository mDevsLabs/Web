import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { getSiteContentManifest } from "@/lib/site/content-manifest";
import type { DocMetadata } from "@/lib/site/text-utils";

export type { DocMetadata };

// Cache mémoire pour éviter la relecture synchrone systématique du disque sur chaque appel.
let cachedDocs: DocMetadata[] | null = null;

// Chemin statiquement ancré sur `lib/content/documentation` pour que
// Turbopack trace uniquement ce sous-dossier et évite `import.meta.dirname`
// (indéfini en contexte bundlé).
const docsDirectory = path.join(
  process.cwd(),
  "lib",
  "content",
  "documentation"
);

const CATEGORY_ORDER_MAP: Record<string, number> = {
  Applications: 1,
  "Modèles d'IA": 2,
  "Fiches modèles": 3,
  Guides: 4,
  Architecture: 5,
};

/**
 * Récupère la liste de tous les documents triés par catégorie, puis par ordre/titre.
 * Source unique dans `lib/content/documentation`.
 */
export function getAllDocs(): DocMetadata[] {
  if (cachedDocs) {
    return cachedDocs;
  }

  const manifest = getSiteContentManifest();
  if (manifest && manifest.docs.length > 0) {
    cachedDocs = manifest.docs;
    return cachedDocs;
  }

  try {
    if (!fs.existsSync(docsDirectory)) {
      cachedDocs = [];
      return cachedDocs;
    }

    const docs = walkDocs(docsDirectory, docsDirectory);

    docs.sort((a, b) => {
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

    cachedDocs = docs;
    return cachedDocs;
  } catch {
    cachedDocs = [];
    return cachedDocs;
  }
}

export function walkDocs(dir: string, baseDir: string): DocMetadata[] {
  let docs: DocMetadata[] = [];
  if (!fs.existsSync(dir)) return docs;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      docs = docs.concat(walkDocs(path.join(dir, entry.name), baseDir));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      const fullPath = path.join(dir, entry.name);

      try {
        const fileContents = fs.readFileSync(fullPath, "utf8");
        const { data, content } = matter(fileContents);

        const relativePath = path.relative(baseDir, fullPath);
        let category = data.category;
        if (!category) {
          const dirname = path.dirname(relativePath);
          if (dirname === ".") {
            category = "Général";
          } else {
            category = dirname
              .replace(/\\/g, "/")
              .split("/")
              .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
              .join(" - ");
          }
        }

        docs.push({
          category,
          content,
          description: data.description || "",
          order: typeof data.order === "number" ? data.order : 999,
          slug: relativePath.replace(/\\/g, "/").replace(/\.md$/, ""),
          title: data.title || entry.name.replace(/\.md$/, ""),
        });
      } catch (error) {
        console.error(
          `[site/docs] Fichier ignoré (lecture/parsing impossible) : ${fullPath}`,
          error
        );
      }
    }
  }
  return docs;
}
