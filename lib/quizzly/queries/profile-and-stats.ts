/**
 * Progression Quizzly, par compte.
 *
 * Cœurs, gemmes, série et quêtes sont décidés ici, dans une transaction
 * qui verrouille la ligne du profil. Le client envoie des réponses ;
 * il n'envoie ni score, ni récompense.
 */

import "server-only";

import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { MaiUser } from "@/lib/auth/session";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  type QuizzlyProfile,
  quizzlyAchievement,
  quizzlyLeagueSeat,
  quizzlyProfile,
  quizzlyQuizProgress,
} from "@/lib/db/schema";
import {
  type ContexteSucces,
  etatsSucces,
  evaluerSucces,
  type SuccesDebloque,
  type SuccesVue,
  succesParId,
} from "@/lib/quizzly/achievements";
import { COACH_TENTATIVES_MAX } from "@/lib/quizzly/coach";
import { lireNomAffiche } from "@/lib/quizzly/display-name";
import {
  assurerSiege,
  cloreLiguesEchues,
  xpSemaine,
} from "@/lib/quizzly/league-store";
import { type LeagueId, ligueOuBronze } from "@/lib/quizzly/leagues";
import {
  analyserIdentifiantQuiz,
  type CurriculumIndex,
  obtenirIndex,
} from "@/lib/quizzly/load";
import { estAnneeScolaire, type SchoolYear } from "@/lib/quizzly/program";
import {
  jourParis,
  niveauDepuisXp,
  normaliserCosmetiques,
  offreDuJourDisponible,
  recordSerie,
  regeneratedHearts,
  semaineIso,
  verifierExpirationSerie,
} from "@/lib/quizzly/rules";
import type { QuizzlyGift } from "@/lib/quizzly/shop";
import {
  calculerStatistiques,
  contexteDepuisStatistiques,
  type LigneProgression,
  type StatistiquesQuizzly,
} from "@/lib/quizzly/statistics";
import { normaliserMatieres } from "@/lib/quizzly/subjects";

export type ResumeQuizzly = {
  avatarUrl: string | null;
  dailyGiftClaimed: boolean;
  displayName: string;
  equippedBadge: string | null;
  equippedFrame: string | null;
  equippedTitle: string | null;
  gems: number;
  giftsReceived?: QuizzlyGift[];
  hearts: number;
  heartsUpdatedAt: string;
  league: LeagueId;
  leagueShieldWeek: string | null;
  modelId: string | null;
  niveau: number;
  ownedBadges: string[];
  ownedFrames: string[];
  ownedTitles: string[];
  pendingFriends: number;
  schoolYear: SchoolYear;
  streakBest: number;
  streakCount: number;
  streakFreezes: number;
  streakLastDay: string | null;
  subjects: string[];
  username: string;
  weekKey: string;
  weeklyXp: number;
  xp: number;
  xpBoostUntil: string | null;
  xpDansPalier: number;
  xpPalier: number;
  yearChosen: boolean;
};

export type ResultatQuiz = {
  correctCount: number;
  gemsAwarded: number;
  hearts: number;
  nextQuizId: string | null;
  passed: boolean;
  results: {
    correct: boolean;
    expectedIndexes: number[];
    explanation: string;
    givenIndexes: number[];
    questionId: string;
  }[];
  streakCount: number;
  streakExtended: boolean;
  streakFreezeUsed: boolean;
  totalCount: number;
  xpAwarded: number;
  /** Succès débloqués par cette tentative, déjà horodatés en base. */
  newAchievements: SuccesDebloque[];
};

export type QueteVue = {
  claimed: boolean;
  description: string;
  key: string;
  label: string;
  monnaie: "gemmes" | "xp";
  progress: number;
  reward: number;
  scope: "daily" | "weekly";
  target: number;
};

type QuizzlyTx = Parameters<
  Parameters<ReturnType<typeof getDb>["transaction"]>[0]
>[0];

export async function ajouterXpSemaineDansTx(
  tx: QuizzlyTx,
  userId: string,
  weekKey: string,
  xp: number
): Promise<void> {
  if (xp <= 0) {
    return;
  }
  await tx
    .update(quizzlyLeagueSeat)
    .set({
      weeklyXp: sql`${quizzlyLeagueSeat.weeklyXp} + ${xp}`,
    })
    .where(
      and(
        eq(quizzlyLeagueSeat.userId, userId),
        eq(quizzlyLeagueSeat.weekKey, weekKey)
      )
    );
}

export async function assurerProfil(userId: string): Promise<QuizzlyProfile> {
  await dbReady();
  const db = getDb();
  // Lecture d'abord : le profil existe dans le cas courant, donc 1 requête au
  // lieu de 2 (INSERT ON CONFLICT + SELECT). L'insertion n'a lieu qu'à la
  // première visite.
  let [ligne] = await db
    .select()
    .from(quizzlyProfile)
    .where(eq(quizzlyProfile.userId, userId))
    .limit(1);
  if (!ligne) {
    [ligne] = await db
      .insert(quizzlyProfile)
      .values({ userId })
      .onConflictDoNothing({ target: quizzlyProfile.userId })
      .returning();
    if (!ligne) {
      // Course improbable (deux requêtes simultanées) : relecture.
      [ligne] = await db
        .select()
        .from(quizzlyProfile)
        .where(eq(quizzlyProfile.userId, userId))
        .limit(1);
    }
  }
  if (!ligne) {
    throw new Error("Profil Quizzly illisible.");
  }
  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  const regen = regeneratedHearts(
    ligne.hearts,
    ligne.heartsUpdatedAt,
    maintenant
  );
  const expiration = verifierExpirationSerie(
    {
      streakCount: ligne.streakCount,
      streakFreezes: ligne.streakFreezes,
      streakLastDay: ligne.streakLastDay,
    },
    aujourdhui
  );

  if (!regen.changed && !expiration.expiree) {
    return ligne;
  }

  const modifications: Partial<typeof quizzlyProfile.$inferInsert> = {
    updatedAt: maintenant,
  };
  if (regen.changed) {
    modifications.hearts = regen.hearts;
    modifications.heartsUpdatedAt = regen.heartsUpdatedAt;
  }
  if (expiration.expiree) {
    modifications.streakCount = 0;
  }

  const [miseAJour] = await db
    .update(quizzlyProfile)
    .set(modifications)
    .where(eq(quizzlyProfile.userId, userId))
    .returning();
  return (
    miseAJour ?? (expiration.expiree ? { ...ligne, streakCount: 0 } : ligne)
  );
}

export async function resumeQuizzly(
  userId: string,
  repli: Pick<MaiUser, "avatarUrl" | "username">
): Promise<ResumeQuizzly> {
  await cloreLiguesEchues();
  const [profil, nom] = await Promise.all([
    assurerProfil(userId),
    lireNomAffiche(repli),
  ]);
  await assurerSiege(userId);
  const aujourdhui = jourParis(new Date());
  const semaine = semaineIso(aujourdhui);
  const hebdo = await xpSemaine(userId, semaine);
  const cosmetiques = normaliserCosmetiques(profil.cosmetics);
  const annee = estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  const niveau = niveauDepuisXp(profil.xp);
  return {
    avatarUrl: nom.avatarUrl,
    dailyGiftClaimed: !offreDuJourDisponible(profil.lastDailyGift, aujourdhui),
    displayName: nom.displayName,
    equippedBadge: cosmetiques.equippedBadge ?? null,
    equippedFrame: cosmetiques.equippedFrame,
    equippedTitle: cosmetiques.equippedTitle ?? null,
    gems: profil.gems,
    giftsReceived: cosmetiques.giftsReceived || [],
    hearts: profil.hearts,
    heartsUpdatedAt: profil.heartsUpdatedAt.toISOString(),
    league: ligueOuBronze(profil.league),
    leagueShieldWeek: profil.leagueShieldWeek,
    modelId: profil.modelId,
    niveau: niveau.niveau,
    ownedBadges: cosmetiques.ownedBadges ?? [],
    ownedFrames: cosmetiques.ownedFrames,
    ownedTitles: cosmetiques.ownedTitles ?? [],
    pendingFriends: 0,
    schoolYear: annee,
    streakBest: recordSerie(profil.streakCount, profil.streakBest),
    streakCount: profil.streakCount,
    streakFreezes: profil.streakFreezes,
    streakLastDay: profil.streakLastDay,
    subjects: normaliserMatieres(annee, profil.subjects),
    username: nom.username,
    weekKey: semaine,
    weeklyXp: hebdo,
    xp: profil.xp,
    xpBoostUntil: profil.xpBoostUntil?.toISOString() ?? null,
    xpDansPalier: niveau.xpDansPalier,
    xpPalier: niveau.xpPalier,
    yearChosen: profil.yearChosen,
  };
}

export async function progressionPasse(userId: string): Promise<Set<string>> {
  await dbReady();
  const lignes = await getDb()
    .select({
      passed: quizzlyQuizProgress.passed,
      quizId: quizzlyQuizProgress.quizId,
    })
    .from(quizzlyQuizProgress)
    .where(eq(quizzlyQuizProgress.userId, userId));
  return new Set(
    lignes.filter((ligne) => ligne.passed).map((ligne) => ligne.quizId)
  );
}

export function contexteDepuisProfil(
  profil: QuizzlyProfile,
  lignes: readonly LigneProgression[]
): ContexteSucces {
  const annee = estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  return contexteDepuisStatistiques(
    {
      ligue: ligueOuBronze(profil.league),
      niveau: niveauDepuisXp(profil.xp).niveau,
      serieRecord: Math.max(profil.streakBest, profil.streakCount),
      sujets: normaliserMatieres(annee, profil.subjects),
      xp: profil.xp,
    },
    lignes
  );
}

/**
 * Contexte minimal des succès, sans charger le curriculum. Utilisé après un
 * quiz pour ne pas payer la résolution des matières à chaque correction.
 */
export async function chargerContexteSucces(
  userId: string
): Promise<ContexteSucces> {
  await dbReady();
  const [profil, lignes] = await Promise.all([
    assurerProfil(userId),
    getDb()
      .select({
        completedAt: quizzlyQuizProgress.completedAt,
        correctCount: quizzlyQuizProgress.correctCount,
        passed: quizzlyQuizProgress.passed,
        quizId: quizzlyQuizProgress.quizId,
        totalCount: quizzlyQuizProgress.totalCount,
      })
      .from(quizzlyQuizProgress)
      .where(eq(quizzlyQuizProgress.userId, userId)),
  ]);
  const enveloppes: LigneProgression[] = lignes.map((ligne) => ({
    ...ligne,
    jour: jourParis(ligne.completedAt),
    matiereId: "",
    matiereLabel: "",
    titre: "",
  }));
  return contexteDepuisProfil(profil, enveloppes);
}

/**
 * Attribue les succès satisfaits et renvoie uniquement ceux réellement
 * insérés. La clé composite et `onConflictDoNothing` rendent l'opération
 * idempotente : un double appel ou un backfill ne crée jamais de doublon.
 */
export async function attribuerSucces(
  userId: string,
  contexte?: ContexteSucces
): Promise<SuccesDebloque[]> {
  const ctx = contexte ?? (await chargerContexteSucces(userId));
  const existants = await getDb()
    .select({ achievementId: quizzlyAchievement.achievementId })
    .from(quizzlyAchievement)
    .where(eq(quizzlyAchievement.userId, userId));
  const connus = new Set(existants.map((ligne) => ligne.achievementId));
  const aCreer = evaluerSucces(ctx).filter((id) => !connus.has(id));
  if (aCreer.length === 0) {
    return [];
  }
  const inseres = await getDb()
    .insert(quizzlyAchievement)
    .values(aCreer.map((achievementId) => ({ achievementId, userId })))
    .onConflictDoNothing()
    .returning({
      achievementId: quizzlyAchievement.achievementId,
      unlockedAt: quizzlyAchievement.unlockedAt,
    });
  return inseres.flatMap((ligne) => {
    const definition = succesParId(ligne.achievementId);
    return definition
      ? [
          {
            description: definition.description,
            id: definition.id,
            titre: definition.titre,
            unlockedAt: ligne.unlockedAt.toISOString(),
          },
        ]
      : [];
  });
}

async function lignesProgression(
  userId: string,
  index: CurriculumIndex
): Promise<LigneProgression[]> {
  const lignes = await getDb()
    .select({
      completedAt: quizzlyQuizProgress.completedAt,
      correctCount: quizzlyQuizProgress.correctCount,
      passed: quizzlyQuizProgress.passed,
      quizId: quizzlyQuizProgress.quizId,
      totalCount: quizzlyQuizProgress.totalCount,
    })
    .from(quizzlyQuizProgress)
    .where(eq(quizzlyQuizProgress.userId, userId))
    .orderBy(desc(quizzlyQuizProgress.completedAt));
  return lignes.map((ligne) => {
    const analyse = analyserIdentifiantQuiz(ligne.quizId);
    const quiz = index.quizzes.get(ligne.quizId);
    const labels = analyse
      ? index.parAnnee
          .get(analyse.year)
          ?.find((matiere) => matiere.id === analyse.matiereId)
      : undefined;
    return {
      ...ligne,
      jour: jourParis(ligne.completedAt),
      matiereId: analyse?.matiereId ?? "autres",
      matiereLabel: labels?.label ?? quiz?.subjectLabel ?? "Autres",
      titre: quiz?.title ?? "Quiz Quizzly",
    };
  });
}

export type DonneesStatistiquesQuizzly = {
  statistiques: StatistiquesQuizzly;
  succes: SuccesVue[];
};

/**
 * Charge les statistiques et les succès, puis effectue le backfill idempotent
 * des succès déjà satisfaits. Appelé uniquement à l'ouverture de l'onglet ou
 * de la carte de partage, jamais par `resumeQuizzly`.
 */
export async function chargerStatistiquesQuizzly(
  userId: string,
  resume: ResumeQuizzly
): Promise<DonneesStatistiquesQuizzly> {
  await dbReady();
  const index = await obtenirIndex();
  const lignes = await lignesProgression(userId, index);
  const contexte = contexteDepuisStatistiques(
    {
      ligue: resume.league,
      niveau: resume.niveau,
      serieRecord: Math.max(resume.streakBest, resume.streakCount),
      sujets: resume.subjects,
      xp: resume.xp,
    },
    lignes
  );
  await attribuerSucces(userId, contexte);
  const dates = await getDb()
    .select({
      achievementId: quizzlyAchievement.achievementId,
      unlockedAt: quizzlyAchievement.unlockedAt,
    })
    .from(quizzlyAchievement)
    .where(eq(quizzlyAchievement.userId, userId));
  const debloques = new Map(
    dates.map((ligne) => [ligne.achievementId, ligne.unlockedAt])
  );
  return {
    statistiques: calculerStatistiques({
      aujourdhui: jourParis(new Date()),
      lignes,
      ligue: resume.league,
      niveau: resume.niveau,
      serieRecord: Math.max(resume.streakBest, resume.streakCount),
      sujets: resume.subjects,
      xp: resume.xp,
    }),
    succes: etatsSucces(contexte, debloques),
  };
}

export async function choisirAnnee(
  userId: string,
  annee: SchoolYear
): Promise<void> {
  await assurerProfil(userId);
  await getDb()
    .update(quizzlyProfile)
    .set({
      schoolYear: annee,
      subjects: [],
      updatedAt: new Date(),
      yearChosen: true,
    })
    .where(eq(quizzlyProfile.userId, userId));
}

export async function enregistrerMatieres(
  userId: string,
  brutes: readonly string[]
): Promise<void> {
  const profil = await assurerProfil(userId);
  const annee = estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  await getDb()
    .update(quizzlyProfile)
    .set({
      subjects: normaliserMatieres(annee, [...brutes]),
      updatedAt: new Date(),
    })
    .where(eq(quizzlyProfile.userId, userId));
}

async function equiperCosmetique(
  userId: string,
  categorie: "badge" | "frame" | "title",
  valeur: string | null
): Promise<{ message: string; ok: false } | { ok: true }> {
  const profil = await assurerProfil(userId);
  const cosmetiques = normaliserCosmetiques(profil.cosmetics);
  const possession =
    categorie === "frame"
      ? cosmetiques.ownedFrames
      : categorie === "title"
        ? (cosmetiques.ownedTitles ?? [])
        : (cosmetiques.ownedBadges ?? []);
  if (valeur && !possession.includes(valeur)) {
    const messages = {
      badge: "Cet insigne n'est pas dans votre collection.",
      frame: "Ce cadre n'est pas dans votre collection.",
      title: "Ce titre n'est pas dans votre collection.",
    };
    return { message: messages[categorie], ok: false };
  }
  const champ =
    categorie === "frame"
      ? { equippedFrame: valeur }
      : categorie === "title"
        ? { equippedTitle: valeur }
        : { equippedBadge: valeur };
  await getDb()
    .update(quizzlyProfile)
    .set({
      cosmetics: { ...cosmetiques, ...champ },
      updatedAt: new Date(),
    })
    .where(eq(quizzlyProfile.userId, userId));
  return { ok: true };
}

export function equiperCadre(
  userId: string,
  cadre: string | null
): Promise<{ message: string; ok: false } | { ok: true }> {
  return equiperCosmetique(userId, "frame", cadre);
}

export function equiperTitre(
  userId: string,
  titre: string | null
): Promise<{ message: string; ok: false } | { ok: true }> {
  return equiperCosmetique(userId, "title", titre);
}

export function equiperInsigne(
  userId: string,
  insigne: string | null
): Promise<{ message: string; ok: false } | { ok: true }> {
  return equiperCosmetique(userId, "badge", insigne);
}

export async function enregistrerModeleQuizzly(
  userId: string,
  modelId: string | null
): Promise<void> {
  await assurerProfil(userId);
  await getDb()
    .update(quizzlyProfile)
    .set({ modelId, updatedAt: new Date() })
    .where(eq(quizzlyProfile.userId, userId));
}

export async function chargerCoach(userId: string): Promise<{
  league: LeagueId;
  modelId: string | null;
  niveau: number;
  passedCount: number;
  schoolYear: SchoolYear;
  streakCount: number;
  subjects: string[];
  tentatives: { lastAttempt: unknown; quizId: string }[];
  weeklyXp: number;
  xp: number;
}> {
  const profil = await assurerProfil(userId);
  const db = getDb();
  const [lignes, compte] = await Promise.all([
    db
      .select({
        lastAttempt: quizzlyQuizProgress.lastAttempt,
        quizId: quizzlyQuizProgress.quizId,
      })
      .from(quizzlyQuizProgress)
      .where(
        and(
          eq(quizzlyQuizProgress.userId, userId),
          isNotNull(quizzlyQuizProgress.lastAttempt)
        )
      )
      .orderBy(desc(quizzlyQuizProgress.completedAt))
      .limit(COACH_TENTATIVES_MAX),
    db
      .select({ valeur: count() })
      .from(quizzlyQuizProgress)
      .where(
        and(
          eq(quizzlyQuizProgress.userId, userId),
          eq(quizzlyQuizProgress.passed, true)
        )
      ),
  ]);
  const annee = estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  const ligue = ligueOuBronze(profil.league);
  const palier = niveauDepuisXp(profil.xp);
  const aujourdhui = jourParis(new Date());
  const semaine = semaineIso(aujourdhui);
  const hebdo = await xpSemaine(userId, semaine);

  return {
    league: ligue,
    modelId: profil.modelId,
    niveau: palier.niveau,
    passedCount: Number(compte[0]?.valeur ?? 0),
    schoolYear: annee,
    streakCount: profil.streakCount,
    subjects: Array.isArray(profil.subjects)
      ? (profil.subjects as string[])
      : [],
    tentatives: lignes,
    weeklyXp: hebdo,
    xp: profil.xp,
  };
}
