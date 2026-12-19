import type { DistrictId } from '../types.ts';
import type { NpcRole } from './npc-disposition.ts';

import { type NpcIdentity } from "./npc-identities-types.ts";
import { NEW_FEATURED_ENEMIES, NEW_FEATURED_NPCS, NEW_FEATURED_NPCS_V2 } from "./npc-identities-featured.ts";
import { ALLY_IDENTITIES, BASE_CITIZENS, BUS_LINE_ENEMIES, BUS_NETWORK_NPCS, CIVIC_PROFESSION_NPCS, FACTION_ENEMIES, SECURITY_AND_DEFENDER_IDENTITIES, TRAM_NETWORK_NPCS } from "./npc-identities-civic.ts";
export * from "./npc-identities-types.ts";
export * from "./npc-identities-featured.ts";
export * from "./npc-identities-civic.ts";

export const NEW_FEATURED_NPCS_V3: readonly NpcIdentity[] = [
  {
    id: 'npc-v3-alban-pelletier',
    firstName: 'Alban',
    lastName: 'Pelletier',
    displayName: 'ALBAN PELLETIER',
    profession: 'Contrôleur Réseau T1/B1',
    bio: 'Vérifie la régularité des rames T1 et renseigne les voyageurs sur les quais du boulevard central.',
    role: 'citizen',
    wardrobe: 'bus_driver',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-v3-solene-bouchard',
    firstName: 'Solène',
    lastName: 'Bouchard',
    displayName: 'SOLÈNE BOUCHARD',
    profession: 'Urbaniste Municipale',
    bio: 'Supervise l’élargissement des avenues, les couloirs dédiés et le marquage des places de stationnement.',
    role: 'citizen',
    wardrobe: 'architect',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-v3-julien-caron',
    firstName: 'Julien',
    lastName: 'Caron',
    displayName: 'JULIEN CARON',
    profession: 'Technicien Caténaire & Éclairage',
    bio: 'Entretient les poteaux caténaires du tramway et les lampadaires LED de tous les carrefours.',
    role: 'citizen',
    wardrobe: 'fiber_tech',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
  {
    id: 'npc-v3-manon-chevallier',
    firstName: 'Manon',
    lastName: 'Chevallier',
    displayName: 'MANON CHEVALLIER',
    profession: 'Guide Urbaine de Blackowl',
    bio: 'Fait découvrir les monuments des 5 ronds-points et l’histoire des 6 quartiers aux visiteurs.',
    role: 'citizen',
    wardrobe: 'curator',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-v3-raphael-barbier',
    firstName: 'Raphaël',
    lastName: 'Barbier',
    displayName: 'RAPHAËL BARBIER',
    profession: 'Maraîcher des Halles',
    bio: 'Installe ses cageots de fruits et légumes frais sur la place de Sylva dès l’aube.',
    role: 'citizen',
    wardrobe: 'florist',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-v3-adele-roche',
    firstName: 'Adèle',
    lastName: 'Roche',
    displayName: 'ADÈLE ROCHE',
    profession: 'Bibliothécaire de Quartier',
    bio: 'Anime les boîtes à livres publiques et les lectures en plein air dans les jardins de Sylva.',
    role: 'citizen',
    wardrobe: 'bookseller',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-v3-thierry-leclerc',
    firstName: 'Thierry',
    lastName: 'Leclerc',
    displayName: 'THIERRY LECLERC',
    profession: 'Chef d’Équipe Voirie',
    bio: 'Coordonne le nettoyage des chaussées, des abribus et la signalisation des ronds-points.',
    role: 'citizen',
    wardrobe: 'worker',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
  {
    id: 'npc-v3-claire-vidal',
    firstName: 'Claire',
    lastName: 'Vidal',
    displayName: 'CLAIRE VIDAL',
    profession: 'Mécanicienne Dépôt Bus',
    bio: 'Spécialiste des suspensions pneumatiques et des rampes PMR sur la flotte B1/B2.',
    role: 'citizen',
    wardrobe: 'mechanic',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-v3-matteo-brun',
    firstName: 'Mattéo',
    lastName: 'Brun',
    displayName: 'MATTÉO BRUN',
    profession: 'Coursier Express Urbain',
    bio: 'Relie les bureaux d’Apex-Chantier aux quais de Port-Aigue en utilisant les nouvelles voies dédiées.',
    role: 'citizen',
    wardrobe: 'courier',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
  {
    id: 'npc-v3-lucile-dupre',
    firstName: 'Lucile',
    lastName: 'Dupré',
    displayName: 'LUCILE DUPRÉ',
    profession: 'Violoncelliste de Place',
    bio: 'Joue des airs classiques près de la fontaine du Rond-Point d’Owl chaque fin d’après-midi.',
    role: 'citizen',
    wardrobe: 'musician',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-v3-olivier-marchais',
    firstName: 'Olivier',
    lastName: 'Marchais',
    displayName: 'OLIVIER MARCHAIS',
    profession: 'Garde-Parc de la Canopée',
    bio: 'Veille sur les bosquets de pins, les aires de jeux et les terrains multisports de Sylva.',
    role: 'citizen',
    wardrobe: 'landscaper',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-v3-eva-collin',
    firstName: 'Éva',
    lastName: 'Collin',
    displayName: 'ÉVA COLLIN',
    profession: 'Ingénieure Climatique Givremur',
    bio: 'Surveille l’adhérence des rails du tramway et le déneigement des axes nord de Givremur.',
    role: 'citizen',
    wardrobe: 'executive',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'npc-v3-baptiste-renard',
    firstName: 'Baptiste',
    lastName: 'Renard',
    displayName: 'BAPTISTE RENARD',
    profession: 'Pâtissier Glacier',
    bio: 'Tient un comptoir de viennoiseries chaudes juste en face de la station Givremur Nord.',
    role: 'citizen',
    wardrobe: 'baker',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'npc-v3-nina-fournier',
    firstName: 'Nina',
    lastName: 'Fournier',
    displayName: 'NINA FOURNIER',
    profession: 'Kinésithérapeute du Sport',
    bio: 'Accompagne les coureurs du stade et les habitants entre Givremur et le quartier Owl.',
    role: 'citizen',
    wardrobe: 'medic',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'npc-v3-damien-gauthier',
    firstName: 'Damien',
    lastName: 'Gauthier',
    displayName: 'DAMIEN GAUTHIER',
    profession: 'Capitaine de Remorqueur',
    bio: 'Fait la liaison entre la promenade maritime de Port-Aigue et le terminal bus Sud-Est.',
    role: 'citizen',
    wardrobe: 'mariner',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-v3-celine-meunier',
    firstName: 'Céline',
    lastName: 'Meunier',
    displayName: 'CÉLINE MEUNIER',
    profession: 'Inspectrice Qualité Portuaire',
    bio: 'Contrôle les flux logistiques des camions et la sécurité des quais de Port-Aigue.',
    role: 'citizen',
    wardrobe: 'port_inspector',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-v3-samir-kaci',
    firstName: 'Samir',
    lastName: 'Kaci',
    displayName: 'SAMIR KACI',
    profession: 'Médiateur Transports Nocturnes',
    bio: 'Assure la sérénité dans les stations de tramway et aux abribus de Braise en soirée.',
    role: 'citizen',
    wardrobe: 'civic_mediator',
    homeDistrict: 'braise',
    featured: true,
  },
  {
    id: 'npc-v3-laura-boyer',
    firstName: 'Laura',
    lastName: 'Boyer',
    displayName: 'LAURA BOYER',
    profession: 'Reporter Mobilité Urbaine',
    bio: 'Documente l’évolution du réseau tramway et bus de Blackowl pour la presse locale.',
    role: 'citizen',
    wardrobe: 'journalist',
    homeDistrict: 'braise',
    featured: true,
  },
  {
    id: 'npc-v3-kevin-pichon',
    firstName: 'Kévin',
    lastName: 'Pichon',
    displayName: 'KÉVIN PICHON',
    profession: 'Coach Skate & Street-Workout',
    bio: 'Encadre les jeunes riders près de la station Braise-Sud Skatepark.',
    role: 'citizen',
    wardrobe: 'coach',
    homeDistrict: 'braise',
    featured: true,
  },
  {
    id: 'npc-v3-jeanne-morin',
    firstName: 'Jeanne',
    lastName: 'Morin',
    displayName: 'JEANNE MORIN',
    profession: 'Photographe d’Architecture',
    bio: 'Immortalise les verrières de stations, les façades modernes et la vie quotidienne d’Apex-Chantier.',
    role: 'citizen',
    wardrobe: 'photographer',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
];

export const ALL_CITIZEN_IDENTITIES: readonly NpcIdentity[] = [
  ...CIVIC_PROFESSION_NPCS.filter((n) => n.role === 'citizen'),
  ...TRAM_NETWORK_NPCS.filter((n) => n.role === 'citizen'),
  ...NEW_FEATURED_NPCS_V3.filter((n) => n.role === 'citizen'),
  ...NEW_FEATURED_NPCS_V2.filter((n) => n.role === 'citizen'),
  ...NEW_FEATURED_NPCS.filter((n) => n.role === 'citizen'),
  ...BASE_CITIZENS,
];

export const ALL_ENEMY_IDENTITIES: readonly NpcIdentity[] = [
  ...NEW_FEATURED_ENEMIES,
  ...FACTION_ENEMIES,
];

/**
 * Vendeurs postés au comptoir des commerces et équipements publics.
 * Chaque entrée est rattachée à l'`id` d'un bâtiment visitable ; le PNJ reste
 * à son poste (cf. `guardPost`) et fait face au joueur qui approche.
 */
export const VENDOR_NPCS: readonly (NpcIdentity & { buildingId: string })[] = [
  {
    id: 'vendor-owl-town-hall',
    buildingId: 'owl-town-hall',
    firstName: 'Hélène',
    lastName: 'Vasseur',
    displayName: 'HÉLÈNE VASSEUR',
    profession: 'Agent d’accueil · Mairie',
    bio: 'Accueille les habitants et délivre les primes civiques de BlackWorld.',
    role: 'citizen',
    wardrobe: 'civic_mediator',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'vendor-port-supermarket',
    buildingId: 'port-supermarket',
    firstName: 'Karim',
    lastName: 'Solal',
    displayName: 'KARIM SOLAL',
    profession: 'Caissier · Supermarché BW',
    bio: 'Gère la caisse et le réassort des gondoles du supermarché du port.',
    role: 'citizen',
    wardrobe: 'worker',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'vendor-sylva-library',
    buildingId: 'sylva-library',
    firstName: 'Agathe',
    lastName: 'Rieu',
    displayName: 'AGATHE RIEU',
    profession: 'Bibliothécaire',
    bio: 'Conserve les archives et le codex du quartier de Sylva.',
    role: 'citizen',
    wardrobe: 'bookseller',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'vendor-braise-auto-garage',
    buildingId: 'braise-auto-garage',
    firstName: 'Nadia',
    lastName: 'Ferrand',
    displayName: 'NADIA FERRAND',
    profession: 'Chef d’atelier · Garage',
    bio: 'Répare et renforce les véhicules au garage automobile de Braise.',
    role: 'citizen',
    wardrobe: 'mechanic',
    homeDistrict: 'braise',
    featured: true,
  },
];

/** Sélectionne une identité unique (prénom + nom + métier) non encore attribuée dans la session. */
export function pickNpcIdentity(
  role: NpcRole,
  district: DistrictId,
  usedIds: ReadonlySet<string>,
  seed: number,
  preferBuildingGuard = false
): NpcIdentity {
  let pool: readonly NpcIdentity[];
  if (role === 'citizen') {
    pool = ALL_CITIZEN_IDENTITIES;
  } else if (role === 'defender') {
    pool = preferBuildingGuard
      ? SECURITY_AND_DEFENDER_IDENTITIES.filter((n) => n.buildingGuard)
      : SECURITY_AND_DEFENDER_IDENTITIES;
  } else if (role === 'ally') {
    pool = ALLY_IDENTITIES;
  } else {
    pool = ALL_ENEMY_IDENTITIES;
  }

  // 1. Privilégie d'abord une identité libre du quartier courant (et les nouveaux PNJ vedettes)
  const unused = pool.filter((n) => !usedIds.has(n.id));
  const localFeatured = unused.filter((n) => n.featured && (!n.homeDistrict || n.homeDistrict === district));
  if (localFeatured.length > 0) return localFeatured[Math.abs(seed) % localFeatured.length];

  const anyFeatured = unused.filter((n) => n.featured);
  if (anyFeatured.length > 0 && Math.abs(seed) % 2 === 0) {
    return anyFeatured[Math.abs(seed) % anyFeatured.length];
  }

  const localUnused = unused.filter((n) => n.homeDistrict === district);
  if (localUnused.length > 0) return localUnused[Math.abs(seed) % localUnused.length];
  if (unused.length > 0) return unused[Math.abs(seed) % unused.length];

  // Repli si tous les profils du pool sont simultanément en vie (rare) : variante nommée distincte
  const base = pool[Math.abs(seed) % pool.length];
  const altFirst = ['Sacha', 'Robin', 'Tessa', 'Noémie', 'Quentin', 'Célia', 'Malo', 'Aurore', 'Dorian', 'Estelle'];
  const fn = altFirst[Math.abs(seed) % altFirst.length];
  return {
    ...base,
    id: `${base.id}-${seed}`,
    firstName: fn,
    displayName: `${fn.toUpperCase()} ${base.lastName.toUpperCase()}`,
  };
}
