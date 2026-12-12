/**
 * ============================================================================
 * PHYSIQUE DE NAGE, PATAUGEAGE & BARRIÈRE AQUATIQUE (PUR TS · ZÉRO THREE.JS)
 * ============================================================================
 */

import { clamp, damp } from '../math.ts';
import { supportHeight } from '../traversal.ts';
import type { Box, Vec3 } from '../types.ts';
import { BLACKOWL_HALF } from './district-meta.ts';
import { terrainHeightAt, waterLevelAt } from './terrain.ts';

/** Profondeur d'eau (m) déclenchant les éclaboussures de pas en eau peu profonde. */
export const WATER_WADE_DEPTH = 0.25;
/** Profondeur d'eau (m) à partir de laquelle le personnage passe en nage complète. */
export const WATER_SWIM_DEPTH = 1.15;
/** Profondeur maximale (m) franchissable par un véhicule terrestre avant blocage/flottaison forcée. */
export const VEHICLE_MAX_WATER_DEPTH = 0.72;
/** Décalage sous la surface de flottaison (les yeux restent ~0.45 m au-dessus de l'eau). */
const SWIM_FLOAT_OFFSET = 1.18;
/**
 * Bande verticale (m) autour de la surface dans laquelle la nage est possible.
 * Un joueur profondément sous terre (p. ex. sur un quai de métro à −14 m sous le
 * Grand Lac Boréal) n'est jamais classé « nageur » : sans cette bande, `probePlayerWater`
 * comparait la surface de l'eau (y = −0,35) au terrain de surface (fond du lac) et
 * déclenchait une fausse nage → remontée vers le fond → redescente en gravité.
 */
const SWIM_SURFACE_BAND = 2.0;

export interface WaterProbeResult {
  waterLevel: number | null;
  groundY: number;
  waterDepth: number;
  onWalkableStructure: boolean;
  swimming: boolean;
  wading: boolean;
}

/**
 * Évalue si le joueur est sec (sur sol ou sur un ponton/pont au-dessus de l'eau),
 * en eau peu profonde (pataugeage) ou en nage active.
 */
export function probePlayerWater(
  pos: Vec3,
  boxes: Box[],
  groundHeight: (x: number, z: number, feetY?: number) => number = terrainHeightAt
): WaterProbeResult {
  // `pos.y` est transmis comme `feetY` : le plancher souterrain (métro) n'est honoré
  // que sous terre, ce qui évite d'évaluer l'eau sur le terrain de surface quand le
  // joueur circule sur un quai souterrain.
  const groundY = groundHeight(pos.x, pos.z, pos.y);
  const waterLevel = waterLevelAt(pos.x, pos.z);
  if (waterLevel === null) {
    return {
      waterLevel: null,
      groundY,
      waterDepth: 0,
      onWalkableStructure: false,
      swimming: false,
      wading: false,
    };
  }
  const deckSupport = supportHeight(pos, pos.y + 0.45, boxes, groundHeight);
  const onWalkableStructure = deckSupport > waterLevel + 0.05 && pos.y >= waterLevel - 0.15;
  if (onWalkableStructure) {
    return {
      waterLevel,
      groundY: deckSupport,
      waterDepth: 0,
      onWalkableStructure: true,
      swimming: false,
      wading: false,
    };
  }
  const waterDepth = Math.max(0, waterLevel - groundY);
  // La nage/pataugeage n'a de sens qu'à proximité immédiate de la surface : un joueur
  // à plusieurs mètres sous l'eau (souterrain sous une nappe) est au sec.
  const nearSurface = Math.abs(pos.y - waterLevel) <= SWIM_SURFACE_BAND;
  return {
    waterLevel,
    groundY,
    waterDepth,
    onWalkableStructure: false,
    swimming: nearSurface && waterDepth >= WATER_SWIM_DEPTH,
    wading: nearSurface && waterDepth >= WATER_WADE_DEPTH && waterDepth < WATER_SWIM_DEPTH,
  };
}

/**
 * Avance le personnage en mode nage libre (lac Nord ou bassins profonds).
 * Permet de remonter naturellement sur les berges en pente douce ou de sauter
 * pour grimper directement sur un ponton en bois.
 */
export function stepSwimmingPlayer(
  pos: Vec3,
  moveX: number,
  moveZ: number,
  waterLevel: number,
  wantClimbOrJump: boolean,
  dt: number
): { y: number; velocityY: number; splashed: boolean } {
  const bound = BLACKOWL_HALF - 0.5;
  pos.x = clamp(pos.x + moveX, -bound, bound);
  pos.z = clamp(pos.z + moveZ, -bound, bound);

  const floatTargetY = waterLevel - SWIM_FLOAT_OFFSET;
  let nextY = damp(pos.y, floatTargetY, 6.5, dt);
  let velocityY = 0;
  let splashed = false;
  if (wantClimbOrJump) {
    nextY = Math.max(nextY, waterLevel - 0.35);
    velocityY = 5.4;
    splashed = true;
  }
  const bed = terrainHeightAt(pos.x, pos.z);
  if (nextY < bed) nextY = bed;
  return { y: nextY, velocityY, splashed };
}

/**
 * Empêche les voitures et motos terrestres de s'enfoncer dans le Lac Nord ou les
 * bassins profonds du Bio-Zoo (tout en laissant traverser les ponts et ruisseaux peu profonds).
 */
export function isDeepWaterForVehicle(x: number, z: number): boolean {
  const wl = waterLevelAt(x, z);
  if (wl === null) return false;
  return wl - terrainHeightAt(x, z) > VEHICLE_MAX_WATER_DEPTH;
}
