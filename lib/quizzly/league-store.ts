/**
 * Sièges de ligue et clôture hebdomadaire.
 *
 * Le verrou `quizzly-league` est pris avant toute écriture de cohorte.
 * La soumission d'un quiz ne le prend pas : elle incrémente un siège
 * déjà posé, pour ne pas s'interbloquer avec une clôture qui met à jour
 * les profils.
 */

import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { dbReady, getDb, getHttpDb } from "@/lib/db/queries";
import {
  quizzlyLeagueClosure,
  quizzlyLeagueCohort,
  quizzlyLeagueSeat,
  quizzlyProfile,
} from "@/lib/db/schema";
import {
  COHORT_SIZE,
  clotureLigueParis,
  comparerMembres,
  decouperCohortes,
  type LeagueId,
  ligueOuBronze,
  liguePrecedente,
  ligueSuivante,
  type MembreCohorte,
  resoudreCohorte,
  type SeuilsLigue,
  semaineAvant,
  semaineSuivante,
  seuilsLigue,
} from "@/lib/quizzly/leagues";
import { notifierClotureLigueQuizzly } from "@/lib/quizzly/notifications";
import {
  jourParis,
  normaliserCosmetiques,
  semaineIso,
} from "@/lib/quizzly/rules";

const VERROU = "quizzly-league";

export type LigneClasse = {
  equippedBadge: string | null;
  equippedFrame: string | null;
  equippedTitle: string | null;
  league: LeagueId;
  rank: number;
  totalXp: number;
  userId: string;
  weeklyXp: number;
};

export type CohorteLue = {
  /** Instant ISO de la clôture (lundi 00:00 Paris suivant). */
  clotureAt: string;
  league: LeagueId;
  lignes: LigneClasse[];
  liguePrecedente: LeagueId;
  ligueSuivante: LeagueId;
  /** Position de l'appelant dans la cohorte, seuils de montée/relégation. */
  moi: SeuilsLigue;
  /** Bouclier actif : la relégation de cette semaine est annulée. */
  shieldActif: boolean;
  weekKey: string;
  weeklyXp: number;
};

export async function cloreLiguesEchues(
  maintenant = new Date()
): Promise<string[]> {
  const courante = semaineIso(jourParis(maintenant));
  const fermees: string[] = [];
  for (let tour = 0; tour < 12; tour += 1) {
    const fermee = await cloreProchaine(courante);
    if (!fermee) {
      break;
    }
    fermees.push(fermee);
  }
  return fermees;
}

async function cloreProchaine(courante: string): Promise<string | null> {
  await dbReady();
  const outcome = await getDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${VERROU}))`);
    const semaines = await tx
      .selectDistinct({ weekKey: quizzlyLeagueSeat.weekKey })
      .from(quizzlyLeagueSeat);
    const fermetures = await tx
      .select({ weekKey: quizzlyLeagueClosure.weekKey })
      .from(quizzlyLeagueClosure);
    const deja = new Set(fermetures.map((ligne) => ligne.weekKey));
    const weekKey = semaines
      .map((ligne) => ligne.weekKey)
      .filter((cle) => semaineAvant(cle, courante) && !deja.has(cle))
      .sort()[0];
    if (!weekKey) {
      return null;
    }
    const sieges = await tx
      .select({
        cohortId: quizzlyLeagueSeat.cohortId,
        league: quizzlyLeagueSeat.league,
        shield: quizzlyProfile.leagueShieldWeek,
        totalXp: quizzlyProfile.xp,
        userId: quizzlyLeagueSeat.userId,
        weeklyXp: quizzlyLeagueSeat.weeklyXp,
      })
      .from(quizzlyLeagueSeat)
      .innerJoin(
        quizzlyProfile,
        eq(quizzlyProfile.userId, quizzlyLeagueSeat.userId)
      )
      .where(eq(quizzlyLeagueSeat.weekKey, weekKey));
    const parCohorte = new Map<string, MembreCohorte[]>();
    const ancienParId = new Map<
      string,
      { league: LeagueId; shield: boolean }
    >();
    for (const siege of sieges) {
      const oldLeague = ligueOuBronze(siege.league);
      const hasShield = siege.shield === weekKey;
      ancienParId.set(siege.userId, { league: oldLeague, shield: hasShield });
      const membre: MembreCohorte = {
        league: oldLeague,
        shield: hasShield,
        totalXp: siege.totalXp,
        userId: siege.userId,
        weeklyXp: siege.weeklyXp,
      };
      const liste = parCohorte.get(siege.cohortId) ?? [];
      liste.push(membre);
      parCohorte.set(siege.cohortId, liste);
    }
    const destinations = new Map<string, LeagueId>();
    for (const groupe of parCohorte.values()) {
      for (const issue of resoudreCohorte(groupe)) {
        destinations.set(issue.userId, issue.league);
      }
    }
    const suivante = semaineSuivante(weekKey);
    const parLigue = new Map<LeagueId, string[]>();
    for (const [userId, league] of destinations) {
      const liste = parLigue.get(league) ?? [];
      liste.push(userId);
      parLigue.set(league, liste);
    }
    const maintenant = new Date();
    for (const [league, ids] of parLigue) {
      ids.sort();
      for (const paquet of decouperCohortes(ids, COHORT_SIZE)) {
        const [cohorte] = await tx
          .insert(quizzlyLeagueCohort)
          .values({ league, weekKey: suivante })
          .returning({ id: quizzlyLeagueCohort.id });
        if (!cohorte) {
          continue;
        }
        await tx
          .insert(quizzlyLeagueSeat)
          .values(
            paquet.map((userId) => ({
              cohortId: cohorte.id,
              league,
              userId,
              weekKey: suivante,
              weeklyXp: 0,
            }))
          )
          .onConflictDoUpdate({
            set: {
              cohortId: cohorte.id,
              league,
            },
            target: [quizzlyLeagueSeat.userId, quizzlyLeagueSeat.weekKey],
          });
      }
      if (ids.length > 0) {
        await tx
          .update(quizzlyProfile)
          .set({ league, updatedAt: maintenant })
          .where(inArray(quizzlyProfile.userId, ids));
      }
    }
    await tx
      .insert(quizzlyLeagueClosure)
      .values({ weekKey })
      .onConflictDoNothing();

    const notifications = [...destinations.entries()].map(
      ([userId, newLeague]) => {
        const prev = ancienParId.get(userId);
        return {
          newLeague,
          oldLeague: prev?.league ?? "bronze",
          shieldSaved: Boolean(prev?.shield && newLeague === prev.league),
          userId,
          weekKey,
        };
      }
    );
    return { notifications, weekKey };
  });

  if (!outcome) {
    return null;
  }

  const NOTIF_CHUNK_SIZE = 10;
  for (let i = 0; i < outcome.notifications.length; i += NOTIF_CHUNK_SIZE) {
    const chunk = outcome.notifications.slice(i, i + NOTIF_CHUNK_SIZE);
    await Promise.all(chunk.map((notif) => notifierClotureLigueQuizzly(notif)));
  }
  return outcome.weekKey;
}

export async function assurerSiege(
  userId: string,
  maintenant = new Date()
): Promise<void> {
  const weekKey = semaineIso(jourParis(maintenant));
  // Lecture légère avant tout verrou transactionnel : si le siège de la semaine
  // existe déjà (99 % des appels), aucun verrou advisory ni transaction Neon n'est pris.
  try {
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    let readDb: ReturnType<typeof getHttpDb> | ReturnType<typeof getDb>;
    if (hasDbUrl && typeof getHttpDb === "function") {
      readDb = getHttpDb();
    } else {
      await dbReady();
      readDb = getDb();
    }
    const [dejaPresent] = await readDb
      .select({ userId: quizzlyLeagueSeat.userId })
      .from(quizzlyLeagueSeat)
      .where(
        and(
          eq(quizzlyLeagueSeat.userId, userId),
          eq(quizzlyLeagueSeat.weekKey, weekKey)
        )
      )
      .limit(1);
    if (dejaPresent) {
      return;
    }
  } catch {
    // Repli vers le chemin transactionnel complet ci-dessous
  }

  await dbReady();
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${VERROU}))`);
    const [existant] = await tx
      .select({ userId: quizzlyLeagueSeat.userId })
      .from(quizzlyLeagueSeat)
      .where(
        and(
          eq(quizzlyLeagueSeat.userId, userId),
          eq(quizzlyLeagueSeat.weekKey, weekKey)
        )
      )
      .limit(1);
    if (existant) {
      return;
    }
    const [profil] = await tx
      .select({ league: quizzlyProfile.league })
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, userId))
      .limit(1);
    if (!profil) {
      return;
    }
    const league = ligueOuBronze(profil.league);
    const cohortes = await tx
      .select({ id: quizzlyLeagueCohort.id })
      .from(quizzlyLeagueCohort)
      .where(
        and(
          eq(quizzlyLeagueCohort.weekKey, weekKey),
          eq(quizzlyLeagueCohort.league, league)
        )
      );
    let cohortId: string | null = null;
    // Un seul GROUP BY au lieu d'un `count(*)` par cohorte : N allers-retours
    // Neon devenus 1.
    const comptes = cohortes.length
      ? await tx
          .select({
            cohortId: quizzlyLeagueSeat.cohortId,
            total: sql<number>`count(*)::int`,
          })
          .from(quizzlyLeagueSeat)
          .where(
            inArray(
              quizzlyLeagueSeat.cohortId,
              cohortes.map((cohorte) => cohorte.id)
            )
          )
          .groupBy(quizzlyLeagueSeat.cohortId)
      : [];
    const totalParCohorte = new Map(
      comptes.map((compte) => [compte.cohortId, Number(compte.total ?? 0)])
    );
    for (const cohorte of cohortes) {
      if ((totalParCohorte.get(cohorte.id) ?? 0) < COHORT_SIZE) {
        cohortId = cohorte.id;
        break;
      }
    }
    if (!cohortId) {
      const [cree] = await tx
        .insert(quizzlyLeagueCohort)
        .values({ league, weekKey })
        .returning({ id: quizzlyLeagueCohort.id });
      cohortId = cree?.id ?? null;
    }
    if (!cohortId) {
      return;
    }
    await tx
      .insert(quizzlyLeagueSeat)
      .values({
        cohortId,
        league,
        userId,
        weekKey,
        weeklyXp: 0,
      })
      .onConflictDoNothing();
  });
}

export async function lireCohorte(
  userId: string,
  maintenant = new Date()
): Promise<CohorteLue | null> {
  const weekKey = semaineIso(jourParis(maintenant));
  await dbReady();
  const db = getDb();
  const [siege] = await db
    .select({
      cohortId: quizzlyLeagueSeat.cohortId,
      league: quizzlyLeagueSeat.league,
      weeklyXp: quizzlyLeagueSeat.weeklyXp,
    })
    .from(quizzlyLeagueSeat)
    .where(
      and(
        eq(quizzlyLeagueSeat.userId, userId),
        eq(quizzlyLeagueSeat.weekKey, weekKey)
      )
    )
    .limit(1);
  if (!siege) {
    return null;
  }
  const [lignes, profil] = await Promise.all([
    db
      .select({
        cosmetics: quizzlyProfile.cosmetics,
        totalXp: quizzlyProfile.xp,
        userId: quizzlyLeagueSeat.userId,
        weeklyXp: quizzlyLeagueSeat.weeklyXp,
      })
      .from(quizzlyLeagueSeat)
      .innerJoin(
        quizzlyProfile,
        eq(quizzlyProfile.userId, quizzlyLeagueSeat.userId)
      )
      .where(eq(quizzlyLeagueSeat.cohortId, siege.cohortId)),
    db
      .select({ leagueShieldWeek: quizzlyProfile.leagueShieldWeek })
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, userId))
      .limit(1),
  ]);
  const league = ligueOuBronze(siege.league);
  const cosmetiquesParId = new Map(
    lignes.map((ligne) => [
      ligne.userId,
      normaliserCosmetiques(ligne.cosmetics),
    ])
  );
  const membres: MembreCohorte[] = lignes.map((ligne) => ({
    league,
    shield: ligne.userId === userId && profil[0]?.leagueShieldWeek === weekKey,
    totalXp: ligne.totalXp,
    userId: ligne.userId,
    weeklyXp: ligne.weeklyXp,
  }));
  const tries = [...membres].sort(comparerMembres);
  return {
    clotureAt: clotureLigueParis(weekKey),
    league,
    lignes: tries.map((ligne, index) => {
      const cos = cosmetiquesParId.get(ligne.userId);
      return {
        equippedBadge: cos?.equippedBadge ?? null,
        equippedFrame: cos?.equippedFrame ?? null,
        equippedTitle: cos?.equippedTitle ?? null,
        league,
        rank: index + 1,
        totalXp: ligne.totalXp,
        userId: ligne.userId,
        weeklyXp: ligne.weeklyXp,
      };
    }),
    liguePrecedente: liguePrecedente(league),
    ligueSuivante: ligueSuivante(league),
    moi: seuilsLigue(membres, userId),
    shieldActif: profil[0]?.leagueShieldWeek === weekKey,
    weekKey,
    weeklyXp: siege.weeklyXp,
  };
}

export async function xpSemaine(
  userId: string,
  weekKey: string
): Promise<number> {
  await dbReady();
  const [siege] = await getDb()
    .select({ weeklyXp: quizzlyLeagueSeat.weeklyXp })
    .from(quizzlyLeagueSeat)
    .where(
      and(
        eq(quizzlyLeagueSeat.userId, userId),
        eq(quizzlyLeagueSeat.weekKey, weekKey)
      )
    )
    .limit(1);
  return siege?.weeklyXp ?? 0;
}
