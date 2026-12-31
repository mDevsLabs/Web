/**
 * Valide les chapitres Quizzly de `lib/quizzly/curriculum` AVANT génération
 * du manifeste (`scripts/build-quizzly-manifest.ts` ignore silencieusement
 * tout chapitre qui ne passe pas `chapterSchema` après réparation par
 * `normalize.ts` : ce validateur applique le schéma BRUT, sans réparation,
 * puis les règles éditoriales déduites des chapitres existants).
 *
 * Usage (depuis la racine du projet) :
 *   pnpm exec tsx scripts/validate-quizzly-curriculum.ts              # baseline : tout le curriculum, anomalies en avertissements
 *   pnpm exec tsx scripts/validate-quizzly-curriculum.ts <fichier...># baseline sur des fichiers/dossiers ciblés
 *   pnpm exec tsx scripts/validate-quizzly-curriculum.ts --strict <fichier...>
 *        # mode strict, réservé aux NOUVEAUX chapitres : les règles
 *        # éditoriales (équilibre des positions, aucun doublon intra ou
 *        # inter-chapitres, 4 flashcards, gabarit de fiche ≥ 04,
 *        # titres de quiz significatifs, 1 choix multiple à 2 réponses
 *        # par quiz) deviennent des erreurs bloquantes.
 *   ... --json                                                         # sortie machine (pour les sous-agents)
 *
 * Code de sortie : 1 si au moins une erreur, 0 sinon.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { PROGRAM, SCHOOL_YEARS, type SchoolYear } from "../lib/quizzly/program";
import { type ChapterFile, chapterSchema } from "../lib/quizzly/schema";

const RACINE = path.join(process.cwd(), "lib", "quizzly", "curriculum");

/** Catégorie de fiche attendue par matière (déduite des 720 chapitres existants). */
const CATEGORIE_PAR_MATIERE: Record<string, string> = {
  allemand: "langues",
  anglais: "langues",
  arabe: "langues",
  arts: "lettres",
  chinois: "langues",
  coreen: "langues",
  emc: "humain",
  "enseignement-scientifique": "sciences",
  espagnol: "langues",
  francais: "lettres",
  grec: "langues",
  hebreu: "langues",
  hggsp: "humain",
  "histoire-geographie": "humain",
  hlp: "lettres",
  italien: "langues",
  japonais: "langues",
  latin: "langues",
  mathematiques: "sciences",
  nsi: "numerique",
  philosophie: "lettres",
  "physique-chimie": "sciences",
  portugais: "langues",
  russe: "langues",
  "sciences-de-lingenieur": "sciences",
  "sciences-et-technologie": "sciences",
  ses: "humain",
  snt: "numerique",
  svt: "sciences",
  technologie: "numerique",
  turc: "langues",
};

const CLES_CHAPITRE = [
  "flashcards",
  "id",
  "order",
  "subject",
  "summarySheet",
  "title",
  "units",
  "year",
];
const CLES_UNITE = ["id", "order", "quizzes", "title"];
const CLES_QUIZ = ["id", "questions", "title"];
const CLES_QUESTION = [
  "correctAnswers",
  "explanation",
  "id",
  "options",
  "question",
  "type",
];
const CLES_FLASHCARD = ["answer", "hint", "id", "question"];

type Niveau = "erreur" | "avertissement";

type Probleme = {
  fichier: string;
  message: string;
  niveau: Niveau;
  regle: string;
};

type Stats = {
  chapitres: number;
  flashcards: number;
  questions: number;
  quiz: number;
  types: Record<string, number>;
  positionsSimples: Record<string, number>;
};

const args = process.argv.slice(2);
const modeStrict = args.includes("--strict");
const sortieJson = args.includes("--json");
const ciblesBrutes = args.filter((a) => !a.startsWith("--") && a !== "--all");

function normaliser(texte: string): string {
  return texte
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function clesExactes(
  objet: Record<string, unknown>,
  attendues: string[]
): string | null {
  const presentes = Object.keys(objet).sort();
  const voulues = [...attendues].sort();
  if (presentes.join("\n") === voulues.join("\n")) {
    return null;
  }
  const enTrop = presentes.filter((c) => !voulues.includes(c));
  const manquantes = voulues.filter((c) => !presentes.includes(c));
  return [
    enTrop.length ? `clés en trop : ${enTrop.join(", ")}` : "",
    manquantes.length ? `clés manquantes : ${manquantes.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" ; ");
}

function listerJson(dossier: string): string[] {
  const sortie: string[] = [];
  for (const entree of readdirSync(dossier).sort()) {
    const complet = path.join(dossier, entree);
    if (statSync(complet).isDirectory()) {
      sortie.push(...listerJson(complet));
    } else if (entree.endsWith(".json")) {
      sortie.push(complet);
    }
  }
  return sortie;
}

function resoudreCibles(): string[] {
  if (ciblesBrutes.length === 0) {
    return listerJson(RACINE);
  }
  const fichiers: string[] = [];
  for (const cible of ciblesBrutes) {
    const complet = path.resolve(process.cwd(), cible);
    if (!statSync(complet, { throwIfNoEntry: false })) {
      throw new Error(`Chemin introuvable : ${cible}`);
    }
    if (statSync(complet).isDirectory()) {
      fichiers.push(...listerJson(complet));
    } else {
      fichiers.push(complet);
    }
  }
  return fichiers.sort();
}

/** Index global des questions (texte normalisé) pour le contrôle de doublons. */
type IndexQuestions = {
  doublonsExterieurs: number;
  parTexte: Map<string, string[]>;
};

function indexerCorpus(tousLesFichiers: string[]): IndexQuestions {
  const parTexte = new Map<string, string[]>();
  let doublons = 0;
  for (const fichier of tousLesFichiers) {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(fichier, "utf8"));
    } catch {
      continue;
    }
    const chapitre = data as ChapterFile;
    const vuDansLeFichier = new Set<string>();
    for (const unite of chapitre.units ?? []) {
      for (const quiz of unite.quizzes ?? []) {
        for (const question of quiz.questions ?? []) {
          if (typeof question.question !== "string") {
            continue;
          }
          const cle = normaliser(question.question);
          if (!vuDansLeFichier.has(cle) && parTexte.has(cle)) {
            doublons += 1;
          }
          vuDansLeFichier.add(cle);
          const liste = parTexte.get(cle) ?? [];
          liste.push(fichier);
          parTexte.set(cle, liste);
        }
      }
    }
  }
  return { doublonsExterieurs: doublons, parTexte };
}

function programmeChapitre(
  annee: SchoolYear,
  matiereId: string,
  fichier: string
) {
  const matiere = PROGRAM[annee]?.find((m) => m.id === matiereId);
  return {
    matiere,
    chapitre: matiere?.chapters.find((c) => c.file === fichier),
  };
}

function validerFichier(
  fichier: string,
  index: IndexQuestions,
  problemes: Probleme[],
  stats: Stats
): void {
  const relatif = path.relative(RACINE, fichier);
  const erreur = (regle: string, message: string) =>
    problemes.push({ fichier: relatif, message, niveau: "erreur", regle });
  const avertissement = (regle: string, message: string) =>
    problemes.push({
      fichier: relatif,
      message,
      niveau: "avertissement",
      regle,
    });
  const niveauRegle = (regle: string, message: string) =>
    modeStrict ? erreur(regle, message) : avertissement(regle, message);

  let brut: unknown;
  try {
    brut = JSON.parse(readFileSync(fichier, "utf8"));
  } catch (e) {
    erreur(
      "json",
      `JSON illisible : ${e instanceof Error ? e.message : String(e)}`
    );
    return;
  }

  const parse = chapterSchema.safeParse(brut);
  if (!parse.success) {
    for (const issue of parse.error.issues) {
      erreur(
        "schema",
        `${issue.path.join(".") || "(racine)"} : ${issue.message}`
      );
    }
    return;
  }
  const chapitre = parse.data;
  stats.chapitres += 1;
  stats.flashcards += chapitre.flashcards?.length ?? 0;

  // --- Cohérence chemin <-> métadonnées <-> programme ---
  const morceaux = relatif.split(path.sep);
  const [anneeChemin, matiereChemin, fichierChemin] = morceaux;
  const numeroFichier = fichierChemin?.replace(/\.json$/, "") ?? "";
  if (
    !SCHOOL_YEARS.includes(anneeChemin as SchoolYear) ||
    morceaux.length !== 3
  ) {
    erreur(
      "chemin",
      `Chemin inattendu (année/matière/0N.json attendu) : ${relatif}`
    );
    return;
  }
  const attenduId = `${anneeChemin}-${matiereChemin}-${numeroFichier}`;
  if (chapitre.id !== attenduId) {
    erreur(
      "metadonnees",
      `id « ${chapitre.id} » ≠ « ${attenduId} » déduit du chemin`
    );
  }
  if (chapitre.year !== anneeChemin || chapitre.subject !== matiereChemin) {
    erreur(
      "metadonnees",
      `year/subject « ${chapitre.year}/${chapitre.subject} » ≠ chemin « ${anneeChemin}/${matiereChemin} »`
    );
  }
  if (chapitre.order !== Number(numeroFichier)) {
    erreur(
      "metadonnees",
      `order ${chapitre.order} ≠ numéro de fichier ${numeroFichier}`
    );
  }
  const { matiere, chapitre: spec } = programmeChapitre(
    anneeChemin as SchoolYear,
    matiereChemin,
    numeroFichier
  );
  if (spec) {
    if (chapitre.title !== spec.title) {
      niveauRegle(
        "programme-titre",
        `Titre « ${chapitre.title} » ≠ programme « ${spec.title} »`
      );
    }
    const unitesDisque = chapitre.units.map((u) => u.title).join(" | ");
    const unitesProgramme = spec.units.map((u) => u.title).join(" | ");
    if (unitesDisque !== unitesProgramme) {
      niveauRegle(
        "programme-unites",
        `Unités « ${unitesDisque} » ≠ programme « ${unitesProgramme} »`
      );
    }
  } else {
    erreur(
      "programme",
      `Aucun chapitre du programme pour ${anneeChemin}/${matiereChemin}/${numeroFichier}`
    );
  }

  // --- Clés exactes (le schéma seul autoriserait des clés inconnues sur chapitre/quiz/unité) ---
  const brutObj = brut as Record<string, unknown>;
  const ecartChapitre = clesExactes(brutObj, CLES_CHAPITRE);
  if (ecartChapitre) {
    niveauRegle("cles-chapitre", ecartChapitre);
  }

  // --- Flashcards : exactement 4, ids séquentiels ---
  if ((chapitre.flashcards?.length ?? 0) !== 4) {
    niveauRegle(
      "flashcards-nombre",
      `${chapitre.flashcards?.length ?? 0} flashcards au lieu de 4`
    );
  }
  chapitre.flashcards?.forEach((fc, i) => {
    const attendu = `${chapitre.id}-fc-${i + 1}`;
    if (fc.id !== attendu) {
      niveauRegle(
        "flashcards-id",
        `Flashcard ${i + 1} : id « ${fc.id} » ≠ « ${attendu} »`
      );
    }
    const ecart = clesExactes(
      fc as unknown as Record<string, unknown>,
      CLES_FLASHCARD
    );
    if (ecart) {
      niveauRegle("flashcards-cles", `Flashcard ${fc.id} : ${ecart}`);
    }
  });

  // --- Fiche de synthèse ---
  const fiche = chapitre.summarySheet;
  if (fiche) {
    const categorieAttendue = CATEGORIE_PAR_MATIERE[matiereChemin];
    if (categorieAttendue && fiche.category !== categorieAttendue) {
      niveauRegle(
        "fiche-categorie",
        `category « ${fiche.category} » ≠ « ${categorieAttendue} » pour ${matiereChemin}`
      );
    }
    if (Number(numeroFichier) >= 4) {
      // Gabarit strict observé sur les 384 chapitres 04–10 existants.
      if (fiche.title !== chapitre.title) {
        niveauRegle(
          "fiche-titre",
          `Fiche : titre « ${fiche.title} » ≠ titre du chapitre`
        );
      }
      const label = matiere?.label ?? matiereChemin;
      const resumeAttendu = `Synthèse de ${label} (${anneeChemin}) sur « ${chapitre.title} » : ${chapitre.units[0].title} et ${chapitre.units[1].title}.`;
      if (fiche.summary !== resumeAttendu) {
        niveauRegle(
          "fiche-resume",
          "Fiche : résumé hors gabarit « Synthèse de … »"
        );
      }
      if (fiche.keyPoints.length !== 5) {
        niveauRegle(
          "fiche-points",
          `${fiche.keyPoints.length} keyPoints au lieu de 5 (gabarit ≥ 04)`
        );
      }
      if (fiche.commonMistakes.length !== 1) {
        niveauRegle(
          "fiche-erreurs",
          `${fiche.commonMistakes.length} commonMistakes au lieu de 1 (gabarit ≥ 04)`
        );
      }
      if (fiche.formulaOrRule !== undefined || fiche.mnemonic !== undefined) {
        niveauRegle(
          "fiche-formule",
          "formulaOrRule/mnemonic présents sur un chapitre ≥ 04 (gabarit : absents)"
        );
      }
    }
  } else {
    niveauRegle("fiche-absente", "summarySheet absente");
  }

  // --- Unités, quiz, questions ---
  const textesVus = new Map<string, string>();
  const titresQuiz = new Set<string>();
  const positionsSimples = [0, 0, 0, 0];
  let questionsSimples = 0;
  let correctesPlusLongues = 0;
  let correctesPlusCourtes = 0;

  chapitre.units.forEach((unite, indexUnite) => {
    const ecartUnite = clesExactes(
      (brutObj.units as Record<string, unknown>[])[indexUnite],
      CLES_UNITE
    );
    if (ecartUnite) {
      niveauRegle("cles-unite", `Unité ${unite.id} : ${ecartUnite}`);
    }
    unite.quizzes.forEach((quiz, indexQuiz) => {
      stats.quiz += 1;
      const quizBrut = (
        (brutObj.units as { quizzes: Record<string, unknown>[] }[])[indexUnite]
          .quizzes as Record<string, unknown>[]
      )[indexQuiz];
      const ecartQuiz = clesExactes(quizBrut, CLES_QUIZ);
      if (ecartQuiz) {
        niveauRegle(
          "cles-quiz",
          `Quiz ${quiz.id} (${unite.id}) : ${ecartQuiz}`
        );
      }
      if (modeStrict) {
        if (quiz.title.trim() === "Quiz" || quiz.title.trim() === "") {
          erreur(
            "quiz-titre",
            `Quiz ${unite.id}/${quiz.id} : intitulé générique « ${quiz.title} »`
          );
        }
        if (titresQuiz.has(normaliser(quiz.title))) {
          erreur(
            "quiz-titre",
            `Quiz ${unite.id}/${quiz.id} : titre « ${quiz.title} » déjà utilisé dans le chapitre`
          );
        }
      }
      titresQuiz.add(normaliser(quiz.title));

      let multiples = 0;
      quiz.questions.forEach((question, indexQuestion) => {
        stats.questions += 1;
        stats.types[question.type] = (stats.types[question.type] ?? 0) + 1;
        const ou = `${unite.id}/${quiz.id}/${question.id}`;
        const questionBrute = (quizBrut.questions as Record<string, unknown>[])[
          indexQuestion
        ];
        const ecartQuestion = clesExactes(questionBrute, CLES_QUESTION);
        if (ecartQuestion) {
          niveauRegle("cles-question", `${ou} : ${ecartQuestion}`);
        }
        if (question.type === "multiple_choice") {
          multiples += 1;
          if (question.correctAnswers.length !== 2) {
            niveauRegle(
              "multiple-reponses",
              `${ou} : ${question.correctAnswers.length} bonnes réponses (2 attendues)`
            );
          }
        } else if (question.type === "single_choice") {
          questionsSimples += 1;
          const pos = question.correctAnswers[0];
          if (pos >= 0 && pos < 4) {
            positionsSimples[pos] += 1;
            const longueurs = question.options.map((o) => o.trim().length);
            const longueurCorrecte = longueurs[pos];
            if (
              longueurCorrecte === Math.max(...longueurs) &&
              longueurs.filter((l) => l === longueurCorrecte).length === 1
            ) {
              correctesPlusLongues += 1;
            }
            if (
              longueurCorrecte === Math.min(...longueurs) &&
              longueurs.filter((l) => l === longueurCorrecte).length === 1
            ) {
              correctesPlusCourtes += 1;
            }
            stats.positionsSimples[String(pos)] =
              (stats.positionsSimples[String(pos)] ?? 0) + 1;
          }
        } else {
          niveauRegle(
            "type-question",
            `${ou} : type « ${question.type} » hors convention (single/multiple uniquement)`
          );
        }
        if (question.explanation.trim().length < 12) {
          avertissement(
            "explication-courte",
            `${ou} : explication courte (« ${question.explanation.trim()} »)`
          );
        }
        const cleTexte = normaliser(question.question);
        if (cleTexte === "") {
          erreur("question-vide", `${ou} : énoncé vide après normalisation`);
        }
        if (textesVus.has(cleTexte)) {
          niveauRegle(
            "doublon-intra",
            `${ou} : question déjà présente dans le chapitre (${textesVus.get(cleTexte)})`
          );
        } else {
          textesVus.set(cleTexte, ou);
        }
        if (modeStrict) {
          const externes = (index.parTexte.get(cleTexte) ?? []).filter(
            (f) => path.resolve(f) !== path.resolve(fichier)
          );
          if (externes.length > 0) {
            erreur(
              "doublon-global",
              `${ou} : question déjà présente dans ${externes.length} autre(s) chapitre(s), p. ex. ${path.relative(RACINE, externes[0])}`
            );
          }
          const optionsNormalisees = question.options.map(normaliser);
          if (new Set(optionsNormalisees).size !== optionsNormalisees.length) {
            erreur(
              "options-doublons",
              `${ou} : options indistinctes après normalisation`
            );
          }
        }
      });
      if (multiples !== 1) {
        niveauRegle(
          "multiple-par-quiz",
          `Quiz ${unite.id}/${quiz.id} : ${multiples} choix multiples (1 attendu)`
        );
      }
    });
  });

  // --- Équilibre des positions de la bonne réponse (single_choice) ---
  if (questionsSimples > 0) {
    positionsSimples.forEach((compte, pos) => {
      const part = compte / questionsSimples;
      if (part > 0.4 || part < 0.1) {
        niveauRegle(
          "positions",
          `Position ${pos} : ${(part * 100).toFixed(1)} % des bonnes réponses simples (attendu ≈25 %, entre 10 % et 40 %)`
        );
      }
    });
    // --- Longueur des options : la bonne réponse ne doit pas être repérable à sa longueur ---
    const partLongue = correctesPlusLongues / questionsSimples;
    const partCourte = correctesPlusCourtes / questionsSimples;
    if (partLongue > 0.4 || partLongue < 0.1) {
      niveauRegle(
        "longueur-options",
        `Bonne réponse la plus longue dans ${(partLongue * 100).toFixed(1)} % des cas (attendu ≈25 %, entre 10 % et 40 %)`
      );
    }
    if (partCourte > 0.4 || partCourte < 0.1) {
      niveauRegle(
        "longueur-options",
        `Bonne réponse la plus courte dans ${(partCourte * 100).toFixed(1)} % des cas (attendu ≈25 %, entre 10 % et 40 %)`
      );
    }
  }
}

function main(): void {
  const corpus = listerJson(RACINE);
  const index = indexerCorpus(corpus);
  const cibles = resoudreCibles();
  const problemes: Probleme[] = [];
  const stats: Stats = {
    chapitres: 0,
    flashcards: 0,
    questions: 0,
    quiz: 0,
    types: {},
    positionsSimples: {},
  };

  for (const fichier of cibles) {
    validerFichier(fichier, index, problemes, stats);
  }

  // Doublons à l'échelle du corpus : en baseline,
  // un seul avertissement agrégé ; en strict ciblé, déjà rapporté par fichier.
  if (!modeStrict && index.doublonsExterieurs > 0) {
    problemes.push({
      fichier: "(corpus)",
      message: `${index.doublonsExterieurs} questions en double (texte normalisé) par rapport à un chapitre précédent`,
      niveau: "avertissement",
      regle: "doublon-corpus",
    });
  }
  for (const intra of problemes.filter((p) => p.regle === "doublon-intra")) {
    if (!modeStrict) {
      intra.niveau = "avertissement";
    }
  }

  const erreurs = problemes.filter((p) => p.niveau === "erreur");
  const avertissements = problemes.filter((p) => p.niveau === "avertissement");

  if (sortieJson) {
    console.log(
      JSON.stringify(
        {
          avertissements,
          erreurs,
          mode: modeStrict ? "strict" : "baseline",
          stats,
        },
        null,
        2
      )
    );
  } else {
    const mode = modeStrict ? "strict" : "baseline";
    console.log(
      `[quizzly-validate:${mode}] ${stats.chapitres} chapitres, ${stats.quiz} quiz, ${stats.questions} questions, ${stats.flashcards} flashcards — ${erreurs.length} erreur(s), ${avertissements.length} avertissement(s)`
    );
    console.log(
      `[quizzly-validate] types : ${Object.entries(stats.types)
        .map(([t, n]) => `${t}=${n}`)
        .join(", ")}`
    );
    console.log(
      `[quizzly-validate] positions de bonne réponse (single_choice) : ${[
        0, 1, 2, 3,
      ]
        .map((p) => `${p}=${stats.positionsSimples[String(p)] ?? 0}`)
        .join(", ")}`
    );
    if (erreurs.length > 0) {
      console.error(`\nERREURS (${erreurs.length}) :`);
      for (const p of erreurs.slice(0, 200)) {
        console.error(`  ✗ ${p.fichier} [${p.regle}] ${p.message}`);
      }
      if (erreurs.length > 200) {
        console.error(
          `  … ${erreurs.length - 200} erreur(s) supplémentaire(s) non affichée(s).`
        );
      }
    }
    if (avertissements.length > 0) {
      const parRegle = new Map<string, Probleme[]>();
      for (const p of avertissements) {
        parRegle.set(p.regle, [...(parRegle.get(p.regle) ?? []), p]);
      }
      console.log("\nAVERTISSEMENTS par règle :");
      for (const [regle, liste] of [...parRegle.entries()].sort(
        (a, b) => b[1].length - a[1].length
      )) {
        console.log(`  • ${regle} : ${liste.length}`);
        for (const p of liste.slice(0, 3)) {
          console.log(`      ex. ${p.fichier} — ${p.message}`);
        }
      }
    }
    if (erreurs.length === 0 && avertissements.length === 0) {
      console.log("Aucun problème relevé.");
    }
  }

  process.exitCode = erreurs.length > 0 ? 1 : 0;
}

main();
