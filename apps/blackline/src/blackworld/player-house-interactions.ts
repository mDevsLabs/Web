/**
 * ============================================================================
 * INTERACTIONS DE LA VILLA, BOÎTE AUX LETTRES & FEUILLE DE ROUTE FUTURS CHAPITRES
 * ============================================================================
 *
 * Rassemble toutes les interactions réalistes (touche E) dans et autour de
 * la maison du joueur, ainsi que le contenu immersif du téléphone :
 *  - Courriers & colis de la boîte aux lettres (récompenses BW/XP + histoire) ;
 *  - Interrupteurs par pièce, porte de garage, électroménager cuisine, douche,
 *    lit (repos + sauvegarde), PC bureau, arsenal, dressing (boutique) et borne garage ;
 *  - Aperçu structuré des chapitres de la saison 2 (5..8) dans le smartphone.
 */

import type { DistrictId, Vec3 } from '../types.ts';
import { HOUSE_ROOMS, HOUSE_UPPER_Y, HOUSE_WALL_SWITCHES, PLAYER_HOUSE_LOT, getPlayerHouseStructureBoxes, type HouseRoomId } from './player-house-layout.ts';
import { rayBox } from '../math.ts';

/** Volumes structurels de la villa (murs/dalles), mis en cache : l'occlusion est testée à chaque interaction. */
let houseOccluders: ReturnType<typeof getPlayerHouseStructureBoxes> | null = null;
function houseWallOccluders() {
  houseOccluders ??= getPlayerHouseStructureBoxes().filter(
    (b) => b.role === 'ext_wall' || b.role === 'int_wall' || b.role === 'slab'
  );
  return houseOccluders;
}

export type HouseInteractionKind =
  | 'mailbox'
  | 'garage_door'
  | 'garage_manage'
  | 'garage_workbench'
  | 'light_switch'
  | 'kitchen_fridge'
  | 'kitchen_sink'
  | 'living_tv'
  | 'living_stereo'
  | 'security_panel'
  | 'armory_bench'
  | 'office_pc'
  | 'home_safe'
  | 'master_bed'
  | 'gym_rack'
  | 'bathroom_shower'
  | 'bathroom_sink'
  | 'dressing_boutique';

export interface HouseInteractionPoint {
  id: string;
  kind: HouseInteractionKind;
  room: HouseRoomId;
  label: string;
  position: Vec3;
  radius: number;
  floor: 0 | 1;
}

export interface MailboxEntry {
  id: string;
  sender: string;
  subject: string;
  body: string;
  rewardBw: number;
  rewardXp: number;
  dateLabel: string;
}

export interface FutureChapterPreview {
  number: number;
  id: string;
  title: string;
  district: DistrictId;
  teaser: string;
  prerequisite: string;
  status: 'EN PRODUCTION' | 'BIENTÔT DISPONIBLE' | 'PRÉVU';
}

export const PLAYER_MAILBOX_ENTRIES: readonly MailboxEntry[] = [
  {
    id: 'mail-welcome-owl',
    sender: 'Syndic du Quartier Owl',
    subject: 'Remise des clés — Villa N° 1 Owl',
    body: 'Bienvenue dans votre propriété au cœur d’Owl. Votre garage peut accueillir deux véhicules personnels et votre dressing est relié à la boutique BW.',
    rewardBw: 150,
    rewardXp: 80,
    dateLabel: 'Courrier de bienvenue',
  },
  {
    id: 'mail-garage-Voucher',
    sender: 'Concessionnaire Blackowl Motors',
    subject: 'Carte grise & entretien garage',
    body: 'Votre berline personnelle est prête dans le garage. Commandez de nouvelles voitures et motos depuis votre téléphone [T] ou à la boutique.',
    rewardBw: 100,
    rewardXp: 50,
    dateLabel: 'Service Véhicules',
  },
  {
    id: 'mail-security-alert',
    sender: 'Tour Owl · Renseignements',
    subject: 'Rapport sur les futurs chapitres',
    body: 'Des signaux cryptés ont été interceptés au-delà du secteur portuaire et sous Givremur. Consultez l’application « Chapitres futurs » sur votre téléphone.',
    rewardBw: 80,
    rewardXp: 60,
    dateLabel: 'Note confidentielle',
  },
];

export interface RadioStationSpec {
  id: 'synthwave' | 'lofi' | 'nightbass' | 'off';
  freq: string;
  name: string;
  genre: string;
  color: string;
}

export const RADIO_STATIONS: readonly RadioStationSpec[] = [
  { id: 'synthwave', freq: '98.4 FM', name: 'Blackowl Synthwave', genre: 'Électro nocturne · Pulse 125 BPM', color: '#ec4899' },
  { id: 'lofi', freq: '102.7 FM', name: 'Owl Chill Lo-Fi', genre: 'Rhodes doux · Détente villa', color: '#22b8cf' },
  { id: 'nightbass', freq: '107.3 FM', name: 'Vibe Night Bass', genre: 'Groove urbain · Underground', color: '#8b5cf6' },
  { id: 'off', freq: '---', name: 'Radio coupée', genre: 'Silence & ambiance naturelle', color: '#64748b' },
];

export interface PhoneContactSpec {
  id: string;
  name: string;
  role: string;
  district: DistrictId;
  note: string;
  actionLabel: string;
  actionType: 'valet' | 'gps_villa' | 'quests' | 'shop_armory';
}

export const PHONE_CONTACTS: readonly PhoneContactSpec[] = [
  {
    id: 'contact-concierge',
    name: 'Henri — Majordome Villa',
    role: 'Intendance · Villa N° 1',
    district: 'owl',
    note: '« Vos véhicules et votre suite vous attendent au quartier Owl. »',
    actionLabel: 'GPS Villa',
    actionType: 'gps_villa',
  },
  {
    id: 'contact-valet',
    name: 'Luc — Blackowl Motors',
    role: 'Service Voiturier Express',
    district: 'owl',
    note: '« Indiquez le slot et j’amène votre voiture sur la route la plus proche. »',
    actionLabel: 'Appeler Voiturier',
    actionType: 'valet',
  },
  {
    id: 'contact-armorer',
    name: 'Elena — Atelier Tactique',
    role: 'Fournisseuse Arsenal BW',
    district: 'braise',
    note: '« Nouveaux camouflages et équipements disponibles en boutique sécurisée. »',
    actionLabel: 'Armurerie',
    actionType: 'shop_armory',
  },
  {
    id: 'contact-informer',
    name: 'Spectre — Réseau Info',
    role: 'Contrats & Quêtes',
    district: 'apex_chantier',
    note: '« Des cibles prioritaires et contrats hebdomadaires viennent d’être publiés. »',
    actionLabel: 'Voir Quêtes',
    actionType: 'quests',
  },
];

export const FUTURE_CHAPTERS: readonly FutureChapterPreview[] = [
  {
    number: 5,
    id: 's2-5-eclipse',
    title: 'OPÉRATION ÉCLIPSE SOUTERRAINE',
    district: 'owl',
    teaser: 'Infiltration des tunnels d’alimentation sous la Place Centrale Owl pour couper les relais hostiles.',
    prerequisite: 'Terminer la saison 1 (chapitre 4)',
    status: 'EN PRODUCTION',
  },
  {
    number: 6,
    id: 's2-6-convoi',
    title: 'CONVOI BLINDÉ DE BRAISE',
    district: 'braise',
    teaser: 'Poursuite motorisée sur les boulevards thermiques et interception d’un convoi lourd depuis votre garage personnel.',
    prerequisite: 'Terminer le chapitre 5 + réputation Braise ≥ +30',
    status: 'BIENTÔT DISPONIBLE',
  },
  {
    number: 7,
    id: 's2-7-givre',
    title: 'SIGNAL ZÉRO DE GIVREMUR',
    district: 'givremur',
    teaser: 'Assaut coordonné contre la tour de brouillage arctique durant une tempête nocturne.',
    prerequisite: 'Terminer le chapitre 6 + 2 véhicules dans le garage',
    status: 'PRÉVU',
  },
  {
    number: 8,
    id: 's2-8-apex',
    title: 'PROTOCOLE CITADELLE APEX',
    district: 'port_aigue',
    teaser: 'Opération combinée terre-air au port de Port-Aigue pour neutraliser la plateforme offshore.',
    prerequisite: 'Terminer le chapitre 7 + grade Or sur 3 opérations',
    status: 'PRÉVU',
  },
];

export const HOUSE_INTERACTION_POINTS: readonly HouseInteractionPoint[] = [
  // Extérieur & Garage
  {
    id: 'hi-mailbox',
    kind: 'mailbox',
    room: 'exterieur',
    label: 'BOÎTE AUX LETTRES · RELEVER LE COURRIER',
    position: { x: PLAYER_HOUSE_LOT.mailbox.x, y: 0.8, z: PLAYER_HOUSE_LOT.mailbox.z },
    radius: 2.3,
    floor: 0,
  },
  {
    id: 'hi-garage-door-ext',
    kind: 'garage_door',
    room: 'exterieur',
    label: 'PORTE DU GARAGE · OUVRIR / FERMER',
    position: { x: 91.5, y: 1.0, z: 92.6 },
    radius: 2.1,
    floor: 0,
  },
  {
    id: 'hi-garage-door-int',
    kind: 'garage_door',
    room: 'garage',
    label: 'BOUTON GARAGE · OUVRIR / FERMER PORTE',
    position: { x: 91.4, y: 1.0, z: 90.3 },
    radius: 2.0,
    floor: 0,
  },
  {
    id: 'hi-garage-manage',
    kind: 'garage_manage',
    room: 'garage',
    label: 'BORNE GARAGE · CHOISIR LES 2 VÉHICULES',
    position: { x: 93.0, y: 1.0, z: 82.4 },
    radius: 2.1,
    floor: 0,
  },
  {
    id: 'hi-garage-workbench',
    kind: 'garage_workbench',
    room: 'garage',
    label: 'ATELIER GARAGE · RÉPARER & RENFORCER VÉHICULES (+15 %)',
    position: { x: 99.4, y: 1.0, z: 83.2 },
    radius: 2.2,
    floor: 0,
  },
  {
    id: 'hi-security-panel',
    kind: 'security_panel',
    room: 'entree',
    label: 'PANNEAU SÉCURITÉ · ARMER / DÉSARMER LA VILLA',
    position: { x: 89.2, y: 1.2, z: 90.8 },
    radius: 1.9,
    floor: 0,
  },

  // Salon & Cuisine (RDC)
  {
    id: 'hi-living-tv',
    kind: 'living_tv',
    room: 'salon',
    label: 'TÉLÉVISEUR · ALLUMER / ÉTEINDRE',
    position: { x: 78.3, y: 0.9, z: 84.3 },
    radius: 2.2,
    floor: 0,
  },
  {
    id: 'hi-living-stereo',
    kind: 'living_stereo',
    room: 'salon',
    label: 'CHAÎNE HI-FI & RADIO · AMBIANCE SONORE',
    position: { x: 75.8, y: 0.9, z: 88.2 },
    radius: 2.1,
    floor: 0,
  },
  {
    id: 'hi-kitchen-fridge',
    kind: 'kitchen_fridge',
    room: 'cuisine',
    label: 'CUISINE & FRIGO · CAFÉ / COLLATION (+SOINS & ENDURANCE)',
    position: { x: 82.1, y: 1.0, z: 76.0 },
    radius: 2.2,
    floor: 0,
  },
  {
    id: 'hi-kitchen-coffee',
    kind: 'kitchen_fridge',
    room: 'cuisine',
    label: 'CAFETIÈRE & ÎLOT · PRÉPARER UN ESPRESSO',
    position: { x: 78.2, y: 1.0, z: 76.1 },
    radius: 2.0,
    floor: 0,
  },
  {
    id: 'hi-kitchen-sink',
    kind: 'kitchen_sink',
    room: 'cuisine',
    label: 'ÉVIER · SE RAFRAÎCHIR (+20 PV)',
    position: { x: 76.2, y: 1.0, z: 75.9 },
    radius: 1.9,
    floor: 0,
  },

  // Arsenal (RDC)
  {
    id: 'hi-armory-bench',
    kind: 'armory_bench',
    room: 'arsenal',
    label: 'ARSENAL · MUNITIONS, ARMURE & ARMERIE',
    position: { x: 95.0, y: 1.0, z: 76.0 },
    radius: 2.5,
    floor: 0,
  },

  // Interrupteurs muraux (RDC + Extérieur, synchronisés avec HOUSE_WALL_SWITCHES)
  ...HOUSE_WALL_SWITCHES.filter((sw) => sw.floor === 0).map(
    (sw): HouseInteractionPoint => ({
      id: sw.id,
      kind: 'light_switch',
      room: sw.room,
      label: sw.label,
      position: { x: sw.x, y: sw.y, z: sw.z },
      radius: 1.35,
      floor: sw.floor,
    })
  ),

  // 1er Étage : Bureau, Chambres, Salle de bain, Dressing
  {
    id: 'hi-office-pc',
    kind: 'office_pc',
    room: 'bureau',
    label: 'POSTE PC BUREAU · OUVRIR TÉLÉPHONE & GESTION MAISON',
    position: { x: 86.2, y: HOUSE_UPPER_Y + 0.9, z: 88.7 },
    radius: 2.2,
    floor: 1,
  },
  {
    id: 'hi-home-safe',
    kind: 'home_safe',
    room: 'bureau',
    label: 'COFFRE-FORT PRIVÉ · RENTE QUOTIDIENNE (+120 BW)',
    position: { x: 90.1, y: HOUSE_UPPER_Y + 0.9, z: 87.6 },
    radius: 2.0,
    floor: 1,
  },
  {
    id: 'hi-master-bed',
    kind: 'master_bed',
    room: 'chambre',
    label: 'LIT PRINCIPAL · SE REPOSER & SAUVEGARDER',
    position: { x: 78.6, y: HOUSE_UPPER_Y + 0.8, z: 86.8 },
    radius: 2.3,
    floor: 1,
  },
  {
    id: 'hi-gym-rack',
    kind: 'gym_rack',
    room: 'chambre_sport',
    label: 'HALTÈRES & SPORT · SÉANCE EXPRESS (+ENDURANCE)',
    position: { x: 76.0, y: HOUSE_UPPER_Y + 0.8, z: 79.8 },
    radius: 2.1,
    floor: 1,
  },
  {
    id: 'hi-bath-shower',
    kind: 'bathroom_shower',
    room: 'salle_de_bain',
    label: 'DOUCHE & BAIGNOIRE · SOIN COMPLET (100 PV)',
    position: { x: 98.0, y: HOUSE_UPPER_Y + 0.9, z: 79.6 },
    radius: 2.3,
    floor: 1,
  },
  {
    id: 'hi-bath-sink',
    kind: 'bathroom_sink',
    room: 'salle_de_bain',
    label: 'LAVABO & MIROIR · SE RAFRAÎCHIR (+25 PV)',
    position: { x: 95.6, y: HOUSE_UPPER_Y + 0.9, z: 81.5 },
    radius: 2.0,
    floor: 1,
  },
  {
    id: 'hi-dressing',
    kind: 'dressing_boutique',
    room: 'dressing',
    label: 'DRESSING · BOUTIQUE & TENUES PERSONNELLES',
    position: { x: 95.8, y: HOUSE_UPPER_Y + 0.9, z: 88.2 },
    radius: 2.6,
    floor: 1,
  },

  // Interrupteurs 1er Étage (synchronisés avec HOUSE_WALL_SWITCHES)
  ...HOUSE_WALL_SWITCHES.filter((sw) => sw.floor === 1).map(
    (sw): HouseInteractionPoint => ({
      id: sw.id,
      kind: 'light_switch',
      room: sw.room,
      label: sw.label,
      position: { x: sw.x, y: sw.y, z: sw.z },
      radius: 1.35,
      floor: sw.floor,
    })
  ),
];

/** État initial par défaut des lumières de la maison. */
export function defaultHouseLights(): Record<HouseRoomId, boolean> {
  const out = {} as Record<HouseRoomId, boolean>;
  for (const r of HOUSE_ROOMS) out[r.id] = true;
  return out;
}

/** Trouve le point d'interaction fixe le plus proche du joueur au même étage. */
export function nearestHouseInteraction(pos: Vec3): HouseInteractionPoint | null {
  const floor: 0 | 1 = pos.y >= 2.7 ? 1 : 0;
  const playerOutsideFrontWall = pos.z > 91.9;
  let best: HouseInteractionPoint | null = null;
  let bestDist = Infinity;
  for (const pt of HOUSE_INTERACTION_POINTS) {
    if (pt.floor !== floor) continue;
    // Empêche d'actionner un interrupteur intérieur depuis l'extérieur à travers la baie vitrée (et inversement)
    if (pt.kind === 'light_switch') {
      if (pt.room === 'exterieur' && !playerOutsideFrontWall) continue;
      if (pt.room !== 'exterieur' && playerOutsideFrontWall) continue;
    }
    const dy = Math.abs(pos.y + 0.9 - pt.position.y);
    if (dy > 2.2) continue;
    const d = Math.hypot(pos.x - pt.position.x, pos.z - pt.position.z);
    if (d <= pt.radius && d < bestDist) {
      // Test de ligne de vue : n'active pas une interaction à travers un mur
      // (ex. coffre-fort/actionner un interrupteur depuis la pièce voisine).
      const eye = { x: pos.x, y: pos.y + 0.9, z: pos.z };
      const dx = pt.position.x - eye.x;
      const dy2 = pt.position.y - eye.y;
      const dz = pt.position.z - eye.z;
      const len = Math.hypot(dx, dy2, dz) || 1;
      const dir = { x: dx / len, y: dy2 / len, z: dz / len };
      let blocked = false;
      for (const w of houseWallOccluders()) {
        const t = rayBox(eye, dir, w, len);
        if (t !== null && t < len - 0.12) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      bestDist = d;
      best = pt;
    }
  }
  return best;
}
