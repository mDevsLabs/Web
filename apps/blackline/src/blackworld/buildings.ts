/**
 * Rendu 3D PBR (LOD 0 intérieurs riches + façades détaillées + LOD 1 enveloppes)
 * des 25 archétypes de bâtiments de Blackowl.
 * Les données pures et colliders vivent dans `buildings-data.ts`.
 */

import * as T from 'three';
import { environmentMaps } from '../render/environment-surfaces.ts';
import { Batch, material } from '../render/primitives.ts';
import type { BuildingArchetype, DistrictId, Prop } from '../types.ts';
import {
  ARCHETYPE_LABELS,
  AWNING_ARCHETYPES,
  buildBuildingColliders,
  buildingHeight,
  buildingInteraction,
  COMMERCIAL_ARCHETYPES,
  computeBuildingBalconies,
  FLOOR_HEIGHT,
  type BuildingInteraction,
  type BuildingSpec,
  type FacadeStyle,
  type InteractionKind,
} from './buildings-data.ts';
import { applyFacadeWeathering, applyNightWindows, createFacadeUniforms } from './facade-shading.ts';
import { renderPlayerHouseMeshes } from './player-house-meshes.ts';
import { renderInteriorDecor } from './shop-decor.ts';

export {
  ARCHETYPE_LABELS,
  buildBuildingColliders,
  buildingHeight,
  buildingInteraction,
  FLOOR_HEIGHT,
  type BuildingInteraction,
  type BuildingSpec,
  type InteractionKind,
};

export interface BuildingMaterials {
  getWall: (color: number, district: DistrictId, archetype: BuildingArchetype, style?: FacadeStyle) => T.MeshStandardMaterial;
  getFloor: (archetype: BuildingArchetype) => T.MeshStandardMaterial;
  getAccent: (color: number, emissiveIntensity?: number) => T.MeshStandardMaterial;
  getAwning: (color: number) => T.MeshStandardMaterial;
  glass: T.MeshPhysicalMaterial;
  storefrontGlass: T.MeshPhysicalMaterial;
  steel: T.MeshStandardMaterial;
  trim: T.MeshStandardMaterial;
  plinth: T.MeshStandardMaterial;
  wood: T.MeshStandardMaterial;
  cinemaScreen: T.MeshStandardMaterial;
  /** 0 = jour, 1 = pleine nuit : allume progressivement les fenêtres. */
  setNightFactor: (night: number) => void;
  /** Part relative des fenêtres allumées (cf. `windowOccupancy`). */
  setWindowOccupancy: (occupancy: number) => void;
  /** Active/désactive le vieillissement des façades (coupé en Performance). */
  setWeathering: (enabled: boolean) => void;
  dispose: () => void;
}

export function createBuildingMaterials(): BuildingMaterials {
  const owned: T.Material[] = [];
  const wallCache = new Map<string, T.MeshStandardMaterial>();
  const floorCache = new Map<string, T.MeshStandardMaterial>();
  const accentCache = new Map<string, T.MeshStandardMaterial>();
  /** Intensité de base des enseignes / néons, renforcée la nuit. */
  const accentBase = new Map<T.MeshStandardMaterial, number>();
  let lastAccentNight = -1;
  const awningCache = new Map<number, T.MeshStandardMaterial>();

  const masonry = environmentMaps('masonry');
  const brickMaps = environmentMaps('brick_warm');
  const plasterMaps = environmentMaps('plaster_facade');
  const facadeGlassMaps = environmentMaps('facade_glass');
  const steelMaps = environmentMaps('steel_deck');
  const iceMaps = environmentMaps('ice');
  const mossMaps = environmentMaps('moss_stone');
  const basaltMaps = environmentMaps('basalt_ember');
  const woodMaps = environmentMaps('interior_wood');
  const tileMaps = environmentMaps('interior_tile');

  const glass = new T.MeshPhysicalMaterial({
    color: 0x5c8999,
    metalness: 0.18,
    roughness: 0.08,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.52,
  });
  const storefrontGlass = new T.MeshPhysicalMaterial({
    color: 0xaad9e6,
    metalness: 0.1,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.34,
  });
  const steel = new T.MeshStandardMaterial({
    color: 0x5c6870,
    map: steelMaps.color,
    normalMap: steelMaps.normal,
    roughnessMap: steelMaps.roughness,
    metalness: 0.65,
    roughness: 0.46,
  });
  const trim = new T.MeshStandardMaterial({ color: 0x2a3338, metalness: 0.38, roughness: 0.56 });
  const plinth = new T.MeshStandardMaterial({
    color: 0x5b6163,
    map: masonry.color,
    normalMap: masonry.normal,
    roughness: 0.88,
    metalness: 0.06,
  });
  const wood = new T.MeshStandardMaterial({
    color: 0xa87e58,
    map: woodMaps.color,
    normalMap: woodMaps.normal,
    roughnessMap: woodMaps.roughness,
    roughness: 0.72,
  });
  const cinemaScreen = new T.MeshStandardMaterial({
    color: 0xdff5ff,
    emissive: 0x6ecbff,
    emissiveIntensity: 1.95,
    roughness: 0.25,
  });
  owned.push(glass, storefrontGlass, steel, trim, plinth, wood, cinemaScreen);
  const facadeUniforms = createFacadeUniforms();
  applyNightWindows(glass, facadeUniforms, 0.45);
  applyNightWindows(storefrontGlass, facadeUniforms, 0.9);
  applyFacadeWeathering(plinth, facadeUniforms);

  const getWall = (
    color: number,
    district: DistrictId,
    archetype: BuildingArchetype,
    style?: FacadeStyle
  ) => {
    const resolvedStyle: FacadeStyle =
      style ??
      (archetype === 'construction'
        ? 'steel'
        : archetype === 'ranger_station' ||
            archetype === 'mountain_chalet' ||
            archetype === 'lake_boathouse' ||
            archetype === 'observation_tower'
          ? 'wood'
          : district === 'givremur'
            ? 'ice'
            : district === 'sylva' || district === 'foret_est'
              ? 'masonry'
              : district === 'braise'
                ? 'basalt'
                : 'plaster');
    const key = `${color}:${resolvedStyle}`;
    let m = wallCache.get(key);
    if (!m) {
      const maps =
        resolvedStyle === 'brick'
          ? brickMaps
          : resolvedStyle === 'plaster'
            ? plasterMaps
            : resolvedStyle === 'glass'
              ? facadeGlassMaps
              : resolvedStyle === 'steel'
                ? steelMaps
                : resolvedStyle === 'wood'
                  ? woodMaps
                  : resolvedStyle === 'ice'
                    ? iceMaps
                    : resolvedStyle === 'basalt'
                      ? basaltMaps
                      : district === 'sylva'
                        ? mossMaps
                        : masonry;
      m = new T.MeshStandardMaterial({
        color: new T.Color(color).lerp(new T.Color(0xffffff), resolvedStyle === 'plaster' ? 0.14 : 0.1),
        map: maps.color,
        normalMap: maps.normal,
        normalScale: new T.Vector2(0.55, 0.55),
        roughnessMap: maps.roughness,
        roughness: resolvedStyle === 'glass' ? 0.22 : resolvedStyle === 'ice' ? 0.34 : 0.84,
        metalness: resolvedStyle === 'glass' ? 0.42 : resolvedStyle === 'steel' ? 0.52 : 0.06,
      });
      if (resolvedStyle !== 'glass') applyFacadeWeathering(m, facadeUniforms);
      wallCache.set(key, m);
      owned.push(m);
    }
    return m;
  };

  const getFloor = (archetype: BuildingArchetype) => {
    const isWood =
      archetype === 'restaurant' ||
      archetype === 'bakery_cafe' ||
      archetype === 'cinema' ||
      archetype === 'greenhouse' ||
      archetype === 'residential' ||
      archetype === 'hotel' ||
      archetype === 'museum_library' ||
      archetype === 'ranger_station' ||
      archetype === 'mountain_chalet' ||
      archetype === 'lake_boathouse' ||
      archetype === 'observation_tower';
    const key = isWood ? 'wood' : archetype === 'construction' || archetype === 'gas_station' ? 'steel' : 'tile';
    let m = floorCache.get(key);
    if (!m) {
      const maps = key === 'wood' ? woodMaps : key === 'steel' ? steelMaps : tileMaps;
      m = new T.MeshStandardMaterial({
        color: key === 'wood' ? 0xaa835f : key === 'steel' ? 0x677077 : 0xcdd6d5,
        map: maps.color,
        normalMap: maps.normal,
        roughnessMap: maps.roughness,
        roughness: key === 'tile' ? 0.32 : 0.7,
        metalness: key === 'steel' ? 0.48 : 0.08,
      });
      floorCache.set(key, m);
      owned.push(m);
    }
    return m;
  };

  const getAccent = (color: number, emissiveIntensity = 1.65) => {
    const key = `${color}:${emissiveIntensity}`;
    let m = accentCache.get(key);
    if (!m) {
      m = new T.MeshStandardMaterial({
        color,
        emissive: new T.Color(color),
        emissiveIntensity,
        roughness: 0.3,
      });
      accentCache.set(key, m);
      accentBase.set(m, emissiveIntensity);
      if (lastAccentNight > 0) m.emissiveIntensity = emissiveIntensity * (0.8 + 0.55 * lastAccentNight);
      owned.push(m);
    }
    return m;
  };

  const getAwning = (color: number) => {
    let m = awningCache.get(color);
    if (!m) {
      m = new T.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.04 });
      awningCache.set(color, m);
      owned.push(m);
    }
    return m;
  };

  return {
    getWall,
    getFloor,
    getAccent,
    getAwning,
    glass,
    storefrontGlass,
    steel,
    trim,
    plinth,
    wood,
    cinemaScreen,
    setNightFactor(night: number) {
      facadeUniforms.bwNight.value = night;
      // Enseignes et néons : légèrement atténués en plein jour, éclatants la nuit.
      if (Math.abs(night - lastAccentNight) < 0.01) return;
      lastAccentNight = night;
      for (const [m, base] of accentBase) m.emissiveIntensity = base * (0.8 + 0.55 * night);
    },
    setWindowOccupancy(occupancy: number) {
      facadeUniforms.bwOccupancy.value = occupancy;
    },
    setWeathering(enabled: boolean) {
      facadeUniforms.bwWeather.value = enabled ? 1 : 0;
    },
    dispose() {
      for (const m of owned) m.dispose();
    },
  };
}

/** Ajoute les détails de toiture réalistes (HVAC, antenne, réservoir d'eau, verrière, panneaux solaires). */
function addRoofHardware(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials, h: number): void {
  if (spec.archetype === 'gas_station' || spec.archetype === 'metro_station' || spec.archetype === 'greenhouse') return;
  if (spec.shape === 'gable_roof' || spec.shape === 'dome' || spec.shape === 'cylinder_tower' || spec.shape === 'stepped_tower') return;
  const { x, z, w, d } = spec;
  // Parapet périphérique propre
  lod0.box(w + 0.3, 0.36, 0.24, x, h + 0.12, z + d / 2, mats.trim);
  lod0.box(w + 0.3, 0.36, 0.24, x, h + 0.12, z - d / 2, mats.trim);
  lod0.box(0.24, 0.36, d + 0.3, x + w / 2, h + 0.12, z, mats.trim);
  lod0.box(0.24, 0.36, d + 0.3, x - w / 2, h + 0.12, z, mats.trim);
  // Bloc HVAC + conduite
  lod0.box(2.1, 0.92, 1.5, x + w * 0.2, h + 0.46, z - d * 0.18, mats.steel);
  lod0.box(1.1, 0.65, 1.0, x - w * 0.22, h + 0.33, z + d * 0.16, mats.trim);
  if (spec.district === 'sylva') {
    // Panneaux solaires inclinés éco-quartier
    lod0.box(3.4, 0.12, 1.8, x - w * 0.14, h + 0.42, z - d * 0.12, mats.glass, 0, 0, false, 0.25);
  } else if (spec.district === 'braise' || spec.district === 'port_aigue') {
    // Réservoir d'eau cylindrique sur pieds (toiture industrielle réaliste)
    const tx = x - w * 0.22;
    const tz = z - d * 0.18;
    lod0.cylinder(0.95, 1.8, tx, h + 1.6, tz, mats.wood, 0, 0, 10);
    lod0.cone(1.05, 0.65, tx, h + 2.82, tz, mats.trim, 10);
    lod0.box(0.14, 0.8, 0.14, tx - 0.55, h + 0.4, tz - 0.55, mats.steel);
    lod0.box(0.14, 0.8, 0.14, tx + 0.55, h + 0.4, tz + 0.55, mats.steel);
  }
}

/** Ajoute une toiture à double pente + lucarnes + cheminée (toits variés non cubiques). */
function addGableRoof(spec: BuildingSpec, lod0: Batch, lod1: Batch, mats: BuildingMaterials, h: number): void {
  const { x, z, w, d } = spec;
  const roofCol = spec.roofColor ?? (spec.district === 'sylva' ? 0x455c44 : spec.district === 'port_aigue' ? 0x3b586e : 0x7d4034);
  const roofMat = mats.getAwning(roofCol);
  const ridgeH = Math.min(3.6, d * 0.24);
  const slopeLen = Math.hypot(d * 0.54, ridgeH);
  const slopeAngle = Math.atan2(ridgeH, d * 0.52);
  // Deux pans inclinés
  lod0.box(w + 0.7, 0.24, slopeLen, x, h + ridgeH * 0.5, z + d * 0.26, roofMat, 0, 0, false, slopeAngle);
  lod0.box(w + 0.7, 0.24, slopeLen, x, h + ridgeH * 0.5, z - d * 0.26, roofMat, 0, 0, false, -slopeAngle);
  lod1.box(w + 0.5, ridgeH * 0.75, d * 0.82, x, h + ridgeH * 0.38, z, roofMat);
  // Pignons d'extrémité + cheminée brique + lucarne centrale
  lod0.box(w * 0.96, ridgeH * 0.72, d * 0.44, x, h + ridgeH * 0.36, z, mats.trim);
  lod0.box(0.95, ridgeH + 1.3, 0.95, x + w * 0.3, h + (ridgeH + 1.3) * 0.5, z - d * 0.16, mats.plinth);
  lod0.box(2.2, 1.35, 1.2, x, h + ridgeH * 0.48, z + d * 0.32, mats.trim);
  lod0.box(1.5, 0.85, 0.12, x, h + ridgeH * 0.5, z + d * 0.32 + 0.62, mats.glass);
}

/** Ajoute un dôme architectural vitré ou cuivré au sommet des musées, banques et serres. */
function addArchitecturalDome(spec: BuildingSpec, lod0: Batch, lod1: Batch, mats: BuildingMaterials, h: number): void {
  const r = Math.min(spec.w, spec.d) * 0.36;
  const drumH = 1.4;
  lod0.cylinder(r + 0.3, drumH, spec.x, h + drumH / 2, spec.z, mats.plinth, 0, 0, 14);
  const domeMat = spec.archetype === 'greenhouse' ? mats.glass : mats.getAwning(spec.district === 'givremur' ? 0x7bc2d9 : 0x45756b);
  lod0.dome(r, spec.x, h + drumH, spec.z, domeMat, 14, 0.78);
  lod0.cylinder(0.24, 2.2, spec.x, h + drumH + r * 0.78 + 0.8, spec.z, mats.getAccent(spec.accent, 1.5), 0, 0, 8);
  lod1.dome(r, spec.x, h + drumH * 0.5, spec.z, domeMat, 10, 0.78);
}

/** Rend un gratte-ciel ou tour sculptée (gradins, cylindre vitré, tour sur podium, ou bâtiment en L). */
function renderShapedNonEnterable(
  spec: BuildingSpec,
  h: number,
  lod0: Batch,
  lod1: Batch,
  mats: BuildingMaterials,
  wallMat: T.Material,
  neonMat: T.Material
): boolean {
  const { x, z, w, d, floors, shape } = spec;
  if (!shape || shape === 'box' || shape === 'gable_roof' || shape === 'dome') return false;

  const redBeacon = mats.getAccent(0xff3b2d, 3.0);

  if (shape === 'cylinder_tower') {
    const rad = Math.min(w, d) * 0.48;
    // Podium carré vitré à la base + tour cylindrique mur-rideau
    const podH = Math.min(h * 0.22, 8.0);
    lod0.box(w, podH, d, x, podH / 2, z, mats.plinth);
    lod0.box(w - 0.6, podH - 1.2, d + 0.08, x, podH / 2, z, mats.glass);
    lod0.cylinder(rad, h - podH, x, podH + (h - podH) / 2, z, wallMat, 0, 0, 14);
    lod1.cylinder(rad, h, x, h / 2, z, wallMat, 0, 0, 10);
    lod1.cylinder(rad + 0.22, 0.5, x, h - 0.3, z, neonMat, 0, 0, 10);
    // Anneaux d'étages + couronne néon + héliport H + flèche
    for (let f = 2; f < floors; f += 2) {
      const fy = f * FLOOR_HEIGHT;
      if (fy < h - 1.2) {
        lod0.cylinder(rad + 0.22, 0.24, x, fy, z, mats.trim, 0, 0, 14);
        lod0.cylinder(rad + 0.09, 1.55, x, fy + 1.5, z, mats.glass, 0, 0, 14);
      }
    }
    lod0.cylinder(rad + 0.35, 0.45, x, h + 0.15, z, neonMat, 0, 0, 14);
    // Héliport au sommet + flèche avec balise aérienne rouge
    lod0.cylinder(rad * 0.72, 0.14, x, h + 0.08, z, mats.trim, 0, 0, 14);
    lod0.box(0.32, 0.18, rad * 0.7, x - rad * 0.22, h + 0.12, z, neonMat);
    lod0.box(0.32, 0.18, rad * 0.7, x + rad * 0.22, h + 0.12, z, neonMat);
    lod0.box(rad * 0.48, 0.18, 0.32, x, h + 0.12, z, neonMat);
    lod0.cylinder(0.22, 11, x, h + 5.5, z, mats.steel, 0, 0, 8);
    lod0.box(0.55, 0.55, 0.55, x, h + 11.2, z, redBeacon);
    return true;
  }

  if (shape === 'stepped_tower') {
    // Gratte-ciel en 3 retraits en gradins Art Déco / futuriste
    const h1 = h * 0.46;
    const h2 = h * 0.32;
    const h3 = h - h1 - h2;
    const tiers = [
      { tw: w, td: d, y0: 0, th: h1 },
      { tw: w * 0.78, td: d * 0.78, y0: h1, th: h2 },
      { tw: w * 0.54, td: d * 0.54, y0: h1 + h2, th: h3 },
    ];
    for (const t of tiers) {
      lod0.box(t.tw, t.th, t.td, x, t.y0 + t.th / 2, z, wallMat, 0, 0, true);
      lod1.box(t.tw, t.th, t.td, x, t.y0 + t.th / 2, z, wallMat, 0, 0, true);
      lod0.box(t.tw + 0.32, 0.32, t.td + 0.32, x, t.y0 + t.th, z, mats.trim);
      lod1.box(t.tw + 0.26, 0.3, t.td + 0.26, x, t.y0 + t.th, z, mats.trim);
      // Bandes vitrées verticales + horizontales
      const tierFloors = Math.max(1, Math.floor(t.th / FLOOR_HEIGHT));
      for (let f = 0; f < tierFloors; f++) {
        const fy = t.y0 + f * FLOOR_HEIGHT + 1.85;
        if (fy > t.y0 + t.th - 0.6) continue;
        lod0.box(t.tw * 0.84, 1.65, t.td + 0.1, x, fy, z, mats.glass);
        lod0.box(t.tw + 0.1, 1.65, t.td * 0.84, x, fy, z, mats.glass);
      }
      // Pilastres d'angle
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          lod0.box(0.55, t.th, 0.55, x + sx * (t.tw / 2), t.y0 + t.th / 2, z + sz * (t.td / 2), mats.trim);
        }
      }
    }
    // Bandeaux néon verticaux signature + flèche sommitale + feu rouge aviation
    lod0.box(0.28, h * 0.86, 0.2, x, h * 0.44, z + d * 0.27 + 0.18, neonMat);
    lod1.box(w * 0.45, 0.5, 0.25, x, h - 0.6, z + d * 0.27 + 0.15, neonMat);
    const spireH = Math.min(18, h * 0.28);
    lod0.cylinder(0.28, spireH, x, h + spireH / 2, z, mats.steel, 0, 0, 8, 0.06);
    lod1.cylinder(0.32, spireH, x, h + spireH / 2, z, mats.steel, 0, 0, 6, 0.08);
    lod0.box(0.6, 0.6, 0.6, x, h + spireH + 0.25, z, redBeacon);
    return true;
  }

  if (shape === 'podium_tower') {
    // Large socle commercial 2 étages + tour vitrée élancée au-dessus
    const podH = Math.min(7.6, h * 0.34);
    const towerH = Math.max(4, h - podH);
    const tw = w * 0.68;
    const td = d * 0.68;
    const tx = x - w * 0.08;
    const tz = z - d * 0.08;
    lod0.box(w, podH, d, x, podH / 2, z, mats.plinth, 0, 0, true);
    lod0.box(w * 0.86, 2.4, d + 0.08, x, 1.7, z, mats.storefrontGlass);
    lod0.box(w + 0.26, 0.28, d + 0.26, x, podH, z, mats.trim);
    lod0.box(tw, towerH, td, tx, podH + towerH / 2, tz, wallMat, 0, 0, true);
    lod1.box(w, podH, d, x, podH / 2, z, mats.plinth);
    lod1.box(tw, towerH, td, tx, podH + towerH / 2, tz, wallMat, 0, 0, true);
    const tFloors = Math.max(1, Math.floor(towerH / FLOOR_HEIGHT));
    for (let f = 0; f < tFloors; f++) {
      const fy = podH + f * FLOOR_HEIGHT + 1.8;
      if (fy > h - 0.6) continue;
      lod0.box(tw * 0.86, 1.6, td + 0.1, tx, fy, tz, mats.glass);
      lod0.box(tw + 0.1, 1.6, td * 0.86, tx, fy, tz, mats.glass);
    }
    lod0.box(tw + 0.3, 0.36, td + 0.3, tx, h, tz, neonMat);
    lod1.box(tw + 0.3, 0.36, td + 0.3, tx, h, tz, neonMat);
    if (floors >= 9) {
      lod0.cylinder(0.2, 9.5, tx, h + 4.75, tz, mats.steel, 0, 0, 8);
      lod0.box(0.55, 0.55, 0.55, tx, h + 9.7, tz, redBeacon);
    }
    return true;
  }

  if (shape === 'l_shape') {
    // Immeuble en L avec 2 ailes perpendiculaires (silhouette non cubique + jardinière en angle)
    const wing1W = w;
    const wing1D = d * 0.52;
    const wing1Z = z - d * 0.24;
    const wing2W = w * 0.5;
    const wing2D = d * 0.48;
    const wing2X = x - w * 0.25;
    const wing2Z = z + d * 0.26;
    const h2 = Math.max(FLOOR_HEIGHT * 2, h - FLOOR_HEIGHT);

    lod0.box(wing1W, h, wing1D, x, h / 2, wing1Z, wallMat, 0, 0, true);
    lod0.box(wing2W, h2, wing2D, wing2X, h2 / 2, wing2Z, wallMat, 0, 0, true);
    lod1.box(wing1W, h, wing1D, x, h / 2, wing1Z, wallMat, 0, 0, true);
    lod1.box(wing2W, h2, wing2D, wing2X, h2 / 2, wing2Z, wallMat, 0, 0, true);
    lod0.box(wing1W + 0.2, 0.3, wing1D + 0.2, x, h, wing1Z, mats.trim);
    lod0.box(wing2W + 0.2, 0.3, wing2D + 0.2, wing2X, h2, wing2Z, mats.trim);
    for (let f = 0; f < floors; f++) {
      const fy = f * FLOOR_HEIGHT + 1.85;
      lod0.box(wing1W * 0.82, 1.5, wing1D + 0.1, x, fy, wing1Z, mats.glass);
      if (fy < h2 - 0.5) {
        lod0.box(wing2W * 0.8, 1.5, wing2D + 0.1, wing2X, fy, wing2Z, mats.glass);
      }
    }
    // Placette d'angle paysagée dans le creux du L
    const cx = x + w * 0.24;
    const cz = z + d * 0.24;
    lod0.box(w * 0.42, 0.48, d * 0.42, cx, 0.24, cz, mats.plinth);
    lod0.box(w * 0.32, 0.36, d * 0.32, cx, 0.62, cz, mats.getAwning(0x4c8248));
    lod0.box(wing1W * 0.6, 0.2, 0.14, x, h - 0.45, wing1Z + wing1D / 2 + 0.1, neonMat);
    return true;
  }

  return false;
}

function addBalconyMeshes(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials): void {
  const balconies = computeBuildingBalconies(spec);
  if (!balconies.length) return;
  for (const bal of balconies) {
    // Dalle moulurée avec rebord avant & consoles latérales en sous-face
    lod0.box(bal.w, bal.slabH, bal.d, bal.x, bal.y + bal.slabH / 2, bal.z, mats.plinth);
    lod0.box(bal.w + 0.08, 0.045, bal.d + 0.06, bal.x, bal.y + bal.slabH, bal.z + 0.02, mats.trim);
    for (const sx of [-1, 1]) {
      lod0.box(0.12, 0.2, bal.d * 0.72, bal.x + sx * (bal.w * 0.36), bal.y - 0.08, bal.z - 0.06, mats.trim);
    }
    const ry = bal.y + bal.slabH;
    const frontZ = bal.z + bal.d / 2 - bal.railThick / 2;
    const leftX = bal.x - bal.w / 2 + bal.railThick / 2;
    const rightX = bal.x + bal.w / 2 - bal.railThick / 2;
    // Main courante fine + plinthe basse + panneaux de verre teinté translucide (sans bloc opaque)
    lod0.box(bal.w, 0.06, bal.railThick, bal.x, ry + bal.railH - 0.03, frontZ, mats.steel);
    lod0.box(bal.w, 0.05, bal.railThick, bal.x, ry + 0.025, frontZ, mats.steel);
    lod0.box(bal.w - 0.14, bal.railH - 0.12, 0.025, bal.x, ry + bal.railH / 2, frontZ, mats.glass);
    for (const sx of [leftX, rightX]) {
      lod0.box(bal.railThick, 0.06, bal.d, sx, ry + bal.railH - 0.03, bal.z, mats.steel);
      lod0.box(bal.railThick, 0.05, bal.d, sx, ry + 0.025, bal.z, mats.steel);
      lod0.box(0.025, bal.railH - 0.12, bal.d - 0.12, sx, ry + bal.railH / 2, bal.z, mats.glass);
    }
    const posts = Math.max(2, Math.round(bal.w / 1.4) + 1);
    for (let i = 0; i < posts; i++) {
      const px = bal.x + (i / (posts - 1) - 0.5) * (bal.w - 0.1);
      lod0.box(0.055, bal.railH - 0.04, 0.055, px, ry + bal.railH / 2, frontZ, mats.steel);
    }
    // Potelets arrière contre la façade
    lod0.box(0.055, bal.railH - 0.04, 0.055, leftX, ry + bal.railH / 2, bal.z - bal.d / 2 + 0.04, mats.steel);
    lod0.box(0.055, bal.railH - 0.04, 0.055, rightX, ry + bal.railH / 2, bal.z - bal.d / 2 + 0.04, mats.steel);
    // Jardinière fleurie accrochée au balcon sur les immeubles résidentiels / hôtels
    if (bal.floor % 2 === 1 && bal.w >= 3.2) {
      const boxCol = mats.getAwning(0x9a593f);
      const leafCol = mats.getAwning(0x3f7540);
      const bloomCol = mats.getAwning(spec.accent || 0xe86b84);
      const px = bal.x + (bal.floor % 4 === 1 ? -bal.w * 0.22 : bal.w * 0.22);
      lod0.box(1.15, 0.22, 0.24, px, ry + 0.78, frontZ + 0.14, boxCol);
      lod0.box(1.06, 0.16, 0.2, px, ry + 0.94, frontZ + 0.14, leafCol);
      lod0.box(0.84, 0.1, 0.16, px, ry + 1.02, frontZ + 0.14, bloomCol);
    }
  }
}

/** Ajoute meneaux verticaux, climatiseurs muraux et appliques commerciales sur les façades. */
function addFacadeArchitecturalDetails(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials, h: number): void {
  const { x, z, w, d, floors } = spec;
  // Blocs climatisation muraux sur pignons latéraux / arrière
  if (floors >= 2 && spec.archetype !== 'greenhouse' && spec.archetype !== 'construction') {
    const fanDark = mats.trim;
    for (let f = 1; f < Math.min(floors, 4); f += 2) {
      const ay = f * FLOOR_HEIGHT + 2.35;
      const ax = x + w / 2 + 0.22;
      const az = z - d * 0.24;
      lod0.box(0.42, 0.56, 0.78, ax, ay, az, mats.plinth);
      lod0.cylinder(0.18, 0.45, ax + 0.02, ay, az - 0.12, fanDark, Math.PI / 2, Math.PI / 2, 10);
    }
  }
  // Enseigne drapeau perpendiculaire + appliques de façade sur commerces
  if (COMMERCIAL_ARCHETYPES.has(spec.archetype)) {
    const signX = x - w / 2 - 0.38;
    const accentGlow = mats.getAccent(spec.accent, 1.5);
    lod0.box(0.74, 0.06, 0.06, signX + 0.22, 3.32, z + d / 2 - 0.18, mats.steel);
    lod0.box(0.1, 0.62, 0.68, signX, 3.32, z + d / 2 - 0.18, mats.trim);
    lod0.box(0.12, 0.44, 0.52, signX, 3.32, z + d / 2 - 0.18, accentGlow);
    for (const sx of [-1, 1]) {
      lod0.box(0.14, 0.28, 0.1, x + sx * (w * 0.44), 2.35, z + d / 2 + 0.07, mats.steel);
      lod0.box(0.1, 0.2, 0.04, x + sx * (w * 0.44), 2.35, z + d / 2 + 0.12, mats.getAccent(0xffd28a, 1.2));
    }
  }
}

/** Ajoute un auvent commercial coloré avec rayures claires au-dessus de la vitrine. */
function addCommercialAwning(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials): void {
  const awningCol = spec.awningColor ?? spec.accent;
  const awMat = mats.getAwning(awningCol);
  const creamMat = mats.getAwning(0xe8e2d2);
  const { x, z, w, d } = spec;
  const awW = Math.min(w * 0.78, w - 1.2);
  const stripes = Math.max(4, Math.floor(awW / 1.1));
  const sw = awW / stripes;
  for (let i = 0; i < stripes; i++) {
    const sx = x - awW / 2 + (i + 0.5) * sw;
    lod0.box(sw - 0.03, 0.18, 1.35, sx, 3.12, z + d / 2 + 0.65, i % 2 === 0 ? awMat : creamMat, 0, 0, false, 0.22);
  }
}

export function renderBuildingMeshes(
  spec: BuildingSpec,
  colliders: Prop[],
  lod0: Batch,
  lod1: Batch,
  mats: BuildingMaterials
): void {
  if (spec.archetype === 'player_house') {
    renderPlayerHouseMeshes(spec, lod0, lod1, mats);
    return;
  }
  const baseY = spec.baseY ?? 0;
  const prevOffset0 = lod0.yOffset;
  const prevOffset1 = lod1.yOffset;
  lod0.yOffset += baseY;
  lod1.yOffset += baseY;
  try {
  const h = buildingHeight(spec);
  const { x, z, w, d, floors } = spec;
  const wallMat = mats.getWall(spec.color, spec.district, spec.archetype, spec.facadeStyle);
  const floorMat = mats.getFloor(spec.archetype);
  const neonMat = mats.getAccent(
    spec.accent,
    spec.archetype === 'hq_tower' || spec.archetype === 'cinema' || spec.archetype === 'shop' || spec.archetype === 'arcade_club'
      ? 2.15
      : 1.4
  );

  // Formes architecturales avancées pour bâtiments non visitables (gratte-ciels, tours rondes, gradins, L)
  if (!spec.enterable && renderShapedNonEnterable(spec, h, lod0, lod1, mats, wallMat, neonMat)) {
    return;
  }

  // LOD 1 enrichi : enveloppe + socle + bandes vitrées + corniche + bandeau d'accent (jamais un cube nu)
  lod1.box(w, h, d, x, h / 2, z, wallMat, 0, 0, true);
  lod1.box(w + 0.28, 0.3, d + 0.28, x, h - 0.1, z, mats.trim);
  lod1.box(w * 0.78, Math.max(1.2, h * 0.45), d + 0.08, x, h * 0.54, z, mats.glass);
  lod1.box(w + 0.08, Math.max(1.2, h * 0.45), d * 0.78, x, h * 0.54, z, mats.glass);
  lod1.box(w * 0.72, 0.34, 0.16, x, Math.min(h - 0.8, 4.15), z + d / 2 + 0.12, neonMat);

  // ── Bâtiments d'îlot (non-visitables mais très détaillés visuellement) ──
  if (!spec.enterable) {
    lod0.box(w, h, d, x, h / 2, z, wallMat, 0, 0, true);
    // Socle pierre rez-de-chaussée + corniches d'étages
    lod0.box(w + 0.2, 0.72, d + 0.2, x, 0.36, z, mats.plinth);
    // Pilastres d'angle verticaux pour le relief architectural
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        lod0.box(0.45, h, 0.45, x + sx * (w / 2), h / 2, z + sz * (d / 2), mats.trim);
      }
    }
    // Fenêtres vitrées + huisseries + balcons optionnels sur chaque étage
    for (let f = 0; f < floors; f++) {
      const fy = f * FLOOR_HEIGHT + 1.88;
      // Bandeau corniche d'étage
      if (f > 0) {
        lod0.box(w + 0.18, 0.14, d + 0.18, x, f * FLOOR_HEIGHT, z, mats.trim);
      }
      // Baies vitrées avec appui & cadre
      lod0.box(w * 0.82, 1.52, 0.1, x, fy, z + d / 2 + 0.05, mats.glass);
      lod0.box(w * 0.82, 1.52, 0.1, x, fy, z - d / 2 - 0.05, mats.glass);
      lod0.box(0.1, 1.52, d * 0.8, x + w / 2 + 0.05, fy, z, mats.glass);
      lod0.box(0.1, 1.52, d * 0.8, x - w / 2 - 0.05, fy, z, mats.glass);
      // Appuis de fenêtre horizontaux & meneaux verticaux
      lod0.box(w * 0.86, 0.1, 0.22, x, fy - 0.8, z + d / 2 + 0.08, mats.trim);
      lod0.box(w * 0.86, 0.1, 0.22, x, fy - 0.8, z - d / 2 - 0.08, mats.trim);
      for (const mx of [-w * 0.22, 0, w * 0.22]) {
        lod0.box(0.09, 1.54, 0.14, x + mx, fy, z + d / 2 + 0.06, mats.trim);
      }
    }
    addBalconyMeshes(spec, lod0, mats);
    addFacadeArchitecturalDetails(spec, lod0, mats, h);
    // Auvent coloré de commerce de rez-de-chaussée si présent
    if (spec.awningColor) {
      addCommercialAwning(spec, lod0, mats);
    }
    // Bandeau lumineux discret en corniche
    lod0.box(w * 0.64, 0.2, 0.16, x, h - 0.45, z + d / 2 + 0.1, neonMat);
    if (spec.shape === 'gable_roof') {
      addGableRoof(spec, lod0, lod1, mats, h);
    } else if (spec.shape === 'dome' || spec.archetype === 'greenhouse') {
      addArchitecturalDome(spec, lod0, lod1, mats, h);
    } else {
      addRoofHardware(spec, lod0, mats, h);
    }
    return;
  }

  // ── Bâtiments VISITABLES (76 lieux avec intérieurs complets & vitrines) ──
  lod0.box(w - 0.42, 0.07, d - 0.42, x, 0.035, z, floorMat, 0, 0, true);

  for (const col of colliders) {
    if (!col.collisionOnly) continue;
    if (col.kind === 'window_glass' || col.kind === 'balcony' || col.kind === 'railing') continue;
    const isSlab = col.h <= 0.34 && (col.w > 2 || col.d > 2);
    const isStep = col.h <= FLOOR_HEIGHT && col.w <= 2.2 && col.d <= 1.2 && col.y !== undefined;
    const m =
      spec.archetype === 'construction' || spec.archetype === 'gas_station'
        ? isSlab
          ? wallMat
          : mats.steel
        : isSlab
          ? floorMat
          : isStep
            ? mats.trim
            : wallMat;
    lod0.box(col.w, col.h, col.d, col.x, (col.y ?? baseY) - baseY + col.h / 2, col.z, m, 0, 0, true);
  }

  // Pilastres d'angle + vitrages réels sur toutes les ouvertures de fenêtres !
  if (spec.archetype !== 'construction' && spec.archetype !== 'gas_station' && spec.archetype !== 'metro_station') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        lod0.box(0.42, h, 0.42, x + sx * (w / 2), h / 2, z + sz * (d / 2), mats.trim);
      }
    }
    // Encadrements et meneaux fins des baies vitrées (les panneaux de verre sont rendus par GlassPanelSystem)
    for (let f = 0; f < floors; f++) {
      const sillY = f * FLOOR_HEIGHT + 1.02;
      lod0.box(0.12, 0.06, d - 1.3, x + w / 2 - 0.14, sillY, z, mats.trim);
      lod0.box(0.12, 0.06, d - 1.3, x - w / 2 + 0.14, sillY, z, mats.trim);
      if (f >= 1) {
        lod0.box(w - 1.3, 0.06, 0.12, x, sillY, z + d / 2 - 0.14, mats.trim);
        lod0.box(w - 1.3, 0.06, 0.12, x, sillY, z - d / 2 + 0.14, mats.trim);
      }
    }
    addBalconyMeshes(spec, lod0, mats);
    addFacadeArchitecturalDetails(spec, lod0, mats, h);
    // Encadrement de porte lumineux devant l'entrée principale +Z
    const doorHalf =
      spec.archetype === 'warehouse' || spec.archetype === 'fire_station' || spec.archetype === 'hq_tower'
        ? 2.3
        : 1.75;
    lod0.box(0.18, 2.95, 0.34, x - doorHalf, 1.48, z + d / 2 + 0.04, mats.trim);
    lod0.box(0.18, 2.95, 0.34, x + doorHalf, 1.48, z + d / 2 + 0.04, mats.trim);
    lod0.box(doorHalf * 2 + 0.36, 0.22, 0.36, x, 2.96, z + d / 2 + 0.04, mats.trim);
    // Encadrements de vitrines commerciales (+Z) & auvents (vitrages gérés par GlassPanelSystem)
    if (COMMERCIAL_ARCHETYPES.has(spec.archetype)) {
      const vitW = Math.max(1.2, w / 2 - doorHalf - 0.8);
      if (w / 2 - doorHalf > 1.2) {
        lod0.box(vitW + 0.1, 0.08, 0.14, x - doorHalf - vitW / 2 - 0.3, 0.4, z + d / 2 + 0.04, mats.trim);
        lod0.box(vitW + 0.1, 0.08, 0.14, x + doorHalf + vitW / 2 + 0.3, 0.4, z + d / 2 + 0.04, mats.trim);
        lod0.box(vitW + 0.1, 0.08, 0.14, x - doorHalf - vitW / 2 - 0.3, 2.6, z + d / 2 + 0.04, mats.trim);
        lod0.box(vitW + 0.1, 0.08, 0.14, x + doorHalf + vitW / 2 + 0.3, 2.6, z + d / 2 + 0.04, mats.trim);
      }
      if (AWNING_ARCHETYPES.has(spec.archetype)) {
        addCommercialAwning(spec, lod0, mats);
      }
    }
  }

  // Bandeau d'enseigne néon en façade (placé juste sous l'enseigne texte pour ne jamais la recouvrir)
  const fasciaY = spec.archetype === 'gas_station' || spec.archetype === 'metro_station'
    ? Math.min(h - 0.38, FLOOR_HEIGHT + 0.22)
    : Math.min(h - 0.38, 3.44);
  lod0.box(w * 0.82, 0.22, 0.16, x, fasciaY, z + d / 2 + 0.12, mats.trim);
  lod0.box(w * 0.74, 0.1, 0.08, x, fasciaY, z + d / 2 + 0.18, neonMat);

  if (spec.archetype === 'museum_library' || spec.archetype === 'bank_bw' || spec.archetype === 'greenhouse') {
    addArchitecturalDome(spec, lod0, lod1, mats, h);
  } else if (spec.shape === 'gable_roof') {
    addGableRoof(spec, lod0, lod1, mats, h);
  } else {
    addRoofHardware(spec, lod0, mats, h);
  }

  // Décorations intérieures riches de tous les archétypes
  renderInteriorDecor(spec, lod0, mats);
  } finally {
    lod0.yOffset = prevOffset0;
    lod1.yOffset = prevOffset1;
  }
}
