"use client";

import {
  AlertTriangleIcon,
  BookOpenIcon,
  CheckCircle2Icon,
  CircleSlashIcon,
  ExternalLinkIcon,
  KeyIcon,
  Loader2Icon,
  LockIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Trash2Icon,
  ZapIcon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageBackButton } from "@/components/chat/page-back-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import { getMcpCategoryLabel } from "@/lib/mcp-templates/catalog";
import { McpTemplateLogo } from "@/lib/mcp-templates/logo";
import { getMcpTemplateAvailability } from "@/lib/mcp-templates/transport-status";
import type { McpTemplateManifest } from "@/lib/mcp-templates/types";
import { cn } from "@/lib/utils";

// Fiche détaillée d'un modèle MCP : le même modèle d'expérience que la page
// de détail des Plugins. La fiche couvre identité, capacités (outils du
// transport), permissions, exigences d'authentification, paramètres, niveau
// d'abonnement, état réel (non configuré / configuré / connecté / en erreur)
// et actions. Le champ de token est un input de type password : la valeur
// part en POST vers la route serveur qui chiffre (AES-256-GCM) — elle n'est
// jamais renvoyée au client, journalisée, ni placée dans une URL.

type ConnectionState = "not_configured" | "configured" | "connected" | "error";

export type McpOAuthStatusView = {
  connected: boolean;
  expiresAt: string | null;
  hasRefreshToken: boolean;
  lastError: string | null;
  scopes: string[];
  status:
    | "connected"
    | "error"
    | "expired"
    | "expired_refreshable"
    | "not_connected";
};

function connectionState(params: {
  authType: string;
  credentials: { key: string; required: boolean }[];
  enabled: boolean;
  configuredFields: string[];
  oauthError?: string | null;
  oauthStatus?: McpOAuthStatusView | null;
}): { label: string; state: ConnectionState; tone: string } {
  if (params.authType === "oauth2") {
    if (params.oauthError && !params.oauthStatus?.connected) {
      return {
        label: "Erreur OAuth",
        state: "error",
        tone: "text-destructive",
      };
    }
    if (params.oauthStatus?.connected) {
      return params.enabled
        ? {
            label: "Connecté (OAuth 2.0)",
            state: "connected",
            tone: "text-success",
          }
        : {
            label: "Autorisé (désactivé)",
            state: "configured",
            tone: "text-muted-foreground",
          };
    }
    if (params.oauthStatus?.status === "expired_refreshable") {
      return {
        label: "Jeton expiré (rafraîchissement automatique prêt)",
        state: "configured",
        tone: "text-warning",
      };
    }
    if (params.oauthStatus?.status === "error") {
      return {
        label: "Autorisation révoquée ou expirée",
        state: "error",
        tone: "text-destructive",
      };
    }
    return {
      label: "Non connecté",
      state: "not_configured",
      tone: "text-muted-foreground",
    };
  }

  const required = params.credentials.filter((c) => c.required);
  const missing = required.filter(
    (c) => !params.configuredFields.includes(c.key)
  );
  if (required.length === 0) {
    return params.enabled
      ? {
          label: "Connecté",
          state: "connected",
          tone: "text-success",
        }
      : {
          label: "Configuré (désactivé)",
          state: "configured",
          tone: "text-muted-foreground",
        };
  }
  if (missing.length === 0) {
    return params.enabled
      ? {
          label: "Connecté",
          state: "connected",
          tone: "text-success",
        }
      : {
          label: "Prêt à activer",
          state: "configured",
          tone: "text-warning",
        };
  }
  if (params.configuredFields.length > 0) {
    return {
      label: "Configuration incomplète",
      state: "not_configured",
      tone: "text-warning",
    };
  }
  return {
    label: "Non configuré",
    state: "not_configured",
    tone: "text-muted-foreground",
  };
}

export default function McpDetailClient({
  configuredFields,
  enabled,
  initialConnected = false,
  initialError = null,
  installError,
  installedServerId,
  locked,
  manifest,
  installed,
  oauthStatus: initialOAuthStatus = null,
}: {
  configuredFields: string[];
  enabled: boolean;
  initialConnected?: boolean;
  initialError?: string | null;
  installError: string | null;
  installedServerId: string | null;
  locked: boolean;
  manifest: McpTemplateManifest;
  installed: boolean;
  oauthStatus?: McpOAuthStatusView | null;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [serverId, setServerId] = useState(installedServerId);
  const [state, setState] = useState({ configuredFields, enabled, installed });
  const [oauthState, setOAuthState] = useState<McpOAuthStatusView | null>(
    initialOAuthStatus
  );
  const [oauthBannerError, setOAuthBannerError] = useState<string | null>(
    initialError ?? initialOAuthStatus?.lastError ?? null
  );
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isInteractiveOAuth =
    manifest.authType === "oauth2" &&
    manifest.activation === "ready" &&
    !installError;

  useEffect(() => {
    if (initialConnected) {
      toast.success(`« ${manifest.name} » autorisé via OAuth 2.0.`);
    } else if (initialError) {
      toast.error(initialError);
    }
  }, [initialConnected, initialError, manifest.name]);

  const connection = connectionState({
    authType: manifest.authType,
    configuredFields: state.configuredFields,
    credentials: manifest.credentials,
    enabled: state.enabled,
    oauthError: oauthBannerError,
    oauthStatus: oauthState,
  });

  const runAction = async (
    action: () => Promise<Response>,
    onSuccess: () => void,
    successMessage: string
  ) => {
    setIsBusy(true);
    try {
      const response = await action();
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(
          extractApiErrorMessage(payload) || "Action impossible."
        );
      }
      onSuccess();
      toast.success(successMessage);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Une erreur est survenue."
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleInstall = () => {
    runAction(
      () =>
        fetch("/api/mcp/templates/install", {
          body: JSON.stringify({ templateId: manifest.id }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }),
      () => {
        void fetch("/api/mcp", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              data: {
                servers?: Array<{ id: string; templateId?: string | null }>;
              } | null
            ) => {
              const match = data?.servers?.find(
                (s) => s.templateId === manifest.id
              );
              if (match) {
                setServerId(match.id);
              }
            }
          )
          .catch(() => {});
        setState((s) => ({ ...s, installed: true }));
      },
      `« ${manifest.name} » installé.`
    );
  };

  const handleToggle = () => {
    if (!state.installed) {
      return;
    }
    runAction(
      () =>
        fetch(`/api/mcp/${serverId}`, {
          body: JSON.stringify({ toggleEnabled: true }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      () => setState((s) => ({ ...s, enabled: !s.enabled })),
      state.enabled ? "Serveur désactivé." : "Serveur activé."
    );
  };

  const handleSaveSecrets = () => {
    const entries = Object.entries(secretDrafts).filter(([, v]) => v.trim());
    if (entries.length === 0) {
      toast.error("Saisissez au moins une valeur avant d'enregistrer.");
      return;
    }
    runAction(
      () =>
        fetch(`/api/mcp/${serverId}`, {
          body: JSON.stringify({
            encryptedSecrets: Object.fromEntries(entries),
          }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      () => {
        setSecretDrafts({});
        setState((s) => ({
          ...s,
          configuredFields: [
            ...new Set([...s.configuredFields, ...entries.map(([k]) => k)]),
          ],
        }));
      },
      "Secret enregistré (chiffré côté serveur)."
    );
  };

  const handleDelete = () => {
    runAction(
      () => fetch(`/api/mcp/${serverId}`, { method: "DELETE" }),
      () =>
        setState({ configuredFields: [], enabled: false, installed: false }),
      `« ${manifest.name} » déconnecté.`
    );
  };

  const handleConnectOAuth = () => {
    const returnTo = encodeURIComponent(`/tools/mcp/${manifest.id}`);
    window.location.assign(
      `/api/mcp/templates/${manifest.id}/oauth/connect?returnTo=${returnTo}`
    );
  };

  const handleRevokeOAuth = () => {
    if (!serverId) {
      return;
    }
    runAction(
      () => fetch(`/api/mcp/${serverId}/oauth/revoke`, { method: "POST" }),
      () => {
        setOAuthBannerError(null);
        setOAuthState({
          connected: false,
          expiresAt: null,
          hasRefreshToken: false,
          lastError: null,
          scopes: [],
          status: "not_connected",
        });
        setState((s) => ({
          ...s,
          configuredFields: [],
          enabled: false,
        }));
      },
      `Autorisation OAuth de « ${manifest.name} » révoquée.`
    );
  };

  const handleSync = () => {
    if (!state.installed || !serverId) {
      return;
    }
    runAction(
      () =>
        fetch(`/api/mcp/${serverId}`, {
          body: JSON.stringify({ refreshTools: true }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      () => {},
      "Outils synchronisés."
    );
  };

  const tierLabel =
    manifest.minTier === "free"
      ? "Tous les forfaits"
      : `Forfait ${manifest.minTier} minimum`;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      {/* En-tête : identité + retour */}
      <div className="flex items-start justify-between gap-4">
        <PageBackButton fallbackHref="/tools?tab=plugins" label="Retour" />
      </div>
      <header className="flex items-start gap-4">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border/50 bg-card p-2.5 shadow-sm">
          <McpTemplateLogo
            className="size-full object-contain dark:invert"
            manifest={manifest}
          />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-bold text-foreground">{manifest.name}</h1>
          <p className="text-sm text-muted-foreground">
            {manifest.description}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            {(() => {
              const availability = getMcpTemplateAvailability(manifest);
              return (
                <>
                  <span className="rounded-full bg-muted px-2 py-0.5">
                    {getMcpCategoryLabel(manifest.category)}
                  </span>
                  <span className="rounded-full bg-muted px-2 py-0.5">
                    {availability.transportLabel}
                    {manifest.authType === "none"
                      ? " · sans auth"
                      : ` · auth ${manifest.authType}`}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 font-medium",
                      availability.badgeTone === "success"
                        ? "border-success/30 bg-success/10 text-success"
                        : availability.badgeTone === "destructive"
                          ? "border-destructive/30 bg-destructive/10 text-destructive"
                          : "border-warning/30 bg-warning/10 text-warning"
                    )}
                  >
                    {availability.badgeLabel}
                  </span>
                </>
              );
            })()}
            <span className="rounded-full bg-muted px-2 py-0.5">
              {tierLabel}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5">
              {manifest.readOnly ? "Lecture seule" : "Lecture / écriture"}
            </span>
            <span className="rounded-full bg-muted px-2 py-0.5">
              Fournisseur : {manifest.author}
            </span>
          </div>
        </div>
      </header>

      {/* État de connexion */}
      <section
        className={cn(
          "flex items-center gap-3 rounded-2xl border p-4",
          connection.state === "connected"
            ? "border-success/30 bg-success/[0.04]"
            : connection.state === "error" || installError
              ? "border-destructive/30 bg-destructive/[0.04]"
              : "border-border/60 bg-card"
        )}
      >
        {installError ? (
          <AlertTriangleIcon className="size-5 shrink-0 text-destructive" />
        ) : connection.state === "connected" ? (
          <CheckCircle2Icon className="size-5 shrink-0 text-success" />
        ) : (
          <CircleSlashIcon className="size-5 shrink-0 text-muted-foreground" />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold text-foreground">
            État : {installError ? "Indisponible" : connection.label}
          </span>
          <span className="text-xs text-muted-foreground">
            {oauthBannerError && !oauthState?.connected
              ? oauthBannerError
              : isInteractiveOAuth
                ? oauthState?.connected
                  ? `Connecté via OAuth 2.0${state.enabled ? " et actif" : " (désactivé)"}${
                      oauthState.scopes.length > 0
                        ? ` — scopes : ${oauthState.scopes.join(", ")}`
                        : ""
                    }${
                      oauthState.expiresAt
                        ? ` — expire le ${new Date(oauthState.expiresAt).toLocaleString("fr-FR")}`
                        : ""
                    }.`
                  : state.installed
                    ? "Serveur enregistré, en attente d'autorisation OAuth 2.0."
                    : "Prêt pour une connexion OAuth 2.0 en 1 clic (sans saisie de CLIENT_ID)."
                : state.installed
                  ? `Serveur installé${state.enabled ? " et activé" : " (désactivé)"} — ${state.configuredFields.length} champ(s) secret(s) renseigné(s).`
                  : (installError ??
                    "Ce serveur n'est pas encore installé sur votre compte.")}
          </span>
        </div>
        {locked ? (
          <span className="flex items-center gap-1 rounded-full bg-warning/10 px-2.5 py-1 text-[11px] font-semibold text-warning">
            <LockIcon className="size-3" />
            {tierLabel}
          </span>
        ) : null}
      </section>

      {/* Actions principales */}
      <div className="flex flex-wrap items-center gap-2">
        {locked ? null : isInteractiveOAuth ? (
          <>
            <Button disabled={isBusy} onClick={handleConnectOAuth}>
              {isBusy ? (
                <Loader2Icon className="size-4 animate-spin" />
              ) : (
                <ZapIcon className="size-4" />
              )}
              {oauthState?.connected
                ? "Reconnecter OAuth"
                : "Connecter avec OAuth 2.0"}
            </Button>
            {state.installed && serverId && oauthState?.connected ? (
              <>
                <Button
                  disabled={isBusy}
                  onClick={handleToggle}
                  variant="outline"
                >
                  <ZapIcon className="size-4" />
                  {state.enabled ? "Désactiver" : "Activer"}
                </Button>
                <Button
                  disabled={isBusy}
                  onClick={handleSync}
                  variant="outline"
                >
                  <RefreshCwIcon className="size-4" />
                  Synchroniser les outils
                </Button>
                <Button
                  disabled={isBusy}
                  onClick={handleRevokeOAuth}
                  variant="outline"
                >
                  <ShieldCheckIcon className="size-4" />
                  Révoquer l'accès OAuth
                </Button>
              </>
            ) : null}
            {state.installed && serverId ? (
              <Button
                disabled={isBusy}
                onClick={() => setConfirmDelete(true)}
                variant="destructive"
              >
                <Trash2Icon className="size-4" />
                Déconnecter
              </Button>
            ) : null}
          </>
        ) : state.installed ? (
          <>
            <Button disabled={isBusy} onClick={handleToggle} variant="outline">
              {isBusy ? (
                <Loader2Icon className="size-4 animate-spin" />
              ) : (
                <ZapIcon className="size-4" />
              )}
              {state.enabled ? "Désactiver" : "Activer"}
            </Button>
            <Button disabled={isBusy} onClick={handleSync} variant="outline">
              <RefreshCwIcon className="size-4" />
              Synchroniser les outils
            </Button>
            <Button
              disabled={isBusy}
              onClick={() => setConfirmDelete(true)}
              variant="destructive"
            >
              <Trash2Icon className="size-4" />
              Déconnecter
            </Button>
          </>
        ) : (
          (() => {
            const availability = getMcpTemplateAvailability(manifest);
            const blockedReason = installError ?? availability.reason;
            return (
              <Button
                disabled={isBusy || Boolean(blockedReason)}
                onClick={handleInstall}
                title={blockedReason ?? undefined}
              >
                {isBusy ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : blockedReason ? (
                  <LockIcon className="size-4" />
                ) : (
                  <ZapIcon className="size-4" />
                )}
                {blockedReason
                  ? `Indisponible (${availability.badgeLabel})`
                  : "Connecter ce serveur"}
              </Button>
            );
          })()
        )}
        <a
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          href={manifest.docsUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          <ExternalLinkIcon className="size-3" />
          Documentation officielle
        </a>
      </div>

      {/* Champ sécurisé par credential : saisie → chiffrement serveur */}
      {manifest.credentials.length > 0 && !locked ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning/[0.04] p-4">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <KeyIcon className="size-4 text-warning" />
            Authentification
          </h2>
          {manifest.credentials.map((credential) => {
            const isConfigured = state.configuredFields.includes(
              credential.key
            );
            return (
              <div className="flex flex-col gap-1.5" key={credential.key}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    {credential.label}
                    {credential.required ? (
                      <span className="ml-1.5 text-[10px] font-semibold text-warning">
                        requis
                      </span>
                    ) : null}
                  </span>
                  {isConfigured ? (
                    <span className="flex items-center gap-1 text-[11px] font-medium text-success">
                      <ShieldCheckIcon className="size-3" />
                      Renseigné (masqué)
                    </span>
                  ) : null}
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                  {credential.instructions}
                </p>
                <a
                  className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  href={credential.docsUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <ExternalLinkIcon className="size-3" />
                  Obtenir ce token
                </a>
                <div className="flex items-center gap-2">
                  <input
                    autoComplete="off"
                    className="h-9 flex-1 rounded-xl border border-border/60 bg-background px-3 font-mono text-xs text-foreground outline-none focus:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/40"
                    onChange={(event) =>
                      setSecretDrafts((d) => ({
                        ...d,
                        [credential.key]: event.target.value,
                      }))
                    }
                    placeholder={
                      isConfigured
                        ? "•••••••••••• (laisser vide pour conserver)"
                        : "Collez la valeur ici"
                    }
                    spellCheck={false}
                    type="password"
                    value={secretDrafts[credential.key] ?? ""}
                  />
                </div>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <ShieldCheckIcon className="size-3 text-success" />
              Chiffré AES-256-GCM côté serveur. Jamais affiché, journalisé ni
              renvoyé au modèle.
            </p>
            <Button
              className="h-8 text-xs"
              disabled={isBusy}
              onClick={handleSaveSecrets}
              size="sm"
            >
              {isBusy ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : null}
              Enregistrer
            </Button>
          </div>
        </section>
      ) : null}

      {/* Mode d'emploi */}
      <section className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-4">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <BookOpenIcon className="size-4 text-primary" />
          Configuration pas à pas
        </h2>
        <ol className="flex list-decimal flex-col gap-1 pl-4">
          {manifest.setupInstructions.map((step) => (
            <li
              className="text-[12.5px] leading-relaxed text-muted-foreground"
              key={step}
            >
              {step}
            </li>
          ))}
        </ol>
      </section>

      {/* Permissions et risques */}
      <section className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">
          Permissions et risques
        </h2>
        <ul className="flex flex-col gap-1 text-[12.5px] text-muted-foreground">
          <li>
            Niveau d'approbation par défaut :{" "}
            <strong className="text-foreground">
              {manifest.requireApproval === "always_allow"
                ? "exécution automatique (lecture seule)"
                : manifest.requireApproval === "write_only"
                  ? "approbation des écritures uniquement"
                  : "approbation à chaque exécution"}
            </strong>
          </li>
          <li>
            {manifest.readOnly
              ? "Ce serveur n'expose que des opérations de lecture."
              : "Ce serveur peut modifier des données côté fournisseur."}
          </li>
          <li>
            Transport {manifest.transport.toUpperCase()}
            {manifest.url
              ? " vers un point de terminaison distant"
              : " via un process local"}{" "}
            — les appels partent du serveur mAI, jamais du navigateur.
          </li>
        </ul>
      </section>

      {/* Confirmation de suppression */}
      <Dialog
        onOpenChange={(open) => !open && setConfirmDelete(false)}
        open={confirmDelete}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Déconnecter « {manifest.name} » ?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Les secrets enregistrés pour ce serveur seront supprimés.
            L'historique des exécutions est conservé.
          </p>
          <DialogFooter className="gap-2">
            <Button onClick={() => setConfirmDelete(false)} variant="outline">
              Annuler
            </Button>
            <Button
              disabled={isBusy}
              onClick={() => {
                setConfirmDelete(false);
                handleDelete();
              }}
              variant="destructive"
            >
              {isBusy ? <Loader2Icon className="size-4 animate-spin" /> : null}
              Déconnecter
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
