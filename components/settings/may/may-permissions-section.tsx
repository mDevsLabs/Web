"use client";

import { ShieldAlert } from "@mdevs/icons";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
  DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
  MAY_CONNECTOR_ALERT_TYPES,
  MAY_CONNECTOR_WRITE_CATEGORIES,
  MAY_CONNECTOR_WRITE_CATEGORY_LABELS,
  MAY_WRITE_CATEGORIES,
  MAY_WRITE_CATEGORY_LABELS,
  type MaySettingsDTO,
} from "@/lib/may/contracts";
import { CONNECTOR_ALERT_LABELS } from "./types";

/**
 * Section 4 des paramètres May : permissions d'écriture natives, écritures
 * connecteurs (opt-in) et alertes proactives.
 */
export function MayPermissionsSection({
  assistantName,
  onPatchSettings,
  settings,
}: {
  assistantName: string;
  onPatchSettings: (patch: Record<string, unknown>) => void;
  settings: MaySettingsDTO;
}) {
  return (
    <section
      className="surface-card space-y-4 scroll-mt-6"
      id="may-permissions"
    >
      <div>
        <h3 className="text-base font-semibold">Permissions d&apos;écriture</h3>
        <p className="text-xs text-muted-foreground">
          Effet immédiat. Tout outil dont l&apos;effet est inconnu est bloqué
          par défaut jusqu&apos;à votre approbation (fail-closed).
        </p>
      </div>

      <div className="space-y-2">
        {MAY_WRITE_CATEGORIES.map((cat) => {
          const meta = MAY_WRITE_CATEGORY_LABELS[cat];
          const enabled = settings.writeCategories[cat];
          return (
            <label
              className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3"
              key={cat}
            >
              <div>
                <p className="text-sm font-medium">{meta.label}</p>
                <p className="text-xs text-muted-foreground">
                  {meta.description}
                </p>
              </div>
              <Checkbox
                checked={enabled}
                className="mt-1 shrink-0"
                onCheckedChange={(checked) =>
                  onPatchSettings({
                    writeCategories: {
                      ...settings.writeCategories,
                      [cat]: Boolean(checked),
                    },
                  })
                }
              />
            </label>
          );
        })}
      </div>

      <div className="surface-muted flex items-start gap-2 p-3 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>
          Jamais automatiques : suppression, paiement, envoi externe, changement
          de permissions ou changement de sécurité.
        </span>
      </div>

      <div className="border-t border-border/60 pt-4 space-y-3">
        <div>
          <h4 className="text-sm font-semibold">
            Écritures via vos connecteurs (opt-in)
          </h4>
          <p className="text-xs text-muted-foreground">
            Toutes désactivées par défaut : tant qu&apos;une case n&apos;est pas
            cochée, {assistantName} demandera systématiquement votre approbation
            explicite avant chaque action d&apos;écriture.
          </p>
        </div>
        <div className="space-y-2">
          {MAY_CONNECTOR_WRITE_CATEGORIES.map((cat) => {
            const meta = MAY_CONNECTOR_WRITE_CATEGORY_LABELS[cat];
            const currentMap =
              settings.connectorWriteCategories ??
              DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES;
            const isEnabled = Boolean(currentMap[cat]);
            return (
              <label
                className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3"
                key={cat}
              >
                <div>
                  <p className="text-sm font-medium">{meta.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {meta.description}
                  </p>
                </div>
                <Checkbox
                  checked={isEnabled}
                  className="mt-1 shrink-0"
                  onCheckedChange={(checked) =>
                    onPatchSettings({
                      connectorWriteCategories: {
                        ...currentMap,
                        [cat]: Boolean(checked),
                      },
                    })
                  }
                />
              </label>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border/60 pt-4 space-y-3">
        <div>
          <h4 className="text-sm font-semibold">
            Alertes proactives des connecteurs
          </h4>
          <p className="text-xs text-muted-foreground">
            Dédupliquées automatiquement et désactivables par type pour éviter
            tout bruit inutile.
          </p>
        </div>
        <div className="space-y-2">
          {MAY_CONNECTOR_ALERT_TYPES.map((alertType) => {
            const meta = CONNECTOR_ALERT_LABELS[alertType];
            const currentAlerts =
              settings.connectorAlertPrefs ?? DEFAULT_MAY_CONNECTOR_ALERT_PREFS;
            const isEnabled =
              currentAlerts[alertType] ??
              DEFAULT_MAY_CONNECTOR_ALERT_PREFS[alertType];
            return (
              <label
                className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border/60 p-3"
                key={alertType}
              >
                <div>
                  <p className="text-sm font-medium">{meta.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {meta.description}
                  </p>
                </div>
                <Checkbox
                  checked={isEnabled}
                  className="mt-1 shrink-0"
                  onCheckedChange={(checked) =>
                    onPatchSettings({
                      connectorAlertPrefs: {
                        ...currentAlerts,
                        [alertType]: Boolean(checked),
                      },
                    })
                  }
                />
              </label>
            );
          })}
        </div>
      </div>
    </section>
  );
}
