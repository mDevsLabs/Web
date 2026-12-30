import { and, eq, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { isPaidTier } from "@/lib/auth/plan";
import { dbReady } from "@/lib/db/queries/connection";
import { createNotification } from "@/lib/db/queries/notifications";
import { agentSchedule, maySettings } from "@/lib/db/schema";
import { getPersistedTier } from "@/lib/db/users";
import { runScheduledMayBriefings } from "@/lib/may/briefing";
import { stopIdleComputerSessions } from "@/lib/may/computer/sessions";
import { processComputerExpirations } from "@/lib/may/computer/workspace";
import { processMayGraceExpirations } from "@/lib/may/quota";
import {
  computeNextMayScheduleDueAt,
  launchMayBackgroundTask,
  type MayScheduleRecurrence,
} from "@/lib/may/tasks";
import { getMayChat } from "@/lib/may/thread";
import { normalizeTierKey } from "@/lib/plans/tier-limits";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 120;

/**
 * Tick événementiel May (`/api/cron/may`) déclenché par QStash ou à la demande.
 *
 * Exécute :
 * 1. Les rappels et purges de fin de délai de grâce après downgrade.
 * 2. Les rappels et veilles May arrivés à échéance (`AgentSchedule` avec
 *    `config.originChannel = 'may'`), en revérifiant systématiquement le plan
 *    payant, le cycle de vie `active` et le quota avant toute exécution.
 */
async function handleMayCron(request: Request) {
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  try {
    const bodyResult = await readBoundedJsonBody<{ action?: string } | null>(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      { fallbackOnInvalidJson: null }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;

    if (body?.action === "daily_briefing") {
      const briefings = await runScheduledMayBriefings();
      return NextResponse.json({
        action: "daily_briefing",
        ...briefings,
        timestamp: new Date().toISOString(),
      });
    }

    const grace = await processMayGraceExpirations();
    const computerMaintenance = await Promise.all([
      processComputerExpirations().catch(() => ({
        expiredFiles: 0,
        expiredJournal: 0,
        warnedUsers: 0,
      })),
      stopIdleComputerSessions().catch(() => ({
        stopped: 0,
        vmSuspended: false,
      })),
    ]);
    const db = await dbReady();
    const now = new Date();

    const dueSchedules = await db
      .select()
      .from(agentSchedule)
      .where(
        and(
          eq(agentSchedule.status, "active"),
          lte(agentSchedule.nextDueAt, now),
          sql`(${agentSchedule.config}->>'originChannel') = 'may'`
        )
      )
      .limit(20);

    let schedulesExecuted = 0;
    let schedulesSkipped = 0;

    for (const sched of dueSchedules) {
      const cfg = (sched.config ?? {}) as Record<string, unknown>;
      const rule = (sched.rule ?? {}) as Record<string, unknown>;

      // Re-vérifie côté serveur le plan payant et le cycle de vie actif
      const persisted = await getPersistedTier({ userId: sched.userId });
      const tier = persisted.ok ? normalizeTierKey(persisted.tier) : "free";
      const [settingsRow] = await db
        .select({ lifecycleState: maySettings.lifecycleState })
        .from(maySettings)
        .where(eq(maySettings.userId, sched.userId))
        .limit(1);

      if (
        !isPaidTier(tier) ||
        !settingsRow ||
        settingsRow.lifecycleState !== "active"
      ) {
        await db
          .update(agentSchedule)
          .set({ status: "paused", updatedAt: now })
          .where(eq(agentSchedule.id, sched.id));
        schedulesSkipped += 1;
        continue;
      }

      const chatRow = await getMayChat(sched.userId);
      if (!chatRow) {
        schedulesSkipped += 1;
        continue;
      }

      const taskKind =
        cfg.taskKind === "watch" || cfg.taskKind === "reminder"
          ? cfg.taskKind
          : "background_task";

      const launchRes = await launchMayBackgroundTask({
        chatId: chatRow.id,
        instructions: sched.instructions,
        isScheduled: true,
        kind: taskKind,
        label: sched.title,
        notifyUrgent: Boolean(cfg.notifyUrgent),
        scheduleId: sched.id,
        tier,
        userId: sched.userId,
      });

      if (!launchRes.ok) {
        await db
          .update(agentSchedule)
          .set({ lastError: launchRes.message, updatedAt: now })
          .where(eq(agentSchedule.id, sched.id))
          .catch(() => {});
        await createNotification({
          body: `La tâche planifiée May « ${sched.title} » n'a pas pu démarrer : ${launchRes.message}`,
          dedupeKey: `may:sched:err:${sched.id}:${now.toISOString().slice(0, 13)}`,
          link: "/may",
          title: "May — Échec de tâche planifiée",
          type: "may_task_failed",
          userId: sched.userId,
        }).catch(() => {});
      }

      const rawRecurrence = String(rule.kind ?? "once");
      const recurrence: MayScheduleRecurrence =
        rawRecurrence === "hourly" ||
        rawRecurrence === "daily" ||
        rawRecurrence === "weekly" ||
        rawRecurrence === "monthly"
          ? rawRecurrence
          : "once";

      if (recurrence === "once") {
        await db
          .update(agentSchedule)
          .set({ lastRunAt: now, status: "paused", updatedAt: now })
          .where(eq(agentSchedule.id, sched.id));
      } else {
        const nextDue = computeNextMayScheduleDueAt({
          dayOfMonth:
            typeof rule.dayOfMonth === "number" ? rule.dayOfMonth : null,
          from: now,
          hour:
            typeof rule.hour === "number"
              ? rule.hour
              : sched.nextDueAt.getHours(),
          minute:
            typeof rule.minute === "number"
              ? rule.minute
              : sched.nextDueAt.getMinutes(),
          recurrence,
          timezone: sched.timezone,
        });
        await db
          .update(agentSchedule)
          .set({ lastRunAt: now, nextDueAt: nextDue, updatedAt: now })
          .where(eq(agentSchedule.id, sched.id));
      }
      schedulesExecuted += 1;
    }

    return NextResponse.json({
      computerExpirations: computerMaintenance[0],
      computerIdleSessions: computerMaintenance[1],
      gracePurged: grace.purged,
      graceReminded: grace.reminded,
      schedulesExecuted,
      schedulesSkipped,
      timestamp: now.toISOString(),
    });
  } catch (error) {
    console.error("[cron/may] Échec du tick :", error);
    return errorResponse("internal_error", {
      message: "Le tick événementiel May a échoué.",
    });
  }
}

export async function GET(request: Request) {
  return handleMayCron(request);
}

export async function POST(request: Request) {
  return handleMayCron(request);
}
