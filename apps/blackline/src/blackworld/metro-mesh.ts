/**
 * ============================================================================
 * MODÈLE 3D HAUTE FIDÉLITÉ D'UNE RAME DE MÉTRO ARTICULÉE 4 CAISSES (31,2 M)
 * ============================================================================
 *
 * Construit une rame métropolitaine réaliste aux couleurs de sa ligne (`M1` Magenta,
 * `M2` Or, `M3` Émeraude) :
 *  - 5 bogies détaillés (20 roues acier au contact exact `y + RAIL_TOP_Y + WHEEL_RADIUS`) ;
 *  - 4 caisses articulées + 3 soufflets d'intercirculation ouverts ;
 *  - 12 doubles portes coulissantes vitrées (6 par côté) avec voyants LED d'état ;
 *  - Intérieur complet : banquettes longitudinales tissu motif HD, barres de maintien
 *    centrales, poignées suspendues oscillantes, plan thermomètre lumineux de ligne,
 *    éclairage plafond chaud ;
 *  - Double cabine conducteur 3D (pupitre, écran lumineux, manipulateur animé,
 *    phares LED puissants pour tunnels sombres, girouette LED frontale/latérale).
 */

import * as T from 'three';
import {
  METRO_FLOOR_Y,
  METRO_LINES,
  METRO_ROOF_Y,
  METRO_WIDTH,
  type MetroLineId,
} from './metro-layout.ts';
import {
  RAIL_TOP_Y,
  TRACK_GAUGE,
  TRAM_WHEEL_RADIUS,
} from './tram-layout.ts';
import type { MetroArticulation, TramPhysicsState } from './tram-physics.ts';
import { transitSurface } from './transit-surfaces.ts';

export interface MetroPassengerSlot {
  carIndex: 0 | 1 | 2 | 3;
  localX: number;
  localY: number;
  localZ: number;
  facingYaw: number;
  seated: boolean;
}

export interface MetroVisual {
  root: T.Group;
  cars: [T.Group, T.Group, T.Group, T.Group];
  wheels: T.Mesh[];
  doorsLeft: { leafA: T.Mesh; leafB: T.Mesh; baseZ: number }[];
  doorsRight: { leafA: T.Mesh; leafB: T.Mesh; baseZ: number }[];
  cabEyeLocal: [{ x: number; y: number; z: number }, { x: number; y: number; z: number }];
  passengerSlots: MetroPassengerSlot[];
  setDestinationText(text: string): void;
  updateVisual(
    art: MetroArticulation,
    state: TramPhysicsState,
    dt: number,
    showInterior: boolean,
    isPlayerDriving: boolean,
    activeEnd: 0 | 1
  ): void;
  dispose(): void;
}

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ownedTex: T.Texture[]
): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  ownedTex.push(tex);
  return tex;
}

export function buildMetroVisual(lineId: MetroLineId, unitCode: string): MetroVisual {
  const root = new T.Group();
  root.name = `metro-unit-${unitCode}`;
  const meta = METRO_LINES[lineId];
  const ownedGeos: T.BufferGeometry[] = [];
  const ownedMats: T.Material[] = [];
  const ownedTex: T.Texture[] = [];

  const geo = <G extends T.BufferGeometry>(g: G): G => {
    ownedGeos.push(g);
    return g;
  };
  const mat = <M extends T.Material>(m: M): M => {
    ownedMats.push(m);
    return m;
  };

  // Matériaux PBR métropolitains (carrosserie aluminium brossé + bandeau de ligne + tissus)
  const hullSilverMat = mat(
    new T.MeshStandardMaterial({ color: 0xe4eaee, metalness: 0.45, roughness: 0.28 })
  );
  const hullDarkMat = mat(
    new T.MeshStandardMaterial({ color: 0x1b2229, metalness: 0.42, roughness: 0.42 })
  );
  const lineAccentMat = mat(
    new T.MeshStandardMaterial({ color: meta.colorNum, metalness: 0.28, roughness: 0.32 })
  );
  const bogieDarkMat = mat(
    new T.MeshStandardMaterial({ color: 0x22282e, metalness: 0.65, roughness: 0.48 })
  );
  const wheelSteelMat = mat(
    new T.MeshStandardMaterial({ color: 0xb4c0ca, metalness: 0.9, roughness: 0.24 })
  );
  const chromeMat = mat(
    new T.MeshStandardMaterial({ color: 0xcfd8df, metalness: 0.85, roughness: 0.2 })
  );
  const rubberMap = transitSurface('rubber', ownedTex);
  const floorMat = mat(
    new T.MeshStandardMaterial({
      color: 0x454d54,
      ...(rubberMap ? { map: rubberMap } : {}),
      roughness: 0.86,
      metalness: 0.05,
    })
  );
  const fabricMap = transitSurface('fabric', ownedTex);
  const seatMat = mat(
    new T.MeshStandardMaterial({
      color: meta.colorNum,
      ...(fabricMap ? { map: fabricMap } : {}),
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  const glassMat = mat(
    new T.MeshPhysicalMaterial({
      color: 0x9cd2e8,
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1,
      depthWrite: false,
    })
  );
  const interiorLightMat = mat(
    new T.MeshStandardMaterial({
      color: 0xfff8e8,
      emissive: 0xffecc4,
      emissiveIntensity: 2.1,
      roughness: 0.25,
    })
  );
  const frontHeadMat = mat(
    new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe6f7ff, emissiveIntensity: 4.2, roughness: 0.15 })
  );
  const frontTailMat = mat(
    new T.MeshStandardMaterial({ color: 0x551111, emissive: 0xff2222, emissiveIntensity: 0.2, roughness: 0.25 })
  );
  const rearHeadMat = mat(
    new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe6f7ff, emissiveIntensity: 0.2, roughness: 0.15 })
  );
  const rearTailMat = mat(
    new T.MeshStandardMaterial({ color: 0x551111, emissive: 0xff2222, emissiveIntensity: 3.2, roughness: 0.25 })
  );
  const doorLedMat = mat(
    new T.MeshStandardMaterial({ color: 0x3ef095, emissive: 0x2de084, emissiveIntensity: 0.2 })
  );
  const dashScreenMat = mat(
    new T.MeshStandardMaterial({ color: 0x9cf0ff, emissive: 0x38cfff, emissiveIntensity: 1.5 })
  );

  // Girouette LED dynamique (Canvas)
  let destCanvas: HTMLCanvasElement | null = null;
  let destCtx: CanvasRenderingContext2D | null = null;
  let destTex: T.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    destCanvas = document.createElement('canvas');
    destCanvas.width = 256;
    destCanvas.height = 48;
    destCtx = destCanvas.getContext('2d');
    if (destCtx) {
      destTex = new T.CanvasTexture(destCanvas);
      destTex.colorSpace = T.SRGBColorSpace;
      ownedTex.push(destTex);
    }
  }
  const destLedMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(destTex ? { map: destTex, emissiveMap: destTex } : {}),
      emissive: 0xffffff,
      emissiveIntensity: 1.25,
      roughness: 0.25,
    })
  );

  const setDestinationText = (text: string) => {
    if (!destCtx || !destCanvas || !destTex) return;
    const w = destCanvas.width;
    const h = destCanvas.height;
    destCtx.fillStyle = '#0a0f14';
    destCtx.fillRect(0, 0, w, h);
    destCtx.fillStyle = meta.colorHex;
    destCtx.fillRect(0, 0, 56, h);
    destCtx.fillStyle = '#ffffff';
    destCtx.font = 'bold 26px sans-serif';
    destCtx.textAlign = 'center';
    destCtx.textBaseline = 'middle';
    destCtx.fillText(lineId, 28, h / 2 + 1);
    destCtx.textAlign = 'left';
    destCtx.fillStyle = '#ffd166';
    destCtx.font = 'bold 18px monospace';
    destCtx.fillText(text.toUpperCase().slice(0, 16), 66, h / 2 + 1);
    destTex.needsUpdate = true;
  };
  setDestinationText(meta.outboundLabel);

  // Plan thermomètre intérieur lumineux
  const routeMapTex = makeCanvasTex(
    256,
    48,
    (ctx, w, h) => {
      ctx.fillStyle = '#11181f';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = meta.colorHex;
      ctx.fillRect(14, h / 2 - 3, w - 28, 6);
      for (let i = 0; i < 6; i++) {
        const cx = 24 + (i * (w - 48)) / 5;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx, h / 2, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#e5eef2';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(`BLACKOWL MÉTRO · ${meta.shortName}`, 14, 13);
    },
    ownedTex
  );
  const routeMapMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(routeMapTex ? { map: routeMapTex, emissiveMap: routeMapTex } : {}),
      emissive: 0xffffff,
      emissiveIntensity: 0.75,
    })
  );

  const addBox = (
    parent: T.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: T.Material,
    rx = 0,
    ry = 0
  ) => {
    const mesh = new T.Mesh(geo(new T.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    if (rx) mesh.rotation.x = rx;
    if (ry) mesh.rotation.y = ry;
    parent.add(mesh);
    return mesh;
  };

  // ── 1. 5 BOGIES & 20 ROUES FERROVIAIRES POSÉES EXACTEMENT SUR LE RAIL ──
  const wheels: T.Mesh[] = [];
  const bogies: T.Group[] = [];
  const wheelGeo = geo(new T.CylinderGeometry(TRAM_WHEEL_RADIUS, TRAM_WHEEL_RADIUS, 0.12, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  const axleGeo = geo(new T.CylinderGeometry(0.055, 0.055, TRACK_GAUGE + 0.16, 8));
  axleGeo.rotateZ(Math.PI / 2);
  const halfGauge = TRACK_GAUGE * 0.5;
  const wheelY = RAIL_TOP_Y + TRAM_WHEEL_RADIUS;

  const springGeo = geo(new T.CylinderGeometry(0.08, 0.08, 0.24, 8));
  const brakeDiscGeo = geo(new T.CylinderGeometry(TRAM_WHEEL_RADIUS * 0.62, TRAM_WHEEL_RADIUS * 0.62, 0.14, 10));
  brakeDiscGeo.rotateZ(Math.PI / 2);
  const safetyYellowMat = mat(
    new T.MeshStandardMaterial({ color: 0xf5c842, roughness: 0.45, metalness: 0.12 })
  );

  for (let b = 0; b < 5; b++) {
    const bg = new T.Group();
    // Châssis de bogie avec longerons latéraux, carter moteur central et ressorts de suspension primaires
    addBox(bg, TRACK_GAUGE + 0.34, 0.2, 1.95, 0, wheelY + 0.12, 0, bogieDarkMat);
    addBox(bg, TRACK_GAUGE * 0.72, 0.28, 0.72, 0, wheelY + 0.02, 0, hullDarkMat);
    for (const sx of [-1, 1] as const) {
      addBox(bg, 0.12, 0.24, 2.08, sx * (halfGauge + 0.16), wheelY + 0.06, 0, bogieDarkMat);
      for (const sz of [-0.68, 0, 0.68] as const) {
        const spr = new T.Mesh(springGeo, chromeMat);
        spr.position.set(sx * (halfGauge + 0.14), wheelY + 0.24, sz);
        bg.add(spr);
      }
    }
    for (const az of [-0.68, 0.68] as const) {
      const axle = new T.Mesh(axleGeo, bogieDarkMat);
      axle.position.set(0, wheelY, az);
      bg.add(axle);
      for (const sx of [-1, 1] as const) {
        const wMesh = new T.Mesh(wheelGeo, wheelSteelMat);
        wMesh.position.set(sx * halfGauge, wheelY, az);
        bg.add(wMesh);
        const disc = new T.Mesh(brakeDiscGeo, bogieDarkMat);
        disc.position.set(sx * (halfGauge - 0.14), wheelY, az);
        bg.add(disc);
        wheels.push(wMesh);
      }
    }
    bogies.push(bg);
    root.add(bg);
  }

  // ── 2. 4 CAISSES ARTICULÉES + 12 PORTES + INTÉRIEUR + 2 CABINES ──
  const W = METRO_WIDTH;
  const halfW = W * 0.5;
  const floorY = METRO_FLOOR_Y;
  const roofY = METRO_ROOF_Y;
  const bodyH = roofY - floorY;
  const carLen = 7.45;
  const cars: T.Group[] = [];
  const doorsLeft: MetroVisual['doorsLeft'] = [];
  const doorsRight: MetroVisual['doorsRight'] = [];
  const interiorGroups: T.Group[] = [];
  const levers: T.Group[] = [];
  const straps: T.Group[] = [];
  const npcDrivers: T.Group[] = [];
  const passengerSlots: MetroPassengerSlot[] = [];

  for (let ci = 0; ci < 4; ci++) {
    const cg = new T.Group();
    const isEnd = ci === 0 || ci === 3;
    const endSign: 1 | -1 = ci === 0 ? 1 : -1;

    // Plancher + sous-châssis technique + jupes latérales + toiture profilée + 2 blocs HVAC détaillés
    addBox(cg, W, 0.14, carLen, 0, floorY - 0.04, 0, floorMat);
    addBox(cg, W - 0.16, 0.42, carLen - 0.5, 0, floorY - 0.34, 0, hullDarkMat);
    addBox(cg, W - 0.08, 0.18, carLen, 0, roofY, 0, hullSilverMat);
    addBox(cg, W - 0.36, 0.12, carLen - 0.25, 0, roofY + 0.12, 0, hullSilverMat);
    // Double bloc climatisation HVAC en toiture avec grilles d'aération + carénages haute tension
    for (const hz of [-1.75, 1.75]) {
      addBox(cg, W * 0.58, 0.26, 2.05, 0, roofY + 0.22, hz, hullDarkMat);
      addBox(cg, W * 0.5, 0.05, 1.85, 0, roofY + 0.36, hz, chromeMat);
      for (const gv of [-0.55, 0, 0.55]) {
        addBox(cg, W * 0.6, 0.12, 0.28, 0, roofY + 0.22, hz + gv, bogieDarkMat);
      }
    }
    // Bandeau lumineux plafond intérieur
    addBox(cg, 0.46, 0.05, carLen - 1.0, 0, roofY - 0.14, 0, interiorLightMat);

    // Flancs bas bicolores + bande de couleur ligne M1/M2/M3 + montants de baies + marchepieds
    for (const side of [-1, 1] as const) {
      const sx = side * (halfW - 0.04);
      addBox(cg, 0.08, 0.72, carLen, sx, floorY + 0.36, 0, hullSilverMat);
      addBox(cg, 0.09, 0.24, carLen, sx, floorY + 0.78, 0, lineAccentMat);
      addBox(cg, 0.095, 0.045, carLen, sx, floorY + 0.06, 0, safetyYellowMat);
      addBox(cg, 0.08, 0.34, carLen, sx, roofY - 0.22, 0, hullDarkMat);
      // Baies vitrées continues entre les portes + montants verticaux noirs
      addBox(cg, 0.05, bodyH - 1.24, carLen - 0.3, sx, floorY + 1.54, 0, glassMat);
      for (const mz of [-3.4, -1.1, 1.1, 3.4]) {
        addBox(cg, 0.075, bodyH - 1.18, 0.12, sx, floorY + 1.54, mz, hullDarkMat);
      }
    }

    // 3 blocs de portes coulissantes vitrées par caisse et par côté (avec vitre + joint caoutchouc + seuil jaune)
    const doorZs = isEnd ? [-1.5, 1.0] : [-2.2, 0, 2.2];
    for (const dz of doorZs) {
      for (const side of [-1, 1] as const) {
        const sx = side * (halfW + 0.015);
        const leafA = addBox(cg, 0.05, 1.98, 0.62, sx, floorY + 1.02, dz + 0.32, hullSilverMat);
        const leafB = addBox(cg, 0.05, 1.98, 0.62, sx, floorY + 1.02, dz - 0.32, hullSilverMat);
        // Vitre supérieure intégrée sur chaque vantail + joint central noir
        addBox(leafA as unknown as T.Group, 0.062, 1.08, 0.44, 0, 0.24, 0, glassMat);
        addBox(leafB as unknown as T.Group, 0.062, 1.08, 0.44, 0, 0.24, 0, glassMat);
        addBox(leafA as unknown as T.Group, 0.064, 1.96, 0.04, 0, 0, -0.3, hullDarkMat);
        addBox(leafB as unknown as T.Group, 0.064, 1.96, 0.04, 0, 0, 0.3, hullDarkMat);
        addBox(cg, 0.07, 0.08, 0.44, sx, roofY - 0.36, dz, doorLedMat);
        addBox(cg, 0.14, 0.05, 1.32, side * (halfW + 0.05), floorY - 0.06, dz, safetyYellowMat);
        if (side > 0) doorsLeft.push({ leafA, leafB, baseZ: dz });
        else doorsRight.push({ leafA, leafB, baseZ: dz });
      }
    }

    // Intérieur détaillé (banquettes longitudinales, barres chromées, poignées oscillantes, plans thermomètres)
    const ig = new T.Group();
    const benchSpan = isEnd ? 2.2 : 3.2;
    const benchZ = isEnd ? -endSign * 0.85 : 0;
    for (const side of [-1, 1] as const) {
      addBox(ig, 0.44, 0.09, benchSpan, side * (halfW - 0.32), floorY + 0.46, benchZ, seatMat);
      addBox(ig, 0.08, 0.46, benchSpan, side * (halfW - 0.12), floorY + 0.72, benchZ, seatMat);
      const mapM = new T.Mesh(geo(new T.PlaneGeometry(1.5, 0.28)), routeMapMat);
      mapM.position.set(side * (halfW - 0.09), roofY - 0.42, benchZ);
      mapM.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      ig.add(mapM);
      // Slots passagers assis
      for (const sOff of [-0.65, 0.65]) {
        passengerSlots.push({
          carIndex: ci as 0 | 1 | 2 | 3,
          localX: side * (halfW - 0.42),
          localY: floorY,
          localZ: benchZ + sOff,
          facingYaw: side > 0 ? -Math.PI / 2 : Math.PI / 2,
          seated: true,
        });
      }
    }
    // Barres de maintien verticales centrales + rail plafond + 4 poignées suspendues
    for (const pz of [-1.4, 1.4]) {
      const pole = new T.Mesh(geo(new T.CylinderGeometry(0.024, 0.024, bodyH - 0.25, 8)), chromeMat);
      pole.position.set(0, floorY + (bodyH - 0.25) * 0.5, pz);
      ig.add(pole);
    }
    for (const sz of [-1.8, -0.6, 0.6, 1.8]) {
      const stGrp = new T.Group();
      stGrp.position.set(0, roofY - 0.28, sz);
      addBox(stGrp, 0.03, 0.28, 0.03, 0, -0.14, 0, hullDarkMat);
      addBox(stGrp, 0.14, 0.04, 0.04, 0, -0.28, 0, lineAccentMat);
      ig.add(stGrp);
      straps.push(stGrp);
    }
    cg.add(ig);
    interiorGroups.push(ig);

    // Cabine conducteur profilée sur caisses d'extrémité (0 = avant, 3 = arrière)
    if (isEnd) {
      const noseZ = endSign * (carLen * 0.5);
      addBox(cg, W - 0.06, 0.96, 0.48, 0, floorY + 0.52, noseZ - endSign * 0.14, hullDarkMat, endSign * 0.1);
      addBox(cg, W - 0.14, 0.26, 0.24, 0, floorY + 0.94, noseZ + endSign * 0.05, lineAccentMat);
      // Jupe basse anti-obstacle + attelage automatique Scharfenberg
      addBox(cg, W - 0.18, 0.36, 0.26, 0, floorY - 0.22, noseZ + endSign * 0.04, bogieDarkMat, endSign * 0.16);
      addBox(cg, 0.32, 0.24, 0.46, 0, floorY - 0.18, noseZ + endSign * 0.28, chromeMat);
      addBox(cg, 0.42, 0.18, 0.12, 0, floorY - 0.18, noseZ + endSign * 0.5, bogieDarkMat);
      // Pare-brise panoramique encadré + double essuie-glace + rétroviseurs latéraux de quai
      addBox(cg, W - 0.24, 1.48, 0.06, 0, floorY + 1.66, noseZ - endSign * 0.08, glassMat, -endSign * 0.16);
      for (const sx of [-halfW + 0.08, halfW - 0.08]) {
        addBox(cg, 0.12, 1.52, 0.12, sx, floorY + 1.66, noseZ - endSign * 0.08, hullDarkMat, -endSign * 0.16);
      }
      for (const wx of [-0.42, 0.42]) {
        addBox(cg, 0.035, 0.72, 0.035, wx, floorY + 1.42, noseZ + endSign * 0.02, bogieDarkMat, -endSign * 0.16, 0.28);
      }
      for (const side of [-1, 1] as const) {
        addBox(cg, 0.14, 0.28, 0.08, side * (halfW + 0.12), floorY + 1.72, noseZ - endSign * 0.42, hullDarkMat);
        addBox(cg, 0.16, 0.04, 0.04, side * (halfW + 0.06), floorY + 1.84, noseZ - endSign * 0.42, chromeMat);
      }
      addBox(cg, W - 0.1, 0.36, 0.34, 0, roofY - 0.2, noseZ - endSign * 0.24, hullDarkMat);
      const girouette = new T.Mesh(geo(new T.PlaneGeometry(1.75, 0.32)), destLedMat);
      girouette.position.set(0, roofY - 0.2, noseZ - endSign * 0.04);
      girouette.rotation.y = endSign > 0 ? 0 : Math.PI;
      cg.add(girouette);

      // Phares LED puissants multi-optiques pour tunnels + signature lumineuse + feux rouges
      const hMat = ci === 0 ? frontHeadMat : rearHeadMat;
      const tMat = ci === 0 ? frontTailMat : rearTailMat;
      for (const sx of [-0.76, 0.76] as const) {
        addBox(cg, 0.42, 0.22, 0.1, sx, floorY + 0.56, noseZ + endSign * 0.05, bogieDarkMat);
        addBox(cg, 0.34, 0.14, 0.08, sx, floorY + 0.54, noseZ + endSign * 0.08, hMat);
        addBox(cg, 0.22, 0.1, 0.08, sx * 1.25, floorY + 0.74, noseZ + endSign * 0.06, tMat);
      }
      addBox(cg, 0.28, 0.1, 0.08, 0, roofY - 0.04, noseZ - endSign * 0.06, hMat);

      // Pupitre de conduite 3D + écran + manipulateur animé
      const dashZ = noseZ - endSign * 0.74;
      addBox(cg, W - 0.36, 0.78, 0.58, 0, floorY + 0.42, dashZ, hullDarkMat);
      const scr = new T.Mesh(geo(new T.PlaneGeometry(0.56, 0.26)), dashScreenMat);
      scr.position.set(0, floorY + 0.92, dashZ - endSign * 0.16);
      scr.rotation.set(-endSign * 0.42, endSign > 0 ? Math.PI : 0, 0);
      cg.add(scr);
      const lever = new T.Group();
      lever.position.set(endSign * 0.56, floorY + 0.86, dashZ - endSign * 0.14);
      addBox(lever, 0.04, 0.24, 0.04, 0, 0.12, 0, chromeMat);
      addBox(lever, 0.18, 0.055, 0.06, 0, 0.24, 0, lineAccentMat);
      cg.add(lever);
      levers.push(lever);

      // Conducteur PNJ (masqué en vue conducteur joueur)
      const drv = new T.Group();
      drv.position.set(0, floorY + 0.54, noseZ - endSign * 1.42);
      addBox(drv, 0.42, 0.54, 0.24, 0, 0.34, 0, hullDarkMat);
      const head = new T.Mesh(geo(new T.SphereGeometry(0.13, 8, 6)), mat(new T.MeshStandardMaterial({ color: 0xd8b194 })));
      head.position.set(0, 0.74, 0);
      drv.add(head);
      cg.add(drv);
      npcDrivers.push(drv);
    }

    cars.push(cg);
    root.add(cg);
  }

  // ── 3. 3 SOUFFLETS D'INTERCIRCULATION À PLIS ACCORDÉON ──
  const joints: T.Group[] = [];
  for (let j = 0; j < 3; j++) {
    const jg = new T.Group();
    addBox(jg, W - 0.24, bodyH - 0.18, 0.65, 0, floorY + bodyH * 0.5, 0, hullDarkMat);
    for (const rz of [-0.22, 0, 0.22]) {
      addBox(jg, W - 0.18, bodyH - 0.14, 0.08, 0, floorY + bodyH * 0.5, rz, bogieDarkMat);
    }
    joints.push(jg);
    root.add(jg);
  }

  const cabEyeLocal: MetroVisual['cabEyeLocal'] = [
    { x: 0, y: floorY + 1.56, z: carLen * 0.5 - 1.38 },
    { x: 0, y: floorY + 1.56, z: -(carLen * 0.5 - 1.38) },
  ];

  let wheelRot = 0;

  const updateVisual: MetroVisual['updateVisual'] = (art, state, dt, showInterior, isPlayerDriving, activeEnd) => {
    for (let i = 0; i < 5; i++) {
      const b = art.bogies[i];
      bogies[i].position.set(b.x, b.y, b.z);
      bogies[i].rotation.order = 'YXZ';
      bogies[i].rotation.set(-b.pitch, b.yaw, 0);
    }
    for (let i = 0; i < 4; i++) {
      const c = art.cars[i];
      cars[i].position.set(c.x, c.y, c.z);
      cars[i].rotation.order = 'YXZ';
      cars[i].rotation.set(-c.pitch, c.yaw, 0);
    }
    for (let i = 0; i < 3; i++) {
      const j = art.joints[i];
      joints[i].position.set(j.x, j.y, j.z);
      joints[i].rotation.order = 'YXZ';
      joints[i].rotation.set(-j.pitch, j.yaw, 0);
    }

    wheelRot += (state.speed * dt) / TRAM_WHEEL_RADIUS;
    for (const w of wheels) w.rotation.x = wheelRot;

    for (const d of doorsLeft) {
      const slide = state.doorsLeft * 0.56;
      d.leafA.position.z = d.baseZ + 0.32 + slide;
      d.leafB.position.z = d.baseZ - 0.32 - slide;
    }
    for (const d of doorsRight) {
      const slide = state.doorsRight * 0.56;
      d.leafA.position.z = d.baseZ + 0.32 + slide;
      d.leafB.position.z = d.baseZ - 0.32 - slide;
    }

    doorLedMat.emissiveIntensity = state.doorsLeft > 0.04 || state.doorsRight > 0.04 ? 2.8 : 0.18;
    const headI = state.headlights ? 4.6 : 0.2;
    frontHeadMat.emissiveIntensity = activeEnd === 0 ? headI : 0.15;
    frontTailMat.emissiveIntensity = activeEnd === 0 ? 0.15 : 3.2;
    rearHeadMat.emissiveIntensity = activeEnd === 1 ? headI : 0.15;
    rearTailMat.emissiveIntensity = activeEnd === 1 ? 0.15 : 3.2;

    for (const ig of interiorGroups) ig.visible = showInterior;
    if (showInterior) {
      for (const s of straps) s.rotation.x = state.strapSwing;
      const lp = (state.notch / 5) * 0.5;
      if (levers[0]) levers[0].rotation.x = lp;
      if (levers[1]) levers[1].rotation.x = -lp;
    }
    if (npcDrivers[0]) npcDrivers[0].visible = !(isPlayerDriving && activeEnd === 0);
    if (npcDrivers[1]) npcDrivers[1].visible = !(isPlayerDriving && activeEnd === 1);
  };

  return {
    root,
    cars: cars as [T.Group, T.Group, T.Group, T.Group],
    wheels,
    doorsLeft,
    doorsRight,
    cabEyeLocal,
    passengerSlots,
    setDestinationText,
    updateVisual,
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTex) t.dispose();
    },
  };
}
