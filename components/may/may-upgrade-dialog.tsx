"use client";

import Link from "next/link";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AGENT_UPGRADE_CTA,
  MAY_UPGRADE_DESCRIPTION,
  MAY_UPGRADE_TITLE,
} from "@/lib/agent/channel";
import { MAI_UPGRADE_URL } from "@/lib/constants";

/**
 * Dialogue d'upgrade affiché aux comptes Free au clic sur l'onglet May.
 * Aucun fil ni aucune donnée May ne sont créés avant souscription.
 */
export function MayUpgradeDialog({
  onOpenChange,
  open,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="items-center text-center sm:items-start sm:text-left">
          <div className="mb-2 flex items-center gap-3">
            <MayAvatar variant="header" />
            <DialogTitle className="text-lg font-semibold">
              {MAY_UPGRADE_TITLE}
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            {MAY_UPGRADE_DESCRIPTION}
          </DialogDescription>
        </DialogHeader>

        <ul className="surface-muted space-y-1.5 text-xs text-muted-foreground">
          <li>• Un fil unique infini synchronisé sur Web, Desktop et mobile</li>
          <li>• Briefing quotidien personnalisé et revue de vos plugins</li>
          <li>• Mémoire partagée, tâches de fond et réactions emoji</li>
          <li>• Toutes les fonctions May incluses dès Plus, Pro et Max</li>
        </ul>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            onClick={() => onOpenChange(false)}
            type="button"
            variant="ghost"
          >
            Plus tard
          </Button>
          <Button asChild>
            <Link href={MAI_UPGRADE_URL} onClick={() => onOpenChange(false)}>
              {AGENT_UPGRADE_CTA}
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
