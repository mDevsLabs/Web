/**
 * Réticules de visée par arme.
 *
 * Le HUD ne doit pas être un dessin générique : le S-96 et le SR-25 n'ont pas
 * la même optique, donc pas le même réticule. Ce module est pur : il renvoie
 * du SVG, que l'interface injecte une seule fois par changement d'arme.
 */

export type ScopeClass = 'sniper' | 'reflex';
export type ReticleStyle = 'dot' | 'cross' | 'circle';

export function scopeClassFor(weaponId: string): ScopeClass {
  return weaponId === 'dmr' || weaponId === 'marksman' ? 'sniper' : 'reflex';
}

export function scopeReticleSvg(weaponId: string, style: ReticleStyle = 'dot'): string {
  const sniper = scopeClassFor(weaponId) === 'sniper';
  const marksman = weaponId === 'marksman';
  const stroke = 'currentColor';
  const parts: string[] = [];
  const center = 100;
  if (sniper) {
    // Duplex épais à l'extérieur, fin au centre : lisible sur toutes les cibles.
    parts.push(
      `<path d="M100 12V76M100 124V188M12 100H76M124 100H188" stroke="${stroke}" stroke-width="2.2" fill="none"/>`,
      `<path d="M100 82V92M100 108V118M82 100H92M108 100H118" stroke="${stroke}" stroke-width="1.1" fill="none"/>`
    );
    if (style !== 'dot') {
      // Graduations mil-dot espacées de 9 px : une lecture de distance simple.
      for (let i = 1; i <= 4; i++) {
        const offset = i * 9;
        parts.push(
          `<circle cx="${center - offset}" cy="${center}" r="1.15" fill="${stroke}"/>`,
          `<circle cx="${center + offset}" cy="${center}" r="1.15" fill="${stroke}"/>`,
          `<circle cx="${center}" cy="${center - offset}" r="1.15" fill="${stroke}"/>`,
          `<circle cx="${center}" cy="${center + offset}" r="1.15" fill="${stroke}"/>`
        );
      }
    }
    if (marksman) {
      // Ladder BDC sous le centre, propre au fusil à verrou.
      for (let i = 1; i <= 3; i++) {
        const y = center + 18 + i * 10;
        const half = 4 + i * 1.6;
        parts.push(
          `<path d="M${center - half} ${y}H${center + half}" stroke="${stroke}" stroke-width="1.3" fill="none"/>`,
          `<text x="${center + half + 4}" y="${y + 3}" fill="${stroke}" font-size="6" font-family="monospace">${i * 100}</text>`
        );
      }
    } else {
      // Chevron de tête pour le semi-automatique.
      parts.push(
        `<path d="M92 114L100 122L108 114" stroke="${stroke}" stroke-width="1.3" fill="none"/>`,
        `<path d="M94 124L100 129L106 124" stroke="${stroke}" stroke-width="1" fill="none"/>`
      );
    }
    if (style === 'circle') {
      parts.push(`<circle cx="${center}" cy="${center}" r="7" stroke="${stroke}" stroke-width="1" fill="none"/>`);
    }
    parts.push(`<circle cx="${center}" cy="${center}" r="1.35" fill="${stroke}"/>`);
  } else {
    // Viseur réflexe : point net, cercle discret, pas de graduations lourdes.
    parts.push(
      `<circle cx="${center}" cy="${center}" r="5.5" stroke="${stroke}" stroke-width="1" fill="none" opacity=".65"/>`,
      `<circle cx="${center}" cy="${center}" r="1.5" fill="${stroke}"/>`
    );
    if (style === 'cross') {
      parts.push(
        `<path d="M100 72V92M100 108V128M72 100H92M108 100H128" stroke="${stroke}" stroke-width="1" fill="none" opacity=".75"/>`
      );
    } else if (style === 'circle') {
      parts.push(`<circle cx="${center}" cy="${center}" r="9" stroke="${stroke}" stroke-width="1" fill="none" opacity=".55"/>`);
    }
  }
  return `<g>${parts.join('')}</g>`;
}

/** Taille de la fenêtre optique en vmin, avant les surcharges CSS. */
export function scopeOpticSize(weaponId: string, fallback = 30): number {
  return scopeClassFor(weaponId) === 'sniper' ? fallback : Math.min(fallback, 34);
}
