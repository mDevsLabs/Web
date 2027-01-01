"use client";

import {
  ChevronLeftIcon as ChevronLeft,
  ChevronRightIcon as ChevronRight,
  SendIcon as Send,
} from "@mdevs/icons";
import { Button } from "@mdevs/ui/primitives/button";
import type { TicketStep } from "@/components/site/support/ticket-form/ticket-form-types";
import { WIZARD_STEPS } from "@/components/site/support/ticket-form/ticket-form-types";

export function TicketWizardFooter({
  step,
  submitting,
  uploading,
  onBack,
  onNext,
}: {
  step: TicketStep;
  submitting: boolean;
  uploading: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <>
      <div className="flex flex-col-reverse items-center justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row">
        <Button
          className="w-full sm:w-auto text-xs font-bold gap-2"
          disabled={step === 0 || submitting}
          onClick={onBack}
          variant="ghost"
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" /> Retour
        </Button>
        {step < WIZARD_STEPS.length - 1 ? (
          <Button
            className="w-full sm:w-auto text-xs font-bold gap-2"
            disabled={uploading}
            onClick={onNext}
            variant="solid"
          >
            Continuer <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            className="w-full sm:w-auto text-sm font-bold gap-2 px-8"
            disabled={uploading}
            loading={submitting}
            size="lg"
            type="submit"
            variant="solid"
          >
            {submitting ? (
              "Enregistrement…"
            ) : (
              <>
                <Send aria-hidden="true" className="h-4 w-4" /> Envoyer au
                support mAI
              </>
            )}
          </Button>
        )}
      </div>
      <p className="text-center text-[11px] text-slate-400">
        Les tickets inactifs sont supprimés après 365 jours (purge Z1 incluse).
      </p>
    </>
  );
}
