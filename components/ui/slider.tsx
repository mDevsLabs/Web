"use client";

import {
  RangeSlider as MdevsRangeSlider,
  type RangeSliderProps,
} from "@mdevs/ui/primitives/range-slider";
import type * as React from "react";
import { MdevsIsland } from "@/components/ui/mdevs-island";
import { cn } from "@/lib/utils";

/**
 * Curseur de plage `@mdevs/ui` encapsulé dans `MdevsIsland` (variante
 * achromatique `chatgpt`, sans verre).
 */
export function RangeSlider(props: RangeSliderProps) {
  return (
    <MdevsIsland>
      <MdevsRangeSlider {...props} />
    </MdevsIsland>
  );
}

/**
 * Variante compacte sans label visible obligatoire (pour barres audio,
 * égaliseur, volume), stylée avec la classe `.md-range` de `@mdevs/ui`.
 */
export function Slider({
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <MdevsIsland>
      <input
        className={cn("md-range cursor-pointer accent-primary", className)}
        type="range"
        {...props}
      />
    </MdevsIsland>
  );
}
