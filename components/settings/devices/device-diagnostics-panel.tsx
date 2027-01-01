"use client";

import { Loader2Icon } from "@mdevs/icons";
import Link from "next/link";
import type { DeviceDiagnosticsState } from "./types";

/**
 * Panneau de diagnostic tunnel et d'activité récente d'un appareil CLI.
 */
export function DeviceDiagnosticsPanel({
  diag,
  onClose,
}: {
  diag: DeviceDiagnosticsState;
  onClose: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-foreground">
          Diagnostics tunnel &amp; activité récente
        </span>
        <button
          className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
          onClick={onClose}
          type="button"
        >
          Fermer
        </button>
      </div>

      {diag.loading ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" />
          Test de latence via le tunnel sécurisé…
        </div>
      ) : diag.error ? (
        <p className="text-destructive">{diag.error}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 font-medium ${
                diag.health?.ok
                  ? "bg-success/15 text-success"
                  : "bg-warning/15 text-warning"
              }`}
            >
              {diag.health?.ok
                ? `Tunnel joignable (${diag.health.latencyMs ?? 0} ms)`
                : (diag.health?.error ?? "Hors ligne")}
            </span>
            {diag.health?.ok ? (
              <>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                  {diag.health.activeRunCount ?? 0} run(s) actif(s)
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                  {diag.health.activeSessionCount ?? 0} session(s)
                </span>
                {diag.health.uptimeSeconds !== null &&
                diag.health.uptimeSeconds !== undefined ? (
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                    Uptime : {Math.floor(diag.health.uptimeSeconds / 60)} min
                  </span>
                ) : null}
              </>
            ) : null}
          </div>

          {diag.linkedChats && diag.linkedChats.length > 0 ? (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-muted-foreground">
                Conversations liées à cet appareil
              </p>
              <div className="flex flex-wrap gap-1.5">
                {diag.linkedChats.map((c) => (
                  <Link
                    className="chip text-[11px]"
                    href={`/chat/${c.id}`}
                    key={c.id}
                  >
                    {c.title}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {diag.recentAudits && diag.recentAudits.length > 0 ? (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-muted-foreground">
                Dernières actions relayées
              </p>
              <ul className="max-h-28 space-y-1 overflow-y-auto font-mono text-[11px] text-muted-foreground">
                {diag.recentAudits.slice(0, 6).map((audit) => (
                  <li
                    className="flex items-center justify-between gap-2"
                    key={audit.id}
                  >
                    <span className="truncate">{audit.action}</span>
                    <span className="shrink-0">
                      {audit.result} ·{" "}
                      {new Date(audit.createdAt).toLocaleTimeString("fr-FR")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
