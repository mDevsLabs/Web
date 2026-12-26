"use client";

import { ArrowUpIcon as ArrowUp } from "@mdevs/icons";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

export function BackToTop() {
  const [isVisible, setIsVisible] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  useEffect(() => {
    const toggleVisibility = () => {
      if (window.scrollY > 300) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
      }
    };

    const handler = (e: Event) => {
      setBannerOpen((e as CustomEvent<{ open: boolean }>).detail.open);
    };
    const onAssistantToggle = (e: Event) => {
      setAssistantOpen((e as CustomEvent<{ open: boolean }>).detail.open);
    };

    window.addEventListener("scroll", toggleVisibility);
    window.addEventListener("mai:cookie-banner", handler);
    window.addEventListener("mai:site-assistant-toggle", onAssistantToggle);
    toggleVisibility();
    return () => {
      window.removeEventListener("scroll", toggleVisibility);
      window.removeEventListener("mai:cookie-banner", handler);
      window.removeEventListener(
        "mai:site-assistant-toggle",
        onAssistantToggle
      );
    };
  }, []);

  const scrollToTop = () => {
    window.scrollTo({
      behavior: "smooth",
      top: 0,
    });
  };

  // Masqué pendant le bandeau cookies ou mAI Assistant ; placé au-dessus du bouton mAI Assistant.
  return (
    <AnimatePresence>
      {isVisible && !bannerOpen && !assistantOpen && (
        <motion.button
          animate={{ opacity: 1, scale: 1, y: 0 }}
          aria-label="Remonter en haut"
          className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+4.5rem)] z-30 flex h-11 w-11 items-center justify-center rounded-full border border-zinc-300 bg-white text-zinc-900 shadow-sm transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          exit={{ opacity: 0, scale: 0.9, y: 12 }}
          initial={{ opacity: 0, scale: 0.9, y: 12 }}
          onClick={scrollToTop}
          type="button"
        >
          <ArrowUp aria-hidden="true" className="h-4 w-4" />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
