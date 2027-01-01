"use client";

import {
  DownloadIcon as Download,
  HistoryIcon as History,
  MonitorIcon,
  RotateCcwIcon as RotateCcw,
  Smartphone,
} from "@mdevs/icons";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { MaySettingsDTO } from "@/lib/may/contracts";
import type {
  ApprovalHistoryItem,
  DeviceItem,
  PluginReviewItem,
  VersionItem,
} from "./types";

/**
 * Sections 5 à 10 des paramètres May : historiques d'approbations et revues
 * plugins, appareils push, anciennes versions, lien VM et export des données.
 */
export function MayHistoryAndDataSections({
  approvals,
  assistantName,
  devices,
  onExport,
  onRestoreVersion,
  onRevokeDevice,
  reviews,
  settings,
  versions,
}: {
  approvals: ApprovalHistoryItem[];
  assistantName: string;
  devices: DeviceItem[];
  onExport: () => void;
  onRestoreVersion: (id: string) => void;
  onRevokeDevice: (id: string) => void;
  reviews: PluginReviewItem[];
  settings: MaySettingsDTO;
  versions: VersionItem[];
}) {
  return (
    <>
      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="may-approvals"
      >
        <h3 className="text-base font-semibold">Historique des approbations</h3>
        {approvals.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune demande d&apos;approbation enregistrée pour le moment.
          </p>
        ) : (
          <div className="space-y-2">
            {approvals.slice(0, 20).map((item) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                key={item.id}
              >
                <div>
                  <p className="font-medium">{item.toolId}</p>
                  <p className="text-muted-foreground">
                    Créée le {new Date(item.createdAt).toLocaleString("fr-FR")}{" "}
                    · Expire le{" "}
                    {new Date(item.expiresAt).toLocaleString("fr-FR")}
                  </p>
                </div>
                <span className="rounded-full border border-border/70 px-2.5 py-0.5 font-medium">
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card space-y-3 scroll-mt-6" id="may-plugins">
        <h3 className="text-base font-semibold">Revue des plugins</h3>
        {reviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune revue de plugins enregistrée pour le moment.
          </p>
        ) : (
          <div className="space-y-2">
            {reviews.slice(0, 15).map((rev) => (
              <div
                className="space-y-1.5 rounded-xl border border-border/60 p-3 text-xs"
                key={rev.id}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    Revue du {new Date(rev.createdAt).toLocaleString("fr-FR")}
                  </span>
                  <span className="text-muted-foreground">{rev.status}</span>
                </div>
                {rev.findings.map((f) => (
                  <p className="text-muted-foreground" key={f.id}>
                    • <strong>{f.pluginName}</strong> ({f.severity}) —{" "}
                    {f.detail}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="may-notifications"
      >
        <div>
          <h3 className="text-base font-semibold">
            Notifications urgentes et appareils
          </h3>
          <p className="text-xs text-muted-foreground">
            Push uniquement pour les approbations urgentes, alertes sécurité
            plugins et rattrapages après absence. Aucun contenu du fil
            n&apos;est transmis dans le push.
          </p>
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucun appareil mobile enregistré pour les notifications push.
          </p>
        ) : (
          <div className="space-y-2">
            {devices.map((dev) => (
              <div
                className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                key={dev.id}
              >
                <div className="flex items-center gap-2">
                  <Smartphone className="size-4 text-muted-foreground" />
                  <div>
                    <p className="font-medium">
                      {dev.deviceLabel ||
                        `Appareil ${dev.platform.toUpperCase()}`}
                    </p>
                    <p className="text-muted-foreground">
                      Dernier usage :{" "}
                      {new Date(dev.lastUsedAt).toLocaleDateString("fr-FR")}
                    </p>
                  </div>
                </div>
                <Button
                  onClick={() => onRevokeDevice(dev.id)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Révoquer
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card space-y-3 scroll-mt-6" id="may-versions">
        <div className="flex items-center gap-2">
          <History className="size-4 text-muted-foreground" />
          <h3 className="text-base font-semibold">
            Anciennes versions de messages
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Conservées 90 jours (jusqu&apos;à 20 versions par message). Une
          ancienne réponse de {assistantName} peut être restaurée si elle ne
          contredit pas une action déjà effectuée.
        </p>
        {versions.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune ancienne version archivée.
          </p>
        ) : (
          <div className="space-y-2">
            {versions.slice(0, 15).map((v) => (
              <div
                className="flex items-start justify-between gap-3 rounded-xl border border-border/60 p-3 text-xs"
                key={v.id}
              >
                <div className="space-y-1">
                  <p className="font-medium">
                    {v.author === "may"
                      ? `Réponse de ${assistantName}`
                      : "Votre message"}{" "}
                    ({v.reason === "regenerate" ? "régénéré" : "édité"}) —{" "}
                    {new Date(v.createdAt).toLocaleString("fr-FR")}
                  </p>
                  <p className="text-muted-foreground">{v.excerpt}</p>
                </div>
                {v.author === "may" && (
                  <Button
                    onClick={() => onRestoreVersion(v.id)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <RotateCcw className="mr-1 size-3" />
                    Restaurer
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section
        className="surface-card flex flex-wrap items-center justify-between gap-3 scroll-mt-6"
        id="may-computer"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            <MonitorIcon className="size-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold">
              Machine virtuelle partagée
            </h3>
            <p className="text-xs text-muted-foreground">
              L&apos;état, les fichiers temporaires (1 Go / 7 j), le journal et
              l&apos;effacement sont désormais regroupés pour {assistantName},
              Agent et Plan.
            </p>
          </div>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/settings?tab=computer">Ouvrir Machine virtuelle</Link>
        </Button>
      </section>

      <section className="surface-card space-y-4 scroll-mt-6" id="may-data">
        <div>
          <h3 className="text-base font-semibold">
            Données {assistantName}, export et réinitialisation
          </h3>
          <p className="text-xs text-muted-foreground">
            État actuel : <strong>{settings.lifecycleState}</strong>
            {settings.graceEndsAt
              ? ` · fin du délai de grâce le ${new Date(settings.graceEndsAt).toLocaleDateString("fr-FR")}`
              : ""}
            .
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={onExport} size="sm" type="button" variant="outline">
            <Download className="mr-1.5 size-4" />
            Exporter toutes mes données {assistantName} (JSON)
          </Button>
        </div>

        <div className="surface-muted flex flex-wrap items-center justify-between gap-3 p-3">
          <p className="text-xs text-muted-foreground">
            La réinitialisation complète de {assistantName} est désormais
            centralisée dans l&apos;onglet <strong>Gestion des données</strong>.
          </p>
          <Button asChild size="sm" variant="outline">
            <Link href="/settings?tab=data#data-may">
              Ouvrir Gestion des données
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}
