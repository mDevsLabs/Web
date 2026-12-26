"use client";

import {
  KeyRoundIcon as KeyRound,
  SparklesIcon as Sparkles,
} from "@mdevs/icons";
import { Alert } from "@mdevs/ui/primitives/alert";
import { Badge } from "@mdevs/ui/primitives/badge";
import { Button } from "@mdevs/ui/primitives/button";
import { Input } from "@mdevs/ui/primitives/input";
import { type FormEvent, useEffect, useRef } from "react";
import { SiteModalShell } from "./site-modal-shell";

interface UpgradeCodeDialogProps {
  code: string;
  error: string;
  onClose: () => void;
  onCodeChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void | Promise<void>;
  open: boolean;
  targetPlanName?: string | null;
  upgrading: boolean;
}

export function UpgradeCodeDialog({
  open,
  targetPlanName,
  code,
  error,
  upgrading,
  onCodeChange,
  onClose,
  onSubmit,
}: UpgradeCodeDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  return (
    <SiteModalShell
      accentClassName="from-zinc-900 via-zinc-900 to-zinc-900"
      disabled={upgrading}
      labelId="upgrade-code-dialog-title"
      onClose={onClose}
      open={open}
    >
      <div className="p-6 md:p-7 space-y-5">
        <div className="flex items-start gap-3.5 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-zinc-100 text-zinc-900 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className="text-lg font-black text-slate-900 tracking-tight"
                id="upgrade-code-dialog-title"
              >
                Activer un Code d&apos;Upgrade
              </h2>
              {targetPlanName && <Badge tone="accent">{targetPlanName}</Badge>}
            </div>
            <p className="text-sm text-slate-600 mt-1">
              Saisissez un code d&apos;accès Plus, Pro ou Max pour augmenter
              immédiatement votre forfait mAI.
            </p>
          </div>
        </div>

        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <label
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5"
              htmlFor="pricing-upgrade-code-input"
            >
              Code d&apos;accès
            </label>
            <Input
              autoComplete="off"
              className="!px-4 !py-3 !rounded-2xl bg-slate-50 border-slate-300 text-sm text-slate-900 placeholder-slate-400 uppercase tracking-wider font-mono"
              disabled={upgrading}
              id="pricing-upgrade-code-input"
              onChange={(event) =>
                onCodeChange(event.target.value.toUpperCase())
              }
              placeholder="CODE-XXXX"
              ref={inputRef}
              type="text"
              value={code}
            />
          </div>

          {error && (
            <Alert live tone="danger">
              {error}
            </Alert>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
            <Button disabled={upgrading} onClick={onClose} variant="outline">
              Annuler
            </Button>
            <Button
              className="!bg-zinc-900 hover:!bg-zinc-700 text-white"
              disabled={upgrading}
              loading={upgrading}
              type="submit"
              variant="solid"
            >
              {!upgrading && <Sparkles className="w-4 h-4" />}
              {upgrading ? "Activation…" : "Activer"}
            </Button>
          </div>
        </form>
      </div>
    </SiteModalShell>
  );
}
