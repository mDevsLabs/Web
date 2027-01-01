"use client";

import { ThemeProvider } from "@mdevs/ui/primitives/theme-provider";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useState } from "react";

/**
 * Le Site suit le thème de l'hôte (`next-themes`) et expose le contexte
 * `@mdevs/ui` afin que tous les portails (`Dialog`, `Drawer`, `Toast`)
 * héritent automatiquement du mode clair/sombre et des jetons Liquid Glass.
 */
export function SiteThemeSync({ children }: { children?: ReactNode }) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentTheme =
    mounted && resolvedTheme === "dark"
      ? ("dark" as const)
      : ("light" as const);

  useEffect(() => {
    const root = document.querySelector(".site-root");
    if (!root) return;
    const sombre = currentTheme === "dark";
    root.classList.toggle("dark", sombre);
    root.setAttribute("data-md-theme", currentTheme);
  }, [currentTheme]);

  if (!children) {
    return null;
  }

  return (
    <ThemeProvider
      className="contents"
      glass={false}
      theme={currentTheme}
      variant="chatgpt"
    >
      {children}
    </ThemeProvider>
  );
}
