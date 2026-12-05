/**
 * ============================================================================
 * SÉLECTION DE NIVEAU DE DÉTAIL VISUEL (PUR, TESTABLE, SANS THREE.JS)
 * ============================================================================
 *
 * Le monde Blackowl est dense ; la fidélité doit être maximale à courte
 * distance et chuter franchement au loin. Les seuils sont exprimés en mètres
 * et partagés par le rendu des PNJ, des chunks et de la végétation.
 *
 * L'hystérésis évite le clignotement quand le joueur marche pile sur une
 * frontière : monter de niveau demande de repasser sous un seuil réduit,
 * descendre demande de dépasser un seuil élargi.
 */

export type VisualTier = 'full' | 'mid' | 'far' | 'cull';

export interface VisualBands {
  /** Distance maximale du modèle complet. */
  full: number;
  /** Distance maximale du modèle simplifié. */
  mid: number;
  /** Distance maximale de la silhouette. */
  far: number;
  /** Fraction d'élargissement/réduction aux frontières (0.12 = 12 %). */
  hysteresis: number;
}

export const NPC_LOD: VisualBands = { full: 20, mid: 60, far: 170, hysteresis: 0.12 };
export const NPC_LOD_MOBILE: VisualBands = { full: 16, mid: 48, far: 125, hysteresis: 0.12 };
export const TREE_LOD: VisualBands = { full: 70, mid: 160, far: 240, hysteresis: 0.12 };
export const PROP_LOD: VisualBands = { full: 55, mid: 130, far: 210, hysteresis: 0.12 };
export const SIGN_LOD: VisualBands = { full: 28, mid: 62, far: 95, hysteresis: 0.12 };
export const BUILDING_LOD: VisualBands = { full: 90, mid: 300, far: 520, hysteresis: 0.1 };
/** Véhicules conduits ou abandonnés : ombres en détail, invisibles au-delà de la portée du trafic. */
export const VEHICLE_LOD: VisualBands = { full: 70, mid: 160, far: 260, hysteresis: 0.12 };
/** Rames de tramway : intérieur détaillé sous 85 m, silhouette complète jusqu'à 290 m. */
export const TRAM_LOD: VisualBands = { full: 85, mid: 185, far: 295, hysteresis: 0.12 };
/** Bus urbains 12 m : intérieur détaillé sous 75 m, silhouette complète jusqu'à 280 m. */
export const BUS_LOD: VisualBands = { full: 75, mid: 170, far: 280, hysteresis: 0.12 };

/**
 * Résout le palier d'un objet à partir de sa distance et du palier précédent.
 * `previous` vaut `undefined` au premier calcul.
 */
export function visualTier(
  distance: number,
  previous: VisualTier | undefined,
  bands: VisualBands = NPC_LOD
): VisualTier {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : Infinity;
  const h = Math.max(0, Math.min(0.4, bands.hysteresis));
  // On reste dans un palier tant qu'on n'a pas franchi sa frontière élargie.
  // On remonte seulement en repassant sous la frontière réduite du palier visé.
  const fullStay = bands.full * (1 + (previous === 'full' ? h : 0));
  const midStay = bands.mid * (1 + (previous === 'mid' ? h : 0));
  const farStay = bands.far * (1 + (previous === 'far' ? h : 0));

  if (previous === 'full') {
    return d <= fullStay ? 'full' : d <= midStay ? 'mid' : d <= farStay ? 'far' : 'cull';
  }
  if (previous === 'mid') {
    return d < bands.full * (1 - h) ? 'full' : d <= midStay ? 'mid' : d <= farStay ? 'far' : 'cull';
  }
  if (previous === 'far') {
    return d < bands.full * (1 - h)
      ? 'full'
      : d < bands.mid * (1 - h)
        ? 'mid'
        : d <= farStay
          ? 'far'
          : 'cull';
  }
  return d < bands.full ? 'full' : d < bands.mid ? 'mid' : d <= bands.far ? 'far' : 'cull';
}

/** Anticipe les déplacements rapides, sans prendre un téléport pour un trajet. */
export function streamingLead(dx: number, dz: number, dt: number): { x: number; z: number } {
  const distance = Math.hypot(dx, dz);
  if (!Number.isFinite(distance) || distance > 12 || !(dt > 0) || dt > .25) return { x: 0, z: 0 };
  const speed = distance / dt;
  if (speed <= 6) return { x: 0, z: 0 };
  const lead = Math.min(60, (speed - 6) * 1.5);
  return { x: dx / distance * lead, z: dz / distance * lead };
}

/** Distance au bord le plus proche d'un chunk carré (évite le passage en LOD1 à 10 m d'une façade). */
export function chunkEdgeDistance(
  px: number,
  pz: number,
  centerX: number,
  centerZ: number,
  halfSize = 50
): number {
  const dx = Math.max(0, Math.abs(px - centerX) - halfSize);
  const dz = Math.max(0, Math.abs(pz - centerZ) - halfSize);
  return Math.hypot(dx, dz);
}

/** Palier d'un chunk : le détail fin n'est construit/affiché que près du joueur. */
export function chunkTier(
  distance: number,
  previous: 'detail' | 'shell' | 'far' | 'cull' | undefined,
  lod0: number,
  lod1: number,
  hysteresis = 0.1
): 'detail' | 'shell' | 'far' | 'cull' {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : Infinity;
  const h = Math.max(0, Math.min(0.4, hysteresis));
  if (previous === 'detail') {
    if (d <= lod0 * (1 + h)) return 'detail';
    if (d <= lod1 * (1 + h)) return 'shell';
    return d <= lod1 * (1 + h * 4) ? 'far' : 'cull';
  }
  if (previous === 'shell') {
    if (d < lod0 * (1 - h)) return 'detail';
    if (d <= lod1 * (1 + h)) return 'shell';
    return d <= lod1 * (1 + h * 4) ? 'far' : 'cull';
  }
  if (previous === 'far') {
    if (d < lod0 * (1 - h)) return 'detail';
    if (d < lod1 * (1 - h)) return 'shell';
    return d <= lod1 * (1 + h * 4) ? 'far' : 'cull';
  }
  if (previous === 'cull') {
    // Hystérésis symétrique : un chunk éteint ne se rallume qu'en repassant sous
    // la frontière réduite, sinon il clignote à la limite de portée.
    if (d < lod0 * (1 - h)) return 'detail';
    if (d < lod1 * (1 - h)) return 'shell';
    return d <= lod1 * (1 + h * 4) ? 'far' : 'cull';
  }
  if (d < lod0) return 'detail';
  if (d < lod1) return 'shell';
  return d <= lod1 * 1.4 ? 'far' : 'cull';
}
