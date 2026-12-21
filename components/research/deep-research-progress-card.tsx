"use client";

import {
  ExternalLinkIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DeepResearchJobDTO } from "@/lib/research/types";
import { fetcher } from "@/lib/utils";
import { DeepResearchSourcesDrawer } from "./deep-research-sources-drawer";

const ACTIVE_STATUSES = new Set([
  "queued",
  "planning",
  "researching",
  "synthesizing",
]);

/**
 * Carte de suivi en direct Deep Research (DR-2, DR-5, DR-6) :
 * plan modifiable pendant l'exécution (ajout/retrait/relance d'angle),
 * historique, compteur Web vs Personnelles, annulation et export PDF/Markdown.
 */
export function DeepResearchProgressCard({ jobId }: { jobId: string }) {
  const { data, mutate } = useSWR<{ job: DeepResearchJobDTO }>(
    `/api/deep-research/${jobId}`,
    fetcher,
    {
      refreshInterval: (latest) =>
        latest?.job && !ACTIVE_STATUSES.has(latest.job.status) ? 0 : 3000,
    }
  );
  const [newAngleTitle, setNewAngleTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const job = data?.job;
  const jobStatus = job?.status;

  useEffect(() => {
    if (!(jobStatus && ACTIVE_STATUSES.has(jobStatus))) return;
    const es = new EventSource(`/api/deep-research/${jobId}/stream`);
    es.onmessage = (ev) => {
      if (ev.data === "[DONE]") {
        es.close();
        return;
      }
      try {
        const parsed = JSON.parse(ev.data) as { job?: DeepResearchJobDTO };
        if (parsed.job) {
          void mutate({ job: parsed.job }, { revalidate: false });
        }
      } catch {
        // Ignore une frame incomplète.
      }
    };
    es.onerror = () => es.close();
    return () => es.close();
  }, [jobId, jobStatus, mutate]);

  if (!job) {
    return (
      <div className="surface-card text-xs text-muted-foreground">
        Chargement de la recherche approfondie…
      </div>
    );
  }

  const webCount = job.sources.filter((s) => !s.isPersonal).length;
  const personalCount = job.sources.filter((s) => s.isPersonal).length;
  const isActive = ACTIVE_STATUSES.has(job.status);

  async function patchPlan(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/deep-research/${jobId}/plan`, {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(body.message ?? "Modification du plan refusée.");
        return;
      }
      setNewAngleTitle("");
      await mutate();
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    try {
      await fetch(`/api/deep-research/${jobId}`, { method: "DELETE" });
      toast.success("Recherche annulée.");
      await mutate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="surface-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip text-[11px]" data-active={isActive}>
              {job.status === "completed"
                ? "Terminée"
                : job.status === "partial"
                  ? "Rapport partiel"
                  : job.status === "cancelled"
                    ? "Annulée"
                    : job.status === "failed"
                      ? "Échec"
                      : "En cours"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              Plan v{job.planVersion} · {webCount} sources web · {personalCount}{" "}
              personnelles
            </span>
          </div>
          <h3 className="text-sm font-semibold text-foreground">{job.query}</h3>
          <p className="text-xs text-muted-foreground">
            {String(job.progress?.label ?? "")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DeepResearchSourcesDrawer sources={job.sources} />
          {isActive ? (
            <Button
              disabled={busy}
              onClick={handleCancel}
              size="sm"
              type="button"
              variant="outline"
            >
              <SquareIcon className="mr-1 size-3.5" />
              Arrêter
            </Button>
          ) : null}
          {job.documentId ? (
            <>
              <Button asChild size="sm" variant="outline">
                <a
                  href={`/api/document/export?id=${job.documentId}&format=md`}
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon className="mr-1 size-3.5" />
                  Markdown
                </a>
              </Button>
              <Button asChild size="sm">
                <a
                  href={`/api/document/export?id=${job.documentId}&format=pdf`}
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon className="mr-1 size-3.5" />
                  PDF
                </a>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Plan de recherche modifiable */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground">
          Plan de recherche (
          {job.angles.filter((a) => a.status !== "removed").length} angles)
        </p>
        <ul className="space-y-1.5">
          {job.angles
            .filter((a) => a.status !== "removed")
            .map((angle) => (
              <li
                className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs"
                key={angle.id}
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">
                    {angle.title}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {angle.status === "completed"
                      ? "Analysé"
                      : angle.status === "running"
                        ? "En cours…"
                        : angle.status === "failed"
                          ? "Partiel / erreur"
                          : "En attente"}
                    {angle.round > 1 ? ` · relance ${angle.round}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {job.status === "cancelled" ? null : (
                    <>
                      <button
                        aria-label={`Relancer ${angle.title}`}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        disabled={busy}
                        onClick={() =>
                          patchPlan({ action: "retry", angleId: angle.id })
                        }
                        type="button"
                      >
                        <RotateCcwIcon className="size-3.5" />
                      </button>
                      <button
                        aria-label={`Retirer ${angle.title}`}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        disabled={busy}
                        onClick={() =>
                          patchPlan({ action: "remove", angleId: angle.id })
                        }
                        type="button"
                      >
                        <Trash2Icon className="size-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
        </ul>

        {job.status !== "cancelled" && job.status !== "completed" ? (
          <div className="flex gap-2">
            <Input
              className="h-9 text-xs"
              onChange={(e) => setNewAngleTitle(e.target.value)}
              placeholder="Ajouter un angle d'exploration…"
              value={newAngleTitle}
            />
            <Button
              disabled={busy || !newAngleTitle.trim()}
              onClick={() =>
                patchPlan({ action: "add", title: newAngleTitle.trim() })
              }
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon className="mr-1 size-3.5" />
              Ajouter
            </Button>
          </div>
        ) : null}
      </div>

      {job.planEvents.length > 0 ? (
        <details className="text-[11px] text-muted-foreground">
          <summary className="cursor-pointer hover:text-foreground">
            Historique du plan ({job.planEvents.length})
          </summary>
          <ul className="mt-1.5 space-y-1 pl-3">
            {job.planEvents.slice(-8).map((ev) => (
              <li key={ev.id}>
                {ev.createdAt.slice(11, 16)} — {ev.eventType}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
