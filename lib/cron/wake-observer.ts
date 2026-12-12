import { SpanStatusCode, trace } from "@opentelemetry/api";
import type { PlanifierReveilResult } from "@/lib/cron/schedule";

/**
 * Observation centralisée du retour de `planifierReveil`.
 *
 * Pourquoi : ignorer `scheduled: false` crée de faux succès silencieux côté
 * interface et masque les pannes QStash en production. Ce module produit un
 * unique log JSON structuré, alimente le span OpenTelemetry actif lorsque
 * `CRON_EVENT_DRIVEN === "on"`, et expose l'état réel `wakeScheduled` pour
 * les réponses API.
 */
export type WakeObservation = {
  wakeScheduled: boolean;
  wakeReason?: "disabled" | "missing_config" | "invalid_date" | "error";
};

export function observeWakeScheduleResult(
  result: PlanifierReveilResult | null | undefined,
  context: {
    entityId?: string | null;
    kind: "agent_schedule" | "planning";
    route: string;
  }
): WakeObservation {
  if (result?.scheduled === true) {
    return { wakeScheduled: true };
  }

  const eventDrivenOn = process.env.CRON_EVENT_DRIVEN === "on";
  const reason =
    result && !result.scheduled
      ? result.reason
      : eventDrivenOn
        ? "error"
        : "disabled";

  if (eventDrivenOn) {
    const payload = {
      entityId: context.entityId ?? null,
      event: "cron_wake_unscheduled",
      kind: context.kind,
      level: "error",
      reason,
      route: context.route,
    };
    console.error(JSON.stringify(payload));
    try {
      const span = trace.getActiveSpan();
      if (span) {
        const message = `Réveil QStash non programmé (${context.kind}, reason=${reason})`;
        span.addEvent("cron_wake_unscheduled", {
          "cron.entity_id": context.entityId ?? "",
          "cron.kind": context.kind,
          "cron.reason": reason,
          "cron.route": context.route,
        });
        span.recordException(new Error(message));
        span.setStatus({ code: SpanStatusCode.ERROR, message });
      }
    } catch {
      // L'observabilité ne doit jamais interrompre la route appelante.
    }
  } else {
    console.info(
      JSON.stringify({
        entityId: context.entityId ?? null,
        event: "cron_wake_disabled",
        kind: context.kind,
        reason,
        route: context.route,
      })
    );
  }

  return {
    wakeReason: reason,
    wakeScheduled: false,
  };
}
