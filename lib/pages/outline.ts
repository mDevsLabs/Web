// Sommaire de lecture d'une page Markdown.
//
// Module pur, sans DOM : le sommaire se calcule à partir de la même source que
// le document, y compris dans un test Node. Les titres placés dans un bloc de
// code ne sont pas des sections et ne doivent donc jamais apparaître.

export type PageOutlineItem = {
  id: string;
  level: 1 | 2 | 3;
  text: string;
};

const TITRE_ATX = /^(#{1,3})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const CLOTURE_CODE = /^[ \t]{0,3}(`{3,}|~{3,})/;

/** Retire le balisage inline pour obtenir le libellé lisible d'un titre. */
function texteTitre(source: string): string {
  return source
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Identifiant stable et lisible : accents translittérés, apostrophes retirées,
 * tout le reste réduit à des tirets. Le suffixe `-2`, `-3`… évite qu'un second
 * titre identique pointe vers le premier.
 */
export function pageHeadingId(text: string, used?: Set<string>): string {
  const base =
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "section";
  if (!used) {
    return base;
  }
  let id = base;
  let suffix = 2;
  while (used.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(id);
  return id;
}

/**
 * Liste les titres de niveau 1 à 3 dans l'ordre du document.
 *
 * L'analyse est volontairement ligne par ligne : elle n'a besoin ni de
 * markdown-it ni d'un éditeur, et les blocs de code sont ignorés.
 */
export function pageMarkdownOutline(markdown: string): PageOutlineItem[] {
  const items: PageOutlineItem[] = [];
  const used = new Set<string>();
  let fence: string | null = null;

  for (const line of (markdown ?? "").split(/\r?\n/)) {
    const fenceMatch = CLOTURE_CODE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]?.[0] ?? "";
      if (!fence) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      continue;
    }
    if (fence) {
      continue;
    }
    const match = TITRE_ATX.exec(line);
    if (!match) {
      continue;
    }
    const level = match[1]?.length;
    if (level !== 1 && level !== 2 && level !== 3) {
      continue;
    }
    const text = texteTitre(match[2] ?? "");
    if (!text) {
      continue;
    }
    items.push({ id: pageHeadingId(text, used), level, text });
  }

  return items;
}
