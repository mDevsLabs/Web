#!/usr/bin/env node
/**
 * ============================================================================
 * GÉNÉRATEUR DES CATALOGUES DE QUÊTES BLACKWORLD (200 QUOTIDIENNES + 200 HEBDO)
 * ============================================================================
 *
 * Inspiré directement de `scripts/build-quizzly-quests.mjs` :
 * produit deux fichiers JSON versionnés et strictement validés :
 *   - apps/blackline/src/quests/quotidiennes.json (200 quêtes uniques)
 *   - apps/blackline/src/quests/hebdomadaires.json (200 quêtes uniques)
 *
 * Chaque fichier couvre 8 mesures × 25 quêtes soigneusement rédigées en français,
 * avec des récompenses équilibrées en BW et en XP.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const RACINE = resolve(import.meta.dirname, "..");
const DOSSIER_SORTIE = resolve(RACINE, "apps/blackline/src/quests");

/** @type {Array<Record<string, unknown>>} */
const quotidiennes = [];
/** @type {Array<Record<string, unknown>>} */
const hebdomadaires = [];

function ajouter(
  liste,
  prefixe,
  mesure,
  titre,
  description,
  objectif,
  recompenseBw,
  recompenseXp
) {
  const index = liste.length + 1;
  liste.push({
    description,
    id: `${prefixe}-${String(index).padStart(3, "0")}`,
    mesure,
    objectif,
    recompenseBw,
    recompenseXp,
    titre,
  });
}

// ── 8 familles de quêtes QUOTIDIENNES (25 chacune = 200) ────────────────────

const elimJourThemes = [
  [
    "Patrouille d’ouverture",
    4,
    "Éliminez 4 hostiles dans Blackowl ou en opération classique.",
  ],
  [
    "Nettoyage de secteur",
    6,
    "Neutralisez 6 ennemis armés avant la fin de la journée.",
  ],
  [
    "Ligne de front active",
    8,
    "Cumulez 8 éliminations d’hostiles aujourd’hui.",
  ],
  [
    "Pression constante",
    10,
    "Abattez 10 adversaires au fil de vos engagements du jour.",
  ],
  [
    "Cadence d’opérateur",
    12,
    "Atteignez 12 éliminations sur vos sorties du jour.",
  ],
  [
    "Chasseur d’Owl",
    14,
    "Neutralisez 14 hostiles menaçant la tranquillité de Blackowl.",
  ],
  ["Baroud urbain", 16, "Inscrivez 16 éliminations au compteur avant minuit."],
  [
    "Supériorité tactique",
    18,
    "Éliminez 18 hostiles pour imposer votre présence sur le terrain.",
  ],
  ["Premier balayage", 5, "Commencez la journée en neutralisant 5 hostiles."],
  ["Ronde offensive", 7, "Écartez 7 menaces armées lors de vos patrouilles."],
  [
    "Riposte immédiate",
    9,
    "Répondez au feu en éliminant 9 hostiles aujourd’hui.",
  ],
  [
    "Couloir dégagé",
    11,
    "Dégagez les rues en abattant 11 combattants ennemis.",
  ],
  [
    "Frappe chirurgicale",
    13,
    "Accumulez 13 éliminations nettes dans la journée.",
  ],
  [
    "Escarmouche gagnée",
    15,
    "Sortez vainqueur en neutralisant 15 cibles hostiles.",
  ],
  [
    "Vague stoppée",
    17,
    "Brisez l’offensive ennemie avec 17 éliminations aujourd’hui.",
  ],
  [
    "Gardien des avenues",
    5,
    "Protégez les avenues de Blackowl en éliminant 5 hostiles.",
  ],
  [
    "Sentinelle du jour",
    7,
    "Abattez 7 adversaires lors de vos déploiements quotidiens.",
  ],
  [
    "Intervention rapide",
    9,
    "Faites tomber 9 hostiles sur les points chauds de la ville.",
  ],
  [
    "Contre-attaque",
    11,
    "Inversez le rapport de force avec 11 éliminations aujourd’hui.",
  ],
  [
    "Impact soutenu",
    13,
    "Maintenez la cadence jusqu’à 13 ennemis neutralisés.",
  ],
  ["Ordre rétabli", 15, "Ramenez le calme en éliminant 15 hostiles armés."],
  [
    "Terrain maîtrisé",
    6,
    "Six ennemis hors d’état de nuire suffisent pour cette prime.",
  ],
  [
    "Huit cibles nettes",
    8,
    "Validez huit éliminations confirmées avant ce soir.",
  ],
  [
    "Dix en moins",
    10,
    "Retirez dix hostiles des rues de Blackowl aujourd’hui.",
  ],
  [
    "Douzaine tactique",
    12,
    "Douze hostiles neutralisés closent ce contrat quotidien.",
  ],
];

const headJourThemes = [
  [
    "Visée chirurgicale",
    2,
    "Réussissez 2 tirs à la tête sur des hostiles aujourd’hui.",
  ],
  ["Ligne de mire", 3, "Placez 3 éliminations par tir à la tête avant minuit."],
  [
    "Froid et précis",
    4,
    "Obtenez 4 tirs à la tête fatals lors de vos combats du jour.",
  ],
  [
    "Œil de hibou",
    5,
    "Démontrez votre précision avec 5 tirs à la tête aujourd’hui.",
  ],
  ["Calibre maîtrisé", 6, "Alignez 6 tirs à la tête sur des ennemis armés."],
  [
    "Tireur d’élite",
    7,
    "Enchaînez 7 éliminations par tir à la tête aujourd’hui.",
  ],
  ["Coup parfait", 8, "Réussissez 8 tirs à la tête avant la fin du jour."],
  [
    "Deux points nets",
    2,
    "Deux tirs précis à la tête remplissent cette quête.",
  ],
  ["Trio de précision", 3, "Trois tirs à la tête confirmés sur la journée."],
  [
    "Quatre impacts hauts",
    4,
    "Quatre éliminations critiques à la tête aujourd’hui.",
  ],
  ["Cinq coups justes", 5, "Cinq tirs à la tête nets sans trembler."],
  [
    "Optique réglée",
    6,
    "Six éliminations par tir à la tête au compteur du jour.",
  ],
  [
    "Haute précision",
    7,
    "Sept tirs à la tête prouvent votre maîtrise de la visée.",
  ],
  [
    "Focus absolu",
    2,
    "Prenez votre temps et signez 2 tirs à la tête aujourd’hui.",
  ],
  ["Angle mort", 3, "Surprenez vos cibles avec 3 tirs à la tête mortels."],
  ["Discipline de feu", 4, "Maîtrisez le recul pour réussir 4 tirs à la tête."],
  [
    "Zéro gaspillage",
    5,
    "Économisez vos munitions : 5 éliminations à la tête.",
  ],
  ["Sniper d’Owl", 6, "Faites mouche 6 fois à la tête sur le terrain."],
  [
    "Réticule d’acier",
    3,
    "Maintenez le réticule stable pour 3 tirs à la tête.",
  ],
  ["Balistique fine", 4, "Quatre tirs à la tête valident ce défi balistique."],
  [
    "Cible prioritaire",
    5,
    "Neutralisez 5 hostiles d’un tir décisif à la tête.",
  ],
  [
    "Précision urbaine",
    6,
    "Six tirs à la tête au cœur des avenues et bâtiments.",
  ],
  [
    "Double impact",
    2,
    "Deux éliminations critiques à la tête suffisent aujourd’hui.",
  ],
  ["Point rouge", 4, "Posez le point rouge et signez 4 tirs à la tête."],
  [
    "Couronne du tireur",
    8,
    "Huit tirs à la tête fatals avant minuit : l’élite du jour.",
  ],
];

const fusilladeJourThemes = [
  [
    "Échauffourée maîtrisée",
    1,
    "Terminez victorieusement 1 fusillade dans les rues de Blackowl.",
  ],
  [
    "Deux feux éteints",
    2,
    "Résolvez 2 fusillades dynamiques en monde ouvert aujourd’hui.",
  ],
  [
    "Triple intervention",
    3,
    "Remportez 3 fusillades dans les quartiers de Blackowl.",
  ],
  [
    "Pacificateur du jour",
    4,
    "Clôturez 4 fusillades victorieuses avant minuit.",
  ],
  ["Alerte de secteur", 1, "Répondez à une alerte et remportez 1 fusillade."],
  ["Feu croisé", 2, "Sortez indemne et vainqueur de 2 fusillades aujourd’hui."],
  ["Rue sécurisée", 3, "Sécurisez le périmètre lors de 3 fusillades urbaines."],
  [
    "Gardien de quartier",
    4,
    "Enchaînez 4 victoires en fusillade dans Blackowl.",
  ],
  [
    "Première étincelle",
    1,
    "Ne reculez pas : gagnez 1 fusillade dans BlackWorld.",
  ],
  ["Double riposte", 2, "Deux fusillades réglées avec succès dans la journée."],
  [
    "Trois foyers calmes",
    3,
    "Éteignez 3 foyers de fusillade sur la carte ouverte.",
  ],
  ["Maître du pavé", 4, "Dominez 4 affrontements spontanés dans Blackowl."],
  ["Coup d’arrêt", 1, "Mettez fin à 1 fusillade hostile aujourd’hui."],
  ["Patrouille musclée", 2, "Traversez Blackowl et remportez 2 fusillades."],
  [
    "Brise-embuscade",
    3,
    "Survivez et triomphez lors de 3 fusillades dynamiques.",
  ],
  ["Défense active", 1, "Soutenez le quartier en remportant 1 fusillade."],
  [
    "Deux appels d’urgence",
    2,
    "Intervenez sur 2 fusillades et neutralisez la menace.",
  ],
  [
    "Trois secteurs sauvés",
    3,
    "Rendez 3 zones sûres après autant de fusillades.",
  ],
  ["Choc urbain", 2, "Remportez 2 fusillades intenses en monde ouvert."],
  [
    "Sous pression",
    3,
    "Gardez votre sang-froid sur 3 fusillades victorieuses.",
  ],
  [
    "Intervention d’Owl",
    1,
    "Une fusillade remportée dans Blackowl valide ce contrat.",
  ],
  [
    "Double victoire locale",
    2,
    "Gagnez 2 fusillades dans les quartiers de votre choix.",
  ],
  ["Trio de terrain", 3, "Trois fusillades remportées sur une seule journée."],
  ["Pluie de douilles", 4, "Sortez triomphant de 4 fusillades avant minuit."],
  [
    "Dernier debout",
    2,
    "Restez debout à la fin de 2 fusillades dans Blackowl.",
  ],
];

const eventJourThemes = [
  [
    "Évènement éclair",
    1,
    "Réussissez 1 évènement temporaire déclenché par une fusillade.",
  ],
  [
    "Double opportunité",
    2,
    "Validez 2 évènements temporaires dans Blackowl aujourd’hui.",
  ],
  [
    "Triplé dynamique",
    3,
    "Accomplissez 3 évènements temporaires avant la fin du jour.",
  ],
  [
    "Urgence résolue",
    1,
    "Répondez à 1 évènement d’urgence temporaire avec succès.",
  ],
  [
    "Deux primes encaissées",
    2,
    "Menez à bien 2 évènements temporaires de quartier.",
  ],
  [
    "Trois contrats express",
    3,
    "Complétez 3 évènements chronométrés dans BlackWorld.",
  ],
  [
    "Réactivité maximale",
    1,
    "Bouclez 1 évènement temporaire avant la fin du chrono.",
  ],
  ["Sous le chronomètre", 2, "Battez le chrono sur 2 évènements temporaires."],
  [
    "Sans perdre une seconde",
    3,
    "Triomphez de 3 évènements temporaires aujourd’hui.",
  ],
  [
    "Sauvetage express",
    1,
    "Réussissez 1 évènement de protection ou d’embuscade.",
  ],
  [
    "Double sauvetage",
    2,
    "Accomplissez 2 évènements de fusillade sur la journée.",
  ],
  ["Héros de Blackowl", 3, "Enchaînez 3 succès d’évènements temporaires."],
  [
    "Mission imprévue",
    1,
    "Transformez une fusillade en victoire sur 1 évènement.",
  ],
  ["Deux imprévus gérés", 2, "Maîtrisez 2 évènements imprévus dans les rues."],
  [
    "Triple réactivité",
    3,
    "Ne manquez rien : 3 évènements réussis aujourd’hui.",
  ],
  [
    "Signal prioritaire",
    1,
    "Suivez la balise et validez 1 évènement temporaire.",
  ],
  [
    "Deux balises validées",
    2,
    "Couvrez 2 balises d’évènement temporaire aujourd’hui.",
  ],
  [
    "Trois balises gagnées",
    3,
    "Sécurisez 3 évènements temporaires dans Blackowl.",
  ],
  ["Prime sur cible", 1, "Remportez 1 évènement de terrain aujourd’hui."],
  [
    "Chasseur d’évènements",
    2,
    "Deux évènements de fusillade accomplis avant minuit.",
  ],
  [
    "Maître du tempo",
    3,
    "Trois évènements temporaires bouclés dans les temps.",
  ],
  ["Alerte maîtrisée", 1, "Une seule alerte temporaire réussie suffit ici."],
  [
    "Deux interventions nettes",
    2,
    "Deux évènements temporaires terminés avec brio.",
  ],
  [
    "Trois défis relevés",
    3,
    "Relevez et gagnez 3 évènements temporaires du jour.",
  ],
  [
    "Opportuniste tactique",
    2,
    "Profitez des fusillades pour réussir 2 évènements.",
  ],
];

const districtJourThemes = [
  [
    "Promenade à Blackowl",
    2,
    "Traversez 2 quartiers différents de Blackowl aujourd’hui.",
  ],
  ["Trio d’ambiances", 3, "Visitez 3 quartiers distincts de la métropole."],
  [
    "Quatre horizons",
    4,
    "Explorez 4 des 6 quartiers de Blackowl dans la journée.",
  ],
  [
    "Presque toute la ville",
    5,
    "Parcourez 5 quartiers différents avant minuit.",
  ],
  [
    "Grand tour de Blackowl",
    6,
    "Visitez les 6 quartiers de Blackowl en une journée.",
  ],
  [
    "Sortie d’Owl",
    2,
    "Quittez le centre Owl pour explorer au moins 2 quartiers.",
  ],
  ["Cap périphérique", 3, "Faites étape dans 3 quartiers variés de la ville."],
  [
    "Entre glace et feu",
    4,
    "Parcourez 4 environnements distincts de Blackowl.",
  ],
  [
    "Nomade urbain",
    5,
    "Posez le pied dans 5 quartiers différents aujourd’hui.",
  ],
  [
    "Cartographe intégral",
    6,
    "Couvrez les 6 environnements de Blackowl sans exception.",
  ],
  [
    "Deux secteurs reconnus",
    2,
    "Reconnaissance rapide sur 2 quartiers de Blackowl.",
  ],
  ["Trois frontières", 3, "Franchissez les limites de 3 quartiers différents."],
  ["Quatre climats", 4, "Traversez 4 atmosphères urbaines aujourd’hui."],
  ["Cinq territoires", 5, "Inspectez 5 des 6 quartiers de la métropole."],
  [
    "Tour complet des six",
    6,
    "Visitez Owl, Sylva, Givremur, Braise, Port-Aigue et Apex-Chantier.",
  ],
  ["Ronde inter-quartiers", 2, "Reliez 2 quartiers de Blackowl à pied."],
  ["Itinéraire tactique", 3, "Tracez un itinéraire passant par 3 quartiers."],
  [
    "Expédition métropolitaine",
    4,
    "Couvrez 4 quartiers distincts lors de vos déplacements.",
  ],
  [
    "Patrouille longue portée",
    5,
    "Poussez votre patrouille à travers 5 quartiers.",
  ],
  [
    "Souverain de Blackowl",
    6,
    "Faites le tour complet des 6 quartiers aujourd’hui.",
  ],
  [
    "Double ambiance",
    2,
    "Passez d’un quartier à un autre : 2 quartiers visités.",
  ],
  ["Triple reconnaissance", 3, "Trois quartiers reconnus au compteur du jour."],
  [
    "Quatre points cardinaux",
    4,
    "Quatre quartiers explorés avant la fin de la journée.",
  ],
  [
    "Cinq zones balayées",
    5,
    "Balayez cinq quartiers distincts de la carte ouverte.",
  ],
  [
    "Voyageur des six mondes",
    6,
    "Explorez les six visages de Blackowl aujourd’hui.",
  ],
];

const buildingJourThemes = [
  [
    "Portes ouvertes",
    2,
    "Entrez et visitez 2 bâtiments différents dans Blackowl.",
  ],
  ["Curiosité urbaine", 3, "Explorez l’intérieur de 3 bâtiments aujourd’hui."],
  [
    "Architecture vivante",
    4,
    "Visitez 4 bâtiments distincts (boutiques, bureaux, restos…).",
  ],
  [
    "Inspecteur de terrain",
    5,
    "Inspectez l’intérieur de 5 édifices de Blackowl.",
  ],
  [
    "Passe-partout",
    6,
    "Franchissez le seuil de 6 bâtiments visitables aujourd’hui.",
  ],
  [
    "Exploration totale",
    7,
    "Visitez 7 bâtiments différents dans la métropole.",
  ],
  [
    "Tour des commerces",
    2,
    "Visitez 2 lieux couverts ou commerces de la ville.",
  ],
  ["Trois intérieurs", 3, "Pénétrez dans 3 bâtiments visitables avant minuit."],
  [
    "Quatre adresses",
    4,
    "Découvrez 4 adresses accessibles à travers les quartiers.",
  ],
  ["Cinq lieux clés", 5, "Passez par 5 bâtiments emblématiques de Blackowl."],
  [
    "Six visites guidées",
    6,
    "Explorez 6 intérieurs variés (cinéma, chantier, bureaux…).",
  ],
  ["Sept seuils franchis", 7, "Sept bâtiments visités sur la journée."],
  [
    "Repérage intérieur",
    2,
    "Effectuez un repérage dans 2 bâtiments de Blackowl.",
  ],
  ["Abri et commerce", 3, "Visitez 3 structures accessibles au public."],
  [
    "De la boutique au chantier",
    4,
    "Explorez 4 édifices aux fonctions différentes.",
  ],
  ["Cinq étages et halls", 5, "Parcourez l’intérieur de 5 bâtiments ouverts."],
  ["Six enseignes", 6, "Entrez dans 6 bâtiments distincts aujourd’hui."],
  [
    "Guide architectural",
    7,
    "Visitez 7 édifices de Blackowl en une seule journée.",
  ],
  ["Pause en intérieur", 2, "Entrez dans 2 bâtiments pendant votre sortie."],
  ["Triple visite", 3, "Trois bâtiments explorés suffisent pour cette quête."],
  [
    "Quartier à la loupe",
    4,
    "Vérifiez l’intérieur de 4 bâtiments de la ville.",
  ],
  ["Cinq portes poussées", 5, "Poussez la porte de 5 bâtiments visitables."],
  [
    "Six lieux explorés",
    6,
    "Explorez 6 intérieurs distincts sur la carte ouverte.",
  ],
  ["Grand explorateur", 7, "Sept bâtiments visités avant la fin du jour."],
  ["Visite de contrôle", 3, "Inspectez 3 bâtiments stratégiques de Blackowl."],
];

const dialogueJourThemes = [
  [
    "À l’écoute d’Owl",
    2,
    "Discutez avec 2 citoyens via les dialogues à double choix.",
  ],
  [
    "Voix des rues",
    3,
    "Menez 3 discussions à choix avec des habitants de Blackowl.",
  ],
  [
    "Diplomate urbain",
    4,
    "Échangez avec 4 citoyens au fil de votre exploration.",
  ],
  ["Réseau local", 5, "Complétez 5 dialogues à double choix aujourd’hui."],
  ["Proche du peuple", 6, "Parlez à 6 citoyens différents dans les quartiers."],
  ["Deux conversations", 2, "Prenez le temps de répondre à 2 citoyens."],
  [
    "Trois témoignages",
    3,
    "Recueillez 3 témoignages en parlant aux habitants.",
  ],
  ["Quatre choix posés", 4, "Tranchez 4 dialogues citoyens à double choix."],
  ["Cinq rencontres", 5, "Faites 5 rencontres interactives dans Blackowl."],
  ["Six échanges clés", 6, "Complétez 6 discussions citoyennes avant minuit."],
  [
    "Rumeur de quartier",
    2,
    "Parlez à 2 passants pour prendre le pouls de la ville.",
  ],
  ["Trio de contacts", 3, "Établissez le contact avec 3 citoyens aujourd’hui."],
  [
    "Quatre voix entendues",
    4,
    "Écoutez et répondez à 4 habitants de Blackowl.",
  ],
  [
    "Cinq alliés potentiels",
    5,
    "Engagez 5 conversations à choix dans la métropole.",
  ],
  [
    "Six dialogues menés",
    6,
    "Six discussions citoyennes bouclées aujourd’hui.",
  ],
  ["Premier lien", 2, "Discutez avec 2 citoyens en appuyant sur Interagir."],
  ["Carnet de contacts", 3, "Enrichissez vos renseignements via 3 dialogues."],
  ["Arbitre des rues", 4, "Prenez 4 décisions lors de discussions citoyennes."],
  [
    "Cinq conseils échangés",
    5,
    "Menez 5 dialogues à leur conclusion aujourd’hui.",
  ],
  ["Ambassadeur d’Owl", 6, "Parlez à 6 habitants répartis dans Blackowl."],
  ["Deux avis recueillis", 2, "Deux dialogues terminés valident cette quête."],
  ["Trois décisions", 3, "Faites 3 choix de dialogue avec les citoyens."],
  [
    "Quatre entretiens",
    4,
    "Terminez 4 conversations interactives aujourd’hui.",
  ],
  ["Cinq échanges utiles", 5, "Cinq discussions citoyennes menées à terme."],
  ["Six visages connus", 6, "Échangez avec six citoyens avant la fin du jour."],
];

const classicJourThemes = [
  [
    "Retour en arène",
    1,
    "Terminez 1 opération en mode BlackLine Classique aujourd’hui.",
  ],
  [
    "Double manche classique",
    2,
    "Complétez 2 opérations sur les arènes BlackLine Classique.",
  ],
  [
    "Trio d’arènes",
    3,
    "Jouez et terminez 3 parties en mode Classique avant minuit.",
  ],
  [
    "Échauffement tactique",
    1,
    "Une opération classique terminée valide cette prime BW.",
  ],
  [
    "Deux déploiements",
    2,
    "Enchaînez 2 opérations dans l’onglet BlackLine Classique.",
  ],
  [
    "Trois missions d’escouade",
    3,
    "Terminez 3 opérations classiques sur les secteurs historiques.",
  ],
  [
    "Rappel des bases",
    1,
    "Complétez 1 partie classique (Match à mort, Domination, Point ou Survie).",
  ],
  [
    "Deux terrains maîtrisés",
    2,
    "Bouclez 2 opérations sur les cartes classiques aujourd’hui.",
  ],
  [
    "Trois engagements",
    3,
    "Terminez 3 déploiements classiques dans la journée.",
  ],
  ["Opération éclair", 1, "Lancez et terminez 1 partie en mode Classique."],
  [
    "Binôme d’opérations",
    2,
    "Deux rapports d’opération classique enregistrés aujourd’hui.",
  ],
  ["Triple rapport", 3, "Trois opérations classiques menées jusqu’au bout."],
  [
    "Terrain d’exercice",
    1,
    "Terminez 1 opération classique pour remporter votre prime en BW.",
  ],
  ["Deux simulations", 2, "Complétez 2 matchs en mode BlackLine Classique."],
  ["Trois sorties tactiques", 3, "Terminez 3 parties classiques avant minuit."],
  [
    "Souvenir de Nereïs",
    1,
    "Rejouez et terminez 1 opération classique aujourd’hui.",
  ],
  [
    "Deux secteurs classiques",
    2,
    "Terminez 2 opérations sur les arènes BlackLine.",
  ],
  [
    "Trois manches bouclées",
    3,
    "Trois manches classiques complétées aujourd’hui.",
  ],
  ["Service régulier", 1, "Effectuez 1 déploiement en mode Classique."],
  ["Double rotation", 2, "Deux parties classiques terminées au compteur."],
  ["Triple rotation", 3, "Trois opérations classiques réussies ou terminées."],
  [
    "Briefing d’arène",
    1,
    "Un passage en mode Classique suffit pour cette quête.",
  ],
  [
    "Deux escouades testées",
    2,
    "Complétez 2 opérations classiques dans la journée.",
  ],
  [
    "Trois opérations nettes",
    3,
    "Terminez 3 matchs classiques avant la fin du jour.",
  ],
  [
    "Entraînement complet",
    2,
    "Deux parties classiques complètes pour rester affûté.",
  ],
];

const famillesQuotidiennes = [
  ["eliminations", elimJourThemes, 45, 3, 150, 10],
  ["tirs_tete", headJourThemes, 50, 7, 170, 20],
  ["fusillades_resolues", fusilladeJourThemes, 55, 18, 190, 50],
  ["evenements_reussis", eventJourThemes, 60, 20, 210, 60],
  ["quartiers_visites", districtJourThemes, 40, 11, 140, 30],
  ["batiments_explores", buildingJourThemes, 45, 9, 155, 25],
  ["dialogues_citoyens", dialogueJourThemes, 45, 10, 150, 28],
  ["operations_classiques", classicJourThemes, 55, 22, 180, 65],
];

for (const [
  mesure,
  items,
  baseBw,
  stepBw,
  baseXp,
  stepXp,
] of famillesQuotidiennes) {
  for (const [titre, objectif, description] of items) {
    const bw = Math.min(140, baseBw + (objectif - 1) * stepBw);
    const xp = Math.min(450, baseXp + (objectif - 1) * stepXp);
    ajouter(
      quotidiennes,
      "bw-qd",
      mesure,
      titre,
      description,
      objectif,
      bw,
      xp
    );
  }
}

// ── 8 familles de quêtes HEBDOMADAIRES (25 chacune = 200) ───────────────────

const elimHebdoThemes = [
  ["Campagne de Blackowl", 30, "Éliminez 30 hostiles au cours de la semaine."],
  [
    "Pression hebdomadaire",
    45,
    "Accumulez 45 éliminations d’hostiles d’ici dimanche.",
  ],
  [
    "Offensive de semaine",
    60,
    "Neutralisez 60 combattants hostiles cette semaine.",
  ],
  [
    "Domination armée",
    80,
    "Atteignez 80 éliminations dans BlackWorld ou en Classique.",
  ],
  ["Légende du feu", 100, "Inscrivez 100 éliminations sur la semaine ISO."],
  [
    "Centurion de Blackowl",
    120,
    "Faites tomber 120 hostiles avant lundi prochain.",
  ],
  [
    "Trente menaces en moins",
    30,
    "Écartez 30 adversaires armés cette semaine.",
  ],
  [
    "Quarante-cinq cibles",
    45,
    "Validez 45 éliminations confirmées sur sept jours.",
  ],
  [
    "Soixante victoires de duel",
    60,
    "Gagnez vos duels jusqu’à 60 éliminations cette semaine.",
  ],
  [
    "Quatre-vingts neutralisations",
    80,
    "Cumulez 80 éliminations à travers la métropole et les arènes.",
  ],
  [
    "La barre des cent",
    100,
    "Franchissez la barre des 100 hostiles neutralisés cette semaine.",
  ],
  [
    "Nettoyage général",
    35,
    "Éliminez 35 hostiles dans les quartiers disputés.",
  ],
  [
    "Cinquante au tableau",
    50,
    "Portez votre compteur hebdomadaire à 50 éliminations.",
  ],
  [
    "Soixante-dix impacts",
    70,
    "Neutralisez 70 adversaires avant la fin de la semaine.",
  ],
  ["Quatre-vingt-dix cibles", 90, "Atteignez 90 éliminations cette semaine."],
  [
    "Effort soutenu",
    40,
    "Quarante hostiles hors combat sur l’ensemble de la semaine.",
  ],
  [
    "Vétéran de terrain",
    55,
    "Cinquante-cinq éliminations prouvent votre régularité.",
  ],
  [
    "Supériorité prolongée",
    75,
    "Soixante-quinze hostiles neutralisés en sept jours.",
  ],
  [
    "Grande moisson tactique",
    95,
    "Cumulez 95 éliminations avant le renouvellement hebdomadaire.",
  ],
  ["Assaut total", 110, "Cent dix hostiles neutralisés au fil de la semaine."],
  ["Ligne tenue", 35, "Tenez la ligne avec 35 éliminations cette semaine."],
  ["Front solide", 50, "Cinquante éliminations enregistrées sur la période."],
  ["Escouade redoutée", 65, "Soixante-cinq hostiles abattus avant lundi."],
  ["Force de frappe", 85, "Quatre-vingt-cinq éliminations sur la semaine."],
  [
    "Maître absolu de la semaine",
    120,
    "Cent vingt hostiles neutralisés : le contrat majeur.",
  ],
];

const headHebdoThemes = [
  [
    "Précision de semaine",
    12,
    "Réussissez 12 tirs à la tête au cours de la semaine.",
  ],
  [
    "Vingt coups critiques",
    20,
    "Cumulez 20 éliminations par tir à la tête d’ici dimanche.",
  ],
  ["Maître de l’optique", 28, "Signez 28 tirs à la tête sur sept jours."],
  ["Chirurgie balistique", 36, "Atteignez 36 tirs à la tête cette semaine."],
  [
    "Regard du hibou",
    45,
    "Réussissez 45 éliminations par tir à la tête avant lundi.",
  ],
  [
    "Douze impacts parfaits",
    12,
    "Douze tirs à la tête confirmés cette semaine.",
  ],
  [
    "Quinze cibles nettes",
    15,
    "Placez 15 tirs à la tête mortels sur la semaine.",
  ],
  ["Dix-huit tirs justes", 18, "Dix-huit éliminations critiques à la tête."],
  [
    "Vingt-deux coups secs",
    22,
    "Accumulez 22 tirs à la tête en monde ouvert ou classique.",
  ],
  ["Vingt-cinq au viseur", 25, "Vingt-cinq tirs à la tête cette semaine."],
  [
    "Trente coups d’élite",
    30,
    "Trente éliminations par tir à la tête d’ici la fin de semaine.",
  ],
  [
    "Trente-cinq sans trembler",
    35,
    "Trente-cinq tirs à la tête précis sur sept jours.",
  ],
  [
    "Quarante tirs parfaits",
    40,
    "Quarante éliminations à la tête avant le lundi suivant.",
  ],
  [
    "Discipline hebdomadaire",
    14,
    "Quatorze tirs à la tête démontrent votre contrôle.",
  ],
  ["Coup d’œil affûté", 16, "Seize tirs à la tête au compteur de la semaine."],
  [
    "Visée constante",
    24,
    "Vingt-quatre éliminations à la tête sur la période.",
  ],
  ["Froid calcul", 32, "Trente-deux tirs à la tête dans la semaine."],
  ["Canon réglé", 15, "Quinze éliminations critiques à la tête cette semaine."],
  [
    "Haute voltige balistique",
    26,
    "Vingt-six tirs à la tête avant dimanche soir.",
  ],
  ["Réticule impitoyable", 34, "Trente-quatre tirs à la tête confirmés."],
  [
    "Tireur d’Owl confirmé",
    20,
    "Vingt tirs à la tête sur vos sorties hebdomadaires.",
  ],
  ["Perfection longue durée", 38, "Trente-huit tirs à la tête en une semaine."],
  ["Série de précision", 18, "Dix-huit tirs décisifs à la tête cette semaine."],
  ["Cercle d’élite", 42, "Quarante-deux tirs à la tête sur la semaine ISO."],
  [
    "Sommet de précision",
    45,
    "Quarante-cinq tirs à la tête : précision souveraine.",
  ],
];

const fusilladeHebdoThemes = [
  [
    "Semaine sous le feu",
    6,
    "Remportez 6 fusillades dans Blackowl cette semaine.",
  ],
  ["Gardien persévérant", 9, "Résolvez 9 fusillades urbaines d’ici dimanche."],
  [
    "Douze foyers maîtrisés",
    12,
    "Sortez vainqueur de 12 fusillades sur sept jours.",
  ],
  [
    "Défenseur infatigable",
    16,
    "Gagnez 16 fusillades dans les quartiers de Blackowl.",
  ],
  [
    "Vingt victoires de rue",
    20,
    "Remportez 20 fusillades dynamiques cette semaine.",
  ],
  [
    "Vingt-quatre alertes closes",
    24,
    "Clôturez 24 fusillades victorieuses avant lundi.",
  ],
  ["Six secteurs calmés", 6, "Six fusillades remportées sur la semaine."],
  [
    "Huit échanges gagnés",
    8,
    "Huit fusillades résolues avec succès dans BlackWorld.",
  ],
  ["Dix opérations de rue", 10, "Dix fusillades victorieuses cette semaine."],
  [
    "Quatorze alertes réglées",
    14,
    "Quatorze fusillades dominées à travers Blackowl.",
  ],
  [
    "Dix-huit foyers éteints",
    18,
    "Dix-huit fusillades gagnées sur la semaine.",
  ],
  [
    "Vingt-deux combats clos",
    22,
    "Vingt-deux victoires en fusillade d’ici dimanche.",
  ],
  [
    "Bouclier d’Owl",
    7,
    "Protégez la métropole lors de 7 fusillades cette semaine.",
  ],
  [
    "Ronde de la semaine",
    11,
    "Onze fusillades remportées au fil de vos patrouilles.",
  ],
  [
    "Quinze percées stoppées",
    15,
    "Stoppez les hostiles lors de 15 fusillades.",
  ],
  [
    "Dix-neuf victoires locales",
    19,
    "Dix-neuf fusillades gagnées avant le renouvellement.",
  ],
  ["Résistance urbaine", 8, "Tenez tête aux factions sur 8 fusillades."],
  [
    "Contre-offensive urbaine",
    12,
    "Douze fusillades remportées dans les 6 quartiers.",
  ],
  ["Pacification active", 16, "Seize fusillades réglées sur la semaine."],
  [
    "Maîtrise de la métropole",
    20,
    "Vingt fusillades gagnées : les factions reculent.",
  ],
  ["Sept sorties chaudes", 7, "Remportez 7 fusillades au cours de la semaine."],
  ["Treize engagements", 13, "Treize fusillades victorieuses sur sept jours."],
  ["Dix-sept ripostes", 17, "Dix-sept fusillades maîtrisées avant lundi."],
  [
    "Vingt-et-une victoires",
    21,
    "Vingt-et-une fusillades gagnées dans Blackowl.",
  ],
  [
    "Hégémonie de Blackowl",
    24,
    "Vingt-quatre fusillades remportées cette semaine.",
  ],
];

const eventHebdoThemes = [
  [
    "Semaine d’urgences",
    5,
    "Réussissez 5 évènements temporaires de fusillade cette semaine.",
  ],
  [
    "Huit contrats express",
    8,
    "Accomplissez 8 évènements temporaires d’ici dimanche.",
  ],
  [
    "Onze balises sécurisées",
    11,
    "Validez 11 évènements temporaires dans Blackowl.",
  ],
  [
    "Quatorze coups d’éclat",
    14,
    "Triomphez de 14 évènements temporaires sur sept jours.",
  ],
  [
    "Dix-huit missions éclair",
    18,
    "Complétez 18 évènements temporaires avant lundi.",
  ],
  [
    "Cinq chronos battus",
    5,
    "Battez le chronomètre sur 5 évènements cette semaine.",
  ],
  [
    "Six primes récoltées",
    6,
    "Encaissez 6 récompenses d’évènements temporaires.",
  ],
  [
    "Sept alertes gagnées",
    7,
    "Sept évènements dynamiques réussis sur la période.",
  ],
  ["Neuf interventions", 9, "Neuf évènements temporaires menés à bien."],
  [
    "Dix défis temporels",
    10,
    "Dix évènements temporaires validés dans BlackWorld.",
  ],
  [
    "Douze urgences closes",
    12,
    "Douze évènements résolus avant la fin de la semaine.",
  ],
  ["Treize sauvetages", 13, "Treize évènements de fusillade gagnés."],
  ["Quinze objectifs express", 15, "Quinze évènements temporaires complétés."],
  [
    "Seize balises gagnées",
    16,
    "Seize évènements de terrain réussis cette semaine.",
  ],
  [
    "Dix-sept succès éclair",
    17,
    "Dix-sept évènements dynamiques validés avant lundi.",
  ],
  [
    "Réponse rapide de semaine",
    6,
    "Répondez présent sur 6 évènements temporaires.",
  ],
  ["Héros des imprévus", 9, "Maîtrisez 9 évènements spontanés cette semaine."],
  [
    "Cadence d’élite",
    12,
    "Douze évènements temporaires remportés sur sept jours.",
  ],
  ["Toujours au rendez-vous", 15, "Quinze évènements réussis dans Blackowl."],
  [
    "Roi des évènements",
    18,
    "Dix-huit évènements temporaires accomplis cette semaine.",
  ],
  [
    "Cinq signaux traités",
    5,
    "Traitez et gagnez 5 signaux d’évènement temporaire.",
  ],
  ["Huit coups décisifs", 8, "Huit évènements décisifs réussis cette semaine."],
  [
    "Dix primes de terrain",
    10,
    "Dix primes d’évènements temporaires décrochées.",
  ],
  [
    "Quatorze victoires chrono",
    14,
    "Quatorze évènements gagnés avant la fin du temps.",
  ],
  [
    "Vitesse d’intervention",
    16,
    "Seize évènements temporaires validés cette semaine.",
  ],
];

const buildingHebdoThemes = [
  [
    "Tournée des immeubles",
    8,
    "Visitez 8 bâtiments de Blackowl au cours de la semaine.",
  ],
  [
    "Douze adresses connues",
    12,
    "Explorez l’intérieur de 12 édifices cette semaine.",
  ],
  [
    "Seize intérieurs fouillés",
    16,
    "Pénétrez dans 16 bâtiments visitables d’ici dimanche.",
  ],
  [
    "Vingt portes ouvertes",
    20,
    "Explorez 20 bâtiments (boutiques, cinémas, bureaux, chantiers).",
  ],
  ["Grand audit de Blackowl", 26, "Visitez 26 bâtiments au fil de la semaine."],
  [
    "Huit lieux explorés",
    8,
    "Huit visites intérieures validées cette semaine.",
  ],
  [
    "Dix bâtiments inspectés",
    10,
    "Inspectez 10 structures accessibles dans Blackowl.",
  ],
  [
    "Quatorze édifices",
    14,
    "Franchissez l’entrée de 14 bâtiments cette semaine.",
  ],
  [
    "Dix-huit structures",
    18,
    "Explorez 18 lieux couverts répartis dans les 6 quartiers.",
  ],
  [
    "Vingt-deux visites",
    22,
    "Vingt-deux entrées de bâtiments enregistrées sur sept jours.",
  ],
  [
    "Vingt-quatre adresses",
    24,
    "Vingt-quatre visites de bâtiments avant lundi.",
  ],
  ["Architecte curieux", 9, "Visitez 9 bâtiments variés de la métropole."],
  [
    "Connaisseur des commerces",
    11,
    "Explorez 11 boutiques, restaurants, cinémas et bureaux.",
  ],
  [
    "Inspecteur des chantiers",
    13,
    "Visitez 13 bâtiments et chantiers cette semaine.",
  ],
  [
    "Quinze lieux traversés",
    15,
    "Traversez 15 intérieurs différents dans BlackWorld.",
  ],
  ["Dix-sept seuils", 17, "Dix-sept bâtiments visités cette semaine."],
  [
    "Dix-neuf visites tactiques",
    19,
    "Reconnaissance intérieure de 19 bâtiments.",
  ],
  [
    "Vingt-et-un édifices",
    21,
    "Explorez 21 édifices avant la fin de la semaine.",
  ],
  [
    "Vingt-trois intérieurs",
    23,
    "Vingt-trois bâtiments visités sur sept jours.",
  ],
  [
    "Clés de la ville",
    26,
    "Vingt-six bâtiments explorés : aucune porte ne vous résiste.",
  ],
  ["Neuf haltes couvertes", 9, "Entrez dans 9 bâtiments durant vos sorties."],
  ["Douze lieux publics", 12, "Visitez 12 lieux ouverts de Blackowl."],
  [
    "Seize points d’intérêt",
    16,
    "Inspectez 16 points d’intérêt intérieurs cette semaine.",
  ],
  ["Vingt repérages", 20, "Vingt bâtiments explorés avant dimanche soir."],
  ["Vingt-cinq visites", 25, "Vingt-cinq visites de bâtiments sur la semaine."],
];

const dialogueHebdoThemes = [
  [
    "Semaine d’échanges",
    8,
    "Complétez 8 dialogues citoyens à double choix cette semaine.",
  ],
  [
    "Douze voix de Blackowl",
    12,
    "Discutez avec 12 habitants au fil de la semaine.",
  ],
  [
    "Seize décisions citoyennes",
    16,
    "Menez 16 conversations à choix avant dimanche.",
  ],
  [
    "Vingt dialogues conclus",
    20,
    "Complétez 20 échanges interactifs dans les 6 quartiers.",
  ],
  [
    "Médiateur de la métropole",
    25,
    "Terminez 25 dialogues citoyens cette semaine.",
  ],
  [
    "Huit rencontres utiles",
    8,
    "Huit discussions citoyennes bouclées sur sept jours.",
  ],
  ["Dix conversations", 10, "Parlez à 10 citoyens de Blackowl cette semaine."],
  [
    "Quatorze témoignages",
    14,
    "Recueillez 14 témoignages via les dialogues à choix.",
  ],
  [
    "Dix-huit contacts",
    18,
    "Échangez avec 18 habitants d’ici la fin de semaine.",
  ],
  [
    "Vingt-deux entretiens",
    22,
    "Vingt-deux dialogues citoyens terminés cette semaine.",
  ],
  ["Neuf discussions locales", 9, "Prenez 9 décisions auprès des habitants."],
  [
    "Onze échanges urbains",
    11,
    "Onze citoyens rencontrés et écoutés cette semaine.",
  ],
  [
    "Treize choix assumés",
    13,
    "Treize dialogues à double choix menés à terme.",
  ],
  ["Quinze voix entendues", 15, "Écoutez 15 citoyens répartis dans Blackowl."],
  ["Dix-sept rencontres", 17, "Dix-sept dialogues accomplis avant lundi."],
  [
    "Dix-neuf décisions",
    19,
    "Tranchez 19 situations en discutant avec les civils.",
  ],
  [
    "Vingt-et-un contacts",
    21,
    "Vingt-et-une discussions citoyennes cette semaine.",
  ],
  [
    "Vingt-trois échanges",
    23,
    "Vingt-trois conversations menées dans BlackWorld.",
  ],
  ["Vingt-quatre voix", 24, "Vingt-quatre dialogues complétés sur la période."],
  [
    "Figure populaire d’Owl",
    25,
    "Vingt-cinq dialogues citoyens : toute la ville vous connaît.",
  ],
  ["Huit avis pris en compte", 8, "Huit discussions terminées cette semaine."],
  ["Douze liens tissés", 12, "Tissez des liens avec 12 habitants de Blackowl."],
  ["Seize échanges de quartier", 16, "Seize dialogues bouclés sur sept jours."],
  ["Vingt conseils donnés", 20, "Vingt discussions à double choix accomplies."],
  [
    "Vingt-deux voix d’Owl",
    22,
    "Vingt-deux citoyens rencontrés avant dimanche.",
  ],
];

const joursActifsHebdoThemes = [
  [
    "Deux jours sur le terrain",
    2,
    "Jouez et progressez sur 2 jours distincts cette semaine.",
  ],
  [
    "Trois jours d’activité",
    3,
    "Soyez actif dans BlackWorld ou Classique sur 3 jours.",
  ],
  [
    "Quatre jours de présence",
    4,
    "Enregistrez une activité sur 4 jours différents cette semaine.",
  ],
  [
    "Cinq jours de service",
    5,
    "Répondez présent 5 jours durant la semaine ISO.",
  ],
  [
    "Six jours d’affilée ou non",
    6,
    "Cumulez 6 journées actives avant lundi prochain.",
  ],
  [
    "Semaine complète",
    7,
    "Soyez actif les 7 jours de la semaine dans BlackLine / BlackWorld.",
  ],
  [
    "Binôme hebdomadaire",
    2,
    "Deux jours actifs suffisent pour cette prime BW.",
  ],
  ["Trio de journées", 3, "Revenez 3 jours distincts pendant la semaine."],
  [
    "Quatre sorties",
    4,
    "Quatre jours différents avec progression enregistrée.",
  ],
  [
    "Cinq déploiements quotidiens",
    5,
    "Cinq jours de présence active sur Blackowl.",
  ],
  [
    "Six présences confirmées",
    6,
    "Six jours actifs au compteur de la semaine.",
  ],
  ["Sept sur sept", 7, "Pas un jour manqué : sept jours actifs cette semaine."],
  ["Retour régulier", 2, "Revenez au moins 2 jours différents cette semaine."],
  ["Rythme installé", 3, "Trois journées actives maintiennent votre cadence."],
  ["Fidélité d’opérateur", 4, "Quatre jours actifs sur sept dans BlackWorld."],
  ["Présence exemplaire", 5, "Cinq journées actives d’ici dimanche soir."],
  ["Quasi-sans-faute", 6, "Six jours de jeu sur la semaine en cours."],
  ["Gardien permanent", 7, "Sept jours de présence continue dans Blackowl."],
  [
    "Double passage",
    2,
    "Passez 2 jours distincts dans Blackowl cette semaine.",
  ],
  ["Triple passage", 3, "Trois jours distincts d’activité enregistrés."],
  [
    "Quatre matins ou soirs",
    4,
    "Quatre journées actives avant le renouvellement.",
  ],
  ["Cinq jours de ronde", 5, "Effectuez vos rondes sur 5 jours distincts."],
  ["Six jours de veille", 6, "Six jours de veille active cette semaine."],
  [
    "Présence intégrale",
    7,
    "Tous les jours de la semaine couverts sans exception.",
  ],
  [
    "Régularité récompensée",
    4,
    "Quatre jours actifs valident cette quête hebdomadaire.",
  ],
];

const quartiersSecurisesHebdoThemes = [
  [
    "Trois quartiers stabilisés",
    3,
    "Sécurisez des quartiers de Blackowl 3 fois cette semaine.",
  ],
  [
    "Cinq secteurs apaisés",
    5,
    "Ramenez l’ordre dans les quartiers 5 fois cette semaine.",
  ],
  [
    "Sept zones libérées",
    7,
    "Sécurisez 7 secteurs lors d’évènements ou fusillades.",
  ],
  ["Neuf bastions calmés", 9, "Sécurisez 9 zones de quartier d’ici dimanche."],
  [
    "Douze quartiers protégés",
    12,
    "Protégez et sécurisez les quartiers 12 fois cette semaine.",
  ],
  [
    "Quinze sécurisations",
    15,
    "Atteignez 15 sécurisations de quartiers avant lundi.",
  ],
  [
    "Trois zones sous contrôle",
    3,
    "Prenez le contrôle local 3 fois sur la semaine.",
  ],
  ["Quatre foyers sécurisés", 4, "Sécurisez 4 zones disputées dans Blackowl."],
  ["Six secteurs propres", 6, "Six sécurisations de quartiers enregistrées."],
  ["Huit fronts apaisés", 8, "Huit sécurisations réussies sur sept jours."],
  [
    "Dix territoires défendus",
    10,
    "Dix sécurisations de quartiers cette semaine.",
  ],
  [
    "Onze opérations de zone",
    11,
    "Onze sécurisations locales validées avant dimanche.",
  ],
  [
    "Treize zones stables",
    13,
    "Treize sécurisations réussies dans BlackWorld.",
  ],
  [
    "Quatorze secteurs tenus",
    14,
    "Quatorze sécurisations de quartier sur la semaine.",
  ],
  [
    "Bouclier des six quartiers",
    6,
    "Six sécurisations réparties dans la métropole.",
  ],
  [
    "Ordre sur Blackowl",
    9,
    "Neuf sécurisations de zones hostiles cette semaine.",
  ],
  [
    "Stabilité durable",
    12,
    "Douze sécurisations locales avant lundi prochain.",
  ],
  ["Paix armée", 15, "Quinze sécurisations de quartier : Blackowl respire."],
  ["Quatre périmètres sûrs", 4, "Quatre périmètres sécurisés dans la semaine."],
  [
    "Cinq défenses de quartier",
    5,
    "Cinq sécurisations réussies sur sept jours.",
  ],
  ["Sept points stabilisés", 7, "Sept sécurisations de secteur cette semaine."],
  ["Huit secteurs tenus", 8, "Huit sécurisations enregistrées avant dimanche."],
  [
    "Dix périmètres libérés",
    10,
    "Dix zones libérées des hostiles cette semaine.",
  ],
  [
    "Douze bastions neutralisés",
    12,
    "Douze sécurisations de quartier accomplies.",
  ],
  [
    "Quinze victoires de secteur",
    15,
    "Quinze sécurisations : contrôle total de la semaine.",
  ],
];

const famillesHebdo = [
  ["eliminations", elimHebdoThemes, 220, 2.5, 800, 8],
  ["tirs_tete", headHebdoThemes, 240, 8, 900, 24],
  ["fusillades_resolues", fusilladeHebdoThemes, 260, 16, 950, 50],
  ["evenements_reussis", eventHebdoThemes, 290, 22, 1050, 75],
  ["batiments_explores", buildingHebdoThemes, 220, 11, 800, 35],
  ["dialogues_citoyens", dialogueHebdoThemes, 230, 12, 850, 38],
  ["jours_actifs", joursActifsHebdoThemes, 260, 75, 950, 250],
  ["quartiers_securises", quartiersSecurisesHebdoThemes, 270, 28, 1000, 85],
];

for (const [mesure, items, baseBw, stepBw, baseXp, stepXp] of famillesHebdo) {
  for (const [titre, objectif, description] of items) {
    const bw = Math.min(750, Math.round((baseBw + objectif * stepBw) / 5) * 5);
    const xp = Math.min(
      2500,
      Math.round((baseXp + objectif * stepXp) / 25) * 25
    );
    ajouter(
      hebdomadaires,
      "bw-qh",
      mesure,
      titre,
      description,
      objectif,
      bw,
      xp
    );
  }
}

function verifier(liste, attendu, etiquette) {
  if (liste.length !== attendu) {
    throw new Error(
      `${etiquette} : ${liste.length} entrées, ${attendu} attendues.`
    );
  }
  const titres = new Set(liste.map((q) => q.titre));
  const descriptions = new Set(liste.map((q) => q.description));
  const ids = new Set(liste.map((q) => q.id));
  if (titres.size !== liste.length)
    throw new Error(
      `${etiquette} : titres en double (${titres.size}/${liste.length}).`
    );
  if (descriptions.size !== liste.length)
    throw new Error(
      `${etiquette} : descriptions en double (${descriptions.size}/${liste.length}).`
    );
  if (ids.size !== liste.length)
    throw new Error(`${etiquette} : identifiants en double.`);
}

verifier(quotidiennes, 200, "quotidiennes");
verifier(hebdomadaires, 200, "hebdomadaires");

mkdirSync(DOSSIER_SORTIE, { recursive: true });
writeFileSync(
  resolve(DOSSIER_SORTIE, "quotidiennes.json"),
  `${JSON.stringify(quotidiennes, null, 2)}\n`
);
writeFileSync(
  resolve(DOSSIER_SORTIE, "hebdomadaires.json"),
  `${JSON.stringify(hebdomadaires, null, 2)}\n`
);
console.log(
  `✓ BlackWorld quêtes générées : quotidiennes=${quotidiennes.length}, hebdomadaires=${hebdomadaires.length}`
);
