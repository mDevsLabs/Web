/**
 * ============================================================================
 * SYSTÈME DE MISSIONS GUIDÉES, MISSIONS SECONDAIRES & CONTRATS — BLACKWORLD
 * ============================================================================
 *
 * Zéro import Three.js (100 % testable unitairement et léger) :
 *  - Campagne principale de 12 chapitres scénarisés à travers les 6 quartiers ;
 *  - 6 missions secondaires narratives (1 par quartier) valorisant les fontaines,
 *    allées végétales, sculptures, quais, serres et forges ;
 *  - 6 contrats rejouables à 3 paliers de difficulté (Standard / Vétéran / Élite) ;
 *  - 9 types d'objectifs : déplacement, tenue de zone, dialogue, élimination,
 *    interception aérienne, scan d'indices [E], sabotage de brouilleurs [E],
 *    reconnaissance de site [E] et escorte VIP ;
 *  - Objectifs bonus optionnels + grades (Bronze / Argent / Or) avec primes BW/XP.
 */

import { distance, seeded } from '../math.ts';
import type { DistrictId, Vec2 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { type BlackWorldDifficulty, scaleReward, scaleTimeLimit } from './difficulty.ts';
import { DISTRICTS } from './districts.ts';

export type MissionKind = 'campaign' | 'side' | 'contract';
export type MissionDifficulty = 'standard' | 'veteran' | 'elite';
export type MissionGrade = 'bronze' | 'silver' | 'gold';
export type BonusObjectiveKind = 'no_civilian_harm' | 'fast_clear' | 'precision_headshot';

/** Chapitre narratif regroupant trois opérations de campagne. */
export interface CampaignChapter {
  id: string;
  number: number;
  title: string;
  briefing: string;
  debrief: string;
  missionIds: readonly string[];
  rewardBw: number;
  rewardXp: number;
}

/**
 * Saison 1 de la campagne : quatre chapitres de trois opérations.
 * Les identifiants des missions `camp-*` restent inchangés pour préserver
 * les sauvegardes existantes ; seuls leur chapitre et leur opération changent.
 */
export const CAMPAIGN_CHAPTERS: readonly CampaignChapter[] = [
  {
    id: 'chapter-1',
    number: 1,
    title: 'PREMIERS CONTACTS',
    briefing:
      'Owl vous met à l’épreuve : sécurisez les contacts du quartier, identifiez les intermédiaires et gagnez la confiance du réseau local.',
    debrief:
      'Vos premiers contacts tiennent. Owl sait désormais qu’il peut compter sur vous pour les opérations sensibles.',
    missionIds: ['camp-1-owl', 'camp-2-sylva', 'camp-3-givremur'],
    rewardBw: 250,
    rewardXp: 400,
  },
  {
    id: 'chapter-2',
    number: 2,
    title: 'ESCALADE',
    briefing:
      'Le réseau se défend. Frappez les relais logistiques avant que la contre-offensive ne verrouille les quartiers Est et industriels.',
    debrief:
      'L’escalade tourne à votre avantage : les relais adverses tombent et vos alliés reprennent l’initiative.',
    missionIds: ['camp-4-apex', 'camp-5-port', 'camp-6-braise'],
    rewardBw: 400,
    rewardXp: 650,
  },
  {
    id: 'chapter-3',
    number: 3,
    title: 'LE RÉSEAU FANTÔME',
    briefing:
      'Des signaux fantômes traversent Blackowl. Remontez la piste des agents dormants et coupez leurs communications avant l’aube.',
    debrief:
      'Le réseau fantôme est aveugle. Vous tenez désormais une carte complète de ses cellules dormantes.',
    missionIds: ['camp-7-escort', 'camp-8-clues', 'camp-9-nexus'],
    rewardBw: 600,
    rewardXp: 900,
  },
  {
    id: 'chapter-4',
    number: 4,
    title: 'SOUVERAINETÉ',
    briefing:
      'Dernière ligne droite : protégez les caches de la ville, brisez le blocus et faites tomber le centre de commandement adverse.',
    debrief:
      'Blackowl reprend son souffle. La saison 1 s’achève sur une ville libre — et sur un nom que personne n’oubliera.',
    missionIds: ['camp-10-final', 'camp-11-caches', 'camp-12-blackout'],
    rewardBw: 900,
    rewardXp: 1400,
  },
];

/** Chapitre contenant une mission donnée (ou `null` hors campagne). */
export function campaignChapterOf(missionId: string): CampaignChapter | null {
  return CAMPAIGN_CHAPTERS.find((chapter) => chapter.missionIds.includes(missionId)) ?? null;
}

export type ObjectiveKind =
  | 'reach_location'
  | 'hold_zone'
  | 'dialogue'
  | 'eliminate_hostiles'
  | 'down_aircraft'
  | 'scan_clues'
  | 'escort_vip'
  | 'sabotage_relay'
  | 'recon_landmark'
  | 'destroy_cache'
  | 'disarm_charges'
  | 'stealth_reach';

/** Niveau d'alerte maximal d'une étape `stealth_reach` : reste sous le 2e niveau d'alerte (3,5). */
export const DEFAULT_STEALTH_ALERT = 3.4;

export interface BonusObjectiveSpec {
  kind: BonusObjectiveKind;
  label: string;
  targetSec?: number;
}

export interface MissionStepSpec {
  id: string;
  label: string;
  kind: ObjectiveKind;
  targetPos?: Vec2;
  /** Liste de points séquentiels (indices à scanner / brouilleurs à saboter). */
  targetPoints?: Vec2[];
  targetRadius?: number;
  targetBuildingId?: string;
  targetCount: number;
  /** Déclenche une escouade hostile à l'activation de cette étape. */
  spawnAmbush?: number;
  /** Libellé affiché sur l'invite contextuelle [E]. */
  interactLabel?: string;
  /** `stealth_reach` : alerte maximale tolérée (défaut `DEFAULT_STEALTH_ALERT`). */
  maxAlert?: number;
}

export interface MissionDefinition {
  id: string;
  kind: MissionKind;
  /** Chapitre de campagne (1..4) ; absent sur les missions secondaires et contrats. */
  chapter?: number;
  /** Opération au sein du chapitre (1..3). */
  operation?: number;
  difficulty: MissionDifficulty;
  title: string;
  briefing: string;
  debrief?: string;
  district: DistrictId;
  steps: MissionStepSpec[];
  timeLimitSec?: number;
  bonusObjective?: BonusObjectiveSpec;
  rewardBw: number;
  rewardXp: number;
  rewardScore: number;
  rewardRep: number;
}

export interface ActiveMissionState {
  def: MissionDefinition;
  stepIndex: number;
  progress: number;
  remainingSec: number | null;
  elapsedSec: number;
  civilianHarmed: boolean;
  headshots: number;
  collectedPoints: number[];
  vipSpawned?: boolean;
  /** `stealth_reach` : vrai dès que l'alerte est retombée sous le seuil pendant l'étape. */
  stealthArmed?: boolean;
}

export interface MissionHudSnapshot {
  id: string;
  kind: MissionKind;
  chapter?: number;
  chapterTitle: string | null;
  operation: number | null;
  chapterOperations: number | null;
  difficulty: MissionDifficulty;
  title: string;
  stepLabel: string;
  stepIndex: number;
  totalSteps: number;
  progress: number;
  targetCount: number;
  objectiveKind: ObjectiveKind;
  targetPos: Vec2 | null;
  distanceM: number | null;
  remainingSec: number | null;
  bonusLabel: string | null;
  bonusStatus: 'active' | 'met' | 'failed' | null;
  rewardBw: number;
  rewardXp: number;
  district: DistrictId;
}

export interface ChapterCompletion {
  chapterId: string;
  chapterNumber: number;
  title: string;
  debrief: string;
  grade: MissionGrade;
  /** Prime de chapitre effectivement versée (0 si déjà réclamée). */
  rewardBw: number;
  rewardXp: number;
}

export interface MissionEventOutcome {
  kind: 'step_advanced' | 'completed' | 'failed';
  /** Cause d'un échec : délai écoulé, joueur repéré pendant une étape furtive, ou VIP perdu. */
  reason?: 'timeout' | 'detected' | 'vip_lost';
  mission: MissionDefinition;
  nextStep?: MissionStepSpec;
  grade?: MissionGrade;
  bonusMet?: boolean;
  totalBw?: number;
  totalXp?: number;
  /** Présent uniquement lorsque la dernière opération vient de clôturer un chapitre. */
  chapter?: ChapterCompletion;
}

const INTERACTIVE_OBJECTIVE_KINDS = new Set<ObjectiveKind>([
  'scan_clues',
  'sabotage_relay',
  'recon_landmark',
  'disarm_charges',
]);

function buildingPos(city: BlackowlCityData, id: string, fallback: Vec2): Vec2 {
  const b = city.buildings.find((x) => x.id === id);
  if (!b) return fallback;
  return { x: b.x, z: b.z + b.d / 2 + 2.4 };
}

function plazaPos(city: BlackowlCityData, id: string, fallback: Vec2): Vec2 {
  const pl = city.plazas.find((x) => x.id === id);
  return pl ? { x: pl.x, z: pl.z } : fallback;
}

function ringOffsets(center: Vec2, radius: number, count: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + 0.4;
    pts.push({
      x: Math.round((center.x + Math.cos(ang) * radius) * 10) / 10,
      z: Math.round((center.z + Math.sin(ang) * radius) * 10) / 10,
    });
  }
  return pts;
}

/** Construit les 12 chapitres de la campagne guidée Blackowl. */
export function buildCampaignMissions(city: BlackowlCityData): MissionDefinition[] {
  const owlHq = buildingPos(city, 'owl-hq', DISTRICTS.owl.fastTravel);
  const owlShop = buildingPos(city, 'owl-shop-main', DISTRICTS.owl.fastTravel);
  const owlPlaza = plazaPos(city, 'plaza-owl', DISTRICTS.owl.fastTravel);
  const sylvaGreen = buildingPos(city, 'sylva-greenhouse', DISTRICTS.sylva.fastTravel);
  const sylvaPlaza = plazaPos(city, 'plaza-sylva', DISTRICTS.sylva.fastTravel);
  const cryoLab = buildingPos(city, 'cryo-lab-main', DISTRICTS.givremur.fastTravel);
  const givrePlaza = plazaPos(city, 'plaza-givremur', DISTRICTS.givremur.fastTravel);
  const apexPlaza = plazaPos(city, 'plaza-apex', DISTRICTS.apex_chantier.fastTravel);
  const portPlaza = plazaPos(city, 'plaza-port', DISTRICTS.port_aigue.fastTravel);
  const braiseForge = buildingPos(city, 'braise-forge-1', DISTRICTS.braise.fastTravel);
  const braisePlaza = plazaPos(city, 'plaza-braise', DISTRICTS.braise.fastTravel);

  const missions: MissionDefinition[] = [
    {
      id: 'camp-1-owl',
      kind: 'campaign',
      chapter: 1,
      difficulty: 'standard',
      title: 'PRISE DE CONTACT',
      briefing: 'Présentez-vous devant la Tour Owl puis recueillez un renseignement auprès d’un habitant.',
      debrief: 'Contact établi avec le réseau civil d’Owl. La ville s’ouvre à vos opérations.',
      district: 'owl',
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : aucun civil blessé' },
      steps: [
        {
          id: 's1',
          label: 'Rejoindre la Tour Owl · QG',
          kind: 'reach_location',
          targetPos: owlHq,
          targetRadius: 11,
          targetBuildingId: 'owl-hq',
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Parler à un citoyen ou garde [E]',
          kind: 'dialogue',
          targetPos: owlPlaza,
          targetCount: 1,
        },
      ],
      rewardBw: 140,
      rewardXp: 220,
      rewardScore: 300,
      rewardRep: 15,
    },
    {
      id: 'camp-2-sylva',
      kind: 'campaign',
      chapter: 2,
      difficulty: 'standard',
      title: 'LIVRAISON PRIORITAIRE',
      briefing: 'Récupérez un colis scellé à la Boutique BW Centrale, scannez le relais de la Clairière et livrez à la Grande Serre Sylva.',
      debrief: 'Les botanistes de Sylva confirment la réception du protocole scellé.',
      district: 'sylva',
      timeLimitSec: 210,
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : livrer en moins de 130 s', targetSec: 130 },
      steps: [
        {
          id: 's1',
          label: 'Récupérer le colis à la Boutique BW Centrale',
          kind: 'reach_location',
          targetPos: owlShop,
          targetRadius: 10,
          targetBuildingId: 'owl-shop-main',
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Scanner le relais de la Clairière Sylva [E]',
          kind: 'scan_clues',
          targetPoints: [{ x: sylvaPlaza.x + 6, z: sylvaPlaza.z - 5 }],
          targetRadius: 4.5,
          targetCount: 1,
          interactLabel: 'SCANNER LE RELAIS SYLVA',
        },
        {
          id: 's3',
          label: 'Livrer le colis à la Grande Serre Sylva',
          kind: 'reach_location',
          targetPos: sylvaGreen,
          targetRadius: 12,
          targetBuildingId: 'sylva-greenhouse',
          targetCount: 1,
        },
      ],
      rewardBw: 220,
      rewardXp: 320,
      rewardScore: 480,
      rewardRep: 20,
    },
    {
      id: 'camp-3-givremur',
      kind: 'campaign',
      chapter: 3,
      difficulty: 'veteran',
      title: 'PIRATAGE BORÉAL',
      briefing: 'Infiltrez Givremur, désactivez 2 brouilleurs près de l’Esplanade Boréale puis extrayez les données à la Station Cryo Alpha.',
      debrief: 'Clés cryo récupérées malgré les interférences boréales.',
      district: 'givremur',
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 's1',
          label: 'Rejoindre la Station Cryo Alpha',
          kind: 'reach_location',
          targetPos: cryoLab,
          targetRadius: 12,
          targetBuildingId: 'cryo-lab-main',
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Saboter 2 brouilleurs boréaux [E]',
          kind: 'sabotage_relay',
          targetPoints: ringOffsets(givrePlaza, 9.5, 2),
          targetRadius: 4.5,
          targetCount: 2,
          interactLabel: 'SABOTER LE BROUILLEUR CRYO',
        },
        {
          id: 's3',
          label: 'Rester sur la balise pour extraire les données (12 s)',
          kind: 'hold_zone',
          targetPos: cryoLab,
          targetRadius: 13,
          targetCount: 12,
          spawnAmbush: 2,
        },
      ],
      rewardBw: 270,
      rewardXp: 390,
      rewardScore: 580,
      rewardRep: 22,
    },
    {
      id: 'camp-4-apex',
      kind: 'campaign',
      chapter: 4,
      difficulty: 'veteran',
      title: 'CIEL SOUS CONTRÔLE',
      briefing: 'Un trafic aérien surveille Apex-Chantier. Faites une reconnaissance au Parvis Nexus puis abattez un avion ou hélicoptère.',
      debrief: 'Couloir aérien d’Apex sécurisé. Les drones de surveillance se retirent.',
      district: 'apex_chantier',
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : aucun civil blessé' },
      steps: [
        {
          id: 's1',
          label: 'Rejoindre le Parvis Nexus (Apex-Chantier)',
          kind: 'reach_location',
          targetPos: apexPlaza,
          targetRadius: 16,
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Effectuer la reconnaissance radar du Parvis [E]',
          kind: 'recon_landmark',
          targetPoints: [{ x: apexPlaza.x, z: apexPlaza.z + 5.5 }],
          targetRadius: 5,
          targetCount: 1,
          interactLabel: 'RECONNAISSANCE RADAR NEXUS',
        },
        {
          id: 's3',
          label: 'Abattre un avion ou un hélicoptère dans le ciel',
          kind: 'down_aircraft',
          targetCount: 1,
        },
      ],
      rewardBw: 350,
      rewardXp: 500,
      rewardScore: 720,
      rewardRep: 25,
    },
    {
      id: 'camp-5-port',
      kind: 'campaign',
      chapter: 5,
      difficulty: 'veteran',
      title: 'PROTECTION DES DOCKS',
      briefing: 'Des pillards menacent Port-Aigue. Rejoignez la Place du Phare, neutralisez leur escouade et sécurisez la balise portuaire.',
      debrief: 'Les quais de Port-Aigue respirent à nouveau grâce à votre intervention.',
      district: 'port_aigue',
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 's1',
          label: 'Rejoindre la Place du Phare (Port-Aigue)',
          kind: 'reach_location',
          targetPos: portPlaza,
          targetRadius: 16,
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Neutraliser les hostiles du port',
          kind: 'eliminate_hostiles',
          targetPos: portPlaza,
          targetCount: 3,
          spawnAmbush: 3,
        },
        {
          id: 's3',
          label: 'Réactiver le phare de liaison [E]',
          kind: 'recon_landmark',
          targetPoints: [{ x: portPlaza.x - 6, z: portPlaza.z + 4 }],
          targetRadius: 4.8,
          targetCount: 1,
          interactLabel: 'RÉACTIVER LE RELAIS PORTUAIRE',
        },
      ],
      rewardBw: 340,
      rewardXp: 470,
      rewardScore: 690,
      rewardRep: 25,
    },
    {
      id: 'camp-6-braise',
      kind: 'campaign',
      chapter: 6,
      difficulty: 'elite',
      title: 'CŒUR DE BRAISE',
      briefing: 'Approchez la Forge Thermique Vulcain, sabotez 2 balises thermiques puis neutralisez le commando hostile.',
      debrief: 'La Forge Vulcain est neutralisée ; la cellule de Braise perd son arsenal.',
      district: 'braise',
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 's1',
          label: 'Approcher la Forge Thermique Vulcain',
          kind: 'reach_location',
          targetPos: braiseForge,
          targetRadius: 16,
          targetBuildingId: 'braise-forge-1',
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Saboter 2 balises thermiques [E]',
          kind: 'sabotage_relay',
          targetPoints: ringOffsets(braisePlaza, 8.5, 2),
          targetRadius: 4.8,
          targetCount: 2,
          interactLabel: 'SABOTER LA BALISE THERMIQUE',
        },
        {
          id: 's3',
          label: 'Éliminer le commando de la Forge',
          kind: 'eliminate_hostiles',
          targetPos: braiseForge,
          targetCount: 3,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 480,
      rewardXp: 680,
      rewardScore: 1000,
      rewardRep: 32,
    },
    {
      id: 'camp-7-escort',
      kind: 'campaign',
      chapter: 7,
      difficulty: 'veteran',
      title: 'ESCORTE DIPLOMATIQUE',
      briefing: 'Un émissaire d’Owl doit rejoindre la Place du Phare sans encombre. Retrouvez-le devant la Tour Owl et escortez-le.',
      debrief: 'L’émissaire est en sécurité à Port-Aigue. L’accord inter-quartiers est signé.',
      district: 'owl',
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : aucun civil blessé pendant l’escorte' },
      steps: [
        {
          id: 's1',
          label: 'Retrouver l’émissaire devant la Tour Owl',
          kind: 'reach_location',
          targetPos: owlHq,
          targetRadius: 11,
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Escorter l’émissaire jusqu’à la Place du Phare',
          kind: 'escort_vip',
          targetPos: portPlaza,
          targetRadius: 15,
          targetCount: 1,
          spawnAmbush: 2,
        },
        {
          id: 's3',
          label: 'Confirmer le débriefing à un habitant du port [E]',
          kind: 'dialogue',
          targetPos: portPlaza,
          targetCount: 1,
        },
      ],
      rewardBw: 420,
      rewardXp: 580,
      rewardScore: 860,
      rewardRep: 30,
    },
    {
      id: 'camp-8-clues',
      kind: 'campaign',
      chapter: 8,
      difficulty: 'veteran',
      title: 'TRACES DANS LA CANOPÉE',
      briefing: 'Des signaux clandestins émanent des jardins de Sylva. Scannez 3 balises botaniques cachées et neutralisez les rôdeurs.',
      debrief: 'Les coordonnées du réseau fantôme d’Apex ont été décryptées.',
      district: 'sylva',
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : boucler l’enquête en moins de 150 s', targetSec: 150 },
      steps: [
        {
          id: 's1',
          label: 'Scanner 3 balises clandestines autour de la Clairière [E]',
          kind: 'scan_clues',
          targetPoints: ringOffsets(sylvaPlaza, 11.5, 3),
          targetRadius: 4.8,
          targetCount: 3,
          interactLabel: 'ANALYSER LA BALISE BOTANIQUE',
        },
        {
          id: 's2',
          label: 'Neutraliser les éclaireurs de la canopée',
          kind: 'eliminate_hostiles',
          targetPos: sylvaPlaza,
          targetCount: 3,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 450,
      rewardXp: 620,
      rewardScore: 920,
      rewardRep: 30,
    },
    {
      id: 'camp-9-nexus',
      kind: 'campaign',
      chapter: 9,
      difficulty: 'elite',
      title: 'COUPURE DU RÉSEAU NEXUS',
      briefing: 'Neutralisez les 3 relais brouilleurs d’Apex-Chantier puis maintenez le Parvis Nexus sous contrôle pendant la bascule.',
      debrief: 'Le brouillage d’Apex est hors service : les Sentinelles reprennent la main.',
      district: 'apex_chantier',
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 's1',
          label: 'Saboter 3 relais brouilleurs sur le Parvis Nexus [E]',
          kind: 'sabotage_relay',
          targetPoints: ringOffsets(apexPlaza, 11, 3),
          targetRadius: 4.8,
          targetCount: 3,
          interactLabel: 'COUPER LE RELAIS NEXUS',
        },
        {
          id: 's2',
          label: 'Tenir le Parvis Nexus pendant la bascule (14 s)',
          kind: 'hold_zone',
          targetPos: apexPlaza,
          targetRadius: 14,
          targetCount: 14,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 520,
      rewardXp: 720,
      rewardScore: 1120,
      rewardRep: 35,
    },
    {
      id: 'camp-10-final',
      kind: 'campaign',
      chapter: 10,
      difficulty: 'elite',
      title: 'SOUVERAINETÉ DE BLACKOWL',
      briefing: 'Opération finale : ralliez la Place Centrale Owl, abattez un appareil de commandement aérien et neutralisez la dernière cellule à Braise.',
      debrief: 'Félicitations Opérateur ! La métropole Blackowl est pleinement sécurisée.',
      district: 'owl',
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : zéro perte civile durant l’assaut final' },
      steps: [
        {
          id: 's1',
          label: 'Rallier la Place Centrale Owl (Fontaine)',
          kind: 'reach_location',
          targetPos: owlPlaza,
          targetRadius: 14,
          targetCount: 1,
        },
        {
          id: 's2',
          label: 'Abattre un appareil aérien de commandement',
          kind: 'down_aircraft',
          targetCount: 1,
        },
        {
          id: 's3',
          label: 'Neutraliser la cellule finale sur le Parvis Vulcain',
          kind: 'eliminate_hostiles',
          targetPos: braisePlaza,
          targetCount: 3,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 750,
      rewardXp: 1000,
      rewardScore: 1600,
      rewardRep: 45,
    },
    {
      id: 'camp-11-caches',
      kind: 'campaign',
      chapter: 11,
      difficulty: 'elite',
      title: 'CACHES SOUS LES QUAIS',
      briefing:
        'Des réserves d’explosifs sont dissimulées autour de la Place Port-Aigue. Rejoignez le port, détruisez les trois caches d’une explosion (grenade ou lance-grenades), puis neutralisez leurs gardes.',
      debrief: 'Les caches ont sauté. Le réseau de contrebande de Port-Aigue est démantelé.',
      district: 'port_aigue',
      timeLimitSec: 420,
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : opération bouclée en moins de 4 minutes', targetSec: 240 },
      steps: [
        {
          id: 's1',
          label: 'Rejoindre la Place Port-Aigue',
          kind: 'reach_location',
          targetPos: portPlaza,
          targetRadius: 14,
          targetCount: 1,
        },
 {
          id: 's2',
          label: 'Détruire 3 caches d’explosifs à l’explosif (grenade, lance-grenades)',
          kind: 'destroy_cache',
          targetPoints: ringOffsets(portPlaza, 13, 3),
          targetRadius: 6,
          targetCount: 3,
 },
        {
          id: 's3',
          label: 'Neutraliser les gardes de la contrebande',
          kind: 'eliminate_hostiles',
   targetPos: portPlaza,
          targetCount: 3,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 850,
      rewardXp: 1100,
      rewardScore: 1800,
      rewardRep: 45,
    },
    {
      id: 'camp-12-blackout',
      kind: 'campaign',
      chapter: 12,
      difficulty: 'elite',
      title: 'COUPURE NEXUS',
      briefing:
        'Un commando a piégé le Parvis Nexus. Approchez sans vous faire repérer, désamorcez les trois charges avant la détonation, puis repoussez l’équipe de récupération.',
      debrief: 'Charges neutralisées, Nexus sauvé. Blackowl vous doit sa lumière, Opérateur.',
      district: 'apex_chantier',
      timeLimitSec: 360,
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : aucun civil blessé' },
      steps: [
 {
          id: 's1',
          label: 'Gagner le Parvis Nexus sans être repéré (alerte basse)',
          kind: 'stealth_reach',
          targetPos: apexPlaza,
   targetRadius: 12,
   targetCount: 1,
 },
        {
          id: 's2',
          label: 'Désamorcer 3 charges piégées [E]',
   kind: 'disarm_charges',
   targetPoints: ringOffsets(apexPlaza, 11, 3),
   targetRadius: 4.8,
          targetCount: 3,
   interactLabel: 'DÉSAMORCER LA CHARGE',
        },
 {
          id: 's3',
          label: 'Repousser l’équipe de récupération',
          kind: 'eliminate_hostiles',
   targetPos: apexPlaza,
   targetCount: 3,
   spawnAmbush: 3,
        },
      ],
      rewardBw: 950,
      rewardXp: 1250,
      rewardScore: 2000,
      rewardRep: 50,
    },
  ];
  return missions.map((mission) => {
    const chapter = campaignChapterOf(mission.id);
    if (!chapter) return mission;
    return {
      ...mission,
      chapter: chapter.number,
      operation: chapter.missionIds.indexOf(mission.id) + 1,
    };
  });
}

/** Construit 6 missions secondaires narratives (1 par quartier) valorisant les décors de Blackowl. */
export function buildSideMissions(city: BlackowlCityData): MissionDefinition[] {
  const owlPlaza = plazaPos(city, 'plaza-owl', DISTRICTS.owl.fastTravel);
  const sylvaPlaza = plazaPos(city, 'plaza-sylva', DISTRICTS.sylva.fastTravel);
  const givrePlaza = plazaPos(city, 'plaza-givremur', DISTRICTS.givremur.fastTravel);
  const apexPlaza = plazaPos(city, 'plaza-apex', DISTRICTS.apex_chantier.fastTravel);
  const portPlaza = plazaPos(city, 'plaza-port', DISTRICTS.port_aigue.fastTravel);
  const braisePlaza = plazaPos(city, 'plaza-braise', DISTRICTS.braise.fastTravel);

  return [
    {
      id: 'side-owl-lanterns',
      kind: 'side',
      difficulty: 'standard',
      title: 'VEILLÉE DES FONTAINES · OWL',
      briefing: 'Vérifiez les 2 capteurs lumineux autour de la Fontaine Centrale Owl puis échangez avec un habitant.',
      debrief: 'Les guirlandes et bornes de la Place Owl sont calibrées pour la soirée.',
      district: 'owl',
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : terminer en moins de 90 s', targetSec: 90 },
      steps: [
        {
          id: 'so1',
          label: 'Inspecter 2 bornes autour de la Fontaine Owl [E]',
          kind: 'scan_clues',
          targetPoints: ringOffsets(owlPlaza, 8.2, 2),
          targetRadius: 4.5,
          targetCount: 2,
          interactLabel: 'CALIBRER LA BORNE LUMINEUSE',
        },
        {
          id: 'so2',
          label: 'Prévenir un habitant sur la place [E]',
          kind: 'dialogue',
          targetPos: owlPlaza,
          targetCount: 1,
        },
      ],
      rewardBw: 180,
      rewardXp: 260,
      rewardScore: 380,
      rewardRep: 18,
    },
    {
      id: 'side-sylva-botany',
      kind: 'side',
      difficulty: 'standard',
      title: 'HERBIER DES ALLÉES · SYLVA',
      briefing: 'Effectuez un relevé botanique sur 3 points de la Clairière Sylva et de ses allées végétales.',
      debrief: 'Le conservatoire de la Grande Serre vous remercie pour ces relevés.',
      district: 'sylva',
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : respect total de la quiétude du parc' },
      steps: [
        {
          id: 'ss1',
          label: 'Relever 3 échantillons botaniques [E]',
          kind: 'recon_landmark',
          targetPoints: ringOffsets(sylvaPlaza, 10.5, 3),
          targetRadius: 4.8,
          targetCount: 3,
          interactLabel: 'RELEVER L’ÉCHANTILLON BOTANIQUE',
        },
      ],
      rewardBw: 200,
      rewardXp: 290,
      rewardScore: 420,
      rewardRep: 20,
    },
    {
      id: 'side-givremur-relay',
      kind: 'side',
      difficulty: 'veteran',
      title: 'BALISES DU GIVRE · GIVREMUR',
      briefing: 'Désactivez 2 balises parasites sur l’Esplanade Boréale et maintenez le signal propre pendant 10 s.',
      debrief: 'Les communications boréales sont rétablies sans interférence.',
      district: 'givremur',
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 'sg1',
          label: 'Neutraliser 2 balises parasites [E]',
          kind: 'sabotage_relay',
          targetPoints: ringOffsets(givrePlaza, 9, 2),
          targetRadius: 4.8,
          targetCount: 2,
          interactLabel: 'DÉSACTIVER LA BALISE PARASITE',
        },
        {
          id: 'sg2',
          label: 'Stabiliser le relais de l’Esplanade (10 s)',
          kind: 'hold_zone',
          targetPos: givrePlaza,
          targetRadius: 13,
          targetCount: 10,
          spawnAmbush: 2,
        },
      ],
      rewardBw: 260,
      rewardXp: 370,
      rewardScore: 540,
      rewardRep: 22,
    },
    {
      id: 'side-apex-sculptures',
      kind: 'side',
      difficulty: 'standard',
      title: 'ARCHITECTE DU PARVIS · APEX',
      briefing: 'Reconnaissez 2 points d’observation autour du bassin miroir et des sculptures corten du Parvis Nexus.',
      debrief: 'Cartographie architecturale du secteur Est validée.',
      district: 'apex_chantier',
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : boucle rapide < 85 s', targetSec: 85 },
      steps: [
        {
          id: 'sa1',
          label: 'Reconnaître 2 points architecturaux du Parvis [E]',
          kind: 'recon_landmark',
          targetPoints: [
            { x: apexPlaza.x - 12, z: apexPlaza.z },
            { x: apexPlaza.x + 12, z: apexPlaza.z },
          ],
          targetRadius: 5,
          targetCount: 2,
          interactLabel: 'ENREGISTRER LE POINT DE VUE',
        },
      ],
      rewardBw: 210,
      rewardXp: 300,
      rewardScore: 440,
      rewardRep: 18,
    },
    {
      id: 'side-port-escort',
      kind: 'side',
      difficulty: 'veteran',
      title: 'CONVOI DES QUAIS · PORT-AIGUE',
      briefing: 'Escortez un capitaine civil depuis la Place du Phare jusqu’au Parvis Nexus en le protégeant.',
      debrief: 'Le capitaine a rejoint le secteur Est sain et sauf.',
      district: 'port_aigue',
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : aucun civil blessé' },
      steps: [
        {
          id: 'sp1',
          label: 'Rejoindre le capitaine sur la Place du Phare',
          kind: 'reach_location',
          targetPos: portPlaza,
          targetRadius: 13,
          targetCount: 1,
        },
        {
          id: 'sp2',
          label: 'Escorter le capitaine jusqu’au Parvis Nexus',
          kind: 'escort_vip',
          targetPos: apexPlaza,
          targetRadius: 16,
          targetCount: 1,
          spawnAmbush: 2,
        },
      ],
      rewardBw: 310,
      rewardXp: 430,
      rewardScore: 640,
      rewardRep: 24,
    },
    {
      id: 'side-braise-purge',
      kind: 'side',
      difficulty: 'elite',
      title: 'NETTOYAGE DE LA FORGE · BRAISE',
      briefing: 'Sabotez 2 brouilleurs thermiques sur le Parvis Vulcain et éliminez les pillards qui accourent.',
      debrief: 'Le secteur Braise retrouve une stabilité précieuse.',
      district: 'braise',
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 'sb1',
          label: 'Saboter 2 brouilleurs sur le Parvis Vulcain [E]',
          kind: 'sabotage_relay',
          targetPoints: ringOffsets(braisePlaza, 8.5, 2),
          targetRadius: 4.8,
          targetCount: 2,
          interactLabel: 'SABOTER LE BROUILLEUR VULCAIN',
        },
        {
          id: 'sb2',
          label: 'Éliminer 3 pillards de Braise',
          kind: 'eliminate_hostiles',
          targetPos: braisePlaza,
          targetCount: 3,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 360,
      rewardXp: 510,
      rewardScore: 760,
      rewardRep: 28,
    },
  ];
}

/** Génère un tableau de 6 contrats rejouables à 3 paliers de difficulté (Standard / Vétéran / Élite). */
export function generateContracts(
  district: DistrictId,
  city: BlackowlCityData,
  seed: number
): MissionDefinition[] {
  const rand = seeded(seed * 7919 + district.length * 131 + 17);
  const enterables = city.buildings.filter((b) => b.enterable);
  const localBuildings = enterables.filter((b) => b.district === district);
  const poolA = localBuildings.length >= 2 ? localBuildings : enterables;
  const pickA = poolA[Math.floor(rand() * poolA.length)];
  const farPool = enterables.filter((b) => b.id !== pickA.id && distance(b, pickA) > 120);
  const pickB =
    farPool.length > 0
      ? farPool[Math.floor(rand() * farPool.length)]
      : enterables.length > 1
        ? enterables[(Math.floor(rand() * enterables.length) + 1) % enterables.length]
        : pickA;

  const posA: Vec2 = { x: pickA.x, z: pickA.z + pickA.d / 2 + 2.4 };
  // Si un seul bâtiment est « enterable », `pickB` retombe sur `pickA` :
  // on décale la cible de livraison pour ne pas viser le même point.
  const posB: Vec2 =
    pickB.id === pickA.id
      ? { x: pickA.x + 30, z: pickA.z + 30 }
      : { x: pickB.x, z: pickB.z + pickB.d / 2 + 2.4 };
  const dPlaza = city.plazas.find((pl) => pl.district === district) ?? city.plazas[0];
  const dName = DISTRICTS[district].short;

  return [
    {
      id: `ctr-del-${seed}`,
      kind: 'contract',
      difficulty: 'standard',
      title: `COURSIER EXPRESS · ${dName}`,
      briefing: `Récupérez un pli urgent à ${pickA.name} puis livrez-le à ${pickB.name}.`,
      district,
      timeLimitSec: 165,
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : livrer en moins de 105 s', targetSec: 105 },
      steps: [
        {
          id: 'c1',
          label: `Retirer le colis : ${pickA.name}`,
          kind: 'reach_location',
          targetPos: posA,
          targetRadius: 11,
          targetBuildingId: pickA.id,
          targetCount: 1,
        },
        {
          id: 'c2',
          label: `Livrer à : ${pickB.name}`,
          kind: 'reach_location',
          targetPos: posB,
          targetRadius: 11,
          targetBuildingId: pickB.id,
          targetCount: 1,
        },
      ],
      rewardBw: 160,
      rewardXp: 240,
      rewardScore: 350,
      rewardRep: 12,
    },
    {
      id: `ctr-scan-${seed}`,
      kind: 'contract',
      difficulty: 'standard',
      title: `ENQUÊTE DE SECTEUR · ${dName}`,
      briefing: `Scannez 2 balises d’observation autour de ${dPlaza.name} pour cartographier le quartier.`,
      district,
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : aucun civil blessé' },
      steps: [
        {
          id: 'c1',
          label: `Scanner 2 balises près de ${dPlaza.name} [E]`,
          kind: 'scan_clues',
          targetPoints: ringOffsets({ x: dPlaza.x, z: dPlaza.z }, 9, 2),
          targetRadius: 4.8,
          targetCount: 2,
          interactLabel: 'SCANNER LA BALISE DU CONTRAT',
        },
      ],
      rewardBw: 175,
      rewardXp: 255,
      rewardScore: 380,
      rewardRep: 14,
    },
    {
      id: `ctr-hack-${seed}`,
      kind: 'contract',
      difficulty: 'veteran',
      title: `EXTRACTION TACTIQUE · ${dName}`,
      briefing: `Sécurisez le périmètre de ${pickA.name} pendant 12 secondes pour copier la clé réseau.`,
      district,
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 'c1',
          label: `Rejoindre ${pickA.name}`,
          kind: 'reach_location',
          targetPos: posA,
          targetRadius: 11,
          targetBuildingId: pickA.id,
          targetCount: 1,
        },
        {
          id: 'c2',
          label: 'Maintenir la position de piratage (12 s)',
          kind: 'hold_zone',
          targetPos: posA,
          targetRadius: 12,
          targetCount: 12,
          spawnAmbush: 2,
        },
      ],
      rewardBw: 220,
      rewardXp: 320,
      rewardScore: 490,
      rewardRep: 16,
    },
    {
      id: `ctr-sab-${seed}`,
      kind: 'contract',
      difficulty: 'veteran',
      title: `SABOTAGE DE RELAIS · ${dName}`,
      briefing: `Désactivez 2 brouilleurs hostiles implantés autour de ${dPlaza.name}.`,
      district,
      bonusObjective: { kind: 'fast_clear', label: 'Bonus : neutraliser en moins de 110 s', targetSec: 110 },
      steps: [
        {
          id: 'c1',
          label: `Saboter 2 brouilleurs autour de ${dPlaza.name} [E]`,
          kind: 'sabotage_relay',
          targetPoints: ringOffsets({ x: dPlaza.x, z: dPlaza.z }, 10.5, 2),
          targetRadius: 4.8,
          targetCount: 2,
          interactLabel: 'SABOTER LE BROUILLEUR',
          spawnAmbush: 2,
        },
      ],
      rewardBw: 235,
      rewardXp: 340,
      rewardScore: 520,
      rewardRep: 18,
    },
    {
      id: `ctr-air-${seed}`,
      kind: 'contract',
      difficulty: 'elite',
      title: 'INTERCEPTION AÉRIENNE',
      briefing: 'Repérez un avion ou un hélicoptère en vol dans le ciel de Blackowl et abattez-le.',
      district,
      bonusObjective: { kind: 'no_civilian_harm', label: 'Bonus : zéro dégât collatéral civil' },
      steps: [
        {
          id: 'c1',
          label: 'Abattre un appareil aérien en vol',
          kind: 'down_aircraft',
          targetCount: 1,
        },
      ],
      rewardBw: 295,
      rewardXp: 420,
      rewardScore: 620,
      rewardRep: 20,
    },
    {
      id: `ctr-vip-${seed}`,
      kind: 'contract',
      difficulty: 'elite',
      title: `PRIME DE SECTEUR · ${dName}`,
      briefing: `Une escouade hostile opère près de ${pickB.name}. Neutralisez 3 hostiles.`,
      district,
      bonusObjective: { kind: 'precision_headshot', label: 'Bonus : réussir au moins 1 tir à la tête' },
      steps: [
        {
          id: 'c1',
          label: `Se rendre près de ${pickB.name}`,
          kind: 'reach_location',
          targetPos: posB,
          targetRadius: 18,
          targetCount: 1,
        },
        {
          id: 'c2',
          label: 'Neutraliser les hostiles du contrat',
          kind: 'eliminate_hostiles',
          targetPos: posB,
          targetCount: 3,
          spawnAmbush: 3,
        },
      ],
      rewardBw: 265,
      rewardXp: 380,
      rewardScore: 560,
      rewardRep: 22,
    },
  ];
}

export class MissionManager {
  readonly campaign: MissionDefinition[];
  readonly sideMissions: MissionDefinition[];
  completedCampaignIds = new Set<string>();
  completedSideIds = new Set<string>();
  claimedChapters = new Set<string>();
  missionGrades: Record<string, MissionGrade> = {};
  contractsCompleted = 0;
  active: ActiveMissionState | null = null;
  availableContracts: MissionDefinition[] = [];
  /** Synchronisée par le contrôleur : délais et primes affichés/appliqués. */
  difficulty: BlackWorldDifficulty = 'normal';
  private contractSeed = 1;

  constructor(private readonly city: BlackowlCityData) {
    this.campaign = buildCampaignMissions(city);
    this.sideMissions = buildSideMissions(city);
    this.availableContracts = generateContracts('owl', city, this.contractSeed);
  }

  init(
    savedCompleted?: string[],
    savedContractsCompleted = 0,
    district: DistrictId = 'owl',
    savedSideCompleted?: string[],
    savedGrades?: Record<string, MissionGrade>,
    savedClaimedChapters?: string[]
  ): void {
    this.completedCampaignIds = new Set(savedCompleted ?? []);
    this.completedSideIds = new Set(savedSideCompleted ?? []);
    this.claimedChapters = new Set(
      (savedClaimedChapters ?? []).filter((id) => CAMPAIGN_CHAPTERS.some((chapter) => chapter.id === id))
    );
    this.missionGrades = { ...(savedGrades ?? {}) };
    this.contractsCompleted = Math.max(0, savedContractsCompleted);
    this.contractSeed = 1 + this.contractsCompleted;
    this.availableContracts = generateContracts(district, this.city, this.contractSeed);
    this.active = null;
    const nextCampaign = this.nextCampaignMission();
    if (nextCampaign) {
      this.startMission(nextCampaign);
    }
  }

  nextCampaignMission(): MissionDefinition | null {
    return this.campaign.find((m) => !this.completedCampaignIds.has(m.id)) ?? null;
  }

  chapterFor(missionId: string): CampaignChapter | null {
    return campaignChapterOf(missionId);
  }

  /** Déverrouillage strictement séquentiel : chaque opération exige les précédentes. */
  isCampaignMissionUnlocked(missionId: string): boolean {
    const index = this.campaign.findIndex((mission) => mission.id === missionId);
    if (index < 0) return false;
    for (let i = 0; i < index; i++) {
      if (!this.completedCampaignIds.has(this.campaign[i].id)) return false;
    }
    return true;
  }

  chapterMissions(chapterId: string): MissionDefinition[] {
    const chapter = CAMPAIGN_CHAPTERS.find((entry) => entry.id === chapterId);
    if (!chapter) return [];
    return chapter.missionIds
      .map((id) => this.campaign.find((mission) => mission.id === id))
      .filter((mission): mission is MissionDefinition => !!mission);
  }

  chapterProgress(chapterId: string): number {
    return this.chapterMissions(chapterId).filter((mission) => this.completedCampaignIds.has(mission.id)).length;
  }

  chapterCompleted(chapterId: string): boolean {
    const missions = this.chapterMissions(chapterId);
    return missions.length > 0 && missions.every((mission) => this.completedCampaignIds.has(mission.id));
  }

  /** Grade agrégé : or seulement si les trois opérations sont en or, etc. */
  chapterGrade(chapterId: string): MissionGrade | null {
    if (!this.chapterCompleted(chapterId)) return null;
    const grades = this.chapterMissions(chapterId).map((mission) => this.missionGrades[mission.id]);
    if (grades.every((grade) => grade === 'gold')) return 'gold';
    if (grades.every((grade) => grade === 'gold' || grade === 'silver')) return 'silver';
    return 'bronze';
  }

  chapterRewardBwOf(chapter: CampaignChapter): number {
    return scaleReward(chapter.rewardBw, this.difficulty);
  }

  chapterRewardXpOf(chapter: CampaignChapter): number {
    return scaleReward(chapter.rewardXp, this.difficulty, 10);
  }

  refreshContracts(district: DistrictId): void {
    this.contractSeed++;
    this.availableContracts = generateContracts(district, this.city, this.contractSeed);
  }

  /** Délai de la mission ajusté à la difficulté (undefined = sans chrono). */
  timeLimitOf(def: MissionDefinition): number | undefined {
    return def.timeLimitSec === undefined ? undefined : scaleTimeLimit(def.timeLimitSec, this.difficulty);
  }

  /** Primes affichées, identiques à celles versées par le contrôleur. */
  rewardBwOf(def: MissionDefinition): number {
    return scaleReward(def.rewardBw, this.difficulty);
  }

  rewardXpOf(def: MissionDefinition): number {
    return scaleReward(def.rewardXp, this.difficulty, 10);
  }

  startMission(def: MissionDefinition): void {
    this.active = {
      def,
      stepIndex: 0,
      progress: 0,
      remainingSec: this.timeLimitOf(def) ?? null,
      elapsedSec: 0,
      civilianHarmed: false,
      headshots: 0,
      collectedPoints: [],
      stealthArmed: false,
    };
    // L'étape 0 doit être honorée dès l'acceptation (embuscade/escorte VIP) :
    // le contrôleur ne voyait `spawnAmbush` qu'au passage `step_advanced`.
    this.pendingInitialStep = true;
  }

  private pendingInitialStep = false;

  /**
   * Renvoie (une seule fois) l'étape 0 d'une mission fraîchement acceptée.
   *
   * Le contrôleur l'utilise pour déclencher l'embuscade et l'escorte VIP de
   * l'étape initiale, qui n'étaient auparavant traités qu'au `step_advanced`.
   */
  consumeInitialStep(): MissionStepSpec | null {
    if (!this.pendingInitialStep) return null;
    this.pendingInitialStep = false;
    return this.active ? (this.active.def.steps[0] ?? null) : null;
  }

  acceptContract(contractId: string): MissionDefinition | null {
    const found = this.availableContracts.find((c) => c.id === contractId);
    if (!found) return null;
    this.startMission(found);
    return found;
  }

  selectCampaignMission(missionId: string): MissionDefinition | null {
    const found = this.campaign.find((m) => m.id === missionId);
    if (!found) return null;
    if (!this.completedCampaignIds.has(found.id) && !this.isCampaignMissionUnlocked(found.id)) return null;
    this.startMission(found);
    return found;
  }

  selectSideMission(missionId: string): MissionDefinition | null {
    const found = this.sideMissions.find((m) => m.id === missionId);
    if (!found) return null;
    this.startMission(found);
    return found;
  }

  abandonActive(): void {
    this.active = null;
  }

  currentStep(): MissionStepSpec | null {
    if (!this.active) return null;
    return this.active.def.steps[this.active.stepIndex] ?? null;
  }

  /** Position cible active (prochain point non scanné ou `targetPos` de l'étape). */
  activeTargetPos(): Vec2 | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st) return null;
    if (st.targetPoints && st.targetPoints.length > 0) {
      for (let i = 0; i < st.targetPoints.length; i++) {
        if (!this.active.collectedPoints.includes(i)) {
          return st.targetPoints[i];
        }
      }
      return st.targetPoints[0];
    }
    return st.targetPos ?? null;
  }

  /** Props 3D à afficher pour l'étape courante : caches à détruire ou charges à désamorcer, hors points déjà traités. */
  activeObjectiveProps(): { kind: 'cache' | 'charge'; points: Vec2[] } | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st?.targetPoints?.length) return null;
    const kind = st.kind === 'destroy_cache' ? 'cache' : st.kind === 'disarm_charges' ? 'charge' : null;
    if (!kind) return null;
    const points = st.targetPoints.filter((_, i) => !this.active!.collectedPoints.includes(i));
    return points.length ? { kind, points } : null;
  }

  /** Vérifie si le joueur peut déclencher une interaction de mission `[E]` à sa position. */
  canInteractObjective(playerPos: Vec2): { label: string; sublabel: string } | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st || !INTERACTIVE_OBJECTIVE_KINDS.has(st.kind)) return null;
    const target = this.activeTargetPos();
    if (!target) return null;
    const radius = st.targetRadius ?? 4.8;
    if (distance(playerPos, target) > radius) return null;
    return {
      label: st.interactLabel ?? st.label.replace(/\s*\[E\]/i, ''),
      sublabel: `OBJECTIF MISSION · ${this.active.def.title}`,
    };
  }

  /** Déclenche l'interaction `[E]` d'un scan d'indice, sabotage de brouilleur ou reconnaissance. */
  tryInteractObjective(playerPos: Vec2): MissionEventOutcome | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st || !INTERACTIVE_OBJECTIVE_KINDS.has(st.kind)) return null;
    const radius = st.targetRadius ?? 4.8;

    if (st.targetPoints && st.targetPoints.length > 0) {
      for (let i = 0; i < st.targetPoints.length; i++) {
        if (this.active.collectedPoints.includes(i)) continue;
        if (distance(playerPos, st.targetPoints[i]) <= radius) {
          this.active.collectedPoints.push(i);
          this.active.progress = Math.min(st.targetCount, this.active.collectedPoints.length);
          if (this.active.progress >= st.targetCount) {
            return this.advanceOrComplete();
          }
          return null;
        }
      }
      return null;
    }

    if (st.targetPos && distance(playerPos, st.targetPos) <= radius) {
      this.active.progress = Math.min(st.targetCount, this.active.progress + 1);
      if (this.active.progress >= st.targetCount) {
        return this.advanceOrComplete();
      }
    }
    return null;
  }

  /**
   * Caches à détruire (`destroy_cache`) : un souffle de rayon `radius` centré en `origin` détruit chaque
   * point de l'étape qu'il atteint. Renvoie le nombre de caches détruites par ce souffle.
   */
  recordBlast(origin: Vec2, radius: number): { destroyed: number; outcome: MissionEventOutcome | null } {
    const none = { destroyed: 0, outcome: null };
    if (!this.active) return none;
    const st = this.currentStep();
    if (!st || st.kind !== 'destroy_cache' || !st.targetPoints?.length) return none;
    let destroyed = 0;
    const reach = Math.min(radius, st.targetRadius ?? radius);
    for (let i = 0; i < st.targetPoints.length; i++) {
      if (this.active.collectedPoints.includes(i)) continue;
      if (distance(origin, st.targetPoints[i]) <= reach) {
 this.active.collectedPoints.push(i);
        destroyed++;
      }
    }
    if (destroyed === 0) return none;
    this.active.progress = Math.min(st.targetCount, this.active.collectedPoints.length);
    return { destroyed, outcome: this.active.progress >= st.targetCount ? this.advanceOrComplete() : null };
  }

  recordCivilianHarm(): void {
    if (this.active) this.active.civilianHarmed = true;
  }

  recordHeadshot(): void {
    if (this.active) this.active.headshots += 1;
  }

  private evaluateBonus(cur: ActiveMissionState): { status: 'active' | 'met' | 'failed'; met: boolean } | null {
    const bonus = cur.def.bonusObjective;
    if (!bonus) return null;
    if (bonus.kind === 'no_civilian_harm') {
      return cur.civilianHarmed ? { status: 'failed', met: false } : { status: 'met', met: true };
    }
    if (bonus.kind === 'fast_clear') {
      const limit = bonus.targetSec ?? 120;
      return cur.elapsedSec <= limit ? { status: 'met', met: true } : { status: 'failed', met: false };
    }
    if (bonus.kind === 'precision_headshot') {
      return cur.headshots >= 1 ? { status: 'met', met: true } : { status: 'active', met: false };
    }
    return null;
  }

  private computeCompletionGrade(cur: ActiveMissionState, bonusMet: boolean): MissionGrade {
    if (bonusMet && !cur.civilianHarmed) {
      const limit = this.timeLimitOf(cur.def);
      const fastEnough = limit === undefined || cur.elapsedSec <= limit * 0.78;
      return fastEnough ? 'gold' : 'silver';
    }
    if (bonusMet || !cur.civilianHarmed) return 'silver';
    return 'bronze';
  }

  private advanceOrComplete(): MissionEventOutcome {
    const cur = this.active!;
    cur.stepIndex++;
    cur.progress = 0;
    cur.collectedPoints = [];
    cur.stealthArmed = false;
    if (cur.stepIndex >= cur.def.steps.length) {
      const finished = cur.def;
      const bonusEval = this.evaluateBonus(cur);
      const bonusMet = bonusEval?.met ?? false;
      const grade = this.computeCompletionGrade(cur, bonusMet);
      const mul = grade === 'gold' ? 1.3 : grade === 'silver' ? 1.15 : 1;

      const prevRank =
        this.missionGrades[finished.id] === 'gold'
          ? 3
          : this.missionGrades[finished.id] === 'silver'
            ? 2
            : this.missionGrades[finished.id] === 'bronze'
              ? 1
              : 0;
      const newRank = grade === 'gold' ? 3 : grade === 'silver' ? 2 : 1;
      if (newRank >= prevRank) this.missionGrades[finished.id] = grade;
      // Rejouer une mission de campagne/secondaire déjà accomplie ne redonne
      // PAS de prime : sans cette garde, le bouton « REJOUER » dupliquait BW/XP
      // à l'infini. Les contrats (id unique par graine) restent récompensés.
      const replay = prevRank > 0 && (finished.kind === 'campaign' || finished.kind === 'side');
      let totalBw = replay ? 0 : Math.round(finished.rewardBw * mul);
      let totalXp = replay ? 0 : Math.round(finished.rewardXp * mul);

      const chapter = finished.kind === 'campaign' ? campaignChapterOf(finished.id) : null;
      let chapterCompletion: ChapterCompletion | undefined;
      if (finished.kind === 'campaign') {
        this.completedCampaignIds.add(finished.id);
        if (chapter && !this.claimedChapters.has(chapter.id) && this.chapterCompleted(chapter.id)) {
          const aggregateGrade = this.chapterGrade(chapter.id) ?? 'bronze';
          const chapterBw = Math.round(this.chapterRewardBwOf(chapter) * mul);
          const chapterXp = Math.round(this.chapterRewardXpOf(chapter) * mul);
          this.claimedChapters.add(chapter.id);
          totalBw += chapterBw;
          totalXp += chapterXp;
          chapterCompletion = {
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            title: chapter.title,
            debrief: chapter.debrief,
            grade: aggregateGrade,
            rewardBw: chapterBw,
            rewardXp: chapterXp,
          };
        }
      } else if (finished.kind === 'side') {
        this.completedSideIds.add(finished.id);
      } else {
        this.contractsCompleted++;
        this.refreshContracts(finished.district);
      }
      this.active = null;
      // Les opérations s'enchaînent dans un chapitre, jamais entre chapitres :
      // le joueur doit lire le débrief et lancer lui-même le chapitre suivant.
      const chapterEnded = !!chapter && chapter.missionIds[chapter.missionIds.length - 1] === finished.id;
      if (finished.kind === 'campaign' && !chapterEnded) {
        const nextCamp = this.nextCampaignMission();
        if (nextCamp) this.startMission(nextCamp);
      }
      return { kind: 'completed', mission: finished, grade, bonusMet, totalBw, totalXp, chapter: chapterCompletion };
    }
    return {
      kind: 'step_advanced',
      mission: cur.def,
      nextStep: cur.def.steps[cur.stepIndex],
    };
  }

  /**
   * `alert` : niveau d'alerte courant (0..10). Une étape `stealth_reach` s'arme quand l'alerte est
   * sous le seuil ; une fois armée, repasser au-dessus fait échouer la mission (joueur repéré).
   */
  step(dt: number, playerPos: Vec2, activeBuildingId?: string | null, alert = 0, vip?: { pos: Vec2; alive: boolean }): MissionEventOutcome | null {
    if (!this.active) return null;
    this.active.elapsedSec += dt;
    if (this.active.remainingSec !== null) {
      this.active.remainingSec -= dt;
      if (this.active.remainingSec <= 0) {
        const failed = this.active.def;
        this.active = null;
        return { kind: 'failed', mission: failed, reason: 'timeout' };
      }
    }

    const st = this.currentStep();
    if (!st) return null;

    if (st.kind === 'reach_location') {
      const hitBuilding = !!st.targetBuildingId && activeBuildingId === st.targetBuildingId;
      const hitRadius =
        !!st.targetPos && distance(playerPos, st.targetPos) <= (st.targetRadius ?? 12);
      if (hitBuilding || hitRadius) {
        return this.advanceOrComplete();
      }
    } else if (st.kind === 'escort_vip') {
      // L'escorte n'est validée que si l'émissaire est VIVANT et parvenu dans
      // la zone : la seule arrivée du joueur ne suffit plus (le VIP pouvait
      // mourir sans faire échouer la mission).
      if (!vip || !vip.alive) {
        const failed = this.active.def;
        this.active = null;
        return { kind: 'failed', mission: failed, reason: 'vip_lost' };
      }
      if (st.targetPos && distance(vip.pos, st.targetPos) <= (st.targetRadius ?? 12)) {
        return this.advanceOrComplete();
      }
    } else if (st.kind === 'stealth_reach' && st.targetPos) {
      const limit = st.maxAlert ?? DEFAULT_STEALTH_ALERT;
      if (alert <= limit) {
 this.active.stealthArmed = true;
      } else if (this.active.stealthArmed) {
        const failed = this.active.def;
        this.active = null;
        return { kind: 'failed', mission: failed, reason: 'detected' };
      }
      if (distance(playerPos, st.targetPos) <= (st.targetRadius ?? 8) && alert <= limit) {
        return this.advanceOrComplete();
      }
    } else if (st.kind === 'hold_zone' && st.targetPos) {
      if (distance(playerPos, st.targetPos) <= (st.targetRadius ?? 12)) {
        this.active.progress = Math.min(st.targetCount, this.active.progress + dt);
        if (this.active.progress >= st.targetCount) {
          return this.advanceOrComplete();
        }
      }
    }
    return null;
  }

  recordEvent(
    kind:
      | 'dialogue'
      | 'eliminate_hostiles'
      | 'down_aircraft'
      | 'scan_clues'
      | 'sabotage_relay'
      | 'recon_landmark'
      | 'destroy_cache',
    delta = 1
  ): MissionEventOutcome | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st || st.kind !== kind) return null;
    this.active.progress = Math.min(st.targetCount, this.active.progress + delta);
    if (this.active.progress >= st.targetCount) {
      return this.advanceOrComplete();
    }
    return null;
  }

  snapshot(playerPos: Vec2): MissionHudSnapshot | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st) return null;
    const targetPos = this.activeTargetPos();
    const d = targetPos ? Math.round(distance(playerPos, targetPos)) : null;
    const bonusEval = this.evaluateBonus(this.active);
    const chapter = this.active.def.chapter ? campaignChapterOf(this.active.def.id) : null;
    return {
      id: this.active.def.id,
      kind: this.active.def.kind,
      chapter: this.active.def.chapter,
      chapterTitle: chapter?.title ?? null,
      operation: this.active.def.operation ?? null,
      chapterOperations: chapter?.missionIds.length ?? null,
      difficulty: this.active.def.difficulty,
      title: this.active.def.title,
      stepLabel: st.label,
      stepIndex: this.active.stepIndex + 1,
      totalSteps: this.active.def.steps.length,
      progress: st.kind === 'hold_zone' ? Math.floor(this.active.progress) : Math.round(this.active.progress),
      targetCount: st.targetCount,
      objectiveKind: st.kind,
      targetPos,
      distanceM: d,
      remainingSec: this.active.remainingSec !== null ? Math.max(0, Math.ceil(this.active.remainingSec)) : null,
      bonusLabel: this.active.def.bonusObjective?.label ?? null,
      bonusStatus: bonusEval?.status ?? null,
      rewardBw: this.rewardBwOf(this.active.def),
      rewardXp: this.rewardXpOf(this.active.def),
      district: this.active.def.district,
    };
  }
}
