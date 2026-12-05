/**
 * Ancres des titres Markdown des actualités (source `apps/site`).
 *
 * Miroir de `lib/site/markdown-headings.ts` de l'hôte : `react-markdown` ne
 * pose aucun `id`, donc les liens du sommaire ne menaient nulle part. La
 * convention est celle du sommaire des articles (minuscules, accents retirés,
 * ponctuation supprimée, chaque espace remplacé par un tiret).
 */

import type { ReactNode } from "react";

function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function slugifyHeading(text: string): string {
  return stripDiacritics(text)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    // Chaque espace devient un tiret, sans regroupement : « 1 000 × 1 000 »
    // donne `1-000--1-000`, la cible exacte du sommaire.
    .replace(/\s/g, "-");
}

export function plainTextFromChildren(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(plainTextFromChildren).join("");
  }
  if (children && typeof children === "object" && "props" in children) {
    return plainTextFromChildren(
      (children as { props?: { children?: ReactNode } }).props?.children
    );
  }
  return "";
}

export function headingIdFromChildren(children: ReactNode): string {
  return slugifyHeading(plainTextFromChildren(children));
}
