"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import { userPluginFieldClass as fieldClass } from "./user-plugin-form-helpers";

export function UserPluginFormActions({
  changelog,
  editing,
  enabled,
  initial,
  oauthNotConnected,
  onChangeChangelog,
  onChangeEnabled,
  onRemove,
  onSave,
  saving,
  visibility,
}: {
  changelog: string;
  editing: boolean;
  enabled: boolean;
  initial?: UserPluginView | null;
  oauthNotConnected: boolean;
  onChangeChangelog: (value: string) => void;
  onChangeEnabled: (value: boolean) => void;
  onRemove: () => void;
  onSave: () => void;
  saving: boolean;
  visibility: string;
}) {
  return (
    <>
      {editing ? (
        <label className="flex flex-col gap-1 text-sm">
          Notes de version (optionnel)
          <Input
            className={fieldClass}
            onChange={(event) => onChangeChangelog(event.target.value)}
            placeholder="Ex: Ajout d'une action et mise à jour des permissions"
            value={changelog}
          />
        </label>
      ) : null}

      {initial ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            checked={enabled}
            disabled={oauthNotConnected}
            onChange={(event) => onChangeEnabled(event.target.checked)}
            type="checkbox"
          />
          Activé
          {oauthNotConnected ? (
            <span className="text-xs text-muted-foreground">
              Connectez le plugin pour l&apos;activer.
            </span>
          ) : null}
        </label>
      ) : null}

      {initial && initial.tools.length > 0 ? (
        <div className="surface-muted flex flex-col gap-1.5 text-sm">
          <span className="text-xs font-semibold text-foreground">
            Outils détectés ({initial.tools.length})
          </span>
          <ul className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
            {initial.tools.map((tool) => (
              <li
                className="rounded-md border border-border/50 bg-background/60 px-2 py-0.5 font-mono"
                key={tool.name}
              >
                {tool.name}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          className="h-11 sm:h-9"
          disabled={saving}
          onClick={onSave}
          type="button"
        >
          {saving
            ? "Enregistrement…"
            : editing
              ? visibility === "public"
                ? "Enregistrer et publier"
                : "Enregistrer"
              : visibility === "public"
                ? "Créer et publier dans la communauté"
                : "Créer le plugin"}
        </Button>
        {editing ? (
          <Button
            className="h-11 sm:h-9"
            disabled={saving}
            onClick={onRemove}
            type="button"
            variant="outline"
          >
            Supprimer
          </Button>
        ) : null}
      </div>
    </>
  );
}
