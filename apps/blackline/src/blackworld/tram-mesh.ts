/**
 * ============================================================================
 * MODÈLE 3D HAUTE FIDÉLITÉ D'UNE RAME ARTICULÉE 3 CAISSES (BLACKOWL TRANSIT T1)
 * ============================================================================
 *
 * Réalisme ferroviaire poussé dans chaque détail :
 *  - 4 bogies indépendants à 4 roues en acier à boudin (centre Y = RAIL_TOP_Y + 0,30 m
 *    = 0,345 m → bande de roulement tangente au millimètre au champignon de rail !) ;
 *  - 3 caisses articulées (23,6 m total) + 2 soufflets d'intercirculation flexibles ;
 *  - 8 doubles portes coulissantes animées (4 gauche, 4 droite) + marchepieds rétractables
 *    + bandeaux LED vert/rouge clignotant ;
 *  - Intérieur ultra-détaillé visible à travers le vitrage panoramique transparent :
 *    26 sièges ergonomiques (dont prioritaires), barres inox, 12 poignées suspendues
 *    articulées oscillant au freinage, affiches publicitaires & plan thermomètre T1,
 *    valideurs NFC lumineux, écrans voyageurs suspendus et éclairage LED jour/nuit ;
 *  - 2 cabines conducteur bidirectionnelles avec pupitre 3D complet : manipulateur de
 *    traction/frein animé, écran numérique, voyants lumineux, boutons poussoirs colorés,
 *    siège conducteur, cloison vitrée, rétroviseurs et essuie-glaces animés ;
 *  - Pantographe losange articulé sur la caisse centrale touchant exactement CATENARY_Y (5,15 m).
 */

import * as T from 'three';
import { transitSurface, transitTexturePool } from './transit-surfaces.ts';
import {
  CATENARY_Y,
  RAIL_TOP_Y,
  TRACK_GAUGE,
  TRAM_FLOOR_Y,
  TRAM_LINES,
  TRAM_ROOF_Y,
  TRAM_WHEEL_RADIUS,
  TRAM_WIDTH,
  type TramLineId,
} from './tram-layout.ts';
import type { TramArticulation, TramPhysicsState } from './tram-physics.ts';
import { buildDetailedVehicleDriverMesh, type DetailedDriverRig } from './vehicle-occupant-mesh.ts';

export interface TramPassengerSlot {
  carIndex: 0 | 1 | 2;
  localX: number;
  localY: number;
  localZ: number;
  facingYaw: number;
  seated: boolean;
}

export interface TramVisual {
  root: T.Group;
  bogies: [T.Group, T.Group, T.Group, T.Group];
  cars: [T.Group, T.Group, T.Group];
  joints: [T.Group, T.Group];
  wheels: T.Object3D[];
  doorsLeft: { leafA: T.Mesh; leafB: T.Mesh; step: T.Mesh; baseZ: number }[];
  doorsRight: { leafA: T.Mesh; leafB: T.Mesh; step: T.Mesh; baseZ: number }[];
  doorLedLeft: T.MeshStandardMaterial;
  doorLedRight: T.MeshStandardMaterial;
  frontHeadlightMat: T.MeshStandardMaterial;
  frontTaillightMat: T.MeshStandardMaterial;
  rearHeadlightMat: T.MeshStandardMaterial;
  rearTaillightMat: T.MeshStandardMaterial;
  interiorLightMat: T.MeshStandardMaterial;
  /** Manipulateurs 3D des cabines avant (0) et arrière (1). */
  levers: [T.Group, T.Group];
  /** Voyants de tableau de bord 3D (survitesse, portes, frein d'urgence). */
  dashOverspeedMat: T.MeshStandardMaterial;
  dashDoorMat: T.MeshStandardMaterial;
  dashBrakeMat: T.MeshStandardMaterial;
  /** Poignées suspendues oscillant avec l'accélération/freinage. */
  straps: T.Group[];
  /** Essuie-glaces animés avant & arrière. */
  wipers: T.Group[];
  /** Groupes de détail intérieur masqués au-delà du LOD détaillé. */
  interiorDetails: T.Group[];
  /** Conducteur PNJ en cabine avant / arrière (masqué quand le joueur pilote). */
  npcDrivers: [T.Group, T.Group];
  /** Sièges et emplacements debout pour les passagers PNJ & le joueur passager. */
  passengerSlots: TramPassengerSlot[];
  /** Position locale de l'œil du conducteur en cabine avant (0) ou arrière (1). */
  cabEyeLocal: [{ x: number; y: number; z: number }, { x: number; y: number; z: number }];
  /** Position monde actuelle du frotteur de pantographe (pour étincelles). */
  pantographTopWorld: T.Vector3;
  updateVisual: (
    art: TramArticulation,
    state: TramPhysicsState,
    dt: number,
    eveningFactor: number,
    showInteriorDetail: boolean,
    isPlayerDriving: boolean,
    activeEnd: 0 | 1
  ) => void;
  setDestinationText: (label: string) => void;
  dispose: () => void;
}

function createCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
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
  return tex;
}

/** Construit les textures procédurales d'affiches intérieures, plan de ligne T1 et tableau de bord. */
function buildInteriorTextures(lineId: TramLineId, ownedTex: T.Texture[]): {
  rubber: T.CanvasTexture | null;
  fabric: T.CanvasTexture | null;
  routeMap: T.CanvasTexture | null;
  posters: (T.CanvasTexture | null)[];
  dashScreen: T.CanvasTexture | null;
} {
  const line = TRAM_LINES[lineId];
  const routeMap = createCanvasTex(512, 96, (ctx, w, h) => {
    ctx.fillStyle = '#f3f6f7';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = line.colorHex;
    ctx.fillRect(0, 0, 58, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lineId, 29, h / 2);
    ctx.strokeStyle = line.colorHex;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(78, 46);
    ctx.lineTo(w - 22, 46);
    ctx.stroke();
    const labels = lineId === 'T2'
      ? ['GIV', 'BELV', 'CORN', 'BRA-S', 'BRA-E', 'OWL', 'DOCK', 'RIV']
      : ['SYL', 'SER', 'STA', 'GIV', 'REF', 'APX', 'OWL', 'ARC', 'BRA', 'SKA', 'PHA', 'POR'];
    for (let i = 0; i < labels.length; i++) {
      const x = 78 + ((w - 100) * i) / (labels.length - 1);
      ctx.fillStyle = i === 0 || i === labels.length - 1 ? '#141a1e' : '#ffffff';
      ctx.strokeStyle = line.colorHex;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, 46, i === 0 || i === labels.length - 1 ? 8 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1b2429';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(labels[i], x, i % 2 === 0 ? 22 : 76);
    }
  });

  const posterSpecs = [
    { bg: '#16242d', accent: '#e6c15c', title: 'BOUTIQUE BW', sub: 'NOUVELLE COLLECTION OWL', tag: 'PLACE CENTRALE' },
    { bg: '#2b1b33', accent: '#ff6b9b', title: 'CINÉMA NOCTURNE', sub: 'AVANT-PREMIÈRES 4K', tag: 'ARRÊT OWL CENTRE' },
    { bg: '#1a3322', accent: '#7ef08b', title: 'GRANDE SERRE', sub: 'PARC BOTANIQUE SYLVA', tag: 'ARRÊT SYLVA' },
    { bg: '#172736', accent: '#56e6ff', title: 'BLACKOWL TRANSIT', sub: 'VALIDER À CHAQUE MONTÉE', tag: 'LIGNE T1 · 24H/24' },
  ];
  const posters = posterSpecs.map((p) =>
    createCanvasTex(192, 256, (ctx, w, h) => {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = p.accent;
      ctx.fillRect(0, 0, w, 18);
      ctx.fillRect(16, 152, w - 32, 4);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.title, w / 2, 76);
      ctx.fillStyle = p.accent;
      ctx.font = 'bold 13px monospace';
      ctx.fillText(p.sub, w / 2, 118);
      ctx.fillStyle = '#c8d6dc';
      ctx.font = '12px monospace';
      ctx.fillText(p.tag, w / 2, 212);
    })
  );

  const dashScreen = createCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#091318';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38e8c6';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#38e8c6';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('BLACKOWL T1 · ATP OK', 16, 30);
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 24px monospace';
    ctx.fillText('TRACTION ÉLEC.', 16, 70);
    ctx.fillStyle = '#a8d5d0';
    ctx.font = '14px monospace';
    ctx.fillText('750V DC · PANTOGRAPHE ↑', 16, 104);
  });

  if (routeMap) ownedTex.push(routeMap);
  for (const t of posters) if (t) ownedTex.push(t);
  if (dashScreen) ownedTex.push(dashScreen);
  return { routeMap, posters, dashScreen, rubber: transitSurface('rubber', ownedTex), fabric: transitSurface('fabric', ownedTex) };
}

const acquireTramTextures = transitTexturePool(buildInteriorTextures);

/** Construit un modèle 3D complet de rame articulée 3 caisses avec intérieur et cabines conducteur. */
export function buildTramVisual(liveryAccent = 0xe03a3e, unitCode = 'T1-01', lineId: TramLineId = 'T1'): TramVisual {
  const root = new T.Group();
  root.name = `tram-unit-${unitCode}`;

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

  const sharedTextures = acquireTramTextures(lineId);
  const { routeMap, posters, dashScreen, rubber, fabric } = sharedTextures.value;

  // Matériaux PBR réalistes
  const hullIvory = mat(new T.MeshPhysicalMaterial({ color: 0xe9eef0, metalness: 0.22, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.08 }));
  const hullDark = mat(new T.MeshPhysicalMaterial({ color: 0x20282e, metalness: 0.45, roughness: 0.28, clearcoat: 0.85 }));
  const stripeRed = mat(new T.MeshPhysicalMaterial({ color: liveryAccent, metalness: 0.28, roughness: 0.26, clearcoat: 1 }));
  const goldTrim = mat(new T.MeshStandardMaterial({ color: 0xd9b55c, metalness: 0.65, roughness: 0.3 }));
  const roofMat = mat(new T.MeshStandardMaterial({ color: 0x586269, metalness: 0.35, roughness: 0.55 }));
  const steelMat = mat(new T.MeshStandardMaterial({ color: 0x8e9ba3, metalness: 0.85, roughness: 0.28 }));
  const wheelSteelMat = mat(new T.MeshStandardMaterial({ color: 0xadb9c2, metalness: 0.92, roughness: 0.22 }));
  const bogieDarkMat = mat(new T.MeshStandardMaterial({ color: 0x1c2126, metalness: 0.6, roughness: 0.55 }));
  const bellowsMat = mat(new T.MeshStandardMaterial({ color: 0x23292e, metalness: 0.12, roughness: 0.86 }));
  const floorMat = mat(new T.MeshStandardMaterial({ color: 0x566169, roughness: 0.94, ...(rubber ? { map: rubber } : {}) }));
  const innerWallMat = mat(new T.MeshStandardMaterial({ color: 0xdbe2e4, metalness: 0.08, roughness: 0.72 }));
  const seatShellMat = mat(new T.MeshStandardMaterial({ color: 0x2a333b, metalness: 0.15, roughness: 0.6 }));
  const fabricMap = fabric ? { map: fabric } : {};
  const seatFabricMat = mat(new T.MeshStandardMaterial({ color: 0x315e7c, roughness: 0.93, ...fabricMap }));
  const seatPriorityMat = mat(new T.MeshStandardMaterial({ color: 0xa94547, roughness: 0.93, ...fabricMap }));
  const glassMat = mat(
    new T.MeshPhysicalMaterial({
      color: 0x99cce0,
      roughness: 0.06,
      metalness: 0.1,
      transparent: true,
      opacity: 0.32,
      clearcoat: 1,
      depthWrite: false,
    })
  );
  const doorGlassMat = mat(
    new T.MeshPhysicalMaterial({
      color: 0x7ab4cc,
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.44,
      clearcoat: 1,
      depthWrite: false,
    })
  );
  const interiorLightMat = mat(new T.MeshStandardMaterial({ color: 0xfff8e8, emissive: 0xffefc9, emissiveIntensity: 1.4 }));
  const frontHeadlightMat = mat(new T.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff4cf, emissiveIntensity: 3.2 }));
  const frontTaillightMat = mat(new T.MeshStandardMaterial({ color: 0xff3b2f, emissive: 0xff281c, emissiveIntensity: 0.15 }));
  const rearHeadlightMat = mat(new T.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff4cf, emissiveIntensity: 0.15 }));
  const rearTaillightMat = mat(new T.MeshStandardMaterial({ color: 0xff3b2f, emissive: 0xff281c, emissiveIntensity: 2.8 }));
  const doorLedLeft = mat(new T.MeshStandardMaterial({ color: 0x3ef095, emissive: 0x2de084, emissiveIntensity: 0.15 }));
  const doorLedRight = mat(new T.MeshStandardMaterial({ color: 0x3ef095, emissive: 0x2de084, emissiveIntensity: 0.15 }));
  const dashOverspeedMat = mat(new T.MeshStandardMaterial({ color: 0xff4234, emissive: 0xff2c1e, emissiveIntensity: 0.15 }));
  const dashDoorMat = mat(new T.MeshStandardMaterial({ color: 0x45f2a1, emissive: 0x2ee08c, emissiveIntensity: 0.25 }));
  const dashBrakeMat = mat(new T.MeshStandardMaterial({ color: 0xffb830, emissive: 0xff9a14, emissiveIntensity: 0.2 }));
  const validatorGreenMat = mat(new T.MeshStandardMaterial({ color: 0x4cf09a, emissive: 0x2ee07e, emissiveIntensity: 2.0 }));

  const routeMapMat = mat(new T.MeshStandardMaterial({ color: 0xffffff, ...(routeMap ? { map: routeMap, emissiveMap: routeMap } : {}), emissive: 0xffffff, emissiveIntensity: 0.45 }));
  const posterMats = posters.map((t) => mat(new T.MeshStandardMaterial({ color: 0xffffff, ...(t ? { map: t } : {}), roughness: 0.5 })));
  const dashScreenMat = mat(new T.MeshStandardMaterial({ color: 0xffffff, ...(dashScreen ? { map: dashScreen, emissiveMap: dashScreen } : {}), emissive: 0xffffff, emissiveIntensity: 1.1 }));

  // Girouette LED dynamique (Canvas mis à jour au changement de sens)
  let destCanvas: HTMLCanvasElement | null = null;
  let destTex: T.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    destCanvas = document.createElement('canvas');
    destCanvas.width = 256;
    destCanvas.height = 48;
    destTex = new T.CanvasTexture(destCanvas);
    destTex.colorSpace = T.SRGBColorSpace;
    ownedTex.push(destTex);
  }
  const destLedMat = mat(
    new T.MeshStandardMaterial({
      color: 0xffffff,
      ...(destTex ? { map: destTex, emissiveMap: destTex } : {}),
      emissive: 0xffffff,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    })
  );
  const lineColorHex = TRAM_LINES[lineId].colorHex;
  const setDestinationText = (label: string) => {
    if (!destCanvas || !destTex) return;
    const ctx = destCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0c1012';
    ctx.fillRect(0, 0, 256, 48);
    ctx.fillStyle = lineColorHex;
    ctx.fillRect(2, 2, 46, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lineId, 25, 25);
    ctx.fillStyle = '#ffbf3c';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label.slice(0, 15), 56, 26);
    destTex.needsUpdate = true;
  };
  setDestinationText(TRAM_LINES[lineId].outboundLabel);

  const addBox = (
    parent: T.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: T.Material,
    rx = 0,
    ry = 0,
    rz = 0,
    castShadow = true
  ) => {
    const mesh = new T.Mesh(geo(new T.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (m.transparent) mesh.renderOrder = 4;
    parent.add(mesh);
    return mesh;
  };

  // ── 1. LES 4 BOGIES & 16 ROUES À BOUDIN (CONTACT EXACT SUR LE RAIL) ──
  const wheels: T.Object3D[] = [];
  const halfGauge = TRACK_GAUGE / 2;
  const wheelCenterY = RAIL_TOP_Y + TRAM_WHEEL_RADIUS; // 0,045 + 0,30 = 0,345 m EXACT !
  const treadGeo = geo(new T.CylinderGeometry(TRAM_WHEEL_RADIUS, TRAM_WHEEL_RADIUS, 0.11, 18));
  treadGeo.rotateZ(Math.PI / 2);
  const flangeGeo = geo(new T.CylinderGeometry(TRAM_WHEEL_RADIUS + 0.032, TRAM_WHEEL_RADIUS + 0.032, 0.025, 18));
  flangeGeo.rotateZ(Math.PI / 2);
  const hubGeo = geo(new T.CylinderGeometry(0.14, 0.14, 0.13, 10));
  hubGeo.rotateZ(Math.PI / 2);
  const axleGeo = geo(new T.CylinderGeometry(0.055, 0.055, TRACK_GAUGE + 0.06, 8));
  axleGeo.rotateZ(Math.PI / 2);

  const bogies: T.Group[] = [];
  for (let bIdx = 0; bIdx < 4; bIdx++) {
    const bg = new T.Group();
    bg.name = `tram-bogie-${bIdx}`;
    // Châssis de bogie + ressorts + sabots de frein magnétique entre essieux
    addBox(bg, TRACK_GAUGE + 0.34, 0.16, 2.35, 0, wheelCenterY + 0.06, 0, bogieDarkMat);
    for (const side of [-1, 1] as const) {
      addBox(bg, 0.12, 0.22, 2.5, side * (halfGauge + 0.16), wheelCenterY + 0.02, 0, bogieDarkMat);
      // Patin de frein électromagnétique suspendu 3 cm au-dessus du rail
      addBox(bg, 0.08, 0.10, 0.92, side * halfGauge, RAIL_TOP_Y + 0.08, 0, stripeRed, 0, 0, 0, false);
    }
    for (const az of [-0.82, 0.82]) {
      const axle = new T.Mesh(axleGeo, bogieDarkMat);
      axle.position.set(0, wheelCenterY, az);
      bg.add(axle);
      for (const side of [-1, 1] as const) {
        const wGroup = new T.Group();
        wGroup.position.set(side * halfGauge, wheelCenterY, az);
        const tread = new T.Mesh(treadGeo, wheelSteelMat);
        const flange = new T.Mesh(flangeGeo, steelMat);
        flange.position.x = -side * 0.052; // Boudin guidé dans la gorge intérieure du rail !
        const hub = new T.Mesh(hubGeo, bogieDarkMat);
        wGroup.add(tread, flange, hub);
        bg.add(wGroup);
        wheels.push(wGroup);
      }
    }
    root.add(bg);
    bogies.push(bg);
  }

  // ── 2. CONSTRUCTION DES 3 CAISSES ARTICULÉES + INTÉRIEUR ULTRA-DÉTAILLÉ ──
  const doorsLeft: TramVisual['doorsLeft'] = [];
  const doorsRight: TramVisual['doorsRight'] = [];
  const straps: T.Group[] = [];
  /** Décor intérieur secondaire, construit au premier passage en LOD « full ». */
  const tramInteriorJobs: (() => void)[] = [];
  const wipers: T.Group[] = [];
  const interiorDetails: T.Group[] = [];
  const passengerSlots: TramPassengerSlot[] = [];
  const levers: T.Group[] = [];
  const npcDrivers: T.Group[] = [];

  const W = TRAM_WIDTH; // 2,38 m
  const halfW = W / 2;
  const floorY = TRAM_FLOOR_Y; // 0,36 m
  const roofY = TRAM_ROOF_Y;   // 3,26 m
  const bodyH = roofY - floorY; // 2,90 m

  const addSeat = (parent: T.Group, carIdx: 0 | 1 | 2, sx: number, sz: number, faceSign: 1 | -1, priority = false) => {
    // Coque + assise + dossier + pied acier
    const seatBaseY = floorY + 0.44;
    addBox(parent, 0.46, 0.07, 0.44, sx, seatBaseY, sz, priority ? seatPriorityMat : seatFabricMat, 0, 0, 0, false);
    addBox(parent, 0.46, 0.56, 0.07, sx, seatBaseY + 0.30, sz - faceSign * 0.20, seatShellMat, faceSign * 0.1, 0, 0, false);
    addBox(parent, 0.40, 0.42, 0.04, sx, seatBaseY + 0.30, sz - faceSign * 0.16, priority ? seatPriorityMat : seatFabricMat, faceSign * 0.1, 0, 0, false);
    addBox(parent, 0.08, 0.42, 0.08, sx, floorY + 0.21, sz, steelMat, 0, 0, 0, false);
    passengerSlots.push({
      carIndex: carIdx,
      localX: sx,
      localY: floorY,
      localZ: sz,
      facingYaw: faceSign > 0 ? 0 : Math.PI,
      seated: true,
    });
  };

  const addDoorPair = (parent: T.Group, side: 'left' | 'right', dz: number) => {
    const s = side === 'right' ? -1 : 1; // Dans le repère local (+Z = avant), droite = -X, gauche = +X !
    const xDoor = s * (halfW - 0.04);
    const doorH = 2.12;
    const leafW = 0.68;
    const leafA = addBox(parent, 0.07, doorH, leafW, xDoor, floorY + doorH / 2 + 0.02, dz + leafW / 2 + 0.01, doorGlassMat, 0, 0, 0, false);
    const leafB = addBox(parent, 0.07, doorH, leafW, xDoor, floorY + doorH / 2 + 0.02, dz - leafW / 2 - 0.01, doorGlassMat, 0, 0, 0, false);
    // Cadres alu + liseré rouge sur chaque vantail
    addBox(leafA, 0.085, 0.52, leafW, 0, -doorH / 2 + 0.26, 0, hullIvory, 0, 0, 0, false);
    addBox(leafB, 0.085, 0.52, leafW, 0, -doorH / 2 + 0.26, 0, hullIvory, 0, 0, 0, false);
    addBox(leafA, 0.09, 0.12, leafW, 0, -doorH / 2 + 0.56, 0, stripeRed, 0, 0, 0, false);
    addBox(leafB, 0.09, 0.12, leafW, 0, -doorH / 2 + 0.56, 0, stripeRed, 0, 0, 0, false);
    // Marchepied comble-lacune rétractable
    const step = addBox(parent, 0.24, 0.04, 1.34, s * (halfW - 0.08), floorY - 0.02, dz, steelMat, 0, 0, 0, false);
    // Bandeau LED au-dessus de la porte
    addBox(parent, 0.09, 0.07, 1.38, xDoor, floorY + doorH + 0.10, dz, side === 'left' ? doorLedLeft : doorLedRight, 0, 0, 0, false);
    const entry = { leafA, leafB, step, baseZ: dz };
    if (side === 'left') doorsLeft.push(entry);
    else doorsRight.push(entry);
  };

  const buildCabin = (parent: T.Group, endSign: 1 | -1, cabIdx: 0 | 1) => {
    const noseZ = endSign * 3.85;
    const cabZ = endSign * 2.55;
    // Nez aérodynamique incliné + pare-chocs absorbeur + attelage Scharfenberg
    addBox(parent, W - 0.08, 0.92, 0.55, 0, floorY + 0.48, noseZ - endSign * 0.22, hullDark, endSign * 0.08);
    addBox(parent, W - 0.12, 0.22, 0.34, 0, floorY + 0.12, noseZ + endSign * 0.04, hullDark);
    addBox(parent, 0.32, 0.22, 0.42, 0, floorY + 0.14, noseZ + endSign * 0.24, bogieDarkMat); // Attelage
    // Grand pare-brise panoramique transparent incliné
    addBox(parent, W - 0.26, 1.56, 0.06, 0, floorY + 1.72, noseZ - endSign * 0.14, glassMat, -endSign * 0.18, 0, 0, false);
    // Montants de pare-brise gauche/droite
    for (const sx of [-1, 1] as const) {
      addBox(parent, 0.12, 1.62, 0.12, sx * (halfW - 0.11), floorY + 1.72, noseZ - endSign * 0.16, hullDark, -endSign * 0.18);
      // Rétroviseurs extérieurs sur bras
      addBox(parent, 0.18, 0.05, 0.05, sx * (halfW + 0.12), floorY + 1.88, noseZ - endSign * 0.35, hullDark, 0, 0, 0, false);
      addBox(parent, 0.06, 0.36, 0.14, sx * (halfW + 0.22), floorY + 1.78, noseZ - endSign * 0.35, hullDark, 0, 0, 0, false);
    }
    // Bandeau supérieur + Girouette LED avant/arrière
    addBox(parent, W - 0.12, 0.42, 0.45, 0, roofY - 0.22, noseZ - endSign * 0.36, hullDark);
    const destMesh = new T.Mesh(geo(new T.PlaneGeometry(1.62, 0.30)), destLedMat);
    destMesh.position.set(0, roofY - 0.22, noseZ - endSign * 0.12);
    destMesh.rotation.y = endSign > 0 ? 0 : Math.PI;
    parent.add(destMesh);

    // Phares LED & feux arrière (commutent automatiquement selon le sens)
    const headM = cabIdx === 0 ? frontHeadlightMat : rearHeadlightMat;
    const tailM = cabIdx === 0 ? frontTaillightMat : rearTaillightMat;
    for (const sx of [-1, 1] as const) {
      addBox(parent, 0.34, 0.14, 0.08, sx * 0.72, floorY + 0.56, noseZ + endSign * 0.06, headM, 0, 0, 0, false);
      addBox(parent, 0.22, 0.10, 0.08, sx * 0.96, floorY + 0.74, noseZ + endSign * 0.04, tailM, 0, 0, 0, false);
    }
    // Feu central haut (3e phare ferroviaire réglementaire en triangle !)
    addBox(parent, 0.26, 0.11, 0.08, 0, roofY - 0.04, noseZ - endSign * 0.15, headM, 0, 0, 0, false);

    // Double essuie-glace animé
    const wiperPivot = new T.Group();
    wiperPivot.position.set(0, floorY + 1.02, noseZ - endSign * 0.01);
    addBox(wiperPivot, 0.035, 0.76, 0.03, 0, 0.36, 0, bogieDarkMat, 0, 0, 0, false);
    parent.add(wiperPivot);
    wipers.push(wiperPivot);

    // ── PUPITRE DE CONDUITE 3D ULTRA-DÉTAILLÉ (VISIBLE EN CABINE 1RE PERSONNE) ──
    const dashZ = noseZ - endSign * 0.78;
    addBox(parent, W - 0.34, 0.78, 0.62, 0, floorY + 0.42, dashZ, hullDark, 0, 0, 0, false);
    // Plan incliné du pupitre
    addBox(parent, W - 0.38, 0.08, 0.56, 0, floorY + 0.84, dashZ - endSign * 0.04, bogieDarkMat, endSign * 0.24, 0, 0, false);
    // Écran central de conduite lumineux
    const scr = new T.Mesh(geo(new T.PlaneGeometry(0.54, 0.26)), dashScreenMat);
    scr.position.set(0, floorY + 0.94, dashZ - endSign * 0.16);
    scr.rotation.set(-endSign * 0.45, endSign > 0 ? Math.PI : 0, 0);
    parent.add(scr);
    // Boutons poussoirs colorés lumineux sur le pupitre (Frein d'urgence rouge, Portes vert, Gong jaune, Survitesse)
    addBox(parent, 0.09, 0.08, 0.09, endSign * 0.42, floorY + 0.90, dashZ - endSign * 0.12, dashBrakeMat, 0, 0, 0, false);
    addBox(parent, 0.08, 0.05, 0.08, -endSign * 0.36, floorY + 0.89, dashZ - endSign * 0.12, dashDoorMat, 0, 0, 0, false);
    addBox(parent, 0.08, 0.05, 0.08, -endSign * 0.48, floorY + 0.89, dashZ - endSign * 0.12, dashOverspeedMat, 0, 0, 0, false);
    // Manipulateur de traction/frein 3D animé (côté gauche du conducteur)
    const leverPivot = new T.Group();
    leverPivot.position.set(endSign * 0.56, floorY + 0.88, dashZ - endSign * 0.16);
    addBox(leverPivot, 0.04, 0.24, 0.04, 0, 0.12, 0, steelMat, 0, 0, 0, false);
    addBox(leverPivot, 0.18, 0.055, 0.06, 0, 0.24, 0, stripeRed, 0, 0, 0, false);
    parent.add(leverPivot);
    levers.push(leverPivot);

    // Siège conducteur ergonomique + cloison vitrée de séparation cabine/voyageurs
    addBox(parent, 0.54, 0.10, 0.50, 0, floorY + 0.52, cabZ - endSign * 0.12, seatShellMat, 0, 0, 0, false);
    addBox(parent, 0.52, 0.68, 0.10, 0, floorY + 0.90, cabZ - endSign * 0.38, seatShellMat, 0, 0, 0, false);
    addBox(parent, 0.14, 0.48, 0.14, 0, floorY + 0.26, cabZ - endSign * 0.14, steelMat, 0, 0, 0, false);
    // Cloison vitrée cabine
    addBox(parent, W - 0.26, 0.95, 0.08, 0, floorY + 0.48, cabZ - endSign * 0.72, hullDark, 0, 0, 0, false);
    addBox(parent, W - 0.30, 1.55, 0.05, 0, floorY + 1.72, cabZ - endSign * 0.72, glassMat, 0, 0, 0, false);

    // Conducteur PNJ articulé en uniforme Blackowl Transit (masqué quand le joueur conduit)
    const driverRig = buildDetailedVehicleDriverMesh({
      role: 'tram',
      seed: lineId === 'T1' ? 7 + (endSign > 0 ? 0 : 1) : 19 + (endSign > 0 ? 0 : 1),
      scale: 0.96,
      geos: ownedGeos,
      mats: ownedMats,
    });
    const drv = driverRig.group;
    drv.position.set(0, floorY + 0.54, cabZ - endSign * 0.14);
    drv.rotation.y = endSign > 0 ? 0 : Math.PI;
    drv.userData.rig = driverRig;
    parent.add(drv);
    npcDrivers.push(drv);
  };

  const buildCarBody = (carIdx: 0 | 1 | 2, carLen: number, doorOffsets: readonly number[]) => {
    const car = new T.Group();
    car.name = `tram-car-${carIdx}`;

    // Plancher bas intégral + jupe latérale + pavillon toit + carénages climatisation
    addBox(car, W, 0.16, carLen, 0, floorY - 0.08, 0, hullDark);
    addBox(car, W - 0.12, 0.04, carLen - 0.1, 0, floorY, 0, floorMat, 0, 0, 0, false);
    addBox(car, W, 0.22, carLen, 0, roofY - 0.11, 0, hullIvory);
    addBox(car, W - 0.42, 0.24, carLen * 0.62, 0, roofY + 0.12, 0, roofMat); // Module HVAC toit

    // Liserés extérieurs latéraux (rouge T1 + filet or) + bas de caisse sous fenêtres
    for (const sx of [-1, 1] as const) {
      // Bas de caisse plein sous les baies vitrées (évite les zones de portes)
      const segments: [number, number][] = [];
      let cursor = -carLen / 2;
      const sortedDoors = [...doorOffsets].sort((a, b) => a - b);
      for (const dz of sortedDoors) {
        if (dz - 0.72 > cursor + 0.1) segments.push([cursor, dz - 0.72]);
        cursor = dz + 0.72;
      }
      if (carLen / 2 > cursor + 0.1) segments.push([cursor, carLen / 2]);

      for (const [z0, z1] of segments) {
        const len = z1 - z0;
        const cz = (z0 + z1) * 0.5;
        // Paroi basse extérieure + intérieure
        addBox(car, 0.09, 0.88, len, sx * (halfW - 0.045), floorY + 0.44, cz, hullIvory);
        addBox(car, 0.105, 0.14, len, sx * (halfW - 0.045), floorY + 0.54, cz, stripeRed, 0, 0, 0, false);
        addBox(car, 0.105, 0.04, len, sx * (halfW - 0.045), floorY + 0.64, cz, goldTrim, 0, 0, 0, false);
        // Grande baie vitrée panoramique transparente
        addBox(car, 0.04, 1.48, len - 0.06, sx * (halfW - 0.04), floorY + 1.62, cz, glassMat, 0, 0, 0, false);
        // Montants verticaux noirs encadrant les vitres
        addBox(car, 0.10, 1.56, 0.12, sx * (halfW - 0.05), floorY + 1.62, z0 + 0.06, hullDark);
        addBox(car, 0.10, 1.56, 0.12, sx * (halfW - 0.05), floorY + 1.62, z1 - 0.06, hullDark);
      }
      // Bandeau de toit latéral au-dessus des vitres et portes
      addBox(car, 0.10, 0.36, carLen, sx * (halfW - 0.05), roofY - 0.36, 0, hullDark);
    }

    // Portes doubles coulissantes sur les deux flancs
    for (const dz of doorOffsets) {
      addDoorPair(car, 'left', dz);
      addDoorPair(car, 'right', dz);
    }

    // ── INTÉRIEUR VOYAGEURS ULTRA-PRÉCIS (TOGGLE LOD) ──
    const detail = new T.Group();
    detail.name = `tram-interior-${carIdx}`;

    tramInteriorJobs.push(() => {
    // Bandeau lumineux LED central au plafond
    addBox(detail, 0.32, 0.04, carLen - 1.2, 0, roofY - 0.24, 0, interiorLightMat, 0, 0, 0, false);

    // Barres de maintien horizontales supérieures + poignées suspendues oscillantes
    for (const sx of [-0.52, 0.52]) {
      addBox(detail, 0.03, 0.03, carLen - 1.6, sx, roofY - 0.62, 0, steelMat, 0, 0, 0, false);
      const count = carIdx === 1 ? 3 : 2;
      for (let k = 0; k < count; k++) {
        const sz = ((k + 0.5) / count - 0.5) * (carLen - 3.2);
        const strap = new T.Group();
        strap.position.set(sx, roofY - 0.62, sz);
        addBox(strap, 0.025, 0.24, 0.025, 0, -0.12, 0, bogieDarkMat, 0, 0, 0, false);
        addBox(strap, 0.09, 0.09, 0.03, 0, -0.26, 0, stripeRed, 0, 0, 0, false);
        detail.add(strap);
        straps.push(strap);
      }
    }

    // Barres verticales inox près des portes + valideurs NFC lumineux + boutons arrêt demandé
    for (const dz of doorOffsets) {
      for (const sx of [-0.74, 0.74]) {
        addBox(detail, 0.035, bodyH - 0.3, 0.035, sx, floorY + (bodyH - 0.3) / 2, dz + 0.82, steelMat, 0, 0, 0, false);
        // Valideur de titre NFC avec voyant vert lumineux
        addBox(detail, 0.14, 0.24, 0.14, sx, floorY + 1.15, dz + 0.82, hullDark, 0, 0, 0, false);
        addBox(detail, 0.15, 0.08, 0.08, sx, floorY + 1.22, dz + 0.82, validatorGreenMat, 0, 0, 0, false);
        // Bouton « Arrêt demandé » jaune/rouge
        addBox(detail, 0.055, 0.11, 0.055, sx, floorY + 1.44, dz + 0.82, goldTrim, 0, 0, 0, false);
      }
      // Plan thermomètre lumineux de la Ligne T1 au-dessus de chaque porte
      for (const sx of [-1, 1] as const) {
        const mapMesh = new T.Mesh(geo(new T.PlaneGeometry(1.36, 0.24)), routeMapMat);
        mapMesh.position.set(sx * (halfW - 0.11), roofY - 0.42, dz);
        mapMesh.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        detail.add(mapMesh);
      }
    }

    // Affiches publicitaires & consignes encadrées sur les parois intérieures
    const posterZ = carIdx === 1 ? 0 : carIdx === 0 ? -1.8 : 1.8;
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const sx = sIdx === 0 ? -1 : 1;
      const pMat = posterMats[(carIdx * 2 + sIdx) % posterMats.length];
      addBox(detail, 0.03, 0.74, 0.56, sx * (halfW - 0.10), floorY + 1.52, posterZ, innerWallMat, 0, 0, 0, false);
      const pMesh = new T.Mesh(geo(new T.PlaneGeometry(0.48, 0.66)), pMat);
      pMesh.position.set(sx * (halfW - 0.12), floorY + 1.52, posterZ);
      pMesh.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      detail.add(pMesh);
    }

    // Écran suspendu d'information voyageurs au plafond
    addBox(detail, 0.88, 0.26, 0.08, 0, roofY - 0.48, 0, hullDark, 0, 0, 0, false);
    const infoFront = new T.Mesh(geo(new T.PlaneGeometry(0.80, 0.20)), destLedMat);
    infoFront.position.set(0, roofY - 0.48, 0.046);
    const infoBack = new T.Mesh(geo(new T.PlaneGeometry(0.80, 0.20)), destLedMat);
    infoBack.position.set(0, roofY - 0.48, -0.046);
    infoBack.rotation.y = Math.PI;
    detail.add(infoFront, infoBack);
    });

    // Sièges voyageurs ergonomiques (rangées gauche & droite hors zones de portes et cabines)
    const seatRows =
      carIdx === 0
        ? [-2.9, -1.7, -0.5]
        : carIdx === 1
          ? [-2.2, -1.0, 1.0, 2.2]
          : [0.5, 1.7, 2.9];
    for (let rIdx = 0; rIdx < seatRows.length; rIdx++) {
      const sz = seatRows[rIdx];
      if (doorOffsets.some((dz) => Math.abs(sz - dz) < 0.95)) continue;
      const face: 1 | -1 = rIdx % 2 === 0 ? 1 : -1;
      addSeat(detail, carIdx, -halfW + 0.42, sz, face, rIdx === 0 && carIdx === 1);
      addSeat(detail, carIdx, halfW - 0.42, sz, face, rIdx === 0 && carIdx === 1);
    }

    // Emplacements debout dans l'allée centrale
    for (const sz of [-1.2, 0.2, 1.4]) {
      if (carIdx === 0 && sz > 1.0) continue;
      if (carIdx === 2 && sz < -1.0) continue;
      passengerSlots.push({
        carIndex: carIdx,
        localX: (carIdx % 2 === 0 ? 0.18 : -0.18),
        localY: floorY,
        localZ: sz,
        facingYaw: Math.PI / 2,
        seated: false,
      });
    }

    car.add(detail);
    interiorDetails.push(detail);

    // Cabines conducteur aux extrémités des caisses 0 (avant +Z) et 2 (arrière -Z)
    if (carIdx === 0) buildCabin(car, 1, 0);
    if (carIdx === 2) buildCabin(car, -1, 1);

    // Pantographe articulé sur le toit de la caisse centrale (touche exactement CATENARY_Y = 5.15 m)
    if (carIdx === 1) {
      const pantoBaseY = roofY + 0.24; // 3,50 m
      const pantoSpanY = CATENARY_Y - pantoBaseY; // 1,65 m
      const halfSpan = pantoSpanY * 0.5;
      addBox(car, 0.95, 0.12, 1.15, 0, pantoBaseY, 0, bogieDarkMat);
      // Bras inférieur et supérieur en losange
      addBox(car, 0.06, 0.06, 1.45, 0, pantoBaseY + halfSpan * 0.5, -0.25, stripeRed, -0.58);
      addBox(car, 0.06, 0.06, 1.45, 0, pantoBaseY + halfSpan * 1.5, -0.25, stripeRed, 0.58);
      // Archet frotteur carbone touchant exactement CATENARY_Y (5,15 m)
      addBox(car, 1.38, 0.06, 0.14, 0, CATENARY_Y - 0.03, 0.15, steelMat);
      addBox(car, 1.18, 0.03, 0.08, 0, CATENARY_Y - 0.01, 0.15, bogieDarkMat);
    }

    root.add(car);
    return car;
  };

  const frontCar = buildCarBody(0, 7.6, [0.75]);
  const centerCar = buildCarBody(1, 6.0, [-1.45, 1.45]);
  const rearCar = buildCarBody(2, 7.6, [-0.75]);

  // ── 3. LES 2 SOUFFLETS D'INTERCIRCULATION ACCORDÉON ──
  const joints: T.Group[] = [];
  for (let j = 0; j < 2; j++) {
    const jg = new T.Group();
    jg.name = `tram-joint-${j}`;
    // 5 plis d'accordéon + plaque de plancher rotative intérieure
    for (let k = -2; k <= 2; k++) {
      addBox(jg, W - 0.14, bodyH - 0.08, 0.14, 0, floorY + bodyH / 2 - 0.02, k * 0.22, bellowsMat);
    }
    addBox(jg, W - 0.26, 0.05, 1.12, 0, floorY, 0, floorMat, 0, 0, 0, false);
    root.add(jg);
    joints.push(jg);
  }

  let wheelRot = 0;
  let wiperPhase = 0;
  let blinkPhase = 0;
  const pantographTopWorld = new T.Vector3();

  const updateVisual: TramVisual['updateVisual'] = (
    art,
    state,
    dt,
    eveningFactor,
    showInteriorDetail,
    isPlayerDriving,
    activeEnd
  ) => {
    // Positionnement exact des 4 bogies sur la spline de rail
    for (let i = 0; i < 4; i++) {
      const b = art.bogies[i];
      bogies[i].position.set(b.x, b.y, b.z);
      bogies[i].rotation.order = 'YXZ';
      bogies[i].rotation.set(-b.pitch, b.yaw, 0);
    }
    // Positionnement des 3 caisses articulées et 2 soufflets
    const carList = [frontCar, centerCar, rearCar];
    for (let i = 0; i < 3; i++) {
      const c = art.cars[i];
      carList[i].position.set(c.x, c.y, c.z);
      carList[i].rotation.order = 'YXZ';
      carList[i].rotation.set(-c.pitch, c.yaw, 0);
    }
    for (let i = 0; i < 2; i++) {
      const j = art.joints[i];
      joints[i].position.set(j.x, j.y, j.z);
      joints[i].rotation.order = 'YXZ';
      joints[i].rotation.set(-j.pitch, j.yaw, 0);
    }

    // Rotation géométriquement exacte des 16 roues (sans aucun glissement sur le rail !)
    wheelRot += (state.speed * dt) / TRAM_WHEEL_RADIUS;
    for (const w of wheels) w.rotation.x = wheelRot;

    // Ouverture/fermeture des portes coulissantes + marchepieds + voyants LED
    blinkPhase += dt;
    const closingL = !state.doorsLeftTarget && state.doorsLeft > 0.03;
    const closingR = !state.doorsRightTarget && state.doorsRight > 0.03;
    const blink = Math.sin(blinkPhase * 12) > 0;
    doorLedLeft.color.setHex(closingL ? 0xff4433 : 0x3ef095);
    doorLedLeft.emissive.setHex(closingL ? 0xff2c1e : 0x2de084);
    doorLedLeft.emissiveIntensity = closingL ? (blink ? 3.8 : 0.3) : state.doorsLeft > 0.05 ? 2.4 : 0.15;
    doorLedRight.color.setHex(closingR ? 0xff4433 : 0x3ef095);
    doorLedRight.emissive.setHex(closingR ? 0xff2c1e : 0x2de084);
    doorLedRight.emissiveIntensity = closingR ? (blink ? 3.8 : 0.3) : state.doorsRight > 0.05 ? 2.4 : 0.15;

    for (const d of doorsLeft) {
      const slide = state.doorsLeft * 0.58;
      d.leafA.position.z = d.baseZ + 0.35 + slide;
      d.leafB.position.z = d.baseZ - 0.35 - slide;
      d.step.position.x = halfW - 0.08 + state.doorsLeft * 0.16;
    }
    for (const d of doorsRight) {
      const slide = state.doorsRight * 0.58;
      d.leafA.position.z = d.baseZ + 0.35 + slide;
      d.leafB.position.z = d.baseZ - 0.35 - slide;
      d.step.position.x = -(halfW - 0.08 + state.doorsRight * 0.16);
    }

    // Phares & feux arrière selon cabine active et réglage phares
    const headIntensity = state.headlights ? 2.8 + eveningFactor * 2.4 : 0.15;
    const tailIntensity = 2.4 + eveningFactor * 1.4;
    frontHeadlightMat.emissiveIntensity = activeEnd === 0 ? headIntensity : 0.12;
    frontTaillightMat.emissiveIntensity = activeEnd === 0 ? 0.12 : tailIntensity;
    rearHeadlightMat.emissiveIntensity = activeEnd === 1 ? headIntensity : 0.12;
    rearTaillightMat.emissiveIntensity = activeEnd === 1 ? 0.12 : tailIntensity;

    // Éclairage intérieur chaleureux
    interiorLightMat.emissiveIntensity = 0.9 + eveningFactor * 2.2;

    // Animation des détails intérieurs (LOD) : poignées oscillantes, manipulateurs 3D, essuie-glaces
    if (showInteriorDetail && tramInteriorJobs.length) {
      for (const job of tramInteriorJobs) job();
      tramInteriorJobs.length = 0;
    }
    for (const d of interiorDetails) d.visible = showInteriorDetail;
    if (showInteriorDetail) {
      for (const s of straps) s.rotation.x = state.strapSwing;
      const leverPitch = (state.notch / 5) * 0.52;
      levers[0].rotation.x = leverPitch;
      levers[1].rotation.x = -leverPitch;
      dashOverspeedMat.emissiveIntensity = state.overspeed ? (blink ? 4.2 : 0.4) : 0.12;
      dashDoorMat.emissiveIntensity = state.doorsLeft > 0.02 || state.doorsRight > 0.02 ? 3.2 : 0.25;
      dashBrakeMat.emissiveIntensity = state.emergencyBrake ? 4.4 : state.notch < 0 ? 1.8 : 0.15;
    }

    if (state.wipers) {
      wiperPhase += dt * 4.2;
      const ang = Math.sin(wiperPhase) * 0.65;
      for (const wp of wipers) wp.rotation.z = ang;
    } else {
      for (const wp of wipers) wp.rotation.z *= 0.85;
    }

    // Visibilité et posture conducteur PNJ (affiché uniquement dans la cabine active des rames IA)
    npcDrivers[0].visible = !isPlayerDriving && activeEnd === 0;
    npcDrivers[1].visible = !isPlayerDriving && activeEnd === 1;
    const activeDriverRig = npcDrivers[activeEnd]?.userData?.rig as DetailedDriverRig | undefined;
    if (activeDriverRig && !isPlayerDriving) {
      const notchOffset = (state.notch / 5) * 0.24;
      activeDriverRig.leftArmPivot.rotation.x = activeDriverRig.baseLeftArmPitch - notchOffset;
      activeDriverRig.rightArmPivot.rotation.x = activeDriverRig.baseRightArmPitch + notchOffset * 0.5;
    }

    // Position monde du sommet du pantographe (pour étincelles électriques en courbe)
    pantographTopWorld.set(art.cars[1].x, CATENARY_Y, art.cars[1].z);
  };

  return {
    root,
    bogies: bogies as [T.Group, T.Group, T.Group, T.Group],
    cars: [frontCar, centerCar, rearCar],
    joints: joints as [T.Group, T.Group],
    wheels,
    doorsLeft,
    doorsRight,
    doorLedLeft,
    doorLedRight,
    frontHeadlightMat,
    frontTaillightMat,
    rearHeadlightMat,
    rearTaillightMat,
    interiorLightMat,
    levers: levers as [T.Group, T.Group],
    dashOverspeedMat,
    dashDoorMat,
    dashBrakeMat,
    straps,
    wipers,
    interiorDetails,
    npcDrivers: npcDrivers as [T.Group, T.Group],
    passengerSlots,
    cabEyeLocal: [
      { x: 0, y: floorY + 1.56, z: 2.38 },
      { x: 0, y: floorY + 1.56, z: -2.38 },
    ],
    pantographTopWorld,
    updateVisual,
    setDestinationText,
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTex) t.dispose();
      sharedTextures.release();
    },
  };
}
