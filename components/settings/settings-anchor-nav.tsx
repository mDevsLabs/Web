"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export type AnchorItem = {
  id: string;
  label: string;
};

/**
 * Navigation des sections (« Sur cette page ») de l'onglet actif des paramètres.
 *
 * Deux présentations synchronisées au défilement de `[data-scroll-root]` (desktop)
 * ou de `window` (mobile/tablette) :
 * - `sidebar` : colonne fixe à droite sur grand écran (`lg:`), toujours visible
 *   simultanément avec le menu des catégories à gauche ;
 * - `bar` : ruban sticky horizontal compact sous `lg`.
 */
export function SettingsAnchorNav({
  items,
  variant = "sidebar",
}: {
  items: AnchorItem[];
  variant?: "bar" | "sidebar";
}) {
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? "");

  // Réinitialise la sélection quand la liste d'ancres change (changement d'onglet)
  useEffect(() => {
    setActiveId(items[0]?.id ?? "");
  }, [items]);

  useEffect(() => {
    if (items.length === 0) {
      return;
    }
    const root = document.querySelector<HTMLElement>("[data-scroll-root]");
    const resolveScrollTarget = () => {
      if (!root) return null;
      const style = window.getComputedStyle(root);
      const isScrollableY =
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        root.clientHeight > 0 &&
        root.scrollHeight >= root.clientHeight;
      return isScrollableY ? root : null;
    };

    let raf = 0;
    const update = () => {
      const defilant = resolveScrollTarget();
      const rootTop = defilant ? defilant.getBoundingClientRect().top : 0;
      const offset = defilant ? 120 : 160;
      let current = items[0].id;
      for (const item of items) {
        const el = document.getElementById(item.id);
        if (!el) {
          continue;
        }
        const top = el.getBoundingClientRect().top - rootTop;
        if (top <= offset) {
          current = item.id;
        } else {
          break;
        }
      }
      setActiveId(current);
    };

    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };

    root?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    update();

    return () => {
      root?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [items]);

  if (items.length === 0) {
    return null;
  }

  const handleClick = (id: string) => {
    const el = document.getElementById(id);
    if (!el) {
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveId(id);
  };

  if (variant === "bar") {
    return (
      <nav
        aria-label="Sous-sections"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        data-testid="settings-anchor-bar"
      >
        {items.map((item) => (
          <button
            className="chip shrink-0 text-[11px]"
            data-active={activeId === item.id ? "true" : undefined}
            key={item.id}
            onClick={() => handleClick(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </nav>
    );
  }

  return (
    <div className="surface-card p-3" data-testid="settings-anchor-nav">
      <nav aria-label="Sous-sections" className="flex flex-col gap-0.5">
        <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
          Sur cette page
        </p>
        {items.map((item) => {
          const isActive = activeId === item.id;
          return (
            <button
              aria-current={isActive ? "location" : undefined}
              className={cn(
                "rounded-lg border-l-2 px-2.5 py-1.5 text-left text-[11px] leading-snug transition-colors cursor-pointer",
                isActive
                  ? "border-foreground bg-muted text-foreground font-semibold"
                  : "border-transparent text-muted-foreground font-medium hover:bg-muted/50 hover:text-foreground"
              )}
              key={item.id}
              onClick={() => handleClick(item.id)}
              type="button"
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
