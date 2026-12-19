import { distance, seeded } from '../math.ts';
import type { DistrictId, Vec2 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { type BlackWorldDifficulty, scaleReward, scaleTimeLimit } from './difficulty.ts';
import { DISTRICTS } from './districts.ts';

import { type MissionDefinition, type MissionDifficulty, buildingPos, plazaPos, ringOffsets } from "./mission-catalog.ts";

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

