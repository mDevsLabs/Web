/**
 * ============================================================================
 * ARCHITECTURE SPATIALE DE LA VILLA DU JOUEUR (2 ÉTAGES · ALLÉE · GARAGE)
 * ============================================================================
 *
 * Module pur TypeScript (zéro import Three.js) définissant la propriété du
 * joueur dans le quartier principal `owl` (îlot 4,4, quadrant Sud-Est) :
 *  - Villa 2 étages (`FLOOR_HEIGHT = 3.6 m`) : Salon, Cuisine, Arsenal, Garage
 *    2 places au RDC ; Chambre principale, Chambre sport, Bureau + balcon,
 *    Salle de bain et Dressing (boutique) à l'étage ;
 *  - Escalier central ouvert avec trémie & garde-corps (compatible `verticalStep`) ;
 *  - Mobilier solide + plans horizontaux de support pour la physique d'objets ;
 *  - Allée carrossable raccordée à l'avenue Sud (`z = 120`), boîte aux lettres,
 *    terrasse, clôtures et éclairages extérieurs.
 */

import type { Prop, Vec3 } from '../types.ts';

export const PLAYER_HOUSE_ID = 'owl-player-house';
export const PLAYER_HOUSE_NAME = 'VILLA DU JOUEUR';
export const HOUSE_FLOOR_HEIGHT = 3.6;
export const HOUSE_GROUND_Y = 0.08;
export const HOUSE_UPPER_Y = HOUSE_FLOOR_HEIGHT; // 3.60

export const HOUSE_CENTER_X = 87.5;
export const HOUSE_CENTER_Z = 83.0;
export const HOUSE_WIDTH = 27.0; // x: [74.0 .. 101.0]
export const HOUSE_DEPTH = 18.0; // z: [74.0 .. 92.0]

export const HOUSE_STAIR_SPEC = {
  steps: 20,
  minX: 86.25,
  maxX: 88.75,
  zStart: 83.4,
  zEnd: 76.4,
} as const;

export interface HouseStairRailPostSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  stepTopY: number;
  bottomY: number;
  topY: number;
}

export interface HouseStairRailSideSpec {
  x: number;
  rail: {
    w: number;
    h: number;
    d: number;
    x: number;
    y: number;
    z: number;
    rx: number;
    zStart: number;
    zEnd: number;
    yStart: number;
    yEnd: number;
  };
  posts: HouseStairRailPostSpec[];
}

/**
 * Calcule la géométrie exacte des 2 rambardes latérales de l'escalier central
 * (potelets noirs posés sur les marches et main courante inclinée selon `rx` juste au-dessus).
 */
export function getPlayerHouseStairRailingSpec(): HouseStairRailSideSpec[] {
  const { steps, minX, maxX, zStart, zEnd } = HOUSE_STAIR_SPEC;
  const run = zStart - zEnd;
  const stepDepth = run / steps;
  const stepRise = HOUSE_FLOOR_HEIGHT / steps;
  const slope = HOUSE_FLOOR_HEIGHT / run;
  const railPitch = Math.atan2(HOUSE_FLOOR_HEIGHT, run);
  const railW = 0.06;
  const railH = 0.06;
  const postSize = 0.04;
  const railClearance = 0.9;
  // Demi-épaisseur verticale d'une barre inclinée de `railPitch` autour de X.
  const railHalfVertical = railH / 2 / Math.cos(railPitch);
  const overhangZ = 0.12;
  const railZStart = zStart - 0.5 * stepDepth + overhangZ;
  const railZEnd = zStart - (steps - 0.5) * stepDepth - overhangZ;
  const railMidZ = (railZStart + railZEnd) / 2;
  const railLength = (railZStart - railZEnd) / Math.cos(railPitch);
  const stepLineY = (z: number) => stepRise + (zStart - 0.5 * stepDepth - z) * slope;
  const railCenterY = (z: number) => stepLineY(z) + railClearance;
  const postSteps = [0, 5, 10, 15, steps - 1];

  return [minX + 0.05, maxX - 0.05].map((railX) => {
    const posts = postSteps.map((stepIdx) => {
      const bz = zStart - (stepIdx + 0.5) * stepDepth;
      const stepTopY = (stepIdx + 1) * stepRise;
      const bottomY = stepTopY - 0.02;
      const railUnderY = railCenterY(bz) - railHalfVertical;
      // Ancre le haut du potelet dans la sous-face inclinée de la main courante (sans dépasser au-dessus).
      const topY = railUnderY + 0.012;
      const h = topY - bottomY;
      return {
        x: railX,
        y: (bottomY + topY) / 2,
        z: bz,
        w: postSize,
        h,
        d: postSize,
        stepTopY,
        bottomY,
        topY,
      };
    });

    return {
      x: railX,
      rail: {
        w: railW,
        h: railH,
        d: railLength,
        x: railX,
        y: railCenterY(railMidZ),
        z: railMidZ,
        rx: railPitch,
        zStart: railZStart,
        zEnd: railZEnd,
        yStart: railCenterY(railZStart),
        yEnd: railCenterY(railZEnd),
      },
      posts,
    };
  });
}

export type HouseRoomId =
  | 'entree'
  | 'salon'
  | 'cuisine'
  | 'arsenal'
  | 'garage'
  | 'bureau'
  | 'chambre'
  | 'chambre_sport'
  | 'salle_de_bain'
  | 'dressing'
  | 'exterieur';

export interface HouseRoomSpec {
  id: HouseRoomId;
  label: string;
  floor: 0 | 1;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  lightPos: Vec3;
}

export interface HouseSupportSurface {
  id: string;
  room: HouseRoomId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export type HomeTeleportTarget = 'entree' | 'garage';

export interface HouseLotZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  driveway: { x: number; z: number; w: number; d: number; minX: number; maxX: number; minZ: number; maxZ: number };
  walkway: { x: number; z: number; w: number; d: number };
  patio: { x: number; z: number; w: number; d: number };
  mailbox: Vec3;
  garageDoorCenter: Vec3;
  garageDoorWidth: number;
  garageDoorHeight: number;
  garageBays: readonly [
    { index: 0; x: number; y: number; z: number; rotY: number; label: string },
    { index: 1; x: number; y: number; z: number; rotY: number; label: string },
  ];
  drivewayDelivery: { x: number; y: number; z: number; rotY: number };
  homeSpawn: Vec3;
  garageSpawn: Vec3;
}

export const PLAYER_HOUSE_LOT: HouseLotZone = {
  minX: 70.8,
  maxX: 109.2,
  minZ: 71.2,
  maxZ: 110.5,
  driveway: {
    x: 95.9,
    z: 102.5,
    w: 7.8,
    d: 21.0, // z = 92.0 -> 113.0 (rejoint le bord de chaussée de z = 120 élargie à 14 m)
    minX: 92.0,
    maxX: 99.8,
    minZ: 92.0,
    maxZ: 113.0,
  },
  walkway: {
    x: 87.5,
    z: 101.25,
    w: 2.6,
    d: 18.5, // z = 92.0 -> 110.5
  },
  patio: {
    x: 78.6,
    z: 96.4,
    w: 7.8,
    d: 5.2,
  },
  mailbox: { x: 90.2, y: 0, z: 109.6 },
  garageDoorCenter: { x: 95.9, y: 0, z: 91.86 },
  garageDoorWidth: 7.8,
  garageDoorHeight: 3.05,
  garageBays: [
    { index: 0, x: 93.7, y: 0.08, z: 86.4, rotY: 0, label: 'Place 1 (Gauche)' },
    { index: 1, x: 98.1, y: 0.08, z: 86.4, rotY: 0, label: 'Place 2 (Droite)' },
  ],
  drivewayDelivery: { x: 95.9, y: 0.05, z: 102.5, rotY: 0 },
  homeSpawn: { x: 87.5, y: 0.08, z: 89.2 },
  garageSpawn: { x: 95.9, y: 0.08, z: 90.2 },
};

export const HOUSE_ROOMS: readonly HouseRoomSpec[] = [
  { id: 'entree', label: 'Hall & Escalier', floor: 0, minX: 84.0, maxX: 91.0, minZ: 74.3, maxZ: 91.7, lightPos: { x: 87.5, y: 3.22, z: 87.6 } },
  { id: 'salon', label: 'Salon', floor: 0, minX: 74.3, maxX: 84.0, minZ: 83.0, maxZ: 91.7, lightPos: { x: 78.8, y: 3.22, z: 87.4 } },
  { id: 'cuisine', label: 'Cuisine', floor: 0, minX: 74.3, maxX: 84.0, minZ: 74.3, maxZ: 83.0, lightPos: { x: 78.8, y: 3.22, z: 78.6 } },
  { id: 'arsenal', label: 'Arsenal', floor: 0, minX: 91.0, maxX: 100.7, minZ: 74.3, maxZ: 81.0, lightPos: { x: 95.8, y: 3.22, z: 77.6 } },
  { id: 'garage', label: 'Garage', floor: 0, minX: 91.0, maxX: 100.7, minZ: 81.0, maxZ: 91.7, lightPos: { x: 95.9, y: 3.22, z: 86.4 } },
  { id: 'bureau', label: 'Bureau', floor: 1, minX: 83.5, maxX: 91.5, minZ: 86.6, maxZ: 91.7, lightPos: { x: 87.5, y: 6.9, z: 89.2 } },
  { id: 'chambre', label: 'Chambre principale', floor: 1, minX: 74.3, maxX: 83.5, minZ: 82.8, maxZ: 91.7, lightPos: { x: 78.8, y: 6.9, z: 87.4 } },
  { id: 'chambre_sport', label: 'Chambre & Sport', floor: 1, minX: 74.3, maxX: 83.5, minZ: 74.3, maxZ: 82.8, lightPos: { x: 78.8, y: 6.9, z: 78.5 } },
  { id: 'salle_de_bain', label: 'Salle de bain', floor: 1, minX: 91.5, maxX: 100.7, minZ: 74.3, maxZ: 82.8, lightPos: { x: 96.0, y: 6.9, z: 78.5 } },
  { id: 'dressing', label: 'Dressing (Boutique)', floor: 1, minX: 91.5, maxX: 100.7, minZ: 82.8, maxZ: 91.7, lightPos: { x: 96.0, y: 6.9, z: 87.4 } },
  { id: 'exterieur', label: 'Jardin & Allée', floor: 0, minX: 70.8, maxX: 109.2, minZ: 92.0, maxZ: 112.5, lightPos: { x: 87.5, y: 3.1, z: 92.4 } },
];

export interface HouseWallSwitchSpec {
  id: string;
  room: HouseRoomId;
  label: string;
  floor: 0 | 1;
  x: number;
  y: number;
  z: number;
  wallAxis: 'x' | 'z';
}

/** Interrupteurs muraux 3D & interactifs `[E]` partagés entre physique et rendu. */
export const HOUSE_WALL_SWITCHES: readonly HouseWallSwitchSpec[] = [
  { id: 'hi-sw-entree', room: 'entree', label: 'INTERRUPTEUR · HALL D’ENTRÉE', floor: 0, x: 84.18, y: 1.25, z: 89.6, wallAxis: 'x' },
  { id: 'hi-sw-salon', room: 'salon', label: 'INTERRUPTEUR · SALON', floor: 0, x: 83.88, y: 1.25, z: 83.85, wallAxis: 'x' },
  { id: 'hi-sw-cuisine', room: 'cuisine', label: 'INTERRUPTEUR · CUISINE', floor: 0, x: 83.88, y: 1.25, z: 79.45, wallAxis: 'x' },
  { id: 'hi-sw-arsenal', room: 'arsenal', label: 'INTERRUPTEUR · ARSENAL', floor: 0, x: 91.12, y: 1.25, z: 79.45, wallAxis: 'x' },
  { id: 'hi-sw-garage', room: 'garage', label: 'INTERRUPTEUR · GARAGE', floor: 0, x: 91.12, y: 1.25, z: 86.35, wallAxis: 'x' },
  { id: 'hi-sw-ext', room: 'exterieur', label: 'INTERRUPTEUR · PORCHE & ALLÉE', floor: 0, x: 84.85, y: 1.25, z: 92.03, wallAxis: 'z' },
  { id: 'hi-sw-chambre', room: 'chambre', label: 'INTERRUPTEUR · CHAMBRE', floor: 1, x: 83.38, y: HOUSE_UPPER_Y + 1.25, z: 83.55, wallAxis: 'x' },
  { id: 'hi-sw-sport', room: 'chambre_sport', label: 'INTERRUPTEUR · CHAMBRE SPORT', floor: 1, x: 83.38, y: HOUSE_UPPER_Y + 1.25, z: 79.45, wallAxis: 'x' },
  { id: 'hi-sw-sdb', room: 'salle_de_bain', label: 'INTERRUPTEUR · SALLE DE BAIN', floor: 1, x: 91.62, y: HOUSE_UPPER_Y + 1.25, z: 79.45, wallAxis: 'x' },
  { id: 'hi-sw-dressing', room: 'dressing', label: 'INTERRUPTEUR · DRESSING', floor: 1, x: 91.62, y: HOUSE_UPPER_Y + 1.25, z: 83.55, wallAxis: 'x' },
  { id: 'hi-sw-bureau', room: 'bureau', label: 'INTERRUPTEUR · BUREAU', floor: 1, x: 85.95, y: HOUSE_UPPER_Y + 1.25, z: 86.72, wallAxis: 'z' },
];

/** Indique dans quelle pièce se trouve une position `(x, y, z)`, ou `null` hors de la maison. */
export function roomAtHousePosition(pos: Vec3): HouseRoomSpec | null {
  if (
    pos.x < PLAYER_HOUSE_LOT.minX ||
    pos.x > PLAYER_HOUSE_LOT.maxX ||
    pos.z < PLAYER_HOUSE_LOT.minZ ||
    pos.z > PLAYER_HOUSE_LOT.maxZ
  ) {
    return null;
  }
  const inMainHouse = pos.x >= 74.0 && pos.x <= 101.0 && pos.z >= 74.0 && pos.z <= 92.0;
  if (!inMainHouse) {
    return HOUSE_ROOMS[HOUSE_ROOMS.length - 1];
  }
  const floor: 0 | 1 = pos.y >= 2.7 ? 1 : 0;
  for (const room of HOUSE_ROOMS) {
    if (room.id === 'exterieur') continue;
    if (room.floor !== floor) continue;
    if (pos.x >= room.minX && pos.x <= room.maxX && pos.z >= room.minZ && pos.z <= room.maxZ) {
      return room;
    }
  }
  return floor === 1 ? HOUSE_ROOMS[5] : HOUSE_ROOMS[0];
}

/** Vrai si une coordonnée tombe dans le couloir de l'allée carrossable de la villa. */
export function isInPlayerDriveway(x: number, z: number, pad = 0.8): boolean {
  const dw = PLAYER_HOUSE_LOT.driveway;
  return x >= dw.minX - pad && x <= dw.maxX + pad && z >= dw.minZ - pad && z <= dw.maxZ + pad;
}

function segCrossesH(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  zLine: number,
  minX: number,
  maxX: number,
  allowA?: readonly [number, number],
  allowB?: readonly [number, number]
): boolean {
  const dz = bz - az;
  if (Math.abs(dz) < 1e-6) return Math.abs(az - zLine) < 0.05 && Math.max(ax, bx) >= minX && Math.min(ax, bx) <= maxX;
  const t = (zLine - az) / dz;
  if (t < 0 || t > 1) return false;
  const cx = ax + t * (bx - ax);
  if (cx < minX || cx > maxX) return false;
  if (allowA && cx >= allowA[0] && cx <= allowA[1]) return false;
  if (allowB && cx >= allowB[0] && cx <= allowB[1]) return false;
  return true;
}

function segCrossesV(ax: number, az: number, bx: number, bz: number, xLine: number, minZ: number, maxZ: number): boolean {
  const dx = bx - ax;
  if (Math.abs(dx) < 1e-6) return Math.abs(ax - xLine) < 0.05 && Math.max(az, bz) >= minZ && Math.min(az, bz) <= maxZ;
  const t = (xLine - ax) / dx;
  if (t < 0 || t > 1) return false;
  const cz = az + t * (bz - az);
  return cz >= minZ && cz <= maxZ;
}

/**
 * Vrai si un segment 2D traverse une clôture ou un mur extérieur de la villa
 * en dehors de ses portails et entrées Sud autorisés.
 */
export function crossesPlayerHousePerimeter(ax: number, az: number, bx: number, bz: number): boolean {
  const { minX, maxX, minZ } = PLAYER_HOUSE_LOT;
  const fenceZ = 110.5; // Doit rester aligné sur la clôture Sud posée dans getPlayerHouseStructureBoxes()
  if (
    Math.max(ax, bx) < minX ||
    Math.min(ax, bx) > maxX ||
    Math.max(az, bz) < minZ ||
    Math.min(az, bz) > fenceZ
  ) {
    return false;
  }
  if (
    segCrossesH(ax, az, bx, bz, minZ, minX, maxX) ||
    segCrossesV(ax, az, bx, bz, minX, minZ, fenceZ) ||
    segCrossesV(ax, az, bx, bz, maxX, minZ, fenceZ) ||
    segCrossesH(ax, az, bx, bz, fenceZ, minX, maxX, [86.0, 89.0], [92.2, 99.8])
  ) {
    return true;
  }
  const hx0 = 74.0;
  const hx1 = 101.0;
  const hz0 = 74.0;
  const hz1 = 92.0;
  return (
    segCrossesH(ax, az, bx, bz, hz0, hx0, hx1) ||
    segCrossesV(ax, az, bx, bz, hx0, hz0, hz1) ||
    segCrossesV(ax, az, bx, bz, hx1, hz0, hz1) ||
    segCrossesH(ax, az, bx, bz, hz1, hx0, hx1, [86.4, 88.6], [92.1, 99.7])
  );
}

export interface HouseWallBox {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  kind?: string;
  /** Couleur de rendu facultative ou rôle architectural. */
  role: 'ext_wall' | 'int_wall' | 'slab' | 'stair' | 'railing' | 'roof' | 'balcony' | 'fence' | 'furniture';
  room?: HouseRoomId;
  topWalkable?: boolean;
  supportSurface?: boolean;
  /** Volume purement physique (le rendu 3D détaillé est dessiné par un spec dédié). */
  collisionOnly?: boolean;
}

/** Liste complète et déterministe des volumes structurels + meubles solides de la villa. */
export function getPlayerHouseStructureBoxes(): HouseWallBox[] {
  const boxes: HouseWallBox[] = [];
  const wallT = 0.28;
  const iWallT = 0.22;
  const x0 = HOUSE_CENTER_X - HOUSE_WIDTH / 2; // 74.0
  const x1 = HOUSE_CENTER_X + HOUSE_WIDTH / 2; // 101.0
  const z0 = HOUSE_CENTER_Z - HOUSE_DEPTH / 2; // 74.0
  const z1 = HOUSE_CENTER_Z + HOUSE_DEPTH / 2; // 92.0
  const hTotal = HOUSE_FLOOR_HEIGHT * 2; // 7.2

  const add = (
    rx0: number,
    rx1: number,
    rz0: number,
    rz1: number,
    y: number,
    h: number,
    role: HouseWallBox['role'],
    opts?: { room?: HouseRoomId; topWalkable?: boolean; supportSurface?: boolean; collisionOnly?: boolean }
  ) => {
    const w = rx1 - rx0;
    const d = rz1 - rz0;
    if (w <= 0.04 || d <= 0.04 || h <= 0.04) return;
    boxes.push({
      x: (rx0 + rx1) / 2,
      z: (rz0 + rz1) / 2,
      y,
      w,
      d,
      h,
      role,
      room: opts?.room,
      topWalkable: opts?.topWalkable,
      supportSurface: opts?.supportSurface,
      collisionOnly: opts?.collisionOnly,
    });
  };

  // ── 1. MURS EXTÉRIEURS (RDC + 1er ÉTAGE avec larges baies vitrées) ──
  // Mur Nord (z = z0 .. z0+wallT) : allège 1.0 + linteau supérieur + trumeaux
  for (const f of [0, 1] as const) {
    const fy = f * HOUSE_FLOOR_HEIGHT;
    add(x0, x1, z0, z0 + wallT, fy, 1.0, 'ext_wall');
    add(x0, x1, z0, z0 + wallT, fy + 2.55, HOUSE_FLOOR_HEIGHT - 2.55, 'ext_wall');
    for (const px of [74.0, 79.4, 83.8, 91.0, 96.4, 100.3]) {
      add(px, Math.min(x1, px + 0.72), z0, z0 + wallT, fy + 1.0, 1.55, 'ext_wall');
    }
  }

  // Mur Ouest (x = x0 .. x0+wallT) & Mur Est (x = x1-wallT .. x1)
  for (const [wx0, wx1] of [
    [x0, x0 + wallT],
    [x1 - wallT, x1],
  ] as const) {
    for (const f of [0, 1] as const) {
      const fy = f * HOUSE_FLOOR_HEIGHT;
      add(wx0, wx1, z0, z1, fy, 1.0, 'ext_wall');
      add(wx0, wx1, z0, z1, fy + 2.55, HOUSE_FLOOR_HEIGHT - 2.55, 'ext_wall');
      for (const pz of [74.0, 78.4, 82.8, 87.2, 91.3]) {
        add(wx0, wx1, pz, Math.min(z1, pz + 0.7), fy + 1.0, 1.55, 'ext_wall');
      }
    }
  }

  // Mur Sud RDC (z = z1-wallT .. z1) : Porte d'entrée [86.3..88.7], Porte garage [92.0..99.8]
  const sz0 = z1 - wallT;
  const sz1 = z1;
  // Gauche du salon jusqu'à porte d'entrée (avec fenêtre salon x: [76.2..81.6])
  add(74.0, 86.3, sz0, sz1, 0, 1.0, 'ext_wall');
  add(74.0, 86.3, sz0, sz1, 2.55, HOUSE_FLOOR_HEIGHT - 2.55, 'ext_wall');
  add(74.0, 76.2, sz0, sz1, 1.0, 1.55, 'ext_wall');
  add(81.6, 86.3, sz0, sz1, 1.0, 1.55, 'ext_wall');
  // Linteau au-dessus de la porte d'entrée
  add(86.3, 88.7, sz0, sz1, 2.85, HOUSE_FLOOR_HEIGHT - 2.85, 'ext_wall');
  // Trumeau entre porte d'entrée et porte du garage
  add(88.7, 92.0, sz0, sz1, 0, HOUSE_FLOOR_HEIGHT, 'ext_wall');
  // Linteau au-dessus de l'ouverture du garage 2 places
  add(92.0, 99.8, sz0, sz1, PLAYER_HOUSE_LOT.garageDoorHeight, HOUSE_FLOOR_HEIGHT - PLAYER_HOUSE_LOT.garageDoorHeight, 'ext_wall');
  // Pilier droit du garage
  add(99.8, 101.0, sz0, sz1, 0, HOUSE_FLOOR_HEIGHT, 'ext_wall');

  // Mur Sud 1er Étage : porte-fenêtre sur Balcon [86.4..88.6] + baies vitrées Chambres & Dressing
  const fy1 = HOUSE_FLOOR_HEIGHT;
  add(74.0, 86.4, sz0, sz1, fy1, 1.0, 'ext_wall');
  add(88.6, 101.0, sz0, sz1, fy1, 1.0, 'ext_wall');
  add(74.0, 101.0, sz0, sz1, fy1 + 2.55, HOUSE_FLOOR_HEIGHT - 2.55, 'ext_wall');
  add(86.4, 88.6, sz0, sz1, fy1 + 2.55, HOUSE_FLOOR_HEIGHT - 2.55, 'ext_wall');
  for (const px of [74.0, 79.4, 83.4, 85.7, 88.6, 91.5, 96.4, 100.3]) {
    add(px, Math.min(x1, px + 0.7), sz0, sz1, fy1 + 1.0, 1.55, 'ext_wall');
  }

  // ── 2. DALLE DU 1ER ÉTAGE (AVEC TRÉMIE D'ESCALIER OUVERTE) & BALCON ──
  const slabY = HOUSE_FLOOR_HEIGHT - 0.22; // 3.38
  const slabH = 0.22;
  // Trémie d'escalier : x ∈ [85.9..89.1], z ∈ [76.4..83.6]
  add(x0 + 0.14, 85.9, z0 + 0.14, z1 - 0.14, slabY, slabH, 'slab', { topWalkable: true, supportSurface: true });
  add(89.1, x1 - 0.14, z0 + 0.14, z1 - 0.14, slabY, slabH, 'slab', { topWalkable: true, supportSurface: true });
  add(85.9, 89.1, z0 + 0.14, 76.4, slabY, slabH, 'slab', { topWalkable: true, supportSurface: true });
  add(85.9, 89.1, 83.6, z1 - 0.14, slabY, slabH, 'slab', { topWalkable: true, supportSurface: true });

  // Balcon Sud du Bureau (z: [92.0..93.6], x: [83.5..91.5]) + garde-corps
  add(83.5, 91.5, z1, z1 + 1.6, slabY, 0.22, 'balcony', { topWalkable: true, supportSurface: true });
  add(83.5, 91.5, z1 + 1.5, z1 + 1.6, fy1, 0.96, 'railing');
  add(83.5, 83.6, z1, z1 + 1.6, fy1, 0.96, 'railing');
  add(91.4, 91.5, z1, z1 + 1.6, fy1, 0.96, 'railing');

  // Garde-corps autour de la trémie d'escalier à l'étage + raccords hauts & rampes d'escalier solides
  add(85.88, 86.02, 76.4, 83.62, fy1, 0.95, 'railing');
  add(88.98, 89.12, 76.4, 83.62, fy1, 0.95, 'railing');
  add(85.88, 89.12, 83.52, 83.66, fy1, 0.95, 'railing');
  // Fermeture physique latérale au débouché haut de l'escalier (comble l'écart x=[86.02..86.30] et [88.70..88.98])
  add(85.88, 86.37, 76.34, 76.50, fy1, 1.02, 'railing', { collisionOnly: true });
  add(88.63, 89.12, 76.34, 76.50, fy1, 1.02, 'railing', { collisionOnly: true });

  // ── 3. ESCALIER CENTRAL PRATICABLE (RDC -> Étage, 20 marches douces) ──
  const { steps: stairSteps, minX: stairMinX, maxX: stairMaxX, zStart: stairZStart, zEnd: stairZEnd } = HOUSE_STAIR_SPEC;
  const stepDepth = (stairZStart - stairZEnd) / stairSteps; // 0.35 m
  const stepThick = Math.max(0.28, HOUSE_FLOOR_HEIGHT / stairSteps + 0.08);
  const stairSlope = HOUSE_FLOOR_HEIGHT / (stairZStart - stairZEnd);
  const stepLineY = (z: number) => HOUSE_FLOOR_HEIGHT / stairSteps + (stairZStart - 0.5 * stepDepth - z) * stairSlope;
  for (let s = 0; s < stairSteps; s++) {
    const topY = ((s + 1) * HOUSE_FLOOR_HEIGHT) / stairSteps;
    const botY = Math.max(0, topY - stepThick);
    const szA = stairZStart - (s + 1) * stepDepth;
    const szB = stairZStart - s * stepDepth + 0.02;
    add(stairMinX, stairMaxX, szA, szB, botY, topY - botY, 'stair', { topWalkable: true });

    // Colliders continus des deux rembardes d'escalier (bloquent passage, caméra, objets ET tirs sans boucher le passage sous l'escalier)
    const railBotY = s < 5 ? 0 : Math.max(0, topY - 0.14);
    const railTopY = Math.min(HOUSE_FLOOR_HEIGHT + 1.08, stepLineY(szA) + 1.1);
    const railSpanH = railTopY - railBotY;
    add(stairMinX - 0.02, stairMinX + 0.12, szA - 0.03, szB + 0.02, railBotY, railSpanH, 'railing', { collisionOnly: true });
    add(stairMaxX - 0.12, stairMaxX + 0.02, szA - 0.03, szB + 0.02, railBotY, railSpanH, 'railing', { collisionOnly: true });
  }

  // ── 4. CLOISONS INTÉRIEURES DU RDC (y = 0..3.38) ──
  // Séparation Ouest (Cuisine/Salon) <-> Hall central à x = 84.0
  add(84.0 - iWallT / 2, 84.0 + iWallT / 2, z0 + wallT, 76.8, 0, slabY, 'int_wall');
  add(84.0 - iWallT / 2, 84.0 + iWallT / 2, 76.8, 79.2, 2.65, slabY - 2.65, 'int_wall'); // porte cuisine
  add(84.0 - iWallT / 2, 84.0 + iWallT / 2, 79.2, 84.2, 0, slabY, 'int_wall');
  // Grande arche ouverte Salon <-> Hall entre z = 84.2 et 89.8 !
  add(84.0 - iWallT / 2, 84.0 + iWallT / 2, 84.2, 89.8, 2.75, slabY - 2.75, 'int_wall');
  add(84.0 - iWallT / 2, 84.0 + iWallT / 2, 89.8, z1 - wallT, 0, slabY, 'int_wall');

  // Séparation Est Hall <-> Arsenal/Garage à x = 91.0
  add(91.0 - iWallT / 2, 91.0 + iWallT / 2, z0 + wallT, 76.8, 0, slabY, 'int_wall');
  add(91.0 - iWallT / 2, 91.0 + iWallT / 2, 76.8, 79.2, 2.65, slabY - 2.65, 'int_wall'); // porte Arsenal
  add(91.0 - iWallT / 2, 91.0 + iWallT / 2, 79.2, 83.6, 0, slabY, 'int_wall');
  add(91.0 - iWallT / 2, 91.0 + iWallT / 2, 83.6, 86.0, 2.65, slabY - 2.65, 'int_wall'); // porte Garage
  add(91.0 - iWallT / 2, 91.0 + iWallT / 2, 86.0, z1 - wallT, 0, slabY, 'int_wall');

  // Séparation Arsenal (Nord) <-> Garage (Sud) à z = 81.0
  add(91.11, x1 - wallT, 81.0 - iWallT / 2, 81.0 + iWallT / 2, 0, slabY, 'int_wall');

  // ── 5. CLOISONS INTÉRIEURES DU 1ER ÉTAGE (y = 3.60..7.20) ──
  // Cloison couloir Ouest à x = 83.5 (portes Chambre sport z:[76.8..79.2] et Chambre principale z:[83.8..86.2])
  add(83.5 - iWallT / 2, 83.5 + iWallT / 2, z0 + wallT, 76.8, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');
  add(83.5 - iWallT / 2, 83.5 + iWallT / 2, 76.8, 79.2, fy1 + 2.65, HOUSE_FLOOR_HEIGHT - 2.65, 'int_wall');
  add(83.5 - iWallT / 2, 83.5 + iWallT / 2, 79.2, 83.8, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');
  add(83.5 - iWallT / 2, 83.5 + iWallT / 2, 83.8, 86.2, fy1 + 2.65, HOUSE_FLOOR_HEIGHT - 2.65, 'int_wall');
  add(83.5 - iWallT / 2, 83.5 + iWallT / 2, 86.2, z1 - wallT, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');

  // Cloison couloir Est à x = 91.5 (portes Salle de bain z:[76.8..79.2] et Dressing z:[83.8..86.2])
  add(91.5 - iWallT / 2, 91.5 + iWallT / 2, z0 + wallT, 76.8, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');
  add(91.5 - iWallT / 2, 91.5 + iWallT / 2, 76.8, 79.2, fy1 + 2.65, HOUSE_FLOOR_HEIGHT - 2.65, 'int_wall');
  add(91.5 - iWallT / 2, 91.5 + iWallT / 2, 79.2, 83.8, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');
  add(91.5 - iWallT / 2, 91.5 + iWallT / 2, 83.8, 86.2, fy1 + 2.65, HOUSE_FLOOR_HEIGHT - 2.65, 'int_wall');
  add(91.5 - iWallT / 2, 91.5 + iWallT / 2, 86.2, z1 - wallT, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');

  // Cloison Chambres Ouest à z = 82.8
  add(x0 + wallT, 83.39, 82.8 - iWallT / 2, 82.8 + iWallT / 2, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');
  // Cloison Salle de bain / Dressing Est à z = 82.8
  add(91.61, x1 - wallT, 82.8 - iWallT / 2, 82.8 + iWallT / 2, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');

  // Cloison Entrée du Bureau à z = 86.6 (porte large [86.2..88.8] face au couloir mezzanine)
  add(83.61, 86.2, 86.6 - iWallT / 2, 86.6 + iWallT / 2, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');
  add(86.2, 88.8, 86.6 - iWallT / 2, 86.6 + iWallT / 2, fy1 + 2.65, HOUSE_FLOOR_HEIGHT - 2.65, 'int_wall');
  add(88.8, 91.39, 86.6 - iWallT / 2, 86.6 + iWallT / 2, fy1, HOUSE_FLOOR_HEIGHT, 'int_wall');

  // ── 6. TOITURE SOLIDE ──
  add(x0 - 0.15, x1 + 0.15, z0 - 0.15, z1 + 0.15, hTotal - 0.28, 0.28, 'roof');

  // ── 7. MOBILIER SOLIDE & SUPPORTS DE PHYSIQUE PAR PIÈCE ──
  // Hall (RDC Centre) : console murale Sud-Ouest hors passages piétons
  add(84.2, 84.8, 89.9, 91.5, 0, 0.88, 'furniture', { room: 'entree', topWalkable: true, supportSurface: true });

  // Salon (RDC SO) : canapé d'angle (assise + dossier distincts pour les coussins), table basse, meuble TV, enceintes Hi-Fi, bibliothèque
  add(75.2, 79.4, 88.2, 89.08, 0, 0.45, 'furniture', { room: 'salon', topWalkable: true, supportSurface: true }); // Assise canapé
  add(75.2, 79.4, 89.08, 89.45, 0, 0.85, 'furniture', { room: 'salon' }); // Dossier canapé
  add(75.2, 76.3, 85.2, 88.2, 0, 0.45, 'furniture', { room: 'salon', topWalkable: true, supportSurface: true }); // Méridienne L
  add(77.2, 79.4, 85.8, 87.2, 0, 0.5, 'furniture', { room: 'salon', topWalkable: true, supportSurface: true }); // Table basse
  add(76.4, 80.2, 83.25, 84.0, 0, 0.65, 'furniture', { room: 'salon', topWalkable: true, supportSurface: true }); // Meuble TV
  add(76.65, 79.95, 83.24, 83.42, 0.65, 1.92, 'furniture', { room: 'salon' }); // Cloison média basse support TV
  add(75.75, 76.25, 83.25, 83.85, 0, 1.22, 'furniture', { room: 'salon' }); // Enceinte Hi-Fi gauche
  add(80.35, 80.85, 83.25, 83.85, 0, 1.22, 'furniture', { room: 'salon' }); // Enceinte Hi-Fi droite
  add(74.4, 75.1, 83.6, 85.0, 0, 2.0, 'furniture', { room: 'salon' }); // Bibliothèque salon

  // Cuisine (RDC NO) : comptoir Nord, frigo, îlot central, table à manger
  add(74.4, 81.6, 74.35, 75.4, 0, 0.94, 'furniture', { room: 'cuisine', topWalkable: true, supportSurface: true }); // Plan de travail
  add(81.8, 83.1, 74.35, 75.4, 0, 2.15, 'furniture', { room: 'cuisine' }); // Réfrigérateur
  add(76.6, 80.2, 77.6, 79.0, 0, 0.92, 'furniture', { room: 'cuisine', topWalkable: true, supportSurface: true }); // Îlot central
  add(75.4, 78.2, 80.4, 82.0, 0, 0.78, 'furniture', { room: 'cuisine', topWalkable: true, supportSurface: true }); // Table repas

  // Arsenal (RDC NE) : établi tactique, râteliers muraux, coffre-fort
  add(92.6, 97.4, 74.4, 75.3, 0, 1.0, 'furniture', { room: 'arsenal', topWalkable: true, supportSurface: true }); // Établi armurerie
  add(98.4, 100.2, 74.4, 75.4, 0, 1.9, 'furniture', { room: 'arsenal' }); // Coffre blindé
  add(98.8, 100.5, 76.2, 80.2, 0, 2.1, 'furniture', { room: 'arsenal' }); // Râteliers Est

  // Garage (RDC SE) : établi fond Nord + étagère outils Est (laisse les 2 places [92..100, z=83.2..91.5] libres !)
  add(92.4, 98.2, 81.2, 82.1, 0, 0.98, 'furniture', { room: 'garage', topWalkable: true, supportSurface: true });

  // Bureau (1er Étage Centre-Sud) : bureau PC côté Ouest + bibliothèque, passage dégagé vers le balcon
  add(83.9, 86.0, 87.2, 90.4, fy1, 0.78, 'furniture', { room: 'bureau', topWalkable: true, supportSurface: true }); // Bureau PC
  add(89.8, 91.1, 87.2, 89.6, fy1, 2.05, 'furniture', { room: 'bureau' }); // Bibliothèque bureau
  add(89.6, 91.1, 89.8, 91.2, fy1, 0.9, 'furniture', { room: 'bureau', supportSurface: true }); // Meuble dossiers & imprimante

  // Chambre principale (1er Étage SO) : lit double, chevets, commode
  add(75.4, 78.2, 85.4, 88.2, fy1, 0.62, 'furniture', { room: 'chambre', topWalkable: true, supportSurface: true }); // Lit double
  add(74.5, 75.3, 84.7, 85.5, fy1, 0.58, 'furniture', { room: 'chambre', supportSurface: true }); // Chevet 1
  add(74.5, 75.3, 88.3, 89.1, fy1, 0.58, 'furniture', { room: 'chambre', supportSurface: true }); // Chevet 2
  add(79.6, 82.0, 90.6, 91.5, fy1, 0.92, 'furniture', { room: 'chambre', supportSurface: true }); // Commode

  // Chambre sport/amis (1er Étage NO) : lit simple, bureau secondaire, rack haltères
  add(74.6, 76.8, 74.5, 76.9, fy1, 0.58, 'furniture', { room: 'chambre_sport', topWalkable: true, supportSurface: true }); // Lit
  add(78.6, 81.4, 74.5, 75.4, fy1, 0.78, 'furniture', { room: 'chambre_sport', supportSurface: true }); // Petit bureau
  add(74.5, 75.3, 78.6, 81.4, fy1, 0.85, 'furniture', { room: 'chambre_sport', supportSurface: true }); // Rack sport

  // Salle de bain (1er Étage NE) : meuble double vasque contre cloison pleine Sud (fenêtre Nord libre), baignoire Est, douche SE
  add(93.8, 97.4, 81.9, 82.65, fy1, 0.88, 'furniture', { room: 'salle_de_bain', supportSurface: true }); // Double vasque Sud
  add(98.4, 100.5, 74.8, 77.6, fy1, 0.64, 'furniture', { room: 'salle_de_bain' }); // Baignoire
  add(98.4, 100.5, 79.2, 81.4, fy1, 2.2, 'furniture', { room: 'salle_de_bain' }); // Paroi douche
  add(92.4, 93.4, 80.2, 81.2, fy1, 0.75, 'furniture', { room: 'salle_de_bain' }); // WC

  // Dressing / Boutique (1er Étage SE) : îlot vitrine central + portants muraux Est/Sud
  add(94.6, 97.6, 86.2, 87.8, fy1, 0.92, 'furniture', { room: 'dressing', topWalkable: true, supportSurface: true }); // Îlot central
  add(99.4, 100.5, 83.8, 90.6, fy1, 2.15, 'furniture', { room: 'dressing' }); // Penderies Est

  // ── 8. EXTÉRIEUR : MURETS CLÔTURE, BOÎTE AUX LETTRES & MOBILIER TERRASSE ──
  // Clôture Sud de la propriété (z = 110.5, limite du lot / bord intérieur du trottoir sud de 110.5 à 113)
  // avec ouvertures larges pour chemin piéton [85.6..89.4] et allée voiture [91.8..100.2].
  // Elle ne doit pas empiéter sur l'axe de marche du trottoir (z ≈ 111.55), sinon le GPS la traverse.
  add(70.8, 85.6, 110.1, 110.5, 0, 1.15, 'fence');
  add(89.4, 91.8, 110.1, 110.5, 0, 1.15, 'fence');
  add(100.2, 109.2, 110.1, 110.5, 0, 1.15, 'fence');
  // Clôtures latérales & fond jardin
  add(70.8, 71.2, 71.2, 110.5, 0, 1.2, 'fence');
  add(108.8, 109.2, 71.2, 110.5, 0, 1.2, 'fence');
  add(71.0, 109.0, 71.2, 71.6, 0, 1.2, 'fence');
  // Boîte aux lettres sur pilastre
  add(PLAYER_HOUSE_LOT.mailbox.x - 0.35, PLAYER_HOUSE_LOT.mailbox.x + 0.35, PLAYER_HOUSE_LOT.mailbox.z - 0.35, PLAYER_HOUSE_LOT.mailbox.z + 0.35, 0, 1.25, 'fence');
  // Table extérieure de terrasse (à l'Ouest de l'allée piétonne) + Spa Jardin Est + Transats balcon
  add(77.2, 80.0, 95.6, 97.2, 0, 0.78, 'furniture', { room: 'exterieur', topWalkable: true, supportSurface: true });
  add(103.6, 106.8, 96.2, 99.4, 0, 0.85, 'furniture', { room: 'exterieur', topWalkable: true });
  add(83.8, 85.2, 92.2, 93.2, fy1, 0.45, 'furniture', { room: 'bureau', topWalkable: true, supportSurface: true });
  add(89.8, 91.2, 92.2, 93.2, fy1, 0.45, 'furniture', { room: 'bureau', topWalkable: true, supportSurface: true });

  return boxes;
}

/** Retourne les surfaces horizontales utilisables comme supports d'objets physiques. */
export function getPlayerHouseSupportSurfaces(): HouseSupportSurface[] {
  const surfaces: HouseSupportSurface[] = [
    { id: 'floor-rdc', room: 'entree', minX: 74.2, maxX: 100.8, minZ: 74.2, maxZ: 91.8, topY: HOUSE_GROUND_Y },
    { id: 'floor-upper-w', room: 'chambre', minX: 74.2, maxX: 85.9, minZ: 74.2, maxZ: 91.8, topY: HOUSE_UPPER_Y },
    { id: 'floor-upper-e', room: 'salle_de_bain', minX: 89.1, maxX: 100.8, minZ: 74.2, maxZ: 91.8, topY: HOUSE_UPPER_Y },
    { id: 'floor-upper-n', room: 'entree', minX: 85.9, maxX: 89.1, minZ: 74.2, maxZ: 76.4, topY: HOUSE_UPPER_Y },
    { id: 'floor-upper-s', room: 'bureau', minX: 85.9, maxX: 89.1, minZ: 83.6, maxZ: 91.8, topY: HOUSE_UPPER_Y },
    { id: 'floor-balcony', room: 'bureau', minX: 83.5, maxX: 91.5, minZ: 91.8, maxZ: 93.4, topY: HOUSE_UPPER_Y },
    { id: 'floor-patio', room: 'exterieur', minX: 74.0, maxX: 83.5, minZ: 92.2, maxZ: 100.0, topY: 0.08 },
  ];
  let idx = 0;
  for (const b of getPlayerHouseStructureBoxes()) {
    if ((!b.supportSurface && b.role !== 'stair') || b.role === 'slab' || b.role === 'balcony') continue;
    surfaces.push({
      id: `surf-${idx++}`,
      room: b.room ?? (b.role === 'stair' ? 'entree' : 'salon'),
      minX: b.x - b.w / 2,
      maxX: b.x + b.w / 2,
      minZ: b.z - b.d / 2,
      maxZ: b.z + b.d / 2,
      topY: b.y + b.h,
    });
  }
  return surfaces;
}

export interface HouseGlassPaneSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  isStorefront?: boolean;
  isHouseGlass?: boolean;
  buildingId: string;
}

/**
 * Calcule la liste déterministe des vitrages extérieurs cassables de la villa du joueur
 * (chaque baie correspond exactement aux ouvertures entre allèges, linteaux et trumeaux).
 */
export function getPlayerHouseGlassPanels(buildingId = PLAYER_HOUSE_ID): HouseGlassPaneSpec[] {
  const panes: HouseGlassPaneSpec[] = [];
  const wallT = 0.28;
  const x0 = HOUSE_CENTER_X - HOUSE_WIDTH / 2;
  const x1 = HOUSE_CENTER_X + HOUSE_WIDTH / 2;
  const z0 = HOUSE_CENTER_Z - HOUSE_DEPTH / 2;
  const z1 = HOUSE_CENTER_Z + HOUSE_DEPTH / 2;
  let seq = 0;

  const pushSpanX = (minX: number, maxX: number, z: number, y: number, h = 1.55, isStorefront = false) => {
    const w = maxX - minX;
    if (w <= 0.2) return;
    panes.push({
      id: `${buildingId}-glass-${seq++}`,
      x: (minX + maxX) / 2,
      y,
      z,
      w,
      d: 0.06,
      h,
      isStorefront,
      isHouseGlass: true,
      buildingId,
    });
  };

  const pushSpanZ = (x: number, minZ: number, maxZ: number, y: number, h = 1.55) => {
    const d = maxZ - minZ;
    if (d <= 0.2) return;
    panes.push({
      id: `${buildingId}-glass-${seq++}`,
      x,
      y,
      z: (minZ + maxZ) / 2,
      w: 0.06,
      d,
      h,
      isHouseGlass: true,
      buildingId,
    });
  };

  // Nord (RDC + Étage) entre trumeaux [74.0, 79.4, 83.8, 91.0, 96.4, 100.3] (+0.72)
  const northBays = [
    [74.72, 79.4],
    [80.12, 83.8],
    [84.52, 91.0],
    [91.72, 96.4],
    [97.12, 100.3],
  ] as const;
  for (const f of [0, 1] as const) {
    const winY = f * HOUSE_FLOOR_HEIGHT + 1.0;
    for (const [a, b] of northBays) pushSpanX(a, b, z0 + wallT / 2, winY);
  }

  // Ouest & Est (RDC + Étage) entre trumeaux [74.0, 78.4, 82.8, 87.2, 91.3] (+0.7)
  const sideBays = [
    [74.7, 78.4],
    [79.1, 82.8],
    [83.5, 87.2],
    [87.9, 91.3],
  ] as const;
  for (const f of [0, 1] as const) {
    const winY = f * HOUSE_FLOOR_HEIGHT + 1.0;
    for (const [a, b] of sideBays) {
      pushSpanZ(x0 + wallT / 2, a, b, winY);
      pushSpanZ(x1 - wallT / 2, a, b, winY);
    }
  }

  // Baie vitrée Sud du Salon (RDC)
  pushSpanX(76.2, 81.6, z1 - wallT / 2, 1.0, 1.55, true);

  // Baies vitrées Sud 1er Étage (hors porte-fenêtre du balcon [86.4..88.6])
  const southUpperBays = [
    [74.7, 79.4],
    [80.1, 83.4],
    [84.1, 85.7],
    [89.3, 91.5],
    [92.2, 96.4],
    [97.1, 100.3],
  ] as const;
  for (const [a, b] of southUpperBays) {
    pushSpanX(a, b, z1 - wallT / 2, HOUSE_FLOOR_HEIGHT + 1.0);
  }

  return panes;
}

/** Convertit les volumes structurels de la maison en `Prop[]` compatibles avec `character-physics.ts` et `buildings-data.ts`. */
export function buildPlayerHouseColliders(buildingId = PLAYER_HOUSE_ID): Prop[] {
  const out: Prop[] = [
    {
      kind: 'building',
      x: HOUSE_CENTER_X,
      z: HOUSE_CENTER_Z,
      w: HOUSE_WIDTH,
      d: HOUSE_DEPTH,
      h: HOUSE_FLOOR_HEIGHT * 2 + 0.6,
      color: 0xd9d4ca,
      label: PLAYER_HOUSE_NAME,
      enterable: true,
      solid: false,
      archetype: 'player_house',
      district: 'owl',
      buildingId,
    },
  ];
  for (const b of getPlayerHouseStructureBoxes()) {
    const isGuard = b.role === 'railing' || b.role === 'fence';
    out.push({
      kind: b.role === 'furniture' || b.role === 'fence' ? 'prop' : b.role === 'railing' ? 'railing' : b.role === 'balcony' ? 'balcony' : 'wall',
      x: b.x,
      y: b.y,
      z: b.z,
      w: b.w,
      d: b.d,
      h: b.h,
      collisionOnly: true,
      topWalkable: b.topWalkable,
      noVault: isGuard || undefined,
      district: 'owl',
      buildingId,
    });
  }
  // Vitrages extérieurs cassables (bloquent tant que intacts, laissent passer tirs et joueur une fois brisés)
  for (const gp of getPlayerHouseGlassPanels(buildingId)) {
    out.push({
      kind: 'window_glass',
      glassId: gp.id,
      x: gp.x,
      y: gp.y,
      z: gp.z,
      w: gp.w,
      d: gp.d,
      h: gp.h,
      solid: true,
      dynamic: true,
      passBullets: false,
      collisionOnly: true,
      noVault: true,
      district: 'owl',
      buildingId,
    });
  }
  // Porte motorisée du garage 2 places : indexée en grille dynamique, basculée par l'interrupteur mural / smartphone
  out.push({
    kind: 'garage_door',
    x: PLAYER_HOUSE_LOT.garageDoorCenter.x,
    y: 0,
    z: PLAYER_HOUSE_LOT.garageDoorCenter.z,
    w: PLAYER_HOUSE_LOT.garageDoorWidth,
    d: 0.24,
    h: PLAYER_HOUSE_LOT.garageDoorHeight,
    solid: false,
    dynamic: true,
    noVault: true,
    collisionOnly: true,
    district: 'owl',
    buildingId,
  });
  return out;
}
