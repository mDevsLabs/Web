/**
 * ============================================================================
 * RENDU PBR BATCHÉ DES DÉCORS PAYSAGERS, ÉCLAIRAGES & ACCESSOIRES (BLACKOWL)
 * ============================================================================
 *
 * Rend en un nombre minimal de draw calls (batché par chunk LOD 0 / LOD 1) :
 *  - Pots, bacs & jardinières : terre cuite, béton, métal, céramique, plastique recyclé ;
 *  - Plantes grimpantes & murs végétaux : lierre, clématite fleurie, panneaux & suspensions ;
 *  - Bordures pierre/acier, allées gravier & pas japonais (anti-Z-fighting strict) ;
 *  - Éclairages d'ambiance : guirlandes lumineuses (poteaux + caténaires + ampoules),
 *    lanternes, photophores, bornes et projecteurs extérieurs (intensité soir/nuit) ;
 *  - Fontaines & bassins : pierre naturelle, métal brossé, résine contemporaine ;
 *  - Sculptures (acier corten, métal, bois, céramique), carillons, mangeoires,
 *    nichoirs, panneaux décoratifs, claustras ajourés & tapis d'extérieur.
 */

import * as T from 'three';
import { Batch } from '../render/primitives.ts';
import { applyFoliageWind } from '../render/vegetation.ts';
import type {
  ChunkLandscapeDecor,
  PlanterMaterial,
  PlantSpecies,
  WaterFeatureMaterial,
} from './landscape-layout.ts';

export interface LandscapeMaterials {
  // Contenants & matériaux nobles
  terracotta: T.MeshStandardMaterial;
  concrete: T.MeshStandardMaterial;
  brushedMetal: T.MeshStandardMaterial;
  ceramic: T.MeshPhysicalMaterial;
  recycledPlastic: T.MeshStandardMaterial;
  soil: T.MeshStandardMaterial;
  naturalStone: T.MeshStandardMaterial;
  gravel: T.MeshStandardMaterial;
  cortenSteel: T.MeshStandardMaterial;
  carvedWood: T.MeshStandardMaterial;
  darkFrame: T.MeshStandardMaterial;
  resinBasin: T.MeshPhysicalMaterial;
  // Tapis & textiles d'extérieur
  rugBase: T.MeshStandardMaterial;
  rugAccent: T.MeshStandardMaterial;
  // Végétaux (animés au vent léger GPU)
  foliageDeep: T.MeshStandardMaterial;
  foliageFresh: T.MeshStandardMaterial;
  foliageGrass: T.MeshStandardMaterial;
  flowerPink: T.MeshStandardMaterial;
  flowerLavender: T.MeshStandardMaterial;
  flowerGold: T.MeshStandardMaterial;
  flowerWhite: T.MeshStandardMaterial;
  // Éclairages d'ambiance pilotés par dayFactor()
  warmBulb: T.MeshStandardMaterial;
  lanternGlow: T.MeshStandardMaterial;
  photophoreGlow: T.MeshStandardMaterial;
  bollardGlow: T.MeshStandardMaterial;
  spotlightGlow: T.MeshStandardMaterial;
  waterSurface: T.MeshPhysicalMaterial;
  setEveningFactor: (evening: number) => void;
  dispose: () => void;
}

export function createLandscapeMaterials(): LandscapeMaterials {
  const owned: T.Material[] = [];
  const reg = <M extends T.Material>(m: M): M => {
    owned.push(m);
    return m;
  };

  const terracotta = reg(new T.MeshStandardMaterial({ color: 0xb85e3c, roughness: 0.84, metalness: 0.04 }));
  const concrete = reg(new T.MeshStandardMaterial({ color: 0x9aa09e, roughness: 0.9, metalness: 0.05 }));
  const brushedMetal = reg(new T.MeshStandardMaterial({ color: 0x5d6970, roughness: 0.34, metalness: 0.82 }));
  const ceramic = reg(
    new T.MeshPhysicalMaterial({
      color: 0xdbe6e3,
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
    })
  );
  const recycledPlastic = reg(new T.MeshStandardMaterial({ color: 0x4f6d63, roughness: 0.58, metalness: 0.06 }));
  const soil = reg(new T.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.96, metalness: 0.02 }));
  const naturalStone = reg(new T.MeshStandardMaterial({ color: 0x939892, roughness: 0.86, metalness: 0.04 }));
  const gravel = reg(new T.MeshStandardMaterial({ color: 0xbcb6a6, roughness: 0.95, metalness: 0.02 }));
  const cortenSteel = reg(new T.MeshStandardMaterial({ color: 0x964526, roughness: 0.72, metalness: 0.56 }));
  const carvedWood = reg(new T.MeshStandardMaterial({ color: 0x8a603b, roughness: 0.8, metalness: 0.04 }));
  const darkFrame = reg(new T.MeshStandardMaterial({ color: 0x262e31, roughness: 0.48, metalness: 0.65 }));
  const resinBasin = reg(
    new T.MeshPhysicalMaterial({
      color: 0x3a4347,
      roughness: 0.28,
      metalness: 0.1,
      clearcoat: 0.55,
      clearcoatRoughness: 0.2,
    })
  );

  const rugBase = reg(new T.MeshStandardMaterial({ color: 0xc2b299, roughness: 0.96, metalness: 0.02 }));
  const rugAccent = reg(new T.MeshStandardMaterial({ color: 0x4b6b64, roughness: 0.94, metalness: 0.02 }));

  // Matériaux végétaux avec léger frémissement GPU au vent
  const foliageDeep = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0x36643a, roughness: 0.88, metalness: 0.02 }), 0.09, 0.028, 0.25, 3.2)
  );
  const foliageFresh = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0x4e8648, roughness: 0.86, metalness: 0.02 }), 0.11, 0.032, 0.25, 3.2)
  );
  const foliageGrass = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0x67944f, roughness: 0.85, metalness: 0.02 }), 0.15, 0.04, 0.12, 1.4)
  );
  const flowerPink = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0xde6f90, roughness: 0.8, metalness: 0.02 }), 0.1, 0.03, 0.2, 2.5)
  );
  const flowerLavender = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0x8670c9, roughness: 0.8, metalness: 0.02 }), 0.12, 0.035, 0.2, 2.2)
  );
  const flowerGold = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0xebba46, roughness: 0.78, metalness: 0.02 }), 0.1, 0.03, 0.2, 2.2)
  );
  const flowerWhite = reg(
    applyFoliageWind(new T.MeshStandardMaterial({ color: 0xf4f2e8, roughness: 0.78, metalness: 0.02 }), 0.1, 0.03, 0.2, 2.2)
  );

  // Éclairages chaleureux modulés par le cycle jour/crépuscule/nuit
  const warmBulb = reg(new T.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffba5c, emissiveIntensity: 1.6, roughness: 0.2 }));
  const lanternGlow = reg(new T.MeshStandardMaterial({ color: 0xffebd0, emissive: 0xffa842, emissiveIntensity: 1.5, roughness: 0.22 }));
  const photophoreGlow = reg(new T.MeshStandardMaterial({ color: 0xffe4b8, emissive: 0xff9233, emissiveIntensity: 1.8, roughness: 0.25 }));
  const bollardGlow = reg(new T.MeshStandardMaterial({ color: 0xeaf8f2, emissive: 0x9cf0d4, emissiveIntensity: 1.3, roughness: 0.2 }));
  const spotlightGlow = reg(new T.MeshStandardMaterial({ color: 0xfff8e8, emissive: 0xffe2a8, emissiveIntensity: 1.4, roughness: 0.15 }));
  const waterSurface = reg(
    new T.MeshPhysicalMaterial({
      color: 0x3da7bf,
      emissive: 0x154d63,
      emissiveIntensity: 0.45,
      roughness: 0.06,
      metalness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.88,
    })
  );

  const warmLed = new T.Color(0xffe2a8);
  const coolLed = new T.Color(0xcfe0ff);

  return {
    terracotta,
    concrete,
    brushedMetal,
    ceramic,
    recycledPlastic,
    soil,
    naturalStone,
    gravel,
    cortenSteel,
    carvedWood,
    darkFrame,
    resinBasin,
    rugBase,
    rugAccent,
    foliageDeep,
    foliageFresh,
    foliageGrass,
    flowerPink,
    flowerLavender,
    flowerGold,
    flowerWhite,
    warmBulb,
    lanternGlow,
    photophoreGlow,
    bollardGlow,
    spotlightGlow,
    waterSurface,
    setEveningFactor(evening: number) {
      const e = T.MathUtils.clamp(evening, 0, 1);
      warmBulb.emissiveIntensity = 0.8 + e * 3.8;
      lanternGlow.emissiveIntensity = 0.75 + e * 3.6;
      photophoreGlow.emissiveIntensity = 0.9 + e * 4.2;
      bollardGlow.emissiveIntensity = 0.7 + e * 3.1;
      spotlightGlow.emissiveIntensity = 0.65 + e * 3.4;
      waterSurface.emissiveIntensity = 0.25 + e * 0.75;
      // Température de couleur : les bornes et spots (LED) refroidissent vers un
      // blanc froid en pleine nuit, tandis que les lanternes/phophores restent chauds.
      bollardGlow.emissive.copy(warmLed).lerp(coolLed, e);
      spotlightGlow.emissive.copy(warmLed).lerp(coolLed, e);
    },
    dispose() {
      for (const m of owned) m.dispose();
    },
  };
}

function planterMat(lm: LandscapeMaterials, kind: PlanterMaterial): T.MeshStandardMaterial {
  if (kind === 'terracotta') return lm.terracotta;
  if (kind === 'concrete') return lm.concrete;
  if (kind === 'metal') return lm.brushedMetal;
  if (kind === 'ceramic') return lm.ceramic;
  return lm.recycledPlastic;
}

function waterMatFor(lm: LandscapeMaterials, kind: WaterFeatureMaterial): T.MeshStandardMaterial {
  if (kind === 'metal') return lm.brushedMetal;
  if (kind === 'resin') return lm.resinBasin;
  return lm.naturalStone;
}

function addPlantCrown(
  b0: Batch,
  x: number,
  topY: number,
  z: number,
  w: number,
  d: number,
  species: PlantSpecies,
  lm: LandscapeMaterials
): void {
  const r = Math.min(w, d) * 0.42;
  if (species === 'olive') {
    // Petit tronc noueux + 3 couronnes feuillues argentées
    b0.cylinder(0.055, 0.72, x, topY + 0.36, z, lm.carvedWood, 0, 0, 7, 0.04);
    b0.dome(r * 1.15, x, topY + 0.72, z, lm.foliageFresh, 9, 0.92);
    b0.dome(r * 0.85, x + r * 0.55, topY + 0.62, z - r * 0.3, lm.foliageDeep, 8, 0.85);
    b0.dome(r * 0.8, x - r * 0.5, topY + 0.64, z + r * 0.35, lm.foliageFresh, 8, 0.85);
  } else if (species === 'grass') {
    // Touffe de graminées ornementales en lames croisées
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const dist = r * 0.42;
      b0.box(0.06, 0.62 + (i % 2) * 0.16, 0.16, x + Math.cos(ang) * dist, topY + 0.3, z + Math.sin(ang) * dist, lm.foliageGrass, ang, 0.24);
    }
    b0.box(0.08, 0.78, 0.08, x, topY + 0.38, z, lm.flowerGold, 0.4);
  } else if (species === 'lavender') {
    b0.dome(r * 1.05, x, topY + 0.04, z, lm.foliageDeep, 9, 0.75);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b0.cylinder(0.045, 0.38, x + Math.cos(a) * r * 0.55, topY + 0.34, z + Math.sin(a) * r * 0.55, lm.flowerLavender, 0.12, a, 6, 0.02);
    }
  } else if (species === 'fern') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b0.box(0.14, 0.06, r * 1.45, x + Math.cos(a) * r * 0.45, topY + 0.22, z + Math.sin(a) * r * 0.45, lm.foliageFresh, a, 0, false, -0.35);
    }
    b0.dome(r * 0.65, x, topY + 0.06, z, lm.foliageDeep, 8, 0.65);
  } else {
    // Arbuste fleuri ou massif mixte
    const spanX = w > d * 1.3 ? w * 0.26 : 0;
    const positions = spanX > 0 ? [-spanX, 0, spanX] : [0];
    for (let i = 0; i < positions.length; i++) {
      const px = x + positions[i];
      b0.dome(r * 1.05, px, topY + 0.02, z, i % 2 === 0 ? lm.foliageFresh : lm.foliageDeep, 9, 0.85);
      if (species === 'flowers') {
        const fMat = i === 1 ? lm.flowerGold : i === 0 ? lm.flowerPink : lm.flowerWhite;
        b0.dome(r * 0.34, px - r * 0.35, topY + r * 0.62, z + r * 0.22, fMat, 7, 0.9);
        b0.dome(r * 0.3, px + r * 0.32, topY + r * 0.58, z - r * 0.24, lm.flowerWhite, 7, 0.9);
      }
    }
  }
}

/**
 * Assemble toute la décoration paysagère d'un chunk dans les batches `b0` (LOD0) et `b1` (LOD1).
 */
export function renderLandscapeChunk(
  decor: ChunkLandscapeDecor,
  b0: Batch,
  b1: Batch,
  lm: LandscapeMaterials
): void {
  // ── 1. POTS, BACS & JARDINIÈRES MULTI-MATÉRIAUX ──
  for (const p of decor.planters) {
    const mat = planterMat(lm, p.material);
    if (p.style === 'trough') {
      // Bac rectangulaire sur pieds + rebord supérieur mouluré + lit de terreau
      b0.box(p.w, p.h - 0.08, p.d, p.x, 0.06 + (p.h - 0.08) / 2, p.z, mat, p.rotY);
      b0.box(p.w + 0.08, 0.08, p.d + 0.08, p.x, p.h, p.z, mat, p.rotY);
      b0.box(p.w - 0.14, 0.05, p.d - 0.14, p.x, p.h - 0.01, p.z, lm.soil, p.rotY);
      b1.box(p.w, p.h, p.d, p.x, p.h / 2, p.z, mat, p.rotY);
    } else if (p.style === 'urn') {
      // Vase / vasque sur piédouche
      const r = p.w * 0.45;
      b0.cylinder(r * 0.72, 0.14, p.x, 0.07, p.z, mat, 0, 0, 10, r * 0.52);
      b0.cylinder(r * 0.42, 0.22, p.x, 0.24, p.z, mat, 0, 0, 10, r * 0.45);
      b0.cylinder(r * 0.62, p.h - 0.34, p.x, 0.35 + (p.h - 0.34) / 2, p.z, mat, 0, 0, 12, r * 1.05);
      b0.cylinder(r * 1.12, 0.07, p.x, p.h, p.z, mat, 0, 0, 12);
      b0.cylinder(r * 0.92, 0.04, p.x, p.h - 0.01, p.z, lm.soil, 0, 0, 10);
    } else {
      // Pot rond ou pot haut conique avec bourrelet supérieur
      const r = p.w * 0.46;
      b0.cylinder(r * 0.76, p.h - 0.06, p.x, (p.h - 0.06) / 2, p.z, mat, 0, 0, 12, r);
      b0.cylinder(r * 1.08, 0.08, p.x, p.h - 0.02, p.z, mat, 0, 0, 12);
      b0.cylinder(r * 0.9, 0.04, p.x, p.h - 0.01, p.z, lm.soil, 0, 0, 10);
    }
    addPlantCrown(b0, p.x, p.h + 0.01, p.z, p.w, p.d, p.plant, lm);
  }

  // ── 2. PLANTES GRIMPANTES, MURS VÉGÉTAUX & SUSPENSIONS ──
  for (const c of decor.climbing) {
    const cos = Math.cos(c.rotY);
    const sin = Math.sin(c.rotY);
    const lx = (ox: number, oz: number) => c.x + ox * cos + oz * sin;
    const lz = (ox: number, oz: number) => c.z - ox * sin + oz * cos;

    if (c.kind === 'hanging_planter') {
      // Potence murale + chaînes + vasque suspendue + feuillage retombant fleuri
      b0.box(0.06, 0.06, 0.62, lx(0, -0.22), c.y + 0.34, lz(0, -0.22), lm.darkFrame, c.rotY);
      b0.cylinder(0.014, 0.42, c.x, c.y + 0.14, c.z, lm.darkFrame, 0, 0, 6);
      b0.cylinder(0.18, 0.22, c.x, c.y - 0.14, c.z, lm.terracotta, 0, 0, 10, 0.27);
      b0.dome(0.32, c.x, c.y - 0.06, c.z, lm.foliageFresh, 8, 0.72);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + 0.4;
        b0.box(0.09, 0.38, 0.09, c.x + Math.cos(a) * 0.24, c.y - 0.26, c.z + Math.sin(a) * 0.24, lm.foliageDeep, a, 0.15);
        b0.dome(0.08, c.x + Math.cos(a) * 0.27, c.y - 0.1, c.z + Math.sin(a) * 0.27, lm.flowerPink, 6, 0.9);
      }
      continue;
    }

    if (c.kind === 'green_wall') {
      // Cadre métallique + caissons végétalisés modulaires + touches fleuries
      b0.box(c.w + 0.14, c.h + 0.14, 0.12, c.x, c.y + c.h / 2, c.z, lm.darkFrame, c.rotY);
      const cols = Math.max(2, Math.round(c.w / 0.85));
      const rows = Math.max(2, Math.round(c.h / 0.85));
      const cw = c.w / cols;
      const ch = c.h / rows;
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const ox = -c.w / 2 + (col + 0.5) * cw;
          const oy = c.y + (r + 0.5) * ch;
          const leafMat = (r + col) % 2 === 0 ? lm.foliageFresh : lm.foliageDeep;
          b0.box(cw * 0.88, ch * 0.86, 0.18, lx(ox, 0.06), oy, lz(ox, 0.06), leafMat, c.rotY);
          if ((r + col) % 3 === 0) {
            b0.box(cw * 0.32, ch * 0.28, 0.14, lx(ox, 0.14), oy, lz(ox, 0.14), lm.flowerWhite, c.rotY);
          }
        }
      }
      continue;
    }

    // Lierre ou Clématite sur treillis bois/métal grimpant sur la façade
    const slats = Math.max(3, Math.round(c.w / 0.65));
    for (let s = 0; s < slats; s++) {
      const ox = -c.w / 2 + (s / Math.max(1, slats - 1)) * c.w;
      b0.box(0.045, c.h, 0.045, lx(ox, 0.02), c.y + c.h / 2, lz(ox, 0.02), lm.carvedWood, c.rotY);
    }
    const bars = Math.max(3, Math.round(c.h / 0.75));
    for (let r = 0; r < bars; r++) {
      const oy = c.y + 0.25 + (r / Math.max(1, bars - 1)) * (c.h - 0.35);
      b0.box(c.w, 0.04, 0.045, lx(0, 0.03), oy, lz(0, 0.03), lm.carvedWood, c.rotY);
    }
    const tufts = Math.max(8, Math.round((c.w * c.h) / 0.85));
    for (let t = 0; t < tufts; t++) {
      const fx = (((t * 37) % 100) / 100 - 0.5) * (c.w * 0.9);
      const fy = c.y + 0.2 + (((t * 53) % 100) / 100) * (c.h - 0.3);
      const mat = t % 2 === 0 ? lm.foliageDeep : lm.foliageFresh;
      b0.dome(0.28 + (t % 3) * 0.06, lx(fx, 0.08), fy, lz(fx, 0.08), mat, 7, 0.82);
      if (c.kind === 'clematis' && t % 2 === 0) {
        const bloom = t % 4 === 0 ? lm.flowerLavender : lm.flowerPink;
        b0.dome(0.12, lx(fx + 0.08, 0.16), fy + 0.08, lz(fx + 0.08, 0.16), bloom, 6, 0.9);
      }
    }
  }

  // ── 3. BORDURES, GRAVIER & PAS JAPONAIS ──
  for (const w of decor.walkways) {
    const cos = Math.cos(w.rotY);
    const sin = Math.sin(w.rotY);
    const lx = (ox: number, oz: number) => w.x + ox * cos + oz * sin;
    const lz = (ox: number, oz: number) => w.z - ox * sin + oz * cos;

    if (w.kind === 'stepping_stones') {
      // Lit de gravier fin (y = 0.054 > dalles 0.048) + pierres naturelles irrégulières (y = 0.072)
      b0.box(w.length, 0.012, w.width, w.x, 0.054, w.z, lm.gravel, w.rotY);
      const count = Math.max(3, w.stoneCount);
      for (let i = 0; i < count; i++) {
        const t = count > 1 ? i / (count - 1) - 0.5 : 0;
        const ox = t * (w.length - 0.9);
        const oz = (i % 2 === 0 ? 1 : -1) * 0.14;
        const r = 0.34 + (i % 3) * 0.045;
        b0.cylinder(r, 0.036, lx(ox, oz), 0.072, lz(ox, oz), lm.naturalStone, 0, i * 0.9, 7, r * 0.94);
      }
    } else if (w.kind === 'gravel_path') {
      b0.box(w.length, 0.014, w.width, w.x, 0.055, w.z, lm.gravel, w.rotY);
      // Bordures en pierre naturelle / acier corten de part et d'autre
      b0.box(w.length, 0.07, 0.12, lx(0, -w.width / 2), 0.075, lz(0, -w.width / 2), lm.naturalStone, w.rotY);
      b0.box(w.length, 0.07, 0.12, lx(0, w.width / 2), 0.075, lz(0, w.width / 2), lm.naturalStone, w.rotY);
    } else {
      // Bordure de pierres naturelles calibrées en chapelet
      const count = Math.max(4, w.stoneCount);
      const seg = w.length / count;
      for (let i = 0; i < count; i++) {
        const ox = -w.length / 2 + (i + 0.5) * seg;
        const h = 0.18 + (i % 2) * 0.04;
        b0.box(seg * 0.88, h, w.width, lx(ox, 0), 0.045 + h / 2, lz(ox, 0), lm.naturalStone, w.rotY);
      }
    }
  }

  // ── 4. ÉCLAIRAGE & AMBIANCE (GUIRLANDES, LANTERNES, PHOTOPHORES, BORNES, PROJECTEURS) ──
  for (const l of decor.lights) {
    if (l.kind === 'string_lights' && l.x2 !== undefined && l.z2 !== undefined) {
      // Deux poteaux fins aux extrémités + câble caténaire + ampoules chaudes espacées
      b0.cylinder(0.055, l.y + 0.15, l.x, (l.y + 0.15) / 2, l.z, lm.darkFrame, 0, 0, 7);
      b0.cylinder(0.055, l.y + 0.15, l.x2, (l.y + 0.15) / 2, l.z2, lm.darkFrame, 0, 0, 7);
      const dx = l.x2 - l.x;
      const dz = l.z2 - l.z;
      const span = Math.hypot(dx, dz);
      const bulbs = Math.max(6, Math.min(18, Math.round(span / 1.45)));
      const yaw = Math.atan2(dx, dz);
      for (let i = 0; i <= bulbs; i++) {
        const u = i / bulbs;
        const sag = Math.sin(u * Math.PI) * Math.min(0.85, span * 0.04);
        const bx = l.x + dx * u;
        const bz = l.z + dz * u;
        const by = l.y - sag;
        if (i < bulbs) {
          const uNext = (i + 1) / bulbs;
          const sagNext = Math.sin(uNext * Math.PI) * Math.min(0.85, span * 0.04);
          const mx = (bx + l.x + dx * uNext) * 0.5;
          const mz = (bz + l.z + dz * uNext) * 0.5;
          const my = (by + (l.y - sagNext)) * 0.5;
          b0.box(0.025, 0.025, span / bulbs + 0.06, mx, my + 0.05, mz, lm.darkFrame, yaw);
        }
        if (i > 0 && i < bulbs) {
          b0.cylinder(0.02, 0.06, bx, by + 0.02, bz, lm.darkFrame, 0, 0, 6);
          b0.dome(0.075, bx, by - 0.06, bz, lm.warmBulb, 7, 1.3);
        }
      }
    } else if (l.kind === 'lantern_post') {
      // Lanterne sur potence de jardin chaleureuse
      b0.cylinder(0.055, 2.35, l.x, 1.18, l.z, lm.darkFrame, 0, 0, 8);
      b0.cylinder(0.14, 0.12, l.x, 0.06, l.z, lm.darkFrame, 0, 0, 8);
      b0.box(0.05, 0.05, 0.42, l.x, 2.32, l.z + 0.18, lm.darkFrame);
      b0.cylinder(0.13, 0.28, l.x, 2.12, l.z + 0.36, lm.lanternGlow, 0, 0, 6);
      b0.cone(0.19, 0.14, l.x, 2.32, l.z + 0.36, lm.darkFrame, 6);
    } else if (l.kind === 'lantern_ground') {
      b0.box(0.24, 0.04, 0.24, l.x, l.y + 0.02, l.z, lm.darkFrame);
      b0.box(0.18, 0.26, 0.18, l.x, l.y + 0.17, l.z, lm.lanternGlow);
      b0.cone(0.18, 0.11, l.x, l.y + 0.35, l.z, lm.darkFrame, 4, Math.PI / 4);
    } else if (l.kind === 'photophore') {
      // Photophore verre/bougie posé sur socle pierre/bois
      b0.cylinder(0.11, 0.05, l.x, l.y + 0.025, l.z, lm.carvedWood, 0, 0, 8);
      b0.cylinder(0.085, 0.18, l.x, l.y + 0.14, l.z, lm.photophoreGlow, 0, 0, 8);
    } else if (l.kind === 'bollard') {
      // Borne lumineuse extérieure contemporaine jalonnant les cheminements
      b0.cylinder(0.095, 0.72, l.x, 0.36, l.z, lm.darkFrame, 0, 0, 8);
      b0.cylinder(0.082, 0.18, l.x, 0.76, l.z, lm.bollardGlow, 0, 0, 8);
      b0.cylinder(0.105, 0.06, l.x, 0.88, l.z, lm.darkFrame, 0, 0, 8);
    } else if (l.kind === 'spotlight') {
      // Projecteur extérieur au sol orienté vers un arbre ou une sculpture
      b0.cylinder(0.11, 0.08, l.x, 0.04, l.z, lm.darkFrame, 0, 0, 8);
      b0.cylinder(0.085, 0.22, l.x, 0.17, l.z, lm.darkFrame, 0.55, l.rotY, 8);
      b0.cylinder(0.072, 0.04, l.x, 0.25, l.z, lm.spotlightGlow, 0.55, l.rotY, 8);
    }
  }

  // ── 5. POINTS D'EAU (FONTAINES & BASSINS EN PIERRE NATURELLE, MÉTAL OU RÉSINE) ──
  for (const wf of decor.waterFeatures) {
    const bodyMat = waterMatFor(lm, wf.material);
    const r = wf.radius;
    if (wf.kind === 'mirror_basin') {
      // Bassin miroir contemporain (margelle large moulurée, lame d'eau calme, stèle centrale)
      b0.box(r * 2.0, 0.42, r * 2.0, wf.x, 0.22, wf.z, bodyMat);
      b0.box(r * 2.12, 0.08, r * 2.12, wf.x, 0.44, wf.z, bodyMat);
      b0.box(r * 1.72, 0.34, r * 1.72, wf.x, 0.29, wf.z, lm.waterSurface);
      b0.box(0.55, 1.35, 0.55, wf.x, 0.78, wf.z, bodyMat);
      b0.box(0.68, 0.08, 0.68, wf.x, 1.46, wf.z, lm.brushedMetal);
      b1.box(r * 2.0, 0.48, r * 2.0, wf.x, 0.24, wf.z, bodyMat);
    } else if (wf.kind === 'cascade_basin') {
      // Bassin octogonal à 2 vasques débordantes + pierres de rocaille
      b0.cylinder(r, 0.48, wf.x, 0.25, wf.z, bodyMat, 0, 0, 12);
      b0.cylinder(r * 1.06, 0.09, wf.x, 0.5, wf.z, bodyMat, 0, 0, 12);
      b0.cylinder(r * 0.86, 0.38, wf.x, 0.31, wf.z, lm.waterSurface, 0, 0, 12);
      b0.cylinder(r * 0.52, 0.95, wf.x, 0.62, wf.z, bodyMat, 0, 0, 10, r * 0.45);
      b0.cylinder(r * 0.44, 0.16, wf.x, 1.12, wf.z, lm.waterSurface, 0, 0, 10);
      b0.cylinder(0.24, 1.45, wf.x, 1.15, wf.z, bodyMat, 0, 0, 10, 0.18);
      b0.cylinder(r * 0.24, 0.14, wf.x, 1.9, wf.z, bodyMat, 0, 0, 10);
      b1.cylinder(r, 0.55, wf.x, 0.27, wf.z, bodyMat, 0, 0, 10);
    } else {
      // Fontaine classique multi-vasques en pierre sculptée
      b0.cylinder(r, 0.54, wf.x, 0.28, wf.z, bodyMat, 0, 0, 14);
      b0.cylinder(r * 1.06, 0.1, wf.x, 0.56, wf.z, bodyMat, 0, 0, 14);
      b0.cylinder(r * 0.88, 0.42, wf.x, 0.34, wf.z, lm.waterSurface, 0, 0, 14);
      b0.cylinder(0.46, 1.75, wf.x, 1.02, wf.z, bodyMat, 0, 0, 10, 0.34);
      b0.cylinder(r * 0.48, 0.18, wf.x, 1.62, wf.z, bodyMat, 0, 0, 12, r * 0.54);
      b0.cylinder(r * 0.44, 0.08, wf.x, 1.72, wf.z, lm.waterSurface, 0, 0, 12);
      b0.cylinder(0.22, 0.85, wf.x, 2.08, wf.z, bodyMat, 0, 0, 10, 0.16);
      b0.cylinder(r * 0.24, 0.14, wf.x, 2.52, wf.z, bodyMat, 0, 0, 10, r * 0.28);
      b1.cylinder(r, 0.6, wf.x, 0.3, wf.z, bodyMat, 0, 0, 10);
    }
  }

  // ── 6. SCULPTURES, CARILLONS, NICHOIRS/MANGEOIRES, CLAUSTRA, PANNEAUX & TAPIS D'EXTÉRIEUR ──
  for (const a of decor.accessories) {
    const cos = Math.cos(a.rotY);
    const sin = Math.sin(a.rotY);
    const lx = (ox: number, oz: number) => a.x + ox * cos + oz * sin;
    const lz = (ox: number, oz: number) => a.z - ox * sin + oz * cos;

    if (a.kind === 'outdoor_rug') {
      // Tapis d'extérieur tissé (y = 0.058 > dalles 0.048, zéro Z-fighting)
      b0.box(a.w, 0.012, a.d, a.x, 0.058, a.z, lm.rugBase, a.rotY);
      b0.box(a.w - 0.34, 0.014, a.d - 0.34, a.x, 0.06, a.z, lm.rugAccent, a.rotY);
      b0.box(a.w - 0.82, 0.016, a.d - 0.82, a.x, 0.062, a.z, lm.rugBase, a.rotY);
      continue;
    }

    if (a.kind === 'claustra') {
      // Claustra ajouré bois & cadre métal protégeant du vent et des regards
      b0.box(0.08, a.h, 0.1, lx(-a.w / 2, 0), a.h / 2, lz(-a.w / 2, 0), lm.darkFrame, a.rotY);
      b0.box(0.08, a.h, 0.1, lx(a.w / 2, 0), a.h / 2, lz(a.w / 2, 0), lm.darkFrame, a.rotY);
      b0.box(a.w + 0.08, 0.07, 0.1, a.x, a.h, a.z, lm.darkFrame, a.rotY);
      b0.box(a.w + 0.08, 0.09, 0.14, a.x, 0.1, a.z, lm.darkFrame, a.rotY);
      const slats = 9;
      for (let i = 0; i < slats; i++) {
        const y = 0.28 + (i / (slats - 1)) * (a.h - 0.42);
        b0.box(a.w - 0.12, 0.09, 0.04, a.x, y, a.z, lm.carvedWood, a.rotY);
      }
      continue;
    }

    if (a.kind === 'deco_panel') {
      // Panneau décoratif ajouré en acier corten à motif géométrique/botanique
      b0.box(0.08, a.h, 0.1, lx(-a.w / 2, 0), a.h / 2, lz(-a.w / 2, 0), lm.darkFrame, a.rotY);
      b0.box(0.08, a.h, 0.1, lx(a.w / 2, 0), a.h / 2, lz(a.w / 2, 0), lm.darkFrame, a.rotY);
      b0.box(a.w, 0.08, 0.08, a.x, a.h, a.z, lm.darkFrame, a.rotY);
      b0.box(a.w - 0.12, 0.36, 0.05, a.x, 0.24, a.z, lm.cortenSteel, a.rotY);
      // Motif ajouré losanges/diagonales
      for (let i = -2; i <= 2; i++) {
        const ox = i * (a.w * 0.18);
        b0.box(0.07, a.h * 0.72, 0.04, lx(ox, 0), a.h * 0.56, lz(ox, 0), lm.cortenSteel, a.rotY, 0.36);
        b0.box(0.07, a.h * 0.72, 0.04, lx(ox, 0), a.h * 0.56, lz(ox, 0), lm.cortenSteel, a.rotY, -0.36);
      }
      continue;
    }

    if (a.kind === 'sculpture_corten') {
      // Silhouette / arche contemporaine en acier corten sur socle béton
      b0.box(1.35, 0.36, 1.35, a.x, 0.18, a.z, lm.concrete, a.rotY);
      b0.box(0.24, 2.1, 0.62, lx(-0.28, 0), 1.38, lz(-0.28, 0), lm.cortenSteel, a.rotY, 0.16);
      b0.box(0.24, 2.3, 0.52, lx(0.22, 0.08), 1.48, lz(0.22, 0.08), lm.cortenSteel, a.rotY, -0.18);
      b0.box(0.92, 0.22, 0.45, a.x, 2.48, a.z, lm.cortenSteel, a.rotY + 0.25);
      b1.box(1.2, 2.4, 1.2, a.x, 1.2, a.z, lm.cortenSteel, a.rotY);
      continue;
    }

    if (a.kind === 'sculpture_metal') {
      // Totem cinétique en métal brossé (anneaux croisés & aiguille)
      b0.cylinder(0.66, 0.38, a.x, 0.19, a.z, lm.naturalStone, 0, 0, 10);
      b0.cylinder(0.09, 2.15, a.x, 1.4, a.z, lm.brushedMetal, 0, 0, 10, 0.03);
      b0.box(1.15, 0.12, 0.12, a.x, 1.55, a.z, lm.brushedMetal, a.rotY, 0.55);
      b0.box(0.95, 0.12, 0.12, a.x, 1.95, a.z, lm.brushedMetal, a.rotY + 1.1, -0.45);
      b0.dome(0.32, a.x, 2.42, a.z, lm.brushedMetal, 10, 1.1);
      continue;
    }

    if (a.kind === 'sculpture_wood') {
      // Totem organique en bois sculpté
      b0.box(1.15, 0.32, 1.15, a.x, 0.16, a.z, lm.naturalStone, a.rotY);
      b0.cylinder(0.26, 0.72, a.x, 0.68, a.z, lm.carvedWood, 0, 0, 10, 0.18);
      b0.cylinder(0.22, 0.72, a.x, 1.38, a.z, lm.carvedWood, 0.08, a.rotY, 10, 0.28);
      b0.cylinder(0.18, 0.68, a.x, 2.02, a.z, lm.carvedWood, -0.06, a.rotY, 10, 0.1);
      continue;
    }

    if (a.kind === 'sculpture_ceramic') {
      // Amphore / totem céramique émaillée contemporaine
      b0.cylinder(0.58, 0.36, a.x, 0.18, a.z, lm.concrete, 0, 0, 10);
      b0.cylinder(0.22, 0.65, a.x, 0.68, a.z, lm.ceramic, 0, 0, 12, 0.42);
      b0.cylinder(0.42, 0.72, a.x, 1.36, a.z, lm.ceramic, 0, 0, 12, 0.18);
      b0.dome(0.26, a.x, 1.72, a.z, lm.ceramic, 10, 1.2);
      continue;
    }

    if (a.kind === 'wind_chime') {
      // Potence support du carillon (les tubes mobiles oscillants sont animés par ambient-dynamics.ts)
      b0.cylinder(0.055, a.h, a.x, a.h / 2, a.z, lm.carvedWood, 0, 0, 8);
      b0.box(0.06, 0.06, 0.56, a.x, a.h - 0.06, a.z + 0.24, lm.carvedWood);
      b0.cylinder(0.14, 0.04, a.x, a.h - 0.14, a.z + 0.44, lm.carvedWood, 0, 0, 8);
      continue;
    }

    if (a.kind === 'bird_feeder') {
      // Mangeoire à oiseaux en bois sur pied avec toit à double pente
      b0.cylinder(0.05, 1.32, a.x, 0.66, a.z, lm.carvedWood, 0, 0, 8);
      b0.box(0.56, 0.05, 0.56, a.x, 1.34, a.z, lm.carvedWood, a.rotY);
      b0.box(0.44, 0.05, 0.44, a.x, 1.38, a.z, lm.gravel, a.rotY);
      for (const sx of [-0.22, 0.22]) {
        for (const sz of [-0.22, 0.22]) {
          b0.box(0.035, 0.34, 0.035, lx(sx, sz), 1.52, lz(sx, sz), lm.carvedWood, a.rotY);
        }
      }
      b0.cone(0.46, 0.24, a.x, 1.78, a.z, lm.terracotta, 4, a.rotY + Math.PI / 4);
      continue;
    }

    if (a.kind === 'birdhouse') {
      // Nichoir à oiseaux perché sur poteau bois
      b0.cylinder(0.048, 1.85, a.x, 0.925, a.z, lm.carvedWood, 0, 0, 8);
      b0.box(0.32, 0.38, 0.3, a.x, 2.02, a.z, lm.carvedWood, a.rotY);
      b0.cylinder(0.055, 0.04, lx(0, 0.16), 2.06, lz(0, 0.16), lm.darkFrame, Math.PI / 2, a.rotY, 8);
      b0.cylinder(0.015, 0.12, lx(0, 0.21), 1.94, lz(0, 0.21), lm.carvedWood, Math.PI / 2, a.rotY, 6);
      b0.cone(0.32, 0.2, a.x, 2.3, a.z, lm.cortenSteel, 4, a.rotY + Math.PI / 4);
    }
  }
}
