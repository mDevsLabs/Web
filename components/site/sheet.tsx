"use client";

import { Drawer } from "@mdevs/ui/primitives/drawer";
import type { ReactNode } from "react";
import { useSitePortalContainer } from "@/components/site/ui/portal-container";

interface SheetProps {
  children: ReactNode;
  className?: string;
  label?: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

export function Sheet({
  open,
  onOpenChange,
  children,
  className = "",
  label = "Panneau",
}: SheetProps) {
  const portalContainer = useSitePortalContainer();

  return (
    <Drawer
      className={`!inset-x-0 !bottom-0 !rounded-b-none !rounded-t-sheet !p-0 !gap-0 !bg-white !border-t !border-zinc-200 max-h-[85dvh] md:hidden ${className}`}
      closeLabel="Fermer"
      container={portalContainer}
      onOpenChange={onOpenChange}
      open={open}
      side="bottom"
      title={label}
    >
      <div className="flex-1 overflow-y-auto overscroll-contain bg-white pb-safe-sheet pt-2">
        {children}
      </div>
    </Drawer>
  );
}
