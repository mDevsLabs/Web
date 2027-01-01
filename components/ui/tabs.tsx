"use client";

import {
  Tabs as MdevsTabs,
  type TabsProps,
} from "@mdevs/ui/primitives/tabs";
import { MdevsIsland } from "@/components/ui/mdevs-island";

/**
 * Onglets accessibles `@mdevs/ui` encapsulés dans `MdevsIsland`
 * (variante achromatique `chatgpt`).
 */
export function Tabs(props: TabsProps) {
  return (
    <MdevsIsland>
      <MdevsTabs {...props} />
    </MdevsIsland>
  );
}

export type { TabsProps };
