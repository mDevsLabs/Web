import "server-only";

import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { dbReady, getDb, getRawClient } from "@/lib/db/queries";
import {
  quizzlyChallenge,
  quizzlyFollowMirror,
  quizzlyFriendship,
  quizzlyGiftTransaction,
  quizzlyLeagueSeat,
  quizzlyPrivateLeague,
  quizzlyPrivateLeagueMember,
  quizzlyProfile,
} from "@/lib/db/schema";
import { corrigerQuiz } from "@/lib/quizzly/grade";
import { obtenirQuiz } from "@/lib/quizzly/load";
import { notifierCadeauQuizzly } from "@/lib/quizzly/notifications";
import { portraitsPour } from "@/lib/quizzly/portraits";
import { listerArticlesPersonnalises } from "@/lib/quizzly/queries/quests-shop-reports";
import {
  appliquerAchat,
  HEARTS_MAX,
  jourParis,
  normaliserCosmetiques,
  semaineIso,
} from "@/lib/quizzly/rules";
import type { SubmittedAnswer } from "@/lib/quizzly/schema";
import { articleBoutique } from "@/lib/quizzly/shop";
import {
  miroirAbonnements,
  retirerAbonnements,
} from "@/lib/quizzly/vibe-follows";

const LEAGUE_INVITE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function genererCodeInvite(prefix: string): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  // 10 caractères CSPRNG sur alphabet de 32 → 50 bits d'entropie ; tient dans varchar(16).
  for (let i = 0; i < 10; i += 1) {
    suffix += chars[randomInt(0, chars.length)] ?? "X";
  }
  return `${prefix}-${suffix}`;
}

export async function trouverUtilisateurParIdentifiant(
  identifiant: string
): Promise<string | null> {
  const propre = identifiant.trim().replace(/^@/, "").toLowerCase();
  if (!propre) return null;
  await dbReady();
  const client = getRawClient();
  if (!client) return null;
  const rows = (await client`
    SELECT id::text AS id
    FROM users
    WHERE lower(username) = ${propre} OR lower(email) = ${propre}
    LIMIT 1
  `) as unknown as Array<{ id: string }>;
  return rows[0]?.id ?? null;
}

export async function sontAmisAcceptes(
  userA: string,
  userB: string
): Promise<boolean> {
  await dbReady();
  const rows = await getDb()
    .select({ id: quizzlyFriendship.id })
    .from(quizzlyFriendship)
    .where(
      and(
        eq(quizzlyFriendship.status, "accepted"),
        or(
          and(
            eq(quizzlyFriendship.requesterId, userA),
            eq(quizzlyFriendship.addresseeId, userB)
          ),
          and(
            eq(quizzlyFriendship.requesterId, userB),
            eq(quizzlyFriendship.addresseeId, userA)
          )
        )
      )
    )
    .limit(1);
  return rows.length > 0;
}

export async function listerEspaceSocial(userId: string) {
  await dbReady();
  const db = getDb();
  const semaine = semaineIso(jourParis(new Date()));

  const [friendRows, giftRows, challengeRows, myLeagueLinks] =
    await Promise.all([
      db
        .select()
        .from(quizzlyFriendship)
        .where(
          or(
            eq(quizzlyFriendship.requesterId, userId),
            eq(quizzlyFriendship.addresseeId, userId)
          )
        )
        .orderBy(desc(quizzlyFriendship.createdAt))
        .limit(100),
      db
        .select()
        .from(quizzlyGiftTransaction)
        .where(
          or(
            eq(quizzlyGiftTransaction.toUserId, userId),
            eq(quizzlyGiftTransaction.fromUserId, userId)
          )
        )
        .orderBy(desc(quizzlyGiftTransaction.createdAt))
        .limit(30),
      db
        .select()
        .from(quizzlyChallenge)
        .where(
          or(
            eq(quizzlyChallenge.challengerId, userId),
            eq(quizzlyChallenge.opponentId, userId)
          )
        )
        .orderBy(desc(quizzlyChallenge.createdAt))
        .limit(20),
      db
        .select({ leagueId: quizzlyPrivateLeagueMember.leagueId })
        .from(quizzlyPrivateLeagueMember)
        .where(eq(quizzlyPrivateLeagueMember.userId, userId)),
    ]);

  const leagueIds = myLeagueLinks.map((l) => l.leagueId);
  const [leagueDefs, leagueMembers] =
    leagueIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(quizzlyPrivateLeague)
            .where(inArray(quizzlyPrivateLeague.id, leagueIds)),
          db
            .select()
            .from(quizzlyPrivateLeagueMember)
            .where(inArray(quizzlyPrivateLeagueMember.leagueId, leagueIds)),
        ])
      : [[], []];

  const userIds = new Set<string>([userId]);
  for (const f of friendRows) {
    userIds.add(f.requesterId);
    userIds.add(f.addresseeId);
  }
  for (const g of giftRows) {
    userIds.add(g.fromUserId);
    userIds.add(g.toUserId);
  }
  for (const c of challengeRows) {
    userIds.add(c.challengerId);
    userIds.add(c.opponentId);
  }
  for (const m of leagueMembers) {
    userIds.add(m.userId);
  }

  const uniqueIds = [...userIds];
  const [portraits, seatRows] = await Promise.all([
    portraitsPour(uniqueIds),
    uniqueIds.length > 0
      ? db
          .select({
            userId: quizzlyLeagueSeat.userId,
            weeklyXp: quizzlyLeagueSeat.weeklyXp,
          })
          .from(quizzlyLeagueSeat)
          .where(
            and(
              inArray(quizzlyLeagueSeat.userId, uniqueIds),
              eq(quizzlyLeagueSeat.weekKey, semaine)
            )
          )
      : Promise.resolve([]),
  ]);
  const weeklyByUser = new Map(seatRows.map((s) => [s.userId, s.weeklyXp]));

  const formatUser = (id: string) => {
    const p = portraits.get(id);
    return {
      avatarUrl: p?.avatarUrl ?? null,
      displayName: p?.displayName ?? "Élève",
      userId: id,
      username: p?.username ?? "",
      weeklyXp: weeklyByUser.get(id) ?? 0,
    };
  };

  const friends = friendRows
    .filter((r) => r.status === "accepted")
    .map((r) => {
      const otherId = r.requesterId === userId ? r.addresseeId : r.requesterId;
      return {
        friendshipId: r.id,
        ...formatUser(otherId),
      };
    });

  const incomingRequests = friendRows
    .filter((r) => r.status === "pending" && r.addresseeId === userId)
    .map((r) => ({
      createdAt: r.createdAt.toISOString(),
      friendshipId: r.id,
      ...formatUser(r.requesterId),
    }));

  const outgoingRequests = friendRows
    .filter((r) => r.status === "pending" && r.requesterId === userId)
    .map((r) => ({
      createdAt: r.createdAt.toISOString(),
      friendshipId: r.id,
      ...formatUser(r.addresseeId),
    }));

  const privateLeagues = leagueDefs.map((l) => {
    const membres = leagueMembers
      .filter((m) => m.leagueId === l.id)
      .map((m) => formatUser(m.userId))
      .sort((a, b) => b.weeklyXp - a.weeklyXp);
    return {
      id: l.id,
      inviteCode: l.inviteCode,
      isOwner: l.ownerId === userId,
      members: membres,
      name: l.name,
    };
  });

  const challenges = challengeRows.map((c) => ({
    challenger: formatUser(c.challengerId),
    challengerScore: c.challengerScore,
    createdAt: c.createdAt.toISOString(),
    id: c.id,
    isChallenger: c.challengerId === userId,
    opponent: formatUser(c.opponentId),
    opponentScore: c.opponentScore,
    quizId: c.quizId,
    quizTitle: c.quizTitle,
    status: c.status,
    winnerId: c.winnerId,
  }));

  const gifts = giftRows.map((g) => ({
    createdAt: g.createdAt.toISOString(),
    from: formatUser(g.fromUserId),
    id: g.id,
    itemId: g.itemId,
    itemLabel: g.itemLabel,
    message: g.message,
    priceGems: g.priceGems,
    to: formatUser(g.toUserId),
  }));

  return {
    challenges,
    friends,
    gifts,
    incomingRequests,
    outgoingRequests,
    privateLeagues,
  };
}

export async function envoyerDemandeAmi(
  requesterId: string,
  identifiantCible: string
): Promise<
  { message: string; ok: false } | { friendshipId: string; ok: true }
> {
  const addresseeId = await trouverUtilisateurParIdentifiant(identifiantCible);
  if (!addresseeId) {
    return { message: "Élève introuvable.", ok: false };
  }
  if (addresseeId === requesterId) {
    return { message: "Impossible de s'ajouter soi-même.", ok: false };
  }
  const db = getDb();
  const existing = await db
    .select()
    .from(quizzlyFriendship)
    .where(
      or(
        and(
          eq(quizzlyFriendship.requesterId, requesterId),
          eq(quizzlyFriendship.addresseeId, addresseeId)
        ),
        and(
          eq(quizzlyFriendship.requesterId, addresseeId),
          eq(quizzlyFriendship.addresseeId, requesterId)
        )
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return { message: "Une relation existe déjà avec cet élève.", ok: false };
  }

  const [created] = await db
    .insert(quizzlyFriendship)
    .values({
      addresseeId,
      requesterId,
      status: "pending",
    })
    .returning({ id: quizzlyFriendship.id });

  return { friendshipId: created?.id ?? "", ok: true };
}

export async function repondreDemandeAmi(
  userId: string,
  friendshipId: string,
  action: "accept" | "decline" | "remove"
): Promise<{ message: string; ok: false } | { ok: true }> {
  await dbReady();
  const db = getDb();
  const [row] = await db
    .select()
    .from(quizzlyFriendship)
    .where(eq(quizzlyFriendship.id, friendshipId))
    .limit(1);

  if (!row) {
    return { message: "Demande introuvable.", ok: false };
  }
  const impliques = row.requesterId === userId || row.addresseeId === userId;
  if (!impliques) {
    return { message: "Accès refusé.", ok: false };
  }

  if (action === "accept") {
    if (row.addresseeId !== userId) {
      return { message: "Seul le destinataire peut accepter.", ok: false };
    }
    const now = new Date();
    const portraits = await portraitsPour([row.requesterId, row.addresseeId]);
    const vibeA = portraits.get(row.requesterId)?.vibeUserId;
    const vibeB = portraits.get(row.addresseeId)?.vibeUserId;
    const paires =
      vibeA && vibeB
        ? await miroirAbonnements(vibeA, vibeB).catch(() => [])
        : [];

    await db.transaction(async (tx) => {
      await tx
        .update(quizzlyFriendship)
        .set({
          mirroredAt: now,
          respondedAt: now,
          status: "accepted",
        })
        .where(eq(quizzlyFriendship.id, friendshipId));
      if (paires.length > 0) {
        await tx
          .insert(quizzlyFollowMirror)
          .values(
            paires.map((p) => ({
              followerVibeId: p.followerVibeId,
              followingVibeId: p.followingVibeId,
              friendshipId,
            }))
          )
          .onConflictDoNothing();
      }
    });
    return { ok: true };
  }

  const mirrors = await db
    .select()
    .from(quizzlyFollowMirror)
    .where(eq(quizzlyFollowMirror.friendshipId, friendshipId));
  if (mirrors.length > 0) {
    await retirerAbonnements(mirrors).catch(() => undefined);
  }
  await db
    .delete(quizzlyFriendship)
    .where(eq(quizzlyFriendship.id, friendshipId));
  return { ok: true };
}

export async function offrirArticleAmi(params: {
  fromUserId: string;
  itemId: string;
  message?: string;
  senderName: string;
  toUserId: string;
}): Promise<{ gemsLeft: number; ok: true } | { message: string; ok: false }> {
  if (params.fromUserId === params.toUserId) {
    return {
      message: "Impossible de s'offrir un article à soi-même.",
      ok: false,
    };
  }
  const amis = await sontAmisAcceptes(params.fromUserId, params.toUserId);
  if (!amis) {
    return {
      message: "Vous devez d'abord être amis pour envoyer un cadeau.",
      ok: false,
    };
  }
  const customs = await listerArticlesPersonnalises();
  const article = articleBoutique(params.itemId, customs);
  if (!article || article.price <= 0 || article.kind === "daily") {
    return { message: "Cet article ne peut pas être offert.", ok: false };
  }

  const now = new Date();
  const cleanMsg = params.message?.trim().slice(0, 240) || null;
  const db = getDb();

  const txResult = await db.transaction(async (tx) => {
    await tx
      .insert(quizzlyProfile)
      .values({ userId: params.toUserId })
      .onConflictDoNothing({ target: quizzlyProfile.userId });

    const [sender] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, params.fromUserId))
      .for("update")
      .limit(1);
    const [recipient] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, params.toUserId))
      .for("update")
      .limit(1);

    if (!sender || !recipient) {
      return { message: "Profil introuvable.", ok: false as const };
    }
    if (sender.gems < article.price) {
      return { message: "Pas assez de gemmes.", ok: false as const };
    }

    const recipientCosmetics = normaliserCosmetiques(recipient.cosmetics);
    const dejaPossede =
      (article.kind === "frame" &&
        recipientCosmetics.ownedFrames.includes(article.id)) ||
      (article.kind === "title" &&
        (recipientCosmetics.ownedTitles ?? []).includes(article.id)) ||
      (article.kind === "badge" &&
        (recipientCosmetics.ownedBadges ?? []).includes(article.id));

    let nextRecipientUpdate: Partial<typeof quizzlyProfile.$inferInsert> = {
      updatedAt: now,
    };

    if (dejaPossede) {
      nextRecipientUpdate.gems = recipient.gems + Math.round(article.price / 2);
    } else if (article.kind === "hearts") {
      nextRecipientUpdate.hearts = Math.min(
        HEARTS_MAX,
        recipient.hearts + (article.heartsAmount ?? HEARTS_MAX)
      );
      nextRecipientUpdate.heartsUpdatedAt = now;
    } else {
      const aujourdhui = jourParis(now);
      const semaine = semaineIso(aujourdhui);
      const applique = appliquerAchat(
        article,
        {
          gems: recipient.gems + article.price,
          hearts: recipient.hearts,
          lastDailyGift: recipient.lastDailyGift,
          leagueShieldWeek: recipient.leagueShieldWeek,
          ownedBadges: recipientCosmetics.ownedBadges,
          ownedFrames: recipientCosmetics.ownedFrames,
          ownedTitles: recipientCosmetics.ownedTitles,
          streakFreezes: recipient.streakFreezes,
          xpBoostUntil: recipient.xpBoostUntil,
        },
        { aujourdhui, maintenant: now, semaine }
      );
      nextRecipientUpdate = {
        cosmetics: {
          ...recipientCosmetics,
          ownedBadges: applique.ownedBadges,
          ownedFrames: applique.ownedFrames,
          ownedTitles: applique.ownedTitles,
        },
        hearts: applique.hearts,
        leagueShieldWeek: applique.leagueShieldWeek,
        streakFreezes: applique.streakFreezes,
        updatedAt: now,
        xpBoostUntil: applique.xpBoostUntil,
      };
    }

    const gemsLeft = sender.gems - article.price;
    await tx
      .update(quizzlyProfile)
      .set({ gems: gemsLeft, updatedAt: now })
      .where(eq(quizzlyProfile.userId, params.fromUserId));

    await tx
      .update(quizzlyProfile)
      .set(nextRecipientUpdate)
      .where(eq(quizzlyProfile.userId, params.toUserId));

    const [giftRow] = await tx
      .insert(quizzlyGiftTransaction)
      .values({
        fromUserId: params.fromUserId,
        itemId: article.id,
        itemLabel: article.label,
        message: cleanMsg,
        priceGems: article.price,
        toUserId: params.toUserId,
      })
      .returning({ id: quizzlyGiftTransaction.id });

    return {
      gemsLeft,
      giftId: giftRow?.id ?? "",
      ok: true as const,
    };
  });

  if (!txResult.ok) {
    return txResult;
  }

  await notifierCadeauQuizzly({
    giftId: txResult.giftId,
    label: article.label,
    senderName: params.senderName,
    userId: params.toUserId,
  }).catch(() => undefined);

  return { gemsLeft: txResult.gemsLeft, ok: true };
}

export async function creerDefi(params: {
  challengerId: string;
  opponentId: string;
  quizId: string;
}): Promise<{ id: string; ok: true } | { message: string; ok: false }> {
  if (!(await sontAmisAcceptes(params.challengerId, params.opponentId))) {
    return { message: "Vous ne pouvez défier qu'un ami.", ok: false };
  }
  const quiz = await obtenirQuiz(params.quizId);
  if (!quiz) {
    return { message: "Quiz introuvable.", ok: false };
  }
  await dbReady();
  const [created] = await getDb()
    .insert(quizzlyChallenge)
    .values({
      challengerId: params.challengerId,
      opponentId: params.opponentId,
      quizId: quiz.id,
      quizTitle: `${quiz.subjectLabel} · ${quiz.title}`.slice(0, 160),
      status: "pending",
    })
    .returning({ id: quizzlyChallenge.id });
  return { id: created?.id ?? "", ok: true };
}

export async function enregistrerScoreDefi(params: {
  answers: SubmittedAnswer[];
  challengeId: string;
  userId: string;
}): Promise<
  | {
      completed: boolean;
      ok: true;
      score: number;
      totalCount: number;
      winnerId: string | null;
    }
  | {
      message: string;
      ok: false;
      status: "conflict" | "invalid" | "not_found";
    }
> {
  await dbReady();
  const db = getDb();
  const [meta] = await db
    .select()
    .from(quizzlyChallenge)
    .where(eq(quizzlyChallenge.id, params.challengeId))
    .limit(1);
  if (!meta) {
    return { message: "Défi introuvable.", ok: false, status: "not_found" };
  }
  if (
    meta.challengerId !== params.userId &&
    meta.opponentId !== params.userId
  ) {
    return { message: "Défi introuvable.", ok: false, status: "not_found" };
  }

  const quiz = await obtenirQuiz(meta.quizId);
  if (!quiz || quiz.questions.length === 0) {
    return {
      message: "Le quiz du défi est introuvable.",
      ok: false,
      status: "invalid",
    };
  }
  const grade = corrigerQuiz(quiz.questions, params.answers);
  const totalCount = Math.max(1, quiz.questions.length);
  const computedScore = Math.min(totalCount, Math.max(0, grade.correctCount));

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(quizzlyChallenge)
      .where(eq(quizzlyChallenge.id, params.challengeId))
      .for("update")
      .limit(1);
    if (!row) {
      return {
        message: "Défi introuvable.",
        ok: false as const,
        status: "not_found" as const,
      };
    }
    if (
      row.challengerId !== params.userId &&
      row.opponentId !== params.userId
    ) {
      return {
        message: "Défi introuvable.",
        ok: false as const,
        status: "not_found" as const,
      };
    }
    if (row.status === "completed") {
      return {
        message: "Ce défi est déjà clôturé et ne peut plus être modifié.",
        ok: false as const,
        status: "conflict" as const,
      };
    }

    const isChallenger = row.challengerId === params.userId;
    if (
      (isChallenger && row.challengerScore !== null) ||
      (!isChallenger && row.opponentScore !== null)
    ) {
      return {
        message: "Votre score a déjà été enregistré pour ce défi.",
        ok: false as const,
        status: "conflict" as const,
      };
    }

    const nextChallenger = isChallenger ? computedScore : row.challengerScore;
    const nextOpponent = isChallenger ? row.opponentScore : computedScore;
    const completed =
      nextChallenger !== null &&
      nextChallenger !== undefined &&
      nextOpponent !== null &&
      nextOpponent !== undefined;

    const winnerId = completed
      ? nextChallenger > nextOpponent
        ? row.challengerId
        : nextOpponent > nextChallenger
          ? row.opponentId
          : null
      : null;

    await tx
      .update(quizzlyChallenge)
      .set({
        challengerScore: nextChallenger,
        ...(completed ? { completedAt: new Date() } : {}),
        opponentScore: nextOpponent,
        status: completed ? "completed" : "pending",
        winnerId,
      })
      .where(eq(quizzlyChallenge.id, row.id));

    return {
      completed,
      ok: true as const,
      score: computedScore,
      totalCount,
      winnerId,
    };
  });
}

export async function creerLiguePrivee(ownerId: string, name: string) {
  await dbReady();
  const db = getDb();
  const inviteCode = genererCodeInvite("LGP");
  const inviteExpiresAt = new Date(Date.now() + LEAGUE_INVITE_TTL_MS);
  const [league] = await db
    .insert(quizzlyPrivateLeague)
    .values({
      inviteCode,
      inviteExpiresAt,
      name: name.trim().slice(0, 80),
      ownerId,
    })
    .returning();
  if (league) {
    await db
      .insert(quizzlyPrivateLeagueMember)
      .values({ leagueId: league.id, userId: ownerId })
      .onConflictDoNothing();
  }
  return league ?? null;
}

export async function rotationCodeLiguePrivee(
  ownerId: string,
  leagueId: string
): Promise<
  | { inviteCode: string; inviteExpiresAt: string; ok: true }
  | { message: string; ok: false }
> {
  await dbReady();
  const db = getDb();
  const [league] = await db
    .select()
    .from(quizzlyPrivateLeague)
    .where(eq(quizzlyPrivateLeague.id, leagueId))
    .limit(1);
  if (!league || league.ownerId !== ownerId) {
    return {
      message: "Seul le propriétaire peut renouveler le code de la ligue.",
      ok: false,
    };
  }
  const inviteCode = genererCodeInvite("LGP");
  const inviteExpiresAt = new Date(Date.now() + LEAGUE_INVITE_TTL_MS);
  await db
    .update(quizzlyPrivateLeague)
    .set({ inviteCode, inviteExpiresAt })
    .where(eq(quizzlyPrivateLeague.id, leagueId));
  return {
    inviteCode,
    inviteExpiresAt: inviteExpiresAt.toISOString(),
    ok: true,
  };
}

export async function rejoindreLiguePrivee(
  userId: string,
  inviteCode: string
): Promise<{ leagueId: string; ok: true } | { message: string; ok: false }> {
  await dbReady();
  const db = getDb();
  const code = inviteCode.trim().toUpperCase();
  const [league] = await db
    .select()
    .from(quizzlyPrivateLeague)
    .where(eq(quizzlyPrivateLeague.inviteCode, code))
    .limit(1);
  if (!league) {
    return { message: "Code de ligue privée introuvable.", ok: false };
  }
  if (league.inviteExpiresAt && league.inviteExpiresAt.getTime() < Date.now()) {
    return {
      message: "Ce code d'invitation de ligue privée a expiré.",
      ok: false,
    };
  }
  await db
    .insert(quizzlyPrivateLeagueMember)
    .values({ leagueId: league.id, userId })
    .onConflictDoNothing();
  return { leagueId: league.id, ok: true };
}
