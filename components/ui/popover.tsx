"use client";

import { Popover } from "radix-ui";
import { mdevsScopeProps, useMdevsTheme } from "@/components/ui/mdevs-island";
import { cn } from "@/lib/utils";

function PopoverRoot({ ...props }: React.ComponentProps<typeof Popover.Root>) {
  return <Popover.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({ ...props }: React.ComponentProps<typeof Popover.Trigger>) {
  return <Popover.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverAnchor({ ...props }: React.ComponentProps<typeof Popover.Anchor>) {
  return <Popover.Anchor data-slot="popover-anchor" {...props} />;
}

function resolvePopoverTheme(
  className: string | undefined,
  fallbackTheme: "light" | "dark"
): "light" | "dark" {
  if (!className) return fallbackTheme;
  const tokens = className.trim().split(/\s+/);
  if (tokens.includes("light")) return "light";
  if (tokens.includes("dark")) return "dark";
  return fallbackTheme;
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof Popover.Content>) {
  const hostTheme = useMdevsTheme();
  const explicitTheme = props["data-md-theme" as keyof typeof props] as
    | "light"
    | "dark"
    | undefined;
  const theme = explicitTheme ?? resolvePopoverTheme(className, hostTheme);
  return (
    <Popover.Portal>
      <Popover.Content
        align={align}
        className={cn("md-root md-popover z-[1060] outline-hidden", className)}
        data-slot="popover-content"
        sideOffset={sideOffset}
        {...mdevsScopeProps(theme)}
        {...props}
      />
    </Popover.Portal>
  );
}

export { PopoverRoot as Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
