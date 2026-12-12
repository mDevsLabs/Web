/**
 * ============================================================================
 * GARDE-ROBE & ANATOMIE DES PNJ DE BLACKOWL (CIVILS, SÉCURITÉ, FACTIONS, ÉLITE)
 * ============================================================================
 *
 * Remplace l'ancien schéma « tout le monde en soldat militaire » par des PNJ
 * anatomiquement sculptés (visage détaillé complet, mains, bottes/baskets)
 * et culturellement variés :
 *  - Citoyens : costumes, sweats, parkas, gilets chantier, blouses médicales,
 *    tabliers de boulanger/café, cirés portuaires, botanistes ;
 *  - Défenseurs : agents civiques, secouristes urbains, gardes en veste bleu nuit
 *    avec insigne (jamais en treillis militaire) ;
 *  - Ennemis de quartier : tenues propres à chaque faction de rue/syndicat ;
 *  - Unité d'élite : rare, déployée uniquement près des QG / postes Sentinelles.
 */

import * as T from 'three';
import {
  buildContouredGarment,
  buildDetailedHumanHead,
  buildSculptedArm,
  buildSculptedLeg,
  buildSculptedTorso,
  type BodyBuild,
  type HairStyle,
  type HeadwearKind,
} from '../render/character-anatomy.ts';
import { createFarNpc, createMidNpc } from '../render/npc-lod.ts';
import { material, meshBeveledBox, meshBox, optimizeModel } from '../render/primitives.ts';
import { aimSoldierArms } from '../render/soldier-pose.ts';
import { finishMaterial } from '../surfaces.ts';
import { applySoldierLod, type SoldierLod, type SoldierVisual } from '../render/soldiers.ts';
import { createWeapon } from '../render/weapons.ts';
import type { DistrictId, WeaponSpec } from '../types.ts';
import type { NpcRole } from './npc-disposition.ts';
import { isHostileWardrobe, type NpcWardrobeArchetype } from './npc-identities.ts';

export type { NpcWardrobeArchetype };

const SKIN_TONES = [0xd8b194, 0xc49a79, 0x9e7457, 0x73513c, 0xe2bea0, 0x875f47];
const HAIR_TONES = [0x1f1a17, 0x453224, 0x6e543b, 0x8f5634, 0x2a2d33, 0xa88a5a];
const IRIS_TONES = [0x3b6e8c, 0x4b7044, 0x5c402d, 0x6b5a34, 0x4c5866];
const HAIR_STYLES: HairStyle[] = ['crop', 'pompadour', 'sidepart', 'bob', 'bun', 'wavy', 'buzz'];

const CITIZEN_JACKETS: Record<DistrictId, number[]> = {
  owl: [0x3d5466, 0x8f5646, 0x456b5d, 0x7a4c66, 0xc2954e, 0x4b5c80, 0xb87654, 0x5c7559],
  sylva: [0x4c7849, 0x8a724d, 0x3b6352, 0x996e4b, 0x628554, 0xb8a374],
  givremur: [0x6e8fa6, 0x9bb8c9, 0x465d73, 0xb8524a, 0xd4dde3, 0x3f6982],
  apex_chantier: [0xd9962b, 0x465769, 0x367570, 0x5e6b78, 0xc97b32, 0x3a4d66],
  port_aigue: [0x3b687d, 0xc98f3c, 0x4e7078, 0xb85846, 0xd4c7ab, 0x2d546e],
  braise: [0x754234, 0x544740, 0x995232, 0x633c38, 0xb56b3a],
  foret_est: [0x3d6e44, 0x735b3c, 0x4b7d58, 0x9e7d4a, 0x5d8249],
  montagnes_ouest: [0xc94a3c, 0x3b6994, 0xd99232, 0xe2ebef, 0x2d4f6b],
  lac_nord: [0x3b728f, 0xd9a846, 0x4b8ca3, 0xe8e2d2, 0x2b5770],
  zoo_sud: [0x6e8048, 0xb58d52, 0x4b7862, 0xd9a246, 0x8f6b47],
};

const PANTS_COLORS = [0x2a3238, 0x3b3530, 0x2e3b4a, 0x42403b, 0x262d30];
const SCARF_COLORS = [0xd9b359, 0xc9524a, 0x58a8c9, 0x7ec97a, 0xd4d9d2];

/** Sélectionne automatiquement une tenue adaptée au rôle et au quartier sans abuser du style militaire. */
export function resolveNpcArchetype(
  role: NpcRole,
  district: DistrictId,
  seed: number,
  nearSecurityPost = false,
  allowRareElite = false
): NpcWardrobeArchetype {
  if (role === 'enemy') {
    if (allowRareElite && nearSecurityPost && seed % 7 === 0) return 'elite_unit';
    if (district === 'owl') return 'faction_owl';
    if (district === 'sylva') return 'faction_sylva';
    if (district === 'givremur') return 'faction_givremur';
    if (district === 'apex_chantier') return 'faction_apex';
    if (district === 'port_aigue') return 'faction_port';
    return 'faction_braise';
  }
  if (role === 'defender') {
    // Les défenseurs civiques, policiers et agents de sécurité ne portent jamais l'armure tactique sombre des ennemis
    if (seed % 3 === 0) return 'police_officer';
    return seed % 3 === 1 ? 'rescue_agent' : 'civic_guard';
  }
  // Les Sentinelles alliées portent leur propre uniforme : sans cette branche,
  // elles tombaient dans la garde-robe civile (costume, blouse, tablier).
  if (role === 'ally') {
    if (allowRareElite && nearSecurityPost && seed % 5 === 0) return 'elite_unit';
    return 'ally_unit';
  }
  // Citoyens : diversité professionnelle adaptée au quartier
  const roll = seed % 11;
  if (district === 'apex_chantier' && roll < 3) return 'worker';
  if ((district === 'port_aigue' || district === 'lac_nord') && roll < 3) return 'mariner';
  if (district === 'foret_est' || district === 'zoo_sud') {
    return roll % 3 === 0 ? 'park_ranger' : roll % 2 === 0 ? 'artisan' : 'casual';
  }
  if (roll === 0) return 'executive';
  if (roll === 2) return 'medic';
  if (roll === 4) return 'artisan';
  if (roll === 6) return 'postal_worker';
  if (roll === 8) return 'street_vendor';
  if (roll === 10) return 'market_seller';
  return 'casual';
}

export function createBlackworldNpcVisual(
  role: NpcRole,
  district: DistrictId,
  seed: number,
  weapon: WeaponSpec,
  requestedArchetype: NpcWardrobeArchetype = resolveNpcArchetype(role, district, seed)
): SoldierVisual {
  // Garde-fou strict : un citoyen, défenseur ou allié ne porte JAMAIS une tenue de faction ennemie
  const archetype: NpcWardrobeArchetype =
    role !== 'enemy' && isHostileWardrobe(requestedArchetype)
      ? resolveNpcArchetype(role, district, seed)
      : requestedArchetype;
  const skinColor = SKIN_TONES[seed % SKIN_TONES.length];
  const hairColor = HAIR_TONES[(seed * 3) % HAIR_TONES.length];
  const irisColor = IRIS_TONES[(seed * 5) % IRIS_TONES.length];
  const scarf = SCARF_COLORS[seed % SCARF_COLORS.length];

  let topColor = CITIZEN_JACKETS[district][seed % CITIZEN_JACKETS[district].length];
  let pantsColor = PANTS_COLORS[seed % PANTS_COLORS.length];
  let trimColor = scarf;
  let bootColor = 0x24282b;
  let bareForearms = false;
  let headwear: HeadwearKind = 'none';
  let headwearColor: number | undefined;
  let browMood: 'neutral' | 'alert' | 'stern' = role === 'enemy' ? 'stern' : role === 'defender' ? 'alert' : 'neutral';

  switch (archetype) {
    case 'executive':
      topColor = seed % 2 === 0 ? 0x2d3540 : 0x3b3532;
      pantsColor = 0x232830;
      trimColor = 0xe8e5dd;
      bootColor = 0x1b1d20;
      break;
    case 'medic':
      topColor = 0xe4ebe8;
      pantsColor = 0x2f6b6c;
      trimColor = 0x52d68a;
      bootColor = 0xd2d9d6;
      break;
    case 'artisan':
      topColor = 0xc99c6d;
      pantsColor = 0x383a3d;
      trimColor = 0xe3e0d6;
      bareForearms = true;
      headwear = seed % 2 === 0 ? 'cap' : 'none';
      headwearColor = 0x453a30;
      break;
    case 'worker':
      topColor = 0x4c5866;
      pantsColor = 0x323b45;
      trimColor = 0xf2b938;
      headwear = 'hardhat';
      headwearColor = seed % 2 === 0 ? 0xf2b535 : 0xe8ece8;
      break;
    case 'mariner':
      topColor = seed % 2 === 0 ? 0x31596e : 0xb87f35;
      pantsColor = 0x253540;
      trimColor = 0xdce4e6;
      headwear = 'beanie';
      headwearColor = 0x2c4252;
      break;
    case 'photographer':
      topColor = 0x5c6851;
      pantsColor = 0x35332d;
      trimColor = 0xd6b05c;
      headwear = 'beanie';
      headwearColor = 0x3a3d34;
      break;
    case 'courier':
      topColor = 0x2f7d6e;
      pantsColor = 0x262f36;
      trimColor = 0xf2c94c;
      headwear = 'cap';
      headwearColor = 0x245e53;
      break;
    case 'musician':
      topColor = 0x6e4764;
      pantsColor = 0x2b2933;
      trimColor = 0xe8d5b5;
      headwear = 'beanie';
      headwearColor = 0x452c3e;
      break;
    case 'mechanic':
      topColor = 0x2f5378;
      pantsColor = 0x243e59;
      trimColor = 0xe69f3c;
      bareForearms = true;
      headwear = 'cap';
      headwearColor = 0x243e59;
      break;
    case 'journalist':
      topColor = 0xb8a384;
      pantsColor = 0x30363d;
      trimColor = 0x4eb8e6;
      break;
    case 'coach':
      topColor = 0x337563;
      pantsColor = 0x222b30;
      trimColor = 0xf2f5f0;
      bareForearms = true;
      headwear = 'cap';
      headwearColor = 0x27594b;
      break;
    case 'florist':
      topColor = 0x538252;
      pantsColor = 0x3a3832;
      trimColor = 0xf0a6c2;
      bareForearms = true;
      break;
    case 'architect':
      topColor = 0x7d8891;
      pantsColor = 0x2a3138;
      trimColor = 0xf0ede6;
      break;
    case 'barista':
      topColor = 0x453532;
      pantsColor = 0x232629;
      trimColor = 0xc99c6b;
      bareForearms = true;
      break;
    case 'curator':
      topColor = 0x4a3d52;
      pantsColor = 0x26242b;
      trimColor = 0xe6c15c;
      break;
    case 'baker':
      topColor = 0xf2efe6;
      pantsColor = 0x3a3733;
      trimColor = 0xd9a85c;
      headwear = 'cap';
      headwearColor = 0xf2efe6;
      bareForearms = true;
      break;
    case 'postal_worker':
      topColor = 0x244c8a;
      pantsColor = 0x1e2938;
      trimColor = 0xf5c842;
      headwear = 'cap';
      headwearColor = 0x1f4178;
      break;
    case 'police_officer':
      // Uniforme de police municipale : bleu nuit, bande bleu ciel, casquette à visière et insigne métallique
      topColor = 0x162945;
      pantsColor = 0x121f33;
      trimColor = 0x4db8ff;
      bootColor = 0x12161a;
      headwear = 'cap';
      headwearColor = 0x122238;
      browMood = 'alert';
      break;
    case 'street_vendor':
      topColor = 0xe8e2d5;
      pantsColor = 0x2f353b;
      trimColor = 0xd9483b;
      bareForearms = true;
      headwear = 'cap';
      headwearColor = 0xb8382c;
      break;
    case 'market_seller':
      topColor = 0x3b6e52;
      pantsColor = 0x36322c;
      trimColor = 0xe8b44c;
      bareForearms = true;
      headwear = seed % 2 === 0 ? 'cap' : 'none';
      headwearColor = 0x2b523d;
      break;
    case 'park_ranger':
      topColor = 0x4d6644;
      pantsColor = 0x3d382c;
      trimColor = 0xd9b864;
      bootColor = 0x33261b;
      headwear = 'cap';
      headwearColor = 0x384d31;
      break;
    case 'fiber_tech':
      topColor = 0xd98a26;
      pantsColor = 0x29323b;
      trimColor = 0xe6f2f0;
      headwear = 'helmet_open';
      headwearColor = 0xf0c946;
      break;
    case 'vet':
      topColor = 0x4c8a72;
      pantsColor = 0x2b3b36;
      trimColor = 0xebf2ee;
      bareForearms = true;
      break;
    case 'lawyer':
      topColor = 0x232d3b;
      pantsColor = 0x1b222c;
      trimColor = 0xc9b489;
      break;
    case 'bookseller':
      topColor = 0x6b5342;
      pantsColor = 0x332d29;
      trimColor = 0xcfa465;
      break;
    case 'firefighter':
      topColor = 0x223042;
      pantsColor = 0x1d2736;
      trimColor = 0xf2c94c;
      headwear = 'helmet_open';
      headwearColor = 0xc93b32;
      browMood = 'alert';
      break;
    case 'taxi_driver':
      topColor = 0x303338;
      pantsColor = 0x24292e;
      trimColor = 0xf0bc38;
      headwear = 'cap';
      headwearColor = 0x23272b;
      break;
    case 'bus_driver':
      // Uniforme officiel de conducteur de bus urbain : chemise bleu ciel, gilet marine, casquette transit
      topColor = 0x22497a;
      pantsColor = 0x1b2638;
      trimColor = 0x5cc4ff;
      headwear = 'cap';
      headwearColor = 0x1a375c;
      break;
    case 'tram_driver':
      // Uniforme wattman Blackowl Transit : veste marine, cravate rouge/cyan et casquette visière
      topColor = 0x193148;
      pantsColor = 0x142230;
      trimColor = 0x28c7b8;
      headwear = 'cap';
      headwearColor = 0x162a3d;
      browMood = 'alert';
      break;
    case 'tram_controller':
      // Contrôleur & régulateur : costume bleu acier, liseré or et badge poitrine
      topColor = 0x223d59;
      pantsColor = 0x192433;
      trimColor = 0xe3be58;
      headwear = 'cap';
      headwearColor = 0x182b40;
      browMood = 'alert';
      break;
    case 'freight_driver':
      // Chauffeur poids lourd / convoi : blouson denim & gilet haute visibilité ambre
      topColor = 0x1f3856;
      pantsColor = 0x1f252b;
      trimColor = 0xf59e0b;
      headwear = 'cap';
      headwearColor = 0x1e2c3a;
      break;
    case 'bus_commuter':
      // Tenue urbaine élégante de voyageur quotidien
      topColor = [0x3d5c78, 0x2e6e5e, 0x7c4f5c, 0x5e6b48][seed % 4];
      pantsColor = 0x242b33;
      trimColor = 0xe8c468;
      break;
    case 'landscaper':
      topColor = 0x446e42;
      pantsColor = 0x3b4d38;
      trimColor = 0xc49a5c;
      bareForearms = true;
      break;
    case 'pharmacist':
      topColor = 0xecf2ef;
      pantsColor = 0x2c3e3a;
      trimColor = 0x32a866;
      break;
    case 'watchmaker':
      topColor = 0x5c4234;
      pantsColor = 0x282524;
      trimColor = 0xd9b359;
      break;
    case 'chef':
      topColor = 0xf4f4f0;
      pantsColor = 0x222529;
      trimColor = 0xb84639;
      bareForearms = true;
      break;
    case 'sound_engineer':
      topColor = 0x2c3238;
      pantsColor = 0x1f2429;
      trimColor = 0x4fd1c5;
      headwear = 'beanie';
      headwearColor = 0x24292e;
      break;
    case 'port_inspector':
      topColor = 0xdba538;
      pantsColor = 0x233547;
      trimColor = 0xecf2f5;
      headwear = 'cap';
      headwearColor = 0x1e3852;
      break;
    case 'civic_mediator':
      topColor = 0x264d73;
      pantsColor = 0x1d2d3d;
      trimColor = 0x62f0d4;
      headwear = 'cap';
      headwearColor = 0x1f3f5e;
      browMood = 'alert';
      break;
    case 'building_security':
      topColor = 0x1e3852;
      pantsColor = 0x182533;
      trimColor = 0xf0c954;
      headwear = 'cap';
      headwearColor = 0x192e42;
      browMood = 'alert';
      break;
    case 'civic_guard':
      topColor = 0x2d6294;
      pantsColor = 0x1f2d3d;
      trimColor = 0x62f0d4;
      headwear = seed % 3 === 0 ? 'cap' : 'none';
      headwearColor = 0x26527c;
      break;
    case 'rescue_agent':
      // Tenue secouriste haute visibilité jaune-or & blanc (ne ressemble plus aux tenues rouge/noir des ennemis)
      topColor = 0xe8c435;
      pantsColor = 0x243447;
      trimColor = 0xf4f8f7;
      headwear = 'cap';
      headwearColor = 0x243447;
      break;
    case 'faction_owl':
      topColor = 0x201d24;
      pantsColor = 0x181a1f;
      trimColor = 0xff5a36;
      headwear = 'helmet_open';
      headwearColor = 0x1b1d24;
      bareForearms = seed % 2 === 1;
      break;
    case 'faction_sylva':
      topColor = 0x242c22;
      pantsColor = 0x1b211a;
      trimColor = 0xf28c38;
      headwear = 'helmet_open';
      headwearColor = 0x20271e;
      break;
    case 'faction_givremur':
      topColor = 0x232d3b;
      pantsColor = 0x1a222d;
      trimColor = 0xff5242;
      headwear = 'helmet_open';
      headwearColor = 0x1c2532;
      break;
    case 'faction_apex':
      topColor = 0x1e252e;
      pantsColor = 0x161b22;
      trimColor = 0xff6238;
      headwear = 'helmet_open';
      headwearColor = 0x192028;
      break;
    case 'faction_port':
      topColor = 0x232c33;
      pantsColor = 0x182026;
      trimColor = 0xff7538;
      headwear = 'helmet_open';
      headwearColor = 0x1d252b;
      break;
    case 'faction_braise':
      topColor = 0x331c18;
      pantsColor = 0x211816;
      trimColor = 0xff4c2b;
      headwear = 'helmet_open';
      headwearColor = 0x291714;
      bareForearms = seed % 2 === 0;
      break;
    case 'enemy_saboteur':
      topColor = 0x241f1c;
      pantsColor = 0x191715;
      trimColor = 0xff9d2e;
      headwear = 'helmet_open';
      headwearColor = 0x201b18;
      bareForearms = true;
      break;
    case 'enemy_sniper':
      topColor = 0x1c2422;
      pantsColor = 0x151b1a;
      trimColor = 0xff3b4d;
      headwear = 'beanie';
      headwearColor = 0x171e1c;
      break;
    case 'enemy_enforcer':
      topColor = 0x1b1a20;
      pantsColor = 0x141318;
      trimColor = 0xff3829;
      headwear = 'helmet_open';
      headwearColor = 0x16151a;
      break;
    case 'enemy_hacker':
      topColor = 0x1d1a2c;
      pantsColor = 0x151320;
      trimColor = 0xff40b8;
      headwear = 'cap';
      headwearColor = 0x191626;
      break;
    case 'enemy_pyro':
      topColor = 0x381d16;
      pantsColor = 0x211614;
      trimColor = 0xff5a1f;
      headwear = 'helmet_open';
      headwearColor = 0x2d1812;
      break;
    case 'ally_unit':
      topColor = 0x265c72;
      pantsColor = 0x1d3442;
      trimColor = 0x63f2c8;
      headwear = 'cap';
      headwearColor = 0x225166;
      browMood = 'alert';
      break;
    case 'elite_unit':
      topColor = role === 'enemy' ? 0x1f191d : 0x2a667c;
      pantsColor = role === 'enemy' ? 0x171418 : 0x1f3947;
      trimColor = role === 'enemy' ? 0xff4633 : 0x6bf7cb;
      headwear = role === 'enemy' ? 'helmet_open' : 'cap';
      headwearColor = role === 'enemy' ? 0x1b161a : 0x24586c;
      browMood = role === 'enemy' ? 'stern' : 'alert';
      break;
    case 'casual':
    default:
      if (district === 'givremur') {
        headwear = seed % 2 === 0 ? 'beanie' : 'none';
        headwearColor = scarf;
      } else if (seed % 5 === 0) {
        headwear = 'cap';
        headwearColor = 0x323b42;
      }
      break;
  }

  const root = new T.Group();
  // `body` est la représentation complète ; `mid`/`far` sont des enfants du
  // même root et sont seuls visibles à distance. Le root porte position/rotation.
  const body = new T.Group();
  root.add(body);
  const topMat = material(topColor, 0.1, 0.75);
  const pantsMat = material(pantsColor, 0.1, 0.75);
  finishMaterial(topMat, 'fabric');
  finishMaterial(pantsMat, 'fabric');
  const forearmMat = bareForearms ? material(skinColor, 0.05, 0.65) : topMat;
  const handMat = archetype === 'elite_unit' ? material(0x23292c, 0.1, 0.7) : material(skinColor, 0.05, 0.65);
  const bootMat = material(bootColor, 0.1, 0.7);
  const soleMat = bootMat;

  const bodyBuild: BodyBuild =
    archetype === 'worker' || archetype === 'elite_unit' || archetype === 'enemy_enforcer' || archetype === 'building_security' || seed % 5 === 0
      ? 'broad'
      : archetype === 'executive' || archetype === 'medic' || archetype === 'enemy_sniper' || archetype === 'journalist' || seed % 5 === 2
        ? 'slim'
        : 'standard';
  const heightScale = 0.94 + ((seed * 17) % 13) * 0.01;

  // Torse anatomique sculpté + morphologie variée + ceinturon profilé + enveloppes vestimentaires galbées
  buildSculptedTorso(body, topMat, pantsMat, role !== 'citizen', bodyBuild);
  const wrapScale = bodyBuild === 'slim' ? 0.92 : bodyBuild === 'broad' ? 1.12 : 1.0;
  const addWrap = (
    key: string,
    topY: number,
    botY: number,
    rT: number,
    rW: number,
    rB: number,
    yPos: number,
    hex: number,
    metal = 0.08,
    rough = 0.74
  ) => {
    const m = new T.Mesh(
      buildContouredGarment(key, topY, botY, rT, rW, rB),
      material(hex, metal, rough)
    );
    m.position.set(0, yPos, 0);
    m.scale.set(wrapScale, 1, bodyBuild === 'broad' ? 1.06 : 1);
    m.castShadow = true;
    m.receiveShadow = true;
    body.add(m);
    return m;
  };
  addWrap('npc-belt', 0.036, -0.036, 0.178, 0.178, 0.185, 0.85, bootColor, 0.1, 0.7);
  meshBox(0.16, 0.032, 0.025, 0, 1.39, -0.14, trimColor, body, 0.06, 0.7);
  meshBox(0.062, 0.042, 0.02, 0, 0.86, -0.142, 0x8c9288, body, 0.35, 0.42);

  // Vêtements & gilets profilés épousant les courbes du torse (zéro cube rigide)
  if (archetype === 'executive') {
    meshBox(0.11, 0.24, 0.025, 0, 1.24, -0.155, 0xe8e5dd, body, 0.1, 0.7);
    meshBox(0.04, 0.22, 0.028, 0, 1.22, -0.165, 0x8f2e38, body, 0.1, 0.7);
    addWrap('npc-coat', 0.14, -0.14, 0.175, 0.19, 0.21, 0.74, topColor, 0.1, 0.75);
  } else if (archetype === 'worker' || archetype === 'freight_driver') {
    addWrap('npc-hivis', 0.14, -0.14, 0.2, 0.17, 0.18, 1.14, archetype === 'freight_driver' ? 0xf59e0b : 0xf2d946, 0.1, 0.5);
    meshBeveledBox(0.11, 0.14, 0.14, 0.22, 0.84, 0.02, bootColor, body, 0.1, 0.7);
  } else if (archetype === 'tram_driver' || archetype === 'tram_controller' || archetype === 'bus_driver') {
    // Chemise + cravate + insigne Blackowl Transit sur la poitrine
    meshBox(0.11, 0.24, 0.025, 0, 1.24, -0.155, 0xe8eef4, body, 0.1, 0.7);
    meshBox(0.04, 0.20, 0.028, 0, 1.22, -0.165, archetype === 'tram_driver' ? 0xd9383a : 0x1f3a5c, body, 0.1, 0.7);
    meshBox(0.055, 0.065, 0.02, -0.11, 1.24, -0.17, 0xe3be58, body, 0.6, 0.3);
    meshBox(0.04, 0.09, 0.03, 0.14, 1.32, -0.12, 0x1a1f24, body, 0.3, 0.5);
  } else if (archetype === 'artisan') {
    meshBeveledBox(0.32, 0.4, 0.04, 0, 0.98, -0.145, 0xede8dc, body, 0.1, 0.75);
  } else if (archetype === 'medic') {
    meshBox(0.06, 0.06, 0.02, -0.11, 1.26, -0.16, trimColor, body, 0.1, 0.5);
    addWrap('npc-coat', 0.14, -0.14, 0.175, 0.19, 0.21, 0.75, topColor, 0.1, 0.75);
  } else if (archetype === 'police_officer') {
    // Gilet léger bleu nuit + bande poitrine police + insigne argenté + radio épaule + ceinturon équipé
    addWrap('npc-vest', 0.19, -0.17, 0.212, 0.172, 0.182, 1.14, 0x122238, 0.12, 0.68);
    meshBox(0.28, 0.045, 0.025, 0, 1.24, -0.168, 0x4db8ff, body, 0.12, 0.45);
    meshBox(0.058, 0.068, 0.022, -0.11, 1.27, -0.176, 0xdce6f0, body, 0.75, 0.25);
    meshBox(0.045, 0.11, 0.036, 0.15, 1.32, -0.12, 0x181c22, body, 0.3, 0.5);
    meshBeveledBox(0.09, 0.12, 0.09, -0.21, 0.85, -0.02, 0x161a20, body, 0.2, 0.65);
  } else if (archetype === 'postal_worker') {
    // Sacoche postale bandoulière jaune & marine + écusson courrier
    meshBeveledBox(0.12, 0.26, 0.28, -0.23, 0.9, 0.04, 0xf2c238, body, 0.12, 0.62);
    meshBox(0.13, 0.06, 0.29, -0.23, 0.99, 0.04, 0x1e4078, body, 0.1, 0.65);
    meshBox(0.065, 0.055, 0.02, -0.1, 1.25, -0.165, 0xf5c842, body, 0.15, 0.45);
  } else if (archetype === 'street_vendor' || archetype === 'market_seller') {
    // Tablier commerçant avec grande poche ventrale + badge boutique
    const apronColor = archetype === 'street_vendor' ? 0xc43c31 : 0x2f593e;
    meshBeveledBox(0.33, 0.44, 0.042, 0, 0.96, -0.148, apronColor, body, 0.08, 0.76);
    meshBox(0.24, 0.12, 0.03, 0, 0.92, -0.172, trimColor, body, 0.08, 0.72);
    meshBox(0.06, 0.045, 0.02, -0.1, 1.24, -0.166, 0xf2f0e8, body, 0.1, 0.55);
  } else if (archetype === 'park_ranger') {
    // Écusson nature doré + sac à dos d'excursion kaki
    meshBox(0.055, 0.065, 0.02, -0.1, 1.25, -0.166, 0xd9b864, body, 0.45, 0.35);
    meshBeveledBox(0.26, 0.36, 0.15, 0, 1.16, 0.19, 0x3b4a32, body, 0.1, 0.78);
  } else if (archetype === 'civic_guard' || archetype === 'rescue_agent' || archetype === 'building_security') {
    addWrap('npc-vest', 0.2, -0.18, 0.215, 0.172, 0.182, 1.14, archetype === 'rescue_agent' ? 0x243447 : pantsColor, 0.1, 0.74);
    meshBox(0.22, 0.05, 0.025, 0, 1.27, -0.16, trimColor, body, 0.1, 0.5);
    if (archetype === 'building_security') {
      // Badge doré sur poitrine gauche + radio à l'épaule
      meshBox(0.055, 0.065, 0.02, -0.11, 1.24, -0.17, 0xf2cb54, body, 0.6, 0.3);
      meshBox(0.045, 0.11, 0.035, 0.15, 1.32, -0.12, 0x1a1f24, body, 0.3, 0.5);
    }
  } else if (archetype === 'photographer') {
    // Boîtier photo suspendu sur la poitrine
    meshBeveledBox(0.14, 0.09, 0.08, 0, 1.12, -0.18, 0x202428, body, 0.35, 0.4);
    meshBox(0.055, 0.055, 0.06, 0, 1.12, -0.225, 0x111518, body, 0.6, 0.25);
  } else if (archetype === 'courier') {
    // Grand sac à dos isotherme de livraison
    meshBeveledBox(0.34, 0.42, 0.22, 0, 1.18, 0.22, 0x268c74, body, 0.1, 0.65);
    meshBox(0.26, 0.05, 0.02, 0, 1.28, 0.34, 0xf2c94c, body, 0.1, 0.4);
  } else if (archetype === 'musician') {
    // Étui de guitare en diagonale dans le dos
    meshBeveledBox(0.24, 0.64, 0.12, 0.04, 1.16, 0.19, 0x452c1e, body, 0.15, 0.7);
  } else if (archetype === 'architect') {
    // Tube à plans d'architecture dans le dos
    meshBeveledBox(0.1, 0.62, 0.1, 0.08, 1.16, 0.19, 0x2a3138, body, 0.2, 0.6);
  } else if (archetype === 'journalist') {
    // Badge presse cyan + sacoche bandoulière
    meshBox(0.07, 0.09, 0.02, -0.09, 1.2, -0.165, 0x4eb8e6, body, 0.1, 0.4);
    meshBeveledBox(0.1, 0.2, 0.22, -0.22, 0.88, 0.04, 0x5c4330, body, 0.1, 0.7);
  } else if (archetype === 'florist' || archetype === 'barista') {
    // Tablier soigné
    meshBeveledBox(0.32, 0.42, 0.04, 0, 0.96, -0.145, archetype === 'florist' ? 0x3b6e44 : 0x5e2830, body, 0.1, 0.75);
  } else if (archetype === 'ally_unit') {
    addWrap('npc-vest', 0.2, -0.18, 0.215, 0.172, 0.182, 1.14, 0x1d3b47, 0.1, 0.72);
    meshBox(0.22, 0.05, 0.025, 0, 1.28, -0.168, trimColor, body, 0.1, 0.5);
  } else if (archetype === 'elite_unit' || archetype.startsWith('faction_') || archetype.startsWith('enemy_')) {
    const vestColor = role === 'enemy' ? 0x181518 : 0x1f3d4a;
    addWrap('npc-vest', 0.2, -0.18, 0.215, 0.172, 0.182, 1.14, vestColor, 0.12, 0.68);
    // Brassards / sangle tactique haute visibilité pour repérer immédiatement un hostile
    const accentMat = new T.MeshStandardMaterial({
      color: trimColor,
      emissive: role === 'enemy' ? trimColor : 0x2dd9aa,
      emissiveIntensity: role === 'enemy' ? 0.48 : 0.28,
      roughness: 0.45,
      metalness: 0.2,
    });
    const bandMesh = new T.Mesh(buildContouredGarment('npc-band', 0.04, -0.04, 0.218, 0.218, 0.218), accentMat);
    bandMesh.position.set(0, 1.27, 0);
    bandMesh.scale.set(wrapScale, 1, 1);
    body.add(bandMesh);
    if (archetype === 'enemy_enforcer') {
      // Épaulières blindées lourdes
      meshBeveledBox(0.14, 0.12, 0.16, -0.29, 1.36, 0, 0x26242c, body, 0.45, 0.4);
      meshBeveledBox(0.14, 0.12, 0.16, 0.29, 1.36, 0, 0x26242c, body, 0.45, 0.4);
    } else if (archetype === 'enemy_pyro') {
      // Réservoir thermique dorsal orange
      meshBeveledBox(0.24, 0.38, 0.16, 0, 1.16, 0.21, 0xc9421c, body, 0.35, 0.45);
    } else if (archetype === 'enemy_saboteur') {
      // Sacoche d'explosifs latérale ambre
      meshBeveledBox(0.26, 0.26, 0.14, 0, 1.12, 0.2, 0x5c3e20, body, 0.2, 0.6);
    }
  } else if (seed % 3 === 0) {
    addWrap('npc-scarf', 0.04, -0.04, 0.125, 0.132, 0.138, 1.38, trimColor, 0.08, 0.75);
  }
  if (archetype === 'casual' && seed % 4 === 1) {
    meshBeveledBox(0.26, 0.34, 0.13, 0, 1.16, 0.17, 0x353c40, body, 0.1, 0.75);
  } else if (archetype === 'casual' && seed % 4 === 2) {
    meshBeveledBox(0.1, 0.2, 0.22, -0.22, 0.88, 0.04, bootColor, body, 0.1, 0.7);
  } else if (archetype === 'casual' && seed % 4 === 3) {
    addWrap('npc-coat', 0.14, -0.14, 0.175, 0.19, 0.21, 0.75, topColor, 0.1, 0.75);
  }

  // Jambes sculptées articulées au genou + chevilles + chaussures/bottes
  const leftLeg = new T.Group();
  const rightLeg = new T.Group();
  let leftKnee: T.Group | undefined;
  let rightKnee: T.Group | undefined;
  let leftFoot: T.Group | undefined;
  let rightFoot: T.Group | undefined;
  for (const [leg, lx, isLeft] of [
    [leftLeg, -0.125, true],
    [rightLeg, 0.125, false],
  ] as const) {
    leg.position.set(lx, 0.8, 0);
    const knee = buildSculptedLeg(leg, pantsMat, bootMat, soleMat);
    const foot = knee.getObjectByName('foot') as T.Group | undefined;
    if (isLeft) {
      leftKnee = knee;
      leftFoot = foot;
    } else {
      rightKnee = knee;
      rightFoot = foot;
    }
    if (role !== 'citizen') {
      meshBox(0.14, 0.09, 0.07, 0, -0.37, -0.075, trimColor, leg, 0.08, 0.65);
    }
    body.add(leg);
  }

  // Tête humaine ultra-détaillée (yeux complets, nez, bouche/lèvres, oreilles, mâchoire)
  const head = new T.Group();
  head.position.set(0, 1.59, 0);
  buildDetailedHumanHead(head, {
    skinColor,
    hairColor,
    irisColor,
    hairStyle: HAIR_STYLES[seed % HAIR_STYLES.length],
    headwear,
    headwearColor,
    facialHair: seed % 5 === 1 ? 'beard' : seed % 5 === 3 ? 'mustache' : 'none',
    glasses: archetype === 'executive' || archetype === 'medic' || seed % 7 === 2,
    browMood,
  });
  body.add(head);

  // Brassard et visière haute visibilité pour distinguer immédiatement les ennemis des civils
  if (role === 'enemy') {
    const enemyAccentMat = new T.MeshStandardMaterial({
      color: 0xe6492d,
      emissive: 0x8a1d0b,
      emissiveIntensity: 0.55,
      roughness: 0.32,
      metalness: 0.25,
    });
    const baseHeadY = head.children[0]?.position.y ?? 0;
    const visor = new T.Mesh(new T.BoxGeometry(0.195, 0.038, 0.08), enemyAccentMat);
    visor.position.set(0, baseHeadY + 0.025, -0.092);
    head.add(visor);
  }

  // Bras articulés + mains détaillées (pouce + doigts)
  const leftArm = new T.Group();
  const rightArm = new T.Group();
  leftArm.position.set(-0.27, 1.35, 0);
  rightArm.position.set(0.27, 1.35, 0);
  buildSculptedArm(leftArm, -1, topMat, forearmMat, handMat);
  buildSculptedArm(rightArm, 1, topMat, forearmMat, handMat);
  if (role === 'enemy') {
    const bandMat = new T.MeshStandardMaterial({
      color: 0xd93c24,
      emissive: 0x6b1508,
      emissiveIntensity: 0.45,
      roughness: 0.4,
      metalness: 0.2,
    });
    const armband = new T.Mesh(new T.CylinderGeometry(0.068, 0.065, 0.075, 10), bandMat);
    armband.position.set(-0.04, -0.17, 0);
    leftArm.add(armband);
  }
  body.add(leftArm, rightArm);

  // Arme : un citoyen pacifique ne paie pas la construction d'un fusil
  // complet. Le groupe vide est remplacé à la volée s'il est recruté.
  const gun = role === 'citizen' ? new T.Group() : createWeapon(weapon, false, 'factory');
  if (role !== 'citizen') {
    gun.scale.setScalar(0.76);
    gun.position.set(0.1, 1.15, -0.22);
  }
  gun.visible = role !== 'citizen';
  body.add(gun);

  const palette = {
    top: topColor,
    pants: pantsColor,
    skin: skinColor,
    boot: bootColor,
    trim: trimColor,
    hat: headwear === 'none' ? undefined : headwearColor,
    hair: hairColor,
  };
  root.userData.lodGroups = [body];
  root.scale.set(heightScale, heightScale, heightScale);

  optimizeModel(body);

  let carriedParcel: T.Group | undefined;
  if (archetype === 'courier' || archetype === 'postal_worker') {
    carriedParcel = new T.Group();
    carriedParcel.position.set(0, 1.06, -0.34);
    const pkgMat = new T.MeshStandardMaterial({ color: 0xa67c52, roughness: 0.78 });
    const tapeMat = new T.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 });
    const boxMesh = new T.Mesh(new T.BoxGeometry(0.42, 0.28, 0.36), pkgMat);
    const tapeMesh = new T.Mesh(new T.BoxGeometry(0.43, 0.055, 0.1), tapeMat);
    tapeMesh.position.y = 0.08;
    carriedParcel.add(boxMesh, tapeMesh);
    carriedParcel.visible = false;
    body.add(carriedParcel);
  }

  const isHostile = role === 'enemy';
  const visual: SoldierVisual = {
    root,
    full: body,
    lod: 'full',
    lodFactory: {
      mid: () => createMidNpc(palette, isHostile),
      far: () => createFarNpc(palette, isHostile),
    },
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    leftFoot,
    rightFoot,
    leftArm,
    rightArm,
    head,
    weapon: gun,
    walkPhase: (seed * 1.37) % (Math.PI * 2),
    heightScale,
    gaitArchetype: archetype,
    aimBlend: role === 'citizen' ? 0 : 0.2,
    carriedParcel,
    carryingParcel: false,
  };
  aimSoldierArms(visual);
  return visual;
}

export { applySoldierLod, type SoldierLod };

/** Remplace le groupe d'arme vide d'un civil recruté par un vrai modèle. */
export function equipNpcWeapon(visual: SoldierVisual, weapon: WeaponSpec): void {
  if (!visual.full || visual.weapon.children.length > 0) return;
  const body = visual.full;
  body.remove(visual.weapon);
  const gun = createWeapon(weapon, false, 'factory');
  gun.scale.setScalar(0.76);
  gun.position.set(0.1, 1.15, -0.22);
  body.add(gun);
  visual.weapon = gun;
  aimSoldierArms(visual);
}

/** Alias conservé pour compatibilité ascendante des appels civils/défenseurs. */
export function createCivilianVisual(
  role: NpcRole,
  district: DistrictId,
  seed: number,
  weapon: WeaponSpec
): SoldierVisual {
  return createBlackworldNpcVisual(role, district, seed, weapon);
}
