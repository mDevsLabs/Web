/** Emblèmes vectoriels SVG distincts pour BlackWorld (Blackowl) et BlackLine Classique. */

export type BrandLogoVariant='mark'|'hero'|'boot';

/**
 * Génère le logo SVG géométrique « Blackowl » de BlackWorld :
 * anneau orbital à 6 secteurs (6 quartiers), silhouette de chouette stylisée et réticule central.
 */
export function blackworldLogo(variant:BrandLogoVariant='mark'):string{
  const size=variant==='boot'?72:variant==='hero'?54:34;
  return `<svg class="brand-svg brand-svg--bw brand-svg--${variant}" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="3" y="3" width="58" height="58" rx="14" fill="#0d1411" stroke="#d4b464" stroke-opacity=".34" stroke-width="1.5"/>
    <circle cx="32" cy="32" r="24" stroke="#46e8c8" stroke-opacity=".38" stroke-width="1.6" stroke-dasharray="16 9.13" stroke-linecap="round"/>
    <path d="M16 18L24 23L32 19L40 23L48 18L46 34L32 50L18 34L16 18Z" fill="#15211c" stroke="#d4b464" stroke-width="2" stroke-linejoin="round"/>
    <path d="M21 26L28 29L25 34L21 31Z" fill="#46e8c8"/>
    <path d="M43 26L36 29L39 34L43 31Z" fill="#46e8c8"/>
    <path d="M29 33L32 39L35 33L32 35Z" fill="#f0d38a"/>
    <circle cx="32" cy="27" r="3" stroke="#f0d38a" stroke-width="1.5"/>
    <path d="M32 11V16M32 48V53M11 32H16M48 32H53" stroke="#d4b464" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`;
}

/**
 * Génère le logo SVG tactique de BlackLine Classique :
 * chevron d’escouade biseauté, ligne de visée oblique et cœur de réticule orange.
 */
export function blacklineLogo(variant:BrandLogoVariant='mark'):string{
  const size=variant==='boot'?72:variant==='hero'?54:34;
  return `<svg class="brand-svg brand-svg--bl brand-svg--${variant}" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="3" y="3" width="58" height="58" rx="10" fill="#101713" stroke="#c6dd94" stroke-opacity=".42" stroke-width="1.5"/>
    <path d="M15 47V17H33C42 17 47 22 47 28.5C47 32.5 44.5 35.5 40.5 37C45.5 38.5 48 42 48 47H39.5L35 39H23V47H15Z" fill="#1b2620" stroke="#c6dd94" stroke-width="2" stroke-linejoin="round"/>
    <path d="M23 24H32.5C35.8 24 38 25.8 38 28.5C38 31.2 35.8 33 32.5 33H23V24Z" fill="#c6dd94" fill-opacity=".22"/>
    <path d="M51 12L37 40" stroke="#c6dd94" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="49" cy="15" r="2.6" fill="#e69676"/>
  </svg>`;
}
