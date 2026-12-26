import "server-only";

/**
 * Registre des ticks CRON de l'hôte, exécutés sur demande :
 *   - réveil événementiel QStash (`lib/cron/schedule.ts`, `CRON_EVENT_DRIVEN=on`) ;
 *   - scripts manuels (`scripts/cron/run-tick.mjs`) ou `workflow_dispatch`.
 *
 * Les ticks sont exécutés EN INTERNE en appelant le handler de la route
 * correspondante : la logique reste dans `app/api/cron/<tick>/route.ts`
 * (import dynamique pour ne charger AI SDK / Vibe que si le tick est dû).
 */

export type CronTickName =
  | "agent"
  | "connectors-sync"
  | "mai-search-alerts"
  | "may"
  | "notifications"
  | "planning"
  | "quizzly"
  | "vibe";

type CronHandler = (request: Request) => Promise<Response>;

export interface CronTickDefinition {
  /** Durée max d'un tick ; le bail dure `budgetMs` + marge. */
  budgetMs: number;
  /** Intervalle visé entre deux exécutions réussies. */
  intervalMs: number;
  load: () => Promise<CronHandler>;
  method: "GET" | "POST";
  name: CronTickName;
}

const MINUTE = 60_000;

export const CRON_TICKS: readonly CronTickDefinition[] = [
  {
    budgetMs: 285_000,
    intervalMs: 60 * MINUTE,
    load: async () => (await import("@/app/api/cron/agent/route")).POST,
    method: "POST",
    name: "agent",
  },
  {
    budgetMs: 290_000,
    intervalMs: 60 * MINUTE,
    load: async () => (await import("@/app/api/cron/planning/route")).POST,
    method: "POST",
    name: "planning",
  },
  {
    budgetMs: 60_000,
    intervalMs: 60 * MINUTE,
    load: async () => (await import("@/app/api/cron/vibe/route")).GET,
    method: "GET",
    name: "vibe",
  },
  {
    budgetMs: 120_000,
    intervalMs: 60 * MINUTE,
    load: async () => (await import("@/app/api/cron/notifications/route")).POST,
    method: "POST",
    name: "notifications",
  },
  {
    budgetMs: 60_000,
    intervalMs: 60 * MINUTE,
    load: async () => (await import("@/app/api/cron/quizzly/route")).POST,
    method: "POST",
    name: "quizzly",
  },
  {
    budgetMs: 120_000,
    intervalMs: 60 * MINUTE,
    load: async () => (await import("@/app/api/cron/may/route")).POST,
    method: "POST",
    name: "may",
  },
  {
    budgetMs: 120_000,
    intervalMs: 60 * MINUTE,
    load: async () =>
      (await import("@/app/api/cron/mai-search-alerts/route")).POST,
    method: "POST",
    name: "mai-search-alerts",
  },
  {
    budgetMs: 100_000,
    intervalMs: 60 * MINUTE,
    load: async () =>
      (await import("@/app/api/cron/connectors-sync/route")).POST,
    method: "POST",
    name: "connectors-sync",
  },
];

export interface CronTickOutcome {
  durationMs: number;
  error?: string;
  name: CronTickName;
  ok: boolean;
  status: number;
}

/**
 * Exécute un tick en interne. Le secret n'est lu que dans l'environnement et
 * n'est jamais journalisé ni renvoyé ; en l'absence de `CRON_SECRET`, la route
 * applique sa propre politique (refus en production, tolérance en dev).
 */
export async function runCronTick(
  definition: CronTickDefinition
): Promise<CronTickOutcome> {
  const startedAt = Date.now();
  try {
    const handler = await definition.load();
    const secret = process.env.CRON_SECRET;
    const headers = new Headers();
    if (secret) {
      headers.set("authorization", `Bearer ${secret}`);
    }
    const response = await handler(
      new Request(`http://internal.invalid/api/cron/${definition.name}`, {
        headers,
        method: definition.method,
      })
    );
    // Corps consommé : on ne garde que le statut (le détail est dans les logs
    // de la route elle-même).
    await response.text().catch(() => "");
    return {
      durationMs: Date.now() - startedAt,
      error: response.ok ? undefined : `HTTP ${response.status}`,
      name: definition.name,
      ok: response.ok,
      status: response.status,
    };
  } catch (error) {
    return {
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message.slice(0, 300) : "inconnu",
      name: definition.name,
      ok: false,
      status: 500,
    };
  }
}
