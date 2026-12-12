"use client";

import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";
import { MdevsIsland } from "@/components/ui/mdevs-island";
import { cn } from "@/lib/utils";

/**
 * Interrupteur booléen unifié des paramètres, adossé au style achromatique
 * `.md-switch` de `@mdevs/ui`.
 */
function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <MdevsIsland>
      <SwitchPrimitive.Root
        className={cn("md-switch shrink-0", className)}
        data-slot="switch"
        {...props}
      >
        <SwitchPrimitive.Thumb
          className="md-switch-thumb"
          data-slot="switch-thumb"
        />
      </SwitchPrimitive.Root>
    </MdevsIsland>
  );
}

export { Switch };
