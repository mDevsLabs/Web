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

export function appendExtraQuests({ ajouter, quotidien, hebdo }) {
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
    [
      "Horloger précis",
      "Deux coups d'horloger",
      "avec une précision d'horloger",
    ],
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
    [
      "Maîtrise nette",
      "Double maîtrise nette",
      "en montrant une maîtrise nette",
    ],
    ["Plein dix", "Deux pleins dix", "en cochant toutes les bonnes cases"],
    [
      "Sans faux pas",
      "Deux parcours sans faux pas",
      "sans trébucher sur un seul piège",
    ],
    [
      "Brillant succès",
      "Deux brillants succès",
      "en maîtrisant chaque question",
    ],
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
    [
      "Élan propre",
      "Deux élans propres",
      "dans un exercice d'une propreté rare",
    ],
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
    [
      "Sans bavure",
      "Deux copies sans bavure",
      "proprement, sans aucune bavure",
    ],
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
  for (const [
    idx,
    [baseTitre, contexte],
  ] of THEMES_REPONSES_SEMAINE.entries()) {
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

  for (const [
    objectif,
    titre,
    description,
    recompense,
  ] of EXTRAS_QUIZ_SEMAINE) {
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
  for (const [
    objectif,
    titre,
    description,
    recompense,
  ] of EXTRAS_SERIE_SEMAINE) {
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
  for (const [
    objectif,
    titre,
    description,
    recompense,
  ] of EXTRAS_JOURS_SEMAINE) {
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
}
