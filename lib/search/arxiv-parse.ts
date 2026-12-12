// Parseur Atom d'arXiv — pur et client-safe.
//
// Le moteur de recherche et le plugin arXiv lisent le MÊME flux
// (`export.arxiv.org/api/query`). Deux parseurs divergeraient sur les entités
// XML ou sur les identifiants versionnés, et l'interface afficherait deux
// formes différentes du même article. Le parseur vit donc ici, sans accès
// réseau ni dépendance serveur.

export type ArxivEntry = {
  authors: string[];
  categories: string[];
  /** Identifiant court, sans suffixe de version (`2401.12345`). */
  id: string;
  pdfUrl: string;
  published: string;
  summary: string;
  title: string;
  updated: string;
  url: string;
};

/** Décode les entités que l'API Atom produit réellement. */
export function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\s+/g, " ")
    .trim();
}

function matchTag(block: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(
    block
  );
  return match?.[1] ? decodeXmlEntities(match[1]) : "";
}

/**
 * Nombre total de résultats annoncé par le flux OpenSearch, quand il est
 * présent. Sert à calculer `hasMore` sans inventer une page suivante.
 */
export function parseArxivTotalResults(xml: string): number | null {
  const match = /<opensearch:totalResults[^>]*>(\d+)</i.exec(xml);
  if (!match?.[1]) return null;
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) ? total : null;
}

/**
 * Extrait les entrées d'un flux Atom arXiv.
 *
 * Un article sans identifiant ou sans titre est écarté : il ne peut ni être
 * cité ni être ouvert. Les versions (`v1`, `v2`) sont retirées de
 * l'identifiant pour que deux versions du même préprint ne comptent pas deux
 * fois dans une liste.
 */
export function parseArxivAtom(xml: string): ArxivEntry[] {
  const entries: ArxivEntry[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1] ?? "";
    const rawId = matchTag(block, "id");
    const shortId = rawId
      .replace(/^https?:\/\/arxiv\.org\/abs\//i, "")
      .replace(/v\d+$/, "");
    const title = matchTag(block, "title");
    if (!shortId || !title) {
      continue;
    }

    const authors = [...block.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/gi)]
      .slice(0, 12)
      .map((item) => decodeXmlEntities(item[1] ?? ""))
      .filter(Boolean);

    const categories = [...block.matchAll(/<category[^>]*term="([^"]+)"/gi)]
      .slice(0, 8)
      .map((item) => item[1] ?? "")
      .filter(Boolean);

    entries.push({
      authors,
      categories,
      id: shortId,
      pdfUrl: `https://arxiv.org/pdf/${shortId}`,
      published: matchTag(block, "published"),
      summary: matchTag(block, "summary"),
      title,
      updated: matchTag(block, "updated"),
      url: `https://arxiv.org/abs/${shortId}`,
    });
  }
  return entries;
}
