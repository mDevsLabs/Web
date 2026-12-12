import {
  CheckIcon,
  CopyIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
} from "@mdevs/icons";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMcpTemplateAvailability } from "@/lib/mcp-templates/transport-status";
import { cn } from "@/lib/utils";
import type { McpServerItem, McpTemplateRow } from "./mcp-types";

export function McpLibraryTab({
  installableTemplates,
  templates,
  servers = [],
  mutateTpl,
  handleInstallTemplate,
  handleCopyTemplate,
  handleNewServer,
}: {
  installableTemplates: McpTemplateRow[];
  templates: McpTemplateRow[];
  servers?: McpServerItem[];
  mutateTpl: () => void;
  handleInstallTemplate: (tpl: McpTemplateRow) => void;
  handleCopyTemplate: (tpl: McpTemplateRow) => void;
  handleNewServer: (tpl?: McpTemplateRow) => void;
}) {
  const [query, setQuery] = useState("");
  const [transportFilter, setTransportFilter] = useState<
    "all" | "ready" | "oauth" | "stdio"
  >("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((tpl) => {
      if (transportFilter === "ready") {
        if (!getMcpTemplateAvailability(tpl).supported) return false;
      } else if (transportFilter === "oauth") {
        if (
          tpl.activation !== "requires_oauth_flow" &&
          tpl.authType !== "oauth2"
        ) {
          return false;
        }
      } else if (
        transportFilter === "stdio" &&
        tpl.activation !== "requires_vetted_stdio" &&
        tpl.transport !== "stdio"
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.tags.some((tag) => tag.toLowerCase().includes(q)) ||
        tpl.transport.toLowerCase().includes(q)
      );
    });
  }, [query, templates, transportFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold">
            Bibliothèque MCP — {installableTemplates.length} modèles
            installables sur {templates.length}
          </h2>
          <p className="text-xs text-muted-foreground">
            Installez en 1 clic ou personnalisez un modèle avant connexion.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: "all",
                label: `Tous (${templates.length})`,
              },
              {
                id: "ready",
                label: `HTTP distant (${installableTemplates.length})`,
              },
              { id: "oauth", label: "OAuth 2.0" },
              { id: "stdio", label: "stdio désactivé" },
            ] as const
          ).map((option) => (
            <button
              aria-pressed={transportFilter === option.id}
              className="chip min-h-11 text-xs sm:min-h-8"
              data-active={transportFilter === option.id}
              key={option.id}
              onClick={() => setTransportFilter(option.id)}
              type="button"
            >
              {option.label}
            </button>
          ))}
          <Button onClick={() => mutateTpl()} size="sm" variant="outline">
            Actualiser
          </Button>
        </div>
      </div>

      <div className="relative max-w-md">
        <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
        <Input
          aria-label="Filtrer la bibliothèque MCP"
          className="h-9 pl-8 text-xs"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher un modèle, tag ou transport…"
          value={query}
        />
      </div>

      {templates.length === 0 ? (
        <div className="text-xs text-muted-foreground p-8 border rounded-xl text-center">
          Chargement du catalogue…
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-xs text-muted-foreground p-8 border rounded-xl text-center">
          Aucun modèle ne correspond à votre filtre.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((tpl) => {
            const installed = servers.find(
              (s) => (s.templateId ?? null) === tpl.id || s.name === tpl.name
            );
            const availability = getMcpTemplateAvailability(tpl);
            return (
              <div
                className={cn(
                  "surface-card flex flex-col p-4",
                  installed ? "border-success/30" : "border-border/60"
                )}
                key={tpl.id}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-semibold text-xs truncate">
                    {tpl.name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {installed && (
                      <Badge
                        className="border-success/30 bg-success/10 text-[10px] text-success"
                        variant="outline"
                      >
                        <CheckIcon className="size-2.5 mr-0.5" />
                        Installé
                      </Badge>
                    )}
                    <Badge className="text-[10px]" variant="outline">
                      {availability.transportLabel}
                    </Badge>
                    {!availability.supported && (
                      <Badge
                        className={cn(
                          "text-[10px]",
                          availability.badgeTone === "destructive"
                            ? "border-destructive/30 bg-destructive/10 text-destructive"
                            : "border-warning/30 bg-warning/10 text-warning"
                        )}
                        variant="outline"
                      >
                        {availability.badgeLabel}
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground line-clamp-2 mb-3">
                  {tpl.description}
                </p>
                <div className="flex gap-1.5 mt-auto">
                  <Button
                    className="flex-1 h-7 text-xs"
                    disabled={!availability.supported || Boolean(installed)}
                    onClick={() => handleInstallTemplate(tpl)}
                    size="sm"
                    title={
                      installed
                        ? "Modèle déjà installé dans vos serveurs"
                        : (availability.reason ?? undefined)
                    }
                  >
                    <PlusIcon className="size-3 mr-1" />
                    {installed
                      ? "Installé"
                      : availability.supported
                        ? tpl.authType === "oauth2"
                          ? "Connecter OAuth"
                          : "Installer"
                        : availability.badgeLabel}
                  </Button>
                  {availability.supported && (
                    <Button
                      className="h-7 text-xs"
                      onClick={() => handleNewServer(tpl)}
                      size="sm"
                      title="Pré-remplir et personnaliser avant création"
                      variant="outline"
                    >
                      <SlidersIcon className="size-3 mr-1" />
                      Configurer
                    </Button>
                  )}
                  <Button
                    className="h-7 px-2 text-xs"
                    onClick={() => handleCopyTemplate(tpl)}
                    size="sm"
                    title="Copier le JSON du modèle"
                    variant="ghost"
                  >
                    <CopyIcon className="size-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
