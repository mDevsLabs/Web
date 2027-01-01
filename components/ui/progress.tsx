"use client";

import {
  Progress as MdevsProgress,
  type ProgressProps,
} from "@mdevs/ui/primitives/progress";
import { MdevsIsland } from "@/components/ui/mdevs-island";

/**
 * Barre de progression accessible `@mdevs/ui` encapsulée dans `MdevsIsland`.
 */
export function Progress(props: ProgressProps) {
  return (
    <MdevsIsland>
      <MdevsProgress {...props} />
    </MdevsIsland>
  );
}

export type { ProgressProps };
