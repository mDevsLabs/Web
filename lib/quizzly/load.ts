/**
 * Lecture des chapitres JSON.
 *
 * Le parcours ne charge que les fichiers présents : une année encore en
 * cours de rédaction s'affiche sans les chapitres manquants. Les bonnes
 * réponses restent dans l'index serveur ; `versQuizPublic` les retire.
 */

import "server-only";

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import * as dbConnection from "@/lib/db/queries/connection";
import {
  quizzlyCurriculumChapter,
  quizzlyCurriculumQuiz,
} from "@/lib/db/schema";
import { assouplirChapitre } from "@/lib/quizzly/normalize";
import {
  CHAPTER_FILES,
  type ChapterFileName,
  estAnneeScolaire,
  PROGRAM,
  SCHOOL_YEARS,
  type SchoolYear,
  type SubjectSpec,
} from "@/lib/quizzly/program";
import {
  type ChapterFile,
  chapterSchema,
  type QuizQuestion,
  versQuizPublic,
} from "@/lib/quizzly/schema";

const RACINE = path.join(process.cwd(), "lib", "quizzly", "curriculum");
const MANIFESTE_CHEMIN = path.join(
  process.cwd(),
  "lib",
  "quizzly",
  "curriculum-manifest.generated.json"
);

export type LoadedQuiz = {
  chapterTitle: string;
  id: string;
  questions: QuizQuestion[];
  subjectId: string;
  subjectLabel: string;
  title: string;
  unitTitle: string;
  year: SchoolYear;
};

export type NoeudQuiz = {
  id: string;
  title: string;
};

export type NoeudUnite = {
  id: string;
  quizzes: NoeudQuiz[];
  title: string;
};

export type NoeudChapitre = {
  id: string;
  order: number;
  title: string;
  units: NoeudUnite[];
};

export type NoeudMatiere = {
  chapters: NoeudChapitre[];
  id: string;
  label: string;
};

export type CurriculumIndex = {
  ordreParMatiere: Map<string, string[]>;
  parAnnee: Map<SchoolYear, NoeudMatiere[]>;
  quizzes: Map<string, LoadedQuiz>;
};

type CacheGlobalQuizzly = {
  __quizzlyChapitres?: Map<string, ChapterFile | null>;
  __quizzlyIndex?: CurriculumIndex | null;
  __quizzlyQuizCache?: Map<string, LoadedQuiz>;
};

const globalQuizzly = globalThis as unknown as CacheGlobalQuizzly;

function cacheChapitres(): Map<string, ChapterFile | null> {
  if (!globalQuizzly.__quizzlyChapitres) {
    globalQuizzly.__quizzlyChapitres = new Map();
  }
  return globalQuizzly.__quizzlyChapitres;
}

function cacheQuizzes(): Map<string, LoadedQuiz> {
  if (!globalQuizzly.__quizzlyQuizCache) {
    globalQuizzly.__quizzlyQuizCache = new Map();
  }
  return globalQuizzly.__quizzlyQuizCache;
}

export function reinitialiserCacheCurriculum(): void {
  globalQuizzly.__quizzlyIndex = null;
  globalQuizzly.__quizzlyChapitres?.clear();
  globalQuizzly.__quizzlyQuizCache?.clear();
}

/**
 * Lit l'index du curriculum directement depuis PostgreSQL
 * (`QuizzlyCurriculumChapter`), évitant toute lecture/parsing disque des ~720
 * fichiers JSON sur Vercel Fluid Compute. Retourne `null` si la table est vide
 * ou indisponible (repli automatique vers le manifeste précompilé).
 */
async function chargerIndexDepuisBase(): Promise<CurriculumIndex | null> {
  if (process.env.VITEST) {
    return null;
  }
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (!(hasDbUrl && typeof dbConnection.getHttpDb === "function")) {
    return null;
  }
  try {
    const db = dbConnection.getHttpDb();
    const rows = await db
      .select({
        id: quizzlyCurriculumChapter.id,
        order: quizzlyCurriculumChapter.order,
        subjectId: quizzlyCurriculumChapter.subjectId,
        subjectLabel: quizzlyCurriculumChapter.subjectLabel,
        title: quizzlyCurriculumChapter.title,
        units: quizzlyCurriculumChapter.units,
        year: quizzlyCurriculumChapter.year,
      })
      .from(quizzlyCurriculumChapter)
      .orderBy(asc(quizzlyCurriculumChapter.order));

    if (rows.length === 0) {
      return null;
    }

    const parAnnee = new Map<SchoolYear, NoeudMatiere[]>();
    const ordreParMatiere = new Map<string, string[]>();
    const quizzes = new Map<string, LoadedQuiz>();

    for (const row of rows) {
      if (!estAnneeScolaire(row.year)) {
        continue;
      }
      const annee = row.year;
      const matieres = parAnnee.get(annee) ?? [];
      let noeud = matieres.find((entry) => entry.id === row.subjectId);
      if (!noeud) {
        noeud = { chapters: [], id: row.subjectId, label: row.subjectLabel };
        matieres.push(noeud);
        parAnnee.set(annee, matieres);
      }

      const rawUnits = Array.isArray(row.units)
        ? (row.units as NoeudUnite[])
        : [];
      noeud.chapters.push({
        id: row.id,
        order: row.order,
        title: row.title,
        units: rawUnits,
      });

      const cle = cleMatiere(annee, row.subjectId);
      const ordre = ordreParMatiere.get(cle) ?? [];
      for (const unite of rawUnits) {
        for (const quiz of unite.quizzes ?? []) {
          ordre.push(quiz.id);
          quizzes.set(quiz.id, {
            chapterTitle: row.title,
            id: quiz.id,
            questions: [],
            subjectId: row.subjectId,
            subjectLabel: row.subjectLabel,
            title: quiz.title,
            unitTitle: unite.title,
            year: annee,
          });
        }
      }
      if (ordre.length > 0) {
        ordreParMatiere.set(cle, ordre);
      }
    }

    return { ordreParMatiere, parAnnee, quizzes };
  } catch {
    return null;
  }
}

/**
 * Lit un quiz directement depuis PostgreSQL (`QuizzlyCurriculumQuiz`) par sa
 * clé primaire (1 requête indexée, zéro lecture JSON ni validation Zod à froid).
 */
async function obtenirQuizDepuisBase(id: string): Promise<LoadedQuiz | null> {
  if (process.env.VITEST) {
    return null;
  }
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (!(hasDbUrl && typeof dbConnection.getHttpDb === "function")) {
    return null;
  }
  try {
    const db = dbConnection.getHttpDb();
    const [row] = await db
      .select({
        chapterTitle: quizzlyCurriculumQuiz.chapterTitle,
        id: quizzlyCurriculumQuiz.id,
        questions: quizzlyCurriculumQuiz.questions,
        subjectId: quizzlyCurriculumQuiz.subjectId,
        subjectLabel: quizzlyCurriculumQuiz.subjectLabel,
        title: quizzlyCurriculumQuiz.title,
        unitTitle: quizzlyCurriculumQuiz.unitTitle,
        year: quizzlyCurriculumQuiz.year,
      })
      .from(quizzlyCurriculumQuiz)
      .where(eq(quizzlyCurriculumQuiz.id, id))
      .limit(1);
    if (!(row && estAnneeScolaire(row.year) && Array.isArray(row.questions))) {
      return null;
    }
    return {
      chapterTitle: row.chapterTitle,
      id: row.id,
      questions: row.questions as QuizQuestion[],
      subjectId: row.subjectId,
      subjectLabel: row.subjectLabel,
      title: row.title,
      unitTitle: row.unitTitle,
      year: row.year,
    };
  } catch {
    return null;
  }
}

type ManifesteJson = {
  ordreParMatiere?: Record<string, string[]>;
  parAnnee?: Partial<Record<SchoolYear, NoeudMatiere[]>>;
  quizzes?: Record<
    string,
    {
      chapterTitle: string;
      id: string;
      subjectId: string;
      subjectLabel: string;
      title: string;
      unitTitle: string;
      year: SchoolYear;
    }
  >;
};

async function chargerIndexDepuisManifeste(): Promise<CurriculumIndex | null> {
  let brut: string;
  try {
    brut = await readFile(MANIFESTE_CHEMIN, "utf8");
  } catch {
    return null;
  }
  try {
    const manifeste = JSON.parse(brut) as ManifesteJson;
    if (
      !manifeste.parAnnee ||
      !manifeste.ordreParMatiere ||
      !manifeste.quizzes
    ) {
      return null;
    }
    const parAnnee = new Map<SchoolYear, NoeudMatiere[]>();
    for (const [annee, matieres] of Object.entries(manifeste.parAnnee)) {
      if (estAnneeScolaire(annee) && Array.isArray(matieres)) {
        parAnnee.set(annee, matieres);
      }
    }
    const ordreParMatiere = new Map<string, string[]>(
      Object.entries(manifeste.ordreParMatiere)
    );
    const quizzes = new Map<string, LoadedQuiz>();
    for (const [id, meta] of Object.entries(manifeste.quizzes)) {
      quizzes.set(id, {
        ...meta,
        questions: [],
      });
    }
    return { ordreParMatiere, parAnnee, quizzes };
  } catch {
    return null;
  }
}

function cleMatiere(annee: SchoolYear, matiereId: string): string {
  return `${annee}/${matiereId}`;
}

export function identifiantQuiz(
  annee: string,
  matiereId: string,
  fichier: string,
  unite: string,
  quiz: string
): string {
  return `${annee}/${matiereId}/${fichier}/${unite}/${quiz}`;
}

const QUIZ_ID =
  /^(6e|5e|4e|3e|2nde|1ere|terminale)\/([a-z0-9-]+)\/(0[1-9]|10)\/(u1|u2)\/(q(?:0[1-9]|10))$/;

function estFichierChapitre(valeur: string): valeur is ChapterFileName {
  return (CHAPTER_FILES as readonly string[]).includes(valeur);
}

export function analyserIdentifiantQuiz(id: string): {
  fichier: ChapterFileName;
  matiereId: string;
  quiz: string;
  unite: "u1" | "u2";
  year: SchoolYear;
} | null {
  const trouve = QUIZ_ID.exec(id);
  if (!trouve) {
    return null;
  }
  const year = trouve[1];
  if (!year || !estAnneeScolaire(year)) {
    return null;
  }
  const matiereId = trouve[2];
  const fichier = trouve[3];
  const unite = trouve[4];
  const quiz = trouve[5];
  if (!matiereId || !fichier || !unite || !quiz) {
    return null;
  }
  if (!estFichierChapitre(fichier)) {
    return null;
  }
  if (unite !== "u1" && unite !== "u2") {
    return null;
  }
  return { fichier, matiereId, quiz, unite, year };
}

function integrerChapitre(
  index: CurriculumIndex,
  annee: SchoolYear,
  matiere: SubjectSpec,
  fichier: ChapterFileName,
  chapitre: ChapterFile
): void {
  if (
    chapitre.year !== annee ||
    chapitre.subject !== matiere.id ||
    chapitre.order !== Number(fichier)
  ) {
    console.error(
      `Quizzly : ${annee}/${matiere.id}/${fichier}.json ne correspond pas à son chemin.`
    );
    return;
  }
  const matieres = index.parAnnee.get(annee) ?? [];
  let noeud = matieres.find((entree) => entree.id === matiere.id);
  if (!noeud) {
    noeud = { chapters: [], id: matiere.id, label: matiere.label };
    matieres.push(noeud);
    index.parAnnee.set(annee, matieres);
  }
  const uniteNoeuds: NoeudUnite[] = [];
  for (const unite of chapitre.units) {
    const quizzes: NoeudQuiz[] = [];
    for (const quiz of unite.quizzes) {
      const id = identifiantQuiz(annee, matiere.id, fichier, unite.id, quiz.id);
      index.quizzes.set(id, {
        chapterTitle: chapitre.title,
        id,
        questions: quiz.questions,
        subjectId: matiere.id,
        subjectLabel: matiere.label,
        title: quiz.title,
        unitTitle: unite.title,
        year: annee,
      });
      quizzes.push({ id, title: quiz.title });
    }
    uniteNoeuds.push({ id: unite.id, quizzes, title: unite.title });
  }
  noeud.chapters.push({
    id: chapitre.id,
    order: chapitre.order,
    title: chapitre.title,
    units: uniteNoeuds,
  });
  noeud.chapters.sort((a, b) => a.order - b.order);
}

async function lireChapitre(
  annee: SchoolYear,
  matiereId: string,
  fichier: ChapterFileName
): Promise<ChapterFile | null> {
  const complet = path.join(RACINE, annee, matiereId, `${fichier}.json`);
  const relatif = path.relative(RACINE, complet);
  if (relatif.startsWith("..") || path.isAbsolute(relatif)) {
    return null;
  }
  let brut: string;
  try {
    brut = await readFile(complet, "utf8");
  } catch {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(brut);
  } catch (erreur) {
    console.error(`Quizzly : JSON illisible ${relatif}`, erreur);
    return null;
  }
  const parsed = chapterSchema.safeParse(assouplirChapitre(json));
  if (!parsed.success) {
    console.error(
      `Quizzly : chapitre refusé ${relatif}`,
      parsed.error.issues[0]
    );
    return null;
  }
  return parsed.data;
}

async function construireIndex(): Promise<CurriculumIndex> {
  const index: CurriculumIndex = {
    ordreParMatiere: new Map(),
    parAnnee: new Map(),
    quizzes: new Map(),
  };
  let anneesPresentes = new Set<string>();
  try {
    const entrees = await readdir(RACINE, { withFileTypes: true });
    anneesPresentes = new Set(
      entrees
        .filter((entree) => entree.isDirectory())
        .map((entree) => entree.name)
    );
  } catch {
    anneesPresentes = new Set();
  }
  for (const annee of SCHOOL_YEARS) {
    if (!anneesPresentes.has(annee)) {
      continue;
    }
    for (const matiere of PROGRAM[annee]) {
      for (const fichier of CHAPTER_FILES) {
        const chapitre = await lireChapitre(annee, matiere.id, fichier);
        if (chapitre) {
          integrerChapitre(index, annee, matiere, fichier, chapitre);
        }
      }
      const ordre: string[] = [];
      const noeud = index.parAnnee
        .get(annee)
        ?.find((entree) => entree.id === matiere.id);
      if (noeud) {
        for (const chapitre of noeud.chapters) {
          for (const unite of chapitre.units) {
            for (const quiz of unite.quizzes) {
              ordre.push(quiz.id);
            }
          }
        }
      }
      if (ordre.length > 0) {
        index.ordreParMatiere.set(cleMatiere(annee, matiere.id), ordre);
      }
    }
  }
  return index;
}

async function lireChapitreAvecCache(
  annee: SchoolYear,
  matiereId: string,
  fichier: ChapterFileName
): Promise<ChapterFile | null> {
  const cle = `${annee}/${matiereId}/${fichier}`;
  const cache = cacheChapitres();
  if (cache.has(cle)) {
    return cache.get(cle) ?? null;
  }
  const chapitre = await lireChapitre(annee, matiereId, fichier);
  if (chapitre) {
    cache.set(cle, chapitre);
  }
  return chapitre;
}

export async function obtenirIndex(): Promise<CurriculumIndex> {
  if (globalQuizzly.__quizzlyIndex) {
    return globalQuizzly.__quizzlyIndex;
  }
  const depuisBase = await chargerIndexDepuisBase();
  if (depuisBase) {
    globalQuizzly.__quizzlyIndex = depuisBase;
    return depuisBase;
  }
  const depuisManifeste = await chargerIndexDepuisManifeste();
  if (depuisManifeste) {
    globalQuizzly.__quizzlyIndex = depuisManifeste;
    return depuisManifeste;
  }
  const index = await construireIndex();
  globalQuizzly.__quizzlyIndex = index;
  return index;
}

export async function obtenirQuiz(id: string): Promise<LoadedQuiz | null> {
  const analyse = analyserIdentifiantQuiz(id);
  if (!analyse) {
    return null;
  }
  const qCache = cacheQuizzes();
  const cached = qCache.get(id);
  if (cached) {
    return cached;
  }
  const spec = PROGRAM[analyse.year]?.find(
    (matiere) => matiere.id === analyse.matiereId
  );
  if (!spec) {
    return null;
  }
  const depuisBase = await obtenirQuizDepuisBase(id);
  if (depuisBase) {
    if (qCache.size >= 256) {
      const oldest = qCache.keys().next().value;
      if (oldest !== undefined) {
        qCache.delete(oldest);
      }
    }
    qCache.set(id, depuisBase);
    return depuisBase;
  }
  const chapitre = await lireChapitreAvecCache(
    analyse.year,
    analyse.matiereId,
    analyse.fichier
  );
  if (!chapitre) {
    return null;
  }
  const unite = chapitre.units.find((u) => u.id === analyse.unite);
  const quiz = unite?.quizzes.find((q) => q.id === analyse.quiz);
  if (!unite || !quiz) {
    return null;
  }
  const loaded: LoadedQuiz = {
    chapterTitle: chapitre.title,
    id,
    questions: quiz.questions,
    subjectId: spec.id,
    subjectLabel: spec.label,
    title: quiz.title,
    unitTitle: unite.title,
    year: analyse.year,
  };
  if (qCache.size >= 256) {
    const oldest = qCache.keys().next().value;
    if (oldest !== undefined) {
      qCache.delete(oldest);
    }
  }
  qCache.set(id, loaded);
  return loaded;
}

export function quizPublic(quiz: LoadedQuiz) {
  return versQuizPublic(quiz);
}

export function precedentQuiz(
  index: CurriculumIndex,
  id: string
): string | null {
  const analyse = analyserIdentifiantQuiz(id);
  if (!analyse) {
    return null;
  }
  const ordre = index.ordreParMatiere.get(
    cleMatiere(analyse.year, analyse.matiereId)
  );
  if (!ordre) {
    return null;
  }
  const position = ordre.indexOf(id);
  if (position <= 0) {
    return null;
  }
  return ordre[position - 1] ?? null;
}

export function suivantQuiz(index: CurriculumIndex, id: string): string | null {
  const analyse = analyserIdentifiantQuiz(id);
  if (!analyse) {
    return null;
  }
  const ordre = index.ordreParMatiere.get(
    cleMatiere(analyse.year, analyse.matiereId)
  );
  if (!ordre) {
    return null;
  }
  const position = ordre.indexOf(id);
  if (position < 0) {
    return null;
  }
  return ordre[position + 1] ?? null;
}
