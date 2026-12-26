import "server-only";
import { planifierReveil } from "@/lib/cron/schedule";
import { observeWakeScheduleResult } from "@/lib/cron/wake-observer";
import { executeScheduledMessage } from "../executor";

const PLANNING_TICK_CONCURRENCY = 3;
const PLANNING_TICK_BUDGET_MS = 285_000;
const PLANNING_TICK_DEADLINE_BUFFER_MS = 10_000;

export interface PlanningTickReport {
  deferredCount: number;
  executedCount: number;
  remainingCount: number;
  results: Array<{ id: string; status: string } & Record<string, unknown>>;
  stoppedEarly: boolean;
  timestamp: string;
  wakeScheduled?: boolean;
}

/**
 * Exécute un tick Planning avec deadline globale (avant `maxDuration=300`),
 * concurrence bornée (3 items max, claims atomiques anti-doublon) et
 * replanification QStash immédiate s'il reste des items dus ou interrompus.
 */
export async function runPlanningTick(options?: {
  budgetMs?: number;
  concurrency?: number;
  deadlineBufferMs?: number;
}): Promise<PlanningTickReport> {
  const { getDueScheduledMessages } = await import("@/lib/db/queries");
  const budgetMs = Math.max(1000, options?.budgetMs ?? PLANNING_TICK_BUDGET_MS);
  const bufferMs = Math.max(
    0,
    options?.deadlineBufferMs ?? PLANNING_TICK_DEADLINE_BUFFER_MS
  );
  const deadline = Date.now() + budgetMs;
  const maxWorkers = Math.max(
    1,
    Math.min(10, options?.concurrency ?? PLANNING_TICK_CONCURRENCY)
  );

  const dueItems = await getDueScheduledMessages();
  const results: Array<
    { id: string; status: string } & Record<string, unknown>
  > = [];
  let executedCount = 0;
  let deferredCount = 0;
  let deadlineDeferredCount = 0;
  let stoppedEarly = false;
  let cursor = 0;

  const tickController = new AbortController();
  const abortAfterMs = Math.max(500, budgetMs - Math.min(5000, bufferMs / 2));
  const timer = setTimeout(() => {
    tickController.abort("planning_tick_deadline");
  }, abortAfterMs);

  try {
    const workerCount = Math.min(maxWorkers, dueItems.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < dueItems.length) {
        if (
          tickController.signal.aborted ||
          Date.now() >= deadline - bufferMs
        ) {
          stoppedEarly = true;
          break;
        }
        const idx = cursor;
        cursor += 1;
        const item = dueItems[idx];
        if (!item) break;
        try {
          const res = await executeScheduledMessage(item.id, {
            abortSignal: tickController.signal,
          });
          results.push({ id: item.id, ...res });
          if ((res as { deferred?: boolean }).deferred) {
            deferredCount += 1;
            if ((res as { reason?: string }).reason === "deadline") {
              deadlineDeferredCount += 1;
              stoppedEarly = true;
            }
          } else {
            executedCount += 1;
          }
        } catch (err: any) {
          results.push({
            error: err?.message || String(err),
            id: item.id,
            status: "failed",
          });
        }
      }
    });
    await Promise.all(workers);
  } finally {
    clearTimeout(timer);
  }

  let remainingCount =
    Math.max(0, dueItems.length - cursor) + deadlineDeferredCount;
  let wakeScheduled: boolean | undefined;

  if (stoppedEarly || dueItems.length >= 20) {
    const leftover = await getDueScheduledMessages().catch(() => []);
    remainingCount = Math.max(remainingCount, leftover.length);
    if (remainingCount > 0 || stoppedEarly) {
      const nextWake = new Date(Date.now() + 2000);
      const wakeResult = await planifierReveil({
        deduplicationId: `planning-overflow-${nextWake.getTime()}`,
        echeance: nextWake,
        payload: { reason: "planning_tick_overflow" },
        route: "/api/cron/planning",
      });
      const wake = observeWakeScheduleResult(wakeResult, {
        entityId: "planning-tick-overflow",
        kind: "planning",
        route: "/api/cron/planning",
      });
      wakeScheduled = wake.wakeScheduled;
    }
  }

  return {
    deferredCount,
    executedCount,
    remainingCount,
    results,
    stoppedEarly,
    timestamp: new Date().toISOString(),
    ...(wakeScheduled === undefined ? {} : { wakeScheduled }),
  };
}
