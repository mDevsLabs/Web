/**
 * Précompile l'index du curriculum Quizzly (`lib/quizzly/curriculum-manifest.generated.json`)
 * afin que `obtenirIndex()` ne lise pas ~720 fichiers JSON séquentiellement à froid.
 * Les questions restent chargées à la demande par chapitre dans `obtenirQuiz()`.
 */

import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { assouplirChapitre } from "../lib/quizzly/normalize";
import {
  CHAPTER_FILES,
  type ChapterFileName,
  PROGRAM,
  SCHOOL_YEARS,
  type SchoolYear,
} from "../lib/quizzly/program";
import { chapterSchema } from "../lib/quizzly/schema";

const RACINE = path.join(process.cwd(), "lib", "quizzly", "curriculum");
const SORTIE = path.join(
  process.cwd(),
  "lib",
  "quizzly",
  "curriculum-manifest.generated.json"
);
const SORTIE_SYNTHESES = path.join(
  process.cwd(),
  "lib",
  "quizzly",
  "syntheses-manifest.generated.json"
);
const SORTIE_SYNTHESES_MJS = path.join(
  process.cwd(),
  "lib",
  "quizzly",
  "syntheses-manifest.generated.mjs"
);
const SORTIE_SYNTHESES_DTS = path.join(
  process.cwd(),
  "lib",
  "quizzly",
  "syntheses-manifest.generated.d.mts"
);

type ManifestQuiz = {
  chapterTitle: string;
  id: string;
  subjectId: string;
  subjectLabel: string;
  title: string;
  unitTitle: string;
  year: SchoolYear;
};

type ManifestChapitre = {
  id: string;
  order: number;
  title: string;
  units: {
    id: string;
    quizzes: { id: string; title: string }[];
    title: string;
  }[];
};

type ManifestMatiere = {
  chapters: ManifestChapitre[];
  id: string;
  label: string;
};

export type ManifestFicheSynthese = {
  category: "sciences" | "lettres" | "humain" | "langues" | "numerique";
  chapterFile: string;
  commonMistakes: string[];
  flashcards: Array<{
    answer: string;
    hint?: string;
    id: string;
    question: string;
  }>;
  formulaOrRule?: string;
  id: string;
  keyPoints: string[];
  mnemonic?: string;
  schoolYears: string[];
  subjectId: string;
  subjectLabel: string;
  summary: string;
  title: string;
};

export type QuizzlyCurriculumManifest = {
  generatedAt: string;
  ordreParMatiere: Record<string, string[]>;
  parAnnee: Partial<Record<SchoolYear, ManifestMatiere[]>>;
  quizzes: Record<string, ManifestQuiz>;
};

async function main() {
  const manifest: QuizzlyCurriculumManifest = {
    generatedAt: new Date().toISOString(),
    ordreParMatiere: {},
    parAnnee: {},
    quizzes: {},
  };
  const syntheses: ManifestFicheSynthese[] = [];

  let anneesPresentes = new Set<string>();
  try {
    const entrees = await readdir(RACINE, { withFileTypes: true });
    anneesPresentes = new Set(
      entrees.filter((e) => e.isDirectory()).map((e) => e.name)
    );
  } catch {
    anneesPresentes = new Set();
  }

  for (const annee of SCHOOL_YEARS) {
    if (!anneesPresentes.has(annee)) {
      continue;
    }
    const matieresAnnee: ManifestMatiere[] = [];

    for (const matiere of PROGRAM[annee]) {
      const chapitres: ManifestChapitre[] = [];

      for (const fichier of CHAPTER_FILES as readonly ChapterFileName[]) {
        const complet = path.join(RACINE, annee, matiere.id, `${fichier}.json`);
        let brut: string;
        try {
          brut = await readFile(complet, "utf8");
        } catch {
          continue;
        }
        let json: unknown;
        try {
          json = JSON.parse(brut);
        } catch {
          continue;
        }
        const parsed = chapterSchema.safeParse(assouplirChapitre(json));
        if (!parsed.success) {
          continue;
        }
        const chapitre = parsed.data;
        if (
          chapitre.year !== annee ||
          chapitre.subject !== matiere.id ||
          chapitre.order !== Number(fichier)
        ) {
          continue;
        }

        const unites = chapitre.units.map((unite) => {
          const quizzes = unite.quizzes.map((quiz) => {
            const id = `${annee}/${matiere.id}/${fichier}/${unite.id}/${quiz.id}`;
            manifest.quizzes[id] = {
              chapterTitle: chapitre.title,
              id,
              subjectId: matiere.id,
              subjectLabel: matiere.label,
              title: quiz.title,
              unitTitle: unite.title,
              year: annee,
            };
            return { id, title: quiz.title };
          });
          return { id: unite.id, quizzes, title: unite.title };
        });

        chapitres.push({
          id: chapitre.id,
          order: chapitre.order,
          title: chapitre.title,
          units: unites,
        });

        if (chapitre.summarySheet) {
          syntheses.push({
            category: chapitre.summarySheet.category ?? "lettres",
            chapterFile: fichier,
            commonMistakes: chapitre.summarySheet.commonMistakes,
            flashcards: chapitre.flashcards ?? [],
            ...(chapitre.summarySheet.formulaOrRule
              ? { formulaOrRule: chapitre.summarySheet.formulaOrRule }
              : {}),
            id: `${annee}-${matiere.id}-${fichier}`,
            keyPoints: chapitre.summarySheet.keyPoints,
            ...(chapitre.summarySheet.mnemonic
              ? { mnemonic: chapitre.summarySheet.mnemonic }
              : {}),
            schoolYears: [annee],
            subjectId: matiere.id,
            subjectLabel: matiere.label,
            summary: chapitre.summarySheet.summary,
            title: chapitre.summarySheet.title,
          });
        }
      }

      if (chapitres.length > 0) {
        chapitres.sort((a, b) => a.order - b.order);
        matieresAnnee.push({
          chapters: chapitres,
          id: matiere.id,
          label: matiere.label,
        });
        const ordre: string[] = [];
        for (const chapitre of chapitres) {
          for (const unite of chapitre.units) {
            for (const quiz of unite.quizzes) {
              ordre.push(quiz.id);
            }
          }
        }
        if (ordre.length > 0) {
          manifest.ordreParMatiere[`${annee}/${matiere.id}`] = ordre;
        }
      }
    }

    if (matieresAnnee.length > 0) {
      manifest.parAnnee[annee] = matieresAnnee;
    }
  }

  const synthesesJson = JSON.stringify(syntheses);
  const synthesesMjs = `// Fichier généré automatiquement par scripts/build-quizzly-manifest.ts — ne pas éditer à la main.\nexport const synthesesManifest = ${synthesesJson};\n`;
  const synthesesDts = `// Fichier généré automatiquement par scripts/build-quizzly-manifest.ts — ne pas éditer à la main.\nimport type { FicheSynthese } from "./synthese-data";\n\nexport declare const synthesesManifest: readonly FicheSynthese[];\n`;

  await Promise.all([
    writeFile(SORTIE, `${JSON.stringify(manifest)}\n`, "utf8"),
    writeFile(SORTIE_SYNTHESES, `${synthesesJson}\n`, "utf8"),
    writeFile(SORTIE_SYNTHESES_MJS, synthesesMjs, "utf8"),
    writeFile(SORTIE_SYNTHESES_DTS, synthesesDts, "utf8"),
  ]);
  console.log(
    `[quizzly-manifest] ${Object.keys(manifest.quizzes).length} quiz et ${syntheses.length} fiches unifiées indexés`
  );
}

main().catch((err) => {
  console.error("[quizzly-manifest] échec :", err);
  process.exit(1);
});
