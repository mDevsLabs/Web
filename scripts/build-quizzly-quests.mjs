/**
 * Construit les catalogues de quêtes Quizzly.
 * Le JSON versionné est la source : ce script ne sert qu'à le régénérer.
 */
import { writeFileSync } from "node:fs";

const quotidien = [];
const hebdo = [];

function ajouter(
  liste,
  prefixe,
  mesure,
  titre,
  description,
  objectif,
  recompense,
  monnaie
) {
  const index = liste.length + 1;
  liste.push({
    description,
    id: `${prefixe}-${String(index).padStart(3, "0")}`,
    mesure,
    monnaie,
    objectif,
    recompense,
    titre,
  });
}

const quizJour = [
  [1, "La mise en route", "Valide un quiz avant la fin de la journée."],
  [2, "Double départ", "Enchaîne deux quiz validés aujourd'hui."],
  [3, "Trio du matin", "Trois quiz validés, et la journée est lancée."],
  [1, "Le quiz du goûter", "Un seul quiz suffit : valide-le aujourd'hui."],
  [2, "Aller-retour", "Valide un quiz, puis un second dans la foulée."],
  [3, "La petite série", "Trois validations aujourd'hui, sans te presser."],
  [1, "Premier feu vert", "Décroche une validation avant minuit."],
  [
    2,
    "Deux portes ouvertes",
    "Deux quiz validés ouvrent la suite du parcours.",
  ],
  [3, "Cap sur trois", "Vise trois quiz validés d'ici ce soir."],
  [1, "Une victoire nette", "Un quiz réussi aujourd'hui compte pour la quête."],
  [
    2,
    "Le second souffle",
    "Après un quiz validé, recommence et valide le suivant.",
  ],
  [3, "Trois coches", "Trois quiz au compteur des validations du jour."],
  [
    1,
    "Le pas du jour",
    "Aujourd'hui, une validation suffit à remplir la quête.",
  ],
  [2, "Binôme de quiz", "Valide deux quiz distincts avant la nuit."],
  [3, "Triplet gagnant", "Trois quiz validés ferment cette quête."],
  [
    1,
    "Validation éclair",
    "Un quiz réussi, et cette quête quotidienne est bouclée.",
  ],
  [2, "Deux manches", "Gagne deux validations dans la même journée."],
  [3, "La règle de trois", "Trois quiz validés, pas un de moins."],
  [1, "Le seuil du jour", "Passe le seuil : un quiz validé aujourd'hui."],
  [2, "Retour gagnant", "Valide un quiz, reviens, et valide-en un autre."],
  [3, "Trois étapes", "Chaque quiz validé avance d'un cran, jusqu'à trois."],
  [1, "Ouverture de session", "Commence par valider un quiz."],
  [2, "Deuxième carte", "Deux quiz validés tamponnent la journée."],
  [3, "Tour complet", "Trois validations bouclent le tour du jour."],
  [1, "Le quiz témoin", "Un quiz validé prouve que tu as révisé aujourd'hui."],
  [2, "Paire validée", "Deux quiz au vert avant minuit."],
  [3, "Trois feux verts", "Trois quiz validés, trois feux au vert."],
  [1, "Juste un succès", "Un succès aujourd'hui, et la quête est tenue."],
  [2, "Deux succès", "Accumule deux quiz validés dans la journée."],
  [3, "Succès en cascade", "Valide trois quiz, l'un après l'autre."],
  [
    1,
    "La coche unique",
    "Une validation, une coche, et tu passes à autre chose.",
  ],
  [2, "Double coche", "Deux coches de validation avant la fin du jour."],
  [3, "Triple coche", "Trois coches : la quête quotidienne est pleine."],
  [
    1,
    "Dernier créneau",
    "S'il ne reste qu'un quiz à valider aujourd'hui, fais-le.",
  ],
];

const fautesJour = [
  [1, "Sans une faute", "Réussis un quiz avec les dix réponses justes."],
  [2, "Deux copies blanches", "Deux sans-faute aujourd'hui, sur deux quiz."],
  [1, "La copie parfaite", "Un dix sur dix suffit pour cette quête."],
  [
    2,
    "Parfait, deux fois",
    "Renouvelle un sans-faute une seconde fois aujourd'hui.",
  ],
  [1, "Zéro erreur", "Termine un quiz sans laisser passer une erreur."],
  [2, "Deux parcours nets", "Deux quiz parfaits dans la même journée."],
  [1, "Dix sur dix", "Vise le sans-faute sur un quiz du jour."],
  [2, "La paire parfaite", "Deux dix sur dix avant minuit."],
  [1, "Aucune hésitation", "Un quiz entier, toutes les réponses justes."],
  [2, "Double perfection", "Deux quiz sans la moindre faute aujourd'hui."],
  [
    1,
    "Le sans-faute du jour",
    "Aujourd'hui, un quiz parfait remplit la quête.",
  ],
  [2, "Second sans-faute", "Après un premier parfait, signe-en un second."],
  [1, "Pleine feuille", "Les dix questions justes sur un même quiz."],
  [2, "Deux feuilles pleines", "Deux quiz à dix sur dix dans la journée."],
  [1, "Précision du jour", "Une précision totale : un quiz sans erreur."],
  [2, "Précision redoublée", "Répète l'exploit : deux sans-faute aujourd'hui."],
  [1, "Carton plein", "Un carton plein sur un quiz vaut la quête."],
  [2, "Deux cartons", "Deux cartons pleins avant la fin du jour."],
  [
    1,
    "Rien à corriger",
    "Valide un quiz que le correcteur n'a pas à reprendre.",
  ],
  [
    2,
    "Rien à reprendre, deux fois",
    "Deux quiz que tu n'as pas à recommencer pour une faute.",
  ],
  [1, "L'excellence brève", "Un seul sans-faute, et cette quête est close."],
  [2, "Excellence suivie", "Deux sans-faute d'affilée dans la journée."],
  [1, "Le quiz immaculé", "Aucune case fausse sur les dix questions."],
  [2, "Deux quiz immaculés", "Deux quiz sans case fausse aujourd'hui."],
  [1, "Justesse totale", "Toutes les réponses justes, sur un quiz."],
  [2, "Justesse confirmée", "Confirme par un second sans-faute."],
  [1, "Le plein du jour", "Fais le plein : dix bonnes réponses sur dix."],
  [2, "Deux pleins", "Deux quiz au maximum de bonnes réponses."],
  [1, "Sans rature", "Un quiz sans rature, dix réponses tenues."],
  [2, "Deux copies nettes", "Deux copies nettes, deux sans-faute."],
  [1, "L'unique parfait", "Un parfait aujourd'hui, et c'est assez."],
  [2, "Les deux parfaits", "Deux parfaits, et la quête quotidienne est faite."],
  [
    1,
    "Dernière ligne droite",
    "Finis un quiz sur une dernière ligne sans faute.",
  ],
];

const reponsesJour = [
  [
    8,
    "Huit justes",
    "Cumule huit bonnes réponses sur tes premières validations.",
  ],
  [
    12,
    "Douzaine juste",
    "Douze bonnes réponses, comptées à la première validation.",
  ],
  [
    15,
    "Quinze solides",
    "Quinze bonnes réponses aujourd'hui, sur des quiz validés.",
  ],
  [20, "Vingt au compteur", "Vingt bonnes réponses avant minuit."],
  [25, "Vingt-cinq justes", "Pousse le compteur à vingt-cinq bonnes réponses."],
  [30, "Trente réponses", "Trente bonnes réponses ferment la quête du jour."],
  [8, "Le paquet de huit", "Huit réponses justes suffisent pour aujourd'hui."],
  [
    12,
    "Trois quiz, douze justes",
    "À raison de quelques justes par quiz, atteins douze.",
  ],
  [
    15,
    "Au-delà du seuil",
    "Dépasse le simple huit sur dix : quinze justes au total.",
  ],
  [
    20,
    "Deux quiz bien remplis",
    "Deux quiz solides peuvent faire ces vingt justes.",
  ],
  [25, "La barre des vingt-cinq", "Vingt-cinq bonnes réponses sur la journée."],
  [
    30,
    "Trois quiz presque pleins",
    "Trente justes, comme trois quiz bien maîtrisés.",
  ],
  [8, "Juste assez", "Huit bonnes réponses, le minimum d'un quiz réussi."],
  [
    12,
    "Un cran de plus",
    "Douze bonnes réponses, un cran au-dessus d'un seul quiz.",
  ],
  [15, "Milieu de journée", "Quinze justes avant que la journée ne se ferme."],
  [
    20,
    "Score de journée",
    "Vingt bonnes réponses constituent le score du jour.",
  ],
  [25, "Révision appuyée", "Vingt-cinq justes demandent plus d'un quiz."],
  [
    30,
    "Grosse séance",
    "Trente bonnes réponses : une vraie séance de révision.",
  ],
  [8, "Huit coches", "Huit coches de bonnes réponses aujourd'hui."],
  [12, "Douze coches", "Douze coches, et cette quête est remplie."],
  [15, "Quinze coches", "Quinze bonnes réponses cochées sur le jour."],
  [20, "Vingt coches", "Vingt coches de réponses justes."],
  [25, "Vingt-cinq coches", "Le compteur s'arrête à vingt-cinq justes."],
  [30, "Trente coches", "Trente coches : le plafond du jour pour cette quête."],
  [8, "Première moisson", "Récolte huit bonnes réponses."],
  [12, "Moisson élargie", "Récolte douze bonnes réponses."],
  [15, "Moisson sérieuse", "Quinze bonnes réponses récoltées aujourd'hui."],
  [20, "Belle moisson", "Vingt bonnes réponses dans la journée."],
  [25, "Moisson pleine", "Vingt-cinq justes, la moisson est pleine."],
  [30, "Moisson record", "Trente bonnes réponses, le record du jour visé ici."],
  [8, "Huit étoiles", "Huit réponses qui méritent une étoile."],
  [12, "Douze étoiles", "Douze étoiles de bonnes réponses."],
  [20, "Vingt étoiles", "Vingt étoiles avant la fin du jour."],
];

const quizSemaine = [
  [4, "Quatre validations", "Valide quatre quiz pendant la semaine.", 20],
  [5, "La main de cinq", "Cinq quiz validés d'ici dimanche.", 20],
  [6, "Six au tableau", "Six validations dans la semaine.", 40],
  [
    8,
    "Huit quiz, une semaine",
    "Huit quiz validés avant la fin de la semaine.",
    40,
  ],
  [10, "Dix validations", "Dix quiz au vert sur sept jours.", 70],
  [
    12,
    "Douze marches",
    "Douze quiz validés : la marche haute de la semaine.",
    70,
  ],
  [
    4,
    "Rythme léger",
    "Quatre quiz suffisent si tu les valides cette semaine.",
    20,
  ],
  [
    5,
    "Un quiz, presque chaque jour",
    "Cinq validations réparties sur la semaine.",
    20,
  ],
  [6, "Semaine en six temps", "Six quiz validés, à ton rythme.", 40],
  [8, "Deux par créneau", "Huit validations, par exemple deux par séance.", 40],
  [10, "La dizaine", "Une dizaine de quiz validés cette semaine.", 70],
  [
    12,
    "Semaine chargée",
    "Douze quiz validés demandent de revenir souvent.",
    70,
  ],
  [4, "Le quota court", "Quatre quiz validés ferment ce quota.", 20],
  [
    5,
    "Quota de cinq",
    "Cinq validations, et la quête hebdomadaire est faite.",
    20,
  ],
  [6, "Quota de six", "Six quiz validés dans la semaine ISO.", 40],
  [8, "Quota de huit", "Huit validations avant le lundi suivant.", 40],
  [10, "Quota de dix", "Dix quiz validés, le quota ambitieux.", 70],
  [12, "Quota de douze", "Douze validations : le quota le plus long.", 70],
  [5, "Cinq portes", "Ouvre cinq quiz en les validant cette semaine.", 20],
  [8, "Huit portes", "Huit quiz validés, huit portes franchies.", 40],
];

const fautesSemaine = [
  [2, "Deux parfaits", "Deux sans-faute au cours de la semaine.", 20],
  [3, "Trois parfaits", "Trois quiz à dix sur dix cette semaine.", 40],
  [4, "Quatre parfaits", "Quatre sans-faute avant dimanche.", 70],
  [2, "Paire sans faute", "Une paire de quiz parfaits dans la semaine.", 20],
  [3, "Trio sans faute", "Trois quiz sans aucune erreur.", 40],
  [4, "Quatuor parfait", "Quatre quiz immaculés sur la semaine.", 70],
  [2, "Double dix", "Deux fois dix sur dix, pas forcément le même jour.", 20],
  [3, "Triple dix", "Trois dix sur dix dans la semaine.", 40],
  [4, "Quadruple dix", "Quatre dix sur dix : la quête difficile.", 70],
  [2, "Deux copies d'excellence", "Deux copies sans rature cette semaine.", 20],
  [
    3,
    "Trois copies d'excellence",
    "Trois quiz que tu n'as pas à reprendre.",
    40,
  ],
  [
    4,
    "Quatre copies d'excellence",
    "Quatre sans-faute, et les gemmes sont là.",
    70,
  ],
  [2, "Précision de semaine", "Deux quiz d'une précision totale.", 20],
  [3, "Précision tenue", "Tiens trois sans-faute sur sept jours.", 40],
  [4, "Précision rare", "Quatre sans-faute dans la même semaine.", 70],
  [
    2,
    "Deux cartons de semaine",
    "Deux cartons pleins avant la fin de semaine.",
    20,
  ],
  [3, "Trois cartons de semaine", "Trois cartons pleins sur la période.", 40],
  [
    4,
    "Quatre cartons de semaine",
    "Quatre cartons pleins, l'objectif haut.",
    70,
  ],
  [3, "Sans-faute répété", "Répète le sans-faute jusqu'à trois fois.", 40],
  [
    4,
    "Sans-faute installé",
    "Quatre sans-faute installent vraiment la maîtrise.",
    70,
  ],
];

const reponsesSemaine = [
  [40, "Quarante justes", "Quarante bonnes réponses sur la semaine.", 20],
  [50, "Cinquante justes", "Cinquante bonnes réponses avant dimanche.", 20],
  [60, "Soixante justes", "Soixante bonnes réponses dans la semaine.", 40],
  [
    80,
    "Quatre-vingts justes",
    "Quatre-vingts bonnes réponses, une vraie semaine de travail.",
    40,
  ],
  [100, "Cent justes", "Cent bonnes réponses : l'objectif le plus long.", 70],
  [
    40,
    "Quatre quiz solides",
    "Quarante justes, l'équivalent de quatre quiz bien tenus.",
    20,
  ],
  [
    50,
    "Cinq quiz honorables",
    "Cinquante bonnes réponses sur des premières validations.",
    20,
  ],
  [60, "Six quiz en bonne voie", "Soixante justes au fil de la semaine.", 40],
  [80, "Huit quiz nourris", "Quatre-vingts bonnes réponses cumulées.", 40],
  [100, "La centaine", "Atteins cent bonnes réponses cette semaine.", 70],
  [40, "Moisson de quarante", "Récolte quarante réponses justes.", 20],
  [50, "Moisson de cinquante", "Récolte cinquante réponses justes.", 20],
  [60, "Moisson de soixante", "Soixante justes récoltés avant lundi.", 40],
  [
    80,
    "Moisson de quatre-vingts",
    "Quatre-vingts justes, la moisson large.",
    40,
  ],
  [100, "Moisson de cent", "Cent justes : la moisson complète.", 70],
  [40, "Quarante étoiles", "Quarante étoiles de bonnes réponses.", 20],
  [60, "Soixante étoiles", "Soixante étoiles sur la semaine.", 40],
  [
    80,
    "Quatre-vingts étoiles",
    "Quatre-vingts étoiles, presque un ciel plein.",
    40,
  ],
  [100, "Cent étoiles", "Cent étoiles de réponses justes.", 70],
  [
    50,
    "Le milieu des cinquante",
    "Cinquante bonnes réponses marquent le milieu de quête.",
    20,
  ],
];

const series = [
  [3, "Trois jours de suite", "Tiens une série de trois jours.", 20],
  [5, "Cinq jours de flamme", "Une série de cinq jours cette semaine.", 40],
  [7, "La semaine entière", "Une série de sept jours, sans trou.", 70],
  [
    3,
    "La flamme courte",
    "Trois jours d'affilée avec au moins un quiz réussi.",
    20,
  ],
  [
    5,
    "La flamme longue",
    "Cinq jours d'affilée, la flamme ne s'éteint pas.",
    40,
  ],
  [7, "Flamme sans pause", "Sept jours de série : aucune journée sautée.", 70],
  [3, "Début de série", "Construis une série de trois.", 20],
  [5, "Série installée", "Installe une série de cinq jours.", 40],
  [7, "Série complète", "Sept jours de suite, la série complète.", 70],
  [3, "Trois matins", "Reviens trois jours de suite.", 20],
  [
    5,
    "Cinq retours",
    "Cinq jours de retour, sans en manquer un au milieu.",
    40,
  ],
  [
    7,
    "Sept retours",
    "Sept jours de présence, du lundi au dimanche si tu pars lundi.",
    70,
  ],
  [3, "Série de trois", "La série atteint trois.", 20],
  [5, "Série de cinq", "La série atteint cinq.", 40],
  [7, "Série de sept", "La série atteint sept.", 70],
  [3, "Ne casse pas trois", "Garde la série vivante pendant trois jours.", 20],
  [5, "Ne casse pas cinq", "Cinq jours sans laisser la série retomber.", 40],
  [7, "Ne casse pas sept", "Sept jours sans casser la série.", 70],
  [
    5,
    "Presque toute la semaine",
    "Cinq jours de série couvrent presque la semaine.",
    40,
  ],
  [7, "Aucun jour manqué", "Aucun jour manqué : la série vaut sept.", 70],
];

const joursActifs = [
  [2, "Deux jours ouverts", "Réussis un quiz sur deux jours distincts.", 20],
  [3, "Trois jours ouverts", "Trois jours avec au moins un quiz réussi.", 40],
  [4, "Quatre jours ouverts", "Quatre jours actifs dans la semaine.", 40],
  [5, "Cinq jours ouverts", "Cinq jours où tu valides au moins un quiz.", 70],
  [
    2,
    "Le binôme de jours",
    "Deux journées de travail, pas forcément consécutives.",
    20,
  ],
  [
    3,
    "Trois présences",
    "Sois présent trois jours, avec un quiz réussi à chaque fois.",
    40,
  ],
  [
    4,
    "Quatre présences",
    "Quatre jours actifs, la régularité compte plus que la série.",
    40,
  ],
  [5, "Cinq présences", "Cinq jours actifs sur la semaine.", 70],
  [2, "Deux séances", "Deux jours de séance suffisent pour cette quête.", 20],
  [3, "Trois séances", "Trois jours de séance dans la semaine.", 40],
  [4, "Quatre séances", "Quatre jours où le parcours avance.", 40],
  [5, "Cinq séances", "Cinq jours d'avance sur le parcours.", 70],
  [
    2,
    "Retour le lendemain ou plus tard",
    "Un deuxième jour actif, même après une pause.",
    20,
  ],
  [3, "Trois allumages", "Allume Quizzly trois jours différents.", 40],
  [4, "Quatre allumages", "Quatre jours différents avec un quiz réussi.", 40],
  [
    5,
    "Cinq allumages",
    "Cinq jours différents, cinq quiz réussis au minimum.",
    70,
  ],
  [
    3,
    "Présence en milieu de semaine",
    "Trois jours actifs, où tu veux dans la semaine.",
    40,
  ],
  [4, "Présence élargie", "Élargis à quatre jours avec un quiz réussi.", 40],
  [5, "Présence large", "Cinq jours actifs : la quête la plus régulière.", 70],
  [2, "Deux empreintes", "Laisse deux jours marqués par un quiz réussi.", 20],
];

for (const [objectif, titre, description] of quizJour) {
  ajouter(
    quotidien,
    "qd",
    "quiz_valide",
    titre,
    description,
    objectif,
    10,
    "xp"
  );
}
for (const [objectif, titre, description] of fautesJour) {
  ajouter(
    quotidien,
    "qd",
    "sans_faute",
    titre,
    description,
    objectif,
    10,
    "xp"
  );
}
for (const [objectif, titre, description] of reponsesJour) {
  ajouter(
    quotidien,
    "qd",
    "bonnes_reponses",
    titre,
    description,
    objectif,
    10,
    "xp"
  );
}

for (const [objectif, titre, description, recompense] of quizSemaine) {
  ajouter(
    hebdo,
    "qh",
    "quiz_valide",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [objectif, titre, description, recompense] of fautesSemaine) {
  ajouter(
    hebdo,
    "qh",
    "sans_faute",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [objectif, titre, description, recompense] of reponsesSemaine) {
  ajouter(
    hebdo,
    "qh",
    "bonnes_reponses",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [objectif, titre, description, recompense] of series) {
  ajouter(
    hebdo,
    "qh",
    "serie",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [objectif, titre, description, recompense] of joursActifs) {
  ajouter(
    hebdo,
    "qh",
    "jours_actifs",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}

// ---------------------------------------------------------------------------
// Extension : +500 quêtes quotidiennes (qd-101..qd-600)
//             +500 quêtes hebdomadaires (qh-101..qh-600)
// Les 100 premières entrées de chaque catalogue restent figées pour préserver
// l'historique en base (`QuizzlyQuestDraw` et `QuizzlyQuest`).
// ---------------------------------------------------------------------------

const NB_MOTS = {
  1: "un",
  2: "deux",
  3: "trois",
  4: "quatre",
  5: "cinq",
  6: "six",
  7: "sept",
  8: "huit",
  9: "neuf",
  10: "dix",
  11: "onze",
  12: "douze",
  15: "quinze",
  16: "seize",
  18: "dix-huit",
  20: "vingt",
  24: "vingt-quatre",
  25: "vingt-cinq",
  28: "vingt-huit",
  30: "trente",
  40: "quarante",
  45: "quarante-cinq",
  50: "cinquante",
  60: "soixante",
  70: "soixante-dix",
  75: "soixante-quinze",
  80: "quatre-vingts",
  90: "quatre-vingt-dix",
  100: "cent",
};

function motNombre(n) {
  return NB_MOTS[n] ?? String(n);
}

function maj(texte) {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// 56 thèmes × 3 niveaux (168 candidats, on en prend 166) pour quiz_valide quotidien.
const THEMES_QUIZ_JOUR = [
  [
    "matinal",
    "Réveil studieux",
    "Double réveil studieux",
    "Triple réveil studieux",
    "dès le matin",
  ],
  [
    "aurore",
    "Lueur d'aurore",
    "Deux lueurs d'aurore",
    "Trois lueurs d'aurore",
    "à la fraîcheur du jour",
  ],
  [
    "recre",
    "Pause de récré",
    "Deux pauses de récré",
    "Trois pauses de récré",
    "entre deux moments libres",
  ],
  [
    "midi",
    "Coup de midi",
    "Double coup de midi",
    "Triple coup de midi",
    "autour de la pause de midi",
  ],
  [
    "gouter",
    "Instant du goûter",
    "Deux instants du goûter",
    "Trois instants du goûter",
    "pendant ta pause de l'après-midi",
  ],
  [
    "crepuscule",
    "Fin d'après-midi",
    "Double fin d'après-midi",
    "Triple fin d'après-midi",
    "avant que le jour ne tombe",
  ],
  [
    "soiree",
    "Veillée studieuse",
    "Double veillée studieuse",
    "Triple veillée studieuse",
    "en fin de soirée",
  ],
  [
    "minuit",
    "Avant minuit",
    "Double étape avant minuit",
    "Triple étape avant minuit",
    "avant le passage à minuit",
  ],
  [
    "cahier",
    "Page du cahier",
    "Deux pages du cahier",
    "Trois pages du cahier",
    "sur ton cahier du jour",
  ],
  [
    "carnet",
    "Note de carnet",
    "Deux notes de carnet",
    "Trois notes de carnet",
    "dans ton carnet de révision",
  ],
  [
    "classeur",
    "Onglet du classeur",
    "Deux onglets du classeur",
    "Trois onglets du classeur",
    "pour ranger ton classeur",
  ],
  [
    "agenda",
    "Case d'agenda",
    "Deux cases d'agenda",
    "Trois cases d'agenda",
    "dans les cases de ton agenda",
  ],
  [
    "ardoise",
    "Trait d'ardoise",
    "Deux traits d'ardoise",
    "Trois traits d'ardoise",
    "sur ton ardoise de révision",
  ],
  [
    "tableau",
    "Passage au tableau",
    "Deux passages au tableau",
    "Trois passages au tableau",
    "comme au tableau de classe",
  ],
  [
    "pupitre",
    "Tour de pupitre",
    "Deux tours de pupitre",
    "Trois tours de pupitre",
    "depuis ton pupitre",
  ],
  [
    "plume",
    "Coup de plume",
    "Deux coups de plume",
    "Trois coups de plume",
    "d'une plume assurée",
  ],
  [
    "crayon",
    "Mine affûtée",
    "Deux mines affûtées",
    "Trois mines affûtées",
    "crayon en main",
  ],
  [
    "marque-page",
    "Signet posé",
    "Deux signets posés",
    "Trois signets posés",
    "avec un signet bien placé",
  ],
  [
    "fiche",
    "Fiche mémo",
    "Deux fiches mémo",
    "Trois fiches mémo",
    "pour ancrer tes fiches",
  ],
  [
    "cartable",
    "Départ du cartable",
    "Deux chapitres du cartable",
    "Trois chapitres du cartable",
    "au déballage du cartable",
  ],
  [
    "sentier",
    "Pas sur le sentier",
    "Deux pas sur le sentier",
    "Trois pas sur le sentier",
    "le long du sentier",
  ],
  [
    "piste",
    "Élan sur la piste",
    "Deux élans sur la piste",
    "Trois élans sur la piste",
    "sur ta piste d'entraînement",
  ],
  [
    "sommet",
    "Premier col",
    "Deux cols franchis",
    "Trois cols franchis",
    "en direction du sommet",
  ],
  [
    "phare",
    "Feu du phare",
    "Deux feux du phare",
    "Trois feux du phare",
    "sous la lumière du phare",
  ],
  [
    "boussole",
    "Cap de boussole",
    "Deux caps de boussole",
    "Trois caps de boussole",
    "boussole en main",
  ],
  [
    "escale",
    "Courte escale",
    "Double escale",
    "Triple escale",
    "au fil de ton voyage",
  ],
  [
    "equipage",
    "Quart d'équipage",
    "Deux quarts d'équipage",
    "Trois quarts d'équipage",
    "comme un équipage soudé",
  ],
  [
    "atelier",
    "Tour d'atelier",
    "Deux tours d'atelier",
    "Trois tours d'atelier",
    "dans ton atelier de révision",
  ],
  [
    "forge",
    "Coup de forge",
    "Deux coups de forge",
    "Trois coups de forge",
    "pour forger tes bases",
  ],
  [
    "laboratoire",
    "Essai de labo",
    "Deux essais de labo",
    "Trois essais de labo",
    "en mode laboratoire",
  ],
  [
    "observatoire",
    "Coup d'observatoire",
    "Deux coups d'observatoire",
    "Trois coups d'observatoire",
    "depuis l'observatoire",
  ],
  [
    "constellation",
    "Éclat d'étoile",
    "Deux éclats d'étoile",
    "Trois éclats d'étoile",
    "pour allumer ta constellation",
  ],
  [
    "orbite",
    "Mise en orbite",
    "Double mise en orbite",
    "Triple mise en orbite",
    "en gardant ton orbite",
  ],
  [
    "comete",
    "Passage de comète",
    "Deux passages de comète",
    "Trois passages de comète",
    "à la vitesse d'une comète",
  ],
  [
    "horloge",
    "Tic d'horloge",
    "Deux tics d'horloge",
    "Trois tics d'horloge",
    "au rythme de l'horloge",
  ],
  [
    "sablier",
    "Grain de sablier",
    "Deux grains de sablier",
    "Trois grains de sablier",
    "avant la fin du sablier",
  ],
  [
    "metronome",
    "Temps de métronome",
    "Deux temps de métronome",
    "Trois temps de métronome",
    "avec la régularité du métronome",
  ],
  [
    "relais",
    "Passage de relais",
    "Deux passages de relais",
    "Trois passages de relais",
    "comme un coureur de relais",
  ],
  [
    "sprint",
    "Sprint éclair",
    "Double sprint éclair",
    "Triple sprint éclair",
    "d'un sprint bien mené",
  ],
  [
    "foulee",
    "Belle foulée",
    "Deux belles foulées",
    "Trois belles foulées",
    "d'une foulée souple",
  ],
  [
    "verger",
    "Premier fruit",
    "Deux fruits mûrs",
    "Trois fruits mûrs",
    "comme des fruits du verger",
  ],
  [
    "charpente",
    "Poutre posée",
    "Deux poutres posées",
    "Trois poutres posées",
    "pour bâtir ta charpente",
  ],
  [
    "clef",
    "Serrure ouverte",
    "Deux serrures ouvertes",
    "Trois serrures ouvertes",
    "avec la bonne clé",
  ],
  [
    "coffre",
    "Loquet du coffre",
    "Deux loquets du coffre",
    "Trois loquets du coffre",
    "pour ouvrir le coffre",
  ],
  [
    "partition",
    "Première mesure",
    "Deux mesures justes",
    "Trois mesures justes",
    "sur ta partition du jour",
  ],
  [
    "gamme",
    "Gamme travaillée",
    "Deux gammes travaillées",
    "Trois gammes travaillées",
    "en répétant tes gammes",
  ],
  [
    "croquis",
    "Esquisse nette",
    "Deux esquisses nettes",
    "Trois esquisses nettes",
    "à grands traits nets",
  ],
  [
    "fresque",
    "Panneau de fresque",
    "Deux panneaux de fresque",
    "Trois panneaux de fresque",
    "sur la fresque du savoir",
  ],
  [
    "meridien",
    "Passage de méridien",
    "Deux méridiens franchis",
    "Trois méridiens franchis",
    "sur la carte du programme",
  ],
  [
    "brevet",
    "Réflexe examen",
    "Deux réflexes examen",
    "Trois réflexes examen",
    "pour préparer tes examens",
  ],
  [
    "echauffement",
    "Échauffement validé",
    "Double échauffement",
    "Triple échauffement",
    "pour chauffer les neurones",
  ],
  [
    "declic",
    "Le déclic",
    "Double déclic",
    "Triple déclic",
    "avec un déclic immédiat",
  ],
  [
    "ancrage",
    "Point d'ancrage",
    "Deux points d'ancrage",
    "Trois points d'ancrage",
    "pour ancrer la leçon",
  ],
  [
    "joute",
    "Assaut amical",
    "Deux assauts gagnés",
    "Trois assauts gagnés",
    "dans l'arène du savoir",
  ],
  [
    "passerelle",
    "Pont franchi",
    "Deux ponts franchis",
    "Trois ponts franchis",
    "d'une rive à l'autre",
  ],
  [
    "sillage",
    "Trace dans le sillage",
    "Deux traces dans le sillage",
    "Trois traces dans le sillage",
    "dans le sillage de Quizzy",
  ],
];

const EXTRAS_QUIZ_JOUR = [];
for (const [idx, theme] of THEMES_QUIZ_JOUR.entries()) {
  const [, t1, t2, t3, contexte] = theme;
  EXTRAS_QUIZ_JOUR.push([
    1,
    t1,
    `Valide un quiz ${contexte} pour boucler cette quête du jour.`,
  ]);
  EXTRAS_QUIZ_JOUR.push([
    2,
    t2,
    `Enchaîne deux quiz validés ${contexte} avant la fin de la journée.`,
  ]);
  if (idx < 54) {
    EXTRAS_QUIZ_JOUR.push([
      3,
      t3,
      `Complète trois quiz validés ${contexte} aujourd'hui.`,
    ]);
  }
}

// 84 thèmes × 2 niveaux (168 candidats -> 167 retenus) pour sans_faute quotidien.
const THEMES_SANS_FAUTE_JOUR = [
  ["Visée pure", "Double visée pure", "sans la moindre erreur"],
  ["Ligne claire", "Deux lignes claires", "sans aucune fausse note"],
  ["Horloger précis", "Deux coups d'horloger", "avec une précision d'horloger"],
  ["Cristal intact", "Deux cristaux intacts", "clair comme du cristal"],
  ["Miroir net", "Deux miroirs nets", "sans la moindre rayure"],
  ["Cible au centre", "Deux cibles au centre", "en plein cœur de la cible"],
  ["Main sûre", "Deux mains sûres", "d'une main totalement sûre"],
  [
    "Œil de lynx",
    "Double œil de lynx",
    "avec un œil de lynx sur chaque énoncé",
  ],
  [
    "Feuillet immaculé",
    "Deux feuillets immaculés",
    "sans une seule marque rouge",
  ],
  ["Encre pure", "Deux pages d'encre pure", "à l'encre sans bavure"],
  [
    "Zéro coquille",
    "Double zéro coquille",
    "sans laisser filtrer la moindre coquille",
  ],
  ["Note maximale", "Deux notes maximales", "en décrochant le dix sur dix"],
  ["Diamant brut", "Deux diamants nets", "tel un diamant sans défaut"],
  ["Compas exact", "Deux tracés au compas", "avec la justesse d'un compas"],
  ["Équerre droite", "Deux angles droits", "avec la droiture de l'équerre"],
  ["Flèche d'or", "Deux flèches d'or", "d'un tir droit au but"],
  ["Calme olympien", "Double calme olympien", "en gardant un calme olympien"],
  ["Sang-froid total", "Double sang-froid", "avec un sang-froid exemplaire"],
  [
    "Lecture attentive",
    "Double lecture attentive",
    "grâce à une lecture attentive",
  ],
  [
    "Esprit vif",
    "Deux éclairs d'esprit",
    "avec un esprit vif du début à la fin",
  ],
  ["Sceau d'argent", "Deux sceaux d'argent", "en scellant un sans-faute net"],
  [
    "Parchemin vierge",
    "Deux parchemins vierges",
    "sans rature sur le parchemin",
  ],
  [
    "Équilibre parfait",
    "Double équilibre parfait",
    "en tenant l'équilibre parfait",
  ],
  ["Calcul juste", "Deux calculs justes", "sans faux pas dans les réponses"],
  ["Plume sereine", "Deux plumes sereines", "d'une plume calme et assurée"],
  ["Accord pur", "Deux accords purs", "sans fausse note sur dix questions"],
  [
    "Médaille de précision",
    "Deux médailles de précision",
    "digne d'une médaille d'or",
  ],
  ["Sommet limpide", "Deux sommets limpides", "dans une limpidité totale"],
  [
    "Feuille dorée",
    "Deux feuilles dorées",
    "sur une feuille entièrement juste",
  ],
  [
    "Verdict unanime",
    "Deux verdicts unanimes",
    "dix fois approuvé sans réserve",
  ],
  ["Boussole fidèle", "Deux caps fidèles", "sans dévier d'un degré"],
  [
    "Point zéro",
    "Double point zéro",
    "avec zéro faute du premier au dixième item",
  ],
  ["Maîtrise nette", "Double maîtrise nette", "en montrant une maîtrise nette"],
  ["Plein dix", "Deux pleins dix", "en cochant toutes les bonnes cases"],
  [
    "Sans faux pas",
    "Deux parcours sans faux pas",
    "sans trébucher sur un seul piège",
  ],
  ["Brillant succès", "Deux brillants succès", "en maîtrisant chaque question"],
  ["Trait parfait", "Deux traits parfaits", "d'un seul trait irréprochable"],
  ["Pure clarté", "Double clarté", "avec une clarté sans faille"],
  ["Sérénité totale", "Double sérénité", "en répondant avec sérénité"],
  ["Justesse d'or", "Deux justesses d'or", "pour la justesse de tes choix"],
  ["Geste précis", "Deux gestes précis", "à chaque question validée"],
  ["Acier trempé", "Double acier trempé", "solide sur les dix réponses"],
  [
    "Vérification parfaite",
    "Double vérification",
    "en relisant chaque proposition",
  ],
  [
    "Harmonie complète",
    "Double harmonie",
    "dans une harmonie de dix réponses justes",
  ],
  [
    "Coup de maître",
    "Deux coups de maître",
    "comme un véritable coup de maître",
  ],
  ["Rigueur absolue", "Double rigueur", "avec une rigueur exemplaire"],
  ["Source pure", "Deux sources pures", "sans le moindre faux semblant"],
  [
    "Reflet fidèle",
    "Deux reflets fidèles",
    "fidèle à la bonne réponse à chaque fois",
  ],
  ["Lame fine", "Deux lames fines", "avec une finesse d'analyse constante"],
  ["Poids exact", "Deux poids exacts", "avec une balance exacte"],
  ["Mètre étalon", "Deux mètres étalons", "à la hauteur de la note parfaite"],
  ["Verre poli", "Deux verres polis", "avec un fini impeccable"],
  [
    "Aiguille d'or",
    "Deux aiguilles d'or",
    "précis comme une aiguille d'horloge",
  ],
  [
    "Savoir carré",
    "Double savoir carré",
    "carré sur chacune des dix questions",
  ],
  [
    "Savoir tranchant",
    "Double savoir tranchant",
    "sans laisser place au doute",
  ],
  ["Perle rare", "Deux perles rares", "aussi rare qu'une copie parfaite"],
  ["Soleil au zénith", "Double zénith", "au sommet du score maximal"],
  ["Rayon droit", "Deux rayons droits", "sans détour ni hésitation"],
  [
    "Étoile polaire",
    "Deux étoiles polaires",
    "sans fausse route jusqu'au bout",
  ],
  ["Cercle clos", "Deux cercles clos", "avec cent pour cent de réussite"],
  ["Élan propre", "Deux élans propres", "dans un exercice d'une propreté rare"],
  ["Touche finale", "Deux touches finales", "sans une ombre d'erreur"],
  ["Sceau royal", "Deux sceaux royaux", "sous le sceau de la perfection"],
  ["Fleur de lys", "Deux fleurs sans tache", "sans aucune tache au tableau"],
  ["Papier millimétré", "Deux feuilles millimétrées", "au millimètre près"],
  [
    "Saut sans faute",
    "Deux sauts sans faute",
    "franchissant chaque haie sans la toucher",
  ],
  ["Fil tendu", "Deux fils tendus", "sur le fil de l'attention parfaite"],
  ["Courbe idéale", "Deux courbes idéales", "sans creux ni accroc"],
  ["Signal limpide", "Deux signaux limpides", "d'une netteté irréprochable"],
  ["Écoute active", "Double écoute active", "attentif à chaque piège"],
  [
    "Réponse franche",
    "Deux séries franches",
    "avec dix réponses franches et justes",
  ],
  ["Plénitude du jour", "Double plénitude", "en atteignant la note pleine"],
  ["Sans bavure", "Deux copies sans bavure", "proprement, sans aucune bavure"],
  ["Finesse d'esprit", "Double finesse", "en déjouant chaque distracteur"],
  ["Vigilance d'or", "Double vigilance", "vigilant du début à la fin"],
  ["Netteté scolaire", "Double netteté", "digne des meilleurs bulletins"],
  ["Coup juste", "Deux coups justes", "frappant juste sur chaque question"],
  ["Méridienne exacte", "Deux méridiennes exactes", "à la seconde juste"],
  [
    "Partition sans erreur",
    "Deux partitions nettes",
    "sans la moindre fausse note",
  ],
  ["Bilan immaculé", "Deux bilans immaculés", "affichant un bilan immaculé"],
  ["Cœur attentif", "Double attention", "sans gaspiller un seul cœur"],
  ["Triomphe net", "Double triomphe net", "signé par un sans-faute franc"],
  ["Parcours modèle", "Deux parcours modèles", "d'une précision exemplaire"],
  [
    "Sommet sans nuage",
    "Sommet doublé sans nuage",
    "sous un ciel sans aucun nuage",
  ],
];

const EXTRAS_SANS_FAUTE_JOUR = [];
for (const [idx, [t1, t2, nuance]] of THEMES_SANS_FAUTE_JOUR.entries()) {
  EXTRAS_SANS_FAUTE_JOUR.push([
    1,
    t1,
    `Réussis un quiz à dix sur dix ${nuance}.`,
  ]);
  if (idx < 83) {
    EXTRAS_SANS_FAUTE_JOUR.push([
      2,
      t2,
      `Signe deux quiz parfaits aujourd'hui, ${nuance}.`,
    ]);
  }
}

// 16 thèmes × 11 paliers (8..30) -> 167 quêtes pour bonnes_reponses quotidien.
const OBJECTIFS_REPONSES_JOUR = [8, 10, 12, 15, 16, 18, 20, 24, 25, 28, 30];
const THEMES_REPONSES_JOUR = [
  ["perle", "perles", "f", "Enfile"],
  ["etincelle", "étincelles", "f", "Allume"],
  ["pepites", "pépites", "f", "Récolte"],
  ["marche", "marches", "f", "Gravis"],
  ["brique", "briques", "f", "Assemble"],
  ["graine", "graines", "f", "Sème"],
  ["clef", "clés", "f", "Rassemble"],
  ["eclat", "éclats", "m", "Collecte"],
  ["jalon", "jalons", "m", "Pose"],
  ["point", "points d'ancrage", "m", "Valide"],
  ["repere", "repères", "m", "Fixe"],
  ["rayon", "rayons de savoir", "m", "Accumule"],
  ["grain", "grains de mémoire", "m", "Engrange"],
  ["sceau", "sceaux de réussite", "m", "Tamponne"],
  ["feuillet", "feuillets justes", "m", "Remplis"],
  ["jeton", "jetons de maîtrise", "m", "Empile"],
];

const EXTRAS_REPONSES_JOUR = [];
for (const [, nomPluriel, , verbe] of THEMES_REPONSES_JOUR) {
  for (const objectif of OBJECTIFS_REPONSES_JOUR) {
    if (EXTRAS_REPONSES_JOUR.length >= 167) {
      break;
    }
    const nb = motNombre(objectif);
    EXTRAS_REPONSES_JOUR.push([
      objectif,
      `${maj(nb)} ${nomPluriel}`,
      `${verbe} ${nb} bonnes réponses sur tes premières validations du jour.`,
    ]);
  }
}

for (const [objectif, titre, description] of EXTRAS_QUIZ_JOUR) {
  ajouter(
    quotidien,
    "qd",
    "quiz_valide",
    titre,
    description,
    objectif,
    10,
    "xp"
  );
}
for (const [objectif, titre, description] of EXTRAS_SANS_FAUTE_JOUR) {
  ajouter(
    quotidien,
    "qd",
    "sans_faute",
    titre,
    description,
    objectif,
    10,
    "xp"
  );
}
for (const [objectif, titre, description] of EXTRAS_REPONSES_JOUR) {
  ajouter(
    quotidien,
    "qd",
    "bonnes_reponses",
    titre,
    description,
    objectif,
    10,
    "xp"
  );
}

// ---------------------------------------------------------------------------
// Hebdomadaire (+500 = 100 par mesure)
// ---------------------------------------------------------------------------

function gemmesQuizSemaine(objectif) {
  if (objectif <= 5) return 20;
  if (objectif <= 9) return 40;
  return 70;
}

function gemmesReponsesSemaine(objectif) {
  if (objectif <= 50) return 20;
  if (objectif <= 80) return 40;
  return 70;
}

// 20 thèmes × 5 paliers = 100 quêtes quiz_valide hebdomadaires
const PALIERS_QUIZ_SEMAINE = [4, 6, 8, 10, 12];
const PALIERS_QUIZ_SEMAINE_ALT = [5, 7, 9, 11, 12];
const THEMES_QUIZ_SEMAINE = [
  ["Étape hebdomadaire", "sur les sept jours de la semaine"],
  ["Tour de parcours", "tout au long du programme"],
  ["Cahier hebdo", "dans ton cahier de révision hebdomadaire"],
  ["Série de chapitres", "à travers tes matières suivies"],
  ["Cadence d'étude", "à ton propre rythme cette semaine"],
  ["Expédition scolaire", "au fil de ton expédition Quizzly"],
  ["Atelier de semaine", "dans ton atelier d'entraînement"],
  ["Carnet de route", "en cochant ton carnet de route"],
  ["Ascension régulière", "en montant marche après marche"],
  ["Bilan de semaine", "pour clôturer une semaine solide"],
  ["Session d'endurance", "en tenant l'effort sur sept jours"],
  ["Rallye du savoir", "sur les étapes du rallye hebdomadaire"],
  ["Pont vers dimanche", "d'ici dimanche soir"],
  ["Cap hebdomadaire", "en gardant le cap toute la semaine"],
  ["Boucle d'entraînement", "sur tes boucles d'entraînement"],
  ["Moisson de validations", "sur ta semaine ISO"],
  ["Relais des matières", "d'une matière à l'autre"],
  ["Sillage du parcours", "en progressant sur le parcours"],
  ["Élan hebdomadaire", "pour entretenir ton élan"],
  ["Tableau d'honneur", "pour garnir ton tableau d'honneur"],
];

const EXTRAS_QUIZ_SEMAINE = [];
for (const [idx, [baseTitre, contexte]] of THEMES_QUIZ_SEMAINE.entries()) {
  const paliers =
    idx % 2 === 0 ? PALIERS_QUIZ_SEMAINE : PALIERS_QUIZ_SEMAINE_ALT;
  for (const objectif of paliers) {
    const nb = motNombre(objectif);
    const suffixe =
      objectif === 12 && idx % 2 === 1 ? "grand format" : `${nb} quiz`;
    EXTRAS_QUIZ_SEMAINE.push([
      objectif,
      `${baseTitre} : ${suffixe}`,
      `Valide ${nb} quiz ${contexte} avant la clôture de la semaine.`,
      gemmesQuizSemaine(objectif),
    ]);
  }
}

// 34 thèmes × 3 niveaux (2, 3, 4) -> 100 quêtes sans_faute hebdomadaires
const THEMES_SANS_FAUTE_SEMAINE = [
  ["Maîtrise hebdomadaire", "avec les dix réponses justes"],
  ["Précision de semaine", "sans laisser passer une seule faute"],
  ["Constellation parfaite", "pour illuminer ta semaine"],
  ["Excellence régulière", "avec une régularité remarquable"],
  ["Copies d'or", "en rendant des copies immaculées"],
  ["Horlogerie fine", "avec la précision d'un horloger"],
  ["Cristal pur", "dans une clarté sans défaut"],
  ["Boussole d'élite", "sans jamais perdre le nord"],
  ["Tir groupé", "en plein centre de chaque cible"],
  ["Sceau d'honneur", "pour entrer au tableau d'honneur"],
  ["Plume irréprochable", "sans rature ni hésitation"],
  ["Zéro déchet", "en évitant tous les pièges"],
  ["Pleine lune", "brillant à cent pour cent"],
  ["Diamant hebdo", "sans la moindre faille"],
  ["Ligne droite", "tout droit vers la mention maximale"],
  ["Miroir parfait", "grâce à une révision attentive"],
  ["Compas d'or", "avec une rigueur exacte"],
  ["Acier pur", "de la première à la dernière question"],
  ["Calme d'examen", "en gardant ton calme sur chaque énoncé"],
  ["Sérénité hebdo", "sans précipitation ni erreur"],
  ["Équilibre d'or", "d'un bout à l'autre"],
  ["Note exemplaire", "avec dix sur dix à chaque validation visée"],
  ["Œil aiguisé", "en déjouant tous les distracteurs"],
  ["Source limpide", "sans aucune fausse note"],
  ["Coup parfait", "dès la première tentative"],
  ["Sommet net", "au plus haut niveau d'exactitude"],
  ["Accord parfait", "en harmonie sur les dix questions"],
  ["Clarté totale", "d'une netteté exemplaire"],
  ["Finesse hebdo", "avec une lecture fine des consignes"],
  ["Main ferme", "sans trembler sur la dernière question"],
  ["Garde haute", "en conservant tous tes cœurs"],
  ["Trophée de justesse", "pour célébrer ta justesse"],
  ["Podium sans faute", "en visant les sommets de ligue"],
  ["Lueur sans ombre", "sans ombre sur ton bilan"],
];

const EXTRAS_SANS_FAUTE_SEMAINE = [];
for (const [baseTitre, nuance] of THEMES_SANS_FAUTE_SEMAINE) {
  const niveaux = [
    [2, "duo", 20],
    [3, "trio", 40],
    [4, "quatuor", 70],
  ];
  for (const [objectif, nomGroupe, recompense] of niveaux) {
    if (EXTRAS_SANS_FAUTE_SEMAINE.length >= 100) {
      break;
    }
    const nb = motNombre(objectif);
    EXTRAS_SANS_FAUTE_SEMAINE.push([
      objectif,
      `${baseTitre} (${nomGroupe})`,
      `Signe ${nb} quiz sans faute cette semaine, ${nuance}.`,
      recompense,
    ]);
  }
}

// 20 thèmes × 5 paliers = 100 quêtes bonnes_reponses hebdomadaires
const PALIERS_REPONSES_SEMAINE = [40, 50, 60, 80, 100];
const PALIERS_REPONSES_SEMAINE_ALT = [45, 50, 70, 90, 100];
const THEMES_REPONSES_SEMAINE = [
  ["Bibliothèque de semaine", "dans ta bibliothèque de réussite"],
  ["Coffre de savoir", "dans ton coffre de révision"],
  ["Grenier d'or", "engrangées sur la semaine"],
  ["Compteur hebdo", "affichées au compteur hebdomadaire"],
  ["Trésor de quiz", "sur tes validations de la semaine"],
  ["Collection de justes", "collectées d'ici dimanche"],
  ["Récolte savante", "récoltées à travers tes quiz"],
  ["Bouquet d'étoiles", "brillant sur ton bilan de semaine"],
  ["Galerie de victoires", "obtenues au fil des séances"],
  ["Archive du parcours", "inscrites dans ton parcours"],
  ["Échelle de maîtrise", "gravies en première validation"],
  ["Rivière de points", "accumulées sans relâche"],
  ["Ruche studieuse", "butinées pendant la semaine"],
  ["Pépites hebdomadaires", "extraites de tes révisions"],
  ["Faisceau de réponses", "réunies sur sept jours"],
  ["Cairn du savoir", "empilées pierre après pierre"],
  ["Cartographie juste", "marquées sur ta carte scolaire"],
  ["Herbier de notions", "réunies dans ton herbier de cours"],
  ["Constellation hebdo", "allumées avant lundi matin"],
  ["Grand bilan", "pour un grand bilan de semaine"],
];

const EXTRAS_REPONSES_SEMAINE = [];
for (const [idx, [baseTitre, contexte]] of THEMES_REPONSES_SEMAINE.entries()) {
  const paliers =
    idx % 2 === 0 ? PALIERS_REPONSES_SEMAINE : PALIERS_REPONSES_SEMAINE_ALT;
  for (const objectif of paliers) {
    const nb = motNombre(objectif);
    const suffixe =
      objectif === 100 && idx % 2 === 1 ? "cap cent" : `${objectif} justes`;
    EXTRAS_REPONSES_SEMAINE.push([
      objectif,
      `${baseTitre} : ${suffixe}`,
      `Cumule ${nb} bonnes réponses ${contexte} sur tes quiz validés.`,
      gemmesReponsesSemaine(objectif),
    ]);
  }
}

// 34 thèmes × 3 niveaux (3, 5, 7) -> 100 quêtes serie hebdomadaires
const THEMES_SERIE_SEMAINE = [
  ["Flamme tenace", "en gardant la flamme allumée"],
  ["Chaîne solide", "sans rompre la chaîne quotidienne"],
  ["Rythme cardiaque", "avec un rythme régulier"],
  ["Phare continu", "sans laisser le phare s'éteindre"],
  ["Cycle solaire", "au fil des levers de soleil"],
  ["Souffle continu", "sans reprendre haleine un jour manqué"],
  ["Cadran fidèle", "en pointant présent chaque jour visé"],
  ["Cordon d'or", "en tissant une suite ininterrompue"],
  ["Pont continu", "d'une journée à la suivante"],
  ["Braise vive", "en ranimant la braise chaque jour"],
  ["Élan continu", "sans perdre ton élan quotidien"],
  ["Tige droite", "en faisant grandir ta série"],
  ["Ondes régulières", "avec une régularité sans trou"],
  ["Fil conducteur", "en suivant ton fil conducteur"],
  ["Passerelle continue", "sans sauter de journée"],
  ["Balise allumée", "avec la balise verte chaque jour"],
  ["Torche olympique", "en portant la torche sans l'éteindre"],
  ["Horloge vivante", "à l'heure chaque jour"],
  ["Méridienne continue", "au rendez-vous quotidien"],
  ["Sillage continu", "en traçant un sillage ininterrompu"],
  ["Tempo quotidien", "au tempo d'au moins un quiz par jour"],
  ["Lien quotidien", "en maintenant le lien avec tes cours"],
  ["Étoile constante", "constante dans le ciel de la semaine"],
  ["Source vive", "qui ne tarit pas de la semaine"],
  ["Courant porteur", "porté par la régularité"],
  ["Sentinelle fidèle", "toujours présente au poste"],
  ["Métronome hebdo", "au tempo sans silence"],
  ["Ruban continu", "jour après jour"],
  ["Cercle vivant", "actif au quotidien"],
  ["Force tranquille", "avec une constance calme"],
  ["Cap maintenu", "sans relâcher le cap"],
  ["Boucle quotidienne", "répétée jour après jour"],
  ["Ligne ininterrompue", "tracée d'un seul tenant"],
  ["Pacte de constance", "avec une assiduité exemplaire"],
];

const EXTRAS_SERIE_SEMAINE = [];
for (const [baseTitre, nuance] of THEMES_SERIE_SEMAINE) {
  const niveaux = [
    [3, "3 jours", 20],
    [5, "5 jours", 40],
    [7, "7 jours", 70],
  ];
  for (const [objectif, etiquette, recompense] of niveaux) {
    if (EXTRAS_SERIE_SEMAINE.length >= 100) {
      break;
    }
    const nb = motNombre(objectif);
    EXTRAS_SERIE_SEMAINE.push([
      objectif,
      `${baseTitre} — ${etiquette}`,
      `Maintiens une série de ${nb} jours consécutifs ${nuance}.`,
      recompense,
    ]);
  }
}

// 25 thèmes × 4 niveaux (2, 3, 4, 5) = 100 quêtes jours_actifs hebdomadaires
const THEMES_JOURS_SEMAINE = [
  ["Rendez-vous ouverts", "à ton rythme dans la semaine"],
  ["Calendrier actif", "sur ton calendrier hebdomadaire"],
  ["Empreintes de semaine", "en laissant ta marque sur le parcours"],
  ["Séances réparties", "même sans jours consécutifs"],
  ["Ouvertures d'étude", "avec au moins un quiz réussi"],
  ["Escales de semaine", "entre lundi et dimanche"],
  ["Passages réguliers", "en revenant régulièrement sur Quizzly"],
  ["Jours marqués", "avec une coche de validation"],
  ["Créneaux choisis", "selon tes disponibilités"],
  ["Présence souple", "sans pression sur l'enchaînement"],
  ["Touches d'étude", "au fil de la semaine"],
  ["Étapes du calendrier", "sur des journées bien réparties"],
  ["Fenêtres ouvertes", "pour garder tes acquis frais"],
  ["Visites gagnantes", "avec un succès à chaque visite"],
  ["Jalons de présence", "sur plusieurs journées"],
  ["Bornes actives", "sur la route de la semaine"],
  ["Paliers d'assiduité", "en dosant ton effort"],
  ["Repères de semaine", "pour structurer tes révisions"],
  ["Cartes pointées", "sur différents jours de la semaine"],
  ["Feux allumés", "sur ton tableau de présence"],
  ["Sommets du jour", "sur des journées séparées"],
  ["Pauses constructives", "à travers des quiz réussis"],
  ["Cycles de révision", "bien espacés dans ta semaine"],
  ["Points de passage", "sans te limiter à un seul bloc"],
  ["Traces d'assiduité", "en suivant ton propre agenda"],
];

const EXTRAS_JOURS_SEMAINE = [];
for (const [baseTitre, nuance] of THEMES_JOURS_SEMAINE) {
  const niveaux = [
    [2, "2 jours", 20],
    [3, "3 jours", 40],
    [4, "4 jours", 40],
    [5, "5 jours", 70],
  ];
  for (const [objectif, etiquette, recompense] of niveaux) {
    const nb = motNombre(objectif);
    EXTRAS_JOURS_SEMAINE.push([
      objectif,
      `${baseTitre} : ${etiquette}`,
      `Valide au moins un quiz sur ${nb} jours distincts cette semaine, ${nuance}.`,
      recompense,
    ]);
  }
}

for (const [objectif, titre, description, recompense] of EXTRAS_QUIZ_SEMAINE) {
  ajouter(
    hebdo,
    "qh",
    "quiz_valide",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [
  objectif,
  titre,
  description,
  recompense,
] of EXTRAS_SANS_FAUTE_SEMAINE) {
  ajouter(
    hebdo,
    "qh",
    "sans_faute",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [
  objectif,
  titre,
  description,
  recompense,
] of EXTRAS_REPONSES_SEMAINE) {
  ajouter(
    hebdo,
    "qh",
    "bonnes_reponses",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [objectif, titre, description, recompense] of EXTRAS_SERIE_SEMAINE) {
  ajouter(
    hebdo,
    "qh",
    "serie",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}
for (const [objectif, titre, description, recompense] of EXTRAS_JOURS_SEMAINE) {
  ajouter(
    hebdo,
    "qh",
    "jours_actifs",
    titre,
    description,
    objectif,
    recompense,
    "gemmes"
  );
}

function verifier(liste, attendu, etiquette) {
  if (liste.length !== attendu) {
    throw new Error(
      `${etiquette} : ${liste.length} entrées, ${attendu} attendues.`
    );
  }
  const titres = new Set(liste.map((quete) => quete.titre));
  const descriptions = new Set(liste.map((quete) => quete.description));
  const ids = new Set(liste.map((quete) => quete.id));
  if (titres.size !== liste.length) {
    throw new Error(`${etiquette} : titres en double.`);
  }
  if (descriptions.size !== liste.length) {
    throw new Error(`${etiquette} : descriptions en double.`);
  }
  if (ids.size !== liste.length) {
    throw new Error(`${etiquette} : identifiants en double.`);
  }
  for (const quete of liste) {
    if (quete.titre.length < 3 || quete.titre.length > 80) {
      throw new Error(`${quete.id} : longueur de titre hors borne.`);
    }
    if (quete.description.length < 8 || quete.description.length > 180) {
      throw new Error(`${quete.id} : longueur de description hors borne.`);
    }
  }
}

verifier(quotidien, 600, "quotidien");
verifier(hebdo, 600, "hebdo");

const racine = new URL("../lib/quizzly/quetes/", import.meta.url);
writeFileSync(
  new URL("quotidiennes.json", racine),
  `${JSON.stringify(quotidien, null, 2)}\n`
);
writeFileSync(
  new URL("hebdomadaires.json", racine),
  `${JSON.stringify(hebdo, null, 2)}\n`
);
console.log(`quotidiennes ${quotidien.length}, hebdomadaires ${hebdo.length}`);
