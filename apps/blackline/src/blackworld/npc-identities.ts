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

/** Les 15 nouveaux PNJ emblématiques (prénom, nom, métier, tenue et routines réalistes). */
export const NEW_FEATURED_NPCS: readonly NpcIdentity[] = [
  {
    id: 'npc-camille-morel',
    firstName: 'Camille',
    lastName: 'Morel',
    displayName: 'CAMILLE MOREL',
    profession: 'Photographe de rue',
    bio: 'Capture les lumières des places et des fontaines de Blackowl.',
    role: 'citizen',
    wardrobe: 'photographer',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-yanis-benali',
    firstName: 'Yanis',
    lastName: 'Benali',
    displayName: 'YANIS BENALI',
    profession: 'Livreur express',
    bio: 'Sillonne les avenues et les commerces à vive allure.',
    role: 'citizen',
    wardrobe: 'courier',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-maelle-laurent',
    firstName: 'Maëlle',
    lastName: 'Laurent',
    displayName: 'MAËLLE LAURENT',
    profession: 'Musicienne de place',
    bio: 'Joue près des parcs, terrasses et ronds-points fleuris.',
    role: 'citizen',
    wardrobe: 'musician',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-bastien-garnier',
    firstName: 'Bastien',
    lastName: 'Garnier',
    displayName: 'BASTIEN GARNIER',
    profession: 'Mécanicien auto',
    bio: 'Répare les berlines, fourgons et motos près des stations-service.',
    role: 'citizen',
    wardrobe: 'mechanic',
    homeDistrict: 'braise',
    featured: true,
  },
  {
    id: 'npc-ines-diallo',
    firstName: 'Inès',
    lastName: 'Diallo',
    displayName: 'INÈS DIALLO',
    profession: 'Journaliste locale',
    bio: 'Enquête sur la vie des quartiers et les incidents de circulation.',
    role: 'citizen',
    wardrobe: 'journalist',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-romain-lefevre',
    firstName: 'Romain',
    lastName: 'Lefèvre',
    displayName: 'ROMAIN LEFÈVRE',
    profession: 'Coach sportif',
    bio: 'Entraîne les habitants autour des terrains de basket, foot et volley.',
    role: 'citizen',
    wardrobe: 'coach',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-chloe-mercier',
    firstName: 'Chloé',
    lastName: 'Mercier',
    displayName: 'CHLOÉ MERCIER',
    profession: 'Fleuriste botaniste',
    bio: 'Entretient les jardins d’îlots, serres et massifs des ronds-points.',
    role: 'citizen',
    wardrobe: 'florist',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-mehdi-khelifi',
    firstName: 'Mehdi',
    lastName: 'Khelifi',
    displayName: 'DR MEHDI KHELIFI',
    profession: 'Médecin urgentiste',
    bio: 'Assure la garde entre la clinique centrale et les pharmacies.',
    role: 'citizen',
    wardrobe: 'medic',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-oceane-duval',
    firstName: 'Océane',
    lastName: 'Duval',
    displayName: 'OCÉANE DUVAL',
    profession: 'Capitaine de port',
    bio: 'Supervise les quais, hangars maritimes et cargos de Port-Aigue.',
    role: 'citizen',
    wardrobe: 'mariner',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-thibault-perrin',
    firstName: 'Thibault',
    lastName: 'Perrin',
    displayName: 'THIBAULT PERRIN',
    profession: 'Architecte urbain',
    bio: 'Conçoit les nouveaux aménagements d’Apex-Chantier et d’Owl.',
    role: 'citizen',
    wardrobe: 'architect',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
  {
    id: 'npc-salome-girard',
    firstName: 'Salomé',
    lastName: 'Girard',
    displayName: 'SALOMÉ GIRARD',
    profession: 'Ingénieure Cryo',
    bio: 'Travaille sur les turbines thermiques et capteurs de Givremur.',
    role: 'citizen',
    wardrobe: 'worker',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'npc-kilian-roux',
    firstName: 'Kilian',
    lastName: 'Roux',
    displayName: 'KILIAN ROUX',
    profession: 'Barista & serveur',
    bio: 'Connaît tous les habitués des cafés et boulangeries d’Owl.',
    role: 'citizen',
    wardrobe: 'barista',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-nadia-mansouri',
    firstName: 'Nadia',
    lastName: 'Mansouri',
    displayName: 'NADIA MANSOURI',
    profession: 'Conservatrice de musée',
    bio: 'Veille sur les archives et sculptures historiques de Blackowl.',
    role: 'citizen',
    wardrobe: 'curator',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-leo-chevalier',
    firstName: 'Léo',
    lastName: 'Chevalier',
    displayName: 'LÉO CHEVALIER',
    profession: 'Projectionniste cinéma',
    bio: 'Gère les séances et le hall du Cinéma Panorama et du Nocturne.',
    role: 'citizen',
    wardrobe: 'barista',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-farid-haddad',
    firstName: 'Farid',
    lastName: 'Haddad',
    displayName: 'AGENT FARID HADDAD',
    profession: 'Chef de sécurité bâtiment',
    bio: 'Coordonne les portiques et vigiles des grands édifices d’Owl.',
    role: 'defender',
    wardrobe: 'building_security',
    homeDistrict: 'owl',
    weaponId: 'pistol',
    featured: true,
    buildingGuard: true,
  },
];

/** 15 nouveaux PNJ complets (identités, métiers réalistes, tenues dédiées et présence sur les 6 quartiers). */
export const NEW_FEATURED_NPCS_V2: readonly NpcIdentity[] = [
  {
    id: 'npc-clara-vasseur',
    firstName: 'Clara',
    lastName: 'Vasseur',
    displayName: 'CLARA VASSEUR',
    profession: 'Boulangère artisanale',
    bio: 'Prépare le pain au levain et les viennoiseries dès l’aube dans le quartier Owl.',
    role: 'citizen',
    wardrobe: 'baker',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-hugo-delmas',
    firstName: 'Hugo',
    lastName: 'Delmas',
    displayName: 'HUGO DELMAS',
    profession: 'Facteur de quartier',
    bio: 'Distribue les courriers et colis recommandés jusque devant la Villa N° 1.',
    role: 'citizen',
    wardrobe: 'postal_worker',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-nora-haddadi',
    firstName: 'Nora',
    lastName: 'Haddadi',
    displayName: 'NORA HADDADI',
    profession: 'Technicienne fibre optique',
    bio: 'Déploie et répare les armoires réseau entre Apex-Chantier et la Tour Owl.',
    role: 'citizen',
    wardrobe: 'fiber_tech',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
  {
    id: 'npc-antoine-marchand',
    firstName: 'Antoine',
    lastName: 'Marchand',
    displayName: 'DR ANTOINE MARCHAND',
    profession: 'Vétérinaire urbain',
    bio: 'Soigne les animaux du quartier Sylva et sensibilise à la faune des parcs.',
    role: 'citizen',
    wardrobe: 'vet',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-elodie-carpentier',
    firstName: 'Élodie',
    lastName: 'Carpentier',
    displayName: 'ME ÉLODIE CARPENTIER',
    profession: 'Avocate d’affaires',
    bio: 'Plaidoiries commerciales et médiations entre les enseignes du centre Owl.',
    role: 'citizen',
    wardrobe: 'lawyer',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-gaspard-lemoine',
    firstName: 'Gaspard',
    lastName: 'Lemoine',
    displayName: 'GASPARD LEMOINE',
    profession: 'Libraire indépendant',
    bio: 'Collectionne les cartes anciennes de Blackowl et conseille les lecteurs.',
    role: 'citizen',
    wardrobe: 'bookseller',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-lea-fontaine',
    firstName: 'Léa',
    lastName: 'Fontaine',
    displayName: 'CAPORAL LÉA FONTAINE',
    profession: 'Sapeur-pompier civique',
    bio: 'Intervient sur les incendies thermiques et sécurise les avenues de Braise.',
    role: 'defender',
    wardrobe: 'firefighter',
    homeDistrict: 'braise',
    weaponId: 'pistol',
    featured: true,
  },
  {
    id: 'npc-nassim-ouahbi',
    firstName: 'Nassim',
    lastName: 'Ouahbi',
    displayName: 'NASSIM OUAHBI',
    profession: 'Chauffeur de taxi',
    bio: 'Connaît chaque raccourci et rond-point entre Port-Aigue et le centre.',
    role: 'citizen',
    wardrobe: 'taxi_driver',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-margaux-deschamps',
    firstName: 'Margaux',
    lastName: 'Deschamps',
    displayName: 'MARGAUX DESCHAMPS',
    profession: 'Paysagiste municipale',
    bio: 'Dessine les massifs fleuris, haies et parcs de cour d’îlot de la métropole.',
    role: 'citizen',
    wardrobe: 'landscaper',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-amelie-guerin',
    firstName: 'Amélie',
    lastName: 'Guérin',
    displayName: 'AMÉLIE GUÉRIN',
    profession: 'Pharmacienne titulaire',
    bio: 'Assure la permanence santé et les kits de premiers secours du centre.',
    role: 'citizen',
    wardrobe: 'pharmacist',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-loic-marchal',
    firstName: 'Loïc',
    lastName: 'Marchal',
    displayName: 'LOÏC MARCHAL',
    profession: 'Horloger restaurateur',
    bio: 'Règle les horloges mécaniques et cadrans publics sous le climat de Givremur.',
    role: 'citizen',
    wardrobe: 'watchmaker',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'npc-yasmine-tazi',
    firstName: 'Yasmine',
    lastName: 'Tazi',
    displayName: 'CHEF YASMINE TAZI',
    profession: 'Cheffe restauratrice',
    bio: 'Cuisine les produits frais des quais dans son bistrot de Port-Aigue.',
    role: 'citizen',
    wardrobe: 'chef',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-teo-blanchard',
    firstName: 'Téo',
    lastName: 'Blanchard',
    displayName: 'TÉO BLANCHARD',
    profession: 'Ingénieur du son',
    bio: 'Enregistre l’acoustique urbaine et règle les scènes musicales d’Owl.',
    role: 'citizen',
    wardrobe: 'sound_engineer',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-benoit-aubert',
    firstName: 'Benoît',
    lastName: 'Aubert',
    displayName: 'BENOÎT AUBERT',
    profession: 'Inspecteur maritime',
    bio: 'Contrôle la sécurité des navires, grues et entrepôts de Port-Aigue.',
    role: 'citizen',
    wardrobe: 'port_inspector',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-pauline-renaud',
    firstName: 'Pauline',
    lastName: 'Renaud',
    displayName: 'SERGENT PAULINE RENAUD',
    profession: 'Médiatrice de sécurité urbaine',
    bio: 'Apaise les tensions de quartier et protège les habitants de Givremur.',
    role: 'defender',
    wardrobe: 'civic_mediator',
    homeDistrict: 'givremur',
    weaponId: 'pistol',
    featured: true,
  },
];

/** Les 5 nouveaux ennemis tactiques nommés aux tenues, armes et comportements distincts. */
export const NEW_FEATURED_ENEMIES: readonly NpcIdentity[] = [
  {
    id: 'enemy-viktor-krol',
    firstName: 'Viktor',
    lastName: 'Krol',
    displayName: 'VIKTOR « ÉTINCELLE » KROL',
    profession: 'Saboteur d’assaut',
    bio: 'Spécialiste des percées rapides et des embuscades urbaines.',
    role: 'enemy',
    wardrobe: 'enemy_saboteur',
    homeDistrict: 'apex_chantier',
    weaponId: 'shotgun',
    armor: 25,
    specialty: 'saboteur',
    featured: true,
  },
  {
    id: 'enemy-elena-novak',
    firstName: 'Elena',
    lastName: 'Novak',
    displayName: 'ELENA « VESPER » NOVAK',
    profession: 'Sniper des Ombres',
    bio: 'Tireuse d’élite discrète opérant à longue distance depuis les couverts.',
    role: 'enemy',
    wardrobe: 'enemy_sniper',
    homeDistrict: 'givremur',
    weaponId: 'dmr',
    armor: 15,
    specialty: 'sniper',
    featured: true,
  },
  {
    id: 'enemy-darius-vance',
    firstName: 'Darius',
    lastName: 'Vance',
    displayName: 'DARIUS « ENCLUME » VANCE',
    profession: 'Exécuteur lourd',
    bio: 'Blindé de la tête aux pieds, encaisse les tirs et avance sous feu nourri.',
    role: 'enemy',
    wardrobe: 'enemy_enforcer',
    homeDistrict: 'owl',
    weaponId: 'ar',
    armor: 60,
    specialty: 'enforcer',
    featured: true,
  },
  {
    id: 'enemy-soren-takahashi',
    firstName: 'Soren',
    lastName: 'Takahashi',
    displayName: 'SOREN « GLITCH » TAKAHASHI',
    profession: 'Pirate cyber-tactique',
    bio: 'Rapide, imprévisible, pirate les fréquences et appelle des renforts.',
    role: 'enemy',
    wardrobe: 'enemy_hacker',
    homeDistrict: 'port_aigue',
    weaponId: 'pdw',
    armor: 20,
    specialty: 'cyber_hacker',
    featured: true,
  },
  {
    id: 'enemy-rico-morales',
    firstName: 'Rico',
    lastName: 'Morales',
    displayName: 'RICO « CENDRE » MORALES',
    profession: 'Pyromane de Braise',
    bio: 'Vétéran des fonderies, presse ses cibles au corps à corps.',
    role: 'enemy',
    wardrobe: 'enemy_pyro',
    homeDistrict: 'braise',
    weaponId: 'carbine',
    armor: 35,
    specialty: 'pyro',
    featured: true,
  },
];

/** Nouveaux PNJ nommés du réseau de bus urbains (chauffeurs en uniforme & voyageurs réguliers). */
export const BUS_NETWORK_NPCS: readonly NpcIdentity[] = [
  {
    id: 'bus-npc-marc-delacroix',
    firstName: 'Marc',
    lastName: 'Delacroix',
    displayName: 'MARC DELACROIX',
    profession: 'Chauffeur Ligne B1',
    bio: 'Assure la liaison Nord-Sud avec ponctualité sur le Grand Boulevard.',
    role: 'citizen',
    wardrobe: 'bus_driver',
    homeDistrict: 'givremur',
  },
  {
    id: 'bus-npc-salome-perrin',
    firstName: 'Salomé',
    lastName: 'Perrin',
    displayName: 'SALOMÉ PERRIN',
    profession: 'Chauffeuse Ligne B2',
    bio: 'Connaît chaque virage entre Sylva, la Villa et les quais de Port-Aigue.',
    role: 'citizen',
    wardrobe: 'bus_driver',
    homeDistrict: 'sylva',
  },
  {
    id: 'bus-npc-romain-lefevre',
    firstName: 'Romain',
    lastName: 'Lefèvre',
    displayName: 'ROMAIN LEFÈVRE',
    profession: 'Étudiant en architecture',
    bio: 'Prend le bus B1 chaque matin pour rejoindre le Front de Mer.',
    role: 'citizen',
    wardrobe: 'bus_commuter',
    homeDistrict: 'owl',
  },
  {
    id: 'bus-npc-nadia-benali',
    firstName: 'Nadia',
    lastName: 'Benali',
    displayName: 'NADIA BENALI',
    profession: 'Infirmière clinique SE',
    bio: 'Voyage entre la Clinique du Front de Mer et Givremur.',
    role: 'citizen',
    wardrobe: 'medic',
    homeDistrict: 'port_aigue',
  },
  {
    id: 'bus-npc-henri-deschamps',
    firstName: 'Henri',
    lastName: 'Deschamps',
    displayName: 'HENRI DESCHAMPS',
    profession: 'Retraité passionné',
    bio: 'Observe la ville depuis son siège favori près de la vitre panoramique.',
    role: 'citizen',
    wardrobe: 'bus_commuter',
    homeDistrict: 'sylva',
  },
  {
    id: 'bus-npc-chloe-garnier',
    firstName: 'Chloé',
    lastName: 'Garnier',
    displayName: 'CHLOÉ GARNIER',
    profession: 'Designer produit',
    bio: 'Enchaîne les correspondances entre la Ligne B2 et le Tramway T1.',
    role: 'citizen',
    wardrobe: 'bus_commuter',
    homeDistrict: 'apex_chantier',
  },
  {
    id: 'bus-npc-karim-haddad',
    firstName: 'Karim',
    lastName: 'Haddad',
    displayName: 'KARIM HADDAD',
    profession: 'Régulateur de gare routière',
    bio: 'Coordonne les départs aux Gares Routières Nord et Sud-Est.',
    role: 'citizen',
    wardrobe: 'bus_driver',
    homeDistrict: 'port_aigue',
  },
  {
    id: 'bus-npc-clara-roussel',
    firstName: 'Clara',
    lastName: 'Roussel',
    displayName: 'CLARA ROUSSEL',
    profession: 'Violoncelliste',
    bio: 'Traverse Blackowl en bus B2 pour ses répétitions de fin d’après-midi.',
    role: 'citizen',
    wardrobe: 'musician',
    homeDistrict: 'braise',
  },
];

/** Nouveaux PNJ nommés du réseau Tramway (wattmen, contrôleurs, conducteurs fret & usagers). */
export const TRAM_NETWORK_NPCS: readonly NpcIdentity[] = [
  {
    id: 'tram-npc-yannick-leroux',
    firstName: 'Yannick',
    lastName: 'Leroux',
    displayName: 'YANNICK LEROUX',
    profession: 'Wattman Ligne T1',
    bio: 'Pilote les rames articulées entre Givremur Nord et Port-Aigue Sud.',
    role: 'citizen',
    wardrobe: 'tram_driver',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'tram-npc-corinne-vidal',
    firstName: 'Corinne',
    lastName: 'Vidal',
    displayName: 'CORINNE VIDAL',
    profession: 'Wattman Ligne T2',
    bio: 'Maîtrise les courbes serrées du tronc commun Owl-Central à la seconde près.',
    role: 'citizen',
    wardrobe: 'tram_driver',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'tram-npc-kamel-mansouri',
    firstName: 'Kamel',
    lastName: 'Mansouri',
    displayName: 'KAMEL MANSOURI',
    profession: 'Régulateur Tramway',
    bio: 'Supervise l’espacement des rames T1/T2 et la priorité aux carrefours R24.',
    role: 'citizen',
    wardrobe: 'tram_controller',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'tram-npc-sabine-mercier',
    firstName: 'Sabine',
    lastName: 'Mercier',
    displayName: 'SABINE MERCIER',
    profession: 'Contrôleuse Blackowl Transit',
    bio: 'Assiste les voyageurs aux correspondances Tram/Bus sur les quais centraux.',
    role: 'citizen',
    wardrobe: 'tram_controller',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'tram-npc-gilles-carpentier',
    firstName: 'Gilles',
    lastName: 'Carpentier',
    displayName: 'GILLES CARPENTIER',
    profession: 'Chauffeur Poids Lourd BlackFreight',
    bio: 'Relie l’entrepôt portuaire aux zones logistiques sur semi-remorque.',
    role: 'citizen',
    wardrobe: 'freight_driver',
    homeDistrict: 'braise',
    featured: true,
  },
  {
    id: 'tram-npc-aurelie-blanchard',
    firstName: 'Aurélie',
    lastName: 'Blanchard',
    displayName: 'AURÉLIE BLANCHARD',
    profession: 'Conductrice Convoi Logistique',
    bio: 'Achemine les colis urgents à travers Apex-Chantier en camion porteur.',
    role: 'citizen',
    wardrobe: 'freight_driver',
    homeDistrict: 'apex_chantier',
    featured: true,
  },
  {
    id: 'tram-npc-sebastien-gauthier',
    firstName: 'Sébastien',
    lastName: 'Gauthier',
    displayName: 'SÉBASTIEN GAUTHIER',
    profession: 'Technicien Caténaire & Voie',
    bio: 'Vérifie la tension des lignes aériennes 750V DC et l’aiguillage des jonctions.',
    role: 'citizen',
    wardrobe: 'worker',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'tram-npc-faustine-duval',
    firstName: 'Faustine',
    lastName: 'Duval',
    displayName: 'FAUSTINE DUVAL',
    profession: 'Usagère Tram T1',
    bio: 'Emprunte le tramway chaque matin avec son carnet de croquis vers Sylva.',
    role: 'citizen',
    wardrobe: 'bus_commuter',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'tram-npc-hector-boulanger',
    firstName: 'Hector',
    lastName: 'Boulanger',
    displayName: 'HECTOR BOULANGER',
    profession: 'Médiateur de Quai',
    bio: 'Veille au calme et à l’embarquement fluide aux stations très fréquentées.',
    role: 'citizen',
    wardrobe: 'civic_mediator',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'tram-npc-florian-picard',
    firstName: 'Florian',
    lastName: 'Picard',
    displayName: 'FLORIAN PICARD',
    profession: 'Dispatcher Gare Routière',
    bio: 'Synchronise les départs combinés Tramway, Bus et Navettes fret.',
    role: 'citizen',
    wardrobe: 'tram_controller',
    homeDistrict: 'port_aigue',
    featured: true,
  },
];

/** Ennemis nommés patrouillant aux abords des arrêts de bus sensibles (n'attaquent jamais un bus piloté). */
export const BUS_LINE_ENEMIES: readonly NpcIdentity[] = [
  {
    id: 'bus-enemy-boris-kane',
    firstName: 'Boris',
    lastName: 'Kane',
    displayName: 'BORIS « PÉAGE » KANE',
    profession: 'Racketteur d’arrêt',
    bio: 'Guette les carrefours périphériques mais recule devant un bus en service.',
    role: 'enemy',
    wardrobe: 'faction_braise',
    homeDistrict: 'braise',
    weaponId: 'smg',
    armor: 15,
  },
  {
    id: 'bus-enemy-tessa-voss',
    firstName: 'Tessa',
    lastName: 'Voss',
    displayName: 'TESSA « RIVIERA » VOSS',
    profession: 'Guetteuse de la Corniche',
    bio: 'Surveille les docks et la corniche Est autour des arrêts B1.',
    role: 'enemy',
    wardrobe: 'faction_port',
    homeDistrict: 'port_aigue',
    weaponId: 'carbine',
    armor: 18,
  },
  {
    id: 'bus-enemy-milo-krav',
    firstName: 'Milo',
    lastName: 'Krav',
    displayName: 'MILO « VERGLAS » KRAV',
    profession: 'Éclaireur du Nord',
    bio: 'Patrouille sur les axes Nord de Givremur et des Hauts-Bois.',
    role: 'enemy',
    wardrobe: 'faction_givremur',
    homeDistrict: 'givremur',
    weaponId: 'pdw',
    armor: 16,
  },
];

/** Citoyens historiques enrichis d'un nom complet, métier et bio unique. */
const BASE_CITIZENS: readonly NpcIdentity[] = [
  ['Claire', 'Vidal', 'Libraire', 'casual', 'owl'],
  ['Lucas', 'Benoît', 'Développeur indépendant', 'executive', 'apex_chantier'],
  ['Nina', 'Fabre', 'Graphiste', 'casual', 'owl'],
  ['Théo', 'Marchand', 'Étudiant en urbanisme', 'casual', 'owl'],
  ['Léa', 'Fontaine', 'Boulangère', 'artisan', 'owl'],
  ['Hugo', 'Lambert', 'Charpentier', 'worker', 'sylva'],
  ['Noah', 'Rivière', 'Pâtissier', 'artisan', 'owl'],
  ['Enzo', 'Martini', 'Coursier vélo', 'courier', 'owl'],
  ['Manon', 'Dupont', 'Pharmacienne', 'medic', 'owl'],
  ['Jules', 'Caron', 'Comptable', 'executive', 'owl'],
  ['Adam', 'Bouchard', 'Conducteur de bus', 'bus_driver', 'port_aigue'],
  ['Zoé', 'Gauthier', 'Peintre muraliste', 'casual', 'sylva'],
  ['Liam', 'Tessier', 'Électricien', 'worker', 'apex_chantier'],
  ['Lola', 'Blanchard', 'Serveuse de terrasse', 'barista', 'port_aigue'],
  ['Arthur', 'Renard', 'Horloger', 'artisan', 'owl'],
  ['Eva', 'Clément', 'Biologiste', 'medic', 'sylva'],
  ['Gabriel', 'Moreau', 'Banquier conseil', 'executive', 'owl'],
  ['Sara', 'Kone', 'Styliste mode', 'curator', 'owl'],
  ['Milo', 'Delmas', 'Skateur local', 'coach', 'owl'],
  ['Jade', 'Guérin', 'Guide touristique', 'casual', 'port_aigue'],
  ['Nathan', 'Poulain', 'Soudeur', 'worker', 'braise'],
  ['Ambre', 'Colin', 'Infirmière', 'medic', 'givremur'],
  ['Louis', 'Barbe', 'Chef cuisinier', 'artisan', 'owl'],
  ['Elena', 'Rossi', 'Photographe d’architecture', 'photographer', 'givremur'],
  ['Tom', 'Picard', 'Technicien fibre', 'mechanic', 'apex_chantier'],
  ['Pauline', 'Serrano', 'Avocate', 'executive', 'owl'],
  ['Mathis', 'Vasseur', 'Jardinier municipal', 'florist', 'sylva'],
  ['Clara', 'Boyer', 'Musicienne violoniste', 'musician', 'owl'],
  ['Raphaël', 'Mendes', 'Docker portuaire', 'mariner', 'port_aigue'],
  ['Margaux', 'Lemoine', 'Réceptionniste d’hôtel', 'executive', 'givremur'],
].map(([firstName, lastName, profession, wardrobe, homeDistrict]) => ({
  id: `cit-${firstName.toLowerCase()}-${lastName.toLowerCase()}`,
  firstName,
  lastName,
  displayName: `${firstName} ${lastName}`.toUpperCase(),
  profession,
  bio: `Habitant de Blackowl · ${profession}.`,
  role: 'citizen' as const,
  wardrobe: wardrobe as NpcWardrobeArchetype,
  homeDistrict: homeDistrict as DistrictId,
}));

/** Nouveaux PNJ métiers de proximité : policiers municipaux, facteurs, vendeurs ambulants & gardes nature. */
export const CIVIC_PROFESSION_NPCS: readonly NpcIdentity[] = [
  {
    id: 'npc-lucas-moreau-police',
    firstName: 'Lucas',
    lastName: 'Moreau',
    displayName: 'BRIGADIER LUCAS MOREAU',
    profession: 'Policier municipal',
    bio: 'Patrouille sur les boulevards d’Owl et assure la tranquillité autour des places.',
    role: 'defender',
    wardrobe: 'police_officer',
    homeDistrict: 'owl',
    weaponId: 'pistol',
    featured: true,
  },
  {
    id: 'npc-samira-kaci-police',
    firstName: 'Samira',
    lastName: 'Kaci',
    displayName: 'AGENTE SAMIRA KACI',
    profession: 'Policière de secteur',
    bio: 'Veille sur les quais de Port-Aigue et régule les abords du centre commercial.',
    role: 'defender',
    wardrobe: 'police_officer',
    homeDistrict: 'port_aigue',
    weaponId: 'pistol',
    featured: true,
  },
  {
    id: 'npc-thomas-lefort-police',
    firstName: 'Thomas',
    lastName: 'Lefort',
    displayName: 'OFFICIER THOMAS LEFORT',
    profession: 'Policier patrouilleur',
    bio: 'Sécurise les avenues de Braise et intervient dès qu’un citoyen est menacé.',
    role: 'defender',
    wardrobe: 'police_officer',
    homeDistrict: 'braise',
    weaponId: 'pistol',
    featured: true,
  },
  {
    id: 'npc-pauline-renard-poste',
    firstName: 'Pauline',
    lastName: 'Renard',
    displayName: 'PAULINE RENARD',
    profession: 'Factrice de tournée',
    bio: 'Relie chaque matin les boîtes aux lettres de Sylva et des allées résidentielles.',
    role: 'citizen',
    wardrobe: 'postal_worker',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-bilal-mansour-poste',
    firstName: 'Bilal',
    lastName: 'Mansour',
    displayName: 'BILAL MANSOUR',
    profession: 'Facteur express',
    bio: 'Achemine les plis urgents et recommandés entre Givremur et la Tour Owl.',
    role: 'citizen',
    wardrobe: 'postal_worker',
    homeDistrict: 'givremur',
    featured: true,
  },
  {
    id: 'npc-julien-fabre-poste',
    firstName: 'Julien',
    lastName: 'Fabre',
    displayName: 'JULIEN FABRE',
    profession: 'Facteur portuaire',
    bio: 'Distribue les manifestes et courriers aux commerces de Port-Aigue.',
    role: 'citizen',
    wardrobe: 'postal_worker',
    homeDistrict: 'port_aigue',
    featured: true,
  },
  {
    id: 'npc-farah-bennani-vendor',
    firstName: 'Farah',
    lastName: 'Bennani',
    displayName: 'FARAH BENNANI',
    profession: 'Vendeuse de rue · Crêpes & Café',
    bio: 'Tient son étal mobile près des places d’Owl et renseigne volontiers les passants.',
    role: 'citizen',
    wardrobe: 'street_vendor',
    homeDistrict: 'owl',
    featured: true,
  },
  {
    id: 'npc-matteo-rossi-vendor',
    firstName: 'Mattéo',
    lastName: 'Rossi',
    displayName: 'MATTÉO ROSSI',
    profession: 'Marchand primeur',
    bio: 'Propose fruits frais et spécialités locales entre Sylva et les boulevards centraux.',
    role: 'citizen',
    wardrobe: 'market_seller',
    homeDistrict: 'sylva',
    featured: true,
  },
  {
    id: 'npc-zoe-delcourt-vendor',
    firstName: 'Zoé',
    lastName: 'Delcourt',
    displayName: 'ZOÉ DELCOURT',
    profession: 'Vendeuse de glaces & souvenirs',
    bio: 'Anime la promenade du Lac Boréal et les abords du Bio-Zoo Sud.',
    role: 'citizen',
    wardrobe: 'street_vendor',
    homeDistrict: 'lac_nord',
    featured: true,
  },
  {
    id: 'npc-arthur-blanchard-ranger',
    firstName: 'Arthur',
    lastName: 'Blanchard',
    displayName: 'ARTHUR BLANCHARD',
    profession: 'Garde forestier & nature',
    bio: 'Veille sur les sentiers de la Forêt Est, les animaux du Bio-Zoo et les berges du lac.',
    role: 'citizen',
    wardrobe: 'park_ranger',
    homeDistrict: 'foret_est',
    featured: true,
  },
];

/** Agents de sécurité de bâtiments & défenseurs civiques nommés (prénom + nom + rôle). */
export const SECURITY_AND_DEFENDER_IDENTITIES: readonly NpcIdentity[] = [
  ...CIVIC_PROFESSION_NPCS.filter((n) => n.role === 'defender'),
  NEW_FEATURED_NPCS.find((n) => n.id === 'npc-farid-haddad')!,
  ...NEW_FEATURED_NPCS_V2.filter((n) => n.role === 'defender'),
  ...[
    ['Sonia', 'Belkacem', 'Agent de sécurité', 'building_security', 'owl', true],
    ['Karim', 'Ouali', 'Agent de sécurité', 'building_security', 'owl', true],
    ['Vincent', 'Delacroix', 'Agent de sécurité', 'building_security', 'owl', true],
    ['Amina', 'Traoré', 'Agent de sécurité', 'building_security', 'apex_chantier', true],
    ['Damien', 'Roche', 'Agent de sécurité', 'building_security', 'givremur', true],
    ['Claire-Lise', 'Blanc', 'Agent de sécurité', 'building_security', 'port_aigue', true],
    ['Moussa', 'Diop', 'Agent de sécurité', 'building_security', 'braise', true],
    ['Kevin', 'Leroy', 'Garde civique', 'civic_guard', 'owl', false],
    ['Sora', 'Tanaka', 'Garde civique', 'civic_guard', 'owl', false],
    ['Noé', 'Chevallier', 'Secouriste urbain', 'rescue_agent', 'sylva', false],
    ['Maya', 'Benítez', 'Vigile de quartier', 'civic_guard', 'port_aigue', false],
    ['Axel', 'Dupuis', 'Secouriste urbain', 'rescue_agent', 'braise', false],
    ['Elsa', 'Carpentier', 'Garde civique', 'civic_guard', 'givremur', false],
    ['Samir', 'Ziani', 'Vigile de quartier', 'civic_guard', 'apex_chantier', false],
    ['Cléa', 'Benoist', 'Garde civique', 'civic_guard', 'owl', false],
  ].map(([firstName, lastName, profession, wardrobe, homeDistrict, buildingGuard]) => ({
    id: `sec-${(firstName as string).toLowerCase()}-${(lastName as string).toLowerCase()}`,
    firstName: firstName as string,
    lastName: lastName as string,
    displayName: `${buildingGuard ? 'AGENT' : wardrobe === 'rescue_agent' ? 'SECOURISTE' : 'GARDE'} ${(firstName as string).toUpperCase()} ${(lastName as string).toUpperCase()}`,
    profession: profession as string,
    bio: `${profession as string} veille sur la sécurité des habitants.`,
    role: 'defender' as const,
    wardrobe: wardrobe as NpcWardrobeArchetype,
    homeDistrict: homeDistrict as DistrictId,
    weaponId: 'pistol',
    buildingGuard: buildingGuard as boolean,
  })),
];

/** Escouade Sentinelle OWL (alliés nommés avec prénom + indicatif). */
export const ALLY_IDENTITIES: readonly NpcIdentity[] = [
  ['Marc', 'Verne', 'OWL-01 ATLAS'],
  ['Sarah', 'Kowalski', 'OWL-02 NOVA'],
  ['Youssef', 'Alami', 'OWL-03 ECHO'],
  ['Julien', 'Sorel', 'OWL-04 ORION'],
  ['Léonie', 'Vidal', 'OWL-05 RAVEN'],
  ['Nora', 'Lindqvist', 'OWL-06 LYRA'],
  ['Matteo', 'Conti', 'OWL-07 VEGA'],
  ['Aïcha', 'Ndiaye', 'OWL-08 PULSE'],
].map(([firstName, lastName, callsign]) => ({
  id: `ally-${firstName.toLowerCase()}`,
  firstName,
  lastName,
  displayName: `${callsign} (${firstName.toUpperCase()})`,
  profession: 'Sentinelle OWL',
  bio: `Opérateur Sentinelle ${firstName} ${lastName}, protection métropolitaine.`,
  role: 'ally' as const,
  wardrobe: 'ally_unit' as const,
  homeDistrict: 'owl' as const,
  weaponId: 'ar',
}));

/** Ennemis nommés par quartier (en plus des 5 nouveaux ennemis vedettes). */
const FACTION_ENEMIES: readonly NpcIdentity[] = [
  ['Alexei', 'Volkov', 'Infiltré Nocturne', 'faction_owl', 'owl', 'smg'],
  ['Yara', 'Kaddour', 'Éclaireuse Ombre', 'faction_owl', 'owl', 'carbine'],
  ['Benoît', 'Ronce', 'Rôdeur Sylva', 'faction_sylva', 'sylva', 'carbine'],
  ['Klara', 'Bauer', 'Traqueuse Verte', 'faction_sylva', 'sylva', 'dmr'],
  ['Luka', 'Horvat', 'Guetteur Canopée', 'faction_sylva', 'sylva', 'smg'],
  ['Marek', 'Zima', 'Agent Cryo', 'faction_givremur', 'givremur', 'ar'],
  ['Freya', 'Holm', 'Brise-Glace', 'faction_givremur', 'givremur', 'shotgun'],
  ['Nikolai', 'Orlov', 'Tireur Boréal', 'faction_givremur', 'givremur', 'dmr'],
  ['Tarik', 'Mansour', 'Mercenaire Apex', 'faction_apex', 'apex_chantier', 'ar'],
  ['Zane', 'Keller', 'Briseur Néon', 'faction_apex', 'apex_chantier', 'pdw'],
  ['Céline', 'Dumont', 'Commando Acier', 'faction_apex', 'apex_chantier', 'burst'],
  ['Mateo', 'Silva', 'Corsaire Aigue', 'faction_port', 'port_aigue', 'smg'],
  ['Driss', 'Chakir', 'Pillard des Docks', 'faction_port', 'port_aigue', 'shotgun'],
  ['Ronan', 'Kervec', 'Fusilier Marin', 'faction_port', 'port_aigue', 'ar'],
  ['Vasco', 'Ferreira', 'Écumeur Braise', 'faction_braise', 'braise', 'ar'],
  ['Nadia', 'Ozer', 'Assaut Thermique', 'faction_braise', 'braise', 'burst'],
  ['Kosta', 'Petrov', 'Brute Vulcain', 'faction_braise', 'braise', 'shotgun'],
].map(([firstName, lastName, profession, wardrobe, homeDistrict, weaponId]) => ({
  id: `enm-${firstName.toLowerCase()}-${lastName.toLowerCase()}`,
  firstName,
  lastName,
  displayName: `${firstName.toUpperCase()} ${lastName.toUpperCase()}`,
  profession,
  bio: `${profession} — faction hostile active dans ${homeDistrict}.`,
  role: 'enemy' as const,
  wardrobe: wardrobe as NpcWardrobeArchetype,
  homeDistrict: homeDistrict as DistrictId,
  weaponId,
}));

/** 20 nouveaux PNJ urbains dans l'espace public de Blackowl (transports, voirie, places, commerces & services). */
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
