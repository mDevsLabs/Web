"use client";

import { useSyncExternalStore } from "react";
import { useEconomy } from "@/lib/resources/economy";

const MOUVEMENT_REDUIT = "(prefers-reduced-motion: reduce)";

function observerMouvement(notifier: () => void) {
  const media = window.matchMedia(MOUVEMENT_REDUIT);
  media.addEventListener("change", notifier);
  return () => media.removeEventListener("change", notifier);
}

function lireMouvementReduit() {
  return window.matchMedia(MOUVEMENT_REDUIT).matches;
}

function lireMouvementReduitServeur() {
  return true;
}

export function useEffetsQuizzly(): boolean {
  const { isEconomy } = useEconomy();
  const mouvementReduit = useSyncExternalStore(
    observerMouvement,
    lireMouvementReduit,
    lireMouvementReduitServeur
  );
  return !isEconomy && !mouvementReduit;
}
