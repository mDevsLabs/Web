"use client";

import { UserPluginAccountsPanel } from "@/components/plugins/user-plugin-accounts-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import { userPluginFieldClass as fieldClass } from "./user-plugin-form-helpers";

/**
 * Sections de configuration technique (HTTP, MCP, OAuth 2.0) du formulaire de plugin utilisateur.
 */
export function UserPluginHttpSection({
  authType,
  headerName,
  hosts,
  onChangeAuthType,
  onChangeHeaderName,
  onChangeHosts,
  onChangeRateLimit,
  onChangeTimeoutMs,
  onChangeUrl,
  rateLimit,
  timeoutMs,
  url,
}: {
  authType: "none" | "bearer" | "custom_headers";
  headerName: string;
  hosts: string;
  onChangeAuthType: (value: "none" | "bearer" | "custom_headers") => void;
  onChangeHeaderName: (value: string) => void;
  onChangeHosts: (value: string) => void;
  onChangeRateLimit: (value: string) => void;
  onChangeTimeoutMs: (value: string) => void;
  onChangeUrl: (value: string) => void;
  rateLimit: string;
  timeoutMs: string;
  url: string;
}) {
  return (
    <div className="surface-card flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-foreground">
        Connexion au service web
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          URL HTTPS de base (optionnel)
          <Input
            className={fieldClass}
            onChange={(event) => onChangeUrl(event.target.value)}
            placeholder="https://api.exemple.com"
            type="url"
            value={url}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Authentification
          <select
            className={fieldClass}
            onChange={(event) =>
              onChangeAuthType(
                event.target.value === "bearer" ||
                  event.target.value === "custom_headers"
                  ? event.target.value
                  : "none"
              )
            }
            value={authType}
          >
            <option value="none">Aucune (service public)</option>
            <option value="bearer">Jeton personnel (installateur)</option>
            <option value="custom_headers">En-tête personnalisé</option>
          </select>
        </label>
      </div>
      {authType === "custom_headers" ? (
        <label className="flex flex-col gap-1 text-sm">
          Nom de l&apos;en-tête attendu
          <Input
            className={fieldClass}
            onChange={(event) => onChangeHeaderName(event.target.value)}
            placeholder="X-Api-Key"
            value={headerName}
          />
        </label>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        Hôtes autorisés (séparés par des virgules, auto-déduit si vide)
        <Input
          className={fieldClass}
          onChange={(event) => onChangeHosts(event.target.value)}
          placeholder="api.exemple.com"
          value={hosts}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Délai max (ms, ≤ 30 000)
          <Input
            className={fieldClass}
            max={30_000}
            min={1000}
            onChange={(event) => onChangeTimeoutMs(event.target.value)}
            type="number"
            value={timeoutMs}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Plafond / min (≤ 60)
          <Input
            className={fieldClass}
            max={60}
            min={1}
            onChange={(event) => onChangeRateLimit(event.target.value)}
            type="number"
            value={rateLimit}
          />
        </label>
      </div>
    </div>
  );
}

export function UserPluginMcpSection({
  authType,
  headerName,
  headerValue,
  initial,
  legacyTransport,
  onChangeAuthType,
  onChangeHeaderName,
  onChangeHeaderValue,
  onChangeRateLimit,
  onChangeRequireApproval,
  onChangeTimeoutMs,
  onChangeToken,
  onChangeTransport,
  onChangeUrl,
  rateLimit,
  requireApproval,
  timeoutMs,
  token,
  transport,
  url,
}: {
  authType: "none" | "bearer" | "custom_headers";
  headerName: string;
  headerValue: string;
  initial?: UserPluginView | null;
  legacyTransport: boolean;
  onChangeAuthType: (value: "none" | "bearer" | "custom_headers") => void;
  onChangeHeaderName: (value: string) => void;
  onChangeHeaderValue: (value: string) => void;
  onChangeRateLimit: (value: string) => void;
  onChangeRequireApproval: (value: string) => void;
  onChangeTimeoutMs: (value: string) => void;
  onChangeToken: (value: string) => void;
  onChangeTransport: (value: "http" | "sse") => void;
  onChangeUrl: (value: string) => void;
  rateLimit: string;
  requireApproval: string;
  timeoutMs: string;
  token: string;
  transport: "http" | "sse";
  url: string;
}) {
  if (legacyTransport) {
    return (
      <p className="surface-muted text-sm">
        Ce plugin historique utilise le transport {initial?.transport}. Le nom,
        l&apos;icône, la version et l&apos;activation restent modifiables.
      </p>
    );
  }
  return (
    <div className="surface-card flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-foreground">
        Configuration Serveur MCP
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Transport
          <select
            className={fieldClass}
            onChange={(event) =>
              onChangeTransport(event.target.value === "sse" ? "sse" : "http")
            }
            value={transport}
          >
            <option value="http">HTTP</option>
            <option value="sse">SSE</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Authentification
          <select
            className={fieldClass}
            onChange={(event) =>
              onChangeAuthType(
                event.target.value === "none" ||
                  event.target.value === "custom_headers"
                  ? event.target.value
                  : "bearer"
              )
            }
            value={authType}
          >
            <option value="none">Aucune</option>
            <option value="bearer">Jeton bearer</option>
            <option value="custom_headers">En-têtes</option>
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        URL HTTPS
        <Input
          className={fieldClass}
          onChange={(event) => onChangeUrl(event.target.value)}
          placeholder="https://mcp.exemple.com/sse"
          value={url}
        />
      </label>
      {authType === "bearer" ? (
        <label className="flex flex-col gap-1 text-sm">
          Jeton (reste strictement privé)
          <Input
            className={fieldClass}
            onChange={(event) => onChangeToken(event.target.value)}
            placeholder={
              initial?.hasSecret ? "Laisser vide pour conserver" : ""
            }
            type="password"
            value={token}
          />
        </label>
      ) : null}
      {authType === "custom_headers" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Nom d&apos;en-tête
            <Input
              className={fieldClass}
              onChange={(event) => onChangeHeaderName(event.target.value)}
              value={headerName}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Valeur (reste strictement privée)
            <Input
              className={fieldClass}
              onChange={(event) => onChangeHeaderValue(event.target.value)}
              type="password"
              value={headerValue}
            />
          </label>
        </div>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        Approbation
        <select
          className={fieldClass}
          onChange={(event) => onChangeRequireApproval(event.target.value)}
          value={requireApproval}
        >
          <option value="write_only">Écritures seulement</option>
          <option value="ask_permission">Toujours demander</option>
          <option value="always_allow">Toujours autoriser</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Délai (ms, ≤ 30 000)
          <Input
            className={fieldClass}
            max={30_000}
            min={1000}
            onChange={(event) => onChangeTimeoutMs(event.target.value)}
            type="number"
            value={timeoutMs}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Plafond / min (≤ 60)
          <Input
            className={fieldClass}
            max={60}
            min={1}
            onChange={(event) => onChangeRateLimit(event.target.value)}
            type="number"
            value={rateLimit}
          />
        </label>
      </div>
    </div>
  );
}

export function UserPluginOauthSection({
  apiBaseUrl,
  authorizeUrl,
  clientId,
  clientSecret,
  hosts,
  initial,
  onChangeApiBaseUrl,
  onChangeAuthorizeUrl,
  onChangeClientId,
  onChangeClientSecret,
  onChangeHosts,
  onChangePkceEnabled,
  onChangeScopes,
  onChangeTokenUrl,
  pkceEnabled,
  scopes,
  tokenUrl,
}: {
  apiBaseUrl: string;
  authorizeUrl: string;
  clientId: string;
  clientSecret: string;
  hosts: string;
  initial?: UserPluginView | null;
  onChangeApiBaseUrl: (value: string) => void;
  onChangeAuthorizeUrl: (value: string) => void;
  onChangeClientId: (value: string) => void;
  onChangeClientSecret: (value: string) => void;
  onChangeHosts: (value: string) => void;
  onChangePkceEnabled: (value: boolean) => void;
  onChangeScopes: (value: string) => void;
  onChangeTokenUrl: (value: string) => void;
  pkceEnabled: boolean;
  scopes: string;
  tokenUrl: string;
}) {
  return (
    <div className="surface-card flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-foreground">
        Configuration OAuth 2.0
      </h2>
      <label className="flex flex-col gap-1 text-sm">
        URL d&apos;autorisation
        <Input
          className={fieldClass}
          onChange={(event) => onChangeAuthorizeUrl(event.target.value)}
          value={authorizeUrl}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        URL de jeton
        <Input
          className={fieldClass}
          onChange={(event) => onChangeTokenUrl(event.target.value)}
          value={tokenUrl}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        URL d&apos;API
        <Input
          className={fieldClass}
          onChange={(event) => onChangeApiBaseUrl(event.target.value)}
          value={apiBaseUrl}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Identifiant client
        <Input
          className={fieldClass}
          onChange={(event) => onChangeClientId(event.target.value)}
          value={clientId}
        />
      </label>
      <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 p-3 text-sm">
        <input
          checked={pkceEnabled}
          className="mt-1 accent-foreground"
          onChange={(event) => onChangePkceEnabled(event.target.checked)}
          type="checkbox"
        />
        <span>
          <span className="block font-medium">Activer OAuth2 PKCE (S256)</span>
          <span className="block text-xs text-muted-foreground">
            Recommandé pour les clients publics sans secret client.
          </span>
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {pkceEnabled
          ? "Secret client (optionnel avec PKCE, reste strictement privé)"
          : "Secret client (reste strictement privé)"}
        <Input
          className={fieldClass}
          onChange={(event) => onChangeClientSecret(event.target.value)}
          placeholder={
            initial?.hasSecret
              ? "Laisser vide pour conserver"
              : pkceEnabled
                ? "Optionnel en mode PKCE"
                : ""
          }
          type="password"
          value={clientSecret}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Portées
        <Input
          className={fieldClass}
          onChange={(event) => onChangeScopes(event.target.value)}
          value={scopes}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Hôtes autorisés, séparés par des virgules
        <Input
          className={fieldClass}
          onChange={(event) => onChangeHosts(event.target.value)}
          value={hosts}
        />
      </label>
      {initial?.kind === "oauth" ? (
        <UserPluginAccountsPanel
          pkceEnabled={pkceEnabled}
          pluginId={initial.id}
          pluginName={initial.name}
        />
      ) : null}
      {initial?.connected ? (
        <p className="text-sm text-success">
          Connecté
          {initial.connectedAccount ? ` — ${initial.connectedAccount}` : ""}.
        </p>
      ) : null}
      {initial ? (
        <Button
          className="h-11 sm:h-9"
          onClick={() => {
            const suffix = pkceEnabled ? "?pkce=1" : "";
            window.location.href = `/api/user-plugins/${initial.id}/connect${suffix}`;
          }}
          type="button"
          variant="outline"
        >
          Connecter{pkceEnabled ? " (PKCE)" : ""}
        </Button>
      ) : null}
    </div>
  );
}
