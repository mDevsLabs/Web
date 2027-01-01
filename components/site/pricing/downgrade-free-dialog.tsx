"use client";

import {
  AlertTriangleIcon as AlertTriangle,
  ArrowRightIcon as ArrowRight,
} from "@mdevs/icons";
import { Alert } from "@mdevs/ui/primitives/alert";
import { Button } from "@mdevs/ui/primitives/button";
import { SiteModalShell } from "./site-modal-shell";

interface DowngradeFreeDialogProps {
  currentTierName: string;
  error: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  open: boolean;
  submitting: boolean;
}

export function DowngradeFreeDialog({
  open,
  currentTierName,
  error,
  submitting,
  onClose,
  onConfirm,
}: DowngradeFreeDialogProps) {
  return (
    <SiteModalShell
      accentClassName="from-slate-600 via-slate-700 to-slate-900"
      disabled={submitting}
      labelId="downgrade-free-dialog-title"
      onClose={onClose}
      open={open}
    >
      <div className="p-6 md:p-7 space-y-5">
        <div className="flex items-start gap-3.5 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2
              className="text-lg font-black text-slate-900 tracking-tight"
              id="downgrade-free-dialog-title"
            >
              Revenir au forfait Free ?
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Aucun code n&apos;est requis. Confirmez simplement le passage de{" "}
              <span className="font-bold text-slate-900">
                {currentTierName}
              </span>{" "}
              vers <span className="font-bold text-slate-900">Free</span>.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 space-y-1.5 leading-relaxed">
          <p className="font-bold text-slate-800">
            Ce qui change immédiatement :
          </p>
          <p>
            • Vos quotas hebdomadaires et de stockage repassent aux limites du
            forfait Free.
          </p>
          <p>
            • Les fonctionnalités réservées aux forfaits payants (mode Agent)
            sont désactivées.
          </p>
          <p>
            • Vos données existantes restent conservées et vous pourrez
            réactiver un code à tout moment.
          </p>
        </div>

        {error && (
          <Alert live tone="danger">
            {error}
          </Alert>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
          <Button disabled={submitting} onClick={onClose} variant="outline">
            Annuler
          </Button>
          <Button
            className="bg-slate-900 hover:bg-slate-800 text-white"
            disabled={submitting}
            loading={submitting}
            onClick={onConfirm}
            variant="solid"
          >
            {!submitting && <ArrowRight className="w-4 h-4" />}
            {submitting ? "Passage à Free…" : "Confirmer le retour à Free"}
          </Button>
        </div>
      </div>
    </SiteModalShell>
  );
}
