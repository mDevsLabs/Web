import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import type { DocMetadata } from "@/lib/site/text-utils";

export type { DocMetadata };

// Cache mémoire pour éviter la relecture synchrone systématique du disque sur chaque appel.
let cachedDocs: DocMetadata[] | null = null;

function resolveDocsDirectory(): string {
  const candidates = [
    path.join(process.cwd(), "apps", "site", "docs", "documentation"),
    path.resolve(import.meta.dirname, "../../apps/site/docs/documentation"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

const CATEGORY_ORDER_MAP: Record<string, number> = {
  API: 1,
  Applications: 2,
  "Modèles d'IA": 3,
  Guides: 4,
  Architecture: 5,
};

/**
 * Récupère la liste de tous les documents triés par catégorie, puis par ordre/titre.
 * Source partagée depuis `apps/site/docs/documentation` pour éviter la duplication.
 */
export function getAllDocs(): DocMetadata[] {
  if (cachedDocs) {
    return cachedDocs;
  }

  const docsDirectory = resolveDocsDirectory();
  if (!fs.existsSync(docsDirectory)) {
    return [];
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
