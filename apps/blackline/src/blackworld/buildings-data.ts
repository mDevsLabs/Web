/**
 * Données pures et colliders physiques exacts des 25 archétypes de bâtiments
 * de la métropole Blackowl (ZÉRO import Three.js afin de garder `maps.ts`,
 * `city-generator.ts` et l'interface totalement découplés du moteur 3D).
 */

import type { BuildingArchetype, DistrictId, Prop, Vec3 } from '../types.ts';
import { buildPlayerHouseColliders, type HouseGlassPaneSpec } from './player-house-layout.ts';

export const FLOOR_HEIGHT = 3.6;

export type FacadeStyle =
  | 'brick'
  | 'plaster'
  | 'glass'
  | 'masonry'
  | 'wood'
  | 'steel'
  | 'ice'
  | 'basalt';

export type BuildingShape =
  | 'box'
  | 'stepped_tower'
  | 'cylinder_tower'
  | 'podium_tower'
  | 'l_shape'
  | 'gable_roof'
  | 'dome';

export type InteractionKind =
  | 'shop'
  | 'armory'
  | 'fashion_shop'
  | 'tech_store'
  | 'clinic'
  | 'restaurant'
  | 'quest_terminal'
  | 'metro'
  | 'civic_bonus'
  | 'bounty_terminal'
  | 'supply_cache'
  | 'hotel_rest'
  | 'museum_codex'
  | 'arcade_challenge'
  | 'cinema_briefing'
  | 'safehouse'
  | 'panorama'
  | 'town_hall'
  | 'grocery'
  | 'library_codex'
  | 'auto_service';

export interface BuildingInteraction {
  id: string;
  buildingId: string;
  buildingName: string;
  archetype: BuildingArchetype;
  district: DistrictId;
  kind: InteractionKind;
  label: string;
  position: Vec3;
  radius: number;
  defaultFilter?: string;
}

export interface BuildingSpec {
  id: string;
  name: string;
  archetype: BuildingArchetype;
  district: DistrictId;
  x: number;
  z: number;
  w: number;
  d: number;
  floors: number;
  enterable: boolean;
  color: number;
  accent: number;
  facadeStyle?: FacadeStyle;
  shape?: BuildingShape;
  awningColor?: number;
  roofColor?: number;
  hasBalconies?: boolean;
  /** Élévation du plancher par rapport au niveau 0 (refuges alpins, belvédères sur relief). */
  baseY?: number;
}

export const ARCHETYPE_LABELS: Record<BuildingArchetype, string> = {
  shop: 'BOUTIQUE BW',
  armory: 'ARMURERIE',
  fashion_shop: 'BOUTIQUE MODE & TENUES',
  tech_store: 'TECH-STORE BW',
  bakery_cafe: 'BOULANGERIE & CAFÉ',
  restaurant: 'RESTAURANT',
  pharmacy: 'PHARMACIE',
  clinic: 'CLINIQUE',
  gas_station: 'STATION-SERVICE',
  cinema: 'SALLE DE CINÉMA',
  arcade_club: 'SALLE D’ARCADE & CLUB',
  museum_library: 'MUSÉE & BIBLIOTHÈQUE',
  library: 'BIBLIOTHÈQUE MUNICIPALE',
  town_hall: 'MAIRIE DE BLACKWORLD',
  supermarket: 'SUPERMARCHÉ BW',
  auto_garage: 'GARAGE AUTOMOBILE',
  hotel: 'HÔTEL',
  residential: 'RÉSIDENCE',
  office: 'BUREAUX',
  construction: 'CHANTIER EN CONSTRUCTION',
  hq_tower: 'TOUR OWL · QG',
  bank_bw: 'BANQUE BW',
  police_hq: 'POSTE SENTINELLES OWL',
  fire_station: 'CASERNE THERMIQUE',
  metro_station: 'STATION MÉTRO',
  greenhouse: 'SERRE BOTANIQUE',
  cryo_lab: 'STATION CRYO',
  foundry_forge: 'FORGE THERMIQUE',
  warehouse: 'HANGAR PORTUAIRE',
  skyscraper: 'GRATTE-CIEL',
  player_house: 'VILLA DU JOUEUR',
  ranger_station: 'PAVILLON DES GARDES',
  mountain_chalet: 'CHALET ALPIN',
  lake_boathouse: 'CAPITAINERIE DU LAC',
  zoo_pavilion: 'PAVILLON BIO-ZOO',
  observation_tower: 'BELVÉDÈRE PANORAMIQUE',
};

/** Archétypes à devanture commerciale équipés de vitrines larges. */
export const COMMERCIAL_ARCHETYPES = new Set<BuildingArchetype>([
  'shop',
  'armory',
  'fashion_shop',
  'tech_store',
  'bakery_cafe',
  'restaurant',
  'pharmacy',
  'cinema',
  'arcade_club',
  'supermarket',
  'library',
  'auto_garage',
]);

/** Archétypes recevant un auvent rayé standard (le cinéma dispose de sa propre marquise lumineuse). */
export const AWNING_ARCHETYPES = new Set<BuildingArchetype>([
  'shop',
  'armory',
  'fashion_shop',
  'tech_store',
  'bakery_cafe',
  'restaurant',
  'pharmacy',
  'arcade_club',
  'supermarket',
]);

export interface BuildingSignPlacement {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

/**
 * Calcule le placement exact et garanti sans occlusion de l'enseigne d'un bâtiment visitable :
 *  - Cinéma : montée sur la face avant de la marquise lumineuse (z + d/2 + 1.44, y = 3.28) ;
 *  - Bâtiments à balcons : montée sur le garde-corps du 1er étage (z + d/2 + 0.90, y = 4.16) ;
 *  - Banques & Musées (colonnade) : montée sur l'entablement au-dessus des colonnes (z + d/2 + 0.58, y = 4.06) ;
 *  - Stations-service / Métro (1 étage) : montée sur le bandeau supérieur avant ;
 *  - Autres commerces / lieux visitables : au-dessus du linteau de porte et de l'auvent (y = 4.02, z + d/2 + 0.28).
 */
export function computeBuildingSignPlacement(spec: BuildingSpec): BuildingSignPlacement | null {
  if (!spec.enterable || spec.archetype === 'player_house') return null;
  const baseY = spec.baseY ?? 0;
  const h = buildingHeight(spec);
  const frontZ = spec.z + spec.d / 2;

  if (spec.archetype === 'cinema') {
    const w = Math.min(5.2, spec.w * 0.52);
    return { x: spec.x, y: baseY + 3.28, z: frontZ + 1.44, w, h: 0.62 };
  }
  if (spec.archetype === 'gas_station') {
    const w = Math.min(4.8, spec.w * 0.5);
    return { x: spec.x, y: baseY + h - 0.24, z: frontZ + 0.38, w, h: 0.72 };
  }
  if (spec.archetype === 'metro_station') {
    const w = Math.min(4.6, spec.w * 0.52);
    return { x: spec.x, y: baseY + h - 0.36, z: frontZ + 0.32, w, h: 0.72 };
  }
  if (spec.hasBalconies && spec.floors >= 2) {
    const w = Math.min(4.4, spec.w * 0.46);
    return { x: spec.x, y: baseY + FLOOR_HEIGHT + 0.56, z: frontZ + 0.9, w, h: 0.72 };
  }
  if (spec.archetype === 'bank_bw' || spec.archetype === 'museum_library') {
    const w = Math.min(4.8, spec.w * 0.48);
    return { x: spec.x, y: baseY + FLOOR_HEIGHT + 0.46, z: frontZ + 0.58, w, h: 0.82 };
  }
  const w = Math.min(4.6, spec.w * 0.5);
  const signH = Math.min(0.84, w / 5.2);
  const y = baseY + (spec.floors >= 2 ? FLOOR_HEIGHT + 0.44 : Math.min(h - 0.65, 3.58));
  return { x: spec.x, y, z: frontZ + 0.28, w, h: signH };
}

export function buildingHeight(spec: BuildingSpec): number {
  if (spec.archetype === 'gas_station') return 4.8;
  if (spec.archetype === 'metro_station') return 4.6;
  return Math.max(4.4, spec.floors * FLOOR_HEIGHT + 0.6);
}

export interface BuildingBalconySpec {
  floor: number;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  slabH: number;
  railH: number;
  railThick: number;
}

export interface BuildingGlassSpec extends HouseGlassPaneSpec {
  glassKind: 'glass' | 'storefront';
}

const SHAPED_NON_ENTERABLE = new Set<BuildingShape>([
  'cylinder_tower',
  'stepped_tower',
  'podium_tower',
  'l_shape',
]);

/**
 * Calcule les balcons en porte-à-faux d'un bâtiment (géométrie partagée
 * à l'identique entre les colliders et le rendu 3D, en réservant le couloir d'échelle).
 */
export function computeBuildingBalconies(spec: BuildingSpec): BuildingBalconySpec[] {
  if (!spec.hasBalconies || spec.floors < 2 || spec.archetype === 'player_house') return [];
  if (!spec.enterable && spec.shape && SHAPED_NON_ENTERABLE.has(spec.shape)) return [];
  const baseY = spec.baseY ?? 0;
  const out: BuildingBalconySpec[] = [];
  // Largeur bornée pour laisser l'échelle de façade (x - 0.34*w) parfaitement dégagée
  const w = Math.min(spec.w * (spec.enterable ? 0.56 : 0.54), Math.max(2.0, spec.w * 0.62 - 0.9));
  const d = 0.85;
  const z = spec.z + spec.d / 2 + d / 2;
  for (let f = 1; f < spec.floors; f++) {
    out.push({
      floor: f,
      x: spec.x,
      y: baseY + f * FLOOR_HEIGHT + 0.08,
      z,
      w,
      d,
      slabH: 0.14,
      railH: 0.96,
      railThick: 0.08,
    });
  }
  return out;
}

function appendBalconyColliders(out: Prop[], spec: BuildingSpec): void {
  for (const bal of computeBuildingBalconies(spec)) {
    out.push({
      kind: 'balcony',
      x: bal.x,
      z: bal.z,
      w: bal.w,
      d: bal.d,
      h: bal.slabH,
      y: bal.y,
      color: spec.color,
      collisionOnly: true,
      topWalkable: true,
      district: spec.district,
      buildingId: spec.id,
    });
    const ry = bal.y + bal.slabH;
    out.push(
      {
        kind: 'railing',
        x: bal.x,
        z: bal.z + bal.d / 2 - bal.railThick / 2,
        w: bal.w,
        d: bal.railThick,
        h: bal.railH,
        y: ry,
        collisionOnly: true,
        noVault: true,
        district: spec.district,
        buildingId: spec.id,
      },
      {
        kind: 'railing',
        x: bal.x - bal.w / 2 + bal.railThick / 2,
        z: bal.z,
        w: bal.railThick,
        d: bal.d,
        h: bal.railH,
        y: ry,
        collisionOnly: true,
        noVault: true,
        district: spec.district,
        buildingId: spec.id,
      },
      {
        kind: 'railing',
        x: bal.x + bal.w / 2 - bal.railThick / 2,
        z: bal.z,
        w: bal.railThick,
        d: bal.d,
        h: bal.railH,
        y: ry,
        collisionOnly: true,
        noVault: true,
        district: spec.district,
        buildingId: spec.id,
      }
    );
  }
}

/**
 * Liste déterministe de toutes les baies vitrées & vitrines cassables d'un bâtiment visitable.
 */
export function computeBuildingGlassPanels(spec: BuildingSpec): BuildingGlassSpec[] {
  if (
    !spec.enterable ||
    spec.archetype === 'player_house' ||
    spec.archetype === 'construction' ||
    spec.archetype === 'gas_station' ||
    spec.archetype === 'metro_station'
  ) {
    return [];
  }
  const panes: BuildingGlassSpec[] = [];
  const baseY = spec.baseY ?? 0;
  const { x, z, w, d, floors } = spec;
  const wallThick = 0.28;
  let seq = 0;

  // Baies latérales Est/Ouest (tous étages : 2 travées par face entre les 3 trumeaux de 1.3 m)
  const bayD = d / 2 - 1.95;
  if (bayD > 0.35) {
    const offZ = d / 4 - 0.325;
    for (const side of [-1, 1] as const) {
      const xPos = x + side * (w / 2 - wallThick / 2);
      for (let f = 0; f < floors; f++) {
        const winY = baseY + f * FLOOR_HEIGHT + 1.05;
        for (const zs of [-1, 1] as const) {
          panes.push({
            id: `${spec.id}-glass-${seq++}`,
            x: xPos,
            y: winY,
            z: z + zs * offZ,
            w: 0.06,
            d: bayD,
            h: 1.5,
            isStorefront: f === 0,
            glassKind: f === 0 ? 'storefront' : 'glass',
            buildingId: spec.id,
          });
        }
      }
    }
  }

  // Baies Nord/Sud aux étages >= 1 (2 travées par face entre les 3 trumeaux de 1.1 m)
  const bayW = w / 2 - 1.65;
  if (bayW > 0.35) {
    const offX = w / 4 - 0.275;
    for (const side of [-1, 1] as const) {
      const zPos = z + side * (d / 2 - wallThick / 2);
      for (let f = 1; f < floors; f++) {
        const winY = baseY + f * FLOOR_HEIGHT + 1.05;
        for (const xs of [-1, 1] as const) {
          panes.push({
            id: `${spec.id}-glass-${seq++}`,
            x: x + xs * offX,
            y: winY,
            z: zPos,
            w: bayW,
            d: 0.06,
            h: 1.5,
            isStorefront: false,
            glassKind: 'glass',
            buildingId: spec.id,
          });
        }
      }
    }
  }

  // Vitrines commerciales de façade +Z au rez-de-chaussée
  if (COMMERCIAL_ARCHETYPES.has(spec.archetype)) {
    const wideDoor =
      spec.archetype === 'warehouse' ||
      spec.archetype === 'fire_station' ||
      spec.archetype === 'hq_tower' ||
      spec.archetype === 'museum_library' ||
      spec.archetype === 'bank_bw';
    const doorHalf = wideDoor ? 2.3 : 1.75;
    const vitW = Math.max(1.2, w / 2 - doorHalf - 0.8);
    if (w / 2 - doorHalf > 1.2) {
      for (const side of [-1, 1] as const) {
        panes.push({
          id: `${spec.id}-glass-${seq++}`,
          x: x + side * (doorHalf + vitW / 2 + 0.3),
          y: baseY + 0.4,
          z: z + d / 2 + 0.04,
          w: vitW,
          d: 0.08,
          h: 2.2,
          isStorefront: true,
          glassKind: 'storefront',
          buildingId: spec.id,
        });
      }
    }
  }

  return panes;
}

/**
 * Construit les colliders physiques exacts d'un bâtiment (visitable ou d'îlot).
 */
export function buildBuildingColliders(spec: BuildingSpec): Prop[] {
  const h = buildingHeight(spec);
  const baseY = spec.baseY ?? 0;
  if (!spec.enterable) {
    const isShaped = !!spec.shape && SHAPED_NON_ENTERABLE.has(spec.shape);
    const out: Prop[] = [
      {
        kind: 'building',
        x: spec.x,
        z: spec.z,
        w: spec.w,
        d: spec.d,
        h,
        y: baseY,
        color: spec.color,
        label: spec.name,
        enterable: false,
        solid: !isShaped,
        archetype: spec.archetype,
        district: spec.district,
        buildingId: spec.id,
      },
    ];
    const addBox = (
      x: number,
      z: number,
      w: number,
      d: number,
      height: number,
      y = 0,
      extra?: Partial<Prop>
    ) => {
      if (w <= 0.05 || d <= 0.05 || height <= 0.05) return;
      out.push({
        kind: extra?.kind ?? 'wall',
        x,
        z,
        w,
        d,
        h: height,
        y: baseY + y,
        color: spec.color,
        collisionOnly: true,
        district: spec.district,
        buildingId: spec.id,
        ...extra,
      });
    };

    if (spec.shape === 'cylinder_tower') {
      const rad = Math.min(spec.w, spec.d) * 0.48;
      const podH = Math.min(h * 0.22, 8.0);
      addBox(spec.x, spec.z, spec.w, spec.d, podH, 0);
      const octSide = rad * Math.SQRT2;
      addBox(spec.x, spec.z, octSide, octSide, h - podH, podH);
      addBox(spec.x, spec.z, octSide, octSide, h - podH, podH, { obb: true, rotY: Math.PI / 4 });
    } else if (spec.shape === 'stepped_tower') {
      const h1 = h * 0.46;
      const h2 = h * 0.32;
      const h3 = h - h1 - h2;
      addBox(spec.x, spec.z, spec.w, spec.d, h1, 0);
      addBox(spec.x, spec.z, spec.w * 0.78, spec.d * 0.78, h2, h1);
      addBox(spec.x, spec.z, spec.w * 0.54, spec.d * 0.54, h3, h1 + h2);
    } else if (spec.shape === 'podium_tower') {
      const podH = Math.min(7.6, h * 0.34);
      const towerH = Math.max(4, h - podH);
      addBox(spec.x, spec.z, spec.w, spec.d, podH, 0);
      addBox(spec.x - spec.w * 0.08, spec.z - spec.d * 0.08, spec.w * 0.68, spec.d * 0.68, towerH, podH);
    } else if (spec.shape === 'l_shape') {
      const wing1W = spec.w;
      const wing1D = spec.d * 0.52;
      const wing1Z = spec.z - spec.d * 0.24;
      const wing2W = spec.w * 0.5;
      const wing2D = spec.d * 0.48;
      const wing2X = spec.x - spec.w * 0.25;
      const wing2Z = spec.z + spec.d * 0.26;
      const h2 = Math.max(FLOOR_HEIGHT * 2, h - FLOOR_HEIGHT);
      addBox(spec.x, wing1Z, wing1W, wing1D, h, 0);
      addBox(wing2X, wing2Z, wing2W, wing2D, h2, 0);
      addBox(spec.x + spec.w * 0.24, spec.z + spec.d * 0.24, spec.w * 0.42, spec.d * 0.42, 0.48, 0, { topWalkable: true });
    }

    appendBalconyColliders(out, spec);

    return out;
  }
  if (spec.archetype === 'player_house') {
    return buildPlayerHouseColliders(spec.id);
  }

  const out: Prop[] = [];
  const wall = (
    x: number,
    z: number,
    w: number,
    d: number,
    height: number,
    y = 0
  ) => {
    if (w > 0.05 && d > 0.05 && height > 0.05) {
      out.push({
        kind: 'wall',
        x,
        z,
        w,
        d,
        h: height,
        y: baseY + y,
        color: spec.color,
        collisionOnly: true,
        district: spec.district,
        buildingId: spec.id,
      });
    }
  };

  // Enveloppe logique (non solide : permet la détection d'intérieur & l'affichage carte)
  out.push({
    kind: 'building',
    x: spec.x,
    z: spec.z,
    w: spec.w,
    d: spec.d,
    h,
    y: baseY,
    color: spec.color,
    label: spec.name,
    enterable: true,
    solid: false,
    archetype: spec.archetype,
    district: spec.district,
    buildingId: spec.id,
  });

  // Dalle de fondation solide quand le bâtiment est surélevé sur terrain 3D (refuge alpin, belvédère…)
  if (baseY > 0.01) {
    wall(spec.x, spec.z, spec.w + 0.6, spec.d + 0.6, 0.36, -0.34);
  }

  const { x, z, w, d, floors } = spec;

  // ── Cas ouvert 1 : Chantier en construction ──
  if (spec.archetype === 'construction') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        wall(x + sx * (w / 2 - 0.35), z + sz * (d / 2 - 0.35), 0.7, 0.7, h, 0);
      }
    }
    if (w >= 16) {
      for (const sz of [-1, 1]) {
        wall(x, z + sz * (d / 2 - 0.35), 0.65, 0.65, h, 0);
      }
    }
  } else if (spec.archetype === 'gas_station') {
    // ── Cas ouvert 2 : Station-service (auvent + 4 piliers + boutique au fond + 2 îlots pompes) ──
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        wall(x + sx * (w / 2 - 0.55), z + sz * (d / 2 - 0.55), 0.55, 0.55, h - 0.5, 0);
      }
    }
    // Toit auvent
    wall(x, z, w + 0.4, d + 0.4, 0.45, h - 0.45);
    // Deux îlots de pompes à essence praticables autour
    wall(x - w * 0.22, z + d * 0.14, 1.1, 2.2, 1.55, 0);
    wall(x + w * 0.22, z + d * 0.14, 1.1, 2.2, 1.55, 0);
    // Comptoir boutique station à l'arrière
    wall(x, z - d * 0.34, Math.min(5.4, w * 0.46), 1.0, 1.1, 0);
    return out;
  } else if (spec.archetype === 'metro_station') {
    // ── Cas ouvert 3 : Station Métro (arche ouverte + parois latérales + borne de voyage) ──
    const wallThick = 0.3;
    wall(x - w / 2 + wallThick / 2, z, wallThick, d, h, 0);
    wall(x + w / 2 - wallThick / 2, z, wallThick, d, h, 0);
    wall(x, z - d / 2 + wallThick / 2, w, wallThick, h, 0);
    wall(x, z, w + 0.3, d + 0.3, 0.32, h - 0.32);
    // Guichet / borne centrale au fond
    wall(x, z - d * 0.22, 3.2, 0.85, 1.1, 0);
    return out;
  } else {
    // ── Bâtiments fermés visitables avec larges portes physiques et baies vitrées ──
    const wideDoor =
      spec.archetype === 'warehouse' ||
      spec.archetype === 'fire_station' ||
      spec.archetype === 'hq_tower' ||
      spec.archetype === 'museum_library' ||
      spec.archetype === 'bank_bw';
    const doorHalf = wideDoor ? 2.3 : 1.75;
    const doorHeight = wideDoor ? 3.15 : 2.85;
    const wallThick = 0.28;

    for (const side of [-1, 1]) {
      const zPos = z + side * (d / 2 - wallThick / 2);
      const hasDoor =
        side === 1 ||
        spec.archetype === 'warehouse' ||
        spec.archetype === 'hq_tower' ||
        spec.archetype === 'office' ||
        spec.archetype === 'restaurant' ||
        spec.archetype === 'bakery_cafe' ||
        spec.archetype === 'hotel' ||
        spec.archetype === 'museum_library' ||
        spec.archetype === 'shop';
      if (hasDoor) {
        const segW = Math.max(0.4, w / 2 - doorHalf);
        wall(x - doorHalf - segW / 2, zPos, segW, wallThick, FLOOR_HEIGHT, 0);
        wall(x + doorHalf + segW / 2, zPos, segW, wallThick, FLOOR_HEIGHT, 0);
        wall(
          x,
          zPos,
          doorHalf * 2,
          wallThick,
          Math.max(0.2, FLOOR_HEIGHT - doorHeight),
          doorHeight
        );
      } else {
        wall(x, zPos, w, wallThick, FLOOR_HEIGHT, 0);
      }
      for (let f = 1; f < floors; f++) {
        const fy = f * FLOOR_HEIGHT;
        wall(x, zPos, w, wallThick, 1.05, fy);
        wall(x, zPos, w, wallThick, Math.max(0.4, FLOOR_HEIGHT - 2.55), fy + 2.55);
        for (const px of [-w / 2 + 0.55, 0, w / 2 - 0.55]) {
          wall(x + px, zPos, 1.1, wallThick, 1.5, fy + 1.05);
        }
      }
    }

    for (const side of [-1, 1]) {
      const xPos = x + side * (w / 2 - wallThick / 2);
      for (let f = 0; f < floors; f++) {
        const fy = f * FLOOR_HEIGHT;
        wall(xPos, z, wallThick, d, 1.05, fy);
        wall(xPos, z, wallThick, d, Math.max(0.4, FLOOR_HEIGHT - 2.55), fy + 2.55);
        for (const pz of [-d / 2 + 0.65, 0, d / 2 - 0.65]) {
          wall(xPos, z + pz, wallThick, 1.3, 1.5, fy + 1.05);
        }
      }
    }
  }

  // Escaliers intérieurs en double volée alternée (aucun blocage de hauteur sur 3+ étages)
  const stairWidth = 1.9;
  const stairX1 = x + w / 2 - stairWidth / 2 - 0.55;
  const hasSwitchback = floors >= 3;
  const stairX2 = stairX1 - (stairWidth + 0.2);
  const shaftWidth = hasSwitchback ? stairWidth * 2 + 1.4 : stairWidth + 1.2;
  for (let f = 1; f < floors; f++) {
    const slabY = f * FLOOR_HEIGHT - 0.22;
    const mainW = Math.max(2, w - shaftWidth);
    wall(x - shaftWidth / 2, z, mainW, d - 0.4, 0.22, slabY);

    const oddFlight = f % 2 === 1;
    const laneX = oddFlight || !hasSwitchback ? stairX1 : stairX2;
    const landingW = hasSwitchback ? stairWidth * 2 + 1.4 : stairWidth + 0.5;
    const landingX = hasSwitchback ? (stairX1 + stairX2) / 2 - 0.35 : stairX1;
    const landZ = oddFlight ? z - d / 2 + 1.15 : z + d / 2 - 1.15;
    wall(landingX, landZ, landingW, 1.8, 0.22, slabY);

    const steps = 20;
    const baseY = (f - 1) * FLOOR_HEIGHT;
    const run = Math.max(3.4, d - 4.0);
    const stepDepth = run / steps;
    const stepThick = Math.max(0.28, FLOOR_HEIGHT / steps + 0.08);
    if (oddFlight) {
      const startZ = f === 1 ? z + d / 2 - 1.65 : z + d / 2 - 2.05;
      for (let s = 0; s < steps; s++) {
        const topY = baseY + ((s + 1) * FLOOR_HEIGHT) / steps;
        const botY = Math.max(baseY, topY - stepThick);
        wall(laneX, startZ - stepDepth * (s + 0.5), stairWidth, stepDepth + 0.02, topY - botY, botY);
      }
    } else {
      const startZ = z - d / 2 + 2.05;
      for (let s = 0; s < steps; s++) {
        const topY = baseY + ((s + 1) * FLOOR_HEIGHT) / steps;
        const botY = Math.max(baseY, topY - stepThick);
        wall(laneX, startZ + stepDepth * (s + 0.5), stairWidth, stepDepth + 0.02, topY - botY, botY);
      }
    }
  }

  // Toiture solide
  wall(x, z, w + 0.24, d + 0.24, 0.28, h - 0.28);

  // Mobilier / comptoirs avec collision physique propre
  if (
    spec.archetype === 'shop' ||
    spec.archetype === 'armory' ||
    spec.archetype === 'fashion_shop' ||
    spec.archetype === 'tech_store' ||
    spec.archetype === 'clinic' ||
    spec.archetype === 'pharmacy' ||
    spec.archetype === 'bank_bw' ||
    spec.archetype === 'police_hq'
  ) {
    wall(x - w * 0.14, z - d * 0.24, Math.min(5.2, w * 0.42), 0.9, 1.05, 0);
  } else if (spec.archetype === 'restaurant' || spec.archetype === 'bakery_cafe') {
    wall(x - w * 0.18, z - d * 0.25, Math.min(4.8, w * 0.4), 0.85, 1.02, 0);
    for (const tx of [-w * 0.28, w * 0.2]) {
      wall(x + tx, z + d * 0.12, 1.25, 1.25, 0.78, 0);
    }
    // Tables de terrasse extérieure hors couloir de porte (+Z)
    for (const tx of [-w * 0.28, w * 0.28]) {
      wall(x + tx, z + d / 2 + 1.65, 1.15, 1.15, 0.78, 0);
    }
  } else if (spec.archetype === 'cinema') {
    for (let r = 0; r < 3; r++) {
      wall(x - 0.9, z + d * 0.22 - r * 2.1, Math.min(w * 0.58, 9), 1.35, 0.2 + r * 0.2, 0);
    }
  } else if (spec.archetype === 'arcade_club') {
    wall(x - w * 0.16, z - d * 0.24, Math.min(4.6, w * 0.38), 0.85, 1.05, 0);
    for (const ax of [-w * 0.32, w * 0.12]) {
      wall(x + ax, z + d * 0.06, 0.9, 2.4, 1.65, 0);
    }
  } else if (spec.archetype === 'museum_library' || spec.archetype === 'hotel' || spec.archetype === 'mountain_chalet' || spec.archetype === 'zoo_pavilion') {
    wall(x - w * 0.16, z - d * 0.22, 3.6, 0.9, 1.0, 0);
    wall(x - w * 0.22, z + d * 0.12, 1.6, 1.6, 1.15, 0);
  } else if (spec.archetype === 'ranger_station' || spec.archetype === 'lake_boathouse') {
    wall(x - w * 0.14, z - d * 0.24, Math.min(4.8, w * 0.4), 0.9, 1.02, 0);
  } else if (spec.archetype === 'office' || spec.archetype === 'hq_tower' || spec.archetype === 'residential') {
    wall(x - w * 0.18, z - d * 0.14, 3.0, 0.85, 0.92, 0);
    wall(x - w * 0.22, z + d * 0.16, 2.0, 0.8, 0.78, 0);
  } else if (spec.archetype === 'construction') {
    wall(x - w * 0.2, z, 2.2, 1.4, 1.15, 0);
    if (floors >= 2) {
      wall(x - w * 0.18, z - d * 0.1, 2.0, 1.1, 1.05, FLOOR_HEIGHT);
    }
  } else if (spec.archetype === 'warehouse' || spec.archetype === 'foundry_forge' || spec.archetype === 'fire_station') {
    wall(x - w * 0.24, z - 0.5, 2.4, 2.4, 1.8, 0);
  } else if (spec.archetype === 'supermarket') {
    // Comptoir de caisse + rayons parallèles garnissant l'allée centrale.
    wall(x - w * 0.14, z - d * 0.24, Math.min(5.0, w * 0.4), 1.0, 1.05, 0);
    const aisleW = Math.min(1.1, w * 0.08);
    for (const rx of [-w * 0.28, 0, w * 0.28]) {
      wall(x + rx, z + d * 0.08, aisleW, d * 0.34, 1.32, 0);
    }
    // Gondoles réfrigérées le long du mur du fond.
    wall(x, z - d * 0.4, w * 0.5, 0.9, 1.9, 0);
  } else if (spec.archetype === 'library') {
    // Banque d'accueil + rangées de rayonnages perpendiculaires.
    wall(x - w * 0.16, z - d * 0.22, 3.4, 0.9, 1.0, 0);
    for (let r = 0; r < 3; r++) {
      wall(x - w * 0.24 + r * (w * 0.24), z + d * 0.12, 0.7, d * 0.3, 2.05, 0);
    }
    // Tables de lecture.
    wall(x + w * 0.24, z + d * 0.22, 1.6, 1.0, 0.76, 0);
  } else if (spec.archetype === 'town_hall') {
    // Long comptoir d'accueil + deux bureaux latéraux.
    wall(x - w * 0.14, z - d * 0.24, Math.min(6.0, w * 0.5), 1.1, 1.08, 0);
    for (const bx of [-w * 0.3, w * 0.3]) {
      wall(x + bx, z + d * 0.1, 2.2, 1.4, 0.78, 0);
    }
    if (floors >= 2) {
      wall(x - w * 0.2, z - d * 0.1, 2.6, 1.2, 0.8, FLOOR_HEIGHT);
    }
  } else if (spec.archetype === 'auto_garage') {
    // Pont élévateur central + établi et casiers à outils.
    wall(x + w * 0.08, z + d * 0.04, 3.2, 5.4, 0.16, 0);
    wall(x - w * 0.32, z - d * 0.18, 2.4, 0.9, 1.0, 0);
    wall(x - w * 0.32, z + d * 0.2, 1.0, 2.6, 2.0, 0);
    // Pneus empilés près de l'entrée de service.
    wall(x + w * 0.34, z - d * 0.24, 1.2, 1.2, 1.1, 0);
  }

  // Balcons extérieurs + garde-corps infranchissables & vitrages cassables des bâtiments visitables
  appendBalconyColliders(out, spec);
  for (const gp of computeBuildingGlassPanels(spec)) {
    out.push({
      kind: 'window_glass',
      glassId: gp.id,
      x: gp.x,
      z: gp.z,
      w: gp.w,
      d: gp.d,
      h: gp.h,
      y: gp.y,
      solid: true,
      dynamic: true,
      passBullets: false,
      collisionOnly: true,
      noVault: true,
      district: spec.district,
      buildingId: spec.id,
    });
  }

  return out;
}

const VENUE_KINDS: Record<'cinema' | 'arcade_club' | 'museum_library' | 'hotel', InteractionKind> = {
  cinema: 'cinema_briefing',
  arcade_club: 'arcade_challenge',
  museum_library: 'museum_codex',
  hotel: 'hotel_rest',
};

const VENUE_LABELS: Record<'cinema' | 'arcade_club' | 'museum_library' | 'hotel', string> = {
  cinema: 'BRIEFING TACTIQUE · PROCHAINE CIBLE',
  arcade_club: 'DÉFI RÉFLEXES · 5 MANCHES',
  museum_library: 'CODEX DU QUARTIER',
  hotel: 'CHAMBRE · REPOS COMPLET',
};

const SUPPLY_LABELS: Partial<Record<BuildingArchetype, string>> = {
  greenhouse: 'RÉCOLTE DE LA SERRE (+SOINS & BW)',
  cryo_lab: 'CAISSON CRYO (+ARMURE & BW)',
  foundry_forge: 'ÉTABLI DE FORGE (+MUNITIONS & GRENADES)',
  warehouse: 'STOCK DU HANGAR (+ÉQUIPEMENTS)',
  construction: 'CONTENEUR DE CHANTIER (+ARMURE & FUMIGÈNES)',
};

export function buildingInteraction(spec: BuildingSpec): BuildingInteraction | null {
  const baseY = spec.baseY ?? 0;
  if (spec.archetype === 'skyscraper') {
    // Belvédère accessible depuis le parvis, même quand la tour n'est pas visitable.
    return {
      id: `int-${spec.id}`,
      buildingId: spec.id,
      buildingName: spec.name,
      archetype: spec.archetype,
      district: spec.district,
      kind: 'panorama',
      label: `BELVÉDÈRE · REPÉRER LES LIEUX · ${spec.name}`,
      position: { x: spec.x, y: baseY, z: spec.z + spec.d / 2 + 1.8 },
      radius: 3.5,
    };
  }
  if (!spec.enterable) return null;
  const counterPos: Vec3 = { x: spec.x - spec.w * 0.14, y: baseY, z: spec.z - spec.d * 0.24 + 1.65 };

  switch (spec.archetype) {
    case 'shop':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'shop',
        label: `OUVRIR LA BOUTIQUE BW · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
        defaultFilter: 'all',
      };
    case 'armory':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'armory',
        label: `OUVRIR L’ARMURERIE & SKINS · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
        defaultFilter: 'weapons',
      };
    case 'fashion_shop':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'fashion_shop',
        label: `BOUTIQUE TENUES & SKINS · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
        defaultFilter: 'outfits',
      };
    case 'tech_store':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'tech_store',
        label: `TECH-STORE EFFETS & SKINS · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
        defaultFilter: 'effects',
      };
    case 'clinic':
    case 'pharmacy':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'clinic',
        label: `SOINS COMPLETS & MEDKITS · ${spec.name}`,
        position: counterPos,
        radius: 4.6,
      };
    case 'restaurant':
    case 'bakery_cafe':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'restaurant',
        label: `SE RESTAURER (+60 HP & ENDURANCE) · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.18, y: 0, z: spec.z - spec.d * 0.25 + 1.55 },
        radius: 4.5,
      };
    case 'hq_tower':
    case 'bank_bw':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'quest_terminal',
        label:
          spec.archetype === 'bank_bw'
            ? `TERMINAL BANQUE BW · QUÊTES & PRIMES`
            : `TERMINAL TOUR OWL · QUÊTES & OPÉRATIONS`,
        position: { x: spec.x - spec.w * 0.14, y: 0, z: spec.z - spec.d * 0.2 + 1.65 },
        radius: 4.8,
      };
    case 'metro_station':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'metro',
        label: `MÉTRO BLACKOWL · VOYAGE RAPIDE`,
        position: { x: spec.x, y: baseY, z: spec.z - spec.d * 0.22 + 1.8 },
        radius: 5.0,
      };
    case 'gas_station':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'shop',
        label: `SUPÉRETTE STATION BW · ${spec.name}`,
        position: { x: spec.x, y: baseY, z: spec.z - spec.d * 0.34 + 1.7 },
        radius: 4.8,
        defaultFilter: 'all',
      };
    case 'cinema':
    case 'arcade_club':
    case 'museum_library':
    case 'hotel':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: VENUE_KINDS[spec.archetype],
        label: `${VENUE_LABELS[spec.archetype]} · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.14, y: baseY, z: spec.z - spec.d * 0.18 + 1.65 },
        radius: 4.6,
      };
    case 'residential':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'safehouse',
        label: `PLANQUE · COFFRE & REPOS · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.2, y: baseY, z: spec.z - spec.d / 2 + 1.6 },
        radius: 3.4,
      };
    case 'police_hq':
    case 'fire_station':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'civic_bonus',
        label:
          spec.archetype === 'police_hq'
            ? `RAVITAILLEMENT SENTINELLES & ARMURE · ${spec.name}`
            : spec.archetype === 'fire_station'
              ? `ÉQUIPEMENT CASERNE (+SOINS & FUMIGÈNES) · ${spec.name}`
              : `EXPLORER & RÉCUPÉRER BONUS DE LIEU · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.14, y: baseY, z: spec.z - spec.d * 0.18 + 1.65 },
        radius: 4.6,
      };
    case 'office':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'bounty_terminal',
        label: `TERMINAL CONTRAT & PIRATAGE · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.18, y: baseY, z: spec.z - spec.d * 0.14 + 1.4 },
        radius: 4.6,
      };
    case 'greenhouse':
    case 'cryo_lab':
    case 'foundry_forge':
    case 'warehouse':
    case 'construction':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'supply_cache',
        label: `${SUPPLY_LABELS[spec.archetype] ?? 'CAISSE TACTIQUE (+ARMURE, MUNITIONS & BW)'} · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.2, y: baseY, z: spec.z + 0.4 },
        radius: 4.8,
      };
    case 'ranger_station':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'civic_bonus',
        label: `PAVILLON FORESTIER · SOINS & CARTE FAUNE · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
      };
    case 'mountain_chalet':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'hotel_rest',
        label: `REFUGE ALPIN · REPOS & CHOCOLAT CHAUD · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.14, y: baseY, z: spec.z - spec.d * 0.18 + 1.65 },
        radius: 4.8,
      };
    case 'lake_boathouse':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'shop',
        label: `CAPITAINERIE & ÉQUIPEMENT · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
        defaultFilter: 'all',
      };
    case 'zoo_pavilion':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'museum_codex',
        label: `PAVILLON BIO-ZOO · CODEX DES ESPÈCES · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.14, y: baseY, z: spec.z - spec.d * 0.18 + 1.65 },
        radius: 4.8,
      };
    case 'observation_tower':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'panorama',
        label: `PANORAMA FORESTIER · REPÉRER LES LIEUX · ${spec.name}`,
        position: {
          x: spec.x - spec.w * 0.18,
          y: baseY + Math.max(0, spec.floors - 1) * FLOOR_HEIGHT,
          z: spec.z,
        },
        radius: 5.0,
      };
    case 'player_house':
      return null;
    case 'town_hall':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'town_hall',
        label: `ACCUEIL DE LA MAIRIE · ÉTAT CIVIL & PRIMES · ${spec.name}`,
        position: counterPos,
        radius: 4.8,
      };
    case 'supermarket':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'grocery',
        label: `SUPERMARCHÉ BW · RAVITAILLEMENT & PROVISIONS · ${spec.name}`,
        position: counterPos,
        radius: 5.0,
        defaultFilter: 'all',
      };
    case 'library':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'library_codex',
        label: `BIBLIOTHÈQUE · CODEX & ARCHIVES DU QUARTIER · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.14, y: baseY, z: spec.z - spec.d * 0.18 + 1.65 },
        radius: 4.8,
      };
    case 'auto_garage':
      return {
        id: `int-${spec.id}`,
        buildingId: spec.id,
        buildingName: spec.name,
        archetype: spec.archetype,
        district: spec.district,
        kind: 'auto_service',
        label: `GARAGE AUTO · RÉPARATION & CARROSSERIE · ${spec.name}`,
        position: { x: spec.x - spec.w * 0.16, y: baseY, z: spec.z - spec.d * 0.2 + 1.7 },
        radius: 4.8,
      };
    default:
      return null;
  }
}
