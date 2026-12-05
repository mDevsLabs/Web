/**
 * ============================================================================
 * MODÈLE 3D ULTRA-DÉTAILLÉ DU BUS URBAIN STANDARD 12 M (GRAPHISMES HAUTE QUALITÉ)
 * ============================================================================
 *
 * Bus urbain européen moderne à plancher bas (11,8 m × 2,52 m × 3,12 m) :
 *  - Extérieur PBR soigné : face avant profilée panoramique, module clim/batteries
 *    de toit, livrée bicolore métallisée B1 (Bleu) / B2 (Vert), 4 roues détaillées
 *    (dont 2 avant directrices), 2 doubles portes vitrées louvoyantes animées +
 *    rampe PMR jaune déployable, feux LED/stop/clignotants/recul/gabarit,
 *    3 girouettes LED dynamiques, grands rétroviseurs et essuie-glaces animés ;
 *  - Intérieur complet visible à travers les baies vitrées : plancher antidérapant,
 *    emplacement PMR bleu, 24 sièges motif tissu Canvas HD (+ 4 prioritaires),
 *    barres de maintien jaunes, 10 sangles suspendues oscillantes, boutons d'arrêt,
 *    4 affiches HD + plan thermomètre de ligne, écran passagers, 2 valideurs NFC
 *    lumineux et bandeaux LED plafond ;
 *  - Poste conducteur 3D (vue 1P) : volant 3 branches animé en temps réel,
 *    combiné d'instruments numérique, voyants lumineux, boutons colorés, boîtier
 *    billettique, cloison vitrée, pare-soleil, rétroviseur intérieur et chauffeur PNJ.
 */

import * as T from 'three';
import {
  BUS_FLOOR_Y,
  BUS_HEIGHT,
  BUS_KNEEL_DROP,
  BUS_LENGTH,
  BUS_LINES,
  BUS_WHEELBASE,
  BUS_WHEEL_RADIUS,
  BUS_WIDTH,
  type BusLineId,
} from './bus-layout.ts';
import type { BusPhysicsState } from './bus-physics.ts';
import { transitSurface, transitTexturePool } from './transit-surfaces.ts';
import { buildDetailedVehicleDriverMesh } from './vehicle-occupant-mesh.ts';

export interface BusPassengerSlot {
  localX: number;
  localY: number;
  localZ: number;
  facingYaw: number;
  seated: boolean;
}

export interface BusVisual {
  root: T.Group;
  bodyGroup: T.Group;
  wheels: T.Object3D[];
  frontWheels: T.Object3D[];
  steeringWheel: T.Group;
  frontDoor: { leafA: T.Mesh; leafB: T.Mesh; baseZ: number };
  rearDoor: { leafA: T.Mesh; leafB: T.Mesh; baseZ: number };
  pmrRamp: T.Mesh;
  headlightMat: T.MeshStandardMaterial;
  taillightMat: T.MeshStandardMaterial;
  brakeMat: T.MeshStandardMaterial;
  reverseMat: T.MeshStandardMaterial;
  blinkerLeftMat: T.MeshStandardMaterial;
  blinkerRightMat: T.MeshStandardMaterial;
  interiorLightMat: T.MeshStandardMaterial;
  dashDoorMat: T.MeshStandardMaterial;
  dashKneelMat: T.MeshStandardMaterial;
  dashBrakeMat: T.MeshStandardMaterial;
  dashOverMat: T.MeshStandardMaterial;
  straps: T.Group[];
  wipers: T.Group[];
  interiorDetail: T.Group;
  npcDriver: T.Group;
  passengerSlots: BusPassengerSlot[];
  cabEyeLocal: { x: number; y: number; z: number };
  setDestinationText: (dest: string) => void;
  updateVisual: (
    state: BusPhysicsState,
    dt: number,
    eveningFactor: number,
    showInterior: boolean,
    isPlayerDriving: boolean,
    blinkOn: boolean
  ) => void;
  dispose: () => void;
}

function makeCanvas(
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

function buildBusTextures(lineId: BusLineId, ownedTex: T.Texture[]) {
  const meta = BUS_LINES[lineId];
  // Tissu moquette/siège motif transport urbain européen
  const seatFabric = makeCanvas(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = lineId === 'B1' ? '#1c3b63' : '#184a3d';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = lineId === 'B1' ? '#3d82d6' : '#35c488';
      for (let y = 8; y < h; y += 20) {
        for (let x = (y % 40 === 8 ? 6 : 16); x < w; x += 24) {
          ctx.fillRect(x, y, 8, 5);
        }
      }
      ctx.fillStyle = '#ffd166aa';
      for (let y = 16; y < h; y += 32) {
        for (let x = 12; x < w; x += 32) {
          ctx.fillRect(x, y, 4, 4);
        }
      }
    },
    ownedTex
  );

  // Plan thermomètre de la ligne B1 ou B2 affiché dans le bus
  const stopsList =
    lineId === 'B1'
      ? ['G. NORD', 'BORÉAL', 'OWL N', 'OWL S', 'PORT S', 'G. SE', 'PHARE', 'APEX E']
      : ['G. NORD', 'SYLVA', 'CÈDRES', 'BRAISE', 'VILLA', 'APEX S', 'DOCKS', 'G. SE'];
  const routeMap = makeCanvas(
    512,
    96,
    (ctx, w, h) => {
      ctx.fillStyle = '#f4f7fa';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = meta.colorHex;
      ctx.fillRect(0, 0, 56, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lineId, 28, 58);

      ctx.strokeStyle = meta.colorHex;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(78, 44);
      ctx.lineTo(w - 24, 44);
      ctx.stroke();

      stopsList.forEach((lbl, idx) => {
        const x = 78 + (idx / (stopsList.length - 1)) * (w - 104);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, 44, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = meta.colorHex;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#18242e';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(lbl, x, idx % 2 === 0 ? 25 : 74);
      });
    },
    ownedTex
  );

  // Combiné numérique tableau de bord conducteur
  const dashScreen = makeCanvas(
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#081016';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = meta.colorHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      // Compteur analogique stylisé
      ctx.strokeStyle = '#38d9a9';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(70, 68, 38, Math.PI * 0.75, Math.PI * 2.05);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('KM/H', 70, 76);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7ed3fc';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`BUS ${lineId} · HYBRID`, 122, 34);
      ctx.fillStyle = '#9bf7c9';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('AIR : 8.5 BAR', 122, 60);
      ctx.fillText('BATT : 94 %', 122, 82);
      ctx.fillStyle = '#ffd166';
      ctx.fillText('BOÎTE : D', 122, 104);
    },
    ownedTex
  );

  // 2 affiches intérieures HD
  const posterSpecs = [
    { bg: '#132a42', acc: meta.colorHex, t1: 'CORRESPONDANCES', t2: 'TRAM T1 · BUS B1 & B2' },
    { bg: '#1b382e', acc: '#ffd166', t1: 'CONFORT À BORD', t2: 'VALIDEZ · CÉDEZ LES PLACES PMR' },
  ];
  const posters = posterSpecs.map((p) =>
    makeCanvas(
      256,
      144,
      (ctx, w, h) => {
        ctx.fillStyle = p.bg;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = p.acc;
        ctx.fillRect(0, 0, w, 14);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText(p.t1, 16, 62);
        ctx.fillStyle = '#d8eaf5';
        ctx.font = 'bold 13px monospace';
        ctx.fillText(p.t2, 16, 100);
      },
      ownedTex
    )
  );

  return { seatFabric, routeMap, dashScreen, posters, rubber: transitSurface('rubber', ownedTex) };
}

const acquireBusTextures = transitTexturePool(buildBusTextures);

export function buildBusVisual(lineId: BusLineId, unitCode: string): BusVisual {
  const root = new T.Group();
  root.name = `bus-${unitCode}`;
  const bodyGroup = new T.Group();
  root.add(bodyGroup);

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

  const meta = BUS_LINES[lineId];
  const sharedTextures = acquireBusTextures(lineId);
  const tex = sharedTextures.value;

  // Palette PBR haute qualité
  const bodyWhiteMat = mat(new T.MeshStandardMaterial({ color: 0xf1f5f8, roughness: 0.22, metalness: 0.16 }));
  const liveryMat = mat(new T.MeshStandardMaterial({ color: meta.colorNum, roughness: 0.28, metalness: 0.22 }));
  const darkTrimMat = mat(new T.MeshStandardMaterial({ color: 0x1e252c, roughness: 0.45, metalness: 0.45 }));
  const roofPodMat = mat(new T.MeshStandardMaterial({ color: 0xdce4ea, roughness: 0.35, metalness: 0.2 }));
  const chromeMat = mat(new T.MeshStandardMaterial({ color: 0xc5d0d8, roughness: 0.18, metalness: 0.88 }));
  const rubberMap = tex.rubber ? { map: tex.rubber } : {};
  const floorMat = mat(new T.MeshStandardMaterial({ color: 0x59636a, roughness: 0.94, ...rubberMap }));
  const pmrFloorMat = mat(new T.MeshStandardMaterial({ color: 0x276493, roughness: 0.94, ...rubberMap }));
  const interiorWallMat = mat(new T.MeshStandardMaterial({ color: 0xe6ecf0, roughness: 0.62, metalness: 0.05 }));
  const yellowRailMat = mat(new T.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.3, metalness: 0.42 }));
  const seatBackMat = mat(new T.MeshStandardMaterial({ color: 0x26313c, roughness: 0.55 }));
  const seatFabricMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(tex.seatFabric ? { map: tex.seatFabric } : { color: meta.colorNum }),
      roughness: 0.78,
    })
  );
  const prioritySeatMat = mat(new T.MeshStandardMaterial({ color: 0xd64545, roughness: 0.75 }));
  const glassMat = mat(
    new T.MeshStandardMaterial({
      color: 0x9ac6d8,
      roughness: 0.08,
      metalness: 0.18,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    })
  );
  const windshieldMat = mat(
    new T.MeshStandardMaterial({
      color: 0xc4e2ee,
      roughness: 0.06,
      metalness: 0.12,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    })
  );
  const tireMat = mat(new T.MeshStandardMaterial({ color: 0x1b1e21, roughness: 0.88, metalness: 0.06 }));
  const rimMat = mat(new T.MeshStandardMaterial({ color: 0xbac4cc, roughness: 0.28, metalness: 0.82 }));
  const rampYellowMat = mat(new T.MeshStandardMaterial({ color: 0xf2b724, roughness: 0.48, metalness: 0.25 }));

  // Matériaux émissifs animés
  const headlightMat = mat(new T.MeshStandardMaterial({ color: 0xfffce8, emissive: 0xfff6d1, emissiveIntensity: 1.8 }));
  const taillightMat = mat(new T.MeshStandardMaterial({ color: 0xd92626, emissive: 0xc91a1a, emissiveIntensity: 1.2 }));
  const brakeMat = mat(new T.MeshStandardMaterial({ color: 0xff2e24, emissive: 0xff1e14, emissiveIntensity: 0.25 }));
  const reverseMat = mat(new T.MeshStandardMaterial({ color: 0xf2f7fa, emissive: 0xffffff, emissiveIntensity: 0.1 }));
  const blinkerLeftMat = mat(new T.MeshStandardMaterial({ color: 0xff9f1a, emissive: 0xff8c00, emissiveIntensity: 0.1 }));
  const blinkerRightMat = mat(new T.MeshStandardMaterial({ color: 0xff9f1a, emissive: 0xff8c00, emissiveIntensity: 0.1 }));
  const interiorLightMat = mat(new T.MeshStandardMaterial({ color: 0xfffdf5, emissive: 0xfff5db, emissiveIntensity: 0.55 }));
  const dashDoorMat = mat(new T.MeshStandardMaterial({ color: 0x3ef095, emissive: 0x2de084, emissiveIntensity: 0.2 }));
  const dashKneelMat = mat(new T.MeshStandardMaterial({ color: 0x45c4ff, emissive: 0x29b6f6, emissiveIntensity: 0.2 }));
  const dashBrakeMat = mat(new T.MeshStandardMaterial({ color: 0xff4234, emissive: 0xff281c, emissiveIntensity: 1.6 }));
  const dashOverMat = mat(new T.MeshStandardMaterial({ color: 0xffb830, emissive: 0xff9a14, emissiveIntensity: 0.15 }));
  const validatorGreenMat = mat(new T.MeshStandardMaterial({ color: 0x4cf09a, emissive: 0x2ee07e, emissiveIntensity: 1.9 }));
  const stopBtnRedMat = mat(new T.MeshStandardMaterial({ color: 0xe63946, emissive: 0xe63946, emissiveIntensity: 0.6 }));

  const routeMapMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(tex.routeMap ? { map: tex.routeMap, emissiveMap: tex.routeMap } : {}),
      emissive: 0xffffff,
      emissiveIntensity: 0.32,
    })
  );
  const dashScreenMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(tex.dashScreen ? { map: tex.dashScreen, emissiveMap: tex.dashScreen } : {}),
      emissive: 0xffffff,
      emissiveIntensity: 1.15,
    })
  );
  const posterMats = tex.posters.map((t) =>
    mat(new T.MeshStandardMaterial({ color: 0xffffff, ...(t ? { map: t } : {}), roughness: 0.42 }))
  );

  // Girouette LED dynamique (frontale + latérale)
  let destCanvas: HTMLCanvasElement | null = null;
  let destTex: T.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    destCanvas = document.createElement('canvas');
    destCanvas.width = 320;
    destCanvas.height = 56;
    destTex = new T.CanvasTexture(destCanvas);
    destTex.colorSpace = T.SRGBColorSpace;
    ownedTex.push(destTex);
  }
  const destLedMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(destTex ? { map: destTex, emissiveMap: destTex } : {}),
      emissive: 0xffffff,
      emissiveIntensity: 1.5,
      roughness: 0.28,
    })
  );
  const setDestinationText = (dest: string) => {
    if (!destCanvas || !destTex) return;
    const ctx = destCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#090d10';
    ctx.fillRect(0, 0, 320, 56);
    ctx.fillStyle = meta.colorHex;
    ctx.fillRect(4, 4, 62, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lineId, 35, 38);
    ctx.fillStyle = '#ffbe3d';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(dest.toUpperCase().slice(0, 18), 76, 36);
    destTex.needsUpdate = true;
  };
  setDestinationText(meta.outboundLabel);

  const box = (
    parent: T.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: T.Material,
    cast = false
  ) => {
    const mesh = new T.Mesh(geo(new T.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // =========================================================================
  // 1. 4 ROUES FERMES AU SOL (y = BUS_WHEEL_RADIUS = 0,48 m, 2 avant directrices)
  // =========================================================================
  const wheels: T.Object3D[] = [];
  const frontWheels: T.Object3D[] = [];
  const tireGeo = geo(new T.CylinderGeometry(BUS_WHEEL_RADIUS, BUS_WHEEL_RADIUS, 0.3, 18));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = geo(new T.CylinderGeometry(BUS_WHEEL_RADIUS * 0.58, BUS_WHEEL_RADIUS * 0.58, 0.32, 14));
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = geo(new T.CylinderGeometry(BUS_WHEEL_RADIUS * 0.24, BUS_WHEEL_RADIUS * 0.24, 0.35, 10));
  hubGeo.rotateZ(Math.PI / 2);

  const wheelFrontZ = BUS_WHEELBASE * 0.5 + 0.15; // +3.125 m
  const wheelRearZ = -BUS_WHEELBASE * 0.5 + 0.15; // -2.825 m
  const wheelHalfTrack = BUS_WIDTH * 0.5 - 0.18;

  for (const [wz, isFront] of [
    [wheelFrontZ, true],
    [wheelRearZ, false],
  ] as const) {
    for (const side of [-1, 1] as const) {
      const spin = new T.Group();
      spin.rotation.order = 'YXZ';
      const tMesh = new T.Mesh(tireGeo, tireMat);
      tMesh.castShadow = true;
      spin.add(tMesh, new T.Mesh(rimGeo, rimMat), new T.Mesh(hubGeo, chromeMat));
      if (isFront) {
        const steer = new T.Group();
        steer.rotation.order = 'YXZ';
        steer.position.set(side * wheelHalfTrack, BUS_WHEEL_RADIUS, wz);
        steer.add(spin);
        root.add(steer);
        frontWheels.push(steer);
      } else {
        spin.position.set(side * wheelHalfTrack, BUS_WHEEL_RADIUS, wz);
        root.add(spin);
      }
      wheels.push(spin);
    }
  }

  // =========================================================================
  // 2. CARROSSERIE EXTÉRIEURE HAUTE FIDÉLITÉ (sur bodyGroup suspendu)
  // =========================================================================
  const halfL = BUS_LENGTH * 0.5; // 5.9 m
  const halfW = BUS_WIDTH * 0.5; // 1.26 m

  // Plancher bas & châssis inférieur
  box(bodyGroup, BUS_WIDTH - 0.06, 0.14, BUS_LENGTH - 0.12, 0, BUS_FLOOR_Y - 0.05, 0, darkTrimMat, true);
  box(bodyGroup, BUS_WIDTH - 0.18, 0.03, BUS_LENGTH - 0.4, 0, BUS_FLOOR_Y + 0.025, 0, floorMat);
  // Zone PMR bleue au milieu du salon
  box(bodyGroup, 1.05, 0.015, 2.05, 0.52, BUS_FLOOR_Y + 0.043, -0.35, pmrFloorMat);

  // Toiture aérodynamique + module clim / batteries électriques de toit
  box(bodyGroup, BUS_WIDTH, 0.18, BUS_LENGTH - 0.18, 0, BUS_HEIGHT - 0.18, 0, bodyWhiteMat, true);
  box(bodyGroup, BUS_WIDTH - 0.24, 0.26, 6.2, 0, BUS_HEIGHT + 0.02, -0.35, roofPodMat, true);
  box(bodyGroup, BUS_WIDTH - 0.36, 0.12, 1.8, 0, BUS_HEIGHT - 0.02, 3.65, liveryMat);
  // Plafond intérieur clair + 2 bandeaux LED lumineux
  box(bodyGroup, BUS_WIDTH - 0.22, 0.04, BUS_LENGTH - 0.5, 0, BUS_HEIGHT - 0.3, 0, interiorWallMat);
  for (const lx of [-0.52, 0.52]) {
    box(bodyGroup, 0.11, 0.03, BUS_LENGTH - 1.4, lx, BUS_HEIGHT - 0.33, -0.1, interiorLightMat);
  }

  // Flanc GAUCHE (+X = gauche du conducteur en repère +Z avant ! Att. : vérifions repère Three.js !)
  // En repère Three.js (+Z avant, +Y haut), la GAUCHE est +X et la DROITE (côté trottoir) est -X !
  // Flanc gauche (+X) : continu sur toute la longueur avec grandes baies vitrées panoramiques
  box(bodyGroup, 0.1, 0.88, BUS_LENGTH - 0.2, halfW - 0.05, BUS_FLOOR_Y + 0.44, 0, liveryMat, true);
  box(bodyGroup, 0.11, 0.12, BUS_LENGTH - 0.22, halfW - 0.05, BUS_FLOOR_Y + 0.92, 0, bodyWhiteMat);
  box(bodyGroup, 0.11, 0.22, BUS_LENGTH - 0.22, halfW - 0.05, BUS_HEIGHT - 0.36, 0, bodyWhiteMat);
  // Montants de fenêtres flanc gauche + vitrages continus
  for (const pz of [-5.7, -3.7, -1.7, 0.3, 2.3, 4.3, 5.65]) {
    box(bodyGroup, 0.12, 1.56, 0.16, halfW - 0.05, BUS_FLOOR_Y + 1.72, pz, darkTrimMat);
  }
  box(bodyGroup, 0.04, 1.48, BUS_LENGTH - 0.55, halfW - 0.05, BUS_FLOOR_Y + 1.7, 0, glassMat);

  // Flanc DROIT (-X, côté trottoir) : découpé pour les 2 doubles portes (Avant z = +4.45, Milieu z = -0.35)
  const rightWallSegs: [number, number][] = [
    [-5.8, -1.15], // Arrière
    [0.45, 3.65], // Entre les deux portes
    [5.25, 5.8], // Avant montant A
  ];
  for (const [z0, z1] of rightWallSegs) {
    const segL = z1 - z0;
    const zc = (z0 + z1) * 0.5;
    box(bodyGroup, 0.1, 0.88, segL, -halfW + 0.05, BUS_FLOOR_Y + 0.44, zc, liveryMat, true);
    box(bodyGroup, 0.11, 0.12, segL, -halfW + 0.05, BUS_FLOOR_Y + 0.92, zc, bodyWhiteMat);
    box(bodyGroup, 0.04, 1.48, Math.max(0.2, segL - 0.14), -halfW + 0.05, BUS_FLOOR_Y + 1.7, zc, glassMat);
  }
  box(bodyGroup, 0.11, 0.22, BUS_LENGTH - 0.22, -halfW + 0.05, BUS_HEIGHT - 0.36, 0, bodyWhiteMat);
  for (const pz of [-5.7, -3.5, -1.18, 0.48, 2.05, 3.62, 5.28, 5.65]) {
    box(bodyGroup, 0.12, 1.56, 0.14, -halfW + 0.05, BUS_FLOOR_Y + 1.72, pz, darkTrimMat);
  }

  // Girouette LED latérale côté trottoir (au-dessus de la fenêtre entre les portes)
  const sideDest = new T.Mesh(geo(new T.PlaneGeometry(1.15, 0.22)), destLedMat);
  sideDest.position.set(-halfW - 0.01, BUS_HEIGHT - 0.36, 2.05);
  sideDest.rotation.y = -Math.PI / 2;
  bodyGroup.add(sideDest);

  // Face AVANT (+Z) : pare-chocs, calandre moderne, pare-brise panoramique, girouette LED frontale
  box(bodyGroup, BUS_WIDTH, 0.42, 0.26, 0, BUS_FLOOR_Y + 0.18, halfL - 0.04, darkTrimMat, true);
  box(bodyGroup, BUS_WIDTH - 0.06, 0.56, 0.18, 0, BUS_FLOOR_Y + 0.66, halfL - 0.02, liveryMat, true);
  box(bodyGroup, BUS_WIDTH - 0.08, 0.42, 0.18, 0, BUS_HEIGHT - 0.42, halfL - 0.05, bodyWhiteMat);
  // Pare-brise panoramique légèrement incliné
  const ws = new T.Mesh(geo(new T.BoxGeometry(BUS_WIDTH - 0.24, 1.58, 0.05)), windshieldMat);
  ws.position.set(0, BUS_FLOOR_Y + 1.74, halfL - 0.08);
  ws.rotation.x = -0.07;
  bodyGroup.add(ws);
  // Bandeau girouette LED frontale haute lisibilité
  const frontDest = new T.Mesh(geo(new T.PlaneGeometry(1.78, 0.3)), destLedMat);
  frontDest.position.set(0, BUS_HEIGHT - 0.42, halfL + 0.05);
  bodyGroup.add(frontDest);

  // Face ARRIÈRE (-Z) : moteur arrière, lunette vitrée, feux verticaux modernes
  box(bodyGroup, BUS_WIDTH, 0.42, 0.24, 0, BUS_FLOOR_Y + 0.18, -halfL + 0.04, darkTrimMat, true);
  box(bodyGroup, BUS_WIDTH - 0.04, 1.12, 0.18, 0, BUS_FLOOR_Y + 0.94, -halfL + 0.02, liveryMat, true);
  box(bodyGroup, BUS_WIDTH - 0.04, 1.24, 0.16, 0, BUS_FLOOR_Y + 2.1, -halfL + 0.02, bodyWhiteMat, true);
  box(bodyGroup, 1.65, 0.72, 0.06, 0, BUS_FLOOR_Y + 1.92, -halfL - 0.04, glassMat);
  // Numéro de ligne arrière
  const rearDest = new T.Mesh(geo(new T.PlaneGeometry(0.68, 0.24)), destLedMat);
  rearDest.position.set(0, BUS_HEIGHT - 0.44, -halfL - 0.07);
  rearDest.rotation.y = Math.PI;
  bodyGroup.add(rearDest);

  // Optiques avant & arrière (phares, feux stop, clignotants gauche/droite, recul, gabarit)
  for (const side of [-1, 1] as const) {
    // Phares avant
    box(bodyGroup, 0.34, 0.16, 0.06, side * 0.92, BUS_FLOOR_Y + 0.52, halfL + 0.08, headlightMat);
    // Clignotants avant & latéraux & arrière (side +1 = gauche, side -1 = droite)
    const bMat = side > 0 ? blinkerLeftMat : blinkerRightMat;
    box(bodyGroup, 0.18, 0.11, 0.06, side * 1.12, BUS_FLOOR_Y + 0.68, halfL + 0.08, bMat);
    box(bodyGroup, 0.04, 0.08, 0.2, side * (halfW + 0.01), BUS_FLOOR_Y + 0.56, 3.9, bMat);
    box(bodyGroup, 0.18, 0.16, 0.06, side * 1.06, BUS_FLOOR_Y + 0.92, -halfL - 0.07, bMat);
    // Feux arrière rouges + feux stop + feu de recul
    box(bodyGroup, 0.2, 0.34, 0.06, side * 1.06, BUS_FLOOR_Y + 0.62, -halfL - 0.07, taillightMat);
    box(bodyGroup, 0.18, 0.26, 0.06, side * 1.06, BUS_FLOOR_Y + 1.24, -halfL - 0.07, brakeMat);
    box(bodyGroup, 0.16, 0.1, 0.06, side * 0.84, BUS_FLOOR_Y + 0.56, -halfL - 0.07, reverseMat);
  }

  // Grands rétroviseurs extérieurs bras longs (typiques des bus urbains)
  for (const side of [-1, 1] as const) {
    box(bodyGroup, 0.28, 0.045, 0.045, side * (halfW + 0.14), BUS_HEIGHT - 0.55, halfL - 0.12, darkTrimMat);
    box(bodyGroup, 0.08, 0.38, 0.18, side * (halfW + 0.26), BUS_HEIGHT - 0.72, halfL + 0.02, darkTrimMat, true);
    box(bodyGroup, 0.02, 0.34, 0.14, side * (halfW + 0.24), BUS_HEIGHT - 0.72, halfL - 0.05, chromeMat);
  }

  // 2 Essuie-glaces pantographes animés sur le pare-brise
  const wipers: T.Group[] = [];
  for (const wx of [-0.52, 0.52]) {
    const wp = new T.Group();
    wp.position.set(wx, BUS_FLOOR_Y + 0.96, halfL + 0.05);
    const arm = box(wp, 0.035, 0.78, 0.03, 0, 0.38, 0, darkTrimMat);
    arm.position.y = 0.38;
    bodyGroup.add(wp);
    wipers.push(wp);
  }

  // =========================================================================
  // 3. 2 DOUBLES PORTES VITRÉES LOUVOYANTES + RAMPE PMR DÉPLOYABLE (-X)
  // =========================================================================
  const makeDoorPair = (centerZ: number) => {
    const leafGeo = geo(new T.BoxGeometry(0.06, 2.08, 0.72));
    const leafA = new T.Mesh(leafGeo, glassMat);
    const leafB = new T.Mesh(leafGeo, glassMat);
    // Cadre foncé autour de chaque vantail vitré
    for (const leaf of [leafA, leafB]) {
      box(leaf, 0.07, 0.72, 0.74, 0, -0.68, 0, liveryMat);
      box(leaf, 0.075, 0.07, 0.74, 0, 1.0, 0, darkTrimMat);
      box(leaf, 0.075, 2.08, 0.05, 0, 0, 0.35, darkTrimMat);
      box(leaf, 0.075, 2.08, 0.05, 0, 0, -0.35, darkTrimMat);
    }
    leafA.position.set(-halfW + 0.04, BUS_FLOOR_Y + 1.06, centerZ + 0.38);
    leafB.position.set(-halfW + 0.04, BUS_FLOOR_Y + 1.06, centerZ - 0.38);
    bodyGroup.add(leafA, leafB);
    return { leafA, leafB, baseZ: centerZ };
  };
  const frontDoor = makeDoorPair(4.45);
  const rearDoor = makeDoorPair(-0.35);

  // Rampe PMR jaune rétractable sous la porte centrale (-X, z = -0.35)
  const pmrRamp = box(bodyGroup, 0.95, 0.035, 1.25, -halfW + 0.5, BUS_FLOOR_Y - 0.01, -0.35, rampYellowMat);

  // =========================================================================
  // 4. INTÉRIEUR ULTRA-DÉTAILLÉ (24 sièges, barres jaunes, sangles, affiches, NFC)
  // =========================================================================
  const interiorDetail = new T.Group();
  bodyGroup.add(interiorDetail);

  const passengerSlots: BusPassengerSlot[] = [];
  const seatCushionGeo = geo(new T.BoxGeometry(0.42, 0.08, 0.42));
  const seatBackGeo = geo(new T.BoxGeometry(0.42, 0.56, 0.07));
  const seatLegGeo = geo(new T.BoxGeometry(0.06, 0.42, 0.06));

  // Les places existent dès la création (montée des PNJ), mais leurs meshes
  // ne sont construits qu'au premier passage du bus en LOD « full ».
  const interiorJobs: (() => void)[] = [];
  const seatShellGeo = geo(new T.BoxGeometry(0.43, 0.57, 0.03));
  const addSeat = (sx: number, sz: number, facingYaw: number, priority = false) => {
    interiorJobs.push(() => {
      const sg = new T.Group();
      sg.position.set(sx, BUS_FLOOR_Y + 0.04, sz);
      sg.rotation.y = facingYaw;
      const cushion = new T.Mesh(seatCushionGeo, priority ? prioritySeatMat : seatFabricMat);
      cushion.position.set(0, 0.44, 0);
      const back = new T.Mesh(seatBackGeo, priority ? prioritySeatMat : seatFabricMat);
      back.position.set(0, 0.72, -0.19);
      const backShell = new T.Mesh(seatShellGeo, seatBackMat);
      backShell.position.set(0, 0.72, -0.23);
      const leg = new T.Mesh(seatLegGeo, darkTrimMat);
      leg.position.set(0, 0.21, 0);
      sg.add(cushion, back, backShell, leg);
      interiorDetail.add(sg);
    });

    passengerSlots.push({
      localX: sx,
      localY: BUS_FLOOR_Y + 0.04,
      localZ: sz,
      facingYaw,
      seated: true,
    });
  };

  // Rangées côté gauche (+X) : 6 doublettes (12 sièges)
  for (const [idx, sz] of [2.9, 1.9, 0.9, -1.65, -2.75, -3.85].entries()) {
    addSeat(0.92, sz, 0, idx === 0);
    addSeat(0.46, sz, 0, idx === 0);
  }
  // Rangées côté droit (-X, entre portes et à l'arrière) : 4 doublettes (8 sièges)
  for (const [idx, sz] of [2.5, 1.45, -2.05, -3.2].entries()) {
    addSeat(-0.92, sz, 0, idx === 0);
    addSeat(-0.46, sz, 0, idx === 0);
  }
  // Banquette panoramique arrière (4 sièges côte à côte)
  for (const sx of [-0.9, -0.32, 0.32, 0.9]) {
    addSeat(sx, -5.05, 0, false);
  }
  // 4 emplacements debout dans l'allée centrale
  for (const sz of [3.2, 0.2, -0.6, -1.4]) {
    passengerSlots.push({ localX: -0.04, localY: BUS_FLOOR_Y + 0.04, localZ: sz, facingYaw: Math.PI / 2, seated: false });
  }

  const straps: T.Group[] = [];
  interiorJobs.push(() => {
  // Barres de maintien jaunes (poteaux verticaux + 2 rails horizontaux plafond + boutons rouges Arrêt demandé)
  const vPoleGeo = geo(new T.CylinderGeometry(0.022, 0.022, 2.38, 8));
  const hRailGeo = geo(new T.CylinderGeometry(0.02, 0.02, 8.8, 8));
  hRailGeo.rotateX(Math.PI / 2);
  for (const rx of [-0.42, 0.42]) {
    const hr = new T.Mesh(hRailGeo, yellowRailMat);
    hr.position.set(rx, BUS_HEIGHT - 0.56, -0.45);
    interiorDetail.add(hr);
  }
  const stanchionCoords: [number, number][] = [
    [-0.44, 3.45],
    [0.44, 3.45],
    [-0.44, 0.58],
    [0.44, 0.58],
    [-0.44, -1.25],
    [0.44, -1.25],
    [-0.44, -3.6],
    [0.44, -3.6],
  ];
  const btnGeo = geo(new T.BoxGeometry(0.055, 0.11, 0.055));
  for (const [px, pz] of stanchionCoords) {
    const pole = new T.Mesh(vPoleGeo, yellowRailMat);
    pole.position.set(px, BUS_FLOOR_Y + 1.24, pz);
    interiorDetail.add(pole);
    const stopBtn = new T.Mesh(btnGeo, stopBtnRedMat);
    stopBtn.position.set(px, BUS_FLOOR_Y + 1.28, pz);
    interiorDetail.add(stopBtn);
  }

  // 10 poignées suspendues animées oscillant au freinage/accélération
  const strapStemGeo = geo(new T.BoxGeometry(0.022, 0.24, 0.015));
  const strapRingGeo = geo(new T.TorusGeometry(0.055, 0.014, 6, 12));
  for (const sx of [-0.42, 0.42]) {
    for (const sz of [2.6, 1.3, -0.1, -1.7, -3.0]) {
      const sg = new T.Group();
      sg.position.set(sx, BUS_HEIGHT - 0.58, sz);
      const stem = new T.Mesh(strapStemGeo, darkTrimMat);
      stem.position.y = -0.12;
      const ring = new T.Mesh(strapRingGeo, yellowRailMat);
      ring.position.y = -0.28;
      sg.add(stem, ring);
      interiorDetail.add(sg);
      straps.push(sg);
    }
  }

  // 2 valideurs NFC lumineux près des portes avant et centrale
  for (const vz of [3.75, 0.42]) {
    box(interiorDetail, 0.16, 0.28, 0.14, -0.82, BUS_FLOOR_Y + 1.08, vz, darkTrimMat);
    box(interiorDetail, 0.12, 0.12, 0.03, -0.82, BUS_FLOOR_Y + 1.12, vz + 0.08, validatorGreenMat);
  }

  // Plan thermomètre de ligne + 2 affiches HD + écran suspendu d'info voyageurs
  const routePlane = new T.Mesh(geo(new T.PlaneGeometry(2.5, 0.42)), routeMapMat);
  routePlane.position.set(halfW - 0.12, BUS_HEIGHT - 0.52, 0.8);
  routePlane.rotation.y = -Math.PI / 2;
  interiorDetail.add(routePlane);

  for (let i = 0; i < posterMats.length; i++) {
    const pm = new T.Mesh(geo(new T.PlaneGeometry(1.1, 0.62)), posterMats[i]);
    pm.position.set(halfW - 0.12, BUS_HEIGHT - 0.55, -2.0 - i * 1.6);
    pm.rotation.y = -Math.PI / 2;
    interiorDetail.add(pm);
  }
  // Écran passagers double-face suspendu au plafond
  box(interiorDetail, 0.86, 0.34, 0.08, 0, BUS_HEIGHT - 0.56, 2.95, darkTrimMat);
  const infoScreen = new T.Mesh(geo(new T.PlaneGeometry(0.76, 0.26)), destLedMat);
  infoScreen.position.set(0, BUS_HEIGHT - 0.56, 2.9);
  infoScreen.rotation.y = Math.PI;
  interiorDetail.add(infoScreen);
  });

  // =========================================================================
  // 5. POSTE CONDUCTEUR 3D COMPLET (VOLANT ANIMÉ, TABLEAU DE BORD, BOUTONS)
  // =========================================================================
  const cabX = 0.62; // Poste de conduite à gauche (+X)
  const cabZ = 4.55;
  // Planche de bord ergonomique + casquette + écran combiné numérique
  box(bodyGroup, 1.24, 0.78, 0.78, cabX, BUS_FLOOR_Y + 0.42, cabZ + 0.72, darkTrimMat);
  box(bodyGroup, 0.88, 0.26, 0.52, cabX, BUS_FLOOR_Y + 0.88, cabZ + 0.64, darkTrimMat);
  const dashFace = new T.Mesh(geo(new T.PlaneGeometry(0.56, 0.24)), dashScreenMat);
  dashFace.position.set(cabX, BUS_FLOOR_Y + 0.9, cabZ + 0.37);
  dashFace.rotation.y = Math.PI;
  dashFace.rotation.x = 0.28;
  bodyGroup.add(dashFace);

  // Voyants lumineux 3D sur la planche de bord (portes, agenouillement, frein parc, survitesse)
  box(bodyGroup, 0.06, 0.04, 0.04, cabX - 0.34, BUS_FLOOR_Y + 0.88, cabZ + 0.42, dashDoorMat);
  box(bodyGroup, 0.06, 0.04, 0.04, cabX - 0.42, BUS_FLOOR_Y + 0.88, cabZ + 0.42, dashKneelMat);
  box(bodyGroup, 0.06, 0.04, 0.04, cabX + 0.34, BUS_FLOOR_Y + 0.88, cabZ + 0.42, dashBrakeMat);
  box(bodyGroup, 0.06, 0.04, 0.04, cabX + 0.42, BUS_FLOOR_Y + 0.88, cabZ + 0.42, dashOverMat);

  // Colonne de direction & Volant 3 branches incliné qui tourne avec le braquage
  const steeringCol = box(bodyGroup, 0.11, 0.58, 0.11, cabX, BUS_FLOOR_Y + 0.68, cabZ + 0.34, darkTrimMat);
  steeringCol.rotation.x = 0.45;
  const steeringWheel = new T.Group();
  steeringWheel.position.set(cabX, BUS_FLOOR_Y + 0.95, cabZ + 0.22);
  steeringWheel.rotation.x = 0.92;
  const wheelRim = new T.Mesh(geo(new T.TorusGeometry(0.24, 0.025, 8, 22)), darkTrimMat);
  const wheelHub = new T.Mesh(geo(new T.CylinderGeometry(0.075, 0.075, 0.04, 12)), darkTrimMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelRim, wheelHub);
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const spoke = new T.Mesh(geo(new T.BoxGeometry(0.035, 0.22, 0.024)), chromeMat);
    spoke.position.set(Math.sin(ang) * 0.11, Math.cos(ang) * 0.11, 0);
    spoke.rotation.z = -ang;
    steeringWheel.add(spoke);
  }
  bodyGroup.add(steeringWheel);

  // Console billettique & micro d'annonce à droite du conducteur + cloison vitrée anti-agression
  box(bodyGroup, 0.28, 0.22, 0.34, cabX - 0.56, BUS_FLOOR_Y + 0.82, cabZ + 0.32, darkTrimMat);
  box(bodyGroup, 0.96, 1.55, 0.04, cabX, BUS_FLOOR_Y + 1.25, cabZ - 0.52, glassMat);
  // Siège conducteur ergonomique
  box(bodyGroup, 0.48, 0.12, 0.48, cabX, BUS_FLOOR_Y + 0.56, cabZ - 0.12, seatBackMat);
  box(bodyGroup, 0.48, 0.72, 0.1, cabX, BUS_FLOOR_Y + 0.96, cabZ - 0.34, seatBackMat);
  // Rétroviseur intérieur panoramique + pare-soleil
  box(bodyGroup, 0.32, 0.1, 0.03, cabX - 0.15, BUS_HEIGHT - 0.62, halfL - 0.28, chromeMat);
  box(bodyGroup, 0.85, 0.14, 0.03, cabX, BUS_HEIGHT - 0.52, halfL - 0.22, darkTrimMat);

  // Chauffeur PNJ articulé en uniforme Blackowl Transit (masqué quand le joueur prend le volant)
  const driverRig = buildDetailedVehicleDriverMesh({
    role: 'bus',
    seed: lineId === 'B1' ? 11 : lineId === 'B2' ? 23 : 37,
    scale: 0.98,
    geos: ownedGeos,
    mats: ownedMats,
  });
  const npcDriver = driverRig.group;
  npcDriver.position.set(cabX, BUS_FLOOR_Y + 0.58, cabZ - 0.11);
  bodyGroup.add(npcDriver);

  const cabEyeLocal = { x: cabX, y: BUS_FLOOR_Y + 1.54, z: cabZ - 0.04 };

  const updateVisual = (
    state: BusPhysicsState,
    dt: number,
    eveningFactor: number,
    showInterior: boolean,
    isPlayerDriving: boolean,
    blinkOn: boolean
  ) => {
    root.position.set(state.x, state.y, state.z);
    root.rotation.order = 'YXZ';
    root.rotation.set(-state.terrainPitch, state.yaw, state.terrainRoll);

    // Suspension pneumatique + agenouillement PMR côté trottoir (-X)
    bodyGroup.position.y = -state.kneelPos * BUS_KNEEL_DROP;
    bodyGroup.rotation.x = state.pitchRoll.pitch;
    bodyGroup.rotation.z = state.pitchRoll.roll + state.kneelPos * 0.042;

    // Rotation exacte des 4 roues + braquage réaliste des 2 roues avant
    const wheelSpin = state.odometer / BUS_WHEEL_RADIUS;
    for (const w of wheels) w.rotation.x = wheelSpin;
    for (const fw of frontWheels) fw.rotation.y = state.steerAngle;

    // Volant 3D synchronisé avec l'angle de braquage
    steeringWheel.rotation.z = -state.steeringWheelAngle;

    // Animation des 2 doubles portes louvoyantes (décalage extérieur + écartement des vantaux)
    const animDoor = (d: { leafA: T.Mesh; leafB: T.Mesh; baseZ: number }, pos: number) => {
      const outX = -halfW + 0.04 - Math.min(1, pos * 2.2) * 0.14;
      const spread = pos * 0.62;
      d.leafA.position.set(outX, BUS_FLOOR_Y + 1.06, d.baseZ + 0.38 + spread);
      d.leafB.position.set(outX, BUS_FLOOR_Y + 1.06, d.baseZ - 0.38 - spread);
    };
    animDoor(frontDoor, state.frontDoorPos);
    animDoor(rearDoor, state.rearDoorPos);

    // Déploiement de la rampe PMR jaune hors du seuil central lors de l'agenouillement
    pmrRamp.position.x = -halfW + 0.5 - state.kneelPos * 0.88;
    pmrRamp.rotation.z = state.kneelPos * 0.14;
    pmrRamp.visible = state.kneelPos > 0.02;

    // Optiques & voyants 3D
    headlightMat.emissiveIntensity = state.headlights ? 1.8 + eveningFactor * 1.4 : 0.12;
    taillightMat.emissiveIntensity = state.headlights ? 1.1 + eveningFactor * 0.9 : 0.25;
    brakeMat.emissiveIntensity = state.braking ? 3.2 : 0.2;
    reverseMat.emissiveIntensity = state.gear === 'R' ? 2.4 : 0.08;
    const leftLit = blinkOn && (state.blinker < 0 || state.hazards);
    const rightLit = blinkOn && (state.blinker > 0 || state.hazards);
    blinkerLeftMat.emissiveIntensity = leftLit ? 3.2 : 0.1;
    blinkerRightMat.emissiveIntensity = rightLit ? 3.2 : 0.1;
    interiorLightMat.emissiveIntensity = 0.45 + eveningFactor * 1.25;

    dashDoorMat.emissiveIntensity = state.frontDoorPos > 0.05 || state.rearDoorPos > 0.05 ? 2.6 : 0.15;
    dashKneelMat.emissiveIntensity = state.kneelPos > 0.05 ? 2.6 : 0.15;
    dashBrakeMat.emissiveIntensity = state.parkingBrake ? 2.8 : 0.15;
    dashOverMat.emissiveIntensity = state.overspeed && blinkOn ? 3.0 : 0.12;

    // Pendule des poignées suspendues + essuie-glaces
    for (const s of straps) s.rotation.x = state.strapSwing;
    if (state.wipers) {
      const t = (performance.now?.() ?? 0) * 0.0045;
      const sweep = Math.sin(t) * 0.62;
      for (const wp of wipers) wp.rotation.z = sweep;
    } else if (dt > 0) {
      for (const wp of wipers) wp.rotation.z *= Math.max(0, 1 - dt * 8);
    }

    if (showInterior && interiorJobs.length) {
      for (const job of interiorJobs) job();
      interiorJobs.length = 0;
    }
    interiorDetail.visible = showInterior;
    npcDriver.visible = !isPlayerDriving;
    if (!isPlayerDriving) {
      const steerPush = Math.max(-0.22, Math.min(0.22, state.steeringWheelAngle * 0.14));
      driverRig.leftArmPivot.rotation.x = driverRig.baseLeftArmPitch + steerPush;
      driverRig.rightArmPivot.rotation.x = driverRig.baseRightArmPitch - steerPush;
      driverRig.headGroup.rotation.y = state.steerAngle * 0.22;
    }
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTex) t.dispose();
    sharedTextures.release();
    ownedGeos.length = 0;
    ownedMats.length = 0;
    ownedTex.length = 0;
  };

  return {
    root,
    bodyGroup,
    wheels,
    frontWheels,
    steeringWheel,
    frontDoor,
    rearDoor,
    pmrRamp,
    headlightMat,
    taillightMat,
    brakeMat,
    reverseMat,
    blinkerLeftMat,
    blinkerRightMat,
    interiorLightMat,
    dashDoorMat,
    dashKneelMat,
    dashBrakeMat,
    dashOverMat,
    straps,
    wipers,
    interiorDetail,
    npcDriver,
    passengerSlots,
    cabEyeLocal,
    setDestinationText,
    updateVisual,
    dispose,
  };
}
