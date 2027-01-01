/**
 * Progression Quizzly, par compte.
 *
 * Cœurs, gemmes, série et quêtes sont décidés ici, dans une transaction
 * qui verrouille la ligne du profil. Le client envoie des réponses ;
 * il n'envoie ni score, ni récompense.
 */

import "server-only";

import { and, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { MaiUser } from "@/lib/auth/session";
import { dbReady, getDb, getHttpDb } from "@/lib/db/queries";
import {
  type QuizzlyProfile,
  quizzlyAchievement,
  quizzlyCardReview,
  quizzlyExamSession,
  quizzlyFriendship,
  quizzlyLeagueSeat,
  quizzlyProfile,
  quizzlyQuizAttempt,
  quizzlyQuizProgress,
  quizzlyShopItem,
  quizzlyUserQuiz,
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
import { xpSemaine } from "@/lib/quizzly/league-store";
import { type LeagueId, ligueOuBronze } from "@/lib/quizzly/leagues";
import {
  analyserIdentifiantQuiz,
  type CurriculumIndex,
  obtenirIndex,
} from "@/lib/quizzly/load";
import { planifierRappelQuotidienQuizzly } from "@/lib/quizzly/notifications";
import {
  normaliserPreferencesQuizzly,
  type QuizzlyPreferences,
  type QuizzlyPreferencesPatch,
} from "@/lib/quizzly/preferences";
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
import {
  estKindBoutique,
  type QuizzlyGift,
  type ShopItem,
} from "@/lib/quizzly/shop";
import {
  calculerStatistiques,
  contexteDepuisStatistiques,
  type LigneProgression,
  type StatistiquesQuizzly,
} from "@/lib/quizzly/statistics";
import { normaliserMatieres } from "@/lib/quizzly/subjects";

export type ResumeQuizzly = {
  avatarUrl: string | null;
  customShopItems: ShopItem[];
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
  preferences: QuizzlyPreferences;
  schoolYear: SchoolYear;
  streakBest: number;
  streakCount: number;
  streakFreezes: number;
  streakLastDay: string | null;
  subjects: string[];
  todayQuizCount: number;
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

async function resolveOrReadyReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof getHttpDb === "function") {
    return getHttpDb();
  }
  await dbReady();
  return getDb();
}

export async function lireSelectionMatiereProfil(
  userId: string
): Promise<{ schoolYear: SchoolYear; subjects: string[] }> {
  const db = await resolveOrReadyReadDb();
  const [profil] = await db
    .select({
      schoolYear: quizzlyProfile.schoolYear,
      subjects: quizzlyProfile.subjects,
    })
    .from(quizzlyProfile)
    .where(eq(quizzlyProfile.userId, userId))
    .limit(1);
  const annee =
    profil && estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  return {
    schoolYear: annee,
    subjects: normaliserMatieres(annee, profil?.subjects),
  };
}

export async function resumeQuizzly(
  userId: string,
  repli: Pick<MaiUser, "avatarUrl" | "username">
): Promise<ResumeQuizzly> {
  // Déchargé de `cloreLiguesEchues()` et `assurerSiege()` (verrous advisory
  // déportés vers `/api/cron/quizzly`, `/api/quizzly/ligues` et les gains d'XP).
  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  const semaine = semaineIso(aujourdhui);
  const debutJour = new Date(maintenant.getTime() - 24 * 60 * 60 * 1000);

  const readDb = await resolveOrReadyReadDb();
  const [profil, nom, hebdo, shopRows, recentAttempts, pendingRows] =
    await Promise.all([
      assurerProfil(userId),
      lireNomAffiche(repli, userId),
      xpSemaine(userId, semaine),
      readDb
        .select()
        .from(quizzlyShopItem)
        .where(eq(quizzlyShopItem.isActive, true))
        .orderBy(desc(quizzlyShopItem.createdAt))
        .catch(() => []),
      readDb
        .select({ completedAt: quizzlyQuizAttempt.completedAt })
        .from(quizzlyQuizAttempt)
        .where(
          and(
            eq(quizzlyQuizAttempt.userId, userId),
            isNotNull(quizzlyQuizAttempt.completedAt),
            gte(quizzlyQuizAttempt.completedAt, debutJour)
          )
        )
        .catch(() => []),
      readDb
        .select({ valeur: count() })
        .from(quizzlyFriendship)
        .where(
          and(
            eq(quizzlyFriendship.addresseeId, userId),
            eq(quizzlyFriendship.status, "pending")
          )
        )
        .catch(() => [{ valeur: 0 }]),
    ]);

  const customShopItems: ShopItem[] = shopRows.flatMap((ligne) =>
    estKindBoutique(ligne.kind)
      ? [
          {
            ...(ligne.boostMs ? { boostMs: ligne.boostMs } : {}),
            ...(ligne.freezeAmount ? { freezeAmount: ligne.freezeAmount } : {}),
            ...(ligne.heartsAmount ? { heartsAmount: ligne.heartsAmount } : {}),
            description: ligne.description,
            id: ligne.id,
            kind: ligne.kind,
            label: ligne.label,
            price: ligne.price,
          },
        ]
      : []
  );

  const todayQuizCount = recentAttempts.filter(
    (row) => row.completedAt && jourParis(row.completedAt) === aujourdhui
  ).length;

  const cosmetiques = normaliserCosmetiques(profil.cosmetics);
  const annee = estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  const niveau = niveauDepuisXp(profil.xp);
  const preferences = normaliserPreferencesQuizzly(profil.preferences);

  return {
    avatarUrl: nom.avatarUrl,
    customShopItems,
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
    pendingFriends: Number(pendingRows[0]?.valeur ?? 0),
    preferences,
    schoolYear: annee,
    streakBest: recordSerie(profil.streakCount, profil.streakBest),
    streakCount: profil.streakCount,
    streakFreezes: profil.streakFreezes,
    streakLastDay: profil.streakLastDay,
    subjects: normaliserMatieres(annee, profil.subjects),
    todayQuizCount,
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
  const db = getDb();
  const [profil, lignes, srsCountRows, userQuizRows, examRows] =
    await Promise.all([
      assurerProfil(userId),
      db
        .select({
          completedAt: quizzlyQuizProgress.completedAt,
          correctCount: quizzlyQuizProgress.correctCount,
          passed: quizzlyQuizProgress.passed,
          quizId: quizzlyQuizProgress.quizId,
          totalCount: quizzlyQuizProgress.totalCount,
        })
        .from(quizzlyQuizProgress)
        .where(eq(quizzlyQuizProgress.userId, userId)),
      db
        .select({ valeur: count() })
        .from(quizzlyCardReview)
        .where(eq(quizzlyCardReview.userId, userId))
        .catch(() => [{ valeur: 0 }]),
      db
        .select({ valeur: count() })
        .from(quizzlyUserQuiz)
        .where(eq(quizzlyUserQuiz.userId, userId))
        .catch(() => [{ valeur: 0 }]),
      db
        .select({ valeur: count() })
        .from(quizzlyExamSession)
        .where(
          and(
            eq(quizzlyExamSession.userId, userId),
            eq(quizzlyExamSession.status, "completed")
          )
        )
        .catch(() => [{ valeur: 0 }]),
    ]);
  const enveloppes: LigneProgression[] = lignes.map((ligne) => {
    const analyse = analyserIdentifiantQuiz(ligne.quizId);
    return {
      ...ligne,
      jour: jourParis(ligne.completedAt),
      matiereId: analyse?.matiereId ?? "",
      matiereLabel: "",
      titre: "",
    };
  });
  return {
    ...contexteDepuisProfil(profil, enveloppes),
    coursImportes: Number(userQuizRows[0]?.valeur ?? 0),
    examensReussis: Number(examRows[0]?.valeur ?? 0),
    srsRevisions: Number(srsCountRows[0]?.valeur ?? 0),
  };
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
  const db = await resolveOrReadyReadDb();
  const [attempts, progressRows, srsRows, userQuizzes] = await Promise.all([
    db
      .select({
        completedAt: quizzlyQuizAttempt.completedAt,
        correctCount: quizzlyQuizAttempt.correctCount,
        quizId: quizzlyQuizAttempt.quizId,
        quizKind: quizzlyQuizAttempt.quizKind,
        status: quizzlyQuizAttempt.status,
        subjectId: quizzlyQuizAttempt.subjectId,
        subjectLabel: quizzlyQuizAttempt.subjectLabel,
        title: quizzlyQuizAttempt.title,
        totalCount: quizzlyQuizAttempt.totalCount,
      })
      .from(quizzlyQuizAttempt)
      .where(
        and(
          eq(quizzlyQuizAttempt.userId, userId),
          isNotNull(quizzlyQuizAttempt.completedAt)
        )
      )
      .orderBy(desc(quizzlyQuizAttempt.completedAt))
      .limit(500),
    db
      .select({
        completedAt: quizzlyQuizProgress.completedAt,
        correctCount: quizzlyQuizProgress.correctCount,
        passed: quizzlyQuizProgress.passed,
        quizId: quizzlyQuizProgress.quizId,
        totalCount: quizzlyQuizProgress.totalCount,
      })
      .from(quizzlyQuizProgress)
      .where(eq(quizzlyQuizProgress.userId, userId))
      .orderBy(desc(quizzlyQuizProgress.completedAt)),
    db
      .select({
        cardId: quizzlyCardReview.cardId,
        lastGrade: quizzlyCardReview.lastGrade,
        updatedAt: quizzlyCardReview.updatedAt,
      })
      .from(quizzlyCardReview)
      .where(eq(quizzlyCardReview.userId, userId))
      .limit(500),
    db
      .select({
        bestScore: quizzlyUserQuiz.bestScore,
        id: quizzlyUserQuiz.id,
        questions: quizzlyUserQuiz.questions,
        subjectLabel: quizzlyUserQuiz.subjectLabel,
        title: quizzlyUserQuiz.title,
        updatedAt: quizzlyUserQuiz.updatedAt,
        validatedAt: quizzlyUserQuiz.validatedAt,
      })
      .from(quizzlyUserQuiz)
      .where(eq(quizzlyUserQuiz.userId, userId))
      .limit(100),
  ]);

  const lignes: LigneProgression[] = [];
  const attemptQuizIds = new Set<string>();

  for (const att of attempts) {
    if (
      !att.completedAt ||
      (att.status !== "completed" && att.status !== "game_over")
    ) {
      continue;
    }
    attemptQuizIds.add(att.quizId);
    const analyse = analyserIdentifiantQuiz(att.quizId);
    const quiz = index.quizzes.get(att.quizId);
    const labels = analyse
      ? index.parAnnee
          .get(analyse.year)
          ?.find((matiere) => matiere.id === analyse.matiereId)
      : undefined;
    const total = Math.max(1, att.totalCount);
    const scaled = Math.round((Math.min(att.correctCount, total) / total) * 10);
    lignes.push({
      completedAt: att.completedAt,
      correctCount: att.correctCount,
      jour: jourParis(att.completedAt),
      matiereId: analyse?.matiereId ?? att.subjectId ?? "autres",
      matiereLabel:
        labels?.label ?? quiz?.subjectLabel ?? att.subjectLabel ?? "Autres",
      passed: att.status === "completed" && scaled >= 8,
      quizId: att.quizId,
      titre: quiz?.title ?? att.title ?? "Quiz Quizzly",
      totalCount: total,
    });
  }

  // Repli sur l'historique antérieur à la table granulaire `QuizzlyQuizAttempt`.
  for (const ligne of progressRows) {
    if (attemptQuizIds.has(ligne.quizId)) {
      continue;
    }
    const analyse = analyserIdentifiantQuiz(ligne.quizId);
    const quiz = index.quizzes.get(ligne.quizId);
    const labels = analyse
      ? index.parAnnee
          .get(analyse.year)
          ?.find((matiere) => matiere.id === analyse.matiereId)
      : undefined;
    lignes.push({
      ...ligne,
      jour: jourParis(ligne.completedAt),
      matiereId: analyse?.matiereId ?? "autres",
      matiereLabel: labels?.label ?? quiz?.subjectLabel ?? "Autres",
      titre: quiz?.title ?? "Quiz Quizzly",
    });
  }

  for (const uq of userQuizzes) {
    const key = `user-quiz:${uq.id}`;
    if (attemptQuizIds.has(key) || (uq.bestScore === 0 && !uq.validatedAt)) {
      continue;
    }
    const total = Math.max(1, uq.questions.length);
    const date = uq.validatedAt ?? uq.updatedAt;
    lignes.push({
      completedAt: date,
      correctCount: uq.bestScore,
      jour: jourParis(date),
      matiereId: "cours-personnel",
      matiereLabel: uq.subjectLabel || "Cours personnel",
      passed: Boolean(uq.validatedAt),
      quizId: key,
      titre: uq.title,
      totalCount: total,
    });
  }

  // Intégrer les révisions SRS regroupées par jour civil dans les statistiques.
  const srsParJour = new Map<
    string,
    { bonnes: number; date: Date; total: number }
  >();
  for (const rev of srsRows) {
    const jour = jourParis(rev.updatedAt);
    const courant = srsParJour.get(jour) ?? {
      bonnes: 0,
      date: rev.updatedAt,
      total: 0,
    };
    courant.total += 1;
    if (rev.lastGrade >= 2) {
      courant.bonnes += 1;
    }
    if (rev.updatedAt > courant.date) {
      courant.date = rev.updatedAt;
    }
    srsParJour.set(jour, courant);
  }
  for (const [jour, agg] of srsParJour) {
    lignes.push({
      completedAt: agg.date,
      correctCount: agg.bonnes,
      jour,
      matiereId: "srs-revisions",
      matiereLabel: "Révisions SRS",
      passed: agg.bonnes * 10 >= agg.total * 6,
      quizId: `srs:${jour}`,
      titre: `Session SRS (${jour})`,
      totalCount: agg.total,
    });
  }

  return lignes.sort(
    (a, b) => b.completedAt.getTime() - a.completedAt.getTime()
  );
}

export type DonneesStatistiquesQuizzly = {
  statistiques: StatistiquesQuizzly;
  succes: SuccesVue[];
};

/**
 * Lecture seule des statistiques et succès (zéro écriture pendant le GET).
 * L'attribution des succès se fait exclusivement lors des mutations post-tentative.
 */
export async function chargerStatistiquesQuizzly(
  userId: string,
  resume: ResumeQuizzly
): Promise<DonneesStatistiquesQuizzly> {
  const readDb = await resolveOrReadyReadDb();
  const index = await obtenirIndex();
  const [lignes, dates, srsCountRows, userQuizRows, examRows] =
    await Promise.all([
      lignesProgression(userId, index),
      readDb
        .select({
          achievementId: quizzlyAchievement.achievementId,
          unlockedAt: quizzlyAchievement.unlockedAt,
        })
        .from(quizzlyAchievement)
        .where(eq(quizzlyAchievement.userId, userId)),
      readDb
        .select({ valeur: count() })
        .from(quizzlyCardReview)
        .where(eq(quizzlyCardReview.userId, userId))
        .catch(() => [{ valeur: 0 }]),
      readDb
        .select({ valeur: count() })
        .from(quizzlyUserQuiz)
        .where(eq(quizzlyUserQuiz.userId, userId))
        .catch(() => [{ valeur: 0 }]),
      readDb
        .select({ valeur: count() })
        .from(quizzlyExamSession)
        .where(
          and(
            eq(quizzlyExamSession.userId, userId),
            eq(quizzlyExamSession.status, "completed")
          )
        )
        .catch(() => [{ valeur: 0 }]),
    ]);
  const contexte = {
    ...contexteDepuisStatistiques(
      {
        ligue: resume.league,
        niveau: resume.niveau,
        serieRecord: Math.max(resume.streakBest, resume.streakCount),
        sujets: resume.subjects,
        xp: resume.xp,
      },
      lignes
    ),
    coursImportes: Number(userQuizRows[0]?.valeur ?? 0),
    examensReussis: Number(examRows[0]?.valeur ?? 0),
    srsRevisions: Number(srsCountRows[0]?.valeur ?? 0),
  };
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

export async function enregistrerPreferencesQuizzly(
  userId: string,
  patch: QuizzlyPreferencesPatch
): Promise<QuizzlyPreferences> {
  const profil = await assurerProfil(userId);
  const actuelles = normaliserPreferencesQuizzly(profil.preferences);
  const suivantes = normaliserPreferencesQuizzly({
    ...actuelles,
    ...patch,
  });
  await getDb()
    .update(quizzlyProfile)
    .set({ preferences: suivantes, updatedAt: new Date() })
    .where(eq(quizzlyProfile.userId, userId));

  if (patch.reminders !== undefined) {
    const aujourdhui = jourParis(new Date());
    await planifierRappelQuotidienQuizzly({
      playedToday: profil.streakLastDay === aujourdhui,
      remindersEnabled: suivantes.reminders,
      userId,
    });
  }
  return suivantes;
}

export async function chargerCoach(userId: string): Promise<{
  coachTone: QuizzlyPreferences["coachTone"];
  dailyTarget: QuizzlyPreferences["dailyTarget"];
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
  const preferences = normaliserPreferencesQuizzly(profil.preferences);

  return {
    coachTone: preferences.coachTone,
    dailyTarget: preferences.dailyTarget,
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
