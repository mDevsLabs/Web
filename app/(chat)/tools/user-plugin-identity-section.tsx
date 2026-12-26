"use client";

import { Input } from "@/components/ui/input";
import { AGENT_MODES, type AgentMode } from "@/lib/agent/channel";
import { PLUGIN_CATEGORIES } from "@/lib/plugins/core/catalog";
import { LUCIDE_ICON_NAMES } from "@/lib/plugins/core/icon-allowlist";
import type { AppPermission } from "@/lib/tools-platform/permissions";
import { PermissionsPicker } from "./plugin-designer-sections";
import {
  userPluginFieldClass as fieldClass,
  MODE_LABELS,
} from "./user-plugin-form-helpers";

export function PluginIdentitySection({
  category,
  description,
  icon,
  name,
  onChangeCategory,
  onChangeDescription,
  onChangeIcon,
  onChangeName,
  onChangePermissions,
  onChangeTagsText,
  onChangeVersion,
  onToggleMode,
  permissions,
  supportedModes,
  tagsText,
  version,
}: {
  category: string;
  description: string;
  icon: string;
  name: string;
  onChangeCategory: (value: string) => void;
  onChangeDescription: (value: string) => void;
  onChangeIcon: (value: string) => void;
  onChangeName: (value: string) => void;
  onChangePermissions: (value: AppPermission[]) => void;
  onChangeTagsText: (value: string) => void;
  onChangeVersion: (value: string) => void;
  onToggleMode: (mode: AgentMode) => void;
  permissions: AppPermission[];
  supportedModes: AgentMode[];
  tagsText: string;
  version: string;
}) {
  return (
    <div className="surface-card flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-foreground">
        Identité &amp; présentation
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
        <label className="flex flex-col gap-1 text-sm">
          Nom du plugin
          <Input
            className={fieldClass}
            onChange={(event) => onChangeName(event.target.value)}
            placeholder="Ex: Mon connecteur Notion"
            value={name}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Version (SemVer)
          <Input
            className={fieldClass}
            onChange={(event) => onChangeVersion(event.target.value)}
            placeholder="1.0.0"
            value={version}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Description
        <Input
          className={fieldClass}
          onChange={(event) => onChangeDescription(event.target.value)}
          placeholder="Décrivez les capacités exposées par ce plugin"
          value={description}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          Icône (aperçu ci-dessus)
          <select
            className={fieldClass}
            onChange={(event) => onChangeIcon(event.target.value)}
            value={icon}
          >
            {(LUCIDE_ICON_NAMES as readonly string[]).includes(icon) ? null : (
              <option value={icon}>{icon}</option>
            )}
            {LUCIDE_ICON_NAMES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Catégorie
          <select
            className={fieldClass}
            onChange={(event) => onChangeCategory(event.target.value)}
            value={category}
          >
            {PLUGIN_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
            {PLUGIN_CATEGORIES.some((cat) => cat.id === category) ? null : (
              <option value={category}>{category}</option>
            )}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Tags (séparés par virgules)
          <Input
            className={fieldClass}
            onChange={(event) => onChangeTagsText(event.target.value)}
            placeholder="productivité, api, dev"
            value={tagsText}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span className="text-xs font-medium text-muted-foreground">
          Modes compatibles :
        </span>
        {AGENT_MODES.map((mode) => (
          <button
            aria-pressed={supportedModes.includes(mode)}
            className="chip px-3 py-1 text-xs"
            data-active={supportedModes.includes(mode) ? "true" : undefined}
            key={mode}
            onClick={() => onToggleMode(mode)}
            type="button"
          >
            {MODE_LABELS[mode]}
          </button>
        ))}
      </div>
      <PermissionsPicker onChange={onChangePermissions} value={permissions} />
    </div>
  );
}
