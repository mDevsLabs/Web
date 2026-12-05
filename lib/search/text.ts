/**
 * ============================================================================
 * mAI SEARCH — NETTOYAGE DES TEXTES (lib/search/text.ts)
 * ============================================================================
 *
 * Les flux RSS (Google News, Bing) renvoient du HTML ENCODÉ DEUX FOIS :
 * `&lt;p&gt;Résumé&lt;/p&gt;` côté source, puis la description du flux est
 * elle-même ré-échappée. L'ancien nettoyage retirait les balises AVANT de
 * décoder : il ne voyait donc aucun `<`, laissait `&lt;a href="…"&gt;` dans le
 * texte, et l'interface affichait des balises brutes.
 *
 * Ici, on alterne décodage et suppression jusqu'à stabilité, puis on retire
 * les résidus (URL nues, attributs orphelins). Le résultat est du TEXTE PLAN,
 * borné, coupé sur une frontière de mot.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  laquo: "«",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  raquo: "»",
  rdquo: "”",
  rsquo: "’",
};

// Latin-1 : les flux français (Ouest-France, Le Monde, Bing FR) échappent les
// accents sous forme NOMMÉE (`&eacute;`), pas numérique. Sans cette table, le
// texte ressortait avec ses entités intactes.
const LATIN1_ENTITIES: [string, string][] = [
  ["aacute", "á"],
  ["agrave", "à"],
  ["acirc", "â"],
  ["atilde", "ã"],
  ["auml", "ä"],
  ["aring", "å"],
  ["aelig", "æ"],
  ["ccedil", "ç"],
  ["eacute", "é"],
  ["egrave", "è"],
  ["ecirc", "ê"],
  ["euml", "ë"],
  ["iacute", "í"],
  ["igrave", "ì"],
  ["icirc", "î"],
  ["iuml", "ï"],
  ["ntilde", "ñ"],
  ["oacute", "ó"],
  ["ograve", "ò"],
  ["ocirc", "ô"],
  ["otilde", "õ"],
  ["ouml", "ö"],
  ["oslash", "ø"],
  ["oelig", "œ"],
  ["szlig", "ß"],
  ["uacute", "ú"],
  ["ugrave", "ù"],
  ["ucirc", "û"],
  ["uuml", "ü"],
  ["yacute", "ý"],
  ["yuml", "ÿ"],
];
for (const [name, char] of LATIN1_ENTITIES) {
  NAMED_ENTITIES[name] = char;
  NAMED_ENTITIES[name[0].toUpperCase() + name.slice(1)] = char.toUpperCase();
}

function decodeOnce(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => {
      const replacement = NAMED_ENTITIES[name.toLowerCase()];
      return replacement === undefined ? match : replacement;
    });
}

/** Décode les entités HTML, y compris lorsqu'elles sont encodées plusieurs fois. */
export function decodeHtmlEntities(input: string): string {
  let out = String(input ?? "");
  for (let pass = 0; pass < 4; pass++) {
    const next = decodeOnce(out);
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * Nettoie un extrait de recherche : entités décodées, balises retirées,
 * URL et attributs orphelins supprimés, espaces normalisés.
 */
export function cleanSearchText(input: string | null | undefined): string {
  if (!input) return "";
  let out = String(input);

  // 4 passes suffisent : chaque passe décode un niveau d'échappement puis
  // retire les balises redevenues visibles.
  for (let pass = 0; pass < 4; pass++) {
    const next = decodeOnce(out)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]*>/g, " ");
    if (next === out) break;
    out = next;
  }

  out = decodeHtmlEntities(out)
    // URL nues ou en fin de phrase.
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/www\.\S+/gi, " ")
    // Attributs laissés par une balise mal formée (`href="…"`, `target=_blank`).
    .replace(
      /\b(?:href|src|target|rel|class|style|title|alt|aria-label)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
      " "
    )
    // Résidus de balises incomplètes (`<a`, `</li`, `>`).
    .replace(/<\/?[a-z][^>]*$/i, " ")
    .replace(/[<>]/g, " ")
    // Ponctuation HTML isolée par la suppression des balises.
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();

  return out;
}

/**
 * Nettoie puis borne un texte. La coupe tombe sur un espace, jamais au milieu
 * d'un mot, et se termine par une ellipse.
 */
export function cleanSearchSnippet(
  input: string | null | undefined,
  maxChars = 320
): string {
  const text = cleanSearchText(input);
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars - 1);
  const cut = slice.lastIndexOf(" ");
  return `${(cut > maxChars * 0.6 ? slice.slice(0, cut) : slice).trimEnd()}…`;
}

/** Date relative lisible (« il y a 3 h »), ou chaîne vide si illisible. */
export function formatRelativeAge(
  value: string | null | undefined,
  now: number = Date.now()
): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const parsed = new Date(raw).getTime();
  if (!Number.isFinite(parsed)) return "";
  const deltaMs = Math.max(0, now - parsed);
  const minutes = Math.round(deltaMs / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `il y a ${days} j`;
  const weeks = Math.round(days / 7);
  if (weeks < 5) return `il y a ${weeks} sem.`;
  const months = Math.round(days / 30);
  if (months < 12) return `il y a ${months} mois`;
  return `il y a ${Math.round(days / 365)} an${days >= 730 ? "s" : ""}`;
}
