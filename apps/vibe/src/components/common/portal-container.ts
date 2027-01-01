import { useEffect, useState } from "react";

export function useVibePortalContainer(): HTMLElement | null {
  const [container, setContainer] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setContainer(
      document.querySelector<HTMLElement>("[data-vibe-root]") ??
        document.querySelector<HTMLElement>(".vibe-root") ??
        document.body
    );
  }, []);

  return container;
}
