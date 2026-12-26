"use client";

import { Dialog } from "@mdevs/ui/primitives/dialog";
import type { ReactNode } from "react";
import { useSitePortalContainer } from "@/components/site/ui/portal-container";

interface SiteModalShellProps {
  accentClassName?: string;
  children: ReactNode;
  disabled?: boolean;
  labelId: string;
  onClose: () => void;
  open: boolean;
  title?: string;
}

/**
 * Conteneur modal adossé à `@mdevs/ui` (`Dialog`) et monté dans `.site-root`
 * afin de préserver les jetons Liquid Glass et le thème clair/sombre du Site.
 */
export function SiteModalShell({
  open,
  onClose,
  disabled = false,
  labelId,
  accentClassName = "from-zinc-900 via-zinc-700 to-zinc-900",
  title = "",
  children,
}: SiteModalShellProps) {
  const portalContainer = useSitePortalContainer();

  return (
    <Dialog
      aria-labelledby={labelId}
      className="!p-0 !gap-0 !max-w-md w-full !rounded-3xl border-slate-200/80 shadow-2xl overflow-hidden"
      closeLabel="Fermer la fenêtre"
      container={portalContainer}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !disabled) {
          onClose();
        }
      }}
      open={open}
      title={title}
    >
      <div className={`h-1.5 w-full bg-gradient-to-r ${accentClassName}`} />
      {children}
    </Dialog>
  );
}
