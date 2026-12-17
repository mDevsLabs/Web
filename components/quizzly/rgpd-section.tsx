"use client";

import {
  DownloadIcon,
  ShieldCheckIcon,
  TrashIcon,
  UploadIcon,
} from "@mdevs/icons";
import { Button, Input } from "@mdevs/ui";
import { type ChangeEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { extractApiErrorMessage } from "@/lib/api/client-error";

export function RgpdQuizzlySection({ onUpdated }: { onUpdated: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  async function exporter() {
    setExporting(true);
    try {
      const response = await fetch("/api/quizzly/rgpd/export");
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(
          extractApiErrorMessage(payload) ??
            "Impossible d'exporter les données Quizzly."
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const lien = document.createElement("a");
      lien.href = url;
      lien.download = `quizzly-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      URL.revokeObjectURL(url);
      toast.success("Export JSON Quizzly téléchargé.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Impossible d'exporter les données Quizzly."
      );
    } finally {
      setExporting(false);
    }
  }

  async function importer(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    setImporting(true);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      const response = await fetch("/api/quizzly/rgpd/import", {
        body: JSON.stringify(parsed),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const recu = (await response.json().catch(() => null)) as {
        message?: string;
        restoredConversations?: number;
        restoredQuizzes?: number;
        restoredSrs?: number;
        restoredSyntheses?: number;
      } | null;
      if (!response.ok) {
        throw new Error(
          recu?.message || "L'importation de la sauvegarde a échoué."
        );
      }
      toast.success(
        `Sauvegarde restaurée (${recu?.restoredQuizzes ?? 0} cours, ${recu?.restoredSrs ?? 0} cartes SRS, ${recu?.restoredConversations ?? 0} fils Coach).`
      );
      onUpdated();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Fichier de sauvegarde JSON invalide."
      );
    } finally {
      setImporting(false);
    }
  }

  async function supprimer() {
    if (confirmation.trim() !== "SUPPRIMER QUIZZLY") {
      toast.error("Tape exactement SUPPRIMER QUIZZLY pour confirmer.");
      return;
    }
    setDeleting(true);
    try {
      const response = await fetch("/api/quizzly/rgpd/delete", {
        body: JSON.stringify({ confirmation: "SUPPRIMER QUIZZLY" }),
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      });
      const recu = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!response.ok) {
        throw new Error(
          recu?.message || "Impossible de supprimer les données Quizzly."
        );
      }
      setConfirmOpen(false);
      setConfirmation("");
      toast.success("Toutes tes données Quizzly ont été supprimées.");
      onUpdated();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Erreur lors de la suppression Quizzly."
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="surface-card flex flex-col gap-4">
      <div className="flex items-start gap-2.5">
        <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-info" />
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-foreground">
            Confidentialité et données personnelles (RGPD)
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Exporte l'intégralité de ton historique Quizzly en JSON, restaure
            tes cours, fiches et cartes SRS depuis une sauvegarde, ou efface
            toutes tes données Quizzly (ton compte mAI global reste intact).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          disabled={exporting}
          onClick={() => void exporter()}
          size="sm"
          type="button"
          variant="outline"
        >
          <DownloadIcon className="size-3.5" />
          <span>{exporting ? "Export…" : "Exporter mes données (JSON)"}</span>
        </Button>

        <Button
          disabled={importing}
          onClick={() => inputRef.current?.click()}
          size="sm"
          type="button"
          variant="outline"
        >
          <UploadIcon className="size-3.5" />
          <span>{importing ? "Import…" : "Importer une sauvegarde"}</span>
        </Button>
        <input
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void importer(e)}
          ref={inputRef}
          type="file"
        />

        <Button
          className="border-destructive/40 text-destructive hover:bg-destructive/10"
          onClick={() => setConfirmOpen((v) => !v)}
          size="sm"
          type="button"
          variant="outline"
        >
          <TrashIcon className="size-3.5" />
          <span>Effacer mes données Quizzly</span>
        </Button>
      </div>

      {confirmOpen ? (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 space-y-3">
          <p className="text-xs font-medium text-destructive">
            Action irréversible : progression, XP, gemmes, séries, cours
            importés, cartes SRS, classes et historiques du Coach Quizzly seront
            définitivement effacés. Tape{" "}
            <span className="font-semibold">SUPPRIMER QUIZZLY</span> pour
            confirmer.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Confirmation de suppression RGPD"
              className="max-w-xs bg-background text-xs"
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder="SUPPRIMER QUIZZLY"
              value={confirmation}
            />
            <Button
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleting || confirmation.trim() !== "SUPPRIMER QUIZZLY"}
              onClick={() => void supprimer()}
              size="sm"
              type="button"
              variant="solid"
            >
              {deleting ? "Suppression…" : "Confirmer l'effacement"}
            </Button>
            <Button
              onClick={() => {
                setConfirmOpen(false);
                setConfirmation("");
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Annuler
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
