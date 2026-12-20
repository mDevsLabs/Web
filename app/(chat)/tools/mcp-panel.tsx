"use client";

import {
  BookOpenIcon,
  CheckIcon,
  ExternalLinkIcon,
  KeyIcon,
  Loader2Icon,
  LockIcon,
  PlusIcon,
  Trash2Icon,
  ZapIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  buildMcpTemplateEntries,
  MCP_CATEGORIES,
} from "@/lib/mcp-templates/catalog";
import { McpTemplateIcon } from "@/lib/mcp-templates/icon";
import { McpTemplateLogo } from "@/lib/mcp-templates/logo";
import { getMcpTemplateAvailability } from "@/lib/mcp-templates/transport-status";
import type { McpTemplateCatalogEntry } from "@/lib/mcp-templates/types";
import { matchesQuery, sortByRelevance } from "@/lib/tools/search";
import { TOOLS_ACTIONS_ID } from "@/lib/tools/tabs";
import { cn, fetcher } from "@/lib/utils";

type McpServersResponse = {
  servers: Array<{
    id: string;
    name: string;
    isEnabled: boolean;
    /** Slug du modèle MCP d'origine (null pour un serveur ajouté à la main). */
    templateId?: string | null;
  }>;
};

// Panneau MCP de la page Outils : la recherche est la barre globale de
// l'en-tête (aucune recherche locale) et les boutons d'action sont portés
// dans la rangée globale via un portail.
export default function McpPanel({
  embedded = false,
  searchQuery = "",
}: {
  embedded?: boolean;
  searchQuery?: string;
} = {}) {
  const { data, isLoading, mutate } = useSWR<McpServersResponse>(
    "/api/mcp",
    fetcher
  );
  const servers = useMemo(() => data?.servers ?? [], [data]);
  const [category, setCategory] = useState<string | null>(null);
  const [transportFilter, setTransportFilter] = useState<
    "all" | "ready" | "oauth" | "stdio"
  >("all");
  const [busyTemplateId, setBusyTemplateId] = useState<string | null>(null);
  const [details, setDetails] = useState<McpTemplateCatalogEntry | null>(null);
  const [actionsAnchor, setActionsAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setActionsAnchor(document.getElementById(TOOLS_ACTIONS_ID));
  }, []);

  // Le catalogue de la page est le manifeste statique enrichi de l'état
  // d'installation renvoyé par l'API (appariement par identifiant de modèle
  // persisté, avec repli par nom pour les serveurs antérieurs à la migration).
  const merged = useMemo(() => buildMcpTemplateEntries(servers), [servers]);
  const installed = merged.filter((t) => t.installed);

  async function runAction(
    templateId: string,
    action: () => Promise<Response>,
    successMessage: string
  ) {
    setBusyTemplateId(templateId);
    try {
      const response = await action();
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(
          extractApiErrorMessage(payload) || "Action impossible."
        );
      }
      await mutate();
      toast.success(successMessage);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Une erreur est survenue."
      );
    } finally {
      setBusyTemplateId(null);
    }
  }

  const handleConnect = (template: McpTemplateCatalogEntry) => {
    if (template.installed) {
      return;
    }
    if (template.authType === "oauth2" && template.activation === "ready") {
      const returnTo = encodeURIComponent("/tools?tab=plugins");
      window.location.assign(
        `/api/mcp/templates/${template.id}/oauth/connect?returnTo=${returnTo}`
      );
      return;
    }
    runAction(
      template.id,
      () =>
        fetch("/api/mcp/templates/install", {
          body: JSON.stringify({ templateId: template.id }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }),
      `${template.name} connecté — les instructions de tokens restent accessibles sur la fiche.`
    );
  };

  const handleToggle = (template: McpTemplateCatalogEntry) => {
    if (!template.installedServerId) {
      return;
    }
    runAction(
      template.id,
      () =>
        fetch(`/api/mcp/${template.installedServerId}`, {
          body: JSON.stringify({ toggleEnabled: true }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      template.enabled
        ? `${template.name} désactivé.`
        : `${template.name} activé.`
    );
  };

  const handleDisconnect = (template: McpTemplateCatalogEntry) => {
    if (!template.installedServerId) {
      return;
    }
    runAction(
      template.id,
      () =>
        fetch(`/api/mcp/${template.installedServerId}`, { method: "DELETE" }),
      `${template.name} déconnecté.`
    );
  };

  // Recherche globale : filtrage par catégorie + correspondance, puis tri par
  // pertinence (nom > description > tags) et alphabétiquement.
  const filtered = useMemo(() => {
    const matching = merged.filter((template) => {
      if (category && template.category !== category) {
        return false;
      }
      if (transportFilter === "ready") {
        if (!getMcpTemplateAvailability(template).supported) {
          return false;
        }
      } else if (transportFilter === "oauth") {
        if (
          template.activation !== "requires_oauth_flow" &&
          template.authType !== "oauth2"
        ) {
          return false;
        }
      } else if (
        transportFilter === "stdio" &&
        template.activation !== "requires_vetted_stdio" &&
        template.transport !== "stdio"
      ) {
        return false;
      }
      return matchesQuery(searchQuery, {
        primary: template.name,
        secondary: [template.description, template.transport],
        tags: template.tags,
      });
    });
    return sortByRelevance(matching, searchQuery, (template) => ({
      primary: template.name,
      secondary: [template.description, template.transport],
      tags: template.tags,
    }));
  }, [merged, searchQuery, category, transportFilter]);

  const sortedInstalled = useMemo(
    () =>
      sortByRelevance(installed, searchQuery, (template) => ({
        primary: template.name,
        secondary: [template.description, template.transport],
        tags: template.tags,
      })),
    [installed, searchQuery]
  );

  return (
    <div className="flex w-full flex-col gap-6">
      {!embedded && actionsAnchor
        ? createPortal(
            <div className="flex flex-wrap gap-2">
              <Button asChild className="h-8 gap-1.5 text-xs" variant="outline">
                <Link href="/mcp">Mes serveurs MCP</Link>
              </Button>
              <Button asChild className="h-8 gap-1.5 text-xs">
                <Link href="/mcp?create=1">
                  <PlusIcon className="size-3.5" />
                  Créer un serveur MCP
                </Link>
              </Button>
            </div>,
            actionsAnchor
          )
        : null}
      {embedded ? (
        <div className="flex items-baseline justify-between gap-2 border-t border-border/60 pt-6">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Serveurs MCP
            </h2>
            <p className="text-xs text-muted-foreground">
              Modèles prêts à connecter et serveurs distants compatibles
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {filtered.length} disponible{filtered.length > 1 ? "s" : ""}
          </span>
        </div>
      ) : null}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          Chargement du catalogue MCP…
        </div>
      ) : null}

      {/* Connectés */}
      {installed.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-foreground">
            MCP connectés
          </h3>
          <div className="flex flex-wrap items-center gap-3">
            {sortedInstalled.map((template) => (
              <Link
                className={cn(
                  "flex size-12 items-center justify-center rounded-2xl border border-border/60 bg-card p-2 shadow-xs transition hover:scale-105 hover:border-border cursor-pointer",
                  !template.enabled && "opacity-45"
                )}
                href={`/tools/mcp/${template.id}`}
                key={template.id}
                title={`${template.name} — ${template.enabled ? "actif" : "inactif"} — voir la fiche`}
              >
                <McpTemplateLogo
                  className="size-full object-contain dark:invert"
                  manifest={template}
                />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Catégories */}
      <section
        aria-label="Catégories MCP"
        className="flex max-w-full items-center gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible sm:pb-0"
      >
        <button
          aria-pressed={category === null}
          className="chip min-h-11 shrink-0 whitespace-nowrap px-3 py-1.5 text-xs sm:min-h-0"
          data-active={category === null ? "true" : undefined}
          onClick={() => setCategory(null)}
          type="button"
        >
          Toutes
        </button>
        {MCP_CATEGORIES.map((cat) => (
          <button
            aria-pressed={category === cat.id}
            className="chip min-h-11 shrink-0 whitespace-nowrap px-3 py-1.5 text-xs sm:min-h-0"
            data-active={category === cat.id ? "true" : undefined}
            key={cat.id}
            onClick={() => setCategory(cat.id)}
            type="button"
          >
            <McpTemplateIcon
              className="size-3.5"
              icon={{ name: cat.icon, type: "lucide" }}
            />
            {cat.label}
          </button>
        ))}
      </section>

      {/* Filtre par transport réellement supporté */}
      <section
        aria-label="Transports MCP pris en charge"
        className="flex flex-wrap items-center gap-2"
      >
        {(
          [
            { id: "all", label: "Tous les transports" },
            { id: "ready", label: "HTTP distant (pris en charge)" },
            { id: "oauth", label: "OAuth 2.0" },
            { id: "stdio", label: "stdio désactivé" },
          ] as const
        ).map((option) => (
          <button
            aria-pressed={transportFilter === option.id}
            className="chip min-h-11 shrink-0 whitespace-nowrap px-3 py-1.5 text-xs sm:min-h-0"
            data-active={transportFilter === option.id ? "true" : undefined}
            key={option.id}
            onClick={() => setTransportFilter(option.id)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </section>

      {/* Catalogue */}
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          Tous les modèles MCP
        </h3>
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Aucun modèle MCP ne correspond à votre recherche.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {filtered.map((template) => {
              const isBusy = busyTemplateId === template.id;
              const availability = getMcpTemplateAvailability(template);
              return (
                <div
                  className="surface-card group flex items-center gap-3 p-3 transition-colors hover:border-border"
                  key={template.id}
                >
                  <Link
                    aria-label={`${template.name} — voir la fiche détaillée`}
                    className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-border/60 bg-background p-1.5 cursor-pointer"
                    href={`/tools/mcp/${template.id}`}
                    title={`${template.name} — voir la fiche détaillée`}
                  >
                    <McpTemplateLogo
                      className="size-full object-contain dark:invert"
                      manifest={template}
                    />
                  </Link>
                  <Link
                    className="flex min-w-0 flex-1 flex-col gap-0.5"
                    href={`/tools/mcp/${template.id}`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {template.name}
                      </span>
                      <span className="rounded-full border border-border/60 bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {availability.transportLabel}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-medium",
                          availability.badgeTone === "success"
                            ? "border-success/30 bg-success/10 text-success"
                            : availability.badgeTone === "destructive"
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : "border-warning/30 bg-warning/10 text-warning"
                        )}
                      >
                        {availability.badgeLabel}
                      </span>
                    </div>
                    <span className="truncate text-xs text-muted-foreground">
                      {template.description}
                    </span>
                  </Link>
                  {template.installed ? (
                    <Button
                      aria-label={
                        template.enabled
                          ? `Désactiver ${template.name}`
                          : `Activer ${template.name}`
                      }
                      className="size-11 shrink-0 rounded-full"
                      disabled={isBusy}
                      onClick={() => handleToggle(template)}
                      title={template.enabled ? "Désactiver" : "Activer"}
                      variant="outline"
                    >
                      {isBusy ? (
                        <Loader2Icon className="size-4 animate-spin" />
                      ) : (
                        <CheckIcon
                          className={cn(
                            "size-4",
                            template.enabled
                              ? "text-success"
                              : "text-muted-foreground"
                          )}
                        />
                      )}
                    </Button>
                  ) : availability.supported ? (
                    <Button
                      aria-label={`Connecter ${template.name}`}
                      className="size-11 shrink-0 rounded-full"
                      disabled={isBusy}
                      onClick={() => handleConnect(template)}
                      title="Connecter"
                      variant="ghost"
                    >
                      {isBusy ? (
                        <Loader2Icon className="size-4 animate-spin" />
                      ) : (
                        <PlusIcon className="size-4" />
                      )}
                    </Button>
                  ) : (
                    <Button
                      aria-label={`${template.name} : ${availability.badgeLabel}. ${availability.reason ?? ""}`}
                      className="size-11 shrink-0 rounded-full"
                      disabled
                      title={availability.reason ?? availability.badgeLabel}
                      variant="ghost"
                    >
                      <LockIcon className="size-4 text-muted-foreground" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Détails d'un modèle MCP : instructions de tokens + actions */}
      <Dialog
        onOpenChange={(open) => !open && setDetails(null)}
        open={Boolean(details)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-[560px]">
          {details ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-2xl border border-border/50 bg-card p-1.5 shadow-sm">
                    <McpTemplateLogo
                      className="size-full object-contain dark:invert"
                      manifest={details}
                    />
                  </span>
                  <div>
                    <DialogTitle>{details.name}</DialogTitle>
                    <DialogDescription className="flex items-center gap-1.5">
                      {details.transport.toUpperCase()}
                      {details.authType === "none"
                        ? " · sans auth"
                        : ` · auth ${details.authType}`}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                {details.description}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {details.tags.map((tag) => (
                  <span
                    className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                    key={tag}
                  >
                    {tag}
                  </span>
                ))}
              </div>

              {/* Où trouver les tokens */}
              {details.credentials.length > 0 ? (
                <section className="flex flex-col gap-2 rounded-xl border border-warning/30 bg-warning/5 p-3">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <KeyIcon className="size-3.5 text-warning" />
                    Où trouver les tokens
                  </h4>
                  {details.credentials.map((credential) => (
                    <div className="flex flex-col gap-1" key={credential.key}>
                      <span className="text-xs font-medium text-foreground">
                        {credential.label}
                        {credential.required ? (
                          <span className="ml-1 text-[10px] font-semibold text-destructive">
                            requis
                          </span>
                        ) : (
                          <span className="ml-1 text-[10px] text-muted-foreground">
                            optionnel
                          </span>
                        )}
                      </span>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                        {credential.instructions}
                      </p>
                      <Link
                        className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        href={credential.docsUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        <ExternalLinkIcon className="size-3" />
                        Ouvrir la page des tokens
                      </Link>
                    </div>
                  ))}
                </section>
              ) : null}

              {/* Mode d'emploi */}
              <section className="flex flex-col gap-1.5">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <BookOpenIcon className="size-3.5 text-primary" />
                  Configuration pas à pas
                </h4>
                <ol className="flex flex-col gap-1">
                  {details.setupInstructions.map((step) => (
                    <li
                      className="text-[11.5px] leading-relaxed text-muted-foreground"
                      key={step}
                    >
                      {step}
                    </li>
                  ))}
                </ol>
              </section>

              {(() => {
                const detailsAvailability = getMcpTemplateAvailability(details);
                return !details.installed && detailsAvailability.reason ? (
                  <p
                    className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
                    role="status"
                  >
                    {detailsAvailability.reason}
                  </p>
                ) : null;
              })()}

              <DialogFooter className="gap-2">
                {details.installed ? (
                  <>
                    <Button
                      disabled={busyTemplateId === details.id}
                      onClick={() => {
                        handleDisconnect(details);
                        setDetails(null);
                      }}
                      variant="destructive"
                    >
                      <Trash2Icon className="size-4" />
                      Déconnecter
                    </Button>
                    <Button
                      disabled={busyTemplateId === details.id}
                      onClick={() => handleToggle(details)}
                      variant="outline"
                    >
                      <ZapIcon className="size-4" />
                      {details.enabled ? "Désactiver" : "Activer"}
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={
                      busyTemplateId === details.id ||
                      !getMcpTemplateAvailability(details).supported
                    }
                    onClick={() => {
                      handleConnect(details);
                      setDetails(null);
                    }}
                  >
                    <PlusIcon className="size-4" />
                    {getMcpTemplateAvailability(details).supported
                      ? "Connecter"
                      : getMcpTemplateAvailability(details).badgeLabel}
                  </Button>
                )}
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
