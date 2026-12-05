/**
 * Ancres des titres Markdown des articles du Site — client-safe, pur.
 *
 * POURQUOI CE MODULE
 *
 * `react-markdown` ne pose AUCUN `id` sur les titres : il transmet seulement
 * les propriétés calculées par remark. Les liens internes du sommaire
 * (`[Sources officielles](#sources-officielles)`) ne menaient donc nulle part —
 * pas seulement le 10e, tous. Les titres reçoivent leur `id` ici, avec la même
 * convention que le sommaire des articles (minuscules, accents retirés,
 * ponctuation supprimée sans la remplacer, espaces en `-`, doublons suffixés).
 */

import type { ReactNode } from "react";

/** Minuscules sans diacritiques : « Véhicules » → « vehicules ». */
function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Identifiant d'ancre d'un titre, au plus près de la convention GitHub :
 * la ponctuation disparaît (sans devenir un tiret), les espaces deviennent
 * des tirets, et rien d'autre n'est ajouté.
 */
export function slugifyHeading(text: string): string {
  return (
    stripDiacritics(text)
      .toLowerCase()
      .trim()
      // Tout ce qui n'est ni lettre, ni chiffre, ni espace, ni tiret, ni
      // souligné est retiré : « , » et « × » ne laissent donc pas de tiret.
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      // CHAQUE espace devient un tiret, sans regroupement : « 1 000 × 1 000 »
      // donne `1-000--1-000`, exactement la cible du sommaire des articles.
      .replace(/\s/g, "-")
  );
}

/**
 * Texte brut d'un contenu React rendu par `react-markdown` (chaînes, nombres,
 * éléments imbriqués comme `<code>` ou `<strong>`).
 */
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

/** `id` d'un titre rendu, prêt pour un lien `#…`. */
export function headingIdFromChildren(children: ReactNode): string {
  return slugifyHeading(plainTextFromChildren(children));
}
