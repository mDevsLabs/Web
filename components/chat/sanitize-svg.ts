"use client";

import DOMPurify from "dompurify";

/**
 * Purifie le SVG (mermaid/kroki/charts/qr) : supprime scripts, event-handlers,
 * `foreignObject`, `<style>` et l'attribut `style` avant `dangerouslySetInnerHTML`.
 *
 * Isolé dans un module autonome sans dépendance à `mermaid` afin que les cartes
 * qui n'ont besoin que de `sanitizeSvg` n'entraînent pas `mermaid` dans le
 * bundle serveur SSR.
 */
export function sanitizeSvg(svg: string): string {
  if (!svg) return "";
  return DOMPurify.sanitize(svg, {
    FORBID_ATTR: [
      "style",
      "class",
      "id",
      "onerror",
      "onload",
      "onclick",
      "onmouseover",
      "onfocus",
    ],
    FORBID_TAGS: [
      "foreignObject",
      "style",
      "script",
      "iframe",
      "object",
      "embed",
      "form",
      "a",
      "animate",
      "set",
      "image",
      "use",
    ],
    USE_PROFILES: { svg: true },
  });
}
