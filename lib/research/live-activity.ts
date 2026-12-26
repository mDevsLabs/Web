import type {
  DeepResearchJobDTO,
  DeepResearchLiveSourceVisit,
  DeepResearchThoughtEntry,
} from "./types";

/**
 * Projection pure et sûre côté client des événements Deep Research persistés
 * (`DeepResearchPlanEvent`) en :
 * - entrées de réflexion chronologiques (`thoughts`) ;
 * - état en direct de chaque URL visitée (`sourceVisits`).
 */
export function buildResearchLiveActivity(
  events: DeepResearchJobDTO["planEvents"]
): {
  queries: string[];
  sourceVisits: DeepResearchLiveSourceVisit[];
  thoughts: DeepResearchThoughtEntry[];
} {
  const thoughts: DeepResearchThoughtEntry[] = [];
  const visitsByUrl = new Map<string, DeepResearchLiveSourceVisit>();
  const queries: string[] = [];

  for (const ev of events) {
    const detail = ev.detail ?? {};
    if (ev.eventType === "query_started") {
      const q = typeof detail.query === "string" ? detail.query.trim() : "";
      if (q) {
        queries.push(q);
      }
      continue;
    }
    if (ev.eventType === "thinking") {
      const text = typeof detail.text === "string" ? detail.text.trim() : "";
      if (text) {
        thoughts.push({
          angleId: ev.angleId,
          id: ev.id,
          phase: typeof detail.phase === "string" ? detail.phase : "Réflexion",
          text,
          timestamp: ev.createdAt,
        });
      }
      continue;
    }
    if (
      ev.eventType === "source_visiting" ||
      ev.eventType === "source_read" ||
      ev.eventType === "source_failed"
    ) {
      const url = typeof detail.url === "string" ? detail.url : "";
      if (!url) continue;
      const prev = visitsByUrl.get(url);
      const status =
        ev.eventType === "source_read"
          ? "read"
          : ev.eventType === "source_failed"
            ? "failed"
            : "visiting";
      visitsByUrl.set(url, {
        angleId: ev.angleId ?? prev?.angleId ?? null,
        ...(typeof detail.error === "string" ? { error: detail.error } : {}),
        isPersonal: detail.isPersonal === true || prev?.isPersonal === true,
        originKind:
          typeof detail.originKind === "string"
            ? detail.originKind
            : (prev?.originKind ?? "web"),
        ...(typeof detail.reliabilityScore === "number"
          ? { reliabilityScore: detail.reliabilityScore }
          : {}),
        status,
        timestamp: ev.createdAt,
        title:
          typeof detail.title === "string" && detail.title.trim()
            ? detail.title
            : (prev?.title ?? url),
        url,
      });
    }
  }

  return {
    queries,
    sourceVisits: [...visitsByUrl.values()].reverse(),
    thoughts,
  };
}

export function buildDeepResearchStreamSignature(
  job: DeepResearchJobDTO
): string {
  const angleSig = job.angles
    .map((a) => `${a.id}:${a.status}:${a.round}`)
    .join(",");
  const lastEvent = job.planEvents.at(-1);
  const lastDetailLen = lastEvent
    ? JSON.stringify(lastEvent.detail ?? {}).length
    : 0;
  return `${job.status}:${job.planVersion}:${job.sources.length}:${job.planEvents.length}:${lastEvent?.id ?? ""}:${lastDetailLen}:${angleSig}:${String(job.progress?.label ?? "")}`;
}

export function formatResearchEventLabel(ev: {
  detail: Record<string, unknown>;
  eventType: string;
}): string {
  const detail = ev.detail ?? {};
  switch (ev.eventType) {
    case "auto_generated":
      return `Plan initial généré (${typeof detail.count === "number" ? detail.count : "?"} angles)`;
    case "add_angle":
      return `Angle ajouté : ${String(detail.title ?? "")}`;
    case "remove_angle":
      return "Angle retiré du plan";
    case "retry_angle":
      return "Relance d'un angle demandée";
    case "angle_started":
      return `Exploration lancée : ${String(detail.title ?? "")}`;
    case "angle_completed":
      return `Angle terminé : ${String(detail.title ?? "")}`;
    case "angle_failed":
      return `Angle partiel : ${String(detail.title ?? "")}`;
    case "query_started":
      return `Requête lancée : « ${String(detail.query ?? "")} »`;
    case "source_visiting":
      return `Lecture en cours : ${String(detail.title ?? detail.url ?? "")}`;
    case "source_read":
      return `Source vérifiée : ${String(detail.title ?? detail.url ?? "")}`;
    case "source_failed":
      return `Source inaccessible : ${String(detail.title ?? detail.url ?? "")}`;
    case "synthesizing":
      return "Rédaction du rapport final et contrôle des citations…";
    case "thinking":
      return `Réflexion (${String(detail.phase ?? "analyse")})`;
    default:
      return ev.eventType;
  }
}
