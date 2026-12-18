"use client";

import {
  CheckCircle2Icon,
  CopyIcon,
  FlaskConicalIcon,
  GlobeIcon,
  LinkIcon,
  LockIcon,
  PlusIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  AppManifest,
  AppToolDeclaration,
  AppUiConfig,
} from "@/lib/tools-platform/manifest";
import {
  APP_PERMISSION_META,
  APP_PERMISSIONS,
  type AppPermission,
  TOOL_EFFECTS,
  type ToolEffect,
} from "@/lib/tools-platform/permissions";

export type CommunityAppInitial = {
  appId: string;
  category: string;
  description: string;
  icon: AppManifest["icon"];
  installed?: boolean;
  latestVersion: string;
  legacyUserPluginId: string | null;
  manifest: AppManifest | null;
  name: string;
  reviewNote: string | null;
  reviewStatus: "draft" | "pending_review" | "published" | "rejected";
  shareToken: string | null;
  slug: string;
  visibility: "private" | "unlisted" | "public";
};

export type DraftHttpTool = {
  description: string;
  effects: ToolEffect[];
  id: string;
  key: string;
  label: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pathTemplate: string;
  systemHint: string;
};

const fieldClass = "field-input h-11 w-full text-sm sm:h-9";

export const REVIEW_STATUS_META: Record<
  CommunityAppInitial["reviewStatus"],
  { label: string; tone: string }
> = {
  draft: {
    label: "Brouillon",
    tone: "border-border/60 bg-muted/50 text-muted-foreground",
  },
  pending_review: {
    label: "En attente de revue",
    tone: "border-warning/40 bg-warning/10 text-warning",
  },
  published: {
    label: "Publié dans la communauté",
    tone: "border-success/40 bg-success/10 text-success",
  },
  rejected: {
    label: "Refusé",
    tone: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

export const EFFECT_LABELS: Record<ToolEffect, string> = {
  create: "Création",
  delete: "Suppression",
  read: "Lecture",
  sensitive: "Sensible",
  write: "Écriture",
};

export function PermissionsPicker({
  onChange,
  value,
}: {
  onChange: (next: AppPermission[]) => void;
  value: AppPermission[];
}) {
  function toggle(perm: AppPermission) {
    if (perm === "read" && value.includes("read") && value.length === 1) {
      return;
    }
    const next = value.includes(perm)
      ? value.filter((item) => item !== perm)
      : [...value, perm];
    onChange(next.length > 0 ? next : ["read"]);
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-foreground">
        Permissions demandées
      </span>
      <div className="flex flex-wrap gap-2">
        {APP_PERMISSIONS.map((perm) => {
          const active = value.includes(perm);
          const meta = APP_PERMISSION_META[perm];
          return (
            <button
              aria-pressed={active}
              className="chip min-h-9 px-3 py-1 text-xs"
              data-active={active ? "true" : undefined}
              key={perm}
              onClick={() => toggle(perm)}
              title={meta.description}
              type="button"
            >
              {meta.label}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Les utilisateurs voient ces permissions avant d&apos;installer votre
        plugin.
      </p>
    </div>
  );
}

export function HttpToolsEditor({
  onChange,
  tools,
}: {
  onChange: (next: DraftHttpTool[]) => void;
  tools: DraftHttpTool[];
}) {
  function addTool() {
    const idx = tools.length + 1;
    onChange([
      ...tools,
      {
        description: "Action HTTP personnalisée.",
        effects: ["read"],
        id: `action_${idx}`,
        key: `tool-${Date.now()}-${idx}`,
        label: `Action ${idx}`,
        method: "GET",
        pathTemplate: "/status",
        systemHint: "",
      },
    ]);
  }

  function updateTool(key: string, patch: Partial<DraftHttpTool>) {
    onChange(
      tools.map((tool) => (tool.key === key ? { ...tool, ...patch } : tool))
    );
  }

  function removeTool(key: string) {
    onChange(tools.filter((tool) => tool.key !== key));
  }

  function toggleEffect(tool: DraftHttpTool, effect: ToolEffect) {
    const has = tool.effects.includes(effect);
    const next = has
      ? tool.effects.filter((e) => e !== effect)
      : [...tool.effects, effect];
    updateTool(tool.key, { effects: next.length > 0 ? next : ["read"] });
  }

  return (
    <div className="surface-card flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Actions HTTP exposées ({tools.length}/25)
          </h2>
          <p className="text-xs text-muted-foreground">
            Déclarez les points de terminaison que l&apos;IA pourra invoquer.
          </p>
        </div>
        <Button
          disabled={tools.length >= 25}
          onClick={addTool}
          size="sm"
          type="button"
          variant="outline"
        >
          <PlusIcon className="mr-1.5 size-3.5" />
          Ajouter une action
        </Button>
      </div>

      {tools.length === 0 ? (
        <p className="surface-muted text-xs text-muted-foreground">
          Aucune action HTTP configurée. Ajoutez une action ou utilisez une
          interface isolée ci-dessous.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {tools.map((tool, index) => (
            <div
              className="flex flex-col gap-3 rounded-xl border border-border/60 bg-background/60 p-3"
              key={tool.key}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Action #{index + 1}
                </span>
                <Button
                  aria-label={`Supprimer l'action ${tool.label || index + 1}`}
                  className="size-8 text-muted-foreground hover:text-destructive"
                  onClick={() => removeTool(tool.key)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <Trash2Icon className="size-3.5" />
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs">
                  Identifiant (a-z, 0-9, _)
                  <Input
                    className={fieldClass}
                    onChange={(e) =>
                      updateTool(tool.key, { id: e.target.value })
                    }
                    placeholder="fetch_status"
                    value={tool.id}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  Libellé affiché
                  <Input
                    className={fieldClass}
                    onChange={(e) =>
                      updateTool(tool.key, { label: e.target.value })
                    }
                    placeholder="Lire le statut"
                    value={tool.label}
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[130px_1fr]">
                <label className="flex flex-col gap-1 text-xs">
                  Méthode
                  <select
                    className={fieldClass}
                    onChange={(e) =>
                      updateTool(tool.key, {
                        method: e.target.value as DraftHttpTool["method"],
                      })
                    }
                    value={tool.method}
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  Chemin relatif (commence par /)
                  <Input
                    className={fieldClass}
                    onChange={(e) =>
                      updateTool(tool.key, { pathTemplate: e.target.value })
                    }
                    placeholder="/v1/items"
                    value={tool.pathTemplate}
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs">
                Description pour le modèle IA
                <Input
                  className={fieldClass}
                  onChange={(e) =>
                    updateTool(tool.key, { description: e.target.value })
                  }
                  placeholder="Décrit ce que fait cet appel et quand l'utiliser"
                  value={tool.description}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                Consigne système (optionnel)
                <Input
                  className={fieldClass}
                  onChange={(e) =>
                    updateTool(tool.key, { systemHint: e.target.value })
                  }
                  placeholder="Ex: Demander confirmation avant modification"
                  value={tool.systemHint}
                />
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-muted-foreground">
                  Effets :
                </span>
                {TOOL_EFFECTS.map((effect) => (
                  <button
                    aria-pressed={tool.effects.includes(effect)}
                    className="chip px-2.5 py-0.5 text-[11px]"
                    data-active={
                      tool.effects.includes(effect) ? "true" : undefined
                    }
                    key={effect}
                    onClick={() => toggleEffect(tool, effect)}
                    type="button"
                  >
                    {EFFECT_LABELS[effect]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PluginUiEditor({
  actionToolOptions,
  allowToolCalls,
  declarativeTitle,
  iframeHeight,
  iframeUrl,
  onChangeAllowToolCalls,
  onChangeDeclarativeTitle,
  onChangeIframeHeight,
  onChangeIframeUrl,
  onChangeSubmitLabel,
  onChangeTargetToolId,
  onChangeUiMode,
  submitLabel,
  targetToolId,
  uiMode,
}: {
  actionToolOptions: { id: string; label: string }[];
  allowToolCalls: boolean;
  declarativeTitle: string;
  iframeHeight: string;
  iframeUrl: string;
  onChangeAllowToolCalls: (v: boolean) => void;
  onChangeDeclarativeTitle: (v: string) => void;
  onChangeIframeHeight: (v: string) => void;
  onChangeIframeUrl: (v: string) => void;
  onChangeSubmitLabel: (v: string) => void;
  onChangeTargetToolId: (v: string) => void;
  onChangeUiMode: (v: AppUiConfig["mode"]) => void;
  submitLabel: string;
  targetToolId: string;
  uiMode: AppUiConfig["mode"];
}) {
  return (
    <div className="surface-card flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-foreground">
          Interface utilisateur (optionnel)
        </h2>
        <p className="text-xs text-muted-foreground">
          Ajoutez une interface dédiée dans l&apos;onglet Communauté ou
          laissez-la gérée uniquement par le chat.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(
          [
            { id: "none", label: "Aucune UI" },
            { id: "declarative", label: "Formulaire déclaratif" },
            { id: "iframe", label: "Iframe isolée HTTPS" },
          ] as const
        ).map((opt) => (
          <button
            className="chip min-h-10 text-xs"
            data-active={uiMode === opt.id ? "true" : undefined}
            key={opt.id}
            onClick={() => onChangeUiMode(opt.id)}
            type="button"
          >
            {opt.label}
          </button>
        ))}
      </div>

      {uiMode === "declarative" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs">
            Titre du formulaire
            <Input
              className={fieldClass}
              onChange={(e) => onChangeDeclarativeTitle(e.target.value)}
              placeholder="Paramètres rapides"
              value={declarativeTitle}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Libellé du bouton
            <Input
              className={fieldClass}
              onChange={(e) => onChangeSubmitLabel(e.target.value)}
              placeholder="Exécuter"
              value={submitLabel}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Action liée
            <select
              className={fieldClass}
              onChange={(e) => onChangeTargetToolId(e.target.value)}
              value={targetToolId}
            >
              <option value="">Aucune</option>
              {actionToolOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label || item.id}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {uiMode === "iframe" ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
            <label className="flex flex-col gap-1 text-xs">
              URL HTTPS de l&apos;interface isolée
              <Input
                className={fieldClass}
                onChange={(e) => onChangeIframeUrl(e.target.value)}
                placeholder="https://app.exemple.com/embed"
                type="url"
                value={iframeUrl}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              Hauteur (px)
              <Input
                className={fieldClass}
                onChange={(e) => onChangeIframeHeight(e.target.value)}
                placeholder="520"
                value={iframeHeight}
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              checked={allowToolCalls}
              onChange={(e) => onChangeAllowToolCalls(e.target.checked)}
              type="checkbox"
            />
            Autoriser les appels d&apos;outils depuis l&apos;iframe sandboxée
          </label>
        </div>
      ) : null}
    </div>
  );
}

export function PluginCommunitySection({
  canTest,
  communityApp,
  onRunTest,
  onSlugChange,
  onVisibilityChange,
  slug,
  testing,
  testOutput,
  visibility,
}: {
  canTest: boolean;
  communityApp?: CommunityAppInitial | null;
  onRunTest?: () => void;
  onSlugChange: (v: string) => void;
  onVisibilityChange: (v: "private" | "unlisted" | "public") => void;
  slug: string;
  testing?: boolean;
  testOutput?: string | null;
  visibility: "private" | "unlisted" | "public";
}) {
  const statusMeta = communityApp
    ? REVIEW_STATUS_META[communityApp.reviewStatus]
    : null;

  async function copyShareLink() {
    if (!communityApp?.shareToken) return;
    const url = `${window.location.origin}/tools?tab=community&share=${communityApp.shareToken}`;
    await navigator.clipboard.writeText(url);
    toast.success("Lien de partage copié.");
  }

  return (
    <div className="surface-card flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Publication &amp; Communauté
          </h2>
          <p className="text-xs text-muted-foreground">
            Choisissez si ce plugin reste personnel ou s&apos;il est publié dans
            la communauté mAI (aucun jeton ou secret personnel n&apos;est
            partagé).
          </p>
        </div>
        {statusMeta ? (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusMeta.tone}`}
          >
            <CheckCircle2Icon className="size-3" />
            {statusMeta.label}
          </span>
        ) : null}
      </div>

      {communityApp?.reviewStatus === "rejected" && communityApp.reviewNote ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          Motif du refus : {communityApp.reviewNote}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(
          [
            {
              desc: "Visible uniquement sur votre compte",
              icon: LockIcon,
              id: "private",
              title: "Personnel",
            },
            {
              desc: "Partageable par lien sans listing public",
              icon: LinkIcon,
              id: "unlisted",
              title: "Non répertorié",
            },
            {
              desc: "Publié dans Communauté après validation",
              icon: GlobeIcon,
              id: "public",
              title: "Communauté",
            },
          ] as const
        ).map((option) => {
          const Icon = option.icon;
          const active = visibility === option.id;
          return (
            <button
              aria-pressed={active}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                active
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border/60 bg-background/50 text-muted-foreground hover:border-border"
              }`}
              key={option.id}
              onClick={() => onVisibilityChange(option.id)}
              type="button"
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Icon className="size-3.5" />
                {option.title}
              </span>
              <span className="text-[11px] leading-snug">{option.desc}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs">
          Identifiant communautaire (slug)
          <Input
            className={fieldClass}
            onChange={(e) => onSlugChange(e.target.value)}
            placeholder="mon-plugin-api (auto si vide)"
            value={slug}
          />
        </label>
        {communityApp?.shareToken && visibility === "unlisted" ? (
          <div className="flex flex-col justify-end gap-1 text-xs">
            <span>Lien de partage</span>
            <Button
              className="h-11 justify-start gap-2 sm:h-9"
              onClick={() => void copyShareLink()}
              type="button"
              variant="outline"
            >
              <CopyIcon className="size-3.5" />
              Copier le lien non répertorié
            </Button>
          </div>
        ) : null}
      </div>

      {canTest && onRunTest ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            disabled={testing}
            onClick={onRunTest}
            size="sm"
            type="button"
            variant="outline"
          >
            <FlaskConicalIcon className="mr-1.5 size-3.5" />
            {testing ? "Test en cours…" : "Tester le manifeste (dry-run)"}
          </Button>
        </div>
      ) : null}

      {testOutput ? (
        <pre className="surface-muted max-h-56 overflow-auto text-xs">
          {testOutput}
        </pre>
      ) : null}
    </div>
  );
}

export function toAppToolDeclarations(
  drafts: DraftHttpTool[],
  permissions: AppPermission[]
): AppToolDeclaration[] {
  const needsNetwork = permissions.includes("network");
  return drafts
    .filter((tool) => tool.id.trim() && tool.label.trim())
    .map((tool) => {
      const reqPerms = new Set<AppPermission>(["read"]);
      if (needsNetwork) reqPerms.add("network");
      for (const eff of tool.effects) {
        if (eff === "write") reqPerms.add("write");
        if (eff === "create") reqPerms.add("create");
        if (eff === "delete") reqPerms.add("delete");
        if (eff === "sensitive") reqPerms.add("sensitive");
      }
      return {
        description: tool.description.trim() || tool.label.trim(),
        effects: tool.effects.length > 0 ? tool.effects : ["read"],
        http: {
          method: tool.method,
          pathTemplate: tool.pathTemplate.trim().startsWith("/")
            ? tool.pathTemplate.trim()
            : `/${tool.pathTemplate.trim()}`,
        },
        id: tool.id.trim(),
        inputSchema: { properties: {}, type: "object" },
        label: tool.label.trim(),
        requiredPermissions: [...reqPerms],
        systemHint: tool.systemHint.trim(),
      };
    });
}
