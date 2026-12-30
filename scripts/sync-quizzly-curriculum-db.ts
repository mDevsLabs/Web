/**
 * Synchronise le curriculum Quizzly (`lib/quizzly/curriculum/**\/*.json`) dans
 * les tables PostgreSQL `QuizzlyCurriculumChapter` et `QuizzlyCurriculumQuiz`
 * afin que `obtenirIndex()` et `obtenirQuiz()` lisent directement en base
 * (sans I/O disque ni validation Zod complète sur Vercel Fluid Compute).
 *
 * Exécution : `pnpm run quizzly:sync-db`
 */

import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { dbReady } from "../lib/db/queries/connection";
import {
  quizzlyCurriculumChapter,
  quizzlyCurriculumQuiz,
} from "../lib/db/schema";
import { assouplirChapitre } from "../lib/quizzly/normalize";
import {
  CHAPTER_FILES,
  type ChapterFileName,
  PROGRAM,
  SCHOOL_YEARS,
} from "../lib/quizzly/program";
import { chapterSchema } from "../lib/quizzly/schema";

const RACINE = path.join(process.cwd(), "lib", "quizzly", "curriculum");
const BATCH_SIZE = 100;

async function main() {
  let anneesPresentes = new Set<string>();
  try {
    const entrees = await readdir(RACINE, { withFileTypes: true });
    anneesPresentes = new Set(
      entrees.filter((e) => e.isDirectory()).map((e) => e.name)
    );
  } catch {
    anneesPresentes = new Set();
  }

  const chapterRows: (typeof quizzlyCurriculumChapter.$inferInsert)[] = [];
  const quizRows: (typeof quizzlyCurriculumQuiz.$inferInsert)[] = [];

  for (const annee of SCHOOL_YEARS) {
    if (!anneesPresentes.has(annee)) {
      continue;
    }
    for (const matiere of PROGRAM[annee]) {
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

        let subjectQuizPosition = 0;
        const unitsMeta = chapitre.units.map((unite) => {
          const quizzesMeta = unite.quizzes.map((quiz) => {
            const quizId = `${annee}/${matiere.id}/${fichier}/${unite.id}/${quiz.id}`;
            const position = chapitre.order * 100 + subjectQuizPosition;
            subjectQuizPosition += 1;
            quizRows.push({
              chapterFile: fichier,
              chapterOrder: chapitre.order,
              chapterTitle: chapitre.title,
              id: quizId,
              position,
              questions: quiz.questions as unknown[],
              quizKey: quiz.id,
              subjectId: matiere.id,
              subjectLabel: matiere.label,
              title: quiz.title,
              unitId: unite.id,
              unitTitle: unite.title,
              updatedAt: new Date(),
              year: annee,
            });
            return { id: quizId, title: quiz.title };
          });
          return { id: unite.id, quizzes: quizzesMeta, title: unite.title };
        });

        chapterRows.push({
          chapterFile: fichier,
          id: chapitre.id,
          order: chapitre.order,
          subjectId: matiere.id,
          subjectLabel: matiere.label,
          title: chapitre.title,
          units: unitsMeta,
          updatedAt: new Date(),
          year: annee,
        });
      }
    }
  }

  const db = await dbReady();

  for (let i = 0; i < chapterRows.length; i += BATCH_SIZE) {
    const chunk = chapterRows.slice(i, i + BATCH_SIZE);
    await db
      .insert(quizzlyCurriculumChapter)
      .values(chunk)
      .onConflictDoUpdate({
        set: {
          chapterFile: sql`excluded."chapterFile"`,
          order: sql`excluded."order"`,
          subjectId: sql`excluded."subjectId"`,
          subjectLabel: sql`excluded."subjectLabel"`,
          title: sql`excluded."title"`,
          units: sql`excluded."units"`,
          updatedAt: new Date(),
          year: sql`excluded."year"`,
        },
        target: quizzlyCurriculumChapter.id,
      });
  }

  for (let i = 0; i < quizRows.length; i += BATCH_SIZE) {
    const chunk = quizRows.slice(i, i + BATCH_SIZE);
    await db
      .insert(quizzlyCurriculumQuiz)
      .values(chunk)
      .onConflictDoUpdate({
        set: {
          chapterFile: sql`excluded."chapterFile"`,
          chapterOrder: sql`excluded."chapterOrder"`,
          chapterTitle: sql`excluded."chapterTitle"`,
          position: sql`excluded."position"`,
          questions: sql`excluded."questions"`,
          quizKey: sql`excluded."quizKey"`,
          subjectId: sql`excluded."subjectId"`,
          subjectLabel: sql`excluded."subjectLabel"`,
          title: sql`excluded."title"`,
          unitId: sql`excluded."unitId"`,
          unitTitle: sql`excluded."unitTitle"`,
          updatedAt: new Date(),
          year: sql`excluded."year"`,
        },
        target: quizzlyCurriculumQuiz.id,
      });
  }

  console.log(
    `[quizzly-sync-db] ${chapterRows.length} chapitres et ${quizRows.length} quiz synchronisés en base.`
  );
}

main().catch((err) => {
  console.error("[quizzly-sync-db] échec :", err);
  process.exit(1);
});
