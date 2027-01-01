"use client";

import {
  SegmentedControl as MdevsSegmentedControl,
  type SegmentedControlProps,
} from "@mdevs/ui/primitives/segmented-control";
import { MdevsIsland } from "@/components/ui/mdevs-island";

/**
 * Sélecteur segmenté accessible `@mdevs/ui` encapsulé dans `MdevsIsland`.
 */
export function SegmentedControl(props: SegmentedControlProps) {
  return (
    <MdevsIsland>
      <MdevsSegmentedControl {...props} />
    </MdevsIsland>
  );
}

export type { SegmentedControlProps };
