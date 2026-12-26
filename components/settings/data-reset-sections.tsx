"use client";

import {
  GlobeIcon,
  Loader2Icon,
  MonitorIcon,
  SparklesIcon,
  TrashIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMayDisplayName } from "@/hooks/use-may-display-name";
import { useTier } from "@/hooks/use-tier";
import { MAY_COMPUTER_ERASE_CONFIRMATION } from "@/lib/may/computer/constants";

const RESET_MAY_PHRASE = "RÉINITIALISER MAY";

type ResetTarget = "may" | "vm" | "browser" | null;

/**
 * Sections destructives centralisées dans l'onglet « Gestion des données » :
 * - réinitialisation complète de May (`/api/may/reset`) ;
 * - effacement de l'espace de la machine virtuelle (`/api/computer/erase`) ;
 * - suppression des données du navigateur Cloud (`/api/computer/browser-data/clear`).
 */
export function DataResetSections() {
  const { isFree } = useTier();
  const assistantName = useMayDisplayName();
  const [target, setTarget] = useState<ResetTarget>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);

  const requiredPhrase =
    target === "may"
      ? RESET_MAY_PHRASE
      : target === "vm"
        ? MAY_COMPUTER_ERASE_CONFIRMATION
        : "SUPPRIMER";

  const closeDialog = () => {
    if (busy) return;
    setTarget(null);
    setConfirmation("");
  };

  const handleConfirm = async () => {
    if (!target || confirmation.trim() !== requiredPhrase) {
      return;
    }
    setBusy(true);
    try {
      if (target === "may") {
        const res = await fetch("/api/may/reset", {
          body: JSON.stringify({ confirmation: confirmation.trim() }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        if (!res.ok) {
          toast.error(`La réinitialisation de ${assistantName} a échoué.`);
          return;
        }
        toast.success(
          `Toutes les données de ${assistantName} ont été réinitialisées.`
        );
      } else if (target === "vm") {
        const res = await fetch("/api/computer/erase", {
          body: JSON.stringify({ confirmation: confirmation.trim() }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        if (!res.ok) {
          toast.error("Impossible d'effacer l'espace de la machine virtuelle.");
          return;
        }
        toast.success("L'espace de la machine virtuelle a été effacé.");
      } else {
        const res = await fetch("/api/computer/browser-data/clear", {
          method: "POST",
        });
        if (!res.ok) {
          toast.error(
            "Impossible de supprimer les données du navigateur Cloud."
          );
          return;
        }
        toast.success("Données du navigateur Cloud supprimées.");
      }
      setTarget(null);
      setConfirmation("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Réinitialisation de May */}
      <div
        className="surface-card flex flex-col gap-4 scroll-mt-6"
        id="data-may"
      >
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-destructive/10 p-2 text-destructive ring-1 ring-destructive/20">
            <SparklesIcon className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">
              {assistantName} (fil &amp; mémoire dédiée)
            </h3>
            <p className="text-xs text-muted-foreground">
              Supprime votre fil {assistantName}, ses réglages, briefings,
              centres d&apos;intérêt et revues. Vos autres discussions mAI
              restent intactes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={busy}
            onClick={() => {
              setConfirmation("");
              setTarget("may");
            }}
            size="sm"
            type="button"
            variant="destructive"
          >
            <TrashIcon className="size-4" />
            Réinitialiser {assistantName}
          </Button>
        </div>
      </div>

      {/* Réinitialisation de la VM */}
      <div
        className="surface-card flex flex-col gap-4 scroll-mt-6"
        id="data-vm"
      >
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-warning/10 p-2 text-warning ring-1 ring-warning/20">
            <MonitorIcon className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Machine virtuelle cloud
            </h3>
            <p className="text-xs text-muted-foreground">
              Efface tous les fichiers temporaires partagés entre{" "}
              {assistantName}, Agent et Plan, et arrête toute session active.
            </p>
          </div>
        </div>

        {isFree ? (
          <p className="surface-muted text-xs text-muted-foreground">
            La machine virtuelle cloud est réservée aux forfaits Plus, Pro et
            Max.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={busy}
              onClick={() => {
                setConfirmation("");
                setTarget("vm");
              }}
              size="sm"
              type="button"
              variant="destructive"
            >
              <TrashIcon className="size-4" />
              Effacer la machine virtuelle
            </Button>
          </div>
        )}
      </div>

      {/* Données du navigateur Cloud */}
      <div
        className="surface-card flex flex-col gap-4 scroll-mt-6"
        id="data-browser"
      >
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-info/10 p-2 text-info ring-1 ring-info/20">
            <GlobeIcon className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Données du navigateur Cloud
            </h3>
            <p className="text-xs text-muted-foreground">
              Supprime l&apos;historique de navigation (7 jours) et les fichiers
              téléchargés depuis le web sans effacer le reste de la machine
              virtuelle.
            </p>
          </div>
        </div>

        {isFree ? (
          <p className="surface-muted text-xs text-muted-foreground">
            Le navigateur Cloud est réservé aux forfaits Plus, Pro et Max.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={busy}
              onClick={() => {
                setConfirmation("");
                setTarget("browser");
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <TrashIcon className="size-4 text-destructive" />
              Supprimer les données du navigateur
            </Button>
          </div>
        )}
      </div>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        open={target !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {target === "may"
                ? `Réinitialiser complètement ${assistantName} ?`
                : target === "vm"
                  ? "Effacer l'espace de la machine virtuelle ?"
                  : "Supprimer les données du navigateur Cloud ?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {target === "may"
                ? `Toutes les données de ${assistantName} seront supprimées définitivement (fil, réglages, centres d'intérêt, briefings, revues, souvenirs créés par ${assistantName}).`
                : target === "vm"
                  ? "Tous les fichiers temporaires de la machine virtuelle seront supprimés immédiatement et toute session active sera arrêtée. Votre Bibliothèque mAI reste intacte."
                  : "L'historique de navigation des 7 derniers jours et les fichiers téléchargés par le navigateur Cloud seront définitivement supprimés."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="flex flex-col gap-2">
            <label
              className="text-xs font-medium text-muted-foreground"
              htmlFor="data-reset-confirmation"
            >
              Saisissez <span className="font-mono">{requiredPhrase}</span> pour
              confirmer.
            </label>
            <Input
              autoComplete="off"
              id="data-reset-confirmation"
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder={requiredPhrase}
              value={confirmation}
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={confirmation.trim() !== requiredPhrase || busy}
              onClick={(event) => {
                event.preventDefault();
                void handleConfirm();
              }}
            >
              {busy ? <Loader2Icon className="size-4 animate-spin" /> : null}
              Confirmer la suppression
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
