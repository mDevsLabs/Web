/**
 * Implantation des bouches de métro hors chaussée.
 *
 * Les bouches étaient placées uniquement d'après le centre de station et une direction
 * cardinale, sans connaître les routes : plusieurs trémies tombaient sur la rocade B3 ou
 * sur une avenue de la grille. La chaussée n'étant pas découpée, l'asphalte recouvrait
 * l'escalier (transparence, chutes, collisions incohérentes).
 *
 * Ce module fournit une empreinte routière simplifiée (grille orthogonale, rocade B3,
 * plateformes tramway) et choisit, pour chaque station, des bouches dont l'emprise de
 * surface reste à distance de toute chaussée. Fonctions pures, sans Three.js.
 */
import { getBusNetwork } from './bus-layout.ts';
import { buildOrthogonalRoads } from './city-layout.ts';
import { waterLevelAt } from './terrain.ts';
import { getTramNetwork } from './tram-layout.ts';

export type MetroCardinal = 'N' | 'S' | 'E' | 'W';

/** Distance minimale (m) entre l'emprise d'une bouche et le bord d'une chaussée. */
export const METRO_ENTRANCE_ROAD_MARGIN = 2.0;
/**
 * Paliers de marge essayés successivement : 2 m (trottoir confortable) puis 1 m et 0,5 m
 * pour les stations coincées entre deux voies (Lac Boréal, Forêt). L'emprise reste
 * toujours HORS chaussée, seule la largeur de trottoir restante diminue.
 */
export const METRO_ENTRANCE_MARGIN_STEPS = [METRO_ENTRANCE_ROAD_MARGIN, 1.0, 0.5] as const;
/** Demi-largeur d'emprise d'une plateforme tramway (voie + gabarit du véhicule). */
const TRAM_CORRIDOR_HALF_WIDTH = 2.2;
/** Décalages latéraux essayés le long d'une face (0 = axe historique, puis pas de 0,5 m). */
const LATERAL_OFFSETS: readonly number[] = (() => {
  const out = [0];
  for (let d = 0.5; d <= 9.0001; d += 0.5) out.push(d, -d);
  return out;
})();
/** Demi-largeur d'ouverture d'une bouche dans le mur de mezzanine. */
export const METRO_ENTRANCE_OPENING_HALF = 2.55;

interface RoadRectFootprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface RoadSegmentFootprint {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  halfWidth: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoadFootprints {
  rects: RoadRectFootprint[];
  segments: RoadSegmentFootprint[];
}

let cachedFootprints: RoadFootprints | null = null;

function pushSegment(
  out: RoadSegmentFootprint[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  halfWidth: number
): void {
  if (Math.hypot(x1 - x0, z1 - z0) < 0.05) return;
  out.push({
    x0,
    z0,
    x1,
    z1,
    halfWidth,
    minX: Math.min(x0, x1) - halfWidth,
    maxX: Math.max(x0, x1) + halfWidth,
    minZ: Math.min(z0, z1) - halfWidth,
    maxZ: Math.max(z0, z1) + halfWidth,
  });
}

/** Empreinte routière de surface (calculée une seule fois, réseaux déjà mis en cache). */
export function getRoadFootprints(): RoadFootprints {
  if (cachedFootprints) return cachedFootprints;
  const rects: RoadRectFootprint[] = buildOrthogonalRoads().map((r) => ({
    minX: r.x - r.w * 0.5,
    maxX: r.x + r.w * 0.5,
    minZ: r.z - r.d * 0.5,
    maxZ: r.z + r.d * 0.5,
  }));
  const segments: RoadSegmentFootprint[] = [];
  for (const s of getBusNetwork().roadSegments3D) {
    pushSegment(segments, s.x0, s.z0, s.x1, s.z1, s.width * 0.5);
  }
  for (const line of Object.values(getTramNetwork().lines)) {
    for (const track of [line.outbound, line.inbound]) {
      const pts = track.points;
      for (let i = 0; i < pts.length - 1; i++) {
        pushSegment(segments, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z, TRAM_CORRIDOR_HALF_WIDTH);
      }
    }
  }
  cachedFootprints = { rects, segments };
  return cachedFootprints;
}

function distToSegment(px: number, pz: number, s: RoadSegmentFootprint): number {
  const dx = s.x1 - s.x0;
  const dz = s.z1 - s.z0;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - s.x0) * dx + (pz - s.z0) * dz) / l2)) : 0;
  return Math.hypot(px - (s.x0 + dx * t), pz - (s.z0 + dz * t));
}

/** Vrai si un des points d'échantillonnage du rectangle tombe dans un plan d'eau (lac, ruisseau…). */
export function rectTouchesWater(cx: number, cz: number, halfW: number, halfD: number): boolean {
  for (const fx of [-1, -0.5, 0, 0.5, 1]) {
    for (const fz of [-1, -0.5, 0, 0.5, 1]) {
      if (waterLevelAt(cx + fx * halfW, cz + fz * halfD) !== null) return true;
    }
  }
  return false;
}

/**
 * Vrai si le rectangle axé (centre, demi-dimensions) reste à `margin` mètres de toute chaussée.
 * Échantillonnage à 1 m : suffisant pour des chaussées de 9 m et plus.
 */
export function rectClearOfRoads(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  margin = METRO_ENTRANCE_ROAD_MARGIN,
  roads: RoadFootprints = getRoadFootprints()
): boolean {
  const minX = cx - halfW;
  const maxX = cx + halfW;
  const minZ = cz - halfD;
  const maxZ = cz + halfD;
  for (const r of roads.rects) {
    if (minX < r.maxX + margin && maxX > r.minX - margin && minZ < r.maxZ + margin && maxZ > r.minZ - margin) {
      return false;
    }
  }
  const near = roads.segments.filter(
    (s) => minX < s.maxX + margin && maxX > s.minX - margin && minZ < s.maxZ + margin && maxZ > s.minZ - margin
  );
  if (near.length === 0) return true;
  const nx = Math.max(1, Math.ceil((maxX - minX) / 1.0));
  const nz = Math.max(1, Math.ceil((maxZ - minZ) / 1.0));
  for (let ix = 0; ix <= nx; ix++) {
    const x = minX + ((maxX - minX) * ix) / nx;
    for (let iz = 0; iz <= nz; iz++) {
      const z = minZ + ((maxZ - minZ) * iz) / nz;
      for (const s of near) {
        if (distToSegment(x, z, s) < s.halfWidth + margin) return false;
      }
    }
  }
  return true;
}

export interface MetroEntranceSiteInput {
  stationX: number;
  stationZ: number;
  /** Demi-dimensions de la mezzanine (bord de départ des volées). */
  mezzHalfW: number;
  mezzHalfD: number;
  /** Longueur horizontale de la volée surface → mezzanine. */
  stairLength: number;
  /** Largeurs de volée acceptées, de la préférée (standard) à la plus étroite (dernier recours). */
  stairWidths: readonly number[];
  /** Bouches demandées (ordre de préférence) ; leur nombre est conservé si possible. */
  preferred: readonly MetroCardinal[];
  /** Ouvertures déjà réservées sur chaque face (escaliers vers quais, couloirs), en coordonnée le long de la face. */
  reserved: Partial<Record<MetroCardinal, readonly (readonly [number, number])[]>>;
  /**
   * Faces situées dans l'axe des quais (N/S d'une station orientée z, E/W d'une station orientée x) :
   * leur volée surplombe la salle des quais. Elle doit rester au-dessus de la zone des voies,
   * sinon le sol de l'escalier « aspire » le piéton qui marche sur le quai en dessous.
   */
  axialFaces?: readonly MetroCardinal[];
  /** Demi-largeur de la zone des voies (bord des portes palières) pour les faces axiales. */
  trackZoneHalfWidth?: number;
  /** Teste l'emprise de surface (rectangle axé) ; par défaut : hors chaussée (marge donnée) et hors de l'eau. */
  isClear?: (cx: number, cz: number, halfW: number, halfD: number, margin: number) => boolean;
}

export interface MetroEntranceSite {
  cardinal: MetroCardinal;
  /** Décalage le long de la face de mezzanine (x pour N/S, z pour E/W). */
  offset: number;
  /** Largeur utile de la volée retenue. */
  width: number;
}

/** Vecteur de descente (vers le centre de la mezzanine) d'une bouche cardinale. */
export function cardinalDescent(card: MetroCardinal): { dirX: number; dirZ: number } {
  return {
    dirX: card === 'W' ? 1 : card === 'E' ? -1 : 0,
    dirZ: card === 'N' ? 1 : card === 'S' ? -1 : 0,
  };
}

/** Emprise de surface d'une bouche : trémie + édicule + parvis d'accès de 1,5 m. */
export function entranceSurfaceFootprint(
  input: Pick<MetroEntranceSiteInput, 'stationX' | 'stationZ' | 'mezzHalfW' | 'mezzHalfD' | 'stairLength'>,
  site: MetroEntranceSite
): { cx: number; cz: number; halfW: number; halfD: number } {
  const { dirX, dirZ } = cardinalDescent(site.cardinal);
  const isNS = site.cardinal === 'N' || site.cardinal === 'S';
  const botX = input.stationX - dirX * input.mezzHalfW + (isNS ? site.offset : 0);
  const botZ = input.stationZ - dirZ * input.mezzHalfD + (isNS ? 0 : site.offset);
  const apron = 1.5;
  const along = input.stairLength + apron;
  const cx = botX - dirX * along * 0.5;
  const cz = botZ - dirZ * along * 0.5;
  // Volée + garde-corps ; l'édicule (≤ 5,4 m) est dimensionné sur la volée côté rendu.
  const halfAcross = site.width * 0.5 + 0.4;
  return isNS
    ? { cx, cz, halfW: halfAcross, halfD: along * 0.5 }
    : { cx, cz, halfW: along * 0.5, halfD: halfAcross };
}

function openingFits(
  offset: number,
  halfSpan: number,
  reserved: readonly (readonly [number, number])[] | undefined
): boolean {
  const o0 = offset - METRO_ENTRANCE_OPENING_HALF;
  const o1 = offset + METRO_ENTRANCE_OPENING_HALF;
  if (o0 < -halfSpan + 0.4 || o1 > halfSpan - 0.4) return false;
  for (const [r0, r1] of reserved ?? []) {
    if (o0 < r1 + 0.3 && o1 > r0 - 0.3) return false;
  }
  return true;
}

/**
 * Choisit les bouches d'une station : les faces demandées d'abord (axe puis décalages),
 * puis les autres faces si une face demandée tombe sur une chaussée ou dans l'eau.
 * Une seule bouche par face. Chaque palier de marge est épuisé avant de passer au suivant.
 * Le nombre de bouches demandé est conservé quand le terrain le permet ; les bouches
 * impossibles à placer hors chaussée sont supprimées.
 */
export function siteMetroEntrances(input: MetroEntranceSiteInput): MetroEntranceSite[] {
  const wanted = input.preferred.length;
  if (wanted === 0) return [];
  // Sous-ensemble routier autour de la station, calculé une fois (≈ 10 000 tronçons au total).
  const reach = Math.max(input.mezzHalfW, input.mezzHalfD) + input.stairLength + 16;
  const all = getRoadFootprints();
  const inReach = (r: RoadRectFootprint): boolean =>
    r.minX < input.stationX + reach &&
    r.maxX > input.stationX - reach &&
    r.minZ < input.stationZ + reach &&
    r.maxZ > input.stationZ - reach;
  const localRoads: RoadFootprints = { rects: all.rects.filter(inReach), segments: all.segments.filter(inReach) };
  const isClear =
    input.isClear ??
    ((cx, cz, hw, hd, margin) =>
      rectClearOfRoads(cx, cz, hw, hd, margin, localRoads) && !rectTouchesWater(cx, cz, hw, hd));
  const order: MetroCardinal[] = [...input.preferred];
  for (const c of ['N', 'S', 'W', 'E'] as const) if (!order.includes(c)) order.push(c);

  // Volée standard d'abord (toutes marges), puis volée étroite uniquement en dernier recours.
  const passes: { width: number; margin: number }[] = [];
  for (const [wi, width] of input.stairWidths.entries()) {
    for (const margin of METRO_ENTRANCE_MARGIN_STEPS) {
      if (wi > 0 && margin === METRO_ENTRANCE_ROAD_MARGIN) continue;
      passes.push({ width, margin });
    }
  }

  const sites: MetroEntranceSite[] = [];
  for (const { width, margin } of passes) {
    for (const card of order) {
      if (sites.length >= wanted) break;
      if (sites.some((s) => s.cardinal === card)) continue;
      const isNS = card === 'N' || card === 'S';
      const halfSpan = isNS ? input.mezzHalfW : input.mezzHalfD;
      const isAxial = input.axialFaces?.includes(card) ?? false;
      for (const offset of LATERAL_OFFSETS) {
        if (!openingFits(offset, halfSpan, input.reserved[card])) continue;
        if (isAxial && Math.abs(offset) + width * 0.5 > (input.trackZoneHalfWidth ?? 0)) continue;
        const fp = entranceSurfaceFootprint(input, { cardinal: card, offset, width });
        if (isClear(fp.cx, fp.cz, fp.halfW, fp.halfD, margin)) {
          sites.push({ cardinal: card, offset, width });
          break;
        }
      }
    }
  }
  // Ordre stable (préférence d'origine puis N, S, W, E) : la première bouche sert de portail principal.
  return sites.sort((a, b) => order.indexOf(a.cardinal) - order.indexOf(b.cardinal));
}
