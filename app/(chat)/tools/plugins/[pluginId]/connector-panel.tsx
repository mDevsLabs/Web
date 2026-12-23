"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  Loader2Icon,
  LockIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  UnlinkIcon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { ConnectedAccountsList } from "@/components/plugins/connected-accounts-list";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { IntegrationLogo } from "@/lib/integrations/logo";
import type { IntegrationDescriptor } from "@/lib/integrations/providers";
import type { IntegrationStatus } from "@/lib/integrations/status";
import { validateTokenFields } from "@/lib/integrations/token-fields";
import { fetcher } from "@/lib/utils";

type AuditEntry = {
  approvalStatus: string;
  channel: string;
  durationMs: number | null;
  effects?: string[];
  error: string | null;
  id: string;
  startedAt: string;
  status: string;
  toolId: string;
};

/**
 * Panneau complet de fiche connecteur (UI-1, UI-2, CN-2, CN-5, CN-6, CN-7,
 * GH-1, GO-1, GO-5) affiché dans mAI Tools avant et après connexion.
 *
 * Respecte l'invariant 1.0.0 : aucune erreur brute fournisseur, aucun secret,
 * design achromatique sobre et vouvoiement.
 */
export function ConnectorPanel({
  basePath,
  connection,
  connector,
  isIntegrationLoading,
  integrationError,
  onMutateIntegrations,
  pluginId,
}: {
  basePath: string;
  connection: IntegrationStatus | undefined;
  connector: IntegrationDescriptor;
  integrationError: unknown;
  isIntegrationLoading: boolean;
  onMutateIntegrations: () => Promise<unknown>;
  pluginId: string;
}) {
  const definition = getConnectorDefinition(connector.id);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [isSavingToken, setIsSavingToken] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSavingServices, setIsSavingServices] = useState(false);
  const [tokenDraft, setTokenDraft] = useState("");
  const [aliasDraft, setAliasDraft] = useState("");
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const [isTokenFormOpen, setIsTokenFormOpen] = useState(false);
  const [selectedServices, setSelectedServices] = useState<string[]>(() => {
    if (connection?.enabledServices && connection.enabledServices.length > 0) {
      return connection.enabledServices;
    }
    return definition?.services.map((s) => s.id) ?? [];
  });

  const { data: auditData, mutate: mutateAudit } = useSWR<{
    entries: AuditEntry[];
  }>(
    connection?.connected
      ? `${basePath}/api/tools/audit?appId=${encodeURIComponent(pluginId)}&limit=8`
      : null,
    fetcher
  );

  const effectiveServices =
    connection?.connected &&
    connection.enabledServices &&
    connection.enabledServices.length > 0
      ? connection.enabledServices
      : selectedServices;

  const [isRateLimited, setIsRateLimited] = useState(false);

  useEffect(() => {
    const until = connection?.rateLimitedUntil;
    if (!until) {
      setIsRateLimited(false);
      return;
    }
    const targetMs = new Date(until).getTime();
    const update = () => setIsRateLimited(targetMs > Date.now());
    update();
    const delay = targetMs - Date.now();
    if (delay <= 0) {
      return;
    }
    const timer = window.setTimeout(update, Math.min(delay + 250, 60_000));
    return () => window.clearTimeout(timer);
  }, [connection?.rateLimitedUntil]);

  const supportsOAuth = Boolean(
    connection?.supportsOAuth ??
      (definition
        ? definition.authModes.includes("oauth") ||
          definition.authModes.includes("github_app")
        : false)
  );
  const supportsToken = Boolean(
    connector.token &&
      (connection?.fallbackTokenAvailable ??
        (definition ? definition.authModes.includes("token") : true))
  );
  const oauthReady = Boolean(connection?.oauthConfigured);
  const canAddViaOAuth = supportsOAuth && (oauthReady || !supportsToken);

  const handleOAuthConnect = (extraServices?: string[], alias?: string) => {
    const params = new URLSearchParams();
    if (extraServices && extraServices.length > 0) {
      params.set("services", extraServices.join(","));
    }
    if (connection?.connected) {
      params.set("mode", "add");
    }
    if (alias?.trim()) {
      params.set("alias", alias.trim().slice(0, 48));
    }
    const query = params.toString() ? `?${params.toString()}` : "";
    window.location.href = `${basePath}/api/integration/${connector.id}/oauth/connect${query}`;
  };

  const handleRenameAccount = async (
    accountId: string,
    displayAlias: string
  ) => {
    setBusyAccountId(accountId);
    try {
      const res = await fetch(
        `${basePath}/api/integration/${connector.id}/accounts`,
        {
          body: JSON.stringify({
            connectionId: accountId,
            displayAlias: displayAlias || null,
          }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de renommer ce compte.");
        return;
      }
      await onMutateIntegrations();
      toast.success("Nom du compte mis à jour.");
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleSetPrimaryAccount = async (accountId: string) => {
    setBusyAccountId(accountId);
    try {
      const res = await fetch(
        `${basePath}/api/integration/${connector.id}/accounts`,
        {
          body: JSON.stringify({ connectionId: accountId, makePrimary: true }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de changer le compte principal.");
        return;
      }
      await onMutateIntegrations();
      toast.success("Compte principal mis à jour.");
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleDisconnectAccount = async (accountId: string) => {
    setBusyAccountId(accountId);
    try {
      const res = await fetch(
        `${basePath}/api/integration/${connector.id}/accounts`,
        {
          body: JSON.stringify({ connectionId: accountId }),
          headers: { "Content-Type": "application/json" },
          method: "DELETE",
        }
      );
      const payload = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        toast.error(payload?.message ?? "Déconnexion impossible.");
        return;
      }
      await onMutateIntegrations();
      toast.success(payload?.message ?? "Compte déconnecté.");
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleToggleService = async (
    serviceId: string,
    nextChecked: boolean
  ) => {
    const next = nextChecked
      ? [...new Set([...effectiveServices, serviceId])]
      : effectiveServices.filter((s) => s !== serviceId);
    setSelectedServices(next);
    if (!connection?.connected) {
      return;
    }
    if (next.length === 0) {
      toast.info(
        "Conservez au moins un service actif ou déconnectez votre compte."
      );
      return;
    }
    setIsSavingServices(true);
    try {
      const res = await fetch(
        `${basePath}/api/integration/${connector.id}/services`,
        {
          body: JSON.stringify({ enabledServices: next }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      const payload = (await res.json().catch(() => null)) as {
        message?: string;
        needsConsent?: boolean;
        oauthConnectUrl?: string;
      } | null;
      if (!res.ok) {
        toast.error(payload?.message ?? "Mise à jour des services impossible.");
        return;
      }
      if (payload?.needsConsent && payload.oauthConnectUrl) {
        toast.info(
          "Redirection vers Google pour autoriser ce nouveau service…"
        );
        window.location.href = payload.oauthConnectUrl;
        return;
      }
      await onMutateIntegrations();
      toast.success("Services mis à jour.");
    } finally {
      setIsSavingServices(false);
    }
  };

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch(`${basePath}/api/connectors/index/sync`, {
        body: JSON.stringify({ provider: connector.id }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => null)) as {
        message?: string;
        results?: Array<{ insertedOrUpdated?: number }>;
      } | null;
      if (!res.ok) {
        toast.error(
          payload?.message ??
            "Synchronisation impossible pour le moment. Réessayez plus tard."
        );
        return;
      }
      const totalUpdated = Array.isArray(payload?.results)
        ? payload.results.reduce(
            (sum, item) => sum + (item.insertedOrUpdated ?? 0),
            0
          )
        : null;
      toast.success(
        totalUpdated === null
          ? "Synchronisation terminée."
          : `Index mis à jour (${totalUpdated} éléments).`
      );
      await Promise.all([onMutateIntegrations(), mutateAudit()]);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveToken = async () => {
    if (!connector.token) return;
    const token = tokenDraft.trim();
    if (
      token.length < connector.token.minLength ||
      token.length > connector.token.maxLength
    ) {
      toast.error(
        `Le jeton doit contenir entre ${connector.token.minLength} et ${connector.token.maxLength} caractères.`
      );
      return;
    }
    const fields = validateTokenFields(
      connector.token.fields ?? [],
      fieldDrafts
    );
    if (!fields.ok) {
      toast.error(fields.error);
      return;
    }
    setIsSavingToken(true);
    try {
      const response = await fetch(
        `${basePath}/api/integration/${connector.id}/token`,
        {
          body: JSON.stringify({
            displayAlias: aliasDraft.trim() || undefined,
            fields: fields.fields,
            token,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      const payload = (await response.json().catch(() => null)) as {
        accountLabel?: string;
        message?: string;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Jeton refusé.");
      }
      setTokenDraft("");
      setAliasDraft("");
      setFieldDrafts({});
      setIsTokenFormOpen(false);
      await onMutateIntegrations();
      toast.success(
        payload?.accountLabel
          ? `${connector.label} connecté : ${payload.accountLabel}`
          : `${connector.label} connecté.`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Jeton refusé.");
    } finally {
      setIsSavingToken(false);
    }
  };

  const handleDisconnect = async () => {
    setIsDisconnecting(true);
    try {
      const response = await fetch(
        `${basePath}/api/integration/${connector.id}/disconnect`,
        { method: "POST" }
      );
      const payload = (await response.json().catch(() => null)) as {
        deletedIndexItems?: number;
        message?: string;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Déconnexion impossible.");
      }
      const deletedNote =
        typeof payload?.deletedIndexItems === "number" &&
        payload.deletedIndexItems > 0
          ? ` (${payload.deletedIndexItems} entrées d'index purgées)`
          : "";
      toast.success(
        `${payload?.message ?? `${connector.label} déconnecté.`}${deletedNote}`
      );
      await onMutateIntegrations();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Une erreur est survenue."
      );
    } finally {
      setIsDisconnecting(false);
    }
  };

  return (
    <section className="flex flex-col gap-5 rounded-3xl border border-border/60 bg-card p-5 shadow-sm sm:p-6">
      {/* En-tête & statut */}
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-border/50 bg-muted/30 p-2">
          <IntegrationLogo className="size-6" descriptor={connector} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Compte {connector.label}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {connector.accessSummary}
          </p>
        </div>
        {connection?.connected ? (
          connection.needsReconnect ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-1 text-[11px] font-semibold text-warning">
              <AlertTriangleIcon className="size-3" />
              Reconnexion requise
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-semibold text-success">
              <CheckIcon className="size-3" />
              Connecté
            </span>
          )
        ) : isIntegrationLoading ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <Loader2Icon className="size-3 animate-spin" />
            Vérification…
          </span>
        ) : integrationError ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive">
            <AlertTriangleIcon className="size-3" />
            Indisponible
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            Non connecté
          </span>
        )}
      </div>

      {/* Chargement / erreurs */}
      {isIntegrationLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Chargement de l&apos;état de connexion…
        </div>
      ) : null}

      {integrationError ? (
        <div
          className="flex flex-col gap-2 rounded-2xl border border-destructive/25 bg-destructive/5 p-3 text-sm"
          role="alert"
        >
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangleIcon className="size-4 text-destructive" />
            Impossible de lire l&apos;état des connexions.
          </p>
          <p className="leading-6 text-muted-foreground">
            Vérifiez votre session, puis réessayez.
          </p>
          <div>
            <Button
              onClick={() => void onMutateIntegrations()}
              size="sm"
              type="button"
              variant="outline"
            >
              <RefreshCwIcon className="size-4" />
              Réessayer
            </Button>
          </div>
        </div>
      ) : null}

      {/* Bandeau reconnexion requise ou rate limit */}
      {connection?.needsReconnect ? (
        <div
          className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-sm"
          role="alert"
        >
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="space-y-1">
            <p className="font-medium">Reconnexion requise</p>
            <p className="text-xs leading-5 text-muted-foreground">
              L&apos;autorisation {connector.label} a expiré ou a été révoquée.
              Reconnectez votre compte pour reprendre l&apos;accès et la
              synchronisation.
            </p>
          </div>
        </div>
      ) : null}

      {isRateLimited ? (
        <div
          className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-sm"
          role="status"
        >
          <RefreshCwIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <p className="text-xs leading-5 text-muted-foreground">
            Limite temporaire de requêtes atteinte chez {connector.label}. La
            synchronisation reprendra automatiquement après{" "}
            {connection?.rateLimitedUntil
              ? new Date(connection.rateLimitedUntil).toLocaleTimeString(
                  "fr-FR"
                )
              : "quelques instants"}
            .
          </p>
        </div>
      ) : null}

      {/* Transparence avant consentement (UI-1) */}
      {definition ? (
        <div className="grid gap-3 rounded-2xl border border-border/50 bg-muted/20 p-4 text-xs sm:grid-cols-2">
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              Ce que mAI peut lire
            </p>
            <p className="leading-5 text-muted-foreground">
              {definition.readSummaryFr}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              Ce que mAI peut faire
            </p>
            <p className="leading-5 text-muted-foreground">
              {definition.writeSummaryFr}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-foreground">Portée</p>
            <p className="leading-5 text-muted-foreground">
              {definition.scopeNoteFr}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              Données indexées et rétention
            </p>
            <p className="leading-5 text-muted-foreground">
              {definition.indexingSummaryFr} {definition.retentionNoticeFr}
            </p>
          </div>
        </div>
      ) : null}

      {/* Services activables séparément (ex. Google : Gmail / Agenda / Drive) */}
      {definition && definition.services.length > 1 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">
            Services activés (consentement incrémental)
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {definition.services.map((svc) => {
              const checked = effectiveServices.includes(svc.id);
              return (
                <label
                  className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 p-3 text-xs"
                  key={svc.id}
                >
                  <Checkbox
                    checked={checked}
                    className="mt-0.5 shrink-0"
                    disabled={isSavingServices}
                    onCheckedChange={(val) =>
                      void handleToggleService(svc.id, Boolean(val))
                    }
                  />
                  <span className="space-y-0.5">
                    <span className="block font-medium text-foreground">
                      {svc.label}
                    </span>
                    <span className="block text-[11px] leading-4 text-muted-foreground">
                      {svc.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Comptes connectés (multi-comptes nommables) */}
      {connection?.connected &&
      Array.isArray(connection.accounts) &&
      connection.accounts.length > 0 ? (
        <div className="space-y-3 rounded-2xl border border-border/50 bg-muted/20 p-4">
          <ConnectedAccountsList
            accounts={connection.accounts}
            addButtonLabel={
              canAddViaOAuth
                ? `Ajouter un compte ${connector.label}`
                : "Ajouter un jeton"
            }
            busyId={busyAccountId}
            canAdd={Boolean(canAddViaOAuth || supportsToken)}
            onAdd={(alias) => {
              if (canAddViaOAuth) {
                handleOAuthConnect(effectiveServices, alias);
              } else {
                setAliasDraft(alias);
                setIsTokenFormOpen(true);
              }
            }}
            onDisconnect={handleDisconnectAccount}
            onRename={handleRenameAccount}
            onSetPrimary={handleSetPrimaryAccount}
            providerLabel={connector.label}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
            <span>
              Index local : {connection.syncItemCount ?? 0} éléments
              {connection.lastSyncAt
                ? ` · synchro ${new Date(connection.lastSyncAt).toLocaleString("fr-FR")}`
                : ""}
            </span>
            {connection.lastSyncError ? (
              <span className="text-warning">{connection.lastSyncError}</span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Alerte coffre non configuré */}
      {connection && !connection.vaultConfigured ? (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-sm">
          <LockIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="min-w-0 space-y-1">
            <p className="font-medium">
              Connexion sécurisée temporairement indisponible
            </p>
            <p className="leading-6 text-muted-foreground">
              Le coffre chiffré n&apos;est pas configuré sur cette instance.
              Réessayez un peu plus tard.
            </p>
          </div>
        </div>
      ) : null}

      {/* Actions */}
      {connection?.connected ? (
        <div className="flex flex-wrap items-center gap-2">
          {connection.needsReconnect && supportsOAuth ? (
            <Button
              onClick={() => handleOAuthConnect(effectiveServices)}
              size="sm"
              type="button"
            >
              <ExternalLinkIcon className="size-4" />
              Reconnecter {connector.label}
            </Button>
          ) : null}
          <Button
            disabled={isSyncing || isRateLimited}
            onClick={() => void handleSyncNow()}
            size="sm"
            type="button"
            variant="outline"
          >
            {isSyncing ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <RefreshCwIcon className="size-4" />
            )}
            Synchroniser l&apos;index
          </Button>
          <Button
            disabled={isDisconnecting}
            onClick={() => void handleDisconnect()}
            size="sm"
            type="button"
            variant="outline"
          >
            {isDisconnecting ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <UnlinkIcon className="size-4" />
            )}
            Déconnecter et purger l&apos;index
          </Button>
        </div>
      ) : connection?.vaultConfigured ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {supportsOAuth ? (
              <Button
                disabled={!oauthReady}
                onClick={() => handleOAuthConnect(effectiveServices)}
                size="sm"
                title={
                  oauthReady
                    ? `Connecter ${connector.label} via OAuth`
                    : `Connexion OAuth ${connector.label} non configurée sur cette instance`
                }
                type="button"
                variant={oauthReady || !supportsToken ? "default" : "outline"}
              >
                <IntegrationLogo className="size-4" descriptor={connector} />
                Connecter avec {connector.label}
              </Button>
            ) : null}
            {supportsToken && !isTokenFormOpen ? (
              <Button
                onClick={() => setIsTokenFormOpen(true)}
                size="sm"
                type="button"
                variant={supportsOAuth && oauthReady ? "outline" : "default"}
              >
                <KeyRoundIcon className="size-4" />
                {supportsOAuth && oauthReady
                  ? "Utiliser un jeton personnel"
                  : "Enregistrer un jeton"}
              </Button>
            ) : null}
          </div>

          {!oauthReady && definition?.oauthFallbackNoteFr ? (
            <p className="text-xs text-muted-foreground">
              {definition.oauthFallbackNoteFr}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Formulaire de jeton supplémentaire (multi-comptes ou 1re connexion) */}
      {connector.token && isTokenFormOpen && connection?.vaultConfigured ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-muted/20 p-4">
          <Input
            autoComplete="off"
            className="text-xs"
            disabled={isSavingToken}
            maxLength={48}
            onChange={(event) => setAliasDraft(event.target.value)}
            placeholder="Nom du compte (ex. Pro, Perso) — optionnel"
            value={aliasDraft}
          />
          <div className="space-y-1">
            <p className="text-sm font-medium">Coller un jeton personnel</p>
            <p className="text-xs leading-5 text-muted-foreground">
              Le jeton est validé chez {connector.label}, chiffré dans le coffre
              et jamais journalisé.{" "}
              <a
                className="underline underline-offset-2"
                href={connector.token.helpUrl}
                rel="noreferrer"
                target="_blank"
              >
                Créer un jeton chez {connector.label}
              </a>
            </p>
          </div>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveToken();
            }}
          >
            {connector.token.fields?.map((field) => (
              <label className="flex flex-col gap-1 text-sm" key={field.id}>
                <span>{field.label}</span>
                {field.secret ? (
                  <PasswordInput
                    autoComplete="off"
                    disabled={isSavingToken}
                    maxLength={300}
                    onChange={(event) =>
                      setFieldDrafts((current) => ({
                        ...current,
                        [field.id]: event.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                    spellCheck={false}
                    value={fieldDrafts[field.id] ?? ""}
                  />
                ) : (
                  <Input
                    autoComplete="off"
                    disabled={isSavingToken}
                    maxLength={300}
                    onChange={(event) =>
                      setFieldDrafts((current) => ({
                        ...current,
                        [field.id]: event.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                    spellCheck={false}
                    type="text"
                    value={fieldDrafts[field.id] ?? ""}
                  />
                )}
              </label>
            ))}
            <div className="flex flex-col gap-2 sm:flex-row">
              <PasswordInput
                autoComplete="off"
                className="font-mono text-xs"
                disabled={isSavingToken}
                maxLength={connector.token.maxLength}
                onChange={(event) => setTokenDraft(event.target.value)}
                placeholder={connector.token.placeholder}
                spellCheck={false}
                value={tokenDraft}
                wrapperClassName="flex-1"
              />
              <div className="flex gap-2">
                <Button
                  disabled={isSavingToken || !tokenDraft.trim()}
                  size="sm"
                  type="submit"
                >
                  {isSavingToken ? (
                    <Loader2Icon className="size-4 animate-spin" />
                  ) : (
                    <KeyRoundIcon className="size-4" />
                  )}
                  Enregistrer
                </Button>
                <Button
                  disabled={isSavingToken}
                  onClick={() => {
                    setTokenDraft("");
                    setFieldDrafts({});
                    setIsTokenFormOpen(false);
                  }}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Annuler
                </Button>
              </div>
            </div>
          </form>
        </div>
      ) : null}

      {/* Exemples de demandes */}
      {definition && definition.examplePrompts.length > 0 ? (
        <div className="space-y-2 border-t border-border/50 pt-4">
          <p className="text-xs font-semibold text-foreground">
            Exemples de demandes
          </p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {definition.examplePrompts.map((prompt) => (
              <li
                className="rounded-xl border border-border/50 bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
                key={prompt}
              >
                « {prompt} »
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Dernières entrées d'audit */}
      {connection?.connected && auditData && auditData.entries.length > 0 ? (
        <div className="space-y-2 border-t border-border/50 pt-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <ShieldCheckIcon className="size-3.5" />
            Journal d&apos;audit récent
          </p>
          <ul className="space-y-1">
            {auditData.entries.slice(0, 6).map((entry) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/40 px-2.5 py-1.5 text-[11px]"
                key={entry.id}
              >
                <span className="font-mono text-foreground">
                  {entry.toolId}
                </span>
                <span className="text-muted-foreground">
                  {entry.channel} · {entry.status} ·{" "}
                  {new Date(entry.startedAt).toLocaleString("fr-FR")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="text-xs leading-5 text-muted-foreground">
        Les lectures sont isolées sur votre compte. Les actions d&apos;écriture
        demandent votre approbation explicite dans Agent ou May (selon vos
        réglages opt-in).
      </p>
    </section>
  );
}
