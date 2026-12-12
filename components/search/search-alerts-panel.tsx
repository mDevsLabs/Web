"use client";

import {
  BellIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";

type SearchAlertItem = {
  enabled: boolean;
  frequency: "daily" | "weekly";
  id: string;
  lastDigestPreview: Array<{ title: string; url: string }>;
  lastRunAt: string | null;
  nextRunAt: string;
  pauseReason: string | null;
  query: string;
  resultCount: number;
  sources: string[];
};

type AlertsPayload = {
  alerts: SearchAlertItem[];
  limits: {
    maxAlerts: number;
    maxResultsPerSource: number;
  };
  qstashConfigured: boolean;
};

const fetchAlerts = async (url: string): Promise<AlertsPayload> => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error("Impossible de charger vos veilles.");
  }
  return res.json();
};

/**
 * Panneau « Veilles » dans mAI Search : surveillance guidée de la recherche en
 * cours, liste des alertes sauvegardées, pause/reprise, suppression et aperçu
 * des nouveautés.
 */
export function SearchAlertsPanel({
  currentQuery,
  onSelectQuery,
}: {
  currentQuery: string;
  onSelectQuery?: (query: string) => void;
}) {
  const { data, isLoading, mutate } = useSWR<AlertsPayload>(
    "/api/mai-search/alerts",
    fetchAlerts,
    { revalidateOnFocus: false }
  );

  const [frequency, setFrequency] = useState<"daily" | "weekly">("daily");
  const [busy, setBusy] = useState(false);

  const canWatchCurrent = currentQuery.trim().length >= 2;

  const handleCreate = async () => {
    if (!canWatchCurrent) {
      toast.error("Saisissez d'abord une recherche d'au moins 2 caractères.");
      return;
    }
    setBusy(true);
    try {
      const timezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
      const res = await fetch("/api/mai-search/alerts", {
        body: JSON.stringify({
          frequency,
          query: currentQuery.trim(),
          timezone,
        }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        scheduled?: boolean;
      };
      if (!res.ok) {
        toast.error(json.message || "Impossible de créer cette veille.");
        return;
      }
      toast.success(
        json.scheduled
          ? "Veille créée et planifiée."
          : "Veille enregistrée (non planifiée : ordonnanceur QStash inactif)."
      );
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de la création de la veille.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (alert: SearchAlertItem) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/mai-search/alerts/${alert.id}`, {
        body: JSON.stringify({ enabled: !alert.enabled }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        toast.error("Impossible de mettre à jour la veille.");
        return;
      }
      await mutate();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/mai-search/alerts/${id}`, {
        credentials: "same-origin",
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Impossible de supprimer la veille.");
        return;
      }
      toast.success("Veille supprimée.");
      await mutate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="surface-card flex flex-col gap-3 mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellIcon className="size-4 text-foreground" />
          <h2 className="text-sm font-semibold text-foreground">
            Veilles mAI Search
          </h2>
          {data && (
            <span className="text-xs text-muted-foreground">
              ({data.alerts.length}/{data.limits.maxAlerts})
            </span>
          )}
        </div>

        {data && !data.qstashConfigured && (
          <span className="inline-flex items-center rounded-full bg-warning/10 px-2.5 py-0.5 text-[11px] font-medium text-warning">
            Non planifiée (QStash inactif)
          </span>
        )}
      </div>

      {canWatchCurrent && (
        <div className="surface-muted flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            Surveiller{" "}
            <strong className="text-foreground">
              « {currentQuery.trim().slice(0, 60)} »
            </strong>
            {data
              ? ` (jusqu'à ${data.limits.maxResultsPerSource} résultats/source)`
              : ""}
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Fréquence de la veille"
              className="field-input text-xs py-1"
              onChange={(e) =>
                setFrequency(e.target.value as "daily" | "weekly")
              }
              value={frequency}
            >
              <option value="daily">Quotidienne</option>
              <option value="weekly">Hebdomadaire</option>
            </select>
            <button
              className="inline-flex items-center gap-1.5 rounded-xl bg-foreground text-background px-3 py-1.5 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
              disabled={busy}
              onClick={handleCreate}
              type="button"
            >
              {busy ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <BellIcon className="size-3.5" />
              )}
              Surveiller cette recherche
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <p className="text-xs text-muted-foreground">
          Chargement des veilles...
        </p>
      ) : !data || data.alerts.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Aucune veille enregistrée. Lancez une recherche puis cliquez sur «
          Surveiller cette recherche » pour recevoir une alerte dès qu&apos;une
          nouveauté apparaît.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.alerts.map((alert) => (
            <li
              className="rounded-xl border border-border/60 bg-background/60 p-3 flex flex-col gap-2"
              key={alert.id}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <button
                    className="text-left text-sm font-medium text-foreground hover:underline truncate block max-w-full cursor-pointer"
                    onClick={() => onSelectQuery?.(alert.query)}
                    type="button"
                  >
                    {alert.query}
                  </button>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {alert.frequency === "weekly"
                      ? "Hebdomadaire"
                      : "Quotidienne"}{" "}
                    · {alert.enabled ? "Active" : "En pause"}
                    {alert.lastRunAt
                      ? ` · Dernière exécution : ${new Date(alert.lastRunAt).toLocaleDateString("fr-FR")}`
                      : " · Jamais exécutée"}
                  </p>
                  {alert.pauseReason && (
                    <p className="text-[11px] text-warning mt-0.5">
                      {alert.pauseReason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    aria-label={
                      alert.enabled ? "Mettre en pause" : "Reprendre la veille"
                    }
                    className="rounded-lg border border-border/60 p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                    disabled={busy}
                    onClick={() => handleToggle(alert)}
                    type="button"
                  >
                    {alert.enabled ? (
                      <PauseIcon className="size-3.5" />
                    ) : (
                      <PlayIcon className="size-3.5" />
                    )}
                  </button>
                  <button
                    aria-label="Supprimer la veille"
                    className="rounded-lg border border-border/60 p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                    disabled={busy}
                    onClick={() => handleDelete(alert.id)}
                    type="button"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
              </div>

              {alert.lastDigestPreview.length > 0 && (
                <div className="flex flex-col gap-1 border-t border-border/40 pt-2">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Dernières nouveautés :
                  </p>
                  {alert.lastDigestPreview.slice(0, 3).map((hit) => (
                    <a
                      className="inline-flex items-center gap-1 text-xs text-foreground hover:underline truncate"
                      href={hit.url}
                      key={hit.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
                      <span className="truncate">{hit.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
