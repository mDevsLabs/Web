/**
 * ============================================================================
 * DÉCORATIONS INTÉRIEURES AAA POUR TOUTES LES BOUTIQUES & LIEUX VISITABLES
 * ============================================================================
 *
 * Rendu 100 % batché par chunk (LOD 0) pour tenir 8K · AAA · 140 FPS :
 *  - Mannequins 3D en vitrine portant les palettes des tenues BlackWorld ;
 *  - Râteliers d'armes 3D éclairés (fusils, canons, lunettes, chargeurs) ;
 *  - Socles holographiques, rayonnages garnis de marchandises colorées ;
 *  - Vitrines à pâtisseries, machines expresso, tables dressées & parasols ;
 *  - Bornes d'arcade lumineuses, rayonnages de livres, coffre de banque doré,
 *    pompes à essence, lits médicaux & moniteurs, portiques de métro ;
 *  - Anneau lumineux d'interaction au sol devant chaque comptoir !
 */

import * as T from 'three';
import { Batch, material } from '../render/primitives.ts';
import type { BuildingMaterials } from './buildings.ts';
import { buildingHeight, FLOOR_HEIGHT, type BuildingSpec } from './buildings-data.ts';
import { renderInteriorDetails } from './interior-details.ts';

const OUTFIT_SHOWCASE_COLORS = [
  { torso: 0x4c7c4e, trim: 0x9ef086 }, // Sylva
  { torso: 0x35647a, trim: 0x76d6f5 }, // Port-Aigue
  { torso: 0x9cc7d9, trim: 0xe6f8ff }, // Cryo
  { torso: 0xa64228, trim: 0xff803b }, // Braise
  { torso: 0x262c30, trim: 0xe6c15c }, // Sentinelle Owl
  { torso: 0x2f4152, trim: 0x44f2d0 }, // Cyber Apex
];

const MERCH_COLORS = [0xd9594c, 0x4f9cd9, 0xe6be5c, 0x67bf78, 0xb87ee6, 0xe68b4c, 0x52c7b8];

/** Hauteurs empilées sans coplanarité (sol intérieur à y = 0.070 → zéro Z-fighting). */
export const INTERIOR_FLOOR_TOP_Y = 0.07;
export const CARPET_CENTER_Y = 0.088;
export const CARPET_HEIGHT = 0.024;
export const CARPET_TOP_Y = CARPET_CENTER_Y + CARPET_HEIGHT / 2; // 0.100
export const INTERACTION_PAD_CENTER_Y = 0.112;
export const INTERACTION_PAD_HEIGHT = 0.018;
export const INTERACTION_PAD_TOP_Y = INTERACTION_PAD_CENTER_Y + INTERACTION_PAD_HEIGHT / 2; // 0.121

const floorOverlayCache = new Map<number, T.MeshStandardMaterial>();
function floorOverlayMaterial(color: number, roughness = 0.88, metalness = 0.08): T.MeshStandardMaterial {
  const key = color * 31 + Math.round(roughness * 100);
  let m = floorOverlayCache.get(key);
  if (!m) {
    m = new T.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    floorOverlayCache.set(key, m);
  }
  return m;
}

/** Tapis intérieur surélevé au-dessus du carrelage/parquet avec liseré propre (zéro Z-fighting). */
function addInteriorCarpet(lod0: Batch, w: number, d: number, x: number, z: number, color: number, borderColor?: number): void {
  const mainMat = floorOverlayMaterial(color, 0.92, 0.04);
  lod0.box(w, CARPET_HEIGHT, d, x, CARPET_CENTER_Y, z, mainMat);
  if (borderColor !== undefined) {
    const trimMat = floorOverlayMaterial(borderColor, 0.85, 0.08);
    const t = 0.14;
    const by = CARPET_CENTER_Y + 0.004;
    lod0.box(w, 0.02, t, x, by, z - d / 2 + t / 2, trimMat);
    lod0.box(w, 0.02, t, x, by, z + d / 2 - t / 2, trimMat);
    lod0.box(t, 0.02, Math.max(0.2, d - t * 2), x - w / 2 + t / 2, by, z, trimMat);
    lod0.box(t, 0.02, Math.max(0.2, d - t * 2), x + w / 2 - t / 2, by, z, trimMat);
  }
}

function addPottedPlant(lod0: Batch, px: number, pz: number, y = 0): void {
  const pot = material(0x8c563a, 0.08, 0.85);
  const foliage = material(0x467844, 0.05, 0.9);
  const darkLeaf = material(0x325e36, 0.05, 0.92);
  lod0.cylinder(0.24, 0.42, px, y + 0.21, pz, pot);
  lod0.cylinder(0.27, 0.08, px, y + 0.42, pz, pot);
  lod0.box(0.42, 0.46, 0.42, px, y + 0.72, pz, foliage, 0.4);
  lod0.box(0.32, 0.36, 0.32, px, y + 1.0, pz, darkLeaf, 1.1);
}

/** Mannequin 3D élégant présentant une tenue BlackWorld sur podium lumineux. */
function addMannequin(
  lod0: Batch,
  mx: number,
  mz: number,
  paletteIdx: number,
  mats: BuildingMaterials,
  y = 0
): void {
  const p = OUTFIT_SHOWCASE_COLORS[paletteIdx % OUTFIT_SHOWCASE_COLORS.length];
  const torsoMat = material(p.torso, 0.16, 0.65);
  const pantsMat = material(0x232a2e, 0.1, 0.78);
  const accentMat = mats.getAccent(p.trim, 1.3);
  const skinMat = material(0xc8c0b4, 0.15, 0.45);
  const baseMat = material(0x1f282c, 0.35, 0.42);

  // Socle podium + liseré lumineux
  lod0.cylinder(0.52, 0.18, mx, y + 0.09, mz, baseMat);
  lod0.cylinder(0.54, 0.04, mx, y + 0.18, mz, accentMat);
  // Jambes
  lod0.cylinder(0.08, 0.68, mx - 0.11, y + 0.54, mz, pantsMat);
  lod0.cylinder(0.08, 0.68, mx + 0.11, y + 0.54, mz, pantsMat);
  // Torse & épaulettes
  lod0.box(0.42, 0.54, 0.22, mx, y + 1.16, mz, torsoMat);
  lod0.box(0.54, 0.14, 0.24, mx, y + 1.38, mz, torsoMat);
  lod0.box(0.3, 0.06, 0.25, mx, y + 1.24, mz, accentMat);
  // Bras
  lod0.cylinder(0.055, 0.48, mx - 0.26, y + 1.14, mz, torsoMat);
  lod0.cylinder(0.055, 0.48, mx + 0.26, y + 1.14, mz, torsoMat);
  // Tête mannequin stylisée
  lod0.cylinder(0.11, 0.22, mx, y + 1.59, mz, skinMat);
  lod0.box(0.18, 0.05, 0.15, mx, y + 1.62, mz + 0.06, accentMat);
}

/** Râtelier d'armes 3D mural avec silhouettes de fusils/snipers et rétro-éclairage LED. */
function addWeaponRack(
  lod0: Batch,
  rx: number,
  rz: number,
  mats: BuildingMaterials,
  accentColor: number,
  y = 0
): void {
  const gunMetal = material(0x2b3438, 0.65, 0.36);
  const gunStock = material(0x525d56, 0.3, 0.62);
  const glow = mats.getAccent(accentColor, 1.8);

  // Panneau arrière + rétroéclairage LED
  lod0.box(1.55, 1.95, 0.18, rx, y + 1.45, rz, mats.trim);
  lod0.box(1.42, 0.06, 0.1, rx, y + 2.34, rz + 0.12, glow);
  lod0.box(1.42, 0.06, 0.1, rx, y + 0.56, rz + 0.12, glow);

  // 3 armes 3D exposées horizontalement (corps + canon + crosse + chargeur + optique)
  for (let row = 0; row < 3; row++) {
    const gy = y + 0.92 + row * 0.52;
    const gz = rz + 0.16;
    // Corps & canon
    lod0.box(0.76, 0.1, 0.07, rx - 0.04, gy, gz, gunMetal);
    lod0.box(0.42, 0.045, 0.045, rx + 0.42, gy + 0.015, gz, gunMetal);
    // Crosse
    lod0.box(0.28, 0.13, 0.06, rx - 0.48, gy - 0.01, gz, gunStock);
    // Chargeur & optique
    lod0.box(0.08, 0.18, 0.05, rx + 0.04, gy - 0.12, gz, gunMetal);
    lod0.box(0.18, 0.06, 0.06, rx - 0.02, gy + 0.09, gz, glow);
  }
}

/** Rayonnage commercial garni de boîtes et produits multicolores. */
function addMerchShelf(
  lod0: Batch,
  sx: number,
  sz: number,
  rotY: number,
  mats: BuildingMaterials,
  seed: number,
  y = 0
): void {
  const w = rotY === 0 ? 1.8 : 0.46;
  const d = rotY === 0 ? 0.46 : 1.8;
  // Structure verticale
  lod0.box(w, 2.05, d, sx, y + 1.02, sz, mats.trim);
  // 3 étages d'articles colorés dépassant légèrement du rayonnage
  for (let level = 0; level < 3; level++) {
    const ly = y + 0.52 + level * 0.55;
    for (let k = -1; k <= 1; k++) {
      const mColor = MERCH_COLORS[(seed + level * 3 + k + 7) % MERCH_COLORS.length];
      const itemMat = material(mColor, 0.18, 0.52);
      const ix = rotY === 0 ? sx + k * 0.5 : sx;
      const iz = rotY === 0 ? sz : sz + k * 0.5;
      lod0.box(rotY === 0 ? 0.34 : 0.52, 0.28, rotY === 0 ? 0.52 : 0.34, ix, ly, iz, itemMat);
    }
  }
}

/** Halo lumineux au sol devant un comptoir pour indiquer visuellement la zone [E]. */
function addInteractionPad(lod0: Batch, px: number, pz: number, color: number, mats: BuildingMaterials): void {
  const glow = mats.getAccent(color, 1.9);
  const dark = floorOverlayMaterial(0x162220, 0.52, 0.25);
  // Empilé nettement au-dessus du sol (0.070) et des tapis (0.100) pour éliminer tout Z-fighting
  lod0.box(1.36, INTERACTION_PAD_HEIGHT, 1.36, px, INTERACTION_PAD_CENTER_Y, pz, dark);
  const frameY = INTERACTION_PAD_TOP_Y + 0.006;
  lod0.box(1.54, 0.024, 0.09, px, frameY, pz - 0.72, glow);
  lod0.box(1.54, 0.024, 0.09, px, frameY, pz + 0.72, glow);
  lod0.box(0.09, 0.024, 1.54, px - 0.72, frameY, pz, glow);
  lod0.box(0.09, 0.024, 1.54, px + 0.72, frameY, pz, glow);
}

/** Comptoir vitré + caisse + écran POS lumineux. */
function addCheckoutCounter(
  lod0: Batch,
  cx: number,
  cz: number,
  cw: number,
  accent: number,
  mats: BuildingMaterials
): void {
  const neon = mats.getAccent(accent, 1.85);
  const screenMat = mats.getAccent(0x7beeff, 1.9);
  const counterTop = material(0x232d30, 0.38, 0.32);

  // Plateau comptoir + bandeau LED avant
  lod0.box(cw, 0.1, 0.98, cx, 1.06, cz, counterTop);
  lod0.box(cw - 0.2, 0.08, 0.06, cx, 0.84, cz + 0.48, neon);
  // Caisse / écran POS + lecteur carte & suspensions lumineuses au-dessus du comptoir
  lod0.box(0.55, 0.14, 0.42, cx - cw * 0.22, 1.16, cz, mats.trim);
  lod0.box(0.46, 0.32, 0.05, cx - cw * 0.22, 1.38, cz - 0.05, screenMat);
  lod0.box(0.14, 0.08, 0.18, cx - cw * 0.04, 1.15, cz + 0.22, mats.trim);
  lod0.box(0.1, 0.05, 0.03, cx - cw * 0.04, 1.2, cz + 0.26, neon);
  for (const sx of [-cw * 0.24, cw * 0.24]) {
    lod0.cylinder(0.02, 0.75, cx + sx, 2.88, cz, mats.steel, 0, 0, 6);
    lod0.cone(0.24, 0.22, cx + sx, 2.46, cz, mats.trim, 10);
    lod0.dome(0.11, cx + sx, 2.38, cz, neon, 8, 0.7);
  }
  // Vitrine d'objets en verre sur le côté du comptoir
  lod0.box(cw * 0.42, 0.34, 0.74, cx + cw * 0.2, 1.26, cz, mats.glass);
  lod0.box(cw * 0.3, 0.12, 0.36, cx + cw * 0.2, 1.16, cz, neon);
  // Halo d'interaction au sol devant le comptoir
  addInteractionPad(lod0, cx, cz + 1.55, accent, mats);
}

/**
 * Génère toute la décoration intérieure riche d'un bâtiment visitable (LOD 0).
 */
export function renderInteriorDecor(
  spec: BuildingSpec,
  lod0: Batch,
  mats: BuildingMaterials
): void {
  const h = buildingHeight(spec);
  const { x, z, w, d, floors, accent } = spec;
  const neonMat = mats.getAccent(accent, 1.9);
  const warmLight = mats.getAccent(0xffe6b8, 1.55);
  const seed = Math.abs(Math.round(x * 7 + z * 13)) % 97;

  // Luminaires plafonniers sur chaque étage (hors stations ouvertes)
  if (spec.archetype !== 'gas_station' && spec.archetype !== 'construction') {
    for (let f = 0; f < floors; f++) {
      const ceilY = (f + 1) * FLOOR_HEIGHT - 0.32;
      if (ceilY < h - 0.25) {
        lod0.box(Math.min(w * 0.56, 6.4), 0.06, 0.28, x - 0.8, ceilY, z - d * 0.15, warmLight);
        lod0.box(Math.min(w * 0.48, 5.2), 0.06, 0.28, x - 0.8, ceilY, z + d * 0.18, warmLight);
      }
    }
  }

  switch (spec.archetype) {
    case 'shop': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      const cw = Math.min(5.2, w * 0.42);
      // Tapis central de la boutique (surélevé proprement sans Z-fighting)
      addInteriorCarpet(lod0, w * 0.52, d * 0.48, x - 0.4, z + 0.6, 0x243330, 0x3b544e);
      addCheckoutCounter(lod0, cx, cz, cw, accent, mats);
      // 2 râteliers d'armes 3D sur le mur du fond
      addWeaponRack(lod0, cx - 1.5, z - d / 2 + 0.48, mats, accent);
      addWeaponRack(lod0, cx + 1.5, z - d / 2 + 0.48, mats, accent);
      // 2 mannequins 3D en vitrine avant (visibles depuis la rue !)
      addMannequin(lod0, x - w * 0.34, z + d / 2 - 1.15, seed, mats);
      addMannequin(lod0, x + w * 0.24, z + d / 2 - 1.15, seed + 2, mats);
      // 2 rayonnages latéraux remplis de produits colorés
      addMerchShelf(lod0, x - w / 2 + 0.65, z + 0.2, Math.PI / 2, mats, seed);
      addMerchShelf(lod0, x - w / 2 + 0.65, z - 2.2, Math.PI / 2, mats, seed + 3);
      // Plantes en pot de part et d'autre de l'entrée
      addPottedPlant(lod0, x - 2.35, z + d / 2 - 0.9);
      addPottedPlant(lod0, x + 2.35, z + d / 2 - 0.9);
      break;
    }

    case 'armory': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      const cw = Math.min(5.2, w * 0.42);
      addCheckoutCounter(lod0, cx, cz, cw, accent, mats);
      // 3 râteliers tactiques muraux
      for (let i = -1; i <= 1; i++) {
        addWeaponRack(lod0, cx + i * 1.9, z - d / 2 + 0.48, mats, accent);
      }
      // Caisses de munitions militaires vert olive + établi d'entretien
      const ammoMat = material(0x4b5c42, 0.25, 0.78);
      lod0.box(1.1, 0.65, 0.7, x - w / 2 + 1.05, 0.35, z + 0.8, ammoMat);
      lod0.box(0.95, 0.55, 0.62, x - w / 2 + 1.05, 0.92, z + 0.8, ammoMat, 0.18);
      // Mannequin tactique blindé
      addMannequin(lod0, x - w * 0.34, z + d / 2 - 1.2, 4, mats);
      break;
    }

    case 'fashion_shop': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      const cw = Math.min(4.8, w * 0.4);
      // Tapis podium élégant bordeaux / crème
      addInteriorCarpet(lod0, w * 0.58, d * 0.56, x - 0.3, z + 0.5, 0x6e3545, 0xc9b48e);
      addCheckoutCounter(lod0, cx, cz, cw, accent, mats);
      // 4 mannequins 3D en vitrine et sur podium central !
      addMannequin(lod0, x - w * 0.33, z + d / 2 - 1.1, seed, mats);
      addMannequin(lod0, x + w * 0.24, z + d / 2 - 1.1, seed + 1, mats);
      addMannequin(lod0, x - w * 0.18, z + 1.2, seed + 3, mats);
      addMannequin(lod0, x + w * 0.1, z + 1.2, seed + 4, mats);
      // Portants de vêtements colorés + grand miroir encadré or
      addMerchShelf(lod0, x - w / 2 + 0.62, z - 0.4, Math.PI / 2, mats, seed + 1);
      const goldMat = mats.getAccent(0xe6c15c, 0.7);
      const mirrorMat = new T.MeshStandardMaterial({ color: 0xb8d4e0, metalness: 0.92, roughness: 0.08 });
      lod0.box(1.5, 2.2, 0.08, x - w * 0.14, 1.3, z - d / 2 + 0.45, goldMat);
      lod0.box(1.32, 2.02, 0.06, x - w * 0.14, 1.3, z - d / 2 + 0.49, mirrorMat);
      addPottedPlant(lod0, x - 2.3, z + d / 2 - 0.9);
      addPottedPlant(lod0, x + 2.3, z + d / 2 - 0.9);
      break;
    }

    case 'tech_store': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      const cw = Math.min(4.8, w * 0.4);
      const cyanGlow = mats.getAccent(0x45f2e6, 2.2);
      const violetGlow = mats.getAccent(0xb87dff, 2.0);
      addCheckoutCounter(lod0, cx, cz, cw, accent, mats);
      // Mur de serveurs vitrés & LED cyan au fond
      for (let i = -1; i <= 1; i++) {
        lod0.box(1.35, 2.35, 0.55, cx + i * 1.65, 1.2, z - d / 2 + 0.62, mats.trim);
        for (let b = 0; b < 5; b++) {
          lod0.box(1.1, 0.06, 0.06, cx + i * 1.65, 0.5 + b * 0.4, z - d / 2 + 0.92, b % 2 === 0 ? cyanGlow : violetGlow);
        }
      }
      // 2 tables d'exposition high-tech avec écrans holo flottants
      for (const tx of [-w * 0.24, w * 0.14]) {
        lod0.box(1.5, 0.82, 0.9, x + tx, 0.42, z + 1.6, material(0x283640, 0.35, 0.35));
        lod0.box(0.65, 0.42, 0.05, x + tx, 1.15, z + 1.6, cyanGlow);
      }
      addMannequin(lod0, x - w * 0.34, z + d / 2 - 1.15, 5, mats);
      break;
    }

    case 'bakery_cafe':
    case 'restaurant': {
      const isBakery = spec.archetype === 'bakery_cafe';
      const cx = x - w * 0.18;
      const cz = z - d * 0.25;
      const cw = Math.min(4.8, w * 0.4);
      const pastryGold = material(0xe3a84f, 0.05, 0.68);
      const pastryPink = material(0xe67c95, 0.08, 0.6);
      const tableCloth = material(isBakery ? 0xf2e8d5 : 0x8f2e38, 0.04, 0.85);
      const umbrellaMat = material(spec.awningColor ?? 0xb85239, 0.05, 0.82);

      // Terrasse bois extérieure + 2 tables avec parasols colorés
      lod0.box(w * 0.88, 0.1, 2.9, x, 0.05, z + d / 2 + 1.65, mats.wood);
      for (const tx of [-w * 0.28, w * 0.28]) {
        lod0.box(1.15, 0.76, 1.15, x + tx, 0.42, z + d / 2 + 1.65, mats.wood);
        lod0.box(1.18, 0.06, 1.18, x + tx, 0.82, z + d / 2 + 1.65, tableCloth);
        lod0.cylinder(0.05, 2.3, x + tx, 1.25, z + d / 2 + 1.65, mats.steel);
        lod0.cylinder(1.25, 0.28, x + tx, 2.42, z + d / 2 + 1.65, umbrellaMat);
      }
      // Comptoir bois + vitrine pâtisseries / machine expresso
      lod0.box(cw, 0.1, 0.94, cx, 1.06, cz, mats.wood);
      lod0.box(cw * 0.55, 0.48, 0.68, cx + cw * 0.16, 1.32, cz, mats.glass);
      for (let k = -1; k <= 1; k++) {
        lod0.box(0.28, 0.14, 0.24, cx + cw * 0.16 + k * 0.45, 1.18, cz, k === 0 ? pastryPink : pastryGold);
      }
      // Machine expresso chromée
      lod0.box(0.68, 0.48, 0.48, cx - cw * 0.28, 1.32, cz, mats.steel);
      // Tables intérieures dressées + chaises
      for (const tx of [-w * 0.24, 0.4]) {
        lod0.box(1.28, 0.08, 1.28, x + tx, 0.8, z + d * 0.12, tableCloth);
        lod0.cylinder(0.12, 0.08, x + tx - 0.25, 0.88, z + d * 0.12, material(0xf7f7f2, 0.1, 0.3));
        lod0.cylinder(0.12, 0.08, x + tx + 0.25, 0.88, z + d * 0.12, material(0xf7f7f2, 0.1, 0.3));
        for (const czOff of [-0.95, 0.95]) {
          lod0.box(0.46, 0.48, 0.46, x + tx, 0.26, z + d * 0.12 + czOff, mats.wood);
        }
      }
      addPottedPlant(lod0, x - w / 2 + 0.85, z + d / 2 - 0.9);
      addInteractionPad(lod0, cx, cz + 1.45, accent, mats);
      break;
    }

    case 'pharmacy':
    case 'clinic': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      const medGreen = mats.getAccent(0x5ef2a2, 2.2);
      const bedMat = material(0xe3edf0, 0.08, 0.6);
      const sheetMat = material(0x55a8c9, 0.05, 0.82);
      const fasciaY = Math.min(h - 0.4, FLOOR_HEIGHT + 0.18);

      // Croix médicale lumineuse en façade (décalée à droite de l'enseigne pour zéro recouvrement)
      const crossX = x + Math.min(w * 0.36, 3.35);
      const crossY = Math.min(h - 0.85, FLOOR_HEIGHT + 0.56);
      lod0.box(1.15, 0.3, 0.16, crossX, crossY, z + d / 2 + 0.22, medGreen);
      lod0.box(0.3, 1.15, 0.16, crossX, crossY, z + d / 2 + 0.22, medGreen);
      addCheckoutCounter(lod0, cx, cz, Math.min(4.8, w * 0.4), 0x5ef2a2, mats);
      // Rayonnages de flacons médicaux
      addMerchShelf(lod0, x - w / 2 + 0.65, z - 0.4, Math.PI / 2, mats, seed + 2);
      if (spec.archetype === 'clinic') {
        // Lit médical + moniteur de constantes
        lod0.box(2.1, 0.42, 1.0, x + w * 0.16, 0.42, z + 0.4, bedMat);
        lod0.box(1.6, 0.14, 0.94, x + w * 0.16, 0.68, z + 0.4, sheetMat);
        lod0.box(0.48, 0.36, 0.08, x + w * 0.16, 1.45, z - 0.2, medGreen);
      }
      addPottedPlant(lod0, x + w / 2 - 1.0, z + d / 2 - 1.0);
      break;
    }

    case 'cinema': {
      const redSeat = material(0x9e2530, 0.05, 0.86);
      const curtain = material(0x6e1822, 0.04, 0.9);
      // Écran cinéma géant encadré de rideaux velours rouge
      const sw = Math.min(w * 0.68, 11);
      lod0.box(sw, Math.min(h * 0.56, 4.4), 0.16, x - 0.8, 3.05, z - d / 2 + 0.5, mats.cinemaScreen);
      lod0.box(0.95, Math.min(h * 0.62, 4.8), 0.35, x - 0.8 - sw / 2 - 0.45, 3.05, z - d / 2 + 0.56, curtain);
      lod0.box(0.95, Math.min(h * 0.62, 4.8), 0.35, x - 0.8 + sw / 2 + 0.45, 3.05, z - d / 2 + 0.56, curtain);
      // Marquise lumineuse cinéma extérieure (face avant dégagée pour l'enseigne titre à z + d/2 + 1.44)
      lod0.box(w * 0.68, 0.76, 1.4, x, 3.28, z + d / 2 + 0.7, mats.trim);
      lod0.box(w * 0.66, 0.08, 1.46, x, 3.68, z + d / 2 + 0.72, neonMat);
      lod0.box(w * 0.66, 0.08, 1.46, x, 2.88, z + d / 2 + 0.72, neonMat);
      // 3 rangées de fauteuils rouges
      for (let r = 0; r < 3; r++) {
        const rowZ = z + d * 0.22 - r * 2.1;
        const baseY = 0.2 + r * 0.2;
        for (let s = -3; s <= 2; s++) {
          lod0.box(0.66, 0.64, 0.56, x - 0.6 + s * 1.15, baseY + 0.32, rowZ, redSeat);
        }
      }
      addInteractionPad(lod0, x - w * 0.14, z - d * 0.18 + 1.55, accent, mats);
      break;
    }

    case 'arcade_club': {
      const cx = x - w * 0.16;
      const cz = z - d * 0.24;
      addCheckoutCounter(lod0, cx, cz, Math.min(4.6, w * 0.38), accent, mats);
      // 6 bornes d'arcade lumineuses multicolores
      const screenPalette = [0x46f2ff, 0xff5ce6, 0xffc846, 0x6bff8b];
      for (const side of [-1, 1]) {
        const ax = side < 0 ? x - w * 0.32 : x + w * 0.12;
        for (let k = -1; k <= 1; k++) {
          const az = z + d * 0.06 + k * 0.82;
          const sc = mats.getAccent(screenPalette[(k + 2 + (side > 0 ? 2 : 0)) % screenPalette.length], 2.3);
          lod0.box(0.74, 1.62, 0.7, ax, 0.82, az, mats.trim);
          lod0.box(0.56, 0.44, 0.06, ax + (side < 0 ? 0.38 : -0.38), 1.24, az, sc);
        }
      }
      // Piste lumineuse au sol
      lod0.box(3.4, CARPET_HEIGHT, 3.4, x - 0.8, CARPET_CENTER_Y, z + 1.4, mats.getAccent(accent, 0.85));
      break;
    }

    case 'gas_station': {
      const pumpRed = material(0xc93b32, 0.35, 0.42);
      const pumpYellow = material(0xe3b13b, 0.35, 0.42);
      const fascia = mats.getAccent(accent, 2.0);
      // Bandeau lumineux sur tout le pourtour de l'auvent
      lod0.box(w + 0.5, 0.22, 0.16, x, h - 0.18, z + d / 2 + 0.25, fascia);
      lod0.box(w + 0.5, 0.22, 0.16, x, h - 0.18, z - d / 2 - 0.25, fascia);
      // 4 pompes à essence sur les 2 îlots
      for (const px of [x - w * 0.22, x + w * 0.22]) {
        lod0.box(1.1, 0.18, 2.4, px, 0.1, z + d * 0.14, mats.trim);
        for (const dz of [-0.6, 0.6]) {
          lod0.box(0.68, 1.42, 0.48, px, 0.85, z + d * 0.14 + dz, dz < 0 ? pumpRed : pumpYellow);
          lod0.box(0.42, 0.26, 0.52, px, 1.24, z + d * 0.14 + dz, mats.getAccent(0x88f5ff, 1.5));
        }
      }
      // Supérette arrière + halo
      addCheckoutCounter(lod0, x, z - d * 0.34, Math.min(5.2, w * 0.44), accent, mats);
      break;
    }

    case 'metro_station': {
      const metroGlow = mats.getAccent(accent, 2.4);
      // Arche M lumineuse en façade + bandeau de sécurité au sol
      lod0.box(w * 0.72, 0.32, 0.22, x, h - 0.35, z + d / 2 + 0.15, metroGlow);
      lod0.box(w - 1.2, CARPET_HEIGHT, 0.28, x, CARPET_CENTER_Y, z + 0.8, mats.getAccent(0xffd04d, 1.7));
      // Plan du réseau métropolitain lumineux au fond
      lod0.box(3.4, 1.65, 0.12, x, 2.1, z - d / 2 + 0.46, metroGlow);
      addInteractionPad(lod0, x, z - d * 0.22 + 1.6, accent, mats);
      break;
    }

    case 'bank_bw': {
      const gold = mats.getAccent(0xf0c954, 1.5);
      const marble = material(0xdcd6c8, 0.14, 0.32);
      // Colonnes dorées en façade
      for (let cx = -w / 2 + 2; cx <= w / 2 - 2; cx += 3.2) {
        if (Math.abs(cx) < 2.2) continue;
        lod0.cylinder(0.32, FLOOR_HEIGHT, x + cx, FLOOR_HEIGHT / 2, z + d / 2 + 0.45, marble);
      }
      addCheckoutCounter(lod0, x - w * 0.14, z - d * 0.24, Math.min(5.2, w * 0.42), 0xf0c954, mats);
      // Porte de coffre blindé cylindrique à l'arrière
      lod0.cylinder(1.15, 0.35, x + w * 0.22, 1.55, z - d / 2 + 0.55, mats.steel);
      lod0.cylinder(0.65, 0.4, x + w * 0.22, 1.55, z - d / 2 + 0.62, gold);
      break;
    }

    case 'museum_library': {
      const marble = material(0xd9d2c2, 0.1, 0.45);
      // Colonnade monumentale en façade
      for (let cx = -w / 2 + 2.2; cx <= w / 2 - 2.2; cx += 3.4) {
        if (Math.abs(cx) < 2.3) continue;
        lod0.cylinder(0.34, FLOOR_HEIGHT, x + cx, FLOOR_HEIGHT / 2, z + d / 2 + 0.5, marble);
      }
      // Rayonnages de livres colorés + vitrine d'art centrale
      addMerchShelf(lod0, x - w / 2 + 0.65, z - 0.5, Math.PI / 2, mats, seed);
      addMerchShelf(lod0, x - w / 2 + 0.65, z + 1.9, Math.PI / 2, mats, seed + 4);
      lod0.box(1.5, 1.1, 1.5, x - w * 0.22, 0.56, z + d * 0.12, marble);
      lod0.box(1.1, 0.95, 1.1, x - w * 0.22, 1.58, z + d * 0.12, mats.glass);
      lod0.box(0.45, 0.55, 0.45, x - w * 0.22, 1.4, z + d * 0.12, mats.getAccent(accent, 1.8), 0.6);
      addInteractionPad(lod0, x - w * 0.14, z - d * 0.18 + 1.55, accent, mats);
      break;
    }

    case 'hotel': {
      const sofa = material(0x3a4e5c, 0.08, 0.84);
      // Tapis rouge royal + comptoir accueil + canapés lounge
      addInteriorCarpet(lod0, 3.4, d - 1.4, x, z, 0x872834, 0xd4b05c);
      lod0.box(3.6, 0.12, 0.94, x - w * 0.16, 1.04, z - d * 0.22, mats.wood);
      lod0.box(2.1, 0.72, 0.85, x - w * 0.22, 0.38, z + d * 0.12, sofa);
      addPottedPlant(lod0, x - 2.4, z + d / 2 - 1.0);
      addPottedPlant(lod0, x + 2.4, z + d / 2 - 1.0);
      addInteractionPad(lod0, x - w * 0.14, z - d * 0.18 + 1.55, accent, mats);
      break;
    }

    case 'police_hq':
    case 'fire_station': {
      const isPolice = spec.archetype === 'police_hq';
      const beacon = mats.getAccent(isPolice ? 0x4fb8ff : 0xff5a2c, 2.5);
      lod0.box(2.4, 0.24, 0.26, x, Math.min(h - 0.35, FLOOR_HEIGHT + 1.18), z + d / 2 + 0.25, beacon);
      addCheckoutCounter(lod0, x - w * 0.14, z - d * 0.24, Math.min(4.8, w * 0.4), isPolice ? 0x4fb8ff : 0xff853d, mats);
      addWeaponRack(lod0, x - w * 0.14, z - d / 2 + 0.48, mats, isPolice ? 0x4fb8ff : 0xff853d);
      break;
    }

    case 'residential': {
      // Hall chaleureux : tapis, table, fauteuil, plante
      addInteriorCarpet(lod0, 3.6, 3.0, x - 0.6, z + 0.4, 0x63736b, 0x9aa89f);
      lod0.box(2.0, 0.08, 0.82, x - w * 0.22, 0.82, z + d * 0.16, mats.wood);
      addPottedPlant(lod0, x - 2.1, z + d / 2 - 1.0);
      break;
    }

    case 'construction': {
      const craneAccent = mats.getAccent(0xe3a83b, 0.35);
      for (let f = 0; f < floors; f++) {
        const fy = f * FLOOR_HEIGHT + 1.1;
        lod0.box(w + 0.9, 0.08, 0.08, x, fy, z + d / 2 + 0.45, mats.steel);
        lod0.box(w + 0.9, 0.08, 0.08, x, fy, z - d / 2 - 0.45, mats.steel);
        lod0.box(0.08, 0.08, d + 0.9, x + w / 2 + 0.45, fy, z, mats.steel);
        lod0.box(0.08, 0.08, d + 0.9, x - w / 2 - 0.45, fy, z, mats.steel);
      }
      lod0.box(0.85, 11, 0.85, x - w * 0.25, h + 5.5, z - d * 0.2, craneAccent);
      lod0.box(18, 0.85, 0.85, x + 3, h + 10.6, z - d * 0.2, craneAccent);
      break;
    }

    case 'greenhouse': {
      lod0.box(w - 0.5, 0.18, d - 0.5, x, h + 0.15, z, mats.glass);
      for (let gx = -w / 2 + 2; gx < w / 2; gx += 3.2) {
        lod0.box(0.16, h, 0.16, x + gx, h / 2, z + d / 2 - 0.2, mats.steel);
        lod0.box(0.16, h, 0.16, x + gx, h / 2, z - d / 2 + 0.2, mats.steel);
      }
      // Bacs botaniques luxuriants intérieurs
      for (const px of [-w * 0.28, 0, w * 0.24]) {
        addPottedPlant(lod0, x + px, z - d * 0.15);
        addPottedPlant(lod0, x + px, z + d * 0.15);
      }
      break;
    }

    case 'cryo_lab': {
      const cryoGlow = mats.getAccent(0x7be8ff, 2.2);
      for (const cx of [-w * 0.26, 0, w * 0.22]) {
        lod0.cylinder(0.68, 2.6, x + cx, 1.35, z - d * 0.22, cryoGlow);
        lod0.cylinder(0.8, 0.24, x + cx, 0.12, z - d * 0.22, mats.steel);
        lod0.cylinder(0.8, 0.24, x + cx, 2.7, z - d * 0.22, mats.steel);
      }
      break;
    }

    case 'foundry_forge': {
      const lavaGlow = mats.getAccent(0xff5a1f, 2.6);
      lod0.box(w * 0.42, 0.22, d * 0.34, x - w * 0.14, 0.22, z - d * 0.14, lavaGlow);
      lod0.cylinder(0.55, h + 4.5, x + w * 0.26, (h + 4.5) / 2, z - d * 0.25, mats.steel);
      break;
    }

    case 'hq_tower': {
      lod0.cylinder(0.28, 16, x, h + 8, z, mats.steel);
      lod0.box(w * 0.5, 0.45, d * 0.5, x, h + 0.35, z, neonMat);
      // Terminal holo central de la Tour Owl
      lod0.box(3.0, 1.85, 0.16, x - w * 0.14, 1.95, z - d * 0.2, neonMat);
      addInteractionPad(lod0, x - w * 0.14, z - d * 0.2 + 1.65, accent, mats);
      addPottedPlant(lod0, x - 3.2, z + d / 2 - 1.2);
      addPottedPlant(lod0, x + 3.2, z + d / 2 - 1.2);
      break;
    }

    case 'office': {
      const screenMat = mats.getAccent(0x7ad6ff, 1.4);
      for (let f = 0; f < Math.min(floors, 3); f++) {
        const fy = f * FLOOR_HEIGHT;
        lod0.box(0.75, 0.45, 0.06, x - w * 0.2, fy + 1.25, z - d * 0.14, screenMat);
        lod0.box(0.75, 0.45, 0.06, x - w * 0.22, fy + 1.15, z + d * 0.16, screenMat);
      }
      addPottedPlant(lod0, x - 2.2, z + d / 2 - 1.0);
      break;
    }

    case 'warehouse': {
      // Caisses empilées colorées de fret maritime
      lod0.box(2.4, 1.8, 2.4, x - w * 0.24, 0.9, z - 0.5, material(0x3a6e7d, 0.35, 0.7));
      lod0.box(1.5, 1.1, 1.5, x - w * 0.24, 2.35, z - 0.5, material(0xa8633b, 0.2, 0.8));
      break;
    }

    case 'ranger_station':
    case 'lake_boathouse': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      const cw = Math.min(4.8, w * 0.4);
      addInteriorCarpet(lod0, w * 0.48, d * 0.44, x - 0.4, z + 0.4, 0x3f4c36, 0x8f744c);
      addCheckoutCounter(lod0, cx, cz, cw, accent, mats);
      addMerchShelf(lod0, x - w / 2 + 0.65, z, Math.PI / 2, mats, seed);
      addPottedPlant(lod0, x - 2.2, z + d / 2 - 0.9);
      addPottedPlant(lod0, x + 2.2, z + d / 2 - 0.9);
      break;
    }

    case 'mountain_chalet':
    case 'zoo_pavilion': {
      const cx = x - w * 0.16;
      const cz = z - d * 0.22;
      addInteriorCarpet(lod0, w * 0.54, d * 0.5, x - 0.3, z + 0.4, 0x6b2f2a, 0xd4b98c);
      addCheckoutCounter(lod0, cx, cz, 3.6, accent, mats);
      // Foyer chaud (chalet) ou vitrine bio (zoo) + table d'accueil
      const hearthGlow = mats.getAccent(spec.archetype === 'mountain_chalet' ? 0xff7b2e : 0x5ad4a4, 1.8);
      lod0.box(1.5, 1.1, 1.5, x - w * 0.22, 0.58, z + d * 0.12, mats.plinth);
      lod0.box(0.95, 0.45, 0.95, x - w * 0.22, 0.95, z + d * 0.12, hearthGlow);
      addPottedPlant(lod0, x - 2.3, z + d / 2 - 0.9);
      addPottedPlant(lod0, x + 2.3, z + d / 2 - 0.9);
      break;
    }

    case 'observation_tower': {
      const topY = Math.max(0, floors - 1) * FLOOR_HEIGHT;
      addInteractionPad(lod0, x - w * 0.18, z, accent, mats);
      // Poste d'observation optique & rambarde à l'étage supérieur
      lod0.box(0.55, 0.95, 0.55, x - w * 0.18, topY + 0.52, z - 0.8, mats.steel);
      lod0.cylinder(0.08, 0.5, x - w * 0.18, topY + 1.1, z - 0.9, mats.trim, Math.PI / 2);
      break;
    }

    case 'supermarket': {
      const cx = x - w * 0.14;
      const cz = z - d * 0.24;
      addCheckoutCounter(lod0, cx, cz, Math.min(5.0, w * 0.4), accent, mats);
      // Gondoles centrales garnies de produits colorés.
      for (const rx of [-w * 0.28, 0, w * 0.28]) {
        addMerchShelf(lod0, x + rx, z + d * 0.08, 0, mats, seed + Math.round(rx));
      }
      // Réfrigérateurs du mur du fond (vitres claires + liseré froid).
      const coldMat = material(0xbfe3ec, 0.1, 0.35);
      lod0.box(w * 0.5, 1.9, 0.7, x, 1.0, z - d * 0.4, mats.steel);
      lod0.box(w * 0.46, 1.5, 0.06, x, 1.05, z - d * 0.4 + 0.36, coldMat);
      addPottedPlant(lod0, x - w / 2 + 0.7, z + d / 2 - 0.9);
      addPottedPlant(lod0, x + w / 2 - 0.7, z + d / 2 - 0.9);
      break;
    }

    case 'library': {
      addInteriorCarpet(lod0, w * 0.5, d * 0.44, x - 0.4, z + 0.6, 0x2a3340, 0x46566b);
      // Banque d'accueil.
      addCheckoutCounter(lod0, x - w * 0.16, z - d * 0.22, 3.4, accent, mats);
      // Rayonnages verticaux chargés de livres.
      for (let r = 0; r < 3; r++) {
        addMerchShelf(lod0, x - w * 0.24 + r * (w * 0.24), z + d * 0.12, 0, mats, seed + r);
      }
      // Table de lecture + plante.
      lod0.box(1.6, 0.76, 1.0, x + w * 0.24, 0.4, z + d * 0.22, mats.wood ?? mats.trim);
      addPottedPlant(lod0, x + w * 0.34, z + d * 0.3);
      break;
    }

    case 'town_hall': {
      addInteriorCarpet(lod0, w * 0.54, d * 0.46, x - 0.3, z + 0.5, 0x3b2f33, 0x6b4a3f);
      // Long comptoir d'accueil + bureaux latéraux.
      addCheckoutCounter(lod0, x - w * 0.14, z - d * 0.24, Math.min(6.0, w * 0.5), accent, mats);
      for (const bx of [-w * 0.3, w * 0.3]) {
        lod0.box(2.0, 0.78, 1.2, x + bx, 0.4, z + d * 0.1, mats.wood ?? mats.trim);
      }
      // Drapeau/affiche civique sur le mur du fond.
      lod0.box(1.4, 1.8, 0.06, x, 2.4, z - d / 2 + 0.4, mats.getAccent(accent, 0.6));
      addPottedPlant(lod0, x - w / 2 + 0.7, z + d / 2 - 0.9);
      addPottedPlant(lod0, x + w / 2 - 0.7, z + d / 2 - 0.9);
      break;
    }

    case 'auto_garage': {
      // Pont élévateur + établi + casiers à outils.
      lod0.box(3.0, 0.16, 5.0, x + w * 0.08, 0.08, z + d * 0.04, mats.steel);
      addCheckoutCounter(lod0, x - w * 0.32, z - d * 0.18, 2.4, accent, mats);
      lod0.box(1.0, 2.0, 2.4, x - w * 0.32, 1.0, z + d * 0.2, mats.steel);
      // Pneus empilés.
      const rubber = material(0x1e2122, 0, 0.9);
      for (let i = 0; i < 3; i++) {
        lod0.cylinder(0.42, 0.32, x + w * 0.34, 0.2 + i * 0.34, z - d * 0.24, rubber);
      }
      break;
    }
  }

  // Habillage d'entrée extérieure (paillasson, appliques, vitrines affiches, chevalet menu)
  renderEntranceDressing(spec, lod0, mats);

  // Mobilier et accessoires de métier supplémentaires (LOD 0).
  renderInteriorDetails(spec, lod0, mats);
}

/**
 * Enrichit les abords extérieurs de chaque entrée de bâtiment visitable sans
 * jamais empiéter sur le couloir central d'accès.
 */
function renderEntranceDressing(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials): void {
  if (
    spec.archetype === 'gas_station' ||
    spec.archetype === 'construction' ||
    spec.archetype === 'skyscraper' ||
    spec.archetype === 'player_house'
  ) {
    return;
  }
  const { x, z, w, d, accent } = spec;
  const frontZ = z + d / 2;
  const matColor =
    spec.archetype === 'cinema' || spec.archetype === 'hotel'
      ? 0x7c2530
      : spec.archetype === 'bank_bw' || spec.archetype === 'hq_tower'
        ? 0x26343a
        : 0x3b352f;
  // Paillasson d'accueil plat devant le seuil
  lod0.box(2.1, 0.018, 0.92, x, 0.058, frontZ + 0.62, floorOverlayMaterial(matColor, 0.95, 0.02));

  // Appliques murales chaudes encadrant la porte
  const lampGlow = mats.getAccent(0xffe0a8, 2.2);
  const lampSpan = Math.min(w * 0.3, 2.35);
  for (const side of [-1, 1]) {
    lod0.box(0.14, 0.28, 0.14, x + side * lampSpan, 2.48, frontZ + 0.14, mats.trim);
    lod0.box(0.09, 0.18, 0.09, x + side * lampSpan, 2.46, frontZ + 0.2, lampGlow);
  }

  // Chevalet menu ardoise pour cafés, boulangeries et restaurants (décalé hors couloir)
  if (spec.archetype === 'bakery_cafe' || spec.archetype === 'restaurant') {
    const mx = x - Math.min(w * 0.32, 3.15);
    const mz = frontZ + 0.95;
    lod0.box(0.68, 1.02, 0.06, mx, 0.54, mz - 0.14, mats.wood, 0.12, 0, false, 0.18);
    lod0.box(0.68, 1.02, 0.06, mx, 0.54, mz + 0.14, mats.wood, 0.12, 0, false, -0.18);
    lod0.box(0.56, 0.72, 0.03, mx, 0.62, mz + 0.17, material(0x1f2524, 0.05, 0.9), 0.12, 0, false, -0.18);
    lod0.box(0.38, 0.05, 0.035, mx, 0.78, mz + 0.19, mats.getAccent(0xffe3a3, 1.1), 0.12, 0, false, -0.18);
  }

  // Caissons d'affiches lumineux pour cinémas, musées, hôtels, boutiques et arcades
  if (
    spec.archetype === 'cinema' ||
    spec.archetype === 'museum_library' ||
    spec.archetype === 'hotel' ||
    spec.archetype === 'arcade_club' ||
    spec.archetype === 'fashion_shop'
  ) {
    const posterGlow = mats.getAccent(accent, 1.45);
    const pxOff = Math.min(w * 0.34, 3.85);
    for (const side of [-1, 1]) {
      lod0.box(1.18, 1.56, 0.12, x + side * pxOff, 1.62, frontZ + 0.1, mats.trim);
      lod0.box(1.02, 1.38, 0.06, x + side * pxOff, 1.62, frontZ + 0.15, posterGlow);
    }
  }
}
