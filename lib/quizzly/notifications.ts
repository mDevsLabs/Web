/**
 * Producteurs de notifications Quizzly et planification événementielle QStash.
 *
 * Chaque notification passe par `createNotification` (idempotente via `dedupeKey`,
 * respecte `user_notification_prefs` et les préférences Quizzly du compte).
 * Les rappels de série et clôtures de ligue utilisent `planifierReveil` (QStash)
 * sans polling périodique sur Neon.
 */

import "server-only";

import { eq } from "drizzle-orm";
import { planifierReveil } from "@/lib/cron/schedule";
import { dbReady, getDb } from "@/lib/db/queries";
import { createNotification } from "@/lib/db/queries/notifications";
import { quizzlyProfile } from "@/lib/db/schema";
import {
  clotureLigueParis,
  type LeagueId,
  libelleLigue,
} from "@/lib/quizzly/leagues";
import { normaliserPreferencesQuizzly } from "@/lib/quizzly/preferences";
import { jourParis, semaineIso } from "@/lib/quizzly/rules";

const PALIERS_SERIE = new Set([3, 7, 14, 21, 30, 50, 100, 180, 365]);

/**
 * Calcule le prochain créneau 19:30 (heure de Paris) pour le rappel quotidien.
 * Si l'utilisateur a déjà joué aujourd'hui (`playedToday`), planifie pour demain.
 */
export function prochainRappelParis(
  maintenant: Date,
  playedToday: boolean
): { echeance: Date; targetDay: string } {
  const aujourdhui = jourParis(maintenant);
  const [y, m, d] = aujourdhui.split("-").map(Number);
  const baseDay = new Date(Date.UTC(y, m - 1, d + (playedToday ? 1 : 0)));
  const targetDay = baseDay.toISOString().slice(0, 10);

  // Déterminer le décalage Europe/Paris à midi ce jour-là (UTC+1 ou UTC+2).
  const probe = new Date(`${targetDay}T12:00:00.000Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    hour12: false,
    timeZone: "Europe/Paris",
  }).formatToParts(probe);
  const parisHourAtNoonUtc = Number(
    parts.find((p) => p.type === "hour")?.value ?? "13"
  );
  const offsetHours = parisHourAtNoonUtc - 12;

  // 19:30 heure de Paris -> (19 - offsetHours):30 UTC
  let echeance = new Date(
    Date.UTC(
      baseDay.getUTCFullYear(),
      baseDay.getUTCMonth(),
      baseDay.getUTCDate(),
      19 - offsetHours,
      30,
      0
    )
  );

  if (echeance.getTime() <= maintenant.getTime()) {
    const demain = new Date(baseDay.getTime() + 86_400_000);
    const demainStr = demain.toISOString().slice(0, 10);
    echeance = new Date(
      Date.UTC(
        demain.getUTCFullYear(),
        demain.getUTCMonth(),
        demain.getUTCDate(),
        19 - offsetHours,
        30,
        0
      )
    );
    return { echeance, targetDay: demainStr };
  }

  return { echeance, targetDay };
}

export async function planifierRappelQuotidienQuizzly(params: {
  maintenant?: Date;
  playedToday?: boolean;
  remindersEnabled: boolean;
  userId: string;
}): Promise<void> {
  if (!params.remindersEnabled) {
    return;
  }
  const maintenant = params.maintenant ?? new Date();
  const { echeance, targetDay } = prochainRappelParis(
    maintenant,
    Boolean(params.playedToday)
  );
  await planifierReveil({
    deduplicationId: `quizzly-reminder-${params.userId}-${targetDay}`,
    echeance,
    payload: {
      action: "daily_reminder",
      targetDay,
      userId: params.userId,
    },
    route: "/api/cron/quizzly",
  }).catch(() => undefined);
}

export async function planifierClotureLigueQuizzly(
  maintenant = new Date()
): Promise<void> {
  const weekKey = semaineIso(jourParis(maintenant));
  const clotureIso = clotureLigueParis(weekKey);
  const echeance = new Date(Date.parse(clotureIso) + 30_000);
  if (!Number.isFinite(echeance.getTime())) {
    return;
  }
  await planifierReveil({
    deduplicationId: `quizzly-league-close-${weekKey}`,
    echeance,
    payload: { action: "close_leagues", weekKey },
    route: "/api/cron/quizzly",
  }).catch(() => undefined);
}

export async function notifierSerieQuizzly(params: {
  freezeUsed: boolean;
  jour: string;
  streakCount: number;
  userId: string;
}): Promise<void> {
  if (params.freezeUsed) {
    await createNotification({
      body: `Un gel de série a protégé ta série de ${params.streakCount} jours ! Pense à réviser aujourd'hui.`,
      dedupeKey: `quizzly-streak-freeze:${params.userId}:${params.jour}`,
      link: "/quizzly",
      origin: "mai",
      title: "Série protégée par un gel",
      type: "quizzly_streak",
      userId: params.userId,
    }).catch(() => undefined);
  }
  if (PALIERS_SERIE.has(params.streakCount)) {
    await createNotification({
      body: `Bravo ! Tu as atteint ${params.streakCount} jours de révision d'affilée sur Quizzly.`,
      dedupeKey: `quizzly-streak:${params.userId}:${params.streakCount}`,
      link: "/quizzly/profil",
      origin: "mai",
      title: `Série de ${params.streakCount} jours !`,
      type: "quizzly_streak",
      userId: params.userId,
    }).catch(() => undefined);
  }
}

export async function notifierClotureLigueQuizzly(params: {
  newLeague: LeagueId;
  oldLeague: LeagueId;
  shieldSaved?: boolean;
  userId: string;
  weekKey: string;
}): Promise<void> {
  await dbReady();
  const [profil] = await getDb()
    .select({ preferences: quizzlyProfile.preferences })
    .from(quizzlyProfile)
    .where(eq(quizzlyProfile.userId, params.userId))
    .limit(1);
  const prefs = normaliserPreferencesQuizzly(profil?.preferences);
  if (!prefs.leagueAlerts) {
    return;
  }

  const labelNew = libelleLigue(params.newLeague);
  let title = `Bilan de ligue (${params.weekKey})`;
  let body = `Tu restes en ligue ${labelNew} pour la nouvelle semaine.`;

  if (params.newLeague !== params.oldLeague) {
    const ordre: LeagueId[] = [
      "bronze",
      "silver",
      "gold",
      "platinum",
      "diamond",
      "champion",
    ];
    const monte =
      ordre.indexOf(params.newLeague) > ordre.indexOf(params.oldLeague);
    if (monte) {
      title = `Promotion en ligue ${labelNew} !`;
      body = `Félicitations ! Tu montes en ligue ${labelNew} suite au classement ${params.weekKey}.`;
    } else {
      title = `Descente en ligue ${labelNew}`;
      body = `La semaine ${params.weekKey} est close : tu repars en ligue ${labelNew}.`;
    }
  } else if (params.shieldSaved) {
    title = `Bouclier utilisé en ligue ${labelNew}`;
    body = `Ton bouclier de ligue t'a protégé de la relégation pour la semaine ${params.weekKey}.`;
  }

  await createNotification({
    body,
    dedupeKey: `quizzly-league:${params.userId}:${params.weekKey}`,
    link: "/quizzly/ligues",
    origin: "mai",
    title,
    type: "quizzly_league",
    userId: params.userId,
  }).catch(() => undefined);
}

export async function notifierCadeauQuizzly(params: {
  giftId: string;
  label: string;
  senderName: string;
  userId: string;
}): Promise<void> {
  await createNotification({
    body: `${params.senderName} t'a envoyé un cadeau Quizzly : ${params.label}.`,
    dedupeKey: `quizzly-gift:${params.userId}:${params.giftId}`,
    link: "/quizzly/amis",
    origin: "mai",
    title: "Nouveau cadeau Quizzly !",
    type: "quizzly_gift",
    userId: params.userId,
  }).catch(() => undefined);
}

export async function traiterRappelQuotidienCron(params: {
  targetDay: string;
  userId: string;
}): Promise<{ sent: boolean }> {
  await dbReady();
  const [profil] = await getDb()
    .select({
      preferences: quizzlyProfile.preferences,
      streakCount: quizzlyProfile.streakCount,
      streakLastDay: quizzlyProfile.streakLastDay,
    })
    .from(quizzlyProfile)
    .where(eq(quizzlyProfile.userId, params.userId))
    .limit(1);

  if (!profil) {
    return { sent: false };
  }
  const prefs = normaliserPreferencesQuizzly(profil.preferences);
  if (!prefs.reminders) {
    return { sent: false };
  }
  if (profil.streakLastDay === params.targetDay) {
    return { sent: false };
  }
  const created = await createNotification({
    body:
      profil.streakCount > 0
        ? `Ta série de ${profil.streakCount} jours t'attend ! Fais un quiz rapide avant minuit.`
        : "Prends 5 minutes pour ton quiz quotidien Quizzly !",
    dedupeKey: `quizzly-reminder:${params.userId}:${params.targetDay}`,
    link: "/quizzly",
    origin: "mai",
    title: "Rappel de révision Quizzly",
    type: "quizzly_reminder",
    userId: params.userId,
  });
  return { sent: Boolean(created) };
}
