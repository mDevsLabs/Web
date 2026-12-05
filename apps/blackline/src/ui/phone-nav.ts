/**
 * ============================================================================
 * NAVIGATION CLAVIER HYBRIDE INTELLIGENTE DU SMARTPHONE (OWL-OS)
 * ============================================================================
 *
 * Logique pure (sans dépendance DOM) combinant :
 *  - Déplacement directionnel 2D entre tuiles d'applications, boutons, onglets et curseurs ;
 *  - Défilement continu de `.bw-phone-body` avec les flèches Haut/Bas lorsque les cibles
 *    interactives sont hors de portée ou sur de longs blocs de texte (guide, historique…).
 */

export type PhoneNavDirection = 'up' | 'down' | 'left' | 'right';

export interface PhoneNavCandidate {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  disabled?: boolean;
  inHeader?: boolean;
  inGrid?: boolean;
}

export interface PhoneNavViewport {
  top: number;
  bottom: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface PhoneNavStepResult {
  nextKey: string | null;
  scrollDelta: number;
  scrollIntoView: boolean;
}

function centerX(c: PhoneNavCandidate): number {
  return c.left + c.width * 0.5;
}

function centerY(c: PhoneNavCandidate): number {
  return c.top + c.height * 0.5;
}

/** Sélectionne la première cible visible dans le viewport du smartphone. */
export function pickVisiblePhoneCandidate(
  candidates: readonly PhoneNavCandidate[],
  viewport: PhoneNavViewport,
  preferBottom = false
): string | null {
  const visible = candidates.filter(
    (c) =>
      !c.disabled &&
      !c.inHeader &&
      c.top + c.height > viewport.top + 4 &&
      c.top < viewport.bottom - 4
  );
  if (!visible.length) return null;
  return (preferBottom ? visible[visible.length - 1] : visible[0]).key;
}

/**
 * Calcule l'action optimale pour une touche fléchée en mode hybride :
 *  - Gauche/Droite : navigation horizontale sur la même ligne (ou passage de ligne dans la grille d'accueil) ;
 *  - Haut/Bas : saut vers le contrôle adjacent proche, sinon défilement fluide du contenu.
 */
export function resolvePhoneArrowNavigation(
  rawCandidates: readonly PhoneNavCandidate[],
  currentKey: string | null,
  dir: PhoneNavDirection,
  viewport: PhoneNavViewport,
  scrollStepPx = 92
): PhoneNavStepResult {
  const candidates = rawCandidates.filter((c) => !c.disabled && c.width > 0 && c.height > 0);
  if (!candidates.length) {
    const canScroll =
      dir === 'down'
        ? viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 2
        : dir === 'up'
          ? viewport.scrollTop > 2
          : false;
    return {
      nextKey: null,
      scrollDelta: canScroll ? (dir === 'down' ? scrollStepPx : -scrollStepPx) : 0,
      scrollIntoView: false,
    };
  }

  const bodyCandidates = candidates.filter((c) => !c.inHeader);
  const headerCandidates = candidates.filter((c) => c.inHeader);
  const current = (currentKey ? candidates.find((c) => c.key === currentKey) : null) ?? null;

  if (!current) {
    const initial =
      pickVisiblePhoneCandidate(bodyCandidates, viewport, dir === 'up') ??
      (dir === 'up' ? headerCandidates[0]?.key ?? null : bodyCandidates[0]?.key ?? candidates[0]?.key ?? null);
    return { nextKey: initial, scrollDelta: 0, scrollIntoView: true };
  }

  const curCx = centerX(current);
  const curCy = centerY(current);
  const canScrollDown = viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 2;
  const canScrollUp = viewport.scrollTop > 2;

  if (dir === 'left' || dir === 'right') {
    const scope = current.inHeader ? headerCandidates : bodyCandidates;
    const sameRow = scope.filter((c) => {
      if (c.key === current.key) return false;
      const dy = Math.abs(centerY(c) - curCy);
      if (dy > Math.max(current.height, c.height) * 0.72 + 12) return false;
      return dir === 'right' ? centerX(c) > curCx + 4 : centerX(c) < curCx - 4;
    });
    if (sameRow.length > 0) {
      sameRow.sort((a, b) => Math.abs(centerX(a) - curCx) - Math.abs(centerX(b) - curCx));
      return { nextKey: sameRow[0].key, scrollDelta: 0, scrollIntoView: true };
    }
    if (current.inGrid) {
      const idx = scope.findIndex((c) => c.key === current.key && c.inGrid);
      const nextIdx = dir === 'right' ? idx + 1 : idx - 1;
      if (idx >= 0 && nextIdx >= 0 && nextIdx < scope.length && scope[nextIdx].inGrid) {
        return { nextKey: scope[nextIdx].key, scrollDelta: 0, scrollIntoView: true };
      }
    }
    return { nextKey: current.key, scrollDelta: 0, scrollIntoView: false };
  }

  // Depuis l'en-tête supérieur vers le bas : descend dans le corps d'application
  if (current.inHeader && dir === 'down') {
    const firstVis = pickVisiblePhoneCandidate(bodyCandidates, viewport, false) ?? bodyCandidates[0]?.key ?? null;
    return { nextKey: firstVis, scrollDelta: 0, scrollIntoView: true };
  }

  // Filtrage des cibles directionnelles dans `.bw-phone-body`
  const directional = bodyCandidates.filter((c) => {
    if (c.key === current.key) return false;
    const cy = centerY(c);
    return dir === 'down' ? cy > curCy + Math.max(8, current.height * 0.32) : cy < curCy - Math.max(8, current.height * 0.32);
  });

  if (directional.length > 0) {
    directional.sort((a, b) => {
      const dyA = Math.abs(centerY(a) - curCy);
      const dyB = Math.abs(centerY(b) - curCy);
      const dxA = Math.abs(centerX(a) - curCx);
      const dxB = Math.abs(centerX(b) - curCx);
      return dyA + dxA * 1.35 - (dyB + dxB * 1.35);
    });
    const best = directional[0];
    const dyBest = Math.abs(centerY(best) - curCy);
    const maxLeap = Math.max(210, viewport.clientHeight * 0.56);
    const nearViewport =
      dir === 'down'
        ? best.top <= viewport.bottom + 145
        : best.top + best.height >= viewport.top - 145;

    // Mode hybride : si la cible est à portée directe, on y saute ; sinon si on peut défiler, on scrolle fluidement d'abord
    if (dyBest <= maxLeap && nearViewport) {
      return { nextKey: best.key, scrollDelta: 0, scrollIntoView: true };
    }
    if ((dir === 'down' && canScrollDown) || (dir === 'up' && canScrollUp)) {
      return {
        nextKey: null,
        scrollDelta: dir === 'down' ? scrollStepPx : -scrollStepPx,
        scrollIntoView: false,
      };
    }
    return { nextKey: best.key, scrollDelta: 0, scrollIntoView: true };
  }

  // En haut du corps sans cible au-dessus : défiler vers le haut si possible, sinon monter dans la barre d'en-tête
  if (dir === 'up') {
    if (canScrollUp) {
      return { nextKey: null, scrollDelta: -scrollStepPx, scrollIntoView: false };
    }
    if (headerCandidates.length > 0) {
      return { nextKey: headerCandidates[0].key, scrollDelta: 0, scrollIntoView: false };
    }
  }

  if (dir === 'down' && canScrollDown) {
    return { nextKey: null, scrollDelta: scrollStepPx, scrollIntoView: false };
  }

  return { nextKey: current.key, scrollDelta: 0, scrollIntoView: false };
}
