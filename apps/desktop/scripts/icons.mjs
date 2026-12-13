import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/**
 * Normalise un fichier SVG brut issu de `@mdevs/icons/svg/<category>/<slug>`
 * pour l'embarquer dans les fenêtres HTML statiques de mAI Desktop sans
 * surcharge `light-dark(#000, #fff)` qui bloquerait `currentColor`.
 *
 * @param {string} category
 * @param {string} slug
 * @param {{ size?: number; strokeWidth?: number; className?: string }} [options]
 * @returns {string}
 */
export function loadDesktopIconSvg(category, slug, options = {}) {
  const { size = 16, strokeWidth = 1.75, className } = options;
  const svgPath = require.resolve(`@mdevs/icons/svg/${category}/${slug}`);
  const raw = readFileSync(svgPath, "utf8")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

  const match = raw.match(/<svg\b([^>]*)>([\s\S]*)<\/svg>/i);
  if (!match) {
    throw new Error(`SVG invalide dans @mdevs/icons/svg/${category}/${slug}`);
  }

  let attrs = match[1] ?? "";
  const inner = (match[2] ?? "")
    .replace(/\s+/g, " ")
    .replace(/>\s+</g, "><")
    .trim();

  // Supprimer color/style/dimensions figées pour laisser CSS (currentColor) piloter l'icône
  attrs = attrs
    .replace(/\s+(?:width|height|color|style|class|stroke-width|aria-hidden|focusable)=["'][^"']*["']/gi, "")
    .trim();

  const extraAttrs = [
    `width="${size}"`,
    `height="${size}"`,
    `stroke-width="${strokeWidth}"`,
    'aria-hidden="true"',
    'focusable="false"',
    className ? `class="${className}"` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const mergedAttrs = [attrs, extraAttrs].filter(Boolean).join(" ");
  return `<svg ${mergedAttrs}>${inner}</svg>`;
}

/**
 * Registre des marqueurs `<!-- @mdevs-icon:<clé> -->` injectés dans le HTML
 * statique (`about`, `terminal`, `offline`) lors du build `apps/desktop`.
 */
export const DESKTOP_HTML_ICON_SPECS = {
  "about-header-update": { category: "arrows", slug: "rotate-cw", size: 14 },
  "about-status-info": { category: "misc", slug: "info", size: 15 },
  "about-btn-refresh": { category: "misc", slug: "refresh-cw", size: 13 },
  "about-btn-download": { category: "misc", slug: "download", size: 13 },
  "about-btn-code": { category: "development", slug: "code", size: 13 },
  "about-js-info": { category: "misc", slug: "info", size: 15 },
  "about-js-check": { category: "interface", slug: "circle-check", size: 15 },
  "about-js-alert": { category: "misc", slug: "alert-circle", size: 15 },
  "about-js-update": { category: "misc", slug: "download", size: 15 },
  "about-js-refresh": { category: "arrows", slug: "rotate-cw", size: 13 },
  "terminal-brand": { category: "development", slug: "terminal", size: 14 },
  "terminal-restart": { category: "arrows", slug: "rotate-cw", size: 13 },
  "terminal-external": { category: "misc", slug: "external-link", size: 13 },
  "offline-hero": { category: "misc", slug: "wifi-off", size: 28, strokeWidth: 1.5 },
  "offline-retry": { category: "arrows", slug: "rotate-cw", size: 14 },
  "offline-quit": { category: "energy", slug: "power", size: 14 },
};

const ICON_MARKER_RE = /<!--\s*@mdevs-icon:([a-z0-9-]+)\s*-->/g;

/**
 * Construit le dictionnaire clé -> SVG normalisé depuis `@mdevs/icons`.
 *
 * @returns {Record<string, string>}
 */
export function buildDesktopHtmlIcons() {
  /** @type {Record<string, string>} */
  const resolved = {};
  for (const [key, spec] of Object.entries(DESKTOP_HTML_ICON_SPECS)) {
    resolved[key] = loadDesktopIconSvg(spec.category, spec.slug, {
      size: spec.size,
      strokeWidth: spec.strokeWidth ?? 1.75,
    });
  }
  return resolved;
}

/**
 * Remplace tous les marqueurs `<!-- @mdevs-icon:<clé> -->` dans un HTML source.
 * Échoue immédiatement si une clé est inconnue ou qu'un marqueur reste non résolu.
 *
 * @param {string} html
 * @param {Record<string, string>} [icons]
 * @returns {string}
 */
export function renderIconsInHtml(html, icons = buildDesktopHtmlIcons()) {
  const rendered = html.replace(ICON_MARKER_RE, (_match, key) => {
    const svg = icons[key];
    if (!svg) {
      throw new Error(`Icône @mdevs/icons inconnue pour le marqueur : ${key}`);
    }
    return svg;
  });

  if (/@mdevs-icon:/.test(rendered)) {
    throw new Error("Marqueur @mdevs-icon non résolu restant dans le HTML compilé");
  }

  return rendered;
}
