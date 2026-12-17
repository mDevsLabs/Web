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

export const INTERACTIVE_OBJECTIVE_KINDS = new Set<ObjectiveKind>([
  'scan_clues',
  'sabotage_relay',
  'recon_landmark',
  'disarm_charges',
]);

export function buildingPos(city: BlackowlCityData, id: string, fallback: Vec2): Vec2 {
  const b = city.buildings.find((x) => x.id === id);
  if (!b) return fallback;
  return { x: b.x, z: b.z + b.d / 2 + 2.4 };
}

export function plazaPos(city: BlackowlCityData, id: string, fallback: Vec2): Vec2 {
  const pl = city.plazas.find((x) => x.id === id);
  return pl ? { x: pl.x, z: pl.z } : fallback;
}

export function ringOffsets(center: Vec2, radius: number, count: number): Vec2[] {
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

