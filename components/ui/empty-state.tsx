"use client";

import {
  EmptyState as MdevsEmptyState,
  type EmptyStateProps,
} from "@mdevs/ui/primitives/empty-state";
import { MdevsIsland } from "@/components/ui/mdevs-island";

/**
 * État vide harmonisé `@mdevs/ui` encapsulé dans `MdevsIsland`.
 */
export function EmptyState(props: EmptyStateProps) {
  return (
    <MdevsIsland>
      <MdevsEmptyState {...props} />
    </MdevsIsland>
  );
}

export type { EmptyStateProps };
