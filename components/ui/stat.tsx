"use client";

import {
  Stat as MdevsStat,
  type StatProps,
} from "@mdevs/ui/primitives/stat";
import { MdevsIsland } from "@/components/ui/mdevs-island";

/**
 * Carte statistique `@mdevs/ui` encapsulée dans `MdevsIsland`.
 */
export function Stat(props: StatProps) {
  return (
    <MdevsIsland>
      <MdevsStat {...props} />
    </MdevsIsland>
  );
}

export type { StatProps };
