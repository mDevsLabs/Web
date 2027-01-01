/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — RICH SANITIZER (src/components/common/richSanitizer.ts)
 * Assainissement DOMPurify du HTML riche : allowlist stricte (contenu, KaTeX +
 * MathML, tables), filtrage des classes (anti-hooks CSS type Tailwind) et des
 * styles inline (propriétés KaTeX uniquement, couleurs en hexadécimal).
 * ============================================================================
 */

import DOMPurify from "dompurify";
import { escapeHtml, isRichHtml } from "@/components/vibe/common/richTextUtils";

const ALLOWED_TAGS = [
  // Structure & typographie
  "p",
  "br",
  "div",
  "span",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "strike",
  "del",
  "mark",
  "sub",
  "sup",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "a",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  // KaTeX (HTML + MathML) — semantics/annotation explicitement autorisés,
  // sinon DOMPurify « hoiste » leur contenu TeX en texte visible.
  "math",
  "semantics",
  "annotation",
  "annotation-xml",
  "none",
  "mprescripts",
  "mrow",
  "mi",
  "mo",
  "mn",
  "ms",
  "mtext",
  "mspace",
  "mstyle",
  "merror",
  "menclose",
  "mfenced",
  "mglyph",
  "mlabeledtr",
  "mfrac",
  "msqrt",
  "mroot",
  "mover",
  "munder",
  "munderover",
  "msub",
  "msup",
  "msubsup",
  "mmultiscripts",
  "mpadded",
  "mphantom",
  "mtable",
  "mtr",
  "mtd",
];

const ALLOWED_ATTR = [
  "href",
  "target",
  "rel",
  "class",
  "style",
  // Références de Livres (@livre) insérées par l'éditeur
  "data-book-id",
  // Attributs MathML émis par KaTeX
  "xmlns",
  "encoding",
  "display",
  "displaystyle",
  "mathvariant",
  "mathcolor",
  "mathbackground",
  "mathsize",
  "columnalign",
  "rowalign",
  "columnspan",
  "rowspan",
  "rowlines",
  "columnlines",
  "rowspacing",
  "columnspacing",
  "stretchy",
  "fence",
  "separator",
  "largeop",
  "movablelimits",
  "accent",
  "accentunder",
  "linethickness",
  "width",
  "height",
  "depth",
  "lspace",
  "rspace",
  "minsize",
  "maxsize",
  "scriptlevel",
  "numalign",
  "denomalign",
  "lquote",
  "rquote",
];

// Classes autorisées : KaTeX (+ classes nues de sa mise en page), highlight.js,
// langage de code, palette Vibe et lien riche. Tout le reste est retiré.
const ALLOWED_CLASS_RE =
  /^(?:katex|katex-[\w-]+|hljs|hljs-[\w-]+|language-[\w-]+|vibe-color-(?:rouge|orange|ambre|vert|emeraude|bleu|violet|rose|gris)|rich-link|base|strut|vlist|vlist-t|vlist-r|vlist-s|pstrut|sizing|reset-size\d+|mtight|mord|mop|mbin|mrel|mopen|mclose|mpunct|minner|mspace|mathnormal|mathdefault|mtext|mfrac|frac-line|sqrt|mroot|delimsizing[\w-]*|nulldelimiter|delimcenter|accent[\w-]*|op|op-symbol|large-op|small-op|mathop|boxpad|col-align-[\w-]+|vertical-separator|arraycolsep|hline|newline|frac|dfrac|binom|dots|cdots|ldots)$/i;

// Propriétés CSS inline tolérées (mise en page KaTeX essentiellement).
const ALLOWED_STYLE_PROPS = new Set([
  "height",
  "vertical-align",
  "margin",
  "margin-left",
  "margin-right",
  "margin-top",
  "margin-bottom",
  "padding",
  "padding-left",
  "padding-right",
  "padding-top",
  "padding-bottom",
  "top",
  "bottom",
  "left",
  "right",
  "width",
  "min-width",
  "max-width",
  "font-size",
  "line-height",
  "position",
  "display",
  "overflow",
  "overflow-x",
  "overflow-y",
  "white-space",
  "border-width",
  "border-top-width",
  "border-bottom-width",
  "border-left-width",
  "border-right-width",
  "border-style",
  "border-color",
  "color",
  "background-color",
]);
const STYLE_VALUE_RE = /^[#%(),.\w\s+-]*$/;
const STYLE_HEX_RE = /^#[0-9a-f]{3,8}$/i;

// M-46 : ces propriétés ne sont légitimes que pour la mise en page interne de
// KaTeX, qui positionne ses boîtes en absolu. Sur un élément libre d'un
// message (y compris si l'utilisateur forge `<span class="katex">`),
// `position:absolute` + `top/left` sort le contenu du flux et recouvre
// l'interface (UI redressing).
//
// On ne fait donc JAMAIS confiance à `.katex` issu du HTML utilisateur :
// - `userPurifier` interdit systématiquement `KATEX_ONLY_STYLE_PROPS`.
// - Seul `registerTrustedKatexHtml`, appelé exclusivement sur la sortie de
//   `katex.renderToString(..., { trust: false })`, passe par `katexPurifier`
//   et produit un jeton éphémère non devinable (CSPRNG 128 bits), réinjecté
//   APRÈS l'assainissement complet du HTML utilisateur.
const KATEX_ONLY_STYLE_PROPS = new Set([
  "position",
  "top",
  "bottom",
  "left",
  "right",
  "width",
  "height",
]);

function generateKatexSlotSecret(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const KATEX_SLOT_SECRET = generateKatexSlotSecret();
const KATEX_SLOT_PREFIX = `VIBEKATEXSLOT${KATEX_SLOT_SECRET}`;
const KATEX_SLOT_RE = new RegExp(`${KATEX_SLOT_PREFIX}_(\\d+)_END`, "g");
const MAX_TRUSTED_KATEX_ENTRIES = 500;
let katexSlotSeq = 0;
const trustedKatexSlots = new Map<string, string>();

// Instances LOCALEMENT créées : `DOMPurify.addHook` sur l'export par défaut
// installe le hook sur le singleton du module, donc sur TOUS les appels
// DOMPurify de la page — y compris `sanitizeSvg` (diagram-card) et l'éditeur.
type VibePurifier = ReturnType<typeof DOMPurify>;
let vibeUserPurifier: VibePurifier | null = null;
let vibeKatexPurifier: VibePurifier | null = null;

function createConfiguredPurifier(
  allowKatexLayout: boolean
): VibePurifier | null {
  if (typeof window === "undefined") {
    return null;
  }
  const purifier = DOMPurify(window);
  if (
    typeof purifier?.addHook !== "function" ||
    typeof purifier?.sanitize !== "function"
  ) {
    return null;
  }
  purifier.addHook("uponSanitizeAttribute", (_node, data) => {
    if (data.attrName === "style") {
      const declarations = String(data.attrValue)
        .split(";")
        .filter((d) => d.trim());
      if (declarations.length === 0) {
        data.keepAttr = false;
        return;
      }
      const keep = declarations.every((declaration) => {
        const sep = declaration.indexOf(":");
        if (sep < 0) return false;
        const prop = declaration.slice(0, sep).trim().toLowerCase();
        const value = declaration.slice(sep + 1).trim();
        if (!ALLOWED_STYLE_PROPS.has(prop) || !value || value.length > 60)
          return false;
        // Hors sortie KaTeX authentifiée par jeton, aucune propriété de
        // positionnement/dimension n'est retenue — même dans un `<span class="katex">`
        // fourni par l'utilisateur.
        if (KATEX_ONLY_STYLE_PROPS.has(prop) && !allowKatexLayout) {
          return false;
        }
        if (prop === "position" && !/^(relative|absolute)$/.test(value))
          return false;
        if (
          (prop === "color" || prop === "background-color") &&
          !STYLE_HEX_RE.test(value)
        ) {
          return false;
        }
        return STYLE_VALUE_RE.test(value);
      });
      if (!keep) data.keepAttr = false;
    } else if (data.attrName === "class") {
      const kept = String(data.attrValue)
        .split(/\s+/)
        .filter((cls) => cls && ALLOWED_CLASS_RE.test(cls));
      if (kept.length === 0) data.keepAttr = false;
      else data.attrValue = kept.join(" ");
    }
  });
  return purifier;
}

function getUserPurifier(): VibePurifier | null {
  if (!vibeUserPurifier) {
    vibeUserPurifier = createConfiguredPurifier(false);
  }
  return vibeUserPurifier;
}

function getKatexPurifier(): VibePurifier | null {
  if (!vibeKatexPurifier) {
    vibeKatexPurifier = createConfiguredPurifier(true);
  }
  return vibeKatexPurifier;
}

/**
 * Enregistre un fragment HTML **exclusivement produit par KaTeX**
 * (`renderToString` avec `trust: false`) et renvoie un marqueur opaque
 * consommable après l'assainissement du HTML utilisateur.
 */
export function registerTrustedKatexHtml(katexHtml: string): string {
  if (!katexHtml) return "";
  const purifier = getKatexPurifier();
  if (!purifier) {
    // Hors DOM (SSR / Vitest Node) : repli fail-closed par échappement HTML.
    return escapeHtml(katexHtml);
  }
  const cleanKatex = purifier.sanitize(katexHtml, {
    ALLOW_DATA_ATTR: false,
    ALLOWED_ATTR,
    ALLOWED_TAGS,
  });
  katexSlotSeq += 1;
  const seq = String(katexSlotSeq);
  if (trustedKatexSlots.size >= MAX_TRUSTED_KATEX_ENTRIES) {
    const oldestKey = trustedKatexSlots.keys().next().value;
    if (oldestKey !== undefined) {
      trustedKatexSlots.delete(oldestKey);
    }
  }
  trustedKatexSlots.set(seq, cleanKatex);
  return `${KATEX_SLOT_PREFIX}_${seq}_END`;
}

/** Assainit du HTML riche déjà rendu (sortie markdown-it/KaTeX/hljs ou éditeur). */
export function sanitizeRichHtml(html: string): string {
  if (!html) return "";
  const purifier = getUserPurifier();
  if (!purifier) {
    // Hors DOM (SSR / Vitest Node) : repli fail-closed par échappement HTML.
    return escapeHtml(html);
  }
  const cleanUserHtml = purifier.sanitize(html, {
    ALLOW_DATA_ATTR: false,
    ALLOWED_ATTR,
    ALLOWED_TAGS,
  });
  return cleanUserHtml.replace(
    KATEX_SLOT_RE,
    (match, seq: string) => trustedKatexSlots.get(seq) ?? match
  );
}

/**
 * HTML prêt pour l'éditeur WYSIWYG : sanitize si HTML, sinon échappement du
 * texte brut avec conversion des \n (contenus historiques multi-lignes).
 */
export function prepareEditorHtml(html: string | undefined | null): string {
  if (!html) return "";
  if (isRichHtml(html)) return sanitizeRichHtml(html);
  return escapeHtml(html).replace(/\n/g, "<br>");
}
