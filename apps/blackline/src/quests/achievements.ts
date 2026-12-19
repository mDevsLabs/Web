/**
 * Catalogue des 30 Succès permanents de BlackWorld 2.0 & BlackLine.
 * Chaque succès rapporte une prime unique en BW + XP dès son déblocage ou réclamation.
 */

import { SHOP_ITEMS } from '../../lib/game/shop-catalog.js';
import type { Profile } from '../types.ts';

export interface AchievementDef {
  id: string;
  titre: string;
  description: string;
  categorie: 'exploration' | 'combat' | 'citoyens' | 'collection';
  recompenseBw: number;
  recompenseXp: number;
  check: (profile: Profile) => boolean;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  // ── Exploration ──
  {
    id: 'bw_first_steps',
    titre: 'Bienvenue à Blackowl',
    description: 'Entrez dans le quartier central Owl en mode BlackWorld.',
    categorie: 'exploration',
    recompenseBw: 60,
    recompenseXp: 200,
    check: (p) => Boolean(p.blackworld?.discoveredDistricts.includes('owl')),
  },
  {
    id: 'bw_sylva_scout',
    titre: 'Cœur de la Canopée',
    description: 'Découvrez le quartier végétal Sylva.',
    categorie: 'exploration',
    recompenseBw: 80,
    recompenseXp: 250,
    check: (p) => Boolean(p.blackworld?.discoveredDistricts.includes('sylva')),
  },
  {
    id: 'bw_cryo_scout',
    titre: 'Sang-froid Polaire',
    description: 'Découvrez le quartier glacé Givremur.',
    categorie: 'exploration',
    recompenseBw: 80,
    recompenseXp: 250,
    check: (p) => Boolean(p.blackworld?.discoveredDistricts.includes('givremur')),
  },
  {
    id: 'bw_braise_scout',
    titre: 'Marcheur de Braise',
    description: 'Découvrez le quartier en feu Braise.',
    categorie: 'exploration',
    recompenseBw: 90,
    recompenseXp: 280,
    check: (p) => Boolean(p.blackworld?.discoveredDistricts.includes('braise')),
  },
  {
    id: 'bw_port_scout',
    titre: 'Brise de Port-Aigue',
    description: 'Découvrez le quartier portuaire et aquatique Port-Aigue.',
    categorie: 'exploration',
    recompenseBw: 80,
    recompenseXp: 250,
    check: (p) => Boolean(p.blackworld?.discoveredDistricts.includes('port_aigue')),
  },
  {
    id: 'bw_apex_scout',
    titre: 'Vertige d’Apex',
    description: 'Découvrez le quartier chantier & cyber-bureaux Apex-Chantier.',
    categorie: 'exploration',
    recompenseBw: 90,
    recompenseXp: 280,
    check: (p) => Boolean(p.blackworld?.discoveredDistricts.includes('apex_chantier')),
  },
  {
    id: 'bw_six_districts',
    titre: 'Cartographe de Blackowl',
    description: 'Découvrez les 6 quartiers de la métropole Blackowl.',
    categorie: 'exploration',
    recompenseBw: 250,
    recompenseXp: 800,
    check: (p) => (p.blackworld?.discoveredDistricts.length ?? 0) >= 6,
  },
  {
    id: 'bw_urban_visitor',
    titre: 'Portes Ouvertes',
    description: 'Visitez 5 bâtiments différents (boutique, cinéma, restaurant, bureaux, chantier…).',
    categorie: 'exploration',
    recompenseBw: 120,
    recompenseXp: 350,
    check: (p) => (p.blackworld?.visitedBuildings.length ?? 0) >= 5,
  },
  {
    id: 'bw_master_explorer',
    titre: 'Clés de la Métropole',
    description: 'Visitez 15 bâtiments distincts à travers Blackowl.',
    categorie: 'exploration',
    recompenseBw: 300,
    recompenseXp: 900,
    check: (p) => (p.blackworld?.visitedBuildings.length ?? 0) >= 15,
  },
  // ── Combat & Fusillades ──
  {
    id: 'bw_first_shootout',
    titre: 'Baptême du Feu',
    description: 'Remportez votre première fusillade dynamique dans Blackowl.',
    categorie: 'combat',
    recompenseBw: 90,
    recompenseXp: 300,
    check: (p) => (p.blackworld?.shootoutsWon ?? 0) >= 1,
  },
  {
    id: 'bw_shootout_vet',
    titre: 'Pacificateur d’Owl',
    description: 'Remportez 10 fusillades dynamiques dans BlackWorld.',
    categorie: 'combat',
    recompenseBw: 260,
    recompenseXp: 800,
    check: (p) => (p.blackworld?.shootoutsWon ?? 0) >= 10,
  },
  {
    id: 'bw_event_first',
    titre: 'Réactivité Éclair',
    description: 'Réussissez votre premier évènement temporaire de fusillade.',
    categorie: 'combat',
    recompenseBw: 100,
    recompenseXp: 320,
    check: (p) => (p.blackworld?.eventsWon ?? 0) >= 1,
  },
  {
    id: 'bw_event_hero',
    titre: 'Héros des Urgences',
    description: 'Réussissez 10 évènements temporaires dans Blackowl.',
    categorie: 'combat',
    recompenseBw: 300,
    recompenseXp: 950,
    check: (p) => (p.blackworld?.eventsWon ?? 0) >= 10,
  },
  {
    id: 'bw_kills_25',
    titre: 'Opérateur Confirmé',
    description: 'Cumulez 25 éliminations (BlackWorld et Classique confondus).',
    categorie: 'combat',
    recompenseBw: 110,
    recompenseXp: 350,
    check: (p) => p.kills >= 25,
  },
  {
    id: 'bw_kills_100',
    titre: 'Sentinelle d’Élite',
    description: 'Cumulez 100 éliminations dans votre carrière.',
    categorie: 'combat',
    recompenseBw: 280,
    recompenseXp: 900,
    check: (p) => p.kills >= 100,
  },
  {
    id: 'bw_streak_5',
    titre: 'Inarrêtable',
    description: 'Réussissez une série de 5 éliminations sans tomber.',
    categorie: 'combat',
    recompenseBw: 140,
    recompenseXp: 420,
    check: (p) => p.bestStreak >= 5,
  },
  // ── Citoyens & Dialogues ──
  {
    id: 'bw_first_talk',
    titre: 'À l’Écoute',
    description: 'Menez votre première discussion à double choix avec un citoyen.',
    categorie: 'citoyens',
    recompenseBw: 70,
    recompenseXp: 220,
    check: (p) => (p.blackworld?.dialoguesCompleted ?? 0) >= 1,
  },
  {
    id: 'bw_diplomat_5',
    titre: 'Fin Diplomate',
    description: 'Complétez 5 discussions citoyennes à double choix.',
    categorie: 'citoyens',
    recompenseBw: 160,
    recompenseXp: 480,
    check: (p) => (p.blackworld?.dialoguesCompleted ?? 0) >= 5,
  },
  {
    id: 'bw_voice_city',
    titre: 'Voix de Blackowl',
    description: 'Complétez 15 discussions citoyennes dans la métropole.',
    categorie: 'citoyens',
    recompenseBw: 320,
    recompenseXp: 1000,
    check: (p) => (p.blackworld?.dialoguesCompleted ?? 0) >= 15,
  },
  {
    id: 'bw_beloved_owl',
    titre: 'Protecteur Aimé',
    description: 'Atteignez une réputation de +50 dans au moins un quartier.',
    categorie: 'citoyens',
    recompenseBw: 200,
    recompenseXp: 600,
    check: (p) =>
      Object.values(p.blackworld?.reputation ?? {}).some((rep) => rep >= 50),
  },
  // ── Collection & Économie BW ──
  {
    id: 'bw_first_skin',
    titre: 'Signature Visuelle',
    description: 'Achetez votre premier skin d’arme en BW dans la boutique.',
    categorie: 'collection',
    recompenseBw: 100,
    recompenseXp: 300,
    check: (p) =>
      (p.collection?.purchases ?? []).some((id) =>
        SHOP_ITEMS.some((i) => i.id === id && i.kind === 'skin')
      ),
  },
  {
    id: 'bw_first_outfit',
    titre: 'Garde-robe Tactique',
    description: 'Achetez votre première tenue d’opérateur en BW.',
    categorie: 'collection',
    recompenseBw: 120,
    recompenseXp: 350,
    check: (p) =>
      (p.collection?.purchases ?? []).some((id) =>
        SHOP_ITEMS.some((i) => i.id === id && i.kind === 'outfit')
      ),
  },
  {
    id: 'bw_collector_5',
    titre: 'Collectionneur BW',
    description: 'Possédez 5 articles achetés dans la boutique BW.',
    categorie: 'collection',
    recompenseBw: 240,
    recompenseXp: 700,
    check: (p) => (p.collection?.purchases.length ?? 0) >= 5,
  },
  {
    id: 'bw_classic_vet',
    titre: 'Double Front',
    description: 'Terminez au moins 3 opérations classiques tout en explorant Blackowl.',
    categorie: 'collection',
    recompenseBw: 180,
    recompenseXp: 550,
    check: (p) =>
      p.matches >= 3 && (p.blackworld?.discoveredDistricts.length ?? 0) >= 2,
  },
  // ── Vie de quartier ──
  {
    id: 'bw_night_owl',
    titre: 'Noctambule',
    description: 'Passez 20 minutes dans Blackowl à la nuit tombée.',
    categorie: 'exploration',
    recompenseBw: 180,
    recompenseXp: 550,
    check: (p) => (p.blackworld?.nightSeconds ?? 0) >= 1200,
  },
  {
    id: 'bw_storyteller',
    titre: 'Conteur',
    description: 'Terminez des conversations avec 10 habitants différents.',
    categorie: 'citoyens',
    recompenseBw: 220,
    recompenseXp: 700,
    check: (p) => Object.keys(p.blackworld?.npcMemory ?? {}).length >= 10,
  },
  {
    id: 'bw_resident',
    titre: 'Résident',
    description: 'Ouvrez 5 fois le coffre d’une planque.',
    categorie: 'exploration',
    recompenseBw: 160,
    recompenseXp: 500,
    check: (p) => (p.blackworld?.safehouseVisits ?? 0) >= 5,
  },
  {
    id: 'bw_arcade_champ',
    titre: 'Champion d’arcade',
    description: 'Terminez le défi réflexes avec une moyenne de 350 ms ou moins.',
    categorie: 'combat',
    recompenseBw: 200,
    recompenseXp: 650,
    check: (p) => (p.blackworld?.arcadeBestMs ?? 0) > 0 && (p.blackworld?.arcadeBestMs ?? 0) <= 350,
  },
  {
    id: 'bw_botanist',
    titre: 'Botaniste',
    description: 'Récoltez 3 fois dans les serres de Blackowl.',
    categorie: 'exploration',
    recompenseBw: 150,
    recompenseXp: 450,
    check: (p) => (p.blackworld?.greenhouseHarvests ?? 0) >= 3,
  },
  {
    id: 'bw_friend_all',
    titre: 'Ami de tous',
    description: 'Atteignez une réputation de +50 dans les 6 quartiers.',
    categorie: 'citoyens',
    recompenseBw: 400,
    recompenseXp: 1200,
    check: (p) => Object.keys(p.blackworld?.reputation ?? {}).length >= 6 && Object.values(p.blackworld?.reputation ?? {}).every((rep) => rep >= 50),
  },
];

export const ACHIEVEMENT_IDS: ReadonlySet<string> = new Set(ACHIEVEMENTS.map((a) => a.id));

/**
 * Évalue les succès nouvellement débloqués, crédite automatiquement ou les marque
 * débloqués et retourne les nouveaux succès pour afficher une bannière HUD.
 * BL-12 : un succès importé avec `claimed: false` dont la condition est remplie
 * est désormais crédité au lieu d'être ignoré définitivement.
 */
export function evaluateAchievements(
  profile: Profile,
  now = Date.now()
): AchievementDef[] {
  profile.achievements ??= {};
  const unlocked: AchievementDef[] = [];
  for (const def of ACHIEVEMENTS) {
    const existing = profile.achievements[def.id];
    if (existing?.claimed) continue;
    if (def.check(profile)) {
      profile.achievements[def.id] = { unlockedAt: existing?.unlockedAt || now, claimed: true };
      profile.bwBonus = Math.min(10_000_000, (profile.bwBonus ?? 0) + def.recompenseBw);
      profile.xp = Math.min(10_000_000, profile.xp + def.recompenseXp);
      unlocked.push(def);
    }
  }
  return unlocked;
}
