"use client";

import { ChevronLeftIcon as ChevronLeft, ChevronRightIcon as ChevronRight, SendIcon as Send } from "@mdevs/icons";
import { Button } from "@mdevs/ui/primitives/button";
import type { TicketStep } from "@/components/support/ticket-form/ticket-form-types";
import { WIZARD_STEPS } from "@/components/support/ticket-form/ticket-form-types";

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
          variant="ghost"
          onClick={onBack}
          disabled={step === 0 || submitting}
          className="w-full sm:w-auto text-xs font-bold gap-2"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Retour
        </Button>
        {step < WIZARD_STEPS.length - 1 ? (
          <Button
            variant="solid"
            onClick={onNext}
            disabled={uploading}
            className="w-full sm:w-auto text-xs font-bold gap-2"
          >
            Continuer <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : (
          <Button
            type="submit"
            variant="solid"
            size="lg"
            loading={submitting}
            disabled={uploading}
            className="w-full sm:w-auto text-sm font-bold gap-2 px-8"
          >
            {submitting ? (
              "Enregistrement…"
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden="true" /> Envoyer au support mAI
              </>
            )}
          </Button>
        )}
      </div>
      <p className="text-center text-[11px] text-slate-400">Les tickets inactifs sont supprimés après 365 jours (purge Z1 incluse).</p>
    </>
  );
}
