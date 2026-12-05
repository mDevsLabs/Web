/**
 * ============================================================================
 * MOBILIER URBAIN AAA & VÉHICULES HAUTE FIDÉLITÉ (BLACKOWL 3.0)
 * ============================================================================
 *
 * Rendu 100 % batché par chunk (LOD 0 complet + LOD 1 silhouette reconnaissable) :
 *  - Voitures réalistes (`sedan`, `suv`, `van`, `patrol` Sentinelles) :
 *    vraies roues CYLINDRIQUES (pneu + jante alliage + moyeu), pare-brise &
 *    lunette inclinés, capot sculpté, calandre chromée, rétroviseurs, plaques,
 *    échappements, phares & feux arrière émissifs, gyrophare bicolore bleu/rouge ;
 *  - Camions détaillés à 6 roues rondes, cabine vitrée, calandre et remorque nervurée ;
 *  - Mobilier détaillé : feux tricolores, fontaines, bancs, kiosques, abribus,
 *    poubelles, jardinières fleuries, caisses logistiques cerclées & barrières Jersey.
 */

import * as T from 'three';
import { Batch, material } from '../render/primitives.ts';
import type { Prop } from '../types.ts';
import type { CarPlacement, PlazaSpec, RoundaboutSpec, TrafficLightPlacement } from './city-generator.ts';
import { vehicleFootprint } from './city-layout.ts';
import { parkedCarKey, type VehicleDamageMask } from './vehicle-destructibles.ts';

const glowMatCache = new Map<string, T.MeshStandardMaterial>();
function glowMaterial(color: number, emissiveIntensity = 2.0): T.MeshStandardMaterial {
  const key = `${color}:${emissiveIntensity}`;
  let m = glowMatCache.get(key);
  if (!m) {
    m = new T.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity,
      metalness: 0.2,
      roughness: 0.25,
    });
    glowMatCache.set(key, m);
  }
  return m;
}

export interface StreetMaterials {
  tire: T.MeshStandardMaterial;
  rim: T.MeshStandardMaterial;
  chrome: T.MeshStandardMaterial;
  carGlass: T.MeshPhysicalMaterial;
  headlight: T.MeshStandardMaterial;
  taillight: T.MeshStandardMaterial;
  deadOptic: T.MeshStandardMaterial;
  blueBar: T.MeshStandardMaterial;
  redBar: T.MeshStandardMaterial;
  plate: T.MeshStandardMaterial;
  pole: T.MeshStandardMaterial;
  wood: T.MeshStandardMaterial;
  stone: T.MeshStandardMaterial;
  waterGlow: T.MeshStandardMaterial;
  trafficRed: T.MeshStandardMaterial;
  trafficAmber: T.MeshStandardMaterial;
  trafficGreen: T.MeshStandardMaterial;
  shadow: T.MeshBasicMaterial;
  getCarPaint: (color: number) => T.MeshPhysicalMaterial;
  dispose: () => void;
}

export function createStreetMaterials(): StreetMaterials {
  const owned: T.Material[] = [];
  const paintCache = new Map<number, T.MeshPhysicalMaterial>();

  const tire = new T.MeshStandardMaterial({ color: 0x171b1d, roughness: 0.92, metalness: 0.06 });
  const rim = new T.MeshStandardMaterial({ color: 0xc2cdd2, roughness: 0.24, metalness: 0.88 });
  const chrome = new T.MeshStandardMaterial({ color: 0xd8e0e4, roughness: 0.16, metalness: 0.94 });
  const carGlass = new T.MeshPhysicalMaterial({
    color: 0x182b36,
    roughness: 0.06,
    metalness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  const headlight = new T.MeshStandardMaterial({ color: 0xfff8e2, emissive: 0xffefbe, emissiveIntensity: 2.3 });
  const taillight = new T.MeshStandardMaterial({ color: 0xff4236, emissive: 0xe6291c, emissiveIntensity: 2.2 });
  const deadOptic = new T.MeshStandardMaterial({ color: 0x161b20, roughness: 0.48, metalness: 0.35 });
  const blueBar = new T.MeshStandardMaterial({ color: 0x4ec4ff, emissive: 0x2aa8ff, emissiveIntensity: 2.8 });
  const redBar = new T.MeshStandardMaterial({ color: 0xff4c3d, emissive: 0xff2e22, emissiveIntensity: 2.8 });
  const plate = new T.MeshStandardMaterial({ color: 0xedf2f0, roughness: 0.45, metalness: 0.15 });
  const pole = new T.MeshStandardMaterial({ color: 0x2a3236, metalness: 0.58, roughness: 0.46 });
  const wood = new T.MeshStandardMaterial({ color: 0x876242, roughness: 0.82, metalness: 0.05 });
  const stone = new T.MeshStandardMaterial({ color: 0x9aa6a8, roughness: 0.78, metalness: 0.06 });
  const waterGlow = new T.MeshStandardMaterial({
    color: 0x4ec4db,
    emissive: 0x2a8da6,
    emissiveIntensity: 0.9,
    roughness: 0.12,
    metalness: 0.1,
  });
  const trafficRed = new T.MeshStandardMaterial({ color: 0xff4538, emissive: 0xff3b2d, emissiveIntensity: 2.6 });
  const trafficAmber = new T.MeshStandardMaterial({ color: 0xffbe3b, emissive: 0xffa824, emissiveIntensity: 1.4 });
  const trafficGreen = new T.MeshStandardMaterial({ color: 0x4cf08b, emissive: 0x35e076, emissiveIntensity: 2.5 });
  const shadow = new T.MeshBasicMaterial({
    color: 0x060b0a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  owned.push(
    tire,
    rim,
    chrome,
    carGlass,
    headlight,
    taillight,
    deadOptic,
    blueBar,
    redBar,
    plate,
    pole,
    wood,
    stone,
    waterGlow,
    trafficRed,
    trafficAmber,
    trafficGreen,
    shadow
  );

  const getCarPaint = (color: number) => {
    let m = paintCache.get(color);
    if (!m) {
      m = new T.MeshPhysicalMaterial({
        color,
        metalness: 0.48,
        roughness: 0.22,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
      });
      paintCache.set(color, m);
      owned.push(m);
    }
    return m;
  };

  return {
    tire,
    rim,
    chrome,
    carGlass,
    headlight,
    taillight,
    deadOptic,
    blueBar,
    redBar,
    plate,
    pole,
    wood,
    stone,
    waterGlow,
    trafficRed,
    trafficAmber,
    trafficGreen,
    shadow,
    getCarPaint,
    dispose() {
      for (const m of owned) m.dispose();
    },
  };
}

/** Convertit un point local voiture `(lx, lz)` orienté par `rotY` en coordonnées monde. */
function carLocal(c: CarPlacement, lx: number, lz: number): [number, number] {
  const cos = Math.cos(c.rotY);
  const sin = Math.sin(c.rotY);
  return [c.x + lx * cos + lz * sin, c.z - lx * sin + lz * cos];
}

export function renderCars(
  cars: CarPlacement[],
  lod0: Batch,
  lod1: Batch,
  sm: StreetMaterials,
  damagedCars?: ReadonlyMap<string, VehicleDamageMask>
): void {
  const amber = material(0xf09d28, 0.15, 0.55);
  const redStripe = material(0xd9382e, 0.14, 0.52);

  for (const c of cars) {
    const paint = sm.getCarPaint(c.color);
    const fp = vehicleFootprint(c.variant);
    const mask = damagedCars?.get(parkedCarKey(c));

    if (c.variant === 'motorcycle') {
      lod1.box(0.46, 0.62, 1.9, c.x, 0.46, c.z, paint, c.rotY);
      lod0.box(0.75, 0.014, 2.2, c.x, 0.015, c.z, sm.shadow, c.rotY);
      for (const wz of [-0.74, 0.74]) {
        const [wx, wzz] = carLocal(c, 0, wz);
        lod0.cylinder(0.31, 0.14, wx, 0.31, wzz, sm.tire, Math.PI / 2, c.rotY, 12);
        lod0.cylinder(0.19, 0.16, wx, 0.31, wzz, sm.rim, Math.PI / 2, c.rotY, 10);
      }
      const [fx, fz] = carLocal(c, 0, 0.54);
      lod0.cylinder(0.035, 0.68, fx, 0.6, fz, sm.chrome, 0, c.rotY, 8);
      lod0.box(0.68, 0.045, 0.06, fx, 0.92, fz - 0.06, sm.pole, c.rotY);
      lod0.box(0.18, 0.14, 0.08, fx, 0.86, fz + 0.12, mask?.headlightL ? sm.deadOptic : sm.headlight, c.rotY);
      if (!mask?.windshield) lod0.box(0.22, 0.12, 0.08, fx, 0.98, fz + 0.02, sm.carGlass, c.rotY);
      const [tx, tz] = carLocal(c, 0, 0.18);
      lod0.box(0.32, 0.24, 0.42, c.x, 0.44, c.z, sm.chrome, c.rotY);
      lod0.box(0.28, 0.22, 0.56, tx, 0.72, tz, paint, c.rotY);
      const [sx, sz] = carLocal(c, 0, -0.34);
      lod0.box(0.26, 0.12, 0.68, sx, 0.65, sz, sm.tire, c.rotY);
      const [rx, rz] = carLocal(c, 0, -0.82);
      lod0.box(0.16, 0.08, 0.06, rx, 0.68, rz, mask?.taillightL ? sm.deadOptic : sm.taillight, c.rotY);
      const [ex, ez] = carLocal(c, 0.18, -0.45);
      lod0.cylinder(0.04, 0.76, ex, 0.36, ez, sm.chrome, Math.PI / 2, c.rotY + Math.PI / 2, 8);
      const [e2x, e2z] = carLocal(c, -0.18, -0.45);
      lod0.cylinder(0.04, 0.76, e2x, 0.36, e2z, sm.chrome, Math.PI / 2, c.rotY + Math.PI / 2, 8);
      const [ffx, ffz] = carLocal(c, 0, 0.74);
      lod0.box(0.18, 0.04, 0.42, ffx, 0.66, ffz, paint, c.rotY);
      const [rfx, rfz] = carLocal(c, 0, -0.76);
      lod0.box(0.2, 0.04, 0.46, rfx, 0.7, rfz, paint, c.rotY);
      for (const side of [-1, 1]) {
        const [mx, mz] = carLocal(c, side * 0.3, 0.48);
        lod0.box(0.08, 0.06, 0.02, mx, 1, mz, sm.chrome, c.rotY);
      }
      // Béquille latérale
      const [kx, kz] = carLocal(c, 0.2, -0.05);
      lod0.box(0.03, 0.34, 0.03, kx, 0.17, kz, sm.pole, c.rotY);
      continue;
    }

    if (c.variant === 'bus') {
      const w = fp.width - 0.06;
      const len = fp.length - 0.12;
      const h = 2.42;
      lod1.box(w, h, len, c.x, 0.45 + h / 2, c.z, paint, c.rotY);
      lod1.box(w + 0.04, 0.9, len - 0.65, c.x, 1.88, c.z, sm.carGlass, c.rotY);
      lod0.box(w + 0.32, 0.015, len + 0.3, c.x, 0.016, c.z, sm.shadow, c.rotY);
      lod0.box(w - 0.08, 0.22, len - 0.3, c.x, 0.38, c.z, sm.pole, c.rotY);
      lod0.box(w, h, len, c.x, 0.45 + h / 2, c.z, paint, c.rotY);
      if (!mask?.sideGlassL) {
        const [glx, glz] = carLocal(c, -w / 2 + 0.01, -0.1);
        lod0.box(0.08, 0.96, len - 0.65, glx, 1.88, glz, sm.carGlass, c.rotY);
      }
      if (!mask?.sideGlassR) {
        const [grx, grz] = carLocal(c, w / 2 - 0.01, -0.1);
        lod0.box(0.08, 0.96, len - 0.65, grx, 1.88, grz, sm.carGlass, c.rotY);
      }
      if (!mask?.windshield) {
        const [wsx, wsz] = carLocal(c, 0, len / 2 - 0.01);
        lod0.box(w - 0.16, 1.15, 0.08, wsx, 1.78, wsz, sm.carGlass, c.rotY);
      }
      const [gx, gz] = carLocal(c, 0, len / 2 + 0.03);
      lod0.box(1.42, 0.22, 0.08, gx, 2.58, gz, sm.trafficAmber, c.rotY);
      for (const lz of [-0.9, 1.6]) {
        const [acx, acz] = carLocal(c, 0, lz);
        lod0.box(w * 0.55, 0.2, 1.8, acx, 2.97, acz, sm.stone, c.rotY);
      }
      for (const lx of [-w * 0.36, w * 0.36]) {
        const isLeft = lx < 0;
        const [fx, fz] = carLocal(c, lx, len / 2 + 0.04);
        lod0.box(0.36, 0.16, 0.08, fx, 0.78, fz, (isLeft ? mask?.headlightL : mask?.headlightR) ? sm.deadOptic : sm.headlight, c.rotY);
        const [rx, rz] = carLocal(c, lx, -len / 2 - 0.04);
        lod0.box(0.4, 0.18, 0.08, rx, 0.88, rz, (isLeft ? mask?.taillightL : mask?.taillightR) ? sm.deadOptic : sm.taillight, c.rotY);
      }
      for (const wx of [-w / 2 + 0.02, w / 2 - 0.02]) {
        for (const wz of [-len * 0.34, len * 0.34]) {
          const [rx, rz] = carLocal(c, wx, wz);
          lod0.cylinder(0.44, 0.28, rx, 0.44, rz, sm.tire, Math.PI / 2, c.rotY, 12);
          lod0.cylinder(0.25, 0.3, rx, 0.44, rz, sm.rim, Math.PI / 2, c.rotY, 10);
        }
      }
      continue;
    }

    if (c.variant === 'truck') {
      const w = fp.width - 0.06;
      const len = fp.length - 0.15;
      const boxL = len * 0.66;
      const boxZ = -len * 0.16;
      const cabZ = len * 0.34;
      const cabPaint = sm.getCarPaint(0xdce2e5);
      const [bx, bz] = carLocal(c, 0, boxZ);
      const [cx, cz] = carLocal(c, 0, cabZ);
      lod1.box(w, 2.25, boxL, bx, 1.85, bz, paint, c.rotY);
      lod1.box(w * 0.94, 1.95, 1.95, cx, 1.62, cz, cabPaint, c.rotY);
      lod0.box(w + 0.34, 0.015, len + 0.3, c.x, 0.016, c.z, sm.shadow, c.rotY);
      lod0.box(w - 0.14, 0.24, len - 0.3, c.x, 0.42, c.z, sm.pole, c.rotY);
      lod0.box(w, 2.25, boxL, bx, 1.85, bz, paint, c.rotY);
      for (let r = -2; r <= 2; r++) {
        const [rx, rz] = carLocal(c, 0, boxZ + r * (boxL * 0.22));
        lod0.box(w + 0.06, 2.15, 0.12, rx, 1.85, rz, sm.pole, c.rotY);
      }
      lod0.box(w * 0.94, 1.98, 2.02, cx, 1.62, cz, cabPaint, c.rotY);
      // Déflecteur aérodynamique de cabine + rétroviseurs doubles + réservoirs chromés + cheminées
      const [dfx, dfz] = carLocal(c, 0, cabZ - 0.18);
      lod0.box(w * 0.86, 0.42, 1.4, dfx, 2.78, dfz, cabPaint, c.rotY, 0, false, 0.22);
      const [wsx, wsz] = carLocal(c, 0, cabZ + 1.0);
      if (!mask?.windshield) lod0.box(w * 0.84, 0.82, 0.1, wsx, 1.98, wsz, sm.carGlass, c.rotY);
      for (const side of [-1, 1]) {
        if ((side < 0 && !mask?.sideGlassL) || (side > 0 && !mask?.sideGlassR)) {
          const [sgx, sgz] = carLocal(c, side * (w * 0.47), cabZ + 0.18);
          lod0.box(0.06, 0.72, 1.1, sgx, 2.0, sgz, sm.carGlass, c.rotY);
        }
      }
      lod0.box(w * 0.86, 0.14, 0.22, wsx, 2.44, wsz, sm.pole, c.rotY);
      lod0.box(w * 0.64, 0.46, 0.1, wsx, 1.1, wsz, sm.pole, c.rotY);
      lod0.box(w * 0.6, 0.035, 0.12, wsx, 1.24, wsz, sm.chrome, c.rotY);
      lod0.box(w * 0.6, 0.035, 0.12, wsx, 0.98, wsz, sm.chrome, c.rotY);
      for (const side of [-1, 1]) {
        const [tx, tz] = carLocal(c, side * w * 0.44, len * 0.06);
        lod0.cylinder(0.24, 1.1, tx, 0.62, tz, sm.chrome, Math.PI / 2, c.rotY + Math.PI / 2, 8);
        const [exx, exz] = carLocal(c, side * w * 0.46, cabZ - 0.96);
        lod0.cylinder(0.055, 2.2, exx, 1.95, exz, sm.chrome, 0, c.rotY, 6);
        const [mrx, mrz] = carLocal(c, side * w * 0.56, cabZ + 0.84);
        lod0.box(0.06, 0.4, 0.14, mrx, 1.98, mrz, sm.pole, c.rotY);
      }
      for (const lx of [-w * 0.34, w * 0.34]) {
        const isLeft = lx < 0;
        const [fx, fz] = carLocal(c, lx, cabZ + 0.98);
        lod0.box(0.36, 0.18, 0.08, fx, 0.86, fz, (isLeft ? mask?.headlightL : mask?.headlightR) ? sm.deadOptic : sm.headlight, c.rotY);
        const [tx, tz] = carLocal(c, lx, -len / 2 - 0.03);
        lod0.box(0.4, 0.18, 0.08, tx, 0.8, tz, (isLeft ? mask?.taillightL : mask?.taillightR) ? sm.deadOptic : sm.taillight, c.rotY);
      }
      for (const wx of [-w / 2 + 0.02, w / 2 - 0.02]) {
        for (const wz of [-len * 0.38, -len * 0.14, cabZ + 0.15]) {
          const [rx, rz] = carLocal(c, wx, wz);
          lod0.cylinder(0.46, 0.3, rx, 0.46, rz, sm.tire, Math.PI / 2, c.rotY, 12);
          lod0.cylinder(0.25, 0.32, rx, 0.46, rz, sm.rim, Math.PI / 2, c.rotY, 10);
        }
      }
      continue;
    }

    const isVan = c.variant === 'van' || c.variant === 'utility' || c.variant === 'ambulance';
    const isSuv = c.variant === 'suv';
    const isPatrol = c.variant === 'patrol';
    const bodyW = fp.width - 0.06;
    const bodyL = fp.length - 0.12;
    const bodyH = c.variant === 'ambulance' ? 1.48 : isVan ? 1.15 : isSuv ? 0.68 : 0.56;
    const cabinL = isVan ? bodyL * 0.72 : isSuv ? 2.25 : 1.72;
    const cabinH = isVan ? 0.48 : isSuv ? 0.62 : 0.52;
    const cabinOffZ = isVan ? -0.35 : isSuv ? -0.24 : -0.18;
    const deckY = 0.34 + bodyH;
    const [cabX, cabZ] = carLocal(c, 0, cabinOffZ);

    // LOD 1 : silhouette véhicule en 3 parties (jamais un bloc rectangulaire uni)
    lod1.box(bodyW, bodyH, bodyL, c.x, 0.34 + bodyH / 2, c.z, paint, c.rotY);
    lod1.box(bodyW - 0.24, cabinH, cabinL, cabX, deckY + cabinH / 2 - 0.02, cabZ, paint, c.rotY);
    lod1.box(bodyW - 0.2, cabinH - 0.16, cabinL - 0.14, cabX, deckY + cabinH / 2, cabZ, sm.carGlass, c.rotY);

    // LOD 0 : Ombre de contact au sol
    lod0.box(bodyW + 0.34, 0.014, bodyL + 0.34, c.x, 0.015, c.z, sm.shadow, c.rotY);

    // Bas de caisse sombre + châssis principal verni (profil capot incliné pour fourgons/utilitaires/ambulances)
    lod0.box(bodyW - 0.06, 0.16, bodyL - 0.28, c.x, 0.28, c.z, sm.pole, c.rotY);
    if (isVan) {
      const [rX, rZ] = carLocal(c, 0, -bodyL * 0.12);
      const [hX, hZ] = carLocal(c, 0, bodyL * 0.35);
      // Carrosserie 2 étages + pavillon biseauté + passages de roues & baguettes (fini le cube plat)
      lod0.box(bodyW, (bodyH + 0.14) * 0.58, bodyL * 0.72, rX, 0.34 + (bodyH + 0.14) * 0.29, rZ, paint, c.rotY);
      lod0.box(bodyW - 0.1, (bodyH + 0.14) * 0.42, bodyL * 0.69, rX, 0.34 + (bodyH + 0.14) * 0.78, rZ, paint, c.rotY);
      lod0.box(bodyW - 0.22, 0.09, bodyL * 0.64, rX, 0.34 + bodyH + 0.18, rZ, paint, c.rotY);
      lod0.box(bodyW - 0.08, 0.66, bodyL * 0.26, hX, 0.67, hZ, paint, c.rotY, 0, false, 0.14);
      for (const side of [-1, 1]) {
        const [slX, slZ] = carLocal(c, side * (bodyW / 2 + 0.02), -bodyL * 0.16);
        lod0.box(0.04, 0.045, bodyL * 0.44, slX, 1.1, slZ, sm.pole, c.rotY);
        const [trX, trZ] = carLocal(c, side * (bodyW / 2 + 0.015), -bodyL * 0.12);
        lod0.box(0.04, 0.06, bodyL * 0.66, trX, 0.66, trZ, sm.pole, c.rotY);
        for (const wz of [-bodyL * 0.31, bodyL * 0.31]) {
          const [ax, az] = carLocal(c, side * (bodyW / 2 + 0.015), wz);
          lod0.box(0.07, 0.075, 0.78, ax, 0.74, az, sm.pole, c.rotY);
        }
      }
      const [rdX, rdZ] = carLocal(c, 0, -bodyL / 2 - 0.01);
      lod0.box(0.03, bodyH * 0.85, 0.04, rdX, 0.34 + bodyH * 0.48, rdZ, sm.pole, c.rotY);
    } else {
      lod0.box(bodyW, bodyH * 0.72, bodyL - 0.18, c.x, 0.34 + bodyH * 0.36, c.z, paint, c.rotY);
      lod0.box(bodyW - 0.08, bodyH * 0.34, bodyL - 0.28, c.x, 0.34 + bodyH * 0.83, c.z, paint, c.rotY);
      // Passages de roues, bas de caisse, poignées chromées & baguettes
      for (const side of [-1, 1]) {
        const [skX, skZ] = carLocal(c, side * (bodyW / 2 + 0.01), 0);
        lod0.box(0.05, 0.1, bodyL * 0.48, skX, 0.31, skZ, sm.pole, c.rotY);
        for (const wz of [-bodyL * 0.31, bodyL * 0.31]) {
          const [ax, az] = carLocal(c, side * (bodyW / 2 + 0.01), wz);
          lod0.box(0.07, 0.07, 0.72, ax, 0.67, az, sm.pole, c.rotY);
        }
        const [dh1x, dh1z] = carLocal(c, side * (bodyW / 2 + 0.02), 0.26);
        const [dh2x, dh2z] = carLocal(c, side * (bodyW / 2 + 0.02), -0.62);
        lod0.box(0.04, 0.04, 0.18, dh1x, deckY - 0.14, dh1z, sm.chrome, c.rotY);
        lod0.box(0.04, 0.04, 0.18, dh2x, deckY - 0.14, dh2z, sm.chrome, c.rotY);
      }
      const [anX, anZ] = carLocal(c, 0, cabinOffZ - cabinL * 0.35);
      lod0.box(0.05, 0.12, 0.2, anX, deckY + cabinH + 0.04, anZ, sm.pole, c.rotY);
    }
    if (c.variant === 'ambulance') {
      const [sx, sz] = carLocal(c, 0, -0.3);
      lod0.box(bodyW + 0.03, 0.2, bodyL * 0.72, sx, 1.08, sz, redStripe, c.rotY);
      const [bx, bz] = carLocal(c, -0.28, bodyL * 0.2);
      const [rx, rz] = carLocal(c, 0.28, bodyL * 0.2);
      lod0.box(0.46, 0.14, 0.24, bx, deckY + cabinH + 0.04, bz, mask?.lightbar ? sm.deadOptic : sm.blueBar, c.rotY);
      lod0.box(0.46, 0.14, 0.24, rx, deckY + cabinH + 0.04, rz, mask?.lightbar ? sm.deadOptic : sm.redBar, c.rotY);
    } else if (c.variant === 'utility') {
      const [bx, bz] = carLocal(c, 0, bodyL * 0.16);
      lod0.box(0.55, 0.13, 0.24, bx, deckY + cabinH + 0.04, bz, mask?.lightbar ? sm.deadOptic : amber, c.rotY);
    }

    // Capot avant profilé (légèrement abaissé vers l'avant +Z) & coffre arrière
    if (!isVan) {
      const [hoodX, hoodZ] = carLocal(c, 0, bodyL * 0.29);
      lod0.box(bodyW - 0.12, 0.12, bodyL * 0.34, hoodX, deckY + 0.02, hoodZ, paint, c.rotY, 0, false, 0.07);
    }

    // Cabine haute + toit + sièges intérieurs + vitres latérales séparées gauche/droite & montants A/B/C
    lod0.box(bodyW - 0.22, cabinH * 0.22, cabinL * 0.88, cabX, deckY + cabinH - 0.05, cabZ, paint, c.rotY);
    // Appuie-têtes sombres visibles à travers les vitres cassées
    for (const sx of [-0.34, 0.34]) {
      const [stX, stZ] = carLocal(c, sx, cabinOffZ + 0.06);
      lod0.box(0.28, cabinH * 0.56, 0.18, stX, deckY + cabinH * 0.28, stZ, sm.pole, c.rotY);
    }
    if (!mask?.sideGlassL) {
      const [lgX, lgZ] = carLocal(c, -(bodyW / 2 - 0.15), cabinOffZ);
      lod0.box(0.06, cabinH - 0.14, cabinL - 0.16, lgX, deckY + cabinH / 2 - 0.03, lgZ, sm.carGlass, c.rotY);
    }
    if (!mask?.sideGlassR) {
      const [rgX, rgZ] = carLocal(c, bodyW / 2 - 0.15, cabinOffZ);
      lod0.box(0.06, cabinH - 0.14, cabinL - 0.16, rgX, deckY + cabinH / 2 - 0.03, rgZ, sm.carGlass, c.rotY);
    }
    for (const px of [-bodyW / 2 + 0.12, bodyW / 2 - 0.12]) {
      for (const pz of [cabinOffZ - cabinL * 0.42, cabinOffZ, cabinOffZ + cabinL * 0.42]) {
        const [mx, mz] = carLocal(c, px, pz);
        lod0.box(0.08, cabinH - 0.04, 0.12, mx, deckY + cabinH / 2 - 0.02, mz, sm.pole, c.rotY);
      }
    }
    // Pare-brise avant incliné (+Z) & lunette arrière inclinée (-Z)
    if (!mask?.windshield) {
      const wsOff = cabinOffZ + cabinL / 2 + (isVan ? 0.1 : 0.22);
      const [wsX, wsZ] = carLocal(c, 0, wsOff);
      lod0.box(bodyW - 0.28, cabinH + 0.06, 0.08, wsX, deckY + cabinH * 0.46, wsZ, sm.carGlass, c.rotY, 0, false, isVan ? -0.35 : -0.62);
    }
    if (!mask?.rearWindow) {
      const rwOff = cabinOffZ - cabinL / 2 - (isVan ? 0.04 : 0.18);
      const [rwX, rwZ] = carLocal(c, 0, rwOff);
      lod0.box(bodyW - 0.28, cabinH + 0.02, 0.08, rwX, deckY + cabinH * 0.46, rwZ, sm.carGlass, c.rotY, 0, false, isVan ? 0.12 : 0.52);
    }

    // Rétroviseurs latéraux
    for (const side of [-1, 1]) {
      const [mrX, mrZ] = carLocal(c, side * (bodyW / 2 + 0.11), cabinOffZ + cabinL * 0.42);
      lod0.box(0.18, 0.11, 0.14, mrX, deckY + 0.12, mrZ, paint, c.rotY);
    }

    // Pare-chocs sculptés, calandre avant chromée, plaques d'immatriculation & échappements
    const [fbX, fbZ] = carLocal(c, 0, bodyL / 2 + 0.02);
    lod0.box(bodyW - 0.04, 0.24, 0.16, fbX, 0.42, fbZ, sm.pole, c.rotY);
    const [grX, grZ] = carLocal(c, 0, bodyL / 2 + 0.04);
    lod0.box(bodyW * 0.46, 0.19, 0.06, grX, 0.64, grZ, sm.pole, c.rotY);
    lod0.box(bodyW * 0.48, 0.03, 0.07, grX, 0.74, grZ, sm.chrome, c.rotY);
    lod0.box(bodyW * 0.48, 0.03, 0.07, grX, 0.54, grZ, sm.chrome, c.rotY);
    lod0.box(0.46, 0.11, 0.04, fbX, 0.42, fbZ, sm.plate, c.rotY);

    const [rbX, rbZ] = carLocal(c, 0, -bodyL / 2 - 0.02);
    lod0.box(bodyW - 0.04, 0.24, 0.16, rbX, 0.42, rbZ, sm.pole, c.rotY);
    lod0.box(0.46, 0.11, 0.04, rbX, 0.52, rbZ, sm.plate, c.rotY);
    for (const ex of [-bodyW * 0.28, bodyW * 0.28]) {
      const [exX, exZ] = carLocal(c, ex, -bodyL / 2 - 0.08);
      lod0.cylinder(0.045, 0.14, exX, 0.29, exZ, sm.chrome, Math.PI / 2, c.rotY + Math.PI / 2, 8);
    }

    // 4 VRAIES ROUES CYLINDRIQUES (pneu + jante alliage + moyeu)
    const wheelR = isSuv || isVan ? 0.34 : 0.31;
    for (const wx of [-bodyW / 2 + 0.02, bodyW / 2 - 0.02]) {
      for (const wz of [-bodyL * 0.31, bodyL * 0.31]) {
        const [rx, rz] = carLocal(c, wx, wz);
        lod0.box(0.28, wheelR * 1.15, wheelR * 2.15, rx, wheelR + 0.12, rz, sm.pole, c.rotY);
        lod0.cylinder(wheelR, 0.24, rx, wheelR, rz, sm.tire, Math.PI / 2, c.rotY, 12);
        lod0.cylinder(wheelR * 0.6, 0.26, rx, wheelR, rz, sm.rim, Math.PI / 2, c.rotY, 10);
        lod0.cylinder(wheelR * 0.22, 0.275, rx, wheelR, rz, sm.chrome, Math.PI / 2, c.rotY, 8);
      }
    }

    // Phares avant (+Z) & feux arrière (-Z) cassables indépendamment à gauche et à droite
    for (const lx of [-bodyW * 0.35, bodyW * 0.35]) {
      const isLeft = lx < 0;
      const [fx, fz] = carLocal(c, lx, bodyL / 2 + 0.03);
      lod0.box(0.36, 0.14, 0.06, fx, 0.68, fz, (isLeft ? mask?.headlightL : mask?.headlightR) ? sm.deadOptic : sm.headlight, c.rotY);
      const [tx, tz] = carLocal(c, lx, -bodyL / 2 - 0.03);
      lod0.box(0.38, 0.13, 0.06, tx, 0.7, tz, (isLeft ? mask?.taillightL : mask?.taillightR) ? sm.deadOptic : sm.taillight, c.rotY);
    }

    // Barres de toit sur SUV
    if (isSuv) {
      for (const side of [-1, 1]) {
        const [rrX, rrZ] = carLocal(c, side * (bodyW * 0.36), cabinOffZ);
        lod0.box(0.06, 0.07, cabinL * 0.8, rrX, deckY + cabinH + 0.04, rrZ, sm.chrome, c.rotY);
      }
    }

    // Rampe gyrophare bicolore bleu/rouge & pare-buffle sur les patrouilles Sentinelles
    if (isPatrol) {
      const [blX, blZ] = carLocal(c, -0.26, cabinOffZ);
      const [rlX, rlZ] = carLocal(c, 0.26, cabinOffZ);
      lod0.box(0.46, 0.13, 0.24, blX, deckY + cabinH + 0.07, blZ, mask?.lightbar ? sm.deadOptic : sm.blueBar, c.rotY);
      lod0.box(0.46, 0.13, 0.24, rlX, deckY + cabinH + 0.07, rlZ, mask?.lightbar ? sm.deadOptic : sm.redBar, c.rotY);
      const [pbX, pbZ] = carLocal(c, 0, bodyL / 2 + 0.14);
      lod0.box(bodyW * 0.56, 0.38, 0.08, pbX, 0.54, pbZ, sm.pole, c.rotY);
    }
  }
}

export function renderTrafficLights(
  lights: TrafficLightPlacement[],
  lod0: Batch,
  sm: StreetMaterials
): void {
  const pushBtnAmber = glowMaterial(0xffb838, 1.2);
  for (let idx = 0; idx < lights.length; idx++) {
    const tl = lights[idx];
    const cos = Math.cos(tl.rotY);
    const sin = Math.sin(tl.rotY);
    // Mât vertical avec embase boulonnée + coffret bouton piéton + potence au-dessus de la chaussée
    lod0.cylinder(0.22, 0.14, tl.x, 0.07, tl.z, sm.pole, 0, 0, 10);
    lod0.cylinder(0.11, 5.4, tl.x, 2.7, tl.z, sm.pole);
    lod0.box(0.16, 0.28, 0.22, tl.x, 1.15, tl.z, sm.chrome, tl.rotY);
    lod0.box(0.18, 0.07, 0.05, tl.x, 1.12, tl.z, pushBtnAmber, tl.rotY);
    const armX = tl.x + sin * 1.45;
    const armZ = tl.z + cos * 1.45;
    lod0.box(0.14, 0.14, 2.9, armX, 5.2, armZ, sm.pole, tl.rotY);
    // Boîtier 3 feux avec visières pare-soleil individuelles
    const boxX = tl.x + sin * 2.4;
    const boxZ = tl.z + cos * 2.4;
    lod0.box(0.34, 1.0, 0.3, boxX, 4.95, boxZ, sm.pole, tl.rotY);
    const isGreen = idx % 2 === 0;
    const lenses: [number, T.Material][] = [
      [5.24, isGreen ? sm.pole : sm.trafficRed],
      [4.95, sm.trafficAmber],
      [4.66, isGreen ? sm.trafficGreen : sm.pole],
    ];
    for (const [ly, mat] of lenses) {
      lod0.box(0.2, 0.2, 0.34, boxX, ly, boxZ, mat, tl.rotY);
      lod0.box(0.24, 0.05, 0.42, boxX, ly + 0.12, boxZ, sm.pole, tl.rotY);
    }
  }
}

/**
 * Rendu détaillé d'un banc public (4 lattes d'assise galbées, 3 lattes de dossier
 * inclinées, piètements fonte cintrés avec accoudoirs, entretoise et ombre de contact).
 * Partagé par les places, trottoirs et parcs/stades (`recreation-props.ts`).
 */
export function renderDetailedBench(
  lod0: Batch,
  x: number,
  z: number,
  w: number,
  rotY: number,
  sm: StreetMaterials
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const bx = (lx: number, lz: number) => x + lx * cos + lz * sin;
  const bz = (lx: number, lz: number) => z - lx * sin + lz * cos;

  // Ombre de contact douce au sol
  lod0.box(w + 0.16, 0.01, 0.72, x, 0.052, z - 0.03, sm.shadow, rotY);

  // 4 lattes de bois galbées pour l'assise (ergonomie légère en creux)
  const seatOffsets = [
    [-0.17, 0.455, -0.05],
    [-0.06, 0.448, 0.0],
    [0.05, 0.452, 0.04],
    [0.16, 0.46, 0.1],
  ] as const;
  for (const [lz, ly, rx] of seatOffsets) {
    lod0.box(w, 0.038, 0.095, bx(0, lz), ly, bz(0, lz), sm.wood, rotY, 0, false, rx);
  }

  // 3 lattes de dossier inclinées avec espacement ajouré
  const backOffsets = [
    [-0.22, 0.62],
    [-0.25, 0.74],
    [-0.28, 0.86],
  ] as const;
  for (const [lz, ly] of backOffsets) {
    lod0.box(w, 0.082, 0.036, bx(0, lz), ly, bz(0, lz), sm.wood, rotY, 0, false, -0.22);
  }

  // Entretoise centrale sous l'assise
  lod0.box(w * 0.84, 0.045, 0.055, bx(0, -0.02), 0.36, bz(0, -0.02), sm.pole, rotY);

  // Piètements fonte profilés (pieds avant/arrière, platines, montants de dossier & accoudoirs)
  for (const lx of [-w * 0.42, w * 0.42]) {
    // Platines d'ancrage au sol
    lod0.box(0.12, 0.035, 0.56, bx(lx, -0.02), 0.065, bz(lx, -0.02), sm.pole, rotY);
    // Pied avant légèrement incliné + pied arrière
    lod0.box(0.065, 0.42, 0.065, bx(lx, 0.18), 0.25, bz(lx, 0.18), sm.pole, rotY, 0, false, 0.14);
    lod0.box(0.065, 0.44, 0.065, bx(lx, -0.19), 0.25, bz(lx, -0.19), sm.pole, rotY, 0, false, -0.1);
    // Traverses latérales & montant incliné du dossier
    lod0.box(0.055, 0.055, 0.48, bx(lx, 0), 0.43, bz(lx, 0), sm.pole, rotY);
    lod0.box(0.055, 0.48, 0.055, bx(lx, -0.24), 0.68, bz(lx, -0.24), sm.pole, rotY, 0, false, -0.22);
    // Accoudoir cintré confortable
    lod0.box(0.062, 0.042, 0.42, bx(lx, -0.01), 0.64, bz(lx, -0.01), sm.pole, rotY);
    lod0.box(0.05, 0.18, 0.05, bx(lx, 0.16), 0.54, bz(lx, 0.16), sm.pole, rotY);
  }
}

export function renderUrbanProps(
  props: Prop[],
  plazas: PlazaSpec[],
  lod0: Batch,
  lod1: Batch,
  sm: StreetMaterials,
  plazaMat: T.Material
): void {
  // Places pavées (niveau top 0.048, aligné aux trottoirs sans couper la chaussée)
  for (const pl of plazas) {
    lod0.box(pl.w, 0.048, pl.d, pl.x, 0.024, pl.z, plazaMat, 0, 0, true);
    lod1.box(pl.w, 0.048, pl.d, pl.x, 0.024, pl.z, plazaMat, 0, 0, true);
  }

  const hazardRed = material(0xc93b32, 0.1, 0.65);
  const hazardWhite = material(0xeaece8, 0.05, 0.72);
  const coneOrange = material(0xeb6c22, 0.08, 0.68);
  const bushGreen = material(0x3f7540, 0.05, 0.9);
  const bushLight = material(0x588f4c, 0.05, 0.88);
  const flowerWarm = material(0xe8a346, 0.05, 0.84);
  const flowerRose = material(0xde6f90, 0.05, 0.84);
  const terracotta = material(0xb85e3c, 0.05, 0.84);
  const soil = material(0x3b2c20, 0.04, 0.95);

  for (const p of props) {
    if (p.collisionOnly) continue;

    if (p.kind === 'fountain') {
      lod0.cylinder(2.65, 0.52, p.x, 0.28, p.z, sm.stone, 0, 0, 12);
      lod0.cylinder(2.25, 0.36, p.x, 0.44, p.z, sm.waterGlow, 0, 0, 12);
      lod0.cylinder(0.45, 1.85, p.x, 1.05, p.z, sm.stone, 0, 0, 10);
      lod0.cylinder(1.15, 0.22, p.x, 1.85, p.z, sm.stone, 0, 0, 12);
      lod0.cylinder(0.18, 1.35, p.x, 2.55, p.z, sm.waterGlow, 0, 0, 10);
      lod1.cylinder(2.5, 0.6, p.x, 0.3, p.z, sm.stone);
      continue;
    }

    if (p.kind === 'bench') {
      renderDetailedBench(lod0, p.x, p.z, p.w, p.rotY ?? 0, sm);
      continue;
    }

    if (p.kind === 'kiosk') {
      const body = material(p.color ?? 0x3b6e66, 0.22, 0.65);
      const awning = material(0xd99b43, 0.08, 0.78);
      lod0.box(p.w, p.h, p.d, p.x, p.h / 2, p.z, body);
      lod1.box(p.w, p.h, p.d, p.x, p.h / 2, p.z, body);
      lod0.box(p.w * 0.82, 0.95, 0.08, p.x, 1.45, p.z + p.d / 2 + 0.04, sm.carGlass);
      lod0.box(p.w + 0.45, 0.24, 0.85, p.x, p.h - 0.18, p.z + p.d / 2 + 0.32, awning, 0, 0, false, 0.18);
      lod0.box(p.w + 0.2, 0.18, p.d + 0.2, p.x, p.h + 0.08, p.z, sm.pole);
      continue;
    }

    if (p.kind === 'bus_stop') {
      const ry = p.rotY ?? 0;
      lod0.box(p.w, 0.12, p.d, p.x, 2.55, p.z, sm.pole, ry);
      lod0.box(p.w + 0.08, 0.08, 0.14, p.x, 2.6, p.z + p.d * 0.42, sm.chrome, ry);
      lod0.box(p.w - 0.2, 2.3, 0.06, p.x, 1.25, p.z - p.d * 0.38, sm.carGlass, ry);
      lod0.box(0.1, 2.5, 0.1, p.x - p.w * 0.45, 1.25, p.z - p.d * 0.38, sm.pole, ry);
      lod0.box(0.1, 2.5, 0.1, p.x + p.w * 0.45, 1.25, p.z - p.d * 0.38, sm.pole, ry);
      lod0.box(0.1, 2.5, 0.1, p.x, 1.25, p.z - p.d * 0.38, sm.pole, ry);
      lod0.box(p.w * 0.65, 0.08, 0.44, p.x, 0.48, p.z - p.d * 0.12, sm.wood, ry);
      lod0.box(0.12, 1.65, 1.0, p.x + p.w * 0.45, 1.25, p.z, sm.pole, ry);
      lod0.box(0.14, 1.38, 0.84, p.x + p.w * 0.45, 1.26, p.z, sm.headlight, ry);
      lod0.cylinder(0.2, 0.72, p.x - p.w * 0.56, 0.36, p.z - 0.2, sm.pole, 0, 0, 8);
      continue;
    }

    if (p.kind === 'bin') {
      lod0.cylinder(0.28, 0.85, p.x, 0.425, p.z, sm.pole, 0, 0, 8);
      lod0.cylinder(0.31, 0.1, p.x, 0.88, p.z, sm.chrome, 0, 0, 8);
      continue;
    }

    if (p.kind === 'planter') {
      // Bac paysager mouluré avec terreau, feuillage organique arrondi & grappes fleuries
      const bodyMat = Math.abs(Math.round(p.x + p.z)) % 2 === 0 ? sm.stone : terracotta;
      lod0.box(p.w, 0.46, p.d, p.x, 0.25, p.z, bodyMat);
      lod0.box(p.w + 0.1, 0.08, p.d + 0.1, p.x, 0.5, p.z, bodyMat);
      lod0.box(p.w - 0.16, 0.05, p.d - 0.16, p.x, 0.51, p.z, soil);
      const span = Math.max(0.2, p.w * 0.28);
      const r = Math.min(p.w, p.d) * 0.38;
      lod0.dome(r * 1.05, p.x - span, 0.52, p.z, bushGreen, 9, 0.85);
      lod0.dome(r * 1.15, p.x, 0.54, p.z, bushLight, 9, 0.92);
      lod0.dome(r * 1.0, p.x + span, 0.52, p.z, bushGreen, 9, 0.85);
      lod0.dome(r * 0.36, p.x - span * 0.5, 0.86, p.z + 0.12, flowerWarm, 7, 0.9);
      lod0.dome(r * 0.34, p.x + span * 0.6, 0.84, p.z - 0.1, flowerRose, 7, 0.9);
      continue;
    }

    if (p.kind === 'crate') {
      // Caisse logistique réaliste sur palette bois + nervures + sangles acier (plus de bloc uni)
      const crateMat = material(p.color ?? 0x7a6548, 0.12, 0.82);
      lod0.box(p.w + 0.14, 0.14, p.d + 0.14, p.x, 0.07, p.z, sm.wood);
      lod0.box(p.w, p.h - 0.18, p.d, p.x, 0.14 + (p.h - 0.18) / 2, p.z, crateMat);
      lod0.box(p.w + 0.08, 0.12, p.d + 0.08, p.x, p.h - 0.06, p.z, sm.pole);
      for (const sx of [-p.w * 0.3, p.w * 0.3]) {
        lod0.box(0.08, p.h - 0.12, p.d + 0.06, p.x + sx, p.h / 2, p.z, sm.pole);
      }
      continue;
    }

    if (p.kind === 'barrier') {
      // Glissière Jersey béton profilée + bande réfléchissante rouge/blanche + 2 cônes
      lod0.box(p.w, 0.34, p.d, p.x, 0.17, p.z, sm.stone);
      lod0.box(p.w, 0.58, p.d * 0.62, p.x, 0.62, p.z, sm.stone);
      lod0.box(p.w * 0.96, 0.16, p.d * 0.68, p.x, 0.78, p.z, hazardRed);
      for (let i = -2; i <= 2; i += 2) {
        lod0.box(0.45, 0.17, p.d * 0.7, p.x + i * (p.w * 0.18), 0.78, p.z, hazardWhite);
      }
      for (const side of [-1, 1]) {
        lod0.cone(0.22, 0.64, p.x + side * (p.w / 2 + 0.42), 0.32, p.z, coneOrange, 8);
      }
      continue;
    }

    if (p.kind === 'truck') {
      // Camion logistique réaliste : remorque nervurée + cabine vitrée + 6 roues rondes
      const trailerMat = material(p.color ?? 0x4b6472, 0.35, 0.56);
      const cabMat = sm.getCarPaint(0xd8dfe2);
      const trailerW = p.w * 0.72;
      const trailerX = p.x - p.w * 0.14;
      const cabX = p.x + p.w * 0.36;
      lod0.box(trailerW, p.h - 0.7, p.d, trailerX, 0.8 + (p.h - 0.7) / 2, p.z, trailerMat);
      lod1.box(trailerW, p.h - 0.7, p.d, trailerX, 0.8 + (p.h - 0.7) / 2, p.z, trailerMat);
      for (let r = -2; r <= 2; r++) {
        lod0.box(0.1, p.h - 0.76, p.d + 0.06, trailerX + r * (trailerW / 5), 0.8 + (p.h - 0.7) / 2, p.z, sm.pole);
      }
      // Cabine avant
      lod0.box(1.9, 1.85, p.d * 0.92, cabX, 1.48, p.z, cabMat);
      lod1.box(1.9, 1.85, p.d * 0.92, cabX, 1.48, p.z, cabMat);
      lod0.box(0.12, 0.78, p.d * 0.8, cabX + 0.95, 1.86, p.z, sm.carGlass);
      lod0.box(0.14, 0.38, p.d * 0.58, cabX + 0.96, 1.05, p.z, sm.pole);
      lod0.box(0.12, 0.16, 0.36, cabX + 0.97, 0.88, p.z - p.d * 0.32, sm.headlight);
      lod0.box(0.12, 0.16, 0.36, cabX + 0.97, 0.88, p.z + p.d * 0.32, sm.headlight);
      // 6 roues cylindriques orientées sur Z
      for (const wx of [-p.w * 0.36, -p.w * 0.12, p.w * 0.34]) {
        for (const wz of [-p.d * 0.46, p.d * 0.46]) {
          lod0.cylinder(0.45, 0.28, p.x + wx, 0.45, p.z + wz, sm.tire, Math.PI / 2, Math.PI / 2, 12);
          lod0.cylinder(0.24, 0.3, p.x + wx, 0.45, p.z + wz, sm.rim, Math.PI / 2, Math.PI / 2, 10);
        }
      }
      continue;
    }

    if (p.kind === 'hydrant') {
      const redMat = material(p.color ?? 0xc9352b, 0.38, 0.44);
      lod0.cylinder(0.22, 0.12, p.x, 0.06, p.z, sm.pole, 0, 0, 10);
      lod0.cylinder(0.14, 0.62, p.x, 0.4, p.z, redMat, 0, 0, 10);
      lod0.dome(0.15, p.x, 0.7, p.z, redMat, 8, 0.8);
      lod0.cylinder(0.055, 0.38, p.x, 0.52, p.z, sm.chrome, Math.PI / 2, 0, 8);
      lod0.cylinder(0.04, 0.09, p.x, 0.84, p.z, sm.chrome, 0, 0, 6);
      continue;
    }

    if (p.kind === 'sign') {
      const variant = Math.abs(Math.round(p.x * 3 + p.z * 5)) % 4;
      const ry = p.rotY ?? 0;
      lod0.cylinder(0.05, 2.3, p.x, 1.15, p.z, sm.chrome, 0, 0, 8);
      lod0.cylinder(0.14, 0.08, p.x, 0.04, p.z, sm.stone, 0, 0, 8);
      if (variant === 0) {
        // Panneau STOP octogonal rouge
        lod0.cylinder(0.32, 0.05, p.x, 2.28, p.z, hazardRed, Math.PI / 2, ry, 8);
        lod0.box(0.42, 0.1, 0.06, p.x, 2.28, p.z, hazardWhite, ry);
      } else if (variant === 1) {
        // Sens interdit circulaire rouge + barre blanche
        lod0.cylinder(0.3, 0.05, p.x, 2.28, p.z, hazardRed, Math.PI / 2, ry, 14);
        lod0.box(0.44, 0.11, 0.06, p.x, 2.28, p.z, hazardWhite, ry);
      } else if (variant === 2) {
        // Limitation vitesse (anneau rouge, centre blanc)
        lod0.cylinder(0.3, 0.05, p.x, 2.28, p.z, hazardRed, Math.PI / 2, ry, 14);
        lod0.cylinder(0.22, 0.06, p.x, 2.28, p.z, hazardWhite, Math.PI / 2, ry, 14);
        lod0.box(0.22, 0.09, 0.07, p.x, 2.28, p.z, sm.pole, ry);
      } else {
        // Passage piéton / direction bleu & blanc
        const panelMat = material(p.color ?? 0x2c6ca8, 0.22, 0.5);
        lod0.box(0.58, 0.58, 0.05, p.x, 2.28, p.z, panelMat, ry);
        lod0.box(0.42, 0.42, 0.058, p.x, 2.28, p.z, hazardWhite, ry, 0, false, Math.PI / 4);
      }
      lod1.cylinder(0.05, 2.3, p.x, 1.15, p.z, sm.pole, 0, 0, 6);
      continue;
    }

    if (p.kind === 'terrace') {
      const umbrellaMat = material(p.color ?? 0xc45e3e, 0.05, 0.85);
      lod0.cylinder(0.52, 0.05, p.x, 0.75, p.z, sm.wood, 0, 0, 12);
      lod0.cylinder(0.04, 0.74, p.x, 0.37, p.z, sm.pole, 0, 0, 8);
      lod0.cylinder(0.28, 0.04, p.x, 0.02, p.z, sm.pole, 0, 0, 10);
      // 2 chaises bistro latérales + parasol central déployé
      for (const sx of [-0.62, 0.62]) {
        lod0.box(0.42, 0.05, 0.42, p.x + sx, 0.45, p.z, sm.wood);
        lod0.box(0.06, 0.42, 0.42, p.x + sx * 1.32, 0.66, p.z, sm.pole);
        lod0.cylinder(0.025, 0.45, p.x + sx, 0.22, p.z, sm.pole, 0, 0, 6);
      }
      lod0.cylinder(0.03, 2.25, p.x, 1.15, p.z, sm.chrome, 0, 0, 8);
      lod0.cone(1.22, 0.48, p.x, 2.22, p.z, umbrellaMat, 8);
      lod1.cone(1.2, 0.5, p.x, 2.2, p.z, umbrellaMat, 6);
      continue;
    }

    if (p.kind === 'construction') {
      const skipMat = material(p.color ?? 0xd98e29, 0.35, 0.62);
      lod0.box(p.w, p.h * 0.62, p.d, p.x, p.h * 0.31, p.z, skipMat);
      lod1.box(p.w, p.h * 0.62, p.d, p.x, p.h * 0.31, p.z, skipMat);
      for (const side of [-1, 1]) {
        lod0.box(p.w + 0.08, 0.14, 0.12, p.x, p.h * 0.65, p.z + side * (p.d * 0.48), hazardRed);
        lod0.box(p.w * 0.35, 0.15, 0.13, p.x, p.h * 0.65, p.z + side * (p.d * 0.48), hazardWhite);
      }
      lod0.box(p.w * 0.72, p.h * 0.38, p.d * 0.68, p.x - p.w * 0.08, p.h * 0.76, p.z, sm.stone);
      lod0.cone(0.22, 0.64, p.x + p.w * 0.42, 0.32, p.z - p.d * 0.42, coneOrange, 8);
      continue;
    }

    if (p.kind === 'billboard_column') {
      const colMat = material(p.color ?? 0x2f4d43, 0.28, 0.56);
      const posterA = material(0xe6c15c, 0.08, 0.65);
      const posterB = material(0x52b8d4, 0.08, 0.65);
      lod0.cylinder(0.54, 0.34, p.x, 0.17, p.z, sm.pole, 0, 0, 12);
      lod0.cylinder(0.46, 2.25, p.x, 1.46, p.z, colMat, 0, 0, 12);
      lod0.cylinder(0.48, 1.45, p.x, 1.46, p.z, posterA, 0, 0, 12);
      lod0.cylinder(0.485, 0.55, p.x, 1.46, p.z, posterB, 0, 0, 12);
      lod0.cylinder(0.58, 0.18, p.x, 2.64, p.z, colMat, 0, 0, 12);
      lod0.dome(0.52, p.x, 2.72, p.z, colMat, 10, 0.9);
      lod0.cylinder(0.06, 0.32, p.x, 3.22, p.z, sm.chrome, 0, 0, 8);
      lod1.cylinder(0.48, 2.8, p.x, 1.4, p.z, colMat, 0, 0, 8);
      continue;
    }

    if (p.kind === 'bike_rack') {
      const frameMat = material(p.color ?? 0x3b8896, 0.35, 0.42);
      lod0.box(p.w, 0.08, p.d, p.x, 0.04, p.z, sm.stone);
      // Borne d'accueil à gauche + 3 arceaux + 2 vélos stylisés
      lod0.box(0.28, 1.28, 0.24, p.x - p.w * 0.44, 0.68, p.z, sm.pole);
      lod0.box(0.22, 0.28, 0.04, p.x - p.w * 0.44, 1.05, p.z + 0.13, sm.waterGlow);
      for (const ox of [-0.65, 0.25, 1.15]) {
        const ax = p.x + ox;
        lod0.cylinder(0.03, 0.72, ax - 0.24, 0.4, p.z, sm.chrome, 0, 0, 6);
        lod0.cylinder(0.03, 0.72, ax + 0.24, 0.4, p.z, sm.chrome, 0, 0, 6);
        lod0.box(0.52, 0.05, 0.05, ax, 0.76, p.z, sm.chrome);
        if (ox < 0.8) {
          // Vélo garé contre l'arceau
          lod0.cylinder(0.28, 0.06, ax, 0.32, p.z - 0.34, sm.tire, Math.PI / 2, 0, 10);
          lod0.cylinder(0.28, 0.06, ax, 0.32, p.z + 0.34, sm.tire, Math.PI / 2, 0, 10);
          lod0.box(0.06, 0.32, 0.64, ax, 0.54, p.z, frameMat);
          lod0.box(0.38, 0.04, 0.05, ax, 0.82, p.z + 0.24, sm.pole);
        }
      }
      continue;
    }

    if (p.kind === 'ev_charger') {
      const ledMat = glowMaterial(p.color ?? 0x38d9a9, 2.2);
      lod0.box(0.52, 0.1, 0.42, p.x, 0.05, p.z, sm.stone);
      lod0.box(0.42, 1.48, 0.28, p.x, 0.82, p.z, hazardWhite);
      lod0.box(0.44, 0.12, 0.3, p.x, 1.58, p.z, sm.pole);
      lod0.box(0.28, 0.24, 0.04, p.x, 1.2, p.z + 0.15, ledMat);
      lod0.box(0.06, 0.88, 0.04, p.x + 0.22, 0.85, p.z, sm.pole);
      continue;
    }

    if (p.kind === 'mailbox') {
      const boxMat = material(p.color ?? 0xe6b835, 0.25, 0.45);
      lod0.cylinder(0.07, 0.78, p.x, 0.39, p.z, sm.pole, 0, 0, 8);
      lod0.box(0.42, 0.56, 0.38, p.x, 1.02, p.z, boxMat);
      lod0.box(0.46, 0.08, 0.44, p.x, 1.32, p.z, sm.pole);
      lod0.box(0.28, 0.05, 0.04, p.x, 1.16, p.z + 0.2, sm.pole);
      continue;
    }

    if (p.kind === 'bollard') {
      lod0.cylinder(0.1, 0.86, p.x, 0.43, p.z, sm.pole, 0, 0, 8);
      lod0.cylinder(0.106, 0.12, p.x, 0.72, p.z, hazardWhite, 0, 0, 8);
      lod0.dome(0.1, p.x, 0.86, p.z, sm.chrome, 8, 0.8);
      continue;
    }

    const mat = material(p.color ?? 0x5c665f, p.kind === 'container' ? 0.42 : 0.14, 0.78);
    const edge = material(0x2d3536, 0.4, 0.65);
    lod0.box(p.w, p.h, p.d, p.x, p.h / 2, p.z, mat);
    lod1.box(p.w, p.h, p.d, p.x, p.h / 2, p.z, mat);
    if (p.kind === 'container') {
      lod0.box(p.w + 0.08, 0.14, p.d + 0.08, p.x, p.h - 0.08, p.z, edge);
      for (let r = -3; r <= 3; r++) {
        lod0.box(0.12, p.h * 0.86, p.d + 0.08, p.x + r * (p.w / 8), p.h / 2, p.z, edge);
      }
    }
  }
}

/**
 * Rend les 5 ronds-points majeurs (anneau giratoire, bordure pierre, pelouse fleurie,
 * arbustes, fontaine centrale étagée, monument thématique du quartier et spots de nuit).
 */
export function renderRoundabouts(
  roundabouts: readonly RoundaboutSpec[],
  lod0: Batch,
  lod1: Batch,
  sm: StreetMaterials
): void {
  if (!roundabouts.length) return;
  const asphaltRing = material(0x282d31, 0.05, 0.9);
  const lineWhite = material(0xeef2ee, 0.05, 0.65);
  const lawn = material(0x4b7f44, 0.04, 0.92);
  const shrubMat = material(0x366939, 0.04, 0.9);
  const flowerGold = material(0xe8b546, 0.04, 0.82);
  const flowerRose = material(0xdf6e8c, 0.04, 0.82);
  const obeliskMat = material(0x2b3438, 0.35, 0.45);
  const goldGlow = glowMaterial(0xf0c954, 1.5);
  const cyberGlow = glowMaterial(0x42f0dc, 2.2);
  const iceGlow = glowMaterial(0x9beeff, 2.0);
  const beaconRed = material(0xd13c32, 0.18, 0.55);
  const uplightGlow = glowMaterial(0xffe1a8, 2.6);

  for (const rb of roundabouts) {
    const r = rb.islandRadius;
    // Anneau asphalté giratoire affleurant sous les trottoirs (y = 0.008)
    lod0.cylinder(rb.outerRadius, 0.016, rb.x, 0.008, rb.z, asphaltRing, 0, 0, 24);
    lod1.cylinder(rb.outerRadius, 0.016, rb.x, 0.008, rb.z, asphaltRing, 0, 0, 14);

    // Double marquage circulaire discontinu blanc (2 voies concentriques : intérieure + voie spécialisée bus/véhicules)
    const markR1 = r + 1.15;
    const markR2 = r + (rb.outerRadius - r) * 0.56;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      lod0.box(0.18, 0.014, 1.05, rb.x + Math.cos(a) * markR1, 0.018, rb.z + Math.sin(a) * markR1, lineWhite, -a);
      lod0.box(0.16, 0.014, 1.15, rb.x + Math.cos(a) * markR2, 0.018, rb.z + Math.sin(a) * markR2, lineWhite, -a);
    }

    // Bordure pierre circulaire + terre-plein végétalisé
    lod0.cylinder(r, 0.26, rb.x, 0.13, rb.z, sm.stone, 0, 0, 20);
    lod1.cylinder(r, 0.26, rb.x, 0.13, rb.z, sm.stone, 0, 0, 12);
    lod0.cylinder(r - 0.24, 0.12, rb.x, 0.27, rb.z, lawn, 0, 0, 18);
    lod1.cylinder(r - 0.24, 0.12, rb.x, 0.27, rb.z, lawn, 0, 0, 10);

    // Massifs fleuris, 4 arbustes cardinaux et 4 spots au sol
    const floralR = Math.max(1.3, r - 0.58);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const sx = rb.x + Math.cos(a) * floralR;
      const sz = rb.z + Math.sin(a) * floralR;
      lod0.dome(0.44, sx, 0.32, sz, shrubMat, 8, 0.9);
      const fa = a + Math.PI / 4;
      const fx = rb.x + Math.cos(fa) * floralR;
      const fz = rb.z + Math.sin(fa) * floralR;
      lod0.dome(0.28, fx, 0.32, fz, k % 2 === 0 ? flowerGold : flowerRose, 7, 0.8);
      // Spot d'éclairage rasant
      lod0.cylinder(0.1, 0.08, rb.x + Math.cos(fa) * (r - 0.18), 0.29, rb.z + Math.sin(fa) * (r - 0.18), uplightGlow, 0, 0, 6);
    }

    // Bassin de fontaine central étagé
    if (rb.hasFountain) {
      const basinR = Math.min(r * 0.58, 1.78);
      lod0.cylinder(basinR, 0.42, rb.x, 0.44, rb.z, sm.stone, 0, 0, 16);
      lod0.cylinder(basinR - 0.18, 0.26, rb.x, 0.56, rb.z, sm.waterGlow, 0, 0, 14);
      lod0.cylinder(basinR * 0.45, 0.22, rb.x, 1.22, rb.z, sm.stone, 0, 0, 12);
      lod0.cylinder(basinR * 0.36, 0.12, rb.x, 1.32, rb.z, sm.waterGlow, 0, 0, 10);
    }

    // Monument central thématique par secteur
    switch (rb.monumentKind) {
      case 'obelisk':
        lod0.box(0.76, 1.2, 0.76, rb.x, 1.2, rb.z, sm.stone);
        lod0.box(0.56, 3.6, 0.56, rb.x, 3.4, rb.z, obeliskMat);
        lod0.box(0.62, 0.18, 0.62, rb.x, 3.6, rb.z, goldGlow);
        lod0.cone(0.4, 0.92, rb.x, 5.65, rb.z, goldGlow, 4);
        lod1.box(0.62, 4.8, 0.62, rb.x, 2.8, rb.z, obeliskMat);
        break;
      case 'tree_grove':
        lod0.cylinder(0.22, 2.2, rb.x, 1.7, rb.z, sm.wood, 0, 0, 8);
        lod0.dome(1.25, rb.x, 2.75, rb.z, shrubMat, 10, 0.9);
        lod0.dome(0.85, rb.x, 3.45, rb.z, lawn, 8, 0.9);
        lod0.dome(0.18, rb.x + 0.75, 2.65, rb.z, uplightGlow, 6, 1);
        lod0.dome(0.18, rb.x - 0.75, 2.65, rb.z, uplightGlow, 6, 1);
        lod1.dome(1.2, rb.x, 2.8, rb.z, shrubMat, 8, 0.9);
        break;
      case 'cyber_arch':
        lod0.box(0.24, 3.4, 0.24, rb.x - 0.85, 2.1, rb.z, obeliskMat);
        lod0.box(0.24, 3.4, 0.24, rb.x + 0.85, 2.1, rb.z, obeliskMat);
        lod0.box(1.94, 0.26, 0.26, rb.x, 3.85, rb.z, obeliskMat);
        lod0.box(1.7, 0.1, 0.1, rb.x, 3.65, rb.z, cyberGlow);
        lod0.box(0.1, 2.9, 0.1, rb.x - 0.68, 2.1, rb.z, cyberGlow);
        lod0.box(0.1, 2.9, 0.1, rb.x + 0.68, 2.1, rb.z, cyberGlow);
        lod1.box(1.9, 3.6, 0.3, rb.x, 2.2, rb.z, obeliskMat);
        break;
      case 'crystal_spire':
        lod0.cone(0.62, 3.8, rb.x, 2.95, rb.z, iceGlow, 6);
        lod0.cone(0.38, 2.2, rb.x + 0.45, 2.0, rb.z + 0.25, iceGlow, 6);
        lod0.cone(0.34, 1.9, rb.x - 0.42, 1.85, rb.z - 0.28, iceGlow, 6);
        lod1.cone(0.62, 3.8, rb.x, 2.95, rb.z, iceGlow, 6);
        break;
      case 'maritime_beacon':
        lod0.cylinder(0.46, 1.1, rb.x, 1.45, rb.z, lineWhite, 0, 0, 10);
        lod0.cylinder(0.4, 0.9, rb.x, 2.4, rb.z, beaconRed, 0, 0, 10);
        lod0.cylinder(0.35, 0.85, rb.x, 3.25, rb.z, lineWhite, 0, 0, 10);
        lod0.cylinder(0.3, 0.42, rb.x, 3.88, rb.z, uplightGlow, 0, 0, 10);
        lod0.cone(0.38, 0.48, rb.x, 4.32, rb.z, beaconRed, 10);
        lod1.cylinder(0.42, 3.4, rb.x, 2.4, rb.z, beaconRed, 0, 0, 8);
        break;
    }
  }
}
