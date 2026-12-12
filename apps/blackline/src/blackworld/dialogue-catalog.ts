/**
 * Catalogue des discussions citoyennes à DOUBLE CHOIX ([1] / [2]) pour les 6 quartiers
 * de Blackowl. Chaque choix entraîne une réponse dédiée et un effet réel en jeu
 * (réputation, récompense BW/XP, recrutement d'un citoyen défenseur, déclenchement
 * d'un évènement de fusillade ou ravitaillement).
 */

import type { DistrictId } from '../types.ts';

export type DialogueEffect =
  | 'none'
  | 'recruit_defender'
  | 'trigger_event'
  | 'heal_ammo'
  | 'mark_shop';

export interface DialogueChoice {
  label: string;
  reply: string;
  reputationDelta: number;
  bwReward: number;
  xpReward: number;
  effect: DialogueEffect;
}

export interface DialogueScript {
  id: string;
  district: DistrictId | 'any';
  roleHint: 'citizen' | 'defender' | 'any';
  speakerTitle: string;
  greeting: string;
  choices: [DialogueChoice, DialogueChoice];
}

export const DIALOGUE_SCRIPTS: readonly DialogueScript[] = [
  // ── OWL (Centre) ──
  {
    id: 'owl-merchant-alert',
    district: 'owl',
    roleHint: 'citizen',
    speakerTitle: 'Commerçant de la Place Owl',
    greeting:
      'Des éclaireurs hostiles tournent près de la Boutique BW depuis ce matin. Les clients n’osent plus sortir !',
    choices: [
      {
        label: 'Je sécurise l’avenue tout de suite. Restez à couvert.',
        reply: 'Merci ! Je marque leur dernière position sur votre radar. Prenez ces BW pour l’effort.',
        reputationDelta: 12,
        bwReward: 35,
        xpReward: 90,
        effect: 'trigger_event',
      },
      {
        label: 'Montrez-moi où est la boutique, je vais vérifier vos réserves.',
        reply: 'Juste sur la place centrale ! Passez au comptoir quand vous voulez équiper un nouveau skin.',
        reputationDelta: 6,
        bwReward: 20,
        xpReward: 60,
        effect: 'mark_shop',
      },
    ],
  },
  {
    id: 'owl-cinema-usher',
    district: 'owl',
    roleHint: 'citizen',
    speakerTitle: 'Projectionniste du Nocturne',
    greeting:
      'La séance de ce soir au Cinéma Le Nocturne a été interrompue par des tirs sur le boulevard. Vous veillez sur le secteur ?',
    choices: [
      {
        label: 'Comptez sur moi : Blackowl reste debout.',
        reply: 'Ça fait du bien à entendre. Tenez, une petite trousse et quelques munitions oubliées en cabine.',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 75,
        effect: 'heal_ammo',
      },
      {
        label: 'Fermez les portes du hall jusqu’au retour au calme.',
        reply: 'Bien reçu, je mets les spectateurs à l’abri dans la grande salle.',
        reputationDelta: 8,
        bwReward: 20,
        xpReward: 65,
        effect: 'none',
      },
    ],
  },
  {
    id: 'owl-militia-patrol',
    district: 'owl',
    roleHint: 'defender',
    speakerTitle: 'Milicien d’Owl',
    greeting:
      'Salut opérateur ! Notre escouade citoyenne patrouille autour de la Tour Owl. Besoin d’un binôme pour vous couvrir ?',
    choices: [
      {
        label: 'Viens avec moi, on couvre le secteur ensemble !',
        reply: 'Compris ! Je reste sur vos talons et j’ouvre le feu sur tout hostile qui vous menace.',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 80,
        effect: 'recruit_defender',
      },
      {
        label: 'Garde la place centrale et protège les civils ici.',
        reply: 'Reçu ! Personne ne passera la place Owl tant que je tiens la ligne.',
        reputationDelta: 8,
        bwReward: 30,
        xpReward: 70,
        effect: 'none',
      },
    ],
  },
  {
    id: 'owl-chef-bistrot',
    district: 'owl',
    roleHint: 'citizen',
    speakerTitle: 'Chef du Restaurant L’Envol',
    greeting:
      'Vous avez l’air d’avoir couru à travers toute la ville ! Un café chaud et un bandage rapide avant de repartir ?',
    choices: [
      {
        label: 'Avec plaisir, j’ai besoin de reprendre des forces.',
        reply: 'Et voilà ! Santé restaurée et chargeurs complétés. Bonne chasse dans Blackowl !',
        reputationDelta: 8,
        bwReward: 20,
        xpReward: 60,
        effect: 'heal_ammo',
      },
      {
        label: 'Gardez vos provisions pour les habitants, je tiens le coup.',
        reply: 'Quel sens du devoir… Tenez au moins cette prime de la guilde des commerçants.',
        reputationDelta: 14,
        bwReward: 40,
        xpReward: 95,
        effect: 'none',
      },
    ],
  },

  // ── SYLVA (Quartier Végétal) ──
  {
    id: 'sylva-botanist',
    district: 'sylva',
    roleHint: 'citizen',
    speakerTitle: 'Botaniste de la Grande Serre',
    greeting:
      'Les Rôdeurs de la Canopée se cachent dans les bosquets près de la Grande Serre. Ils pillent nos équipements !',
    choices: [
      {
        label: 'Je vais débusquer leur groupe dans Sylva.',
        reply: 'Faites attention aux arbres denses ! Je lance une balise d’alerte sur votre carte.',
        reputationDelta: 12,
        bwReward: 35,
        xpReward: 95,
        effect: 'trigger_event',
      },
      {
        label: 'J’ai besoin d’un soin végétal avant d’entrer dans la forêt.',
        reply: 'Prenez cet onguent médical et ces chargeurs récupérés dans le pavillon.',
        reputationDelta: 7,
        bwReward: 20,
        xpReward: 70,
        effect: 'heal_ammo',
      },
    ],
  },
  {
    id: 'sylva-ranger',
    district: 'sylva',
    roleHint: 'defender',
    speakerTitle: 'Garde Forestier de Sylva',
    greeting:
      'Je connais chaque sentier de ce quartier végétal. Si une fusillade éclate sous la canopée, je peux couvrir vos flancs.',
    choices: [
      {
        label: 'Rejoins mon escouade pour sécuriser Sylva.',
        reply: 'Arme vérifiée ! Je vous suis à travers les clairières.',
        reputationDelta: 10,
        bwReward: 30,
        xpReward: 85,
        effect: 'recruit_defender',
      },
      {
        label: 'Reste en observation près de la serre et signale-moi tout mouvement.',
        reply: 'Entendu, je surveille les lisières depuis le pavillon.',
        reputationDelta: 8,
        bwReward: 25,
        xpReward: 75,
        effect: 'none',
      },
    ],
  },

  // ── GIVREMUR (Quartier Glacé) ──
  {
    id: 'cryo-scientist',
    district: 'givremur',
    roleHint: 'citizen',
    speakerTitle: 'Ingénieure de la Station Cryo',
    greeting:
      'Le Syndicat Cryo tente de prendre le contrôle des cuves thermiques de Givremur. Le blizzard complique la visibilité !',
    choices: [
      {
        label: 'Déclenchez l’alerte : je repousse le Syndicat.',
        reply: 'Signal envoyé ! Éliminez les unités qui approchent de la station.',
        reputationDelta: 13,
        bwReward: 40,
        xpReward: 105,
        effect: 'trigger_event',
      },
      {
        label: 'Donnez-moi un kit thermique, je continue ma reconnaissance.',
        reply: 'Voici un kit de soins complet et des munitions antigel. Restez vigilant.',
        reputationDelta: 7,
        bwReward: 25,
        xpReward: 75,
        effect: 'heal_ammo',
      },
    ],
  },
  {
    id: 'cryo-guard',
    district: 'givremur',
    roleHint: 'defender',
    speakerTitle: 'Vigile Boréal',
    greeting:
      'Ce froid glace jusqu’aux culasses, mais on ne cédera pas Givremur. On patrouille ensemble vers les bureaux Boréalis ?',
    choices: [
      {
        label: 'En avant, couvre mon côté gauche.',
        reply: 'Avec vous ! S’ils ouvrent le feu sur la glace, ils vont le regretter.',
        reputationDelta: 11,
        bwReward: 30,
        xpReward: 85,
        effect: 'recruit_defender',
      },
      {
        label: 'Tiens le Refuge du Glacier, je m’occupe des rues.',
        reply: 'Parfait, les habitants du refuge sont en sécurité.',
        reputationDelta: 8,
        bwReward: 25,
        xpReward: 75,
        effect: 'none',
      },
    ],
  },

  // ── APEX-CHANTIER (Chantier & Cyber-Bureaux) ──
  {
    id: 'apex-foreman',
    district: 'apex_chantier',
    roleHint: 'citizen',
    speakerTitle: 'Chef de Chantier de la Tour Apex',
    greeting:
      'Des mercenaires ont envahi les étages en construction de la Tour Apex ! Mes ouvriers ont dû évacuer les échafaudages.',
    choices: [
      {
        label: 'Je monte nettoyer le chantier étage par étage.',
        reply: 'Attention aux angles ouverts ! Je verse cette prime BW de l’entreprise dès maintenant.',
        reputationDelta: 13,
        bwReward: 40,
        xpReward: 105,
        effect: 'trigger_event',
      },
      {
        label: 'Vérifiez que tous les ouvriers sont sortis des bureaux Nexus.',
        reply: 'On fait l’appel au Bistrot des Bâtisseurs. Merci pour votre calme !',
        reputationDelta: 9,
        bwReward: 25,
        xpReward: 80,
        effect: 'none',
      },
    ],
  },
  {
    id: 'apex-analyst',
    district: 'apex_chantier',
    roleHint: 'defender',
    speakerTitle: 'Agent de Sécurité Cyber-Nexus',
    greeting:
      'Nos capteurs néon détectent des mercenaires armés entre le Cinéma Holo-Plex et les chantiers. Je peux vous escorter.',
    choices: [
      {
        label: 'Suis-moi, ton appui feu sera précieux ici.',
        reply: 'Canal radio relié ! Je couvre vos arrières.',
        reputationDelta: 10,
        bwReward: 30,
        xpReward: 90,
        effect: 'recruit_defender',
      },
      {
        label: 'Partage plutôt ton stock médical et tes chargeurs.',
        reply: 'Tenez, tout est rechargé à bloc. Bonne opération dans Apex !',
        reputationDelta: 7,
        bwReward: 20,
        xpReward: 70,
        effect: 'heal_ammo',
      },
    ],
  },

  // ── PORT-AIGUE (Portuaire / Aquatique) ──
  {
    id: 'port-docker',
    district: 'port_aigue',
    roleHint: 'citizen',
    speakerTitle: 'Docker de Port-Aigue',
    greeting:
      'Les Corsaires d’Aigue interceptent les conteneurs devant le Hangar Maritime 01. Le port entier est bloqué !',
    choices: [
      {
        label: 'Je fonce libérer les quais et les hangars.',
        reply: 'Les dockers vous applaudissent ! Je signale leur position sur votre radar.',
        reputationDelta: 12,
        bwReward: 35,
        xpReward: 95,
        effect: 'trigger_event',
      },
      {
        label: 'Où se trouve la boutique des docks ? Je dois m’équiper d’abord.',
        reply: 'Juste avant le Restaurant Le Phare, enseigne bleu cyan !',
        reputationDelta: 7,
        bwReward: 20,
        xpReward: 65,
        effect: 'mark_shop',
      },
    ],
  },
  {
    id: 'port-coastguard',
    district: 'port_aigue',
    roleHint: 'defender',
    speakerTitle: 'Garde-Côte d’Aigue',
    greeting:
      'La mer est calme aujourd’hui, mais les docks chauffent. On patrouille ensemble le long du bassin ?',
    choices: [
      {
        label: 'Oui, viens couvrir les quais avec moi.',
        reply: 'Paré ! On ne laissera aucun corsaire tenir Port-Aigue.',
        reputationDelta: 10,
        bwReward: 30,
        xpReward: 85,
        effect: 'recruit_defender',
      },
      {
        label: 'Protège les clients du Restaurant Le Phare.',
        reply: 'Compris, j’assure le périmètre autour du phare.',
        reputationDelta: 8,
        bwReward: 25,
        xpReward: 75,
        effect: 'none',
      },
    ],
  },

  // ── BRAISE (Quartier En Feu) ──
  {
    id: 'braise-survivor',
    district: 'braise',
    roleHint: 'citizen',
    speakerTitle: 'Technicien de la Forge Vulcain',
    greeting:
      'Ici les Écumeurs de Braise tirent presque à vue près des fissures de magma. Vous osez vraiment rester dans le secteur ?',
    choices: [
      {
        label: 'J’y reste jusqu’à ce que la Forge soit dégagée.',
        reply: 'Impressionnant… Voici les coordonnées de leur chef de groupe et une prime de soutien.',
        reputationDelta: 14,
        bwReward: 45,
        xpReward: 115,
        effect: 'trigger_event',
      },
      {
        label: 'Aide-moi à refaire mes soins et munitions avant d’avancer.',
        reply: 'Prenez tout ce qu’il reste au poste d’urgence. Ne marchez pas dans les braises !',
        reputationDelta: 8,
        bwReward: 25,
        xpReward: 80,
        effect: 'heal_ammo',
      },
    ],
  },
  {
    id: 'braise-firewarden',
    district: 'braise',
    roleHint: 'defender',
    speakerTitle: 'Sentinelle Ignis',
    greeting:
      'Les flammes montent et les hostiles affluent autour du Chantier Sinistré. Vous voulez un allié équipé pour la chaleur ?',
    choices: [
      {
        label: 'Carrément, forme un binôme avec moi !',
        reply: 'Arme parée ! On va traverser Braise ensemble.',
        reputationDelta: 12,
        bwReward: 35,
        xpReward: 95,
        effect: 'recruit_defender',
      },
      {
        label: 'Sécurise l’Armurerie de la Forge, je prends la pointe.',
        reply: 'Bien reçu, l’armurerie reste ouverte pour vous.',
        reputationDelta: 9,
        bwReward: 30,
        xpReward: 85,
        effect: 'none',
      },
    ],
  },

  // ── NOUVEAUX COMMERCES & LIEUX BLACKOWL 2.1 ──
  {
    id: 'owl-baker',
    district: 'owl',
    roleHint: 'citizen',
    speakerTitle: 'Boulanger de L’Épi d’Or',
    greeting:
      'Les croissants tout chauds viennent de sortir du four ! Entre deux patrouilles dans Owl, un remontant vous ferait du bien ?',
    choices: [
      {
        label: 'Volontiers ! Je prends des forces avant de repartir.',
        reply: 'Servez-vous ! Santé et endurance au top, plus quelques BW de pourboire pour votre protection.',
        reputationDelta: 9,
        bwReward: 25,
        xpReward: 70,
        effect: 'heal_ammo',
      },
      {
        label: 'Gardez la fournée pour les habitants de la place.',
        reply: 'Vous avez le cœur sur la main ! Tout le quartier vous salue.',
        reputationDelta: 15,
        bwReward: 40,
        xpReward: 95,
        effect: 'none',
      },
    ],
  },
  {
    id: 'owl-stylist',
    district: 'owl',
    roleHint: 'citizen',
    speakerTitle: 'Styliste de l’Atelier Mode Owl',
    greeting:
      'Nos nouveaux mannequins en vitrine présentent les tenues de tous les quartiers ! Vous cherchez un nouveau style ?',
    choices: [
      {
        label: 'Oui, je vais jeter un œil au comptoir de la boutique !',
        reply: 'Nos tenues s’équipent directement ici sur votre profil d’opérateur ! Tenez ce bon BW.',
        reputationDelta: 8,
        bwReward: 30,
        xpReward: 75,
        effect: 'mark_shop',
      },
      {
        label: 'J’ai plutôt entendu des tirs vers les avenues secondaires.',
        reply: 'Vous avez raison, des hostiles rodent à deux rues ! Je vous transmets l’alerte.',
        reputationDelta: 11,
        bwReward: 35,
        xpReward: 90,
        effect: 'trigger_event',
      },
    ],
  },
  {
    id: 'apex-tech-clerk',
    district: 'apex_chantier',
    roleHint: 'citizen',
    speakerTitle: 'Ingénieur du Labo Cyber-Tech',
    greeting:
      'Nos serveurs néon viennent d’être calibrés ! Passez dans le Tech-Store pour tester les effets Ion, Spectre ou le skin Néon Apex.',
    choices: [
      {
        label: 'Merci pour l’info, je vais sécuriser le parvis d’abord.',
        reply: 'Super ! Les capteurs détectent des mercenaires juste au nord du parvis Nexus.',
        reputationDelta: 12,
        bwReward: 40,
        xpReward: 100,
        effect: 'trigger_event',
      },
      {
        label: 'Avez-vous des batteries médicales et chargeurs en réserve ?',
        reply: 'Toujours pour les défenseurs de Blackowl ! Tout est rechargé.',
        reputationDelta: 8,
        bwReward: 25,
        xpReward: 75,
        effect: 'heal_ammo',
      },
    ],
  },
  {
    id: 'any-metro-guide',
    district: 'any',
    roleHint: 'citizen',
    speakerTitle: 'Contrôleuse du Métro Blackowl',
    greeting:
      'Le réseau de métro relie les 6 quartiers de Blackowl ! Entrez dans n’importe quelle station ou appuyez sur M pour voyager vite.',
    choices: [
      {
        label: 'Parfait, ça va accélérer mes interventions dans la ville.',
        reply: 'Bon voyage sur nos lignes ! Voici une prime citoyenne de la régie.',
        reputationDelta: 8,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
      {
        label: 'Signalez-moi s’il y a une fusillade près des quais.',
        reply: 'Justement, des hostiles viennent de bloquer une sortie voisine — balise activée !',
        reputationDelta: 11,
        bwReward: 35,
        xpReward: 90,
        effect: 'trigger_event',
      },
    ],
  },
  {
    id: 'any-sentinel-officer',
    district: 'any',
    roleHint: 'defender',
    speakerTitle: 'Officier Sentinelle d’Owl',
    greeting:
      'La ville est plus vivante que jamais, mais les factions s’organisent et appellent des renforts radio. Besoin d’un appui tactique ?',
    choices: [
      {
        label: 'Rejoins-moi ! On couvre nos angles et on manœuvre ensemble.',
        reply: 'Reçu ! Je prends les flancs et j’engage chaque menace à couvert.',
        reputationDelta: 12,
        bwReward: 30,
        xpReward: 90,
        effect: 'recruit_defender',
      },
      {
        label: 'Protège les commerçants et guide les civils vers les abris.',
        reply: 'Bien pris ! En cas de tirs, j’évacue les habitants dans les bâtiments.',
        reputationDelta: 10,
        bwReward: 30,
        xpReward: 80,
        effect: 'none',
      },
    ],
  },

  // ── DIALOGUES UNIVERSELS (tout quartier) ──
  {
    id: 'any-citizen-rumor',
    district: 'any',
    roleHint: 'citizen',
    speakerTitle: 'Habitant de Blackowl',
    greeting:
      'On raconte que chaque fusillade dans Blackowl attire des primes temporaires et fait grimper nos quêtes quotidiennes.',
    choices: [
      {
        label: 'Exact, je veille à garder les 6 quartiers sûrs.',
        reply: 'Merci de défendre la ville ! Les citoyens armés n’hésiteront pas à vous couvrir.',
        reputationDelta: 9,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
      {
        label: 'Vous avez vu des hostiles armés dans les environs ?',
        reply: 'Oui, un petit groupe rôde dans la rue voisine — je vous transmets leur position !',
        reputationDelta: 7,
        bwReward: 30,
        xpReward: 80,
        effect: 'trigger_event',
      },
    ],
  },
  {
    id: 'any-citizen-medic',
    district: 'any',
    roleHint: 'citizen',
    speakerTitle: 'Secouriste Volontaire',
    greeting:
      'Bonjour opérateur ! Je circule entre les quartiers pour distribuer des soins aux défenseurs de Blackowl.',
    choices: [
      {
        label: 'Je veux bien un ravitaillement rapide, merci !',
        reply: 'Soins appliqués et munitions complétées. Prenez soin de vous sur le terrain !',
        reputationDelta: 8,
        bwReward: 20,
        xpReward: 65,
        effect: 'heal_ammo',
      },
      {
        label: 'Gardez vos kits pour les blessés dans Braise et Givremur.',
        reply: 'Généreux ! Je note votre nom au QG de la Tour Owl.',
        reputationDelta: 12,
        bwReward: 35,
        xpReward: 85,
        effect: 'none',
      },
    ],
  },
  {
    id: 'dlg-foret-garde',
    district: 'foret_est',
    roleHint: 'any',
    speakerTitle: 'Garde Forestier',
    greeting:
      'Bienvenue dans la Forêt d’Émeraude ! Les sentiers Est mènent jusqu’à la Tour Belvédère au-delà du ruisseau.',
    choices: [
      {
        label: 'Avez-vous vu des cerfs ou des clairières intéressantes ?',
        reply: 'Montez tout en haut du belvédère à l’Est : vous apercevrez toute la canopée et les cerfs dans les clairières !',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
      {
        label: 'Besoin d’un coup de main sur le sentier ?',
        reply: 'Tout est paisible ici. Tenez, prenez une trousse d’eau fraîche pour votre randonnée.',
        reputationDelta: 12,
        bwReward: 20,
        xpReward: 65,
        effect: 'heal_ammo',
      },
    ],
  },
  {
    id: 'dlg-montagnes-pisteur',
    district: 'montagnes_ouest',
    roleHint: 'any',
    speakerTitle: 'Pisteur Alpin',
    greeting:
      'Le télésiège grimpe jusqu’au Refuge à 44 m d’altitude : deux pistes de luge vous attendent en haut !',
    choices: [
      {
        label: 'Quelle piste conseillez-vous pour battre le record ?',
        reply: 'La Descente du Blizzard est plus rapide avec deux tremplins, tandis que la Crête du Lynx offre des virages superbes.',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 75,
        effect: 'none',
      },
      {
        label: 'Un chocolat chaud ou de l’équipement d’altitude ?',
        reply: 'Voilà de quoi tenir le coup face au vent des cimes ! Bonne glisse !',
        reputationDelta: 11,
        bwReward: 20,
        xpReward: 65,
        effect: 'heal_ammo',
      },
    ],
  },
  {
    id: 'dlg-lac-capitaine',
    district: 'lac_nord',
    roleHint: 'any',
    speakerTitle: 'Garde-Pêche Boréal',
    greeting:
      'Les 5 pontons du Grand Lac sont ouverts : barques en location, pêche au lancer et nage vers les îles.',
    choices: [
      {
        label: 'Où trouve-t-on les plus gros bancs de poissons ?',
        reply: 'Sous les pontons centraux et près de l’Île du Belvédère : truites, brochets et carpes koï y nagent en bancs serrés.',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
      {
        label: 'Les barques sont-elles libres d’accès ?',
        reply: 'Oui ! Approchez d’une barque ou d’un kayak au bout d’un ponton et appuyez sur [E] pour embarquer.',
        reputationDelta: 12,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
    ],
  },
  {
    id: 'dlg-police-patrol',
    district: 'any',
    roleHint: 'defender',
    speakerTitle: 'Officier de Police en Patrouille',
    greeting:
      'Bonjour citoyen ! Notre brigade patrouille dans le secteur pour prévenir les incidents. Tout est calme par ici ?',
    choices: [
      {
        label: 'Rejoignez-moi quelques instants, j’ai besoin d’un renfort.',
        reply: 'Compris, je vous accompagne et je couvre vos arrières en cas de provocation hostile.',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 80,
        effect: 'recruit_defender',
      },
      {
        label: 'Tout est calme, merci pour votre présence sur les avenues.',
        reply: 'Merci à vous ! N’hésitez pas à signaler tout mouvement suspect autour des commerces.',
        reputationDelta: 12,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
    ],
  },
  {
    id: 'dlg-postal-carrier',
    district: 'any',
    roleHint: 'citizen',
    speakerTitle: 'Facteur de Blackowl',
    greeting:
      'Belle journée pour la tournée ! J’ai encore une dizaine de recommandés à déposer dans le quartier.',
    choices: [
      {
        label: 'Bon courage pour la tournée, je vous laisse la priorité.',
        reply: 'Merci beaucoup ! Ça fait plaisir de croiser des habitants attentifs. Tenez pour le coup de main.',
        reputationDelta: 10,
        bwReward: 25,
        xpReward: 70,
        effect: 'none',
      },
      {
        label: 'Des nouvelles des livraisons au port BlackFreight ?',
        reply: 'Le hub de Port-Aigue tourne à plein régime ! Montez dans un camion BF-01 pour choisir une tournée directe.',
        reputationDelta: 8,
        bwReward: 20,
        xpReward: 65,
        effect: 'none',
      },
    ],
  },
  {
    id: 'dlg-street-vendor',
    district: 'any',
    roleHint: 'citizen',
    speakerTitle: 'Vendeur Ambulant',
    greeting:
      'Boissons fraîches, en-cas chauds et spécialités locales ! Besoin de reprendre des forces entre deux quartiers ?',
    choices: [
      {
        label: 'Volontiers, je prends un ravitaillement rapide !',
        reply: 'Et voilà pour vous ! De quoi tenir toute la journée sur les boulevards.',
        reputationDelta: 8,
        bwReward: 15,
        xpReward: 60,
        effect: 'heal_ammo',
      },
      {
        label: 'Où se trouve la boutique la plus proche ?',
        reply: 'Je vous indique l’adresse sur le radar, ils viennent tout juste de recevoir de nouveaux articles.',
        reputationDelta: 8,
        bwReward: 20,
        xpReward: 60,
        effect: 'mark_shop',
      },
    ],
  },
  {
    id: 'dlg-zoo-soigneur',
    district: 'zoo_sud',
    roleHint: 'any',
    speakerTitle: 'Soigneur du Bio-Zoo',
    greeting:
      'Nos six grands biomes abritent éléphants, lions, girafes, ours polaires, manchots et une grande volière visitable !',
    choices: [
      {
        label: 'Peut-on visiter la grande volière et faire le tour en train ?',
        reply: 'Bien sûr ! Passez le sas de la Volière centrale à pied, et montez dans le Petit Train Électrique sur l’allée principale.',
        reputationDelta: 12,
        bwReward: 30,
        xpReward: 80,
        effect: 'none',
      },
      {
        label: 'Comment s’informent les visiteurs devant les enclos ?',
        reply: 'Chaque enclos possède un panneau pédagogique interactif [E] pour découvrir les espèces et gagner de l’XP.',
        reputationDelta: 10,
        bwReward: 20,
        xpReward: 65,
        effect: 'none',
      },
    ],
  },
];

export function pickDialogueForNpc(
  district: DistrictId,
  role: 'citizen' | 'defender',
  npcId: number,
  turn = 0
): DialogueScript {
  const exact = DIALOGUE_SCRIPTS.filter(
    (s) => s.district === district && (s.roleHint === role || s.roleHint === 'any')
  );
  const byDistrict = DIALOGUE_SCRIPTS.filter((s) => s.district === district);
  const fallback = DIALOGUE_SCRIPTS.filter((s) => s.district === 'any');
  const local = exact.length ? exact : byDistrict;
  // Les sujets généraux évitent de bloquer la rotation dans les quartiers à sujet unique.
  const pool = local.length > 1 ? local : [...local, ...fallback];
  const index = ((npcId % pool.length + turn) % pool.length + pool.length) % pool.length;
  return pool[index];
}
