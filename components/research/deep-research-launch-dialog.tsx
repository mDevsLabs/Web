"use client";

import { SearchIcon } from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { AgentMode } from "@/lib/agent/channel";
import {
  DEEP_RESEARCH_DEPTH_CONFIG,
  DEEP_RESEARCH_DEPTHS,
  type DeepResearchDepth,
} from "@/lib/research/config";

export type ConnectedConnectorChoice = {
  id: string;
  label: string;
};

/**
 * Fenêtre de lancement Deep Research (DR-1, DR-D1, DR-D3, DR-8) :
 * sélecteur de profondeur (Rapide/Standard/Approfondi), cases par famille de
 * sources (Web, Fichiers joints, Projets, Bibliothèque, connecteurs connectés)
 * et jauge d'estimation de consommation quota (aucun nom de modèle/fournisseur).
 */
export function DeepResearchLaunchDialog({
  allowedDepths = DEEP_RESEARCH_DEPTHS,
  chatId,
  connectedConnectors = [],
  initialQuery = "",
  mode = "chat",
  onLaunched,
  onOpenChange,
  open,
}: {
  allowedDepths?: readonly DeepResearchDepth[];
  chatId?: string | null;
  connectedConnectors?: ConnectedConnectorChoice[];
  initialQuery?: string;
  mode?: AgentMode;
  onLaunched?: (jobId: string, chatId?: string | null) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [depth, setDepth] = useState<DeepResearchDepth>("standard");
  const [web, setWeb] = useState(true);
  const [files, setFiles] = useState(true);
  const [projects, setProjects] = useState(true);
  const [library, setLibrary] = useState(true);
  const [connectorIds, setConnectorIds] = useState<string[]>(() =>
    connectedConnectors.map((c) => c.id)
  );
  const [submitting, setSubmitting] = useState(false);

  const selectedConfig = DEEP_RESEARCH_DEPTH_CONFIG[depth];
  const anySource =
    web || files || projects || library || connectorIds.length > 0;

  function toggleConnector(id: string) {
    setConnectorIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleLaunch() {
    const clean = query.trim();
    if (clean.length < 3) {
      toast.error("Décrivez votre sujet de recherche (au moins 3 caractères).");
      return;
    }
    if (!anySource) {
      toast.error("Sélectionnez au moins une famille de sources.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/deep-research", {
        body: JSON.stringify({
          chatId: chatId ?? null,
          depth,
          mode,
          query: clean,
          selectedSources: {
            connectorIds,
            files,
            library,
            projects,
            web,
          },
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        chatId?: string | null;
        id?: string;
        message?: string;
      };
      if (!res.ok || !payload.id) {
        toast.error(payload.message ?? "Impossible de démarrer la recherche.");
        return;
      }
      toast.success(
        payload.chatId
          ? "Recherche approfondie ouverte dans une conversation."
          : "Recherche approfondie lancée en arrière-plan."
      );
      onOpenChange(false);
      onLaunched?.(payload.id, payload.chatId ?? null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SearchIcon className="size-4" />
            Recherche approfondie
          </DialogTitle>
          <DialogDescription>
            mAI établit un plan modifiable, explore vos sources sélectionnées en
            arrière-plan puis rédige un rapport sourcé exportable en PDF ou
            Markdown.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              className="text-xs font-medium text-foreground"
              htmlFor="dr-query"
            >
              Votre question ou sujet
            </label>
            <Textarea
              className="min-h-20 resize-y"
              id="dr-query"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ex. : Comparez les architectures de cache distribué pour une application web française à fort trafic…"
              value={query}
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-foreground">Profondeur</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {DEEP_RESEARCH_DEPTHS.map((d) => {
                const cfg = DEEP_RESEARCH_DEPTH_CONFIG[d];
                const allowed = allowedDepths.includes(d);
                const active = depth === d;
                return (
                  <button
                    className="chip flex flex-col items-start gap-1 rounded-xl border border-border/60 p-3 text-left transition-colors data-[active=true]:border-foreground data-[active=true]:bg-foreground data-[active=true]:text-background disabled:opacity-40"
                    data-active={active}
                    disabled={!allowed}
                    key={d}
                    onClick={() => setDepth(d)}
                    type="button"
                  >
                    <span className="text-xs font-semibold">{cfg.label}</span>
                    <span className="text-[11px] opacity-80">
                      ≤ {cfg.maxSourcesRead} sources · ~
                      {Math.round(cfg.maxDurationMs / 60_000)} min
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-foreground">
              Sources autorisées
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                {
                  checked: web,
                  id: "web",
                  label: "Web & références",
                  set: setWeb,
                },
                {
                  checked: files,
                  id: "files",
                  label: "Fichiers joints",
                  set: setFiles,
                },
                {
                  checked: projects,
                  id: "projects",
                  label: "Projets",
                  set: setProjects,
                },
                {
                  checked: library,
                  id: "library",
                  label: "Bibliothèque",
                  set: setLibrary,
                },
              ].map((src) => (
                <label
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/60 px-3 py-2 text-xs hover:bg-muted/40"
                  key={src.id}
                >
                  <input
                    checked={src.checked}
                    className="accent-foreground"
                    onChange={(e) => src.set(e.target.checked)}
                    type="checkbox"
                  />
                  <span>{src.label}</span>
                </label>
              ))}
              {connectedConnectors.map((conn) => (
                <label
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/60 px-3 py-2 text-xs hover:bg-muted/40"
                  key={conn.id}
                >
                  <input
                    checked={connectorIds.includes(conn.id)}
                    className="accent-foreground"
                    onChange={() => toggleConnector(conn.id)}
                    type="checkbox"
                  />
                  <span>{conn.label} (personnel)</span>
                </label>
              ))}
            </div>
          </div>

          <div className="surface-muted flex items-center justify-between gap-3 text-xs">
            <span>Estimation de consommation (quota global)</span>
            <span className="font-semibold text-foreground">
              ~{Math.round(selectedConfig.estimatedTokens / 1000)} k jetons max
            </span>
          </div>
        </div>

        <DialogFooter>
          <Button
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            Annuler
          </Button>
          <Button
            disabled={submitting || !anySource}
            onClick={handleLaunch}
            type="button"
          >
            {submitting ? "Lancement…" : "Lancer la recherche"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
