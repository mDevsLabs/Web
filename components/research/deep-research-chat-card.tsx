"use client";

import {
  ExternalLinkIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildResearchLiveActivity } from "@/lib/research/live-activity";
import type { DeepResearchJobDTO } from "@/lib/research/types";
import { fetcher } from "@/lib/utils";
import { DeepResearchLiveSources } from "./deep-research-live-sources";
import { DeepResearchSourcesDrawer } from "./deep-research-sources-drawer";
import { DeepResearchThinkingPanel } from "./deep-research-thinking-panel";

const ACTIVE_STATUSES = new Set([
  "queued",
  "planning",
  "researching",
  "synthesizing",
]);

/**
 * Carte conversationnelle non bloquante Deep Research :
 * - intégrée directement dans le fil `/chat/[id]` (jamais de modale bloquante) ;
 * - affiche la réflexion de l'IA en direct, les URL visitées/lues/échouées,
 *   le plan modifiable (avec correction du débordement du bouton + Ajouter),
 *   l'arrêt et l'export Markdown/PDF ;
 * - reconnecte automatiquement le flux SSE toutes les 45 s tant que le job est actif.
 */
export function DeepResearchChatCard({
  initialQuery,
  jobId,
}: {
  initialQuery?: string;
  jobId: string;
}) {
  const { mutate: globalMutate } = useSWRConfig();
  const [sseConnected, setSseConnected] = useState(false);
  const { data, mutate } = useSWR<{ job: DeepResearchJobDTO }>(
    `/api/deep-research/${jobId}`,
    fetcher,
    {
      // Tant que le flux SSE pousse les mises à jour en direct, couper la
      // scrutation SWR redondante (repli toutes les 12 s uniquement si SSE
      // est déconnecté pendant un job actif).
      refreshInterval: (latest) => {
        if (sseConnected) {
          return 0;
        }
        return latest?.job && !ACTIVE_STATUSES.has(latest.job.status)
          ? 0
          : 12_000;
      },
    }
  );
  const [newAngleTitle, setNewAngleTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const lastContextRefreshKeyRef = useRef("");

  const job = data?.job;
  const jobStatus = job?.status;
  const isActive = jobStatus ? ACTIVE_STATUSES.has(jobStatus) : true;
  const contextRefreshKey = job?.chatId
    ? `${job.chatId}:${job.status}:${Number(job.consumed?.tokens ?? 0)}:${job.documentId ?? ""}:${Math.floor(job.sources.length / 5)}`
    : "";

  useEffect(() => {
    if (!contextRefreshKey || !job?.chatId) {
      return;
    }
    if (lastContextRefreshKeyRef.current === contextRefreshKey) {
      return;
    }
    lastContextRefreshKeyRef.current = contextRefreshKey;
    const prefix = `/api/chat/${job.chatId}/context`;
    void globalMutate(
      (key) => typeof key === "string" && key.startsWith(prefix)
    );
  }, [contextRefreshKey, globalMutate, job?.chatId]);

  const isJobActive = jobStatus ? ACTIVE_STATUSES.has(jobStatus) : true;
  useEffect(() => {
    if (!isJobActive) {
      return;
    }
    let disposed = false;
    let currentSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const MAX_RECONNECT_ATTEMPTS = 6;
    const BASE_DELAY_MS = 1200;
    const MAX_DELAY_MS = 30_000;

    // BUG-27 : backoff exponentiel + plafond d'essais + arrêt sur statut terminal
    // ou erreur HTTP définitive (modèle `hooks/use-remote-run-stream.ts`).
    const scheduleReconnect = () => {
      if (disposed || reconnectTimer) {
        return;
      }
      attempt += 1;
      if (attempt > MAX_RECONNECT_ATTEMPTS) {
        disposed = true;
        return;
      }
      const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!disposed) {
          connect();
        }
      }, delay);
    };

    const connect = () => {
      if (disposed) {
        return;
      }
      const es = new EventSource(`/api/deep-research/${jobId}/stream`);
      currentSource = es;
      es.onopen = () => {
        if (!disposed) {
          setSseConnected(true);
        }
      };
      es.onmessage = (ev) => {
        attempt = 0;
        setSseConnected(true);
        if (ev.data === "[DONE]") {
          es.close();
          setSseConnected(false);
          disposed = true;
          void mutate();
          return;
        }
        try {
          const parsed = JSON.parse(ev.data) as { job?: DeepResearchJobDTO };
          if (parsed.job) {
            void mutate({ job: parsed.job }, { revalidate: false });
            if (!ACTIVE_STATUSES.has(parsed.job.status)) {
              disposed = true;
              setSseConnected(false);
              es.close();
            }
          }
        } catch {
          // Ignore une frame incomplète.
        }
      };
      es.onerror = () => {
        setSseConnected(false);
        es.close();
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      disposed = true;
      setSseConnected(false);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      currentSource?.close();
    };
  }, [jobId, isJobActive, mutate]);

  if (!job) {
    return (
      <div className="surface-card w-[min(100%,680px)] space-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="chip text-[11px]" data-active="true">
            Initialisation
          </span>
          <span>Recherche approfondie en cours de démarrage…</span>
        </div>
        {initialQuery ? (
          <p className="font-medium text-foreground">{initialQuery}</p>
        ) : null}
      </div>
    );
  }

  const webCount = job.sources.filter((s) => !s.isPersonal).length;
  const personalCount = job.sources.filter((s) => s.isPersonal).length;
  const { queries, sourceVisits, thoughts } = buildResearchLiveActivity(
    job.planEvents
  );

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
      const res = await fetch(`/api/deep-research/${jobId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(body.message ?? "Impossible d'annuler la recherche.");
        return;
      }
      toast.success("Recherche annulée.");
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de l'annulation de la recherche.");
    } finally {
      setBusy(false);
    }
  }

  const statusLabel =
    job.status === "completed"
      ? "Terminée"
      : job.status === "partial"
        ? "Rapport partiel"
        : job.status === "cancelled"
          ? "Annulée"
          : job.status === "failed"
            ? "Échec"
            : "En cours";

  return (
    <div className="surface-card w-[min(100%,680px)] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip text-[11px]" data-active={isActive}>
              {statusLabel}
            </span>
            <span className="text-[11px] text-muted-foreground">
              Plan v{job.planVersion} · {webCount} sources web · {personalCount}{" "}
              personnelles
            </span>
          </div>
          <h3 className="text-sm font-semibold text-foreground">{job.query}</h3>
          <p className="text-xs text-muted-foreground">
            {job.error || String(job.progress?.label ?? "")}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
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

      <DeepResearchThinkingPanel
        isActive={isActive}
        planEvents={job.planEvents}
        queries={queries}
        thoughts={thoughts}
      />

      <DeepResearchLiveSources visits={sourceVisits} />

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
          <div className="flex min-w-0 items-center gap-2">
            <Input
              className="h-9 min-w-0 flex-1 text-xs"
              onChange={(e) => setNewAngleTitle(e.target.value)}
              placeholder="Ajouter un angle d'exploration…"
              value={newAngleTitle}
            />
            <Button
              className="shrink-0"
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
    </div>
  );
}
