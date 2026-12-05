/**
 * ============================================================================
 * INFRASTRUCTURES DE LOISIRS, STADES, JEUX POUR ENFANTS & PARCS (BLACKOWL 3.0)
 * ============================================================================
 *
 * Rendu 100 % batché par chunk (LOD 0 complet + LOD 1 simplifié) pour combler
 * tous les espaces vides de la métropole sans perte de FPS :
 *  - Stade de football complet (pelouse rayée, lignes, cages + filets, gradins, projecteurs) ;
 *  - Terrains de basketball (raquettes, panneaux vitrés, arceaux orange, bancs) ;
 *  - Terrains de handball (zones 6 m, cages rayées rouge/blanc, panneau de score) ;
 *  - Courts de tennis (terre battue/dur, filet tendu, chaise d'arbitre) ;
 *  - Skatepark (quarter-pipes, funbox, rail) & street-workout / ping-pong ;
 *  - Aires de jeux pour enfants (balançoires, toboggan, tourniquet, bascule, bac à sable) ;
 *  - Parcs et jardins de cour d'îlot (pelouses, allées pavées, massifs fleuris, bancs).
 */

import * as T from 'three';
import { Batch } from '../render/primitives.ts';
import type { RecreationZone } from './city-layout.ts';
import { renderDetailedBench, type StreetMaterials } from './street-props.ts';

export interface RecreationMaterials {
  grassA: T.MeshStandardMaterial;
  grassB: T.MeshStandardMaterial;
  lawn: T.MeshStandardMaterial;
  lineWhite: T.MeshStandardMaterial;
  courtBlue: T.MeshStandardMaterial;
  courtLightBlue: T.MeshStandardMaterial;
  courtClay: T.MeshStandardMaterial;
  courtGreen: T.MeshStandardMaterial;
  softMat: T.MeshStandardMaterial;
  sand: T.MeshStandardMaterial;
  goalRed: T.MeshStandardMaterial;
  hoopOrange: T.MeshStandardMaterial;
  slideYellow: T.MeshStandardMaterial;
  slideBlue: T.MeshStandardMaterial;
  slideRed: T.MeshStandardMaterial;
  netMat: T.MeshStandardMaterial;
  concrete: T.MeshStandardMaterial;
  concretePad: T.MeshStandardMaterial;
  stonePad: T.MeshStandardMaterial;
  courtWood: T.MeshStandardMaterial;
  floodGlow: T.MeshStandardMaterial;
  flowerPink: T.MeshStandardMaterial;
  flowerGold: T.MeshStandardMaterial;
  soilMat: T.MeshStandardMaterial;
  dispose: () => void;
}

export function createRecreationMaterials(): RecreationMaterials {
  const owned: T.Material[] = [];
  const reg = <M extends T.Material>(m: M): M => {
    owned.push(m);
    return m;
  };
  const std = (color: number, metalness = 0.06, roughness = 0.85) =>
    reg(new T.MeshStandardMaterial({ color, metalness, roughness }));

  const grassA = std(0x428240, 0.04, 0.94);
  const grassB = std(0x4e9449, 0.04, 0.94);
  const lawn = std(0x4c8747, 0.04, 0.94);
  const lineWhite = std(0xf2f6f0, 0.05, 0.72);
  const courtBlue = std(0x2d5e88, 0.06, 0.82);
  const courtLightBlue = std(0x4a82ad, 0.06, 0.82);
  const courtClay = std(0xb85a3a, 0.06, 0.86);
  const courtGreen = std(0x2f7558, 0.06, 0.84);
  const softMat = std(0xd97d48, 0.04, 0.9);
  const sand = std(0xdec895, 0.04, 0.95);
  const goalRed = std(0xd63b32, 0.12, 0.58);
  const hoopOrange = std(0xf06d24, 0.28, 0.45);
  const slideYellow = std(0xf0bc38, 0.14, 0.48);
  const slideBlue = std(0x3a8fd6, 0.14, 0.48);
  const slideRed = std(0xd9463b, 0.14, 0.48);
  const netMat = std(0xdde6e3, 0.08, 0.85);
  const concrete = std(0x8c9699, 0.08, 0.84);
  const concretePad = std(0x8c9699, 0.08, 0.84);
  const stonePad = std(0x9aa6a8, 0.06, 0.78);
  const courtWood = std(0x876242, 0.05, 0.82);
  const floodGlow = reg(new T.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xfff0cc, emissiveIntensity: 2.8 }));
  const flowerPink = std(0xe36b88, 0.05, 0.88);
  const flowerGold = std(0xe8bd4a, 0.05, 0.88);
  const soilMat = std(0x3a291d, 0.02, 0.96);

  return {
    grassA,
    grassB,
    lawn,
    lineWhite,
    courtBlue,
    courtLightBlue,
    courtClay,
    courtGreen,
    softMat,
    sand,
    goalRed,
    hoopOrange,
    slideYellow,
    slideBlue,
    slideRed,
    netMat,
    concrete,
    concretePad,
    stonePad,
    courtWood,
    floodGlow,
    flowerPink,
    flowerGold,
    soilMat,
    dispose: () => {
      for (const m of owned) m.dispose();
    },
  };
}

export function renderRecreationZones(
  zones: readonly RecreationZone[],
  lod0: Batch,
  lod1: Batch,
  sm: StreetMaterials,
  rm: RecreationMaterials
): void {
  if (!zones.length) return;

  const {
    grassA,
    grassB,
    lawn,
    lineWhite,
    courtBlue,
    courtLightBlue,
    courtClay,
    courtGreen,
    softMat,
    sand,
    goalRed,
    hoopOrange,
    slideYellow,
    slideBlue,
    slideRed,
    netMat,
    concrete,
    concretePad,
    stonePad,
    courtWood,
    floodGlow,
    flowerPink,
    flowerGold,
    soilMat,
  } = rm;

  const addBench = (bx: number, bz: number, ry = 0) => {
    renderDetailedBench(lod0, bx, bz, 2.1, ry, sm);
  };

  for (const z of zones) {
    switch (z.kind) {
      case 'football_stadium': {
        const pitchW = z.w - 14;
        const pitchD = z.d - 16;
        // Pelouse rayée en 10 bandes bicolores (top à 0.048, sans Z-fighting)
        const stripes = 10;
        const sw = pitchW / stripes;
        for (let i = 0; i < stripes; i++) {
          const sx = z.x - pitchW / 2 + (i + 0.5) * sw;
          lod0.box(sw, 0.046, pitchD, sx, 0.023, z.z, i % 2 === 0 ? grassA : grassB);
        }
        lod1.box(pitchW, 0.046, pitchD, z.x, 0.023, z.z, grassA);

        // Lignes blanches réglementaires : périmètre, ligne médiane, rond central, surfaces
        const ly = 0.052;
        lod0.box(pitchW - 1.2, 0.014, 0.22, z.x, ly, z.z - pitchD / 2 + 0.6, lineWhite);
        lod0.box(pitchW - 1.2, 0.014, 0.22, z.x, ly, z.z + pitchD / 2 - 0.6, lineWhite);
        lod0.box(0.22, 0.014, pitchD - 1.2, z.x - pitchW / 2 + 0.6, ly, z.z, lineWhite);
        lod0.box(0.22, 0.014, pitchD - 1.2, z.x + pitchW / 2 - 0.6, ly, z.z, lineWhite);
        lod0.box(0.22, 0.014, pitchD - 1.2, z.x, ly, z.z, lineWhite);
        // Rond central (octogone de segments)
        const cr = 5.4;
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * Math.PI * 2;
          lod0.box(2.8, 0.014, 0.2, z.x + Math.cos(ang) * cr, ly, z.z + Math.sin(ang) * cr, lineWhite, -ang + Math.PI / 2);
        }
        // Surfaces de réparation + 2 cages complètes avec filets
        for (const side of [-1, 1]) {
          const endX = z.x + side * (pitchW / 2 - 0.6);
          const boxX = endX - side * 8.5;
          lod0.box(0.2, 0.014, 18, boxX, ly, z.z, lineWhite);
          lod0.box(8.5, 0.014, 0.2, endX - side * 4.25, ly, z.z - 9, lineWhite);
          lod0.box(8.5, 0.014, 0.2, endX - side * 4.25, ly, z.z + 9, lineWhite);
          // Poteaux, transversale & filet
          const goalW = 7.3;
          const goalH = 2.45;
          lod0.cylinder(0.08, goalH, endX, goalH / 2, z.z - goalW / 2, lineWhite);
          lod0.cylinder(0.08, goalH, endX, goalH / 2, z.z + goalW / 2, lineWhite);
          lod0.box(0.16, 0.16, goalW + 0.16, endX, goalH, z.z, lineWhite);
          // Montants arrière & maille de filet
          const backX = endX + side * 2.1;
          lod0.box(0.1, goalH, goalW, backX, goalH / 2, z.z, netMat);
          lod0.box(2.1, 0.08, goalW, endX + side * 1.05, goalH, z.z, netMat);
        }

        // 2 Tribunes couvertes en gradins (Nord & Sud)
        for (const side of [-1, 1]) {
          const standZ = z.z + side * (pitchD / 2 + 4.4);
          const standW = pitchW * 0.72;
          for (let tier = 0; tier < 4; tier++) {
            const tz = standZ + side * (tier * 1.15 - 1.5);
            const th = 0.55 + tier * 0.55;
            lod0.box(standW, th, 1.1, z.x, th / 2, tz, concrete);
            lod0.box(standW - 1.2, 0.12, 0.45, z.x, th + 0.06, tz, side > 0 ? courtBlue : goalRed);
          }
          // Toit de tribune + piliers arrière
          const roofZ = standZ + side * 0.6;
          lod0.box(standW + 1.2, 0.28, 5.4, z.x, 5.6, roofZ, sm.pole);
          lod1.box(standW, 4.6, 4.8, z.x, 2.3, standZ, concrete);
          for (let px = -standW / 2 + 2; px <= standW / 2 - 2; px += 9) {
            lod0.cylinder(0.16, 5.6, z.x + px, 2.8, standZ + side * 2.5, sm.pole);
          }
        }

        // 4 Mâts projecteurs aux 4 angles du stade
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const tx = z.x + sx * (pitchW / 2 + 2.8);
            const tz = z.z + sz * (pitchD / 2 + 2.5);
            lod0.cylinder(0.22, 13.5, tx, 6.75, tz, sm.pole);
            lod0.box(2.6, 1.1, 0.45, tx, 13.6, tz, sm.pole, sx > 0 ? -0.6 : 0.6);
            lod0.box(2.3, 0.75, 0.5, tx, 13.6, tz, floodGlow, sx > 0 ? -0.6 : 0.6);
            lod1.cylinder(0.24, 13.5, tx, 6.75, tz, sm.pole);
          }
        }
        break;
      }

      case 'basketball_court': {
        lod0.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtClay);
        lod1.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtClay);
        // Surface intérieure bleue + lignes blanches + raquettes
        lod0.box(z.w - 2.4, 0.052, z.d - 2.4, z.x, 0.026, z.z, courtBlue);
        const ly = 0.058;
        lod0.box(z.w - 2.4, 0.012, 0.16, z.x, ly, z.z - z.d / 2 + 1.2, lineWhite);
        lod0.box(z.w - 2.4, 0.012, 0.16, z.x, ly, z.z + z.d / 2 - 1.2, lineWhite);
        lod0.box(0.16, 0.012, z.d - 2.4, z.x - z.w / 2 + 1.2, ly, z.z, lineWhite);
        lod0.box(0.16, 0.012, z.d - 2.4, z.x + z.w / 2 - 1.2, ly, z.z, lineWhite);
        lod0.box(0.16, 0.012, z.d - 2.4, z.x, ly, z.z, lineWhite);
        lod0.cylinder(2.1, 0.014, z.x, ly, z.z, courtClay, 0, 0, 14);

        // 2 Paniers complets (poteau + bras + panneau vitré + arceau orange + filet)
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.5);
          lod0.box(4.8, 0.014, 4.4, endX - side * 2.4, ly, z.z, courtClay);
          const postX = endX + side * 0.65;
          lod0.cylinder(0.12, 3.6, postX, 1.8, z.z, sm.pole);
          lod0.box(1.15, 0.12, 0.14, postX - side * 0.52, 3.45, z.z, sm.pole);
          const boardX = endX - side * 0.35;
          lod0.box(0.09, 1.25, 1.85, boardX, 3.4, z.z, sm.carGlass);
          lod0.box(0.11, 0.45, 0.62, boardX - side * 0.02, 3.25, z.z, goalRed);
          const rimX = boardX - side * 0.42;
          lod0.box(0.55, 0.06, 0.55, rimX, 3.05, z.z, hoopOrange);
          lod0.cylinder(0.22, 0.42, rimX, 2.8, z.z, netMat, 0, 0, 8, 0.27);
        }
        addBench(z.x - 4, z.z + z.d / 2 + 1.1, 0);
        addBench(z.x + 4, z.z + z.d / 2 + 1.1, 0);
        break;
      }

      case 'handball_court': {
        lod0.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtGreen);
        lod1.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtGreen);
        lod0.box(z.w - 2.4, 0.052, z.d - 2.4, z.x, 0.026, z.z, courtLightBlue);
        const ly = 0.058;
        lod0.box(z.w - 2.4, 0.012, 0.16, z.x, ly, z.z - z.d / 2 + 1.2, lineWhite);
        lod0.box(z.w - 2.4, 0.012, 0.16, z.x, ly, z.z + z.d / 2 - 1.2, lineWhite);
        lod0.box(0.16, 0.012, z.d - 2.4, z.x, ly, z.z, lineWhite);
        // Zones des 6 m + cages rayées rouge/blanc de handball (3 m × 2 m)
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.3);
          lod0.box(4.4, 0.014, 7.6, endX - side * 2.2, ly, z.z, courtBlue);
          const gw = 3.2;
          const gh = 2.05;
          lod0.box(0.14, gh, 0.14, endX, gh / 2, z.z - gw / 2, goalRed);
          lod0.box(0.14, gh, 0.14, endX, gh / 2, z.z + gw / 2, goalRed);
          lod0.box(0.14, 0.14, gw + 0.14, endX, gh, z.z, lineWhite);
          lod0.box(0.16, 0.16, gw * 0.45, endX, gh, z.z, goalRed);
          lod0.box(1.1, gh, gw, endX + side * 0.58, gh / 2, z.z, netMat);
        }
        // Panneau d'affichage de score & bancs
        lod0.cylinder(0.1, 3.2, z.x, 1.6, z.z - z.d / 2 - 0.9, sm.pole);
        lod0.box(2.4, 1.1, 0.2, z.x, 3.1, z.z - z.d / 2 - 0.9, sm.pole);
        lod0.box(2.0, 0.65, 0.24, z.x, 3.1, z.z - z.d / 2 - 0.9, sm.trafficAmber);
        addBench(z.x - 4.2, z.z + z.d / 2 + 1.0, 0);
        addBench(z.x + 4.2, z.z + z.d / 2 + 1.0, 0);
        break;
      }

      case 'tennis_court': {
        lod0.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtGreen);
        lod1.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtGreen);
        lod0.box(z.w - 3.0, 0.052, z.d - 2.6, z.x, 0.026, z.z, courtClay);
        const ly = 0.058;
        const cw = z.w - 3.6;
        const cd = z.d - 3.2;
        lod0.box(cw, 0.012, 0.14, z.x, ly, z.z - cd / 2, lineWhite);
        lod0.box(cw, 0.012, 0.14, z.x, ly, z.z + cd / 2, lineWhite);
        lod0.box(0.14, 0.012, cd, z.x - cw / 2, ly, z.z, lineWhite);
        lod0.box(0.14, 0.012, cd, z.x + cw / 2, ly, z.z, lineWhite);
        lod0.box(cw * 0.55, 0.012, 0.14, z.x, ly, z.z, lineWhite);
        // Filet central tendu + poteaux + chaise d'arbitre
        lod0.cylinder(0.06, 1.1, z.x, 0.55, z.z - cd / 2 - 0.5, sm.pole);
        lod0.cylinder(0.06, 1.1, z.x, 0.55, z.z + cd / 2 + 0.5, sm.pole);
        lod0.box(0.05, 0.92, cd + 1.0, z.x, 0.5, z.z, netMat);
        lod0.box(0.08, 0.09, cd + 1.0, z.x, 0.98, z.z, lineWhite);
        lod0.box(0.75, 1.75, 0.75, z.x, 0.88, z.z - cd / 2 - 1.35, sm.pole);
        lod0.box(0.68, 0.12, 0.68, z.x, 1.82, z.z - cd / 2 - 1.35, lineWhite);
        break;
      }

      case 'volleyball_court': {
        const cw = z.w - 2.6;
        const cd = z.d - 2.6;
        lod0.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtWood);
        lod1.box(z.w, 0.046, z.d, z.x, 0.023, z.z, sand);
        lod0.box(z.w - 0.5, 0.056, z.d - 0.5, z.x, 0.028, z.z, sand);
        lod0.box(cw, 0.012, 0.12, z.x, 0.06, z.z - cd / 2, lineWhite);
        lod0.box(cw, 0.012, 0.12, z.x, 0.06, z.z + cd / 2, lineWhite);
        lod0.box(0.12, 0.012, cd, z.x - cw / 2, 0.06, z.z, lineWhite);
        lod0.box(0.12, 0.012, cd, z.x + cw / 2, 0.06, z.z, lineWhite);
        lod0.cylinder(0.065, 2.52, z.x, 1.26, z.z - cd / 2 - 0.35, slideBlue);
        lod0.cylinder(0.065, 2.52, z.x, 1.26, z.z + cd / 2 + 0.35, slideBlue);
        lod0.box(0.05, 0.96, cd + 0.65, z.x, 1.88, z.z, netMat);
        lod0.box(0.07, 0.09, cd + 0.65, z.x, 2.36, z.z, slideYellow);
        lod0.dome(0.15, z.x + 2.2, 0.14, z.z - 1.1, slideYellow, 8, 1);
        addBench(z.x - 3.4, z.z + z.d / 2 + 0.9, 0);
        addBench(z.x + 3.4, z.z + z.d / 2 + 0.9, 0);
        break;
      }

      case 'multisport_court': {
        const cw = z.w - 2.0;
        const cd = z.d - 2.0;
        lod0.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtBlue);
        lod1.box(z.w, 0.046, z.d, z.x, 0.023, z.z, courtBlue);
        lod0.box(cw, 0.054, cd, z.x, 0.027, z.z, courtGreen);
        lod0.box(cw, 0.012, 0.14, z.x, 0.06, z.z - cd / 2, lineWhite);
        lod0.box(cw, 0.012, 0.14, z.x, 0.06, z.z + cd / 2, lineWhite);
        lod0.box(0.14, 0.012, cd, z.x - cw / 2, 0.06, z.z, lineWhite);
        lod0.box(0.14, 0.012, cd, z.x + cw / 2, 0.06, z.z, lineWhite);
        lod0.box(0.14, 0.012, cd, z.x, 0.06, z.z, lineWhite);
        for (const sz of [-1, 1]) {
          lod0.box(cw * 0.72, 0.95, 0.12, z.x, 0.48, z.z + sz * (cd / 2 + 0.32), sm.wood);
        }
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.1);
          lod0.cylinder(0.06, 2.05, endX, 1.02, z.z - 1.45, slideRed);
          lod0.cylinder(0.06, 2.05, endX, 1.02, z.z + 1.45, slideRed);
          lod0.box(0.12, 0.12, 3.0, endX, 2.05, z.z, slideRed);
          lod0.box(0.08, 1.95, 2.9, endX + side * 0.45, 1.0, z.z, netMat);
          lod0.box(0.08, 0.95, 1.45, endX, 2.85, z.z, lineWhite);
          lod0.box(0.38, 0.05, 0.42, endX - side * 0.24, 2.6, z.z, hoopOrange);
        }
        addBench(z.x - 3.6, z.z + z.d / 2 + 0.9, 0);
        addBench(z.x + 3.6, z.z + z.d / 2 + 0.9, 0);
        break;
      }

      case 'playground': {
        // Sol amortissant bordé + portique réaliste avec colliers, chaînes & sièges galbés
        lod0.box(z.w + 0.36, 0.06, z.d + 0.36, z.x, 0.03, z.z, concretePad);
        lod0.box(z.w, 0.064, z.d, z.x, 0.034, z.z, softMat);
        lod1.box(z.w, 0.048, z.d, z.x, 0.024, z.z, softMat);
        // 1. Portique double balançoire réaliste (pieds acier en A, platines, colliers, chaînes & assises)
        const swX = z.x - z.w * 0.26;
        const swZ = z.z - z.d * 0.12;
        for (const sideX of [-1.9, 1.9]) {
          // Platines d'ancrage au sol
          lod0.box(0.28, 0.05, 0.28, swX + sideX, 0.07, swZ - 0.86, sm.pole);
          lod0.box(0.28, 0.05, 0.28, swX + sideX, 0.07, swZ + 0.86, sm.pole);
          // Pieds tubulaires inclinés + barre entretoise latérale + collier supérieur fonte
          lod0.cylinder(0.062, 2.96, swX + sideX, 1.44, swZ - 0.44, slideRed, 0, 0, 10, 0.056);
          lod0.cylinder(0.062, 2.96, swX + sideX, 1.44, swZ + 0.44, slideRed, 0, 0, 10, 0.056);
          lod0.box(0.08, 0.08, 1.15, swX + sideX, 1.18, swZ, sm.pole);
          lod0.box(0.24, 0.22, 0.26, swX + sideX, 2.78, swZ, sm.pole);
        }
        // Poutre faîtière tubulaire + embouts
        lod0.cylinder(0.07, 4.15, swX, 2.78, swZ, sm.chrome, Math.PI / 2, 0, 10);
        for (const sx of [-0.78, 0.78]) {
          // Colliers de suspension + chaînes fines + assise souple ergonomique
          for (const dx of [-0.23, 0.23]) {
            lod0.cylinder(0.085, 0.07, swX + sx + dx, 2.78, swZ, sm.pole, Math.PI / 2, 0, 8);
            lod0.cylinder(0.015, 1.98, swX + sx + dx, 1.74, swZ, sm.chrome, 0, 0, 6);
          }
          lod0.box(0.54, 0.055, 0.28, swX + sx, 0.72, swZ, sm.tire);
          lod0.box(0.52, 0.03, 0.24, swX + sx, 0.755, swZ, slideYellow);
        }
        // 2. Tour toboggan réaliste avec garde-corps, marches d'échelle et glissière bordée
        const slX = z.x + z.w * 0.22;
        const slZ = z.z - z.d * 0.1;
        for (const px of [-0.68, 0.68]) {
          for (const pz of [-0.68, 0.68]) {
            lod0.cylinder(0.068, 2.9, slX + px, 1.45, slZ + pz, sm.wood, 0, 0, 8);
          }
        }
        lod0.box(1.56, 0.14, 1.56, slX, 1.65, slZ, slideBlue);
        // Garde-corps latéraux de sécurité
        for (const sx of [-0.72, 0.72]) {
          lod0.box(0.06, 0.72, 1.48, slX + sx, 2.05, slZ, sm.wood);
        }
        lod0.cone(1.28, 0.92, slX, 3.24, slZ, slideRed, 4, Math.PI / 4);
        // Glissière avec rebords latéraux anti-chute
        lod0.box(0.76, 0.09, 2.85, slX, 0.92, slZ + 1.82, slideYellow, 0, 0, false, 0.56);
        for (const sx of [-0.36, 0.36]) {
          lod0.box(0.06, 0.16, 2.85, slX + sx, 0.98, slZ + 1.82, slideRed, 0, 0, false, 0.56);
        }
        // Échelle arrière à barreaux
        for (const sx of [-0.3, 0.3]) {
          lod0.cylinder(0.032, 1.72, slX + sx, 0.86, slZ - 0.84, sm.pole, 0, 0, 6);
        }
        for (let r = 0; r < 5; r++) {
          lod0.box(0.62, 0.04, 0.06, slX, 0.32 + r * 0.3, slZ - 0.84, sm.chrome);
        }
        // 3. Tourniquet réaliste avec rambardes
        const rX = z.x;
        const rZ = z.z + z.d * 0.22;
        lod0.cylinder(1.26, 0.11, rX, 0.22, rZ, slideBlue, 0, 0, 16);
        lod0.cylinder(1.22, 0.03, rX, 0.29, rZ, sm.pole, 0, 0, 16);
        lod0.cylinder(0.09, 0.95, rX, 0.68, rZ, slideYellow, 0, 0, 10);
        lod0.cylinder(0.48, 0.07, rX, 1.12, rZ, slideRed, 0, 0, 12);
        // 4. Bac à sable bordé de madriers bois + bancs parents
        const sbX = z.x - z.w * 0.26;
        const sbZ = z.z + z.d * 0.24;
        lod0.box(3.45, 0.28, 2.85, sbX, 0.14, sbZ, sm.wood);
        lod0.box(3.05, 0.22, 2.45, sbX, 0.19, sbZ, sand);
        addBench(z.x - 2.6, z.z + z.d / 2 - 0.7, 0);
        addBench(z.x + 2.6, z.z + z.d / 2 - 0.7, 0);
        break;
      }

      case 'skatepark': {
        lod0.box(z.w, 0.048, z.d, z.x, 0.024, z.z, concretePad);
        lod1.box(z.w, 0.048, z.d, z.x, 0.024, z.z, concretePad);
        // 2 Quarter-pipes face à face + funbox centrale + barre de slide chromée
        for (const side of [-1, 1]) {
          const rx = z.x + side * (z.w * 0.34);
          lod0.box(2.4, 1.55, z.d * 0.65, rx + side * 0.9, 0.78, z.z, concrete);
          lod0.box(3.0, 0.18, z.d * 0.65, rx - side * 0.9, 0.78, z.z, slideBlue, 0, side * 0.48);
        }
        lod0.box(4.2, 0.72, 3.6, z.x, 0.36, z.z, concrete);
        lod0.box(2.2, 0.14, 3.6, z.x - 2.8, 0.36, z.z, slideYellow, 0, 0.34);
        lod0.box(2.2, 0.14, 3.6, z.x + 2.8, 0.36, z.z, slideYellow, 0, -0.34);
        lod0.box(4.8, 0.08, 0.08, z.x, 0.92, z.z + 2.6, sm.chrome);
        lod0.cylinder(0.05, 0.9, z.x - 2.1, 0.45, z.z + 2.6, sm.pole);
        lod0.cylinder(0.05, 0.9, z.x + 2.1, 0.45, z.z + 2.6, sm.pole);
        addBench(z.x, z.z + z.d / 2 - 0.8, 0);
        break;
      }

      case 'fitness_park': {
        lod0.box(z.w, 0.046, z.d, z.x, 0.023, z.z, lawn);
        lod1.box(z.w, 0.046, z.d, z.x, 0.023, z.z, lawn);
        // 2 tables de ping-pong extérieures vertes + filet blanc
        for (const ox of [-3.4, 3.4]) {
          lod0.box(2.74, 0.08, 1.52, z.x + ox, 0.78, z.z - 2.0, courtGreen);
          lod0.box(0.16, 0.74, 1.2, z.x + ox, 0.37, z.z - 2.0, sm.pole);
          lod0.box(0.05, 0.16, 1.6, z.x + ox, 0.89, z.z - 2.0, lineWhite);
        }
        // Portique street-workout (barres de traction + barres parallèles)
        for (const px of [-2.4, 0, 2.4]) {
          lod0.cylinder(0.06, 2.4, z.x + px, 1.2, z.z + 2.4, slideRed);
        }
        lod0.box(4.8, 0.07, 0.07, z.x, 2.32, z.z + 2.4, sm.chrome);
        lod0.box(2.8, 0.06, 0.06, z.x + 4.4, 1.25, z.z + 2.0, sm.chrome);
        lod0.box(2.8, 0.06, 0.06, z.x + 4.4, 1.25, z.z + 2.8, sm.chrome);
        addBench(z.x - 4.8, z.z + 2.5, 0);
        break;
      }

      case 'courtyard_park': {
        // Pelouse nuancée + allées pavées bordées + massifs botaniques réalistes + bancs
        const padMat = z.district === 'givremur' ? stonePad : z.district === 'braise' ? concretePad : lawn;
        lod0.box(z.w, 0.042, z.d, z.x, 0.021, z.z, padMat);
        lod1.box(z.w, 0.042, z.d, z.x, 0.021, z.z, padMat);
        if (padMat === lawn) {
          lod0.box(z.w * 0.44, 0.045, z.d * 0.44, z.x - z.w * 0.24, 0.023, z.z + z.d * 0.24, grassB);
          lod0.box(z.w * 0.44, 0.045, z.d * 0.44, z.x + z.w * 0.24, 0.023, z.z - z.d * 0.24, grassA);
        }
        // Allées croisées pavées avec bordures pierre
        lod0.box(z.w, 0.05, 2.45, z.x, 0.025, z.z, stonePad);
        lod0.box(2.45, 0.05, z.d, z.x, 0.025, z.z, stonePad);
        for (const [fx, fz] of [
          [z.x - z.w * 0.28, z.z - z.d * 0.28],
          [z.x + z.w * 0.28, z.z + z.d * 0.28],
        ] as const) {
          // Bac en pierre appareillée + terreau + feuillage organique + bouquets fins
          lod0.box(2.45, 0.36, 2.45, fx, 0.18, fz, sm.stone);
          lod0.box(2.54, 0.06, 2.54, fx, 0.38, fz, concrete);
          lod0.box(2.12, 0.12, 2.12, fx, 0.38, fz, soilMat);
          lod0.dome(0.62, fx - 0.32, 0.46, fz - 0.24, grassA, 8, 0.65);
          lod0.dome(0.56, fx + 0.34, 0.45, fz + 0.26, grassB, 8, 0.62);
          for (let k = 0; k < 6; k++) {
            const ang = (k / 6) * Math.PI * 2;
            const bx = fx + Math.cos(ang) * 0.56;
            const bz = fz + Math.sin(ang) * 0.56;
            lod0.cylinder(0.014, 0.22, bx, 0.52, bz, grassA, 0, 0, 5);
            lod0.dome(0.065, bx, 0.64, bz, k % 2 === 0 ? flowerPink : flowerGold, 6, 0.6);
          }
        }
        addBench(z.x - z.w * 0.25, z.z + z.d * 0.24, 0);
        addBench(z.x + z.w * 0.25, z.z - z.d * 0.24, Math.PI);
        break;
      }
    }
  }
}
