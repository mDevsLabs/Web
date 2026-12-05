/**
 * Placement pur (zéro Three.js) du mobilier et de la végétation complémentaires
 * de Blackowl : haies, massifs, kiosques, terrasses, potagers, caisses…
 *
 * Le même plan sert au rendu (`district-flavor.ts`) et aux colliders physiques
 * (`city-generator.ts`) : ce qui est visible est donc toujours solide, et les deux
 * ne peuvent pas diverger. Chaque élément porte sa propre graine de détail pour que
 * le rendu reste déterministe sans dépendre de l'ordre de tirage.
 */

import { seeded } from '../math.ts';
import type { DistrictId, Prop } from '../types.ts';
import { type BuildingSpec, buildingHeight } from './buildings-data.ts';
import type { PlazaSpec, RecreationZone } from './city-layout.ts';
import { getMetroPortalCutouts } from './metro-layout.ts';

export type FlavorItem =
  | { type: 'hedge'; x: number; z: number; w: number; d: number; h: number; seed: number }
  | { type: 'flower_bed'; x: number; z: number; seed: number }
  | { type: 'kiosk'; x: number; z: number }
  | { type: 'terrace'; x: number; z: number; seed: number }
  | { type: 'bike_rack'; x: number; z: number; seed: number }
  | { type: 'bins'; x: number; z: number }
  | { type: 'bollards'; x: number; z: number; n: number }
  | { type: 'snowdrift'; x: number; z: number; s: number }
  | { type: 'ember_pile'; x: number; z: number; seed: number }
  | { type: 'dock_crates'; x: number; z: number; seed: number }
  | { type: 'scaffolding'; x: number; face: number; span: number; levels: number }
  | { type: 'vegetable_plot'; x: number; z: number }
  | { type: 'parking_meter'; x: number; z: number }
  | { type: 'manhole'; x: number; z: number }
  | { type: 'street_clock'; x: number; z: number }
  | { type: 'ac_unit'; x: number; y: number; z: number }
  | { type: 'mooring_bollard'; x: number; z: number }
  | { type: 'patio_brazier'; x: number; z: number }
  | { type: 'work_floodlight'; x: number; z: number; rotY: number };

export interface FlavorChunkInput {
  cx: number;
  cz: number;
  district: DistrictId;
  buildings: BuildingSpec[];
  plazas: PlazaSpec[];
  recreationZones: RecreationZone[];
}

export const HEDGE_HEIGHT = 1.05;
const HEDGE_DEPTH = 0.7;
const CAFE = new Set(['restaurant', 'bakery_cafe']);

/** Côté libre de la façade avant (+z), loin de la porte centrale. */
function frontSlot(b: BuildingSpec, side: -1 | 1, inset = 0.9): { x: number; z: number } {
  return { x: b.x + side * Math.max(1.2, b.w / 2 - inset), z: b.z + b.d / 2 + 1.25 };
}

function isGreenZone(z: RecreationZone): boolean {
  return z.kind === 'courtyard_park' || z.kind.includes('park') || z.kind.includes('garden');
}

function zoneItems(out: FlavorItem[], zone: { x: number; z: number; w: number; d: number }, rand: () => number, withKiosk: boolean): void {
  if (zone.w < 10 || zone.d < 10) return;
  const hw = zone.w / 2 - 0.6;
  const hd = zone.d / 2 - 0.6;
  // Quatre haies d'angle en L laissant les entrées centrales libres.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lenX = Math.max(1.2, hw * 0.55);
      const lenZ = Math.max(1.2, hd * 0.55);
      out.push({ type: 'hedge', x: zone.x + sx * (hw - lenX / 2), z: zone.z + sz * hd, w: lenX, d: HEDGE_DEPTH, h: HEDGE_HEIGHT, seed: Math.floor(rand() * 1e6) });
      // Le segment perpendiculaire démarre après l'épaisseur du premier pour éviter un double recouvrement.
      const lz = lenZ - HEDGE_DEPTH / 2;
      out.push({ type: 'hedge', x: zone.x + sx * hw, z: zone.z + sz * (hd - HEDGE_DEPTH / 2 - lz / 2), w: HEDGE_DEPTH, d: lz, h: HEDGE_HEIGHT, seed: Math.floor(rand() * 1e6) });
    }
  }
  const ox = zone.w / 2 - 2.4;
  const oz = zone.d / 2 - 2.4;
  out.push({ type: 'flower_bed', x: zone.x - ox, z: zone.z - oz, seed: Math.floor(rand() * 1e6) });
  out.push({ type: 'flower_bed', x: zone.x + ox, z: zone.z + oz, seed: Math.floor(rand() * 1e6) });
  if (withKiosk && zone.w > 22 && zone.d > 22) out.push({ type: 'kiosk', x: zone.x + ox * 0.55, z: zone.z - oz * 0.55 });
}

function overlapsMetroPortal(it: FlavorItem): boolean {
  const cutouts = getMetroPortalCutouts();
  if (!cutouts.length) return false;
  let x = it.x;
  let z = it.type === 'scaffolding' ? it.face : it.z;
  let hw = 0.8;
  let hd = 0.8;
  if (it.type === 'hedge') {
    hw = it.w * 0.5;
    hd = it.d * 0.5;
  } else if (it.type === 'kiosk') {
    hw = 2.0;
    hd = 2.0;
  } else if (it.type === 'flower_bed' || it.type === 'terrace') {
    hw = 1.3;
    hd = 1.3;
  } else if (it.type === 'snowdrift') {
    hw = 1.2 * it.s;
    hd = 0.75 * it.s;
  } else if (it.type === 'scaffolding') {
    hw = it.span * 0.5;
    hd = 0.6;
    z = it.face + 0.45;
  } else if (it.type === 'dock_crates') {
    x += 0.5;
    hw = 1.2;
    hd = 0.7;
  }
  for (const c of cutouts) {
    if (Math.abs(x - c.x) < c.w * 0.5 + hw + 2.4 && Math.abs(z - c.z) < c.d * 0.5 + hd + 2.4) {
      return true;
    }
  }
  return false;
}

/** Plan déterministe du décor complémentaire d'un chunk. */
export function planDistrictFlavor(content: FlavorChunkInput): FlavorItem[] {
  const rand = seeded(9011 + content.cx * 7919 + content.cz * 104729);
  const out: FlavorItem[] = [];
  for (const p of content.plazas) {
    zoneItems(out, p, rand, !p.hasFountain);
    if (p.w >= 16 && p.d >= 16) {
      out.push({ type: 'street_clock', x: p.x - p.w * 0.34, z: p.z + p.d * 0.34 });
    }
  }
  for (const z of content.recreationZones) if (isGreenZone(z)) zoneItems(out, z, rand, true);

  for (let i = 0; i < content.buildings.length; i++) {
    const b = content.buildings[i];
    if (b.w < 6 || b.archetype === 'player_house') continue;
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const slot = frontSlot(b, side);
    const other = frontSlot(b, side === 1 ? -1 : 1);
    if (CAFE.has(b.archetype)) out.push({ type: 'terrace', x: slot.x, z: slot.z, seed: Math.floor(rand() * 1e6) });
    else if (b.enterable && rand() < 0.45) out.push({ type: 'bike_rack', x: slot.x, z: slot.z, seed: Math.floor(rand() * 1e6) });
    else if (rand() < 0.35) out.push({ type: 'bins', x: slot.x, z: slot.z - 0.2 });
    if (b.enterable && rand() < 0.5) out.push({ type: 'bollards', x: other.x, z: other.z + 0.6, n: 3 });
    if ((b.district === 'owl' || b.district === 'port_aigue') && b.enterable && b.w >= 12 && rand() < 0.42) {
      out.push({ type: 'parking_meter', x: b.x - side * Math.max(3.2, b.w / 2 - 0.4), z: b.z + b.d / 2 + 2.35 });
    }
    if (i % 3 === 0) {
      out.push({ type: 'manhole', x: b.x + side * 1.4, z: b.z + b.d / 2 + 3.2 });
    }
    if (b.floors >= 2 && rand() < 0.55) {
      out.push({ type: 'ac_unit', x: b.x + b.w / 2 + 0.24, y: 2.5, z: b.z });
    }

    const corner = { x: b.x + side * (b.w / 2 + 0.9), z: b.z + (rand() - 0.5) * b.d * 0.6 };
    switch (b.district) {
      case 'givremur':
        out.push({ type: 'snowdrift', x: corner.x, z: corner.z, s: 0.8 + rand() * 0.7 });
        if (rand() < 0.5) out.push({ type: 'snowdrift', x: other.x, z: other.z + 0.3, s: 0.6 + rand() * 0.4 });
        if (b.enterable && rand() < 0.45) out.push({ type: 'patio_brazier', x: corner.x, z: b.z + b.d / 2 + 1.45 });
        break;
      case 'braise':
        if (rand() < 0.55) out.push({ type: 'ember_pile', x: corner.x, z: corner.z, seed: Math.floor(rand() * 1e6) });
        if (rand() < 0.3) out.push({ type: 'work_floodlight', x: corner.x, z: corner.z + 0.8, rotY: side * 0.4 });
        break;
      case 'port_aigue':
        if (rand() < 0.5) out.push({ type: 'dock_crates', x: corner.x, z: corner.z, seed: Math.floor(rand() * 1e6) });
        if (rand() < 0.45) out.push({ type: 'mooring_bollard', x: corner.x, z: b.z + b.d / 2 + 2.2 });
        break;
      case 'apex_chantier':
        if (!b.enterable && rand() < 0.4) {
          const height = buildingHeight(b);
          out.push({
            type: 'scaffolding',
            x: b.x,
            face: b.z + b.d / 2 + 0.8,
            span: Math.min(b.w - 1, 9),
            levels: Math.max(2, Math.min(4, Math.floor(height / 2.4))),
          });
        }
        if (rand() < 0.4) out.push({ type: 'work_floodlight', x: other.x, z: other.z + 0.7, rotY: 0 });
        break;
      case 'sylva':
        if ((b.archetype === 'residential' || b.archetype === 'greenhouse') && rand() < 0.7) {
          out.push({ type: 'vegetable_plot', x: corner.x, z: corner.z });
        }
        break;
      default:
        break;
    }
  }
  return out.filter((it) => !overlapsMetroPortal(it));
}

/**
 * Colliders physiques exacts du plan : végétation et mobilier ne se traversent plus.
 * Les haies bloquent aussi les balles (vrai couvert) ; massifs, potagers et mobilier
 * ajouré laissent passer les tirs mais pas les corps ni les véhicules.
 */
export function flavorColliders(items: readonly FlavorItem[], district: DistrictId): Prop[] {
  const out: Prop[] = [];
  const base = { collisionOnly: true, district } as const;
  for (const it of items) {
    switch (it.type) {
      case 'hedge':
        out.push({ ...base, kind: 'bush', x: it.x, z: it.z, w: it.w, d: it.d, h: it.h });
        break;
      case 'flower_bed':
        out.push({ ...base, kind: 'planter', x: it.x, z: it.z, w: 2.3, d: 2.3, h: 0.72, passBullets: true });
        break;
      case 'kiosk':
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          out.push({ ...base, kind: 'kiosk', x: it.x + Math.cos(a) * 1.85, z: it.z + Math.sin(a) * 1.85, w: 0.16, d: 0.16, h: 2.7, passBullets: true });
        }
        break;
      case 'terrace':
        out.push({ ...base, kind: 'terrace', x: it.x, z: it.z, w: 2.6, d: 0.9, h: 0.8, passBullets: true });
        break;
      case 'bike_rack':
        out.push({ ...base, kind: 'barrier', x: it.x, z: it.z, w: 1.95, d: 1.05, h: 0.95, passBullets: true });
        break;
      case 'bins':
        out.push({ ...base, kind: 'bin', x: it.x, z: it.z, w: 2.3, d: 0.54, h: 0.98 });
        break;
      case 'bollards':
        for (let i = 0; i < it.n; i++) {
          out.push({ ...base, kind: 'barrier', x: it.x + (i - (it.n - 1) / 2) * 1.3, z: it.z, w: 0.2, d: 0.2, h: 0.85, passBullets: true });
        }
        break;
      case 'snowdrift':
        out.push({ ...base, kind: 'barrier', x: it.x, z: it.z, w: 2.4 * it.s, d: 1.5 * it.s, h: 0.4 * it.s, topWalkable: true, passBullets: true });
        break;
      case 'dock_crates':
        out.push({ ...base, kind: 'crate', x: it.x + 0.5, z: it.z, w: 2.3, d: 1.2, h: 1.5, topWalkable: true });
        break;
      case 'scaffolding':
        for (let i = 0; i <= 3; i++) {
          const px = it.x - it.span / 2 + (it.span / 3) * i;
          for (const fz of [it.face, it.face + 0.9]) {
            out.push({ ...base, kind: 'construction', x: px, z: fz, w: 0.12, d: 0.12, h: it.levels * 2.2, passBullets: true });
          }
        }
        break;
      case 'vegetable_plot':
        out.push({ ...base, kind: 'planter', x: it.x, z: it.z, w: 2.6, d: 1.4, h: 0.55, passBullets: true });
        break;
      case 'ember_pile':
      case 'manhole':
        // Éléments ras du sol : franchissables sans collider.
        break;
      case 'parking_meter':
        out.push({ ...base, kind: 'sign', x: it.x, z: it.z, w: 0.24, d: 0.24, h: 1.28, passBullets: false });
        break;
      case 'street_clock':
        out.push({ ...base, kind: 'pole', x: it.x, z: it.z, w: 0.36, d: 0.36, h: 3.1 });
        break;
      case 'ac_unit':
        out.push({ ...base, kind: 'barrier', x: it.x, y: it.y, z: it.z, w: 0.45, d: 0.78, h: 0.56 });
        break;
      case 'mooring_bollard':
        out.push({ ...base, kind: 'barrier', x: it.x, z: it.z, w: 0.44, d: 0.44, h: 0.62, topWalkable: true });
        break;
      case 'patio_brazier':
        out.push({ ...base, kind: 'barrier', x: it.x, z: it.z, w: 0.58, d: 0.58, h: 1.05 });
        break;
      case 'work_floodlight':
        out.push({ ...base, kind: 'sign', x: it.x, z: it.z, w: 0.55, d: 0.55, h: 1.85, passBullets: true });
        break;
    }
  }
  return out;
}
