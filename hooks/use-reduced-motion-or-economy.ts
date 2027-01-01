"use client";

import { useSyncExternalStore } from "react";

/**
 * Store externe partagé pour détecter le mouvement réduit ou le mode économie
 * (`html[data-economy="true"]` ou `prefers-reduced-motion: reduce`).
 *
 * Un SEUL `MutationObserver` et un SEUL listener `matchMedia` vivent pour
 * toute la page, au lieu d'en instancier un par vignette (30+ pochettes sur
 * `/music`), réduisant le travail DOM et la pression mémoire au chargement.
 */

const listeners = new Set<() => void>();
let snapshot = false;
let teardown: (() => void) | null = null;

function computeSnapshot(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const prefersReduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;
  const economy =
    document.documentElement.getAttribute("data-economy") === "true";
  return prefersReduced || economy;
}

function notify() {
  const next = computeSnapshot();
  if (next === snapshot) {
    return;
  }
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function startObserving() {
  if (teardown || typeof window === "undefined") {
    return;
  }
  snapshot = computeSnapshot();
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", notify);
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, {
    attributeFilter: ["data-economy"],
    attributes: true,
  });
  teardown = () => {
    mq.removeEventListener("change", notify);
    observer.disconnect();
    teardown = null;
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  startObserving();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && teardown) {
      teardown();
    }
  };
}

function getSnapshot(): boolean {
  return snapshot;
}

function getServerSnapshot(): boolean {
  return false;
}

export function useReducedMotionOrEconomy(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
