"use client";

import { useEffect, useState } from "react";

/**
 * Retourne le nœud DOM racine `.site-root` pour monter les portails Radix
 * (`Dialog`, `Drawer`, `Popover`) à l'intérieur du scope CSS du Site et de ses
 * variables sombres/claires (`@mdevs/ui` + `site.css`).
 */
export function useSitePortalContainer(): HTMLElement | null {
  const [container, setContainer] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setContainer(document.querySelector<HTMLElement>(".site-root"));
  }, []);

  return container;
}
