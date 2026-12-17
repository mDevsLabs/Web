/**
 * Progression Quizzly, par compte.
 *
 * Cœurs, gemmes, série et quêtes sont décidés ici, dans une transaction
 * qui verrouille la ligne du profil. Le client envoie des réponses ;
 * il n'envoie ni score, ni récompense.
 */

import "server-only";

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  quizzlyProfile,
  quizzlyQuest,
  quizzlyQuestDraw,
  quizzlyReport,
  quizzlyShopItem,
} from "@/lib/db/schema";
import { assurerSiege, cloreLiguesEchues } from "@/lib/quizzly/league-store";
import type { CurriculumIndex } from "@/lib/quizzly/load";
import {
  type ChapterFileName,
  libelleAnnee,
  PROGRAM,
  type SchoolYear,
} from "@/lib/quizzly/program";
import {
  catalogueDe,
  type QuetePubliee,
  quetePubliee,
} from "@/lib/quizzly/quetes";
import {
  achatImpossible,
  analyserCleQuete,
  appliquerAchat,
  HEARTS_MAX,
  idsDebloques,
  jourParis,
  MESURES_HEBDOMADAIRES,
  MESURES_QUOTIDIENNES,
  normaliserCosmetiques,
  type PorteeQuete,
  type QuestBump,
  regeneratedHearts,
  semaineIso,
  tirerUneParMesure,
} from "@/lib/quizzly/rules";
import {
  articleBoutique,
  estKindBoutique,
  type QuizzlyGift,
  type ShopItem,
} from "@/lib/quizzly/shop";

import {
  ajouterXpSemaineDansTx,
  assurerProfil,
  type QueteVue,
} from "./profile-and-stats";

function idsFiges(
  valeur: unknown,
  catalogue: readonly QuetePubliee[],
  attendu: number
): string[] | null {
  if (!Array.isArray(valeur) || valeur.length !== attendu) {
    return null;
  }
  const ids: string[] = [];
  const mesures = new Set<string>();
  for (const entree of valeur) {
    if (typeof entree !== "string") {
      return null;
    }
    const quete = catalogue.find((candidat) => candidat.id === entree);
    if (!quete || mesures.has(quete.mesure)) {
      return null;
    }
    mesures.add(quete.mesure);
    ids.push(entree);
  }
  return ids;
}

async function assurerTirage(
  portee: PorteeQuete,
  jour: string
): Promise<QuetePubliee[]> {
  const periode = portee === "daily" ? jour : semaineIso(jour);
  const periodKey = `${portee}:${periode}`;
  const catalogue = catalogueDe(portee);
  const mesures =
    portee === "daily" ? MESURES_QUOTIDIENNES : MESURES_HEBDOMADAIRES;
  await dbReady();
  const db = getDb();
  const [existante] = await db
    .select()
    .from(quizzlyQuestDraw)
    .where(eq(quizzlyQuestDraw.periodKey, periodKey))
    .limit(1);
  let ids = idsFiges(existante?.questIds, catalogue, mesures.length);
  if (!ids) {
    ids = tirerUneParMesure(catalogue, periodKey, mesures).map(
      (quete) => quete.id
    );
    await db
      .insert(quizzlyQuestDraw)
      .values({ periodKey, questIds: ids })
      .onConflictDoNothing({ target: quizzlyQuestDraw.periodKey });
    const [relue] = await db
      .select()
      .from(quizzlyQuestDraw)
      .where(eq(quizzlyQuestDraw.periodKey, periodKey))
      .limit(1);
    ids = idsFiges(relue?.questIds, catalogue, mesures.length) ?? ids;
  }
  return ids.flatMap((id) => {
    const quete = quetePubliee(id);
    return quete?.portee === portee ? [quete] : [];
  });
}

export async function quetesDuMoment(
  maintenant: Date
): Promise<QuetePubliee[]> {
  const jour = jourParis(maintenant);
  const [journees, semaines] = await Promise.all([
    assurerTirage("daily", jour),
    assurerTirage("weekly", jour),
  ]);
  return [...journees, ...semaines];
}

type QuizzlyDbTx = Parameters<
  Parameters<ReturnType<typeof getDb>["transaction"]>[0]
>[0];

/**
 * Applique en lot les progressions de quêtes d'un utilisateur dans une
 * transaction (évite les requêtes N+1 en boucle).
 */
export async function appliquerMouvementsQuetes(
  tx: QuizzlyDbTx,
  userId: string,
  mouvements: readonly QuestBump[]
): Promise<void> {
  if (mouvements.length === 0) {
    return;
  }
  const cles = [...new Set(mouvements.map((m) => m.cle))];
  const existantes = await tx
    .select()
    .from(quizzlyQuest)
    .where(
      and(eq(quizzlyQuest.userId, userId), inArray(quizzlyQuest.questKey, cles))
    )
    .for("update");
  const progresParCle = new Map<string, number>(
    existantes.map((q) => [q.questKey, q.progress])
  );
  for (const mouvement of mouvements) {
    const actuel = progresParCle.get(mouvement.cle);
    if (actuel === undefined) {
      progresParCle.set(mouvement.cle, mouvement.valeur);
    } else if (mouvement.mode === "add") {
      progresParCle.set(mouvement.cle, actuel + mouvement.valeur);
    } else {
      progresParCle.set(mouvement.cle, Math.max(actuel, mouvement.valeur));
    }
  }
  const valeurs = cles.map((questKey) => ({
    progress: progresParCle.get(questKey) ?? 0,
    questKey,
    userId,
  }));
  await tx
    .insert(quizzlyQuest)
    .values(valeurs)
    .onConflictDoUpdate({
      set: { progress: sql`excluded.progress` },
      target: [quizzlyQuest.userId, quizzlyQuest.questKey],
    });
}

export async function listerQuetes(userId: string): Promise<QueteVue[]> {
  const profil = await assurerProfil(userId);
  const jour = jourParis(new Date());
  const annee: SchoolYear = (Object.keys(PROGRAM) as SchoolYear[]).includes(
    profil.schoolYear as SchoolYear
  )
    ? (profil.schoolYear as SchoolYear)
    : "6e";
  const suivies = Array.isArray(profil.subjects)
    ? (profil.subjects as string[])
    : [];
  const matieresAnnee = PROGRAM[annee] ?? [];
  const activesMatieres =
    suivies.length > 0
      ? matieresAnnee.filter((m) => suivies.includes(m.id))
      : matieresAnnee.slice(0, 3);
  const focusLabel =
    activesMatieres
      .slice(0, 2)
      .map((m) => m.label)
      .join(" · ") || libelleAnnee(annee);

  const [journees, semaines] = await Promise.all([
    assurerTirage("daily", jour),
    assurerTirage("weekly", jour),
  ]);
  const lignes = await getDb()
    .select()
    .from(quizzlyQuest)
    .where(eq(quizzlyQuest.userId, userId));
  const parCle = new Map(lignes.map((ligne) => [ligne.questKey, ligne]));
  return [...journees, ...semaines].map((quete) => {
    const periode = quete.portee === "daily" ? jour : semaineIso(jour);
    const key = `${quete.portee}:${periode}:${quete.id}`;
    const ligne = parCle.get(key);
    return {
      claimed: Boolean(ligne?.claimedAt),
      description: `${quete.description} (${libelleAnnee(annee)} · ${focusLabel})`,
      key,
      label: quete.titre,
      monnaie: quete.monnaie,
      progress: ligne?.progress ?? 0,
      reward: quete.recompense,
      scope: quete.portee,
      target: quete.objectif,
    };
  });
}

export async function reclamerQuete(
  userId: string,
  cle: string
): Promise<
  | { message: string; ok: false }
  | {
      gems: number;
      monnaie: "gemmes" | "xp";
      ok: true;
      recompense: number;
      xp: number;
    }
> {
  const analyse = analyserCleQuete(cle);
  if (!analyse) {
    return { message: "Quête inconnue.", ok: false };
  }
  const maintenant = new Date();
  const jour = jourParis(maintenant);
  const semaine = semaineIso(jour);
  const periode = analyse.portee === "daily" ? jour : semaine;
  if (analyse.periode !== periode) {
    return { message: "Cette quête n'est plus d'actualité.", ok: false };
  }
  const definition = quetePubliee(analyse.id);
  const tirage = await assurerTirage(analyse.portee, jour);
  if (!definition || !tirage.some((quete) => quete.id === analyse.id)) {
    return { message: "Cette quête n'est pas au programme.", ok: false };
  }
  const gainXp = definition.monnaie === "xp" ? definition.recompense : 0;
  if (gainXp > 0) {
    await cloreLiguesEchues(maintenant);
  }
  await assurerProfil(userId);
  if (gainXp > 0) {
    await assurerSiege(userId, maintenant);
  }
  const db = getDb();
  return db.transaction(async (tx) => {
    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, userId))
      .for("update")
      .limit(1);
    const [quete] = await tx
      .select()
      .from(quizzlyQuest)
      .where(
        and(eq(quizzlyQuest.userId, userId), eq(quizzlyQuest.questKey, cle))
      )
      .for("update")
      .limit(1);
    if (!profil || !quete) {
      return {
        message: "Cette quête n'est pas encore avancée.",
        ok: false as const,
      };
    }
    if (quete.claimedAt) {
      return { message: "Cette quête est déjà réclamée.", ok: false as const };
    }
    if (quete.progress < definition.objectif) {
      return { message: "Cette quête n'est pas terminée.", ok: false as const };
    }
    const gems =
      definition.monnaie === "gemmes"
        ? profil.gems + definition.recompense
        : profil.gems;
    const xp =
      definition.monnaie === "xp"
        ? profil.xp + definition.recompense
        : profil.xp;
    await tx
      .update(quizzlyQuest)
      .set({ claimedAt: maintenant })
      .where(
        and(eq(quizzlyQuest.userId, userId), eq(quizzlyQuest.questKey, cle))
      );
    await tx
      .update(quizzlyProfile)
      .set({ gems, updatedAt: maintenant, xp })
      .where(eq(quizzlyProfile.userId, userId));
    await ajouterXpSemaineDansTx(tx, userId, semaine, gainXp);
    return {
      gems,
      monnaie: definition.monnaie,
      ok: true as const,
      recompense: definition.recompense,
      xp,
    };
  });
}

/**
 * Articles de la boutique Quizzly lus depuis PostgreSQL (catalogue initial
 * migré + ajouts admin via `scripts/admin.ts`). Une ligne dont le `kind`
 * est illisible ou désactivée est ignorée.
 */
export async function listerArticlesPersonnalises(): Promise<ShopItem[]> {
  await dbReady();
  const lignes = await getDb()
    .select()
    .from(quizzlyShopItem)
    .where(eq(quizzlyShopItem.isActive, true))
    .orderBy(desc(quizzlyShopItem.createdAt));
  return lignes.flatMap((ligne) =>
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
}

export async function acheterArticle(
  userId: string,
  articleId: string
): Promise<
  { message: string; ok: false } | { gems: number; hearts: number; ok: true }
> {
  const article = articleBoutique(
    articleId,
    await listerArticlesPersonnalises()
  );
  if (!article) {
    return { message: "Article inconnu.", ok: false };
  }
  await assurerProfil(userId);
  const db = getDb();
  return db.transaction(async (tx) => {
    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, userId))
      .for("update")
      .limit(1);
    if (!profil) {
      throw new Error("Profil Quizzly absent.");
    }
    const maintenant = new Date();
    const aujourdhui = jourParis(maintenant);
    const contexte = {
      aujourdhui,
      maintenant,
      semaine: semaineIso(aujourdhui),
    };
    const regen = regeneratedHearts(
      profil.hearts,
      profil.heartsUpdatedAt,
      maintenant
    );
    const cosmetiques = normaliserCosmetiques(profil.cosmetics);
    const portefeuille = {
      gems: profil.gems,
      hearts: regen.hearts,
      lastDailyGift: profil.lastDailyGift,
      leagueShieldWeek: profil.leagueShieldWeek,
      ownedBadges: cosmetiques.ownedBadges ?? [],
      ownedFrames: cosmetiques.ownedFrames,
      ownedTitles: cosmetiques.ownedTitles ?? [],
      streakFreezes: profil.streakFreezes,
      xpBoostUntil: profil.xpBoostUntil,
    };
    const refus = achatImpossible(article, portefeuille, contexte);
    if (refus) {
      return { message: refus, ok: false as const };
    }
    const suivant = appliquerAchat(article, portefeuille, contexte);
    const ownedFrames = suivant.ownedFrames;
    const ownedTitles = suivant.ownedTitles ?? cosmetiques.ownedTitles ?? [];
    const ownedBadges = suivant.ownedBadges ?? cosmetiques.ownedBadges ?? [];
    const equippedFrame =
      article.kind === "frame" ? article.id : cosmetiques.equippedFrame;
    const equippedTitle =
      article.kind === "title"
        ? article.id
        : (cosmetiques.equippedTitle ?? null);
    const equippedBadge =
      article.kind === "badge"
        ? article.id
        : (cosmetiques.equippedBadge ?? null);
    await tx
      .update(quizzlyProfile)
      .set({
        cosmetics: {
          customItems: cosmetiques.customItems,
          equippedBadge,
          equippedFrame,
          equippedTitle,
          giftsReceived: cosmetiques.giftsReceived,
          giftsSent: cosmetiques.giftsSent,
          ownedBadges,
          ownedFrames,
          ownedTitles,
        },
        gems: suivant.gems,
        hearts: suivant.hearts,
        heartsUpdatedAt:
          article.kind === "hearts" && suivant.hearts >= HEARTS_MAX
            ? maintenant
            : regen.heartsUpdatedAt,
        lastDailyGift: suivant.lastDailyGift,
        leagueShieldWeek: suivant.leagueShieldWeek,
        streakFreezes: suivant.streakFreezes,
        updatedAt: maintenant,
        xpBoostUntil: suivant.xpBoostUntil,
      })
      .where(eq(quizzlyProfile.userId, userId));
    return {
      gems: suivant.gems,
      hearts: suivant.hearts,
      ok: true as const,
    };
  });
}

export async function enregistrerSignalement(ligne: {
  chapterFile: ChapterFileName;
  chapterTitle: string;
  email: string | null;
  message: string;
  options: string[];
  questionId: string;
  questionNumber: number;
  questionText: string;
  quizId: string;
  quizTitle: string;
  subjectId: string;
  subjectLabel: string;
  unitId: "u1" | "u2";
  unitTitle: string;
  userId: string;
  username: string | null;
  year: SchoolYear;
}): Promise<{ doublon: boolean }> {
  await dbReady();
  const db = getDb();
  const depuis = new Date(Date.now() - 24 * 60 * 60 * 1000);
  // Verrou transactionnel : deux envois simultanés du même compte sur la même
  // question ne peuvent pas créer deux lignes (fenêtre de 24 h).
  const cle = `quizzly-report:${ligne.userId}:${ligne.quizId}:${ligne.questionId}`;
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${cle})::bigint)`
    );
    const [existant] = await tx
      .select({ id: quizzlyReport.id })
      .from(quizzlyReport)
      .where(
        and(
          eq(quizzlyReport.userId, ligne.userId),
          eq(quizzlyReport.quizId, ligne.quizId),
          eq(quizzlyReport.questionId, ligne.questionId),
          gte(quizzlyReport.createdAt, depuis)
        )
      )
      .limit(1);
    if (existant) {
      return { doublon: true };
    }
    await tx.insert(quizzlyReport).values(ligne);
    return { doublon: false };
  });
}

export function idsOuverts(
  index: CurriculumIndex,
  annee: SchoolYear,
  matiereId: string,
  passes: ReadonlySet<string>
): Set<string> {
  const ordre = index.ordreParMatiere.get(`${annee}/${matiereId}`) ?? [];
  return idsDebloques(ordre, passes);
}

export type { QuizzlyGift, ShopItem };
