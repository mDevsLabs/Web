"use client";

import { useEffect, useState } from "react";

/**
 * Retourne le conteneur de portail `.site-root` s'il existe dans le document,
 * sinon `null` (le portail Radix se monte dans `document.body` sur le site autonome).
 */
export function useSitePortalContainer(): HTMLElement | null {
  const [container, setContainer] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setContainer(document.querySelector<HTMLElement>(".site-root"));
  }, []);

  return container;
}
