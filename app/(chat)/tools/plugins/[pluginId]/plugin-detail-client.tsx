"use client";

import {
  AlertTriangleIcon,
  AtSignIcon,
  CheckIcon,
  CircleCheckIcon,
  CopyIcon,
  DatabaseIcon,
  Globe2Icon,
  InfoIcon,
  KeyRoundIcon,
  Loader2Icon,
  PlusIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { PageBackButton } from "@/components/chat/page-back-button";
import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/stat";
import { Switch } from "@/components/ui/switch";
import { Tabs } from "@/components/ui/tabs";
import { IntegrationLogo } from "@/lib/integrations/logo";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import type { IntegrationStatus } from "@/lib/integrations/status";
import { getCategoryLabel } from "@/lib/plugins/core/catalog";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { PluginManifest } from "@/lib/plugins/core/types";
import { cn, fetcher } from "@/lib/utils";
import { ConnectorPanel } from "./connector-panel";

function networkLabel(manifest: PluginManifest): string {
  if (manifest.permissions.network === "none") return "Aucun accès réseau";
  if (manifest.permissions.network === "read-write") {
    return "Accès réseau en lecture et écriture";
  }
  return "Accès réseau en lecture seule";
}

function riskLabel(manifest: PluginManifest): {
  label: string;
  tone: "low" | "medium" | "high";
} {
  if (manifest.permissions.writesUserData) {
    return { label: "Données sensibles", tone: "high" };
  }
  if (manifest.permissions.readsUserData) {
    return { label: "Données personnelles", tone: "medium" };
  }
  return { label: "Accès limité", tone: "low" };
}

type PermissionRow = {
  detail: string;
  icon: typeof CheckIcon;
  label: string;
  tone: "default" | "positive" | "warning" | "danger";
  value: string;
};

function permissionRows(manifest: PluginManifest): PermissionRow[] {
  const { permissions } = manifest;
  return [
    {
      detail:
        permissions.network === "none"
          ? "Le plugin ne contacte aucun service externe."
          : permissions.network === "read-write"
            ? "Le plugin peut modifier des données sur un service externe après approbation."
            : "Le plugin contacte un service externe en lecture seule.",
      icon: Globe2Icon,
      label: "Réseau",
      tone:
        permissions.network === "none"
          ? "positive"
          : permissions.network === "read-write"
            ? "danger"
            : "warning",
      value: networkLabel(manifest),
    },
    {
      detail: permissions.readsUserData
        ? "Les données demandées sont transmises au modèle pour traiter la tâche."
        : "Aucune donnée de votre compte n'est lue par ce plugin.",
      icon: DatabaseIcon,
      label: "Données du compte",
      tone: permissions.readsUserData ? "warning" : "positive",
      value: permissions.readsUserData ? "Lecture possible" : "Aucune lecture",
    },
    {
      detail: permissions.writesUserData
        ? "Une action modifie des données et nécessite une confirmation explicite."
        : "Le plugin ne modifie aucune donnée de votre compte.",
      icon: KeyRoundIcon,
      label: "Écriture",
      tone: permissions.writesUserData ? "danger" : "positive",
      value: permissions.writesUserData
        ? "Modification possible"
        : "Aucune écriture",
    },
    {
      detail: permissions.requiresApproval
        ? "Vous verrez une demande d'approbation avant chaque exécution sensible."
        : "Aucune confirmation n'est nécessaire pour ce plugin.",
      icon: ShieldCheckIcon,
      label: "Approbation",
      tone: permissions.requiresApproval ? "warning" : "positive",
      value: permissions.requiresApproval ? "Requise" : "Non requise",
    },
  ];
}

export default function PluginDetailClient({
  enabled,
  installed,
  installedVersion,
  manifest,
}: {
  enabled: boolean;
  installed: boolean;
  installedVersion: string | null;
  manifest: PluginManifest;
}) {
  const { mutate: mutatePlugins } = useSWRConfig();
  const [isBusy, setIsBusy] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [copiedMention, setCopiedMention] = useState(false);
  const [state, setState] = useState({ enabled, installed, installedVersion });
  const risk = riskLabel(manifest);
  const permissions = permissionRows(manifest);

  const connector = useMemo(
    () => getIntegrationByPluginId(manifest.id),
    [manifest.id]
  );
  const {
    data: integrationData,
    error: integrationError,
    isLoading: isIntegrationLoading,
    mutate: mutateIntegrations,
  } = useSWR<{
    integrations: IntegrationStatus[];
  }>(connector ? "/api/integration" : null, fetcher);
  const connection = integrationData?.integrations?.find(
    (item) => item.pluginId === manifest.id
  );
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

  useEffect(() => {
    if (typeof window === "undefined" || !connector) {
      return;
    }
    const url = new URL(window.location.href);
    const connectedParam = url.searchParams.get("connected");
    const errorParam = url.searchParams.get("error");
    if (!connectedParam && !errorParam) {
      return;
    }
    if (connectedParam === "1") {
      toast.success(`${manifest.name} connecté avec succès.`);
      void mutateIntegrations();
      void mutatePlugins("/api/plugins");
    } else if (errorParam) {
      toast.error(errorParam);
    }
    url.searchParams.delete("connected");
    url.searchParams.delete("error");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }, [connector, manifest.name, mutateIntegrations, mutatePlugins]);

  const runAction = async (
    action: () => Promise<Response>,
    onSuccess: () => void | Promise<void>,
    successMessage: string
  ) => {
    setIsBusy(true);
    try {
      const response = await action();
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || "Action impossible.");
      }
      await onSuccess();
      await mutatePlugins("/api/plugins");
      toast.success(successMessage);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Une erreur est survenue."
      );
    } finally {
      setIsBusy(false);
    }
  };

  const refreshInstallations = useCallback(async () => {
    const response = await fetch("/api/plugins");
    if (!response.ok) {
      return;
    }
    const payload = (await response.json()) as {
      plugins?: Array<{
        enabled: boolean;
        id: string;
        installed: boolean;
        installedVersion: string | null;
      }>;
    };
    const entry = payload.plugins?.find((p) => p.id === manifest.id);
    if (entry) {
      setState({
        enabled: entry.enabled,
        installed: entry.installed,
        installedVersion: entry.installedVersion,
      });
    }
  }, [manifest.id]);

  const handleInstall = () => {
    runAction(
      () =>
        fetch("/api/plugins", {
          body: JSON.stringify({ pluginId: manifest.id }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }),
      refreshInstallations,
      `${manifest.name} installé — mentionnez-le avec @${manifest.name} dans le chat.`
    );
  };

  const handleUninstall = () => {
    if (!confirmUninstall) {
      setConfirmUninstall(true);
      return;
    }
    runAction(
      () => fetch(`/api/plugins/${manifest.id}`, { method: "DELETE" }),
      () => {
        setConfirmUninstall(false);
        setState({ enabled: false, installed: false, installedVersion: null });
      },
      `${manifest.name} désinstallé.`
    );
  };

  const handleToggleEnabled = () => {
    runAction(
      () =>
        fetch(`/api/plugins/${manifest.id}`, {
          body: JSON.stringify({ isEnabled: !state.enabled }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      () => setState((prev) => ({ ...prev, enabled: !prev.enabled })),
      state.enabled ? `${manifest.name} désactivé.` : `${manifest.name} activé.`
    );
  };

  const handleCopyMention = async () => {
    const mention = `@${manifest.name}`;
    try {
      await navigator.clipboard.writeText(mention);
      setCopiedMention(true);
      toast.success(`Mention « ${mention} » copiée.`);
      setTimeout(() => setCopiedMention(false), 1500);
    } catch {
      toast.error("Impossible de copier la mention.");
    }
  };

  const overviewAndToolsTab = (
    <div className="flex flex-col gap-6 pt-4">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Version" value={`v${manifest.version}`} />
        <Stat label="Catégorie" value={getCategoryLabel(manifest.category)} />
        <Stat label="Outils exposés" value={manifest.tools.length} />
        <Stat label="Auteur" value={manifest.author} />
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold">Outils et capacités</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Agent ne peut utiliser que les outils listés ici, avec les
            permissions déclarées par le manifeste.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {manifest.tools.map((pluginTool) => (
            <article
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border/50 bg-card p-4"
              key={pluginTool.id}
            >
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <InfoIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold">{pluginTool.label}</h3>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {pluginTool.description}
                  </p>
                </div>
              </div>
              <div className="min-w-0 rounded-xl bg-muted/50 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Identifiant
                </p>
                <p className="mt-1 break-all font-mono text-xs text-foreground">
                  {pluginTool.id}
                </p>
                <p className="mt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Instruction Agent
                </p>
                <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
                  {pluginTool.systemHint}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border/50 bg-muted/20 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <CircleCheckIcon className="mt-0.5 size-5 shrink-0 text-success" />
          <div>
            <h2 className="text-sm font-semibold">Utilisation</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Mentionnez ce plugin dans le chat avec{" "}
              <span className="font-semibold text-foreground">
                @{manifest.name}
              </span>{" "}
              pour l&apos;utiliser dans une tâche. Agent choisira l&apos;outil
              adapté à votre demande et appliquera les permissions déclarées.
            </p>
          </div>
        </div>
      </section>

      {manifest.tags.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold">Mots-clés</h2>
          <div className="flex flex-wrap gap-1.5">
            {manifest.tags.map((tag) => (
              <span
                className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                key={tag}
              >
                {tag}
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );

  const permissionsTab = (
    <div className="flex flex-col gap-4 pt-4">
      <div>
        <h2 className="text-base font-semibold">Permissions et sécurité</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Ces informations proviennent du manifeste contrôlé par le serveur.
          Elles décrivent les capacités déclarées, pas les actions réellement
          choisies par le modèle.
        </p>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/50 bg-card">
        <div className="divide-y divide-border/50">
          {permissions.map((permission) => {
            const Icon = permission.icon;
            return (
              <div
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:gap-4"
                key={permission.label}
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-xl",
                    permission.tone === "positive"
                      ? "bg-success/10 text-success"
                      : permission.tone === "danger"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-warning/10 text-warning"
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="font-medium">{permission.label}</p>
                    <span className="text-xs text-muted-foreground">
                      {permission.value}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {permission.detail}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex items-start gap-3 rounded-2xl border border-border/50 bg-muted/20 p-4 text-sm leading-6 text-muted-foreground">
        <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-primary" />
        <p>
          Les outils qui modifient des données ou effectuent une action sensible
          restent bloqués tant que leur approbation n&apos;a pas été accordée
          pour les paramètres exacts de l&apos;appel.
        </p>
      </div>
    </div>
  );

  const tabItems = [
    ...(connector
      ? [
          {
            content: (
              <div className="pt-4">
                <ConnectorPanel
                  basePath={basePath}
                  connection={connection}
                  connector={connector}
                  integrationError={integrationError}
                  isIntegrationLoading={isIntegrationLoading}
                  onMutateIntegrations={() => mutateIntegrations()}
                  pluginId={manifest.id}
                />
              </div>
            ),
            id: "connection",
            label: connection?.connected
              ? "Connexion & Comptes ✓"
              : "Connexion & Comptes",
          },
        ]
      : []),
    {
      content: overviewAndToolsTab,
      id: "tools",
      label: `Aperçu & Outils (${manifest.tools.length})`,
    },
    {
      content: permissionsTab,
      id: "security",
      label: "Permissions & Sécurité",
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-md sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <PageBackButton
            fallbackHref="/tools?tab=plugins"
            label="Retour aux plugins"
          />
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-border/50 bg-card shadow-sm">
              {connector ? (
                <IntegrationLogo className="size-6" descriptor={connector} />
              ) : (
                <PluginIcon className="size-5" icon={manifest.icon} />
              )}
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">
                {manifest.name}
              </h1>
              <p className="truncate text-xs text-muted-foreground">
                Plugin · {getCategoryLabel(manifest.category)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            className="hidden h-8 gap-1.5 font-mono text-xs sm:inline-flex"
            onClick={() => void handleCopyMention()}
            size="sm"
            type="button"
            variant="outline"
          >
            {copiedMention ? (
              <CheckIcon className="size-3.5 text-success" />
            ) : (
              <CopyIcon className="size-3.5" />
            )}
            @{manifest.name}
          </Button>
          {state.installed ? (
            <div className="flex items-center gap-2 rounded-full border border-border/60 bg-card px-3 py-1">
              <span className="text-xs font-medium text-muted-foreground">
                {state.enabled ? "Actif" : "En pause"}
              </span>
              <Switch
                aria-label={
                  state.enabled
                    ? `Désactiver ${manifest.name}`
                    : `Activer ${manifest.name}`
                }
                checked={state.enabled}
                disabled={isBusy}
                onCheckedChange={handleToggleEnabled}
              />
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-6 pb-28 sm:gap-8 sm:pb-8">
          <section className="flex flex-col gap-4 rounded-3xl border border-border/60 bg-card p-5 shadow-sm sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                    state.installed
                      ? state.enabled
                        ? "bg-success/10 text-success"
                        : "bg-muted text-muted-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      state.enabled ? "bg-success" : "bg-muted-foreground"
                    )}
                  />
                  {state.enabled
                    ? "Activé"
                    : state.installed
                      ? "Installé (désactivé)"
                      : "Non installé"}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                  v{state.installedVersion ?? manifest.version}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                    risk.tone === "high"
                      ? "bg-destructive/10 text-destructive"
                      : risk.tone === "medium"
                        ? "bg-warning/10 text-warning"
                        : "bg-success/10 text-success"
                  )}
                >
                  <ShieldCheckIcon className="size-3" />
                  {risk.label}
                </span>
              </div>

              <Button
                className="h-7 gap-1 font-mono text-[11px] sm:hidden"
                onClick={() => void handleCopyMention()}
                size="sm"
                type="button"
                variant="outline"
              >
                <AtSignIcon className="size-3" />
                {copiedMention ? "Copié" : manifest.name}
              </Button>
            </div>

            <div className="max-w-3xl">
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {manifest.name}
              </h2>
              <p className="mt-2 text-sm leading-7 text-muted-foreground sm:text-base">
                {manifest.description}
              </p>
            </div>
          </section>

          <Tabs
            defaultValue={
              connector && !connection?.connected ? "connection" : "tools"
            }
            items={tabItems}
            label={`Sections du plugin ${manifest.name}`}
          />

          {confirmUninstall ? (
            <div
              aria-live="polite"
              className="flex flex-col gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between"
              role="alert"
            >
              <div className="flex items-start gap-2 text-sm">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                <p>
                  Désinstaller {manifest.name} ? Les outils de ce plugin ne
                  seront plus proposés dans les prochaines conversations.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  disabled={isBusy}
                  onClick={() => setConfirmUninstall(false)}
                  size="sm"
                  variant="ghost"
                >
                  Annuler
                </Button>
                <Button
                  disabled={isBusy}
                  onClick={handleUninstall}
                  size="sm"
                  variant="destructive"
                >
                  Confirmer
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </main>

      <div className="sticky bottom-0 z-20 border-t border-border/50 bg-background/95 px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 backdrop-blur-md sm:static sm:px-6 sm:pb-0 sm:pt-0">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-end gap-2">
          {state.installed ? (
            <>
              <Button
                disabled={isBusy}
                onClick={handleToggleEnabled}
                type="button"
                variant="outline"
              >
                {isBusy ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : (
                  <CheckIcon
                    className={cn(
                      "size-4",
                      state.enabled ? "text-success" : "text-muted-foreground"
                    )}
                  />
                )}
                {state.enabled ? "Désactiver" : "Activer"}
              </Button>
              <Button
                disabled={isBusy}
                onClick={handleUninstall}
                type="button"
                variant="destructive"
              >
                {isBusy ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : (
                  <Trash2Icon className="size-4" />
                )}
                Désinstaller
              </Button>
            </>
          ) : (
            <Button
              disabled={isBusy || Boolean(connector && isIntegrationLoading)}
              onClick={handleInstall}
              type="button"
            >
              {isBusy ? (
                <Loader2Icon className="size-4 animate-spin" />
              ) : (
                <PlusIcon className="size-4" />
              )}
              Installer
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
