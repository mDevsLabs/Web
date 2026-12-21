"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageBackButton } from "@/components/chat/page-back-button";
import { UserPluginAccountsPanel } from "@/components/plugins/user-plugin-accounts-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AgentMode } from "@/lib/agent/channel";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import type { AppManifest, AppUiConfig } from "@/lib/tools-platform/manifest";
import type { AppPermission } from "@/lib/tools-platform/permissions";
import {
  type CommunityAppInitial,
  type DraftHttpTool,
  HttpToolsEditor,
  PluginCommunitySection,
  PluginUiEditor,
  toAppToolDeclarations,
} from "./plugin-designer-sections";
import { UserPluginFormActions } from "./user-plugin-form-actions";
import {
  userPluginFieldClass as fieldClass,
  iconRefFromValue,
  initialDraftTools,
  initialIconString,
  type PluginKind,
  slugFromName,
} from "./user-plugin-form-helpers";
import { PluginIdentitySection } from "./user-plugin-identity-section";

export function UserPluginForm({
  initial,
  initialCommunityApp,
}: {
  initial?: UserPluginView | null;
  initialCommunityApp?: CommunityAppInitial | null;
}) {
  const router = useRouter();
  const isCommunityOnly = Boolean(!initial && initialCommunityApp);
  const editing = Boolean(initial || initialCommunityApp);

  const initialKind: PluginKind = initial
    ? initial.kind
    : initialCommunityApp
      ? "http"
      : "http";

  const [kind, setKind] = useState<PluginKind>(initialKind);
  const [name, setName] = useState(
    initial?.name ?? initialCommunityApp?.name ?? ""
  );
  const [description, setDescription] = useState(
    initial?.description ?? initialCommunityApp?.description ?? ""
  );
  const [icon, setIcon] = useState(
    initialIconString(initial, initialCommunityApp)
  );
  const [version, setVersion] = useState(
    initial?.version ?? initialCommunityApp?.latestVersion ?? "1.0.0"
  );
  const [category, setCategory] = useState(
    initialCommunityApp?.category ?? "outils"
  );
  const [tagsText, setTagsText] = useState(
    (initialCommunityApp?.manifest?.tags ?? []).join(", ")
  );
  const [supportedModes, setSupportedModes] = useState<AgentMode[]>(
    initialCommunityApp?.manifest?.supportedModes ?? ["chat", "agent", "plan"]
  );
  const [permissions, setPermissions] = useState<AppPermission[]>(
    initialCommunityApp?.manifest?.permissions ?? ["read", "network"]
  );

  // MCP / HTTP communs
  const [transport, setTransport] = useState<"http" | "sse">(
    initial?.transport === "sse" ? "sse" : "http"
  );
  const [url, setUrl] = useState(
    initial?.url ?? initialCommunityApp?.manifest?.auth.apiBaseUrl ?? ""
  );
  const [authType, setAuthType] = useState<
    "none" | "bearer" | "custom_headers"
  >(() => {
    if (
      initial?.authType === "none" ||
      initial?.authType === "custom_headers"
    ) {
      return initial.authType;
    }
    if (initial?.authType === "bearer") return "bearer";
    const manifestAuth = initialCommunityApp?.manifest?.auth.kind;
    if (manifestAuth === "none") return "none";
    if (manifestAuth === "custom_headers") return "custom_headers";
    return initialCommunityApp ? "none" : "bearer";
  });
  const [token, setToken] = useState("");
  const [headerName, setHeaderName] = useState(
    initialCommunityApp?.manifest?.auth.headerName ?? ""
  );
  const [headerValue, setHeaderValue] = useState("");
  const [requireApproval, setRequireApproval] = useState(
    initial?.requireApproval ?? "write_only"
  );
  const [timeoutMs, setTimeoutMs] = useState(
    String(
      initial?.timeoutMs ??
        initialCommunityApp?.manifest?.network.maxTimeoutMs ??
        15_000
    )
  );
  const [rateLimit, setRateLimit] = useState(
    String(
      initial?.rateLimitPerMin ??
        initialCommunityApp?.manifest?.network.rateLimitPerMin ??
        60
    )
  );

  // OAuth
  const [authorizeUrl, setAuthorizeUrl] = useState(initial?.authorizeUrl ?? "");
  const [tokenUrl, setTokenUrl] = useState(initial?.tokenUrl ?? "");
  const [clientId, setClientId] = useState(initial?.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [pkceEnabled, setPkceEnabled] = useState(
    Boolean(initial?.kind === "oauth" && !initial.hasSecret)
  );
  const [scopes, setScopes] = useState(initial?.scopes ?? "");
  const [apiBaseUrl, setApiBaseUrl] = useState(initial?.apiBaseUrl ?? "");
  const [hosts, setHosts] = useState(
    (initial?.hosts ?? initialCommunityApp?.manifest?.network.hosts ?? []).join(
      ", "
    )
  );
  const [enabled, setEnabled] = useState(initial?.isEnabled ?? true);

  // Actions HTTP (pour type "http")
  const [httpTools, setHttpTools] = useState<DraftHttpTool[]>(() =>
    initialDraftTools(initialCommunityApp)
  );

  // UI optionnelle (pour tous les types publiables)
  const initialUi = initialCommunityApp?.manifest?.ui;
  const [uiMode, setUiMode] = useState<AppUiConfig["mode"]>(
    initialUi?.mode ?? "none"
  );
  const [declarativeTitle, setDeclarativeTitle] = useState(
    initialUi?.mode === "declarative" ? initialUi.title : ""
  );
  const [submitLabel, setSubmitLabel] = useState(
    initialUi?.mode === "declarative" ? initialUi.submitLabel : "Exécuter"
  );
  const [targetToolId, setTargetToolId] = useState(
    initialUi?.mode === "declarative" ? (initialUi.actionToolId ?? "") : ""
  );
  const [iframeUrl, setIframeUrl] = useState(
    initialUi?.mode === "iframe" ? initialUi.entryUrl : ""
  );
  const [iframeHeight, setIframeHeight] = useState(
    initialUi?.mode === "iframe" ? String(initialUi.heightPx) : "520"
  );
  const [allowToolCalls, setAllowToolCalls] = useState(
    initialUi?.mode === "iframe" ? initialUi.allowToolCalls : false
  );

  // Communauté & publication
  const [visibility, setVisibility] = useState<
    "private" | "unlisted" | "public"
  >(initialCommunityApp?.visibility ?? "private");
  const [slug, setSlug] = useState(initialCommunityApp?.slug ?? "");
  const [changelog, setChangelog] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);

  const legacyTransport = Boolean(
    initial?.transport && !["http", "sse"].includes(initial.transport)
  );
  const oauthNotConnected =
    initial?.kind === "oauth" && initial.connected === false;

  const parsedTags = useMemo(
    () =>
      tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12),
    [tagsText]
  );

  const parsedHosts = useMemo(() => {
    const list = hosts
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
    if (
      list.length === 0 &&
      kind === "http" &&
      url.trim().startsWith("https://")
    ) {
      try {
        return [new URL(url.trim()).host.toLowerCase()];
      } catch {
        return [];
      }
    }
    return list.slice(0, 5);
  }, [hosts, kind, url]);

  function buildUiConfig(): AppUiConfig {
    if (uiMode === "declarative" && declarativeTitle.trim()) {
      return {
        ...(targetToolId.trim() ? { actionToolId: targetToolId.trim() } : {}),
        fields: [],
        mode: "declarative",
        submitLabel: submitLabel.trim() || "Exécuter",
        title: declarativeTitle.trim(),
      };
    }
    if (uiMode === "iframe" && iframeUrl.trim()) {
      return {
        allowToolCalls,
        entryUrl: iframeUrl.trim(),
        heightPx: Math.min(Math.max(Number(iframeHeight) || 520, 200), 1200),
        mode: "iframe",
      };
    }
    return { mode: "none" };
  }

  function buildHttpManifest(existingId?: string): AppManifest {
    const normalizedSlug = (slug.trim() || slugFromName(name) || "plugin-http")
      .toLowerCase()
      .replaceAll(/[^a-z0-9-]+/g, "-")
      .replaceAll(/^-+|-+$/g, "");
    const safeSlug =
      normalizedSlug.length >= 3 ? normalizedSlug : `plugin-${Date.now()}`;
    const trimmedBase = url.trim();
    const uiConfig = buildUiConfig();
    const tools = trimmedBase
      ? toAppToolDeclarations(httpTools, permissions)
      : [];

    return {
      auth: {
        ...(trimmedBase ? { apiBaseUrl: trimmedBase } : {}),
        ...(authType === "custom_headers" && headerName.trim()
          ? { headerName: headerName.trim() }
          : {}),
        kind:
          authType === "bearer"
            ? "personal_token"
            : authType === "custom_headers"
              ? "custom_headers"
              : "none",
        scopes: [],
      },
      author: "Communauté mAI",
      category,
      description:
        description.trim() || `Plugin HTTP ${name.trim() || "personnalisé"}.`,
      environments: ["cloud", "local"],
      icon: iconRefFromValue(icon),
      id: existingId ? `community:${existingId}` : `community:${safeSlug}`,
      kind: "community",
      manifestVersion: "1.0.0",
      minTier: "free",
      name: name.trim(),
      network: {
        hosts: parsedHosts,
        maxTimeoutMs: Math.min(
          Math.max(Number(timeoutMs) || 15_000, 1000),
          30_000
        ),
        rateLimitPerMin: Math.min(Math.max(Number(rateLimit) || 60, 1), 60),
      },
      permissions: permissions.length > 0 ? permissions : ["read"],
      settingsSchema: [],
      slug: safeSlug,
      supportedModes:
        supportedModes.length > 0 ? supportedModes : ["chat", "agent", "plan"],
      tags: parsedTags.length > 0 ? parsedTags : ["http"],
      tools,
      ui: uiConfig,
      version: version.trim() || "1.0.0",
    };
  }

  function toggleMode(mode: AgentMode) {
    setSupportedModes((prev) => {
      if (prev.includes(mode)) {
        return prev.length > 1 ? prev.filter((m) => m !== mode) : prev;
      }
      return [...prev, mode];
    });
  }

  async function saveHttpPlugin() {
    const manifest = buildHttpManifest(initialCommunityApp?.appId);
    if (isCommunityOnly && initialCommunityApp) {
      const patchRes = await fetch(`/api/apps/${initialCommunityApp.appId}`, {
        body: JSON.stringify({
          changelog: changelog.trim() || `Version ${manifest.version}`,
          manifest,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const patchPayload = (await patchRes.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!patchRes.ok) {
        throw new Error(patchPayload?.message || "Mise à jour impossible.");
      }
      if (visibility !== initialCommunityApp.visibility) {
        const pubRes = await fetch(
          `/api/apps/${initialCommunityApp.appId}/publish`,
          {
            body: JSON.stringify({ visibility }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        if (!pubRes.ok) {
          throw new Error("Impossible de mettre à jour la publication.");
        }
      }
      toast.success("Plugin mis à jour.");
      router.refresh();
      return;
    }

    const createRes = await fetch("/api/apps", {
      body: JSON.stringify({
        changelog: changelog.trim() || "Version initiale.",
        manifest,
        visibility,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const createPayload = (await createRes.json().catch(() => null)) as {
      app?: { id: string };
      message?: string;
    } | null;
    if (!createRes.ok || !createPayload?.app) {
      throw new Error(createPayload?.message || "Création impossible.");
    }
    toast.success(
      visibility === "public"
        ? "Plugin créé et soumis à la revue communautaire."
        : "Plugin créé."
    );
    router.push(`/tools/plugins/custom/app-${createPayload.app.id}`);
    router.refresh();
  }

  async function saveUserPlugin() {
    const shared = {
      description,
      icon,
      name,
      version,
    };
    const body = initial
      ? {
          ...shared,
          isEnabled: enabled,
          ...(initial.kind === "mcp" && !legacyTransport
            ? {
                authType,
                rateLimitPerMin: Number(rateLimit),
                requireApproval,
                timeoutMs: Number(timeoutMs),
                transport,
                url,
                ...(token ? { token } : {}),
                ...(headerName && headerValue
                  ? { headers: [{ name: headerName, value: headerValue }] }
                  : {}),
              }
            : {}),
          ...(initial.kind === "oauth"
            ? {
                apiBaseUrl,
                authorizeUrl,
                clientId,
                hosts: parsedHosts,
                scopes,
                tokenUrl,
                ...(clientSecret ? { clientSecret } : {}),
              }
            : {}),
        }
      : kind === "mcp"
        ? {
            ...shared,
            authType,
            headers:
              authType === "custom_headers" && headerName && headerValue
                ? [{ name: headerName, value: headerValue }]
                : undefined,
            kind: "mcp" as const,
            rateLimitPerMin: Number(rateLimit),
            requireApproval,
            timeoutMs: Number(timeoutMs),
            token: token || undefined,
            transport,
            url,
          }
        : {
            ...shared,
            apiBaseUrl,
            authorizeUrl,
            clientId,
            clientSecret: clientSecret.trim() || undefined,
            hosts: parsedHosts,
            kind: "oauth" as const,
            pkceEnabled,
            scopes,
            tokenUrl,
          };

    const response = await fetch(
      initial ? `/api/user-plugins/${initial.id}` : "/api/user-plugins",
      {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: initial ? "PATCH" : "POST",
      }
    );
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
      plugin?: UserPluginView;
    } | null;
    if (!response.ok || !payload?.plugin) {
      throw new Error(payload?.message || "Enregistrement impossible.");
    }

    const shouldSyncCommunity =
      visibility !== "private" || Boolean(initialCommunityApp);
    if (shouldSyncCommunity) {
      const pubRes = await fetch(
        `/api/user-plugins/${payload.plugin.id}/publish`,
        {
          body: JSON.stringify({
            category,
            changelog: changelog.trim() || undefined,
            permissions,
            slug: slug.trim() || undefined,
            supportedModes,
            tags: parsedTags,
            ui: buildUiConfig(),
            visibility,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      if (!pubRes.ok) {
        const pubErr = (await pubRes.json().catch(() => null)) as {
          message?: string;
        } | null;
        throw new Error(
          pubErr?.message ||
            "Plugin enregistré, mais la publication communautaire a échoué."
        );
      }
    }

    toast.success(
      visibility === "public"
        ? "Plugin enregistré et soumis à la revue communautaire."
        : initial
          ? "Plugin mis à jour."
          : "Plugin créé."
    );
    router.push(`/tools/plugins/custom/${payload.plugin.id}`);
    router.refresh();
  }

  async function save() {
    if (!name.trim()) {
      toast.error("Nom du plugin requis.");
      return;
    }
    setSaving(true);
    try {
      if (kind === "http") {
        await saveHttpPlugin();
      } else {
        await saveUserPlugin();
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Enregistrement impossible."
      );
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    try {
      const endpoint =
        isCommunityOnly && initialCommunityApp
          ? `/api/apps/${initialCommunityApp.appId}`
          : initial
            ? `/api/user-plugins/${initial.id}`
            : null;
      if (!endpoint) return;
      const response = await fetch(endpoint, { method: "DELETE" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          message?: string;
        } | null;
        throw new Error(payload?.message || "Suppression impossible.");
      }
      toast.success("Plugin supprimé.");
      router.push("/tools?tab=plugins");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Suppression impossible."
      );
    } finally {
      setSaving(false);
    }
  }

  async function runTestBench() {
    if (!initialCommunityApp?.appId) return;
    const manifest = buildHttpManifest(initialCommunityApp.appId);
    if (manifest.tools.length === 0) {
      toast.info("Ajoutez au moins une action HTTP pour exécuter le test.");
      return;
    }
    setTesting(true);
    setTestOutput(null);
    try {
      const res = await fetch(`/api/apps/${initialCommunityApp.appId}/test`, {
        body: JSON.stringify({
          args: {},
          dryRun: true,
          manifestOverride: manifest,
          toolId: manifest.tools[0].id,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await res.json();
      setTestOutput(JSON.stringify(payload, null, 2));
      if (res.ok) {
        toast.success("Manifeste et action validés par le banc de test.");
      } else {
        toast.error(payload?.error || payload?.message || "Échec du test.");
      }
    } finally {
      setTesting(false);
    }
  }

  const actionToolOptions =
    kind === "http"
      ? httpTools.map((t) => ({ id: t.id, label: t.label }))
      : (initial?.tools ?? []).map((t) => ({ id: t.name, label: t.name }));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-3 py-4 pb-12 sm:px-6">
      <div className="flex items-center gap-3">
        <PageBackButton fallbackHref="/tools?tab=plugins" label="Retour" />
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-card text-foreground">
          <PluginIcon className="size-5" icon={iconRefFromValue(icon)} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold text-foreground">
            {editing ? name || "Plugin" : "Concevoir un plugin"}
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            Créez un plugin personnel et publiez-le directement dans la
            communauté mAI.
          </p>
        </div>
      </div>

      {editing ? null : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              {
                desc: "Actions en ligne + interface",
                id: "http",
                label: "Service web & Actions",
              },
              {
                desc: "Connecteur distant sécurisé",
                id: "mcp",
                label: "Connecteur MCP",
              },
              {
                desc: "Connexion Authorization Code",
                id: "oauth",
                label: "Application OAuth",
              },
            ] as const
          ).map((value) => (
            <button
              aria-pressed={kind === value.id}
              className={`flex flex-col items-start gap-0.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                kind === value.id
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border/60 bg-card/60 text-muted-foreground hover:border-border"
              }`}
              key={value.id}
              onClick={() => setKind(value.id)}
              type="button"
            >
              <span className="text-xs font-semibold text-foreground">
                {value.label}
              </span>
              <span className="text-[11px]">{value.desc}</span>
            </button>
          ))}
        </div>
      )}

      {/* Identité & catalogue */}
      <PluginIdentitySection
        category={category}
        description={description}
        icon={icon}
        name={name}
        onChangeCategory={setCategory}
        onChangeDescription={setDescription}
        onChangeIcon={setIcon}
        onChangeName={setName}
        onChangePermissions={setPermissions}
        onChangeTagsText={setTagsText}
        onChangeVersion={setVersion}
        onToggleMode={toggleMode}
        permissions={permissions}
        supportedModes={supportedModes}
        tagsText={tagsText}
        version={version}
      />

      {/* Configuration technique */}
      {kind === "http" ? (
        <>
          <div className="surface-card flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-foreground">
              Connexion au service web
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                URL HTTPS de base (optionnel)
                <Input
                  className={fieldClass}
                  onChange={(event) => setUrl(event.target.value)}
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
                    setAuthType(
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
                  onChange={(event) => setHeaderName(event.target.value)}
                  placeholder="X-Api-Key"
                  value={headerName}
                />
              </label>
            ) : null}
            <label className="flex flex-col gap-1 text-sm">
              Hôtes autorisés (séparés par des virgules, auto-déduit si vide)
              <Input
                className={fieldClass}
                onChange={(event) => setHosts(event.target.value)}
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
                  onChange={(event) => setTimeoutMs(event.target.value)}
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
                  onChange={(event) => setRateLimit(event.target.value)}
                  type="number"
                  value={rateLimit}
                />
              </label>
            </div>
          </div>

          <HttpToolsEditor onChange={setHttpTools} tools={httpTools} />
        </>
      ) : kind === "mcp" ? (
        legacyTransport ? (
          <p className="surface-muted text-sm">
            Ce plugin historique utilise le transport {initial?.transport}. Le
            nom, l&apos;icône, la version et l&apos;activation restent
            modifiables.
          </p>
        ) : (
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
                    setTransport(event.target.value === "sse" ? "sse" : "http")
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
                    setAuthType(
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
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://mcp.exemple.com/sse"
                value={url}
              />
            </label>
            {authType === "bearer" ? (
              <label className="flex flex-col gap-1 text-sm">
                Jeton (reste strictement privé)
                <Input
                  className={fieldClass}
                  onChange={(event) => setToken(event.target.value)}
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
                    onChange={(event) => setHeaderName(event.target.value)}
                    value={headerName}
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Valeur (reste strictement privée)
                  <Input
                    className={fieldClass}
                    onChange={(event) => setHeaderValue(event.target.value)}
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
                onChange={(event) => setRequireApproval(event.target.value)}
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
                  onChange={(event) => setTimeoutMs(event.target.value)}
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
                  onChange={(event) => setRateLimit(event.target.value)}
                  type="number"
                  value={rateLimit}
                />
              </label>
            </div>
          </div>
        )
      ) : (
        <div className="surface-card flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-foreground">
            Configuration OAuth 2.0
          </h2>
          <label className="flex flex-col gap-1 text-sm">
            URL d&apos;autorisation
            <Input
              className={fieldClass}
              onChange={(event) => setAuthorizeUrl(event.target.value)}
              value={authorizeUrl}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            URL de jeton
            <Input
              className={fieldClass}
              onChange={(event) => setTokenUrl(event.target.value)}
              value={tokenUrl}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            URL d&apos;API
            <Input
              className={fieldClass}
              onChange={(event) => setApiBaseUrl(event.target.value)}
              value={apiBaseUrl}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Identifiant client
            <Input
              className={fieldClass}
              onChange={(event) => setClientId(event.target.value)}
              value={clientId}
            />
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 p-3 text-sm">
            <input
              checked={pkceEnabled}
              className="mt-1 accent-foreground"
              onChange={(event) => setPkceEnabled(event.target.checked)}
              type="checkbox"
            />
            <span>
              <span className="block font-medium">
                Activer OAuth2 PKCE (S256)
              </span>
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
              onChange={(event) => setClientSecret(event.target.value)}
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
              onChange={(event) => setScopes(event.target.value)}
              value={scopes}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Hôtes autorisés, séparés par des virgules
            <Input
              className={fieldClass}
              onChange={(event) => setHosts(event.target.value)}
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
              {initial.connectedAccount ? ` — ${initial.connectedAccount}` : ""}
              .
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
      )}

      {/* Interface optionnelle */}
      <PluginUiEditor
        actionToolOptions={actionToolOptions}
        allowToolCalls={allowToolCalls}
        declarativeTitle={declarativeTitle}
        iframeHeight={iframeHeight}
        iframeUrl={iframeUrl}
        onChangeAllowToolCalls={setAllowToolCalls}
        onChangeDeclarativeTitle={setDeclarativeTitle}
        onChangeIframeHeight={setIframeHeight}
        onChangeIframeUrl={setIframeUrl}
        onChangeSubmitLabel={setSubmitLabel}
        onChangeTargetToolId={setTargetToolId}
        onChangeUiMode={setUiMode}
        submitLabel={submitLabel}
        targetToolId={targetToolId}
        uiMode={uiMode}
      />

      {/* Publication dans la communauté */}
      <PluginCommunitySection
        canTest={Boolean(isCommunityOnly && initialCommunityApp?.appId)}
        communityApp={initialCommunityApp}
        onRunTest={runTestBench}
        onSlugChange={setSlug}
        onVisibilityChange={setVisibility}
        slug={slug}
        testing={testing}
        testOutput={testOutput}
        visibility={visibility}
      />

      <UserPluginFormActions
        changelog={changelog}
        editing={editing}
        enabled={enabled}
        initial={initial}
        oauthNotConnected={oauthNotConnected}
        onChangeChangelog={setChangelog}
        onChangeEnabled={setEnabled}
        onRemove={remove}
        onSave={save}
        saving={saving}
        visibility={visibility}
      />
    </div>
  );
}
