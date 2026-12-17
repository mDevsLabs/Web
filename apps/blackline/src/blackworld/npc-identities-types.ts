/**
 * ============================================================================
 * REGISTRE D'IDENTITÉS UNIQUES DES PNJ & ENNEMIS DE BLACKOWL (PUR TS)
 * ============================================================================
 *
 * Garantit que CHAQUE PNJ actif dans BlackWorld possède :
 *  - Son propre prénom et nom (ou indicatif de terrain) sans doublons ;
 *  - Un métier / grade / identité cohérente avec sa tenue et ses routines ;
 *  - 15 nouveaux PNJ vedettes aux métiers et accessoires visuels dédiés ;
 *  - 5 nouveaux ennemis tactiques nommés (Saboteur, Sniper des Ombres,
 *    Exécuteur Lourd, Pirate Cyber, Pyromane de Braise) ;
 *  - Des agents de sécurité nommés affectés aux bâtiments sensibles.
 */

import type { DistrictId } from '../types.ts';
import type { NpcRole } from './npc-disposition.ts';

export type NpcWardrobeArchetype =
  | 'casual'
  | 'executive'
  | 'worker'
  | 'medic'
  | 'artisan'
  | 'mariner'
  | 'photographer'
  | 'courier'
  | 'musician'
  | 'mechanic'
  | 'journalist'
  | 'coach'
  | 'florist'
  | 'architect'
  | 'barista'
  | 'curator'
  | 'baker'
  | 'postal_worker'
  | 'fiber_tech'
  | 'vet'
  | 'lawyer'
  | 'bookseller'
  | 'firefighter'
  | 'taxi_driver'
  | 'bus_driver'
  | 'bus_commuter'
  | 'tram_driver'
  | 'tram_controller'
  | 'freight_driver'
  | 'landscaper'
  | 'pharmacist'
  | 'watchmaker'
  | 'chef'
  | 'sound_engineer'
  | 'port_inspector'
  | 'civic_mediator'
  | 'building_security'
  | 'police_officer'
  | 'street_vendor'
  | 'market_seller'
  | 'park_ranger'
  | 'civic_guard'
  | 'rescue_agent'
  | 'faction_owl'
  | 'faction_sylva'
  | 'faction_givremur'
  | 'faction_apex'
  | 'faction_port'
  | 'faction_braise'
  | 'enemy_saboteur'
  | 'enemy_sniper'
  | 'enemy_enforcer'
  | 'enemy_hacker'
  | 'enemy_pyro'
  | 'ally_unit'
  | 'elite_unit';

export type EnemySpecialty = 'saboteur' | 'sniper' | 'enforcer' | 'cyber_hacker' | 'pyro';

export interface NpcIdentity {
  id: string;
  firstName: string;
  lastName: string;
  /** Nom affiché dans le jeu (prompt, dialogue, killfeed). */
  displayName: string;
  /** Métier ou fonction affiché sous le nom. */
  profession: string;
  /** Courte note biographique / trait de personnalité. */
  bio: string;
  role: NpcRole;
  wardrobe: NpcWardrobeArchetype;
  homeDistrict?: DistrictId;
  weaponId?: string;
  armor?: number;
  specialty?: EnemySpecialty;
  /** Vrai pour les 15 nouveaux PNJ et 5 nouveaux ennemis de la mise à jour majeure. */
  featured?: boolean;
  /** Vrai pour les agents de sécurité dédiés aux bâtiments. */
  buildingGuard?: boolean;
}

/** Tenues strictement réservées aux ennemis (jamais portées par un civil ou un défenseur). */
export const HOSTILE_WARDROBES = new Set<NpcWardrobeArchetype>([
  'faction_owl',
  'faction_sylva',
  'faction_givremur',
  'faction_apex',
  'faction_port',
  'faction_braise',
  'enemy_saboteur',
  'enemy_sniper',
  'enemy_enforcer',
  'enemy_hacker',
  'enemy_pyro',
]);

export function isHostileWardrobe(wardrobe: NpcWardrobeArchetype): boolean {
  return HOSTILE_WARDROBES.has(wardrobe);
}

