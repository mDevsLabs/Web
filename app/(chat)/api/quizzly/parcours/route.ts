import { desc, eq } from "drizzle-orm";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { dbReady, getDb } from "@/lib/db/queries";
import { quizzlyQuizAttempt } from "@/lib/db/schema";
import { obtenirIndex } from "@/lib/quizzly/load";
import {
  calculerMaitriseChapitres,
  type MasteryChapterInput,
  recommanderProchaineLecon,
} from "@/lib/quizzly/mastery";
import { estAnneeScolaire, SCHOOL_YEARS } from "@/lib/quizzly/program";
import {
  idsOuverts,
  progressionPasse,
  resumeQuizzly,
} from "@/lib/quizzly/queries";
import { matiereSuivie } from "@/lib/quizzly/subjects";

export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const url = new URL(request.url);
    const demande = url.searchParams.get("year");
    const [resume, index, passes] = await Promise.all([
      resumeQuizzly(session.userId, session.user),
      obtenirIndex(),
      progressionPasse(session.userId),
    ]);
    const year =
      demande && estAnneeScolaire(demande) ? demande : resume.schoolYear;
    const bruts = index.parAnnee.get(year) ?? [];
    const sujets =
      year === resume.schoolYear
        ? bruts.filter((matiere) => matiereSuivie(resume.subjects, matiere.id))
        : bruts;

    await dbReady();
    const recentAttempts = await getDb()
      .select({
        correctCount: quizzlyQuizAttempt.correctCount,
        quizId: quizzlyQuizAttempt.quizId,
        totalCount: quizzlyQuizAttempt.totalCount,
      })
      .from(quizzlyQuizAttempt)
      .where(eq(quizzlyQuizAttempt.userId, session.userId))
      .orderBy(desc(quizzlyQuizAttempt.completedAt))
      .limit(250);

    const chapterInputs: MasteryChapterInput[] = [];
    const quizTitles = new Map<string, string>();
    for (const matiere of sujets) {
      for (const chapitre of matiere.chapters) {
        const quizIds: string[] = [];
        for (const unite of chapitre.units) {
          for (const qz of unite.quizzes) {
            quizIds.push(qz.id);
            quizTitles.set(qz.id, qz.title);
          }
        }
        chapterInputs.push({
          chapterOrder: chapitre.order,
          chapterTitle: chapitre.title,
          quizIds,
          subjectId: matiere.id,
          subjectLabel: matiere.label,
        });
      }
    }

    const maitrises = calculerMaitriseChapitres({
      attempts: recentAttempts,
      chapters: chapterInputs,
      passedIds: passes,
    });
    const maitriseParChapitre = new Map(
      maitrises.map((m) => [`${m.subjectId}:${m.chapterOrder}`, m])
    );

    const subjects = sujets.map((matiere) => {
      const ouverts = idsOuverts(index, year, matiere.id, passes);
      return {
        ...matiere,
        chapters: matiere.chapters.map((chapitre, chapIndex) => {
          const prevChap =
            chapIndex > 0 ? matiere.chapters[chapIndex - 1] : null;
          const prevMaitrise = prevChap
            ? (maitriseParChapitre.get(`${matiere.id}:${prevChap.order}`)
                ?.masteryPercent ?? 0)
            : 0;
          const premiereUnite = chapitre.units[0];
          const premierQuizDuChapitre = premiereUnite?.quizzes[0]?.id;
          const deblocageParCompetence =
            prevMaitrise >= 85 && premierQuizDuChapitre
              ? new Set([premierQuizDuChapitre])
              : new Set<string>();
          const m = maitriseParChapitre.get(`${matiere.id}:${chapitre.order}`);
          return {
            ...chapitre,
            masteryPercent: m?.masteryPercent ?? 0,
            units: chapitre.units.map((unite) => ({
              ...unite,
              quizzes: unite.quizzes.map((quiz) => ({
                ...quiz,
                passed: passes.has(quiz.id),
                unlocked:
                  ouverts.has(quiz.id) || deblocageParCompetence.has(quiz.id),
              })),
            })),
          };
        }),
      };
    });

    const recommendation = recommanderProchaineLecon({
      attempts: recentAttempts,
      chapitres: maitrises,
      quizTitles,
    });

    return Response.json(
      {
        recommendation,
        schoolYear: resume.schoolYear,
        subjects,
        year,
        yearChosen: resume.yearChosen,
        years: SCHOOL_YEARS,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET /api/quizzly/parcours", error);
    return errorResponse("database_error");
  }
}
