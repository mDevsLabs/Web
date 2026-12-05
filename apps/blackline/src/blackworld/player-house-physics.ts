/**
 * ============================================================================
 * PHYSIQUE D'INTÉRIEUR 3D DE LA VILLA (PUR TS · 0 DÉPENDANCE THREE.JS)
 * ============================================================================
 *
 * Simule ~36 objets dynamiques dans toutes les pièces de la maison :
 *  - Gravité 3D, rebonds et frottements sur sols RDC (0.08 m), 1er étage
 *    (3.60 m) et plans horizontaux des meubles (tables, îlot, bureau, chevets) ;
 *  - Collisions contre murs extérieurs, cloisons intérieures (filtrées par
 *    tranche verticale) et porte de garage ;
 *  - Chocs quand le joueur pousse un objet, tirs d'armes et explosions ;
 *  - Port à la main (tenu devant le joueur) + lâcher / lancer physique !
 */

import { clamp, rayBox } from '../math.ts';
import type { Box, Prop, Vec3 } from '../types.ts';
import {
  getPlayerHouseStructureBoxes,
  getPlayerHouseSupportSurfaces,
  HOUSE_GROUND_Y,
  PLAYER_HOUSE_LOT,
  type HouseRoomId,
  type HouseSupportSurface,
} from './player-house-layout.ts';

export type HousePropKind =
  | 'mug'
  | 'book'
  | 'cushion'
  | 'plate'
  | 'bottle'
  | 'bowl'
  | 'ball'
  | 'dumbbell'
  | 'crate'
  | 'canister'
  | 'toolbox'
  | 'pot'
  | 'box'
  | 'clock'
  | 'stool';

export type FragileMaterialKind = 'ceramic' | 'glass' | 'terracotta';

export function housePropFragility(kind: HousePropKind): FragileMaterialKind | null {
  if (kind === 'plate' || kind === 'bowl' || kind === 'mug') return 'ceramic';
  if (kind === 'bottle') return 'glass';
  if (kind === 'pot') return 'terracotta';
  return null;
}

export interface HouseDynamicProp {
  id: string;
  label: string;
  kind: HousePropKind;
  room: HouseRoomId;
  home: Vec3;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avz: number;
  radius: number;
  height: number;
  mass: number;
  restitution: number;
  color: number;
  held: boolean;
  fragility: FragileMaterialKind | null;
  broken: boolean;
}

export interface HousePhysicsCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isGarageDoor?: boolean;
}

const GRAVITY = 14.5;

const PROP_SPECS: readonly {
  id: string;
  label: string;
  kind: HousePropKind;
  room: HouseRoomId;
  x: number;
  y: number;
  z: number;
  color: number;
}[] = [
  // Salon (RDC SO)
  { id: 'hp-mug-salon', label: 'Tasse à café', kind: 'mug', room: 'salon', x: 78.0, y: 0.52, z: 86.4, color: 0xf0ede6 },
  { id: 'hp-mug-salon-2', label: 'Tasse à thé dorée', kind: 'mug', room: 'salon', x: 78.6, y: 0.52, z: 86.1, color: 0xe6dac4 },
  { id: 'hp-bottle-salon', label: 'Carafe cristal', kind: 'bottle', room: 'salon', x: 77.6, y: 0.52, z: 86.6, color: 0x6ec7d9 },
  { id: 'hp-book-salon', label: 'Livre d’architecture', kind: 'book', room: 'salon', x: 78.7, y: 0.52, z: 86.7, color: 0x3b6a8c },
  { id: 'hp-cushion-1', label: 'Coussin doré', kind: 'cushion', room: 'salon', x: 76.9, y: 0.53, z: 88.6, color: 0xd4a45a },
  { id: 'hp-cushion-2', label: 'Coussin olive', kind: 'cushion', room: 'salon', x: 78.1, y: 0.53, z: 88.6, color: 0x4f7556 },
  { id: 'hp-ball-salon', label: 'Ballon déco', kind: 'ball', room: 'salon', x: 76.2, y: 0.1, z: 84.5, color: 0xd9733b },
  { id: 'hp-pot-salon', label: 'Petit pot céramique', kind: 'pot', room: 'salon', x: 79.4, y: 0.69, z: 83.65, color: 0xc26e4a },

  // Cuisine (RDC NO)
  { id: 'hp-plate-1', label: 'Assiette porcelaine', kind: 'plate', room: 'cuisine', x: 76.3, y: 0.82, z: 80.95, color: 0xf4f7f8 },
  { id: 'hp-plate-2', label: 'Assiette porcelaine', kind: 'plate', room: 'cuisine', x: 77.3, y: 0.82, z: 80.95, color: 0xf4f7f8 },
  { id: 'hp-plate-3', label: 'Assiette creuse', kind: 'plate', room: 'cuisine', x: 76.3, y: 0.82, z: 81.55, color: 0xf2ece0 },
  { id: 'hp-bottle-cuisine', label: 'Carafe en verre', kind: 'bottle', room: 'cuisine', x: 76.8, y: 0.82, z: 81.2, color: 0x5ab0c4 },
  { id: 'hp-bottle-cuisine-2', label: 'Bouteille verre vert', kind: 'bottle', room: 'cuisine', x: 77.35, y: 0.82, z: 81.55, color: 0x3b7d48 },
  { id: 'hp-bowl-ilot', label: 'Coupe de fruits', kind: 'bowl', room: 'cuisine', x: 78.4, y: 0.98, z: 78.3, color: 0xe86b3a },
  { id: 'hp-mug-cuisine', label: 'Tasse espresso', kind: 'mug', room: 'cuisine', x: 78.1, y: 1.0, z: 74.9, color: 0x2c3034 },
  { id: 'hp-stool-cuisine', label: 'Tabouret de cuisine', kind: 'stool', room: 'cuisine', x: 79.8, y: 0.08, z: 79.3, color: 0x8e6442 },

  // Arsenal (RDC NE)
  { id: 'hp-crate-1', label: 'Caisse de munitions', kind: 'crate', room: 'arsenal', x: 93.4, y: 0.08, z: 76.4, color: 0x455246 },
  { id: 'hp-crate-2', label: 'Caisse tactique', kind: 'crate', room: 'arsenal', x: 94.3, y: 0.08, z: 76.4, color: 0x3b453c },
  { id: 'hp-canister-arsenal', label: 'Bidon solvant arme', kind: 'canister', room: 'arsenal', x: 94.8, y: 1.05, z: 74.9, color: 0xd98a2b },
  { id: 'hp-toolbox-arsenal', label: 'Mallette d’optique', kind: 'toolbox', room: 'arsenal', x: 96.0, y: 1.05, z: 74.9, color: 0x283138 },

  // Garage (RDC SE)
  { id: 'hp-toolbox-garage', label: 'Caisse à outils rouge', kind: 'toolbox', room: 'garage', x: 94.0, y: 1.02, z: 81.7, color: 0xc4372d },
  { id: 'hp-canister-gar-1', label: 'Bidon huile moteur 5W30', kind: 'canister', room: 'garage', x: 96.5, y: 1.02, z: 81.7, color: 0xe0a938 },
  { id: 'hp-canister-gar-2', label: 'Bidon liquide refroidissement', kind: 'canister', room: 'garage', x: 92.0, y: 0.08, z: 82.6, color: 0x39a8c9 },
  { id: 'hp-cone-garage', label: 'Cône de garage', kind: 'box', room: 'garage', x: 91.6, y: 0.08, z: 90.6, color: 0xf06e24 },

  // Bureau (1er Étage)
  { id: 'hp-mug-bureau', label: 'Mug tactique Owl', kind: 'mug', room: 'bureau', x: 85.2, y: 3.6 + 0.8, z: 88.2, color: 0x31363b },
  { id: 'hp-book-bureau-1', label: 'Manuel d’opérations', kind: 'book', room: 'bureau', x: 85.3, y: 3.6 + 0.8, z: 89.4, color: 0x9c392b },
  { id: 'hp-book-bureau-2', label: 'Atlas de Blackowl', kind: 'book', room: 'bureau', x: 90.3, y: 3.6 + 0.92, z: 90.4, color: 0x2a6680 },
  { id: 'hp-box-bureau', label: 'Carton d’archives', kind: 'box', room: 'bureau', x: 89.2, y: 3.6, z: 90.4, color: 0xa68963 },

  // Chambre principale (1er Étage SO)
  { id: 'hp-book-chambre', label: 'Roman de chevet', kind: 'book', room: 'chambre', x: 74.9, y: 3.6 + 0.6, z: 85.1, color: 0x734b8c },
  { id: 'hp-clock-chambre', label: 'Réveil digital', kind: 'clock', room: 'chambre', x: 74.9, y: 3.6 + 0.6, z: 88.7, color: 0x262b2e },
  { id: 'hp-cushion-chambre', label: 'Coussin d’appoint', kind: 'cushion', room: 'chambre', x: 77.2, y: 3.6 + 0.68, z: 86.8, color: 0xc97b5d },
  { id: 'hp-box-commode', label: 'Coffret personnel', kind: 'box', room: 'chambre', x: 80.8, y: 3.6 + 0.94, z: 91.0, color: 0x423328 },

  // Chambre sport (1er Étage NO)
  { id: 'hp-dumbbell-1', label: 'Haltère 12 kg', kind: 'dumbbell', room: 'chambre_sport', x: 76.2, y: 3.6, z: 79.4, color: 0x2d3338 },
  { id: 'hp-dumbbell-2', label: 'Haltère 12 kg', kind: 'dumbbell', room: 'chambre_sport', x: 76.2, y: 3.6, z: 80.3, color: 0x2d3338 },
  { id: 'hp-ball-sport', label: 'Ballon de basket', kind: 'ball', room: 'chambre_sport', x: 78.6, y: 3.6, z: 81.0, color: 0xd96b27 },
  { id: 'hp-bottle-sport', label: 'Gourde d’entraînement', kind: 'bottle', room: 'chambre_sport', x: 80.2, y: 3.6 + 0.8, z: 74.95, color: 0x4bc493 },

  // Salle de bain (1er Étage NE) : flacons posés sur la double vasque contre cloison Sud
  { id: 'hp-bottle-sdb-1', label: 'Flacon savon', kind: 'bottle', room: 'salle_de_bain', x: 94.2, y: 3.6 + 0.9, z: 82.25, color: 0x90d6c8 },
  { id: 'hp-bottle-sdb-2', label: 'Flacon parfum', kind: 'bottle', room: 'salle_de_bain', x: 96.9, y: 3.6 + 0.9, z: 82.25, color: 0xd4a96a },

  // Dressing (1er Étage SE)
  { id: 'hp-box-dressing-1', label: 'Boîte à chaussures', kind: 'box', room: 'dressing', x: 95.8, y: 3.6 + 0.94, z: 87.0, color: 0xe6e0d4 },
  { id: 'hp-box-dressing-2', label: 'Boîte d’accessoires', kind: 'box', room: 'dressing', x: 96.6, y: 3.6 + 0.94, z: 87.2, color: 0x2e3b47 },

  // Terrasse extérieure : table dressée avec vaisselle, carafe, bol et pot en terre cuite
  { id: 'hp-plate-patio-1', label: 'Assiette terrasse', kind: 'plate', room: 'exterieur', x: 78.0, y: 0.79, z: 96.15, color: 0xf5f2eb },
  { id: 'hp-plate-patio-2', label: 'Assiette terrasse', kind: 'plate', room: 'exterieur', x: 79.1, y: 0.79, z: 96.65, color: 0xf5f2eb },
  { id: 'hp-bottle-patio', label: 'Bouteille fraîche', kind: 'bottle', room: 'exterieur', x: 78.6, y: 0.79, z: 96.15, color: 0x62b5d6 },
  { id: 'hp-bowl-patio', label: 'Saladier céramique', kind: 'bowl', room: 'exterieur', x: 78.15, y: 0.79, z: 96.65, color: 0xe28d4b },
  { id: 'hp-mug-patio', label: 'Verre de jus frais', kind: 'mug', room: 'exterieur', x: 79.1, y: 0.79, z: 96.0, color: 0xf5a942 },
  { id: 'hp-pot-patio', label: 'Pot de fleurs pergola', kind: 'pot', room: 'exterieur', x: 77.4, y: 0.79, z: 96.4, color: 0xb86440 },
  { id: 'hp-ball-jardin', label: 'Ballon de football', kind: 'ball', room: 'exterieur', x: 82.8, y: 0.04, z: 102.0, color: 0xf0f2f4 },
];

function dimsForKind(kind: HousePropKind): { radius: number; height: number; mass: number; restitution: number } {
  switch (kind) {
    case 'ball':
      return { radius: 0.16, height: 0.32, mass: 0.6, restitution: 0.72 };
    case 'dumbbell':
      return { radius: 0.16, height: 0.18, mass: 6.5, restitution: 0.18 };
    case 'crate':
    case 'toolbox':
    case 'box':
      return { radius: 0.24, height: 0.32, mass: 2.6, restitution: 0.22 };
    case 'canister':
      return { radius: 0.14, height: 0.34, mass: 2.0, restitution: 0.25 };
    case 'stool':
      return { radius: 0.24, height: 0.68, mass: 3.2, restitution: 0.22 };
    case 'cushion':
      return { radius: 0.2, height: 0.18, mass: 0.7, restitution: 0.32 };
    case 'book':
    case 'clock':
      return { radius: 0.15, height: 0.12, mass: 1.0, restitution: 0.24 };
    case 'plate':
    case 'bowl':
      return { radius: 0.17, height: 0.1, mass: 0.8, restitution: 0.2 };
    case 'pot':
      return { radius: 0.15, height: 0.32, mass: 1.8, restitution: 0.22 };
    default:
      return { radius: 0.11, height: 0.22, mass: 0.65, restitution: 0.28 };
  }
}

export class PlayerHousePhysicsWorld {
  readonly props: HouseDynamicProp[] = [];
  readonly surfaces: readonly HouseSupportSurface[];
  readonly colliders: readonly HousePhysicsCollider[];
  heldId: string | null = null;

  constructor(
    private readonly onBounce?: (pos: Vec3, intensity: number) => void,
    private readonly onShatter?: (prop: HouseDynamicProp, mat: FragileMaterialKind, pos: Vec3) => void
  ) {
    this.surfaces = getPlayerHouseSupportSurfaces();
    this.colliders = getPlayerHouseStructureBoxes()
      .filter(
        (b) =>
          b.role === 'ext_wall' ||
          b.role === 'int_wall' ||
          b.role === 'railing' ||
          b.role === 'fence' ||
          b.role === 'furniture'
      )
      .map((b) => ({
        minX: b.x - b.w / 2,
        maxX: b.x + b.w / 2,
        minY: b.y,
        maxY: b.y + b.h,
        minZ: b.z - b.d / 2,
        maxZ: b.z + b.d / 2,
      }));
    this.resetAll();
  }

  /** Replace tous les objets physiques de la maison à leur position d'origine. */
  resetAll(): void {
    this.props.length = 0;
    this.heldId = null;
    for (const s of PROP_SPECS) {
      const dims = dimsForKind(s.kind);
      this.props.push({
        id: s.id,
        label: s.label,
        kind: s.kind,
        room: s.room,
        home: { x: s.x, y: s.y, z: s.z },
        x: s.x,
        y: s.y,
        z: s.z,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        avx: 0,
        avz: 0,
        ...dims,
        color: s.color,
        held: false,
        fragility: housePropFragility(s.kind),
        broken: false,
      });
    }
  }

  /** Retourne le nombre d'objets fragiles actuellement brisés dans la villa. */
  get brokenCount(): number {
    return this.props.reduce((n, p) => n + (p.broken ? 1 : 0), 0);
  }

  /** Casse immédiatement un objet fragile de la villa et notifie l'effet sonore/visuel. */
  shatterProp(prop: HouseDynamicProp, impactPos?: Vec3): FragileMaterialKind | null {
    if (prop.broken || !prop.fragility) return null;
    prop.broken = true;
    if (this.heldId === prop.id) {
      this.heldId = null;
      prop.held = false;
    }
    prop.vx = 0;
    prop.vy = 0;
    prop.vz = 0;
    const pos = impactPos ?? { x: prop.x, y: prop.y + prop.height * 0.5, z: prop.z };
    this.onShatter?.(prop, prop.fragility, pos);
    return prop.fragility;
  }

  /** Teste l'intersection précise d'un tir contre les objets physiques de la villa. */
  raycastShot(
    origin: Vec3,
    dir: Vec3,
    maxDist: number
  ): { prop: HouseDynamicProp; dist: number; point: Vec3 } | null {
    // Rejet rapide hors propriété
    const endX = origin.x + dir.x * maxDist;
    const endZ = origin.z + dir.z * maxDist;
    const pad = 2;
    if (
      Math.max(origin.x, endX) < PLAYER_HOUSE_LOT.minX - pad ||
      Math.min(origin.x, endX) > PLAYER_HOUSE_LOT.maxX + pad ||
      Math.max(origin.z, endZ) < PLAYER_HOUSE_LOT.minZ - pad ||
      Math.min(origin.z, endZ) > PLAYER_HOUSE_LOT.maxZ + pad
    ) {
      return null;
    }
    let best: HouseDynamicProp | null = null;
    let bestDist = maxDist;
    for (const p of this.props) {
      if (p.broken || p.held) continue;
      const box: Box = {
        x: p.x,
        y: p.y,
        z: p.z,
        w: Math.max(0.18, p.radius * 2.1),
        d: Math.max(0.18, p.radius * 2.1),
        h: Math.max(0.1, p.height + 0.04),
      };
      const t = rayBox(origin, dir, box, bestDist);
      if (t !== null && t < bestDist) {
        bestDist = t;
        best = p;
      }
    }
    if (!best) return null;
    return {
      prop: best,
      dist: bestDist,
      point: {
        x: origin.x + dir.x * bestDist,
        y: origin.y + dir.y * bestDist,
        z: origin.z + dir.z * bestDist,
      },
    };
  }

  /** Applique l'impact d'une balle sur un objet de la villa (casse ou propulsion directionnelle). */
  applyShotHit(
    hit: { prop: HouseDynamicProp; point: Vec3 },
    dir: Vec3
  ): { brokenMat: FragileMaterialKind | null; prop: HouseDynamicProp } {
    const { prop, point } = hit;
    const brokenMat = this.shatterProp(prop, point);
    if (!brokenMat) {
      const impulse = clamp(9.5 / Math.max(0.6, prop.mass * 0.65), 1.4, 8.2);
      prop.vx += dir.x * impulse;
      prop.vz += dir.z * impulse;
      prop.vy += Math.max(0.9, dir.y * impulse * 0.6 + 1.1);
      prop.avx += dir.z * impulse * 0.9;
      prop.avz -= dir.x * impulse * 0.9;
    }
    return { brokenMat, prop };
  }

  /** Retourne l'objet actuellement porté en main s'il existe. */
  getHeld(): HouseDynamicProp | null {
    return this.heldId ? this.props.find((p) => p.id === this.heldId && !p.broken) ?? null : null;
  }

  /** Cherche l'objet saisissable le plus proche devant le joueur. */
  nearestGrabbable(playerPos: Vec3, maxDist = 2.2): HouseDynamicProp | null {
    let best: HouseDynamicProp | null = null;
    let bestD = maxDist;
    for (const pr of this.props) {
      if (pr.broken) continue;
      const dy = Math.abs(pr.y - (playerPos.y + 0.75));
      if (dy > 1.55) continue;
      const d = Math.hypot(pr.x - playerPos.x, pr.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = pr;
      }
    }
    return best;
  }

  /** Prend un objet proche ou lâche/jette celui déjà tenu. */
  toggleGrab(id: string, playerYaw = 0): { action: 'grabbed' | 'dropped'; prop: HouseDynamicProp } | null {
    if (this.heldId) {
      return this.releaseHeld(playerYaw, 2.2);
    }
    const target = this.props.find((p) => p.id === id);
    if (!target) return null;
    this.heldId = target.id;
    target.held = true;
    target.vx = 0;
    target.vy = 0;
    target.vz = 0;
    return { action: 'grabbed', prop: target };
  }

  /** Lance ou lâche l'objet porté dans la direction du regard. */
  releaseHeld(playerYaw: number, forwardSpeed = 7.5): { action: 'dropped'; prop: HouseDynamicProp } | null {
    const held = this.getHeld();
    if (!held) return null;
    held.held = false;
    this.heldId = null;
    const fx = -Math.sin(playerYaw);
    const fz = -Math.cos(playerYaw);
    held.vx = fx * forwardSpeed;
    held.vz = fz * forwardSpeed;
    held.vy = forwardSpeed > 4 ? 3.2 : 0.4;
    held.avx = (Math.random() - 0.5) * 4;
    held.avz = (Math.random() - 0.5) * 4;
    return { action: 'dropped', prop: held };
  }

  /** Propage une impulsion de tir ou d'explosion aux objets de la maison. */
  impulseAt(origin: Vec3, radius: number, force: number): number {
    if (
      origin.x < PLAYER_HOUSE_LOT.minX - radius ||
      origin.x > PLAYER_HOUSE_LOT.maxX + radius ||
      origin.z < PLAYER_HOUSE_LOT.minZ - radius ||
      origin.z > PLAYER_HOUSE_LOT.maxZ + radius
    ) {
      return 0;
    }
    let hit = 0;
    for (const p of this.props) {
      if (p.held || p.broken) continue;
      const dx = p.x - origin.x;
      const dy = p.y - origin.y;
      const dz = p.z - origin.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > radius) continue;
      if (force >= 9 && p.fragility && d < Math.min(3.5, radius * 0.55)) {
        this.shatterProp(p, { x: p.x, y: p.y + p.height * 0.5, z: p.z });
        hit++;
        continue;
      }
      const falloff = clamp(1 - d / radius, 0.1, 1);
      const scale = (force * falloff) / Math.max(0.5, p.mass * 0.55);
      const horiz = Math.hypot(dx, dz) || 1;
      p.vx += (dx / horiz) * scale;
      p.vz += (dz / horiz) * scale;
      p.vy += Math.min(6.5, scale * 0.48 + 1.2);
      p.avx += (dz / horiz) * scale * 0.9;
      p.avz -= (dx / horiz) * scale * 0.9;
      hit++;
    }
    return hit;
  }

  private supportHeightUnder(x: number, y: number, z: number, radius: number): number {
    let best = x >= 74.0 && x <= 101.0 && z >= 74.0 && z <= 92.0 ? HOUSE_GROUND_Y : 0.03;
    for (const s of this.surfaces) {
      if (s.topY > y + 0.18) continue;
      if (x + radius * 0.4 >= s.minX && x - radius * 0.4 <= s.maxX && z + radius * 0.4 >= s.minZ && z - radius * 0.4 <= s.maxZ) {
        if (s.topY > best) best = s.topY;
      }
    }
    return best;
  }

  /** Avance d'un pas de simulation (dt secondes). */
  step(
    dt: number,
    playerPos: Vec3,
    playerVelXZ: { vx: number; vz: number },
    playerYaw: number,
    garageDoorOpen = true,
    extraDynamicBoxes?: readonly Box[]
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const nearLot =
      playerPos.x >= PLAYER_HOUSE_LOT.minX - 18 &&
      playerPos.x <= PLAYER_HOUSE_LOT.maxX + 18 &&
      playerPos.z >= PLAYER_HOUSE_LOT.minZ - 18 &&
      playerPos.z <= PLAYER_HOUSE_LOT.maxZ + 18;
    const pSpeed = Math.hypot(playerVelXZ.vx, playerVelXZ.vz);

    for (const p of this.props) {
      if (p.broken) continue;
      if (p.held) {
        const fx = -Math.sin(playerYaw);
        const fz = -Math.cos(playerYaw);
        const tx = clamp(playerPos.x + fx * 1.05, PLAYER_HOUSE_LOT.minX + 0.4, PLAYER_HOUSE_LOT.maxX - 0.4);
        const tz = clamp(playerPos.z + fz * 1.05, PLAYER_HOUSE_LOT.minZ + 0.4, PLAYER_HOUSE_LOT.maxZ - 0.4);
        const ty = Math.max(0.2, playerPos.y + 1.05);
        p.x += (tx - p.x) * clamp(safeDt * 18, 0, 1);
        p.y += (ty - p.y) * clamp(safeDt * 18, 0, 1);
        p.z += (tz - p.z) * clamp(safeDt * 18, 0, 1);
        p.ry = -playerYaw;
        p.rx *= 0.85;
        p.rz *= 0.85;
        continue;
      }

      // Collision joueur -> pousse l'objet réalistement
      if (nearLot) {
        const dx = p.x - playerPos.x;
        const dz = p.z - playerPos.z;
        const dy = p.y - (playerPos.y + 0.55);
        const dist = Math.hypot(dx, dz);
        const reach = p.radius + 0.42;
        if (dist < reach && dist > 1e-4 && Math.abs(dy) < 0.95) {
          const push = clamp((pSpeed * 0.85 + 1.6) / Math.max(0.65, p.mass * 0.55), 0.8, 7.5);
          const nx = dx / dist;
          const nz = dz / dist;
          p.x += nx * (reach - dist) * 0.5;
          p.z += nz * (reach - dist) * 0.5;
          p.vx += nx * push;
          p.vz += nz * push;
          p.vy = Math.max(p.vy, p.kind === 'ball' ? 1.8 : 0.6);
          p.avx += nz * push * 0.6;
          p.avz -= nx * push * 0.6;
        }
      }

      const speed = Math.hypot(p.vx, p.vy, p.vz);
      const supY = this.supportHeightUnder(p.x, p.y, p.z, p.radius);
      const resting = p.y <= supY + 0.008 && Math.abs(p.vy) < 0.05 && speed < 0.04;
      if (resting) {
        p.y = supY;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        p.avx = 0;
        p.avz = 0;
        continue;
      }

      // Intégration gravité & déplacement
      p.vy -= GRAVITY * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;
      p.rx = clamp(p.rx + p.avx * safeDt, -1.2, 1.2);
      p.rz = clamp(p.rz + p.avz * safeDt, -1.2, 1.2);

      // Sol / Surface support
      const floorY = this.supportHeightUnder(p.x, p.y, p.z, p.radius);
      if (p.y <= floorY) {
        const impact = Math.abs(p.vy);
        const totalImp = Math.hypot(p.vx, impact, p.vz);
        p.y = floorY;
        if (p.fragility && totalImp > 7.4) {
          this.shatterProp(p, { x: p.x, y: floorY + 0.05, z: p.z });
          continue;
        }
        if (impact > 1.1) {
          p.vy = impact * p.restitution;
          this.onBounce?.({ x: p.x, y: p.y, z: p.z }, clamp(impact / 7, 0.1, 1));
        } else {
          p.vy = 0;
        }
        const friction = Math.exp(-(p.kind === 'ball' ? 1.8 : 7.5) * safeDt);
        p.vx *= friction;
        p.vz *= friction;
        p.avx *= friction;
        p.avz *= friction;
        p.rx *= Math.exp(-5 * safeDt);
        p.rz *= Math.exp(-5 * safeDt);
      } else {
        const airDrag = Math.exp(-0.4 * safeDt);
        p.vx *= airDrag;
        p.vz *= airDrag;
      }

      // Collisions murs & cloisons
      for (const col of this.colliders) {
        if (p.y + p.height <= col.minY + 0.02 || p.y >= col.maxY - 0.02) continue;
        const cx = clamp(p.x, col.minX, col.maxX);
        const cz = clamp(p.z, col.minZ, col.maxZ);
        const dx = p.x - cx;
        const dz = p.z - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < p.radius * p.radius) {
          const d = Math.sqrt(dSq) || 0.001;
          const nx = dx / d;
          const nz = dz / d;
          p.x = cx + nx * p.radius;
          p.z = cz + nz * p.radius;
          const vn = p.vx * nx + p.vz * nz;
          if (vn < 0) {
            p.vx -= (1 + p.restitution) * vn * nx;
            p.vz -= (1 + p.restitution) * vn * nz;
          }
        }
      }

      // Collision porte de garage si fermée
      if (!garageDoorOpen) {
        const gd = PLAYER_HOUSE_LOT.garageDoorCenter;
        const halfW = PLAYER_HOUSE_LOT.garageDoorWidth / 2;
        if (p.y < PLAYER_HOUSE_LOT.garageDoorHeight && Math.abs(p.x - gd.x) <= halfW + p.radius && Math.abs(p.z - gd.z) < p.radius + 0.14) {
          p.z = p.z < gd.z ? gd.z - p.radius - 0.14 : gd.z + p.radius + 0.14;
          p.vz *= -p.restitution;
        }
      }

      // Évite la sortie hors limites de la propriété
      p.x = clamp(p.x, PLAYER_HOUSE_LOT.minX + 0.35, PLAYER_HOUSE_LOT.maxX - 0.35);
      p.z = clamp(p.z, PLAYER_HOUSE_LOT.minZ + 0.35, PLAYER_HOUSE_LOT.maxZ - 0.35);

      // Collisions contre véhicules garés / boîtes dynamiques (support AABB et OBB orienté)
      if (extraDynamicBoxes) {
        for (const box of extraDynamicBoxes) {
          const boxY = box.y ?? 0;
          if (p.y > boxY + box.h || p.y + p.height < boxY + 0.02) continue;
          const rotY = box.obb && box.rotY ? box.rotY : 0;
          const cos = Math.cos(-rotY);
          const sin = Math.sin(-rotY);
          const relX = p.x - box.x;
          const relZ = p.z - box.z;
          const lx = rotY ? relX * cos - relZ * sin : relX;
          const lz = rotY ? relX * sin + relZ * cos : relZ;
          const hw = box.w / 2;
          const hd = box.d / 2;
          const clx = clamp(lx, -hw, hw);
          const clz = clamp(lz, -hd, hd);
          const dlx = lx - clx;
          const dlz = lz - clz;
          const dSq = dlx * dlx + dlz * dlz;
          if (dSq < p.radius * p.radius) {
            const d = Math.sqrt(dSq) || 0.001;
            const nLocalX = dSq > 1e-6 ? dlx / d : 0;
            const nLocalZ = dSq > 1e-6 ? dlz / d : 1;
            const wCos = Math.cos(rotY);
            const wSin = Math.sin(rotY);
            const nx = rotY ? nLocalX * wCos - nLocalZ * wSin : nLocalX;
            const nz = rotY ? nLocalX * wSin + nLocalZ * wCos : nLocalZ;
            const pushOut = p.radius - d + 0.01;
            p.x += nx * pushOut;
            p.z += nz * pushOut;
            const vn = p.vx * nx + p.vz * nz;
            if (vn < 0) {
              p.vx -= (1 + p.restitution) * vn * nx;
              p.vz -= (1 + p.restitution) * vn * nz;
              if (Math.abs(vn) > 1.2) {
                this.onBounce?.({ x: p.x, y: p.y, z: p.z }, clamp(Math.abs(vn) / 7, 0.15, 0.9));
              }
            }
          }
        }
      }
    }

    // Collisions entre objets physiques de la maison (prop ↔ prop)
    for (let i = 0; i < this.props.length; i++) {
      const a = this.props[i];
      if (a.held || a.broken) continue;
      for (let j = i + 1; j < this.props.length; j++) {
        const b = this.props[j];
        if (b.held || b.broken) continue;
        if (a.y + a.height <= b.y + 0.01 || b.y + b.height <= a.y + 0.01) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const minDist = a.radius + b.radius;
        const dSq = dx * dx + dz * dz;
        if (dSq >= minDist * minDist || dSq < 1e-8) continue;
        const relSpeedSq =
          (b.vx - a.vx) * (b.vx - a.vx) + (b.vz - a.vz) * (b.vz - a.vz) + (a.vy - b.vy) * (a.vy - b.vy);
        if (relSpeedSq < 0.01 && dSq > minDist * minDist * 0.72) continue;
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minDist - d;
        const invMa = 1 / Math.max(0.2, a.mass);
        const invMb = 1 / Math.max(0.2, b.mass);
        const invSum = invMa + invMb;
        a.x -= nx * overlap * (invMa / invSum);
        a.z -= nz * overlap * (invMa / invSum);
        b.x += nx * overlap * (invMb / invSum);
        b.z += nz * overlap * (invMb / invSum);
        const relNormal = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (relNormal < 0) {
          const e = Math.min(a.restitution, b.restitution);
          const jImp = (-(1 + e) * relNormal) / invSum;
          a.vx -= nx * jImp * invMa;
          a.vz -= nz * jImp * invMa;
          b.vx += nx * jImp * invMb;
          b.vz += nz * jImp * invMb;
        }
      }
    }
  }
}
