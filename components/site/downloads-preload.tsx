"use client";

import { getImageProps } from "next/image";
import { useEffect } from "react";
import { DESKTOP_APP } from "@/lib/site/downloads-data";

let preloaded = false;

function triggerPreload() {
  if (preloaded || typeof window === "undefined") {
    return;
  }
  preloaded = true;

  const { props } = getImageProps({
    alt: DESKTOP_APP.name,
    height: 720,
    src: DESKTOP_APP.image,
    width: 1280,
  });

  // Charge l'URL exacte optimisée par next/image pour un hit cache immédiat
  // à l'arrivée sur /site/downloads.
  const img = new window.Image();
  img.decoding = "async";
  if (props.sizes) {
    img.sizes = props.sizes;
  }
  if (props.srcSet) {
    img.srcset = props.srcSet;
  }
  img.src = props.src;
}

export function DownloadsImagePreload() {
  useEffect(() => {
    const isDownloadsLink = (target: EventTarget | null) => {
      if (!(target instanceof Element)) {
        return false;
      }
      const link = target.closest("a[href]");
      if (!link) {
        return false;
      }
      const href = link.getAttribute("href") ?? "";
      return href === "/downloads" || href === "/site/downloads";
    };

    const onIntent = (event: Event) => {
      if (isDownloadsLink(event.target)) {
        triggerPreload();
      }
    };

    document.addEventListener("pointerenter", onIntent, true);
    document.addEventListener("focusin", onIntent, true);

    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    let cancelIdle: (() => void) | undefined;

    if (!connection?.saveData) {
      if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(() => triggerPreload(), {
          timeout: 3000,
        });
        cancelIdle = () => window.cancelIdleCallback(id);
      } else {
        const id = window.setTimeout(triggerPreload, 1200);
        cancelIdle = () => window.clearTimeout(id);
      }
    }

    return () => {
      document.removeEventListener("pointerenter", onIntent, true);
      document.removeEventListener("focusin", onIntent, true);
      cancelIdle?.();
    };
  }, []);

  return null;
}
