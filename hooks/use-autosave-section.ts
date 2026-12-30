"use client";

/**
 * Enregistrement automatique d'une section de réglages.
 *
 * Une section (Vibe, Recherche, Pages) expose une dizaine de contrôles.
 * Les câbler un par un à l'enregistrement produit autant de code que de
 * réglages, et l'oubli d'un seul est silencieux : le contrôle semble
 * marcher, la valeur ne part jamais.
 *
 * Le hook surveille donc l'ENSEMBLE des valeurs de la section : dès qu'une
 * seule change, la section est écrite. Les modifications rapprochées sont
 * regroupées (un curseur déplacé produit une seule écriture, pas dix), et
 * l'annulation réécrit la valeur précédente.
 *
 * L'interface est remise dans son état initial par l'appelant, via
 * `apply` : le hook ne connaît pas les cases à cocher, seulement les
 * valeurs.
 */

import { useEffect, useMemo, useRef } from "react";
import { useAutosavePreference } from "@/hooks/use-autosave-preference";

export type AutosaveSectionOptions<T> = {
  /** Valeurs surveillées par la section. */
  values: T;
  /** Écrit les valeurs côté serveur. */
  write: (values: T) => Promise<unknown>;
  /** Remet l'interface dans l'état de ces valeurs. */
  apply: (values: T) => void;
  /**
   * Délai de regroupement des modifications, en millisecondes.
   *
   * Un texte saisi au clavier produit une modification par frappe : sans
   * regroupement, chaque lettre serait une écriture.
   */
  delay?: number;
  /** L'enregistrement est-il possible ? */
  enabled?: boolean;
  /** Message affiché une fois l'écriture réussie. */
  successMessage?: string;
  /** Message affiché si l'écriture échoue. */
  errorMessage?: string;
};

export function useAutosaveSection<T>({
  values,
  write,
  apply,
  delay = 600,
  enabled = true,
  successMessage = "Paramètres enregistrés",
  errorMessage,
}: AutosaveSectionOptions<T>) {
  const { save } = useAutosavePreference<T>({
    errorMessage,
    successMessage,
    write: async (corps) => {
      await write(corps);
    },
  });
  // La clé d'un instantané sert à savoir si quelque chose a changé. La
  // sérialisation doit être stable : les valeurs sont des primitives.
  const cle = useMemo(() => JSON.stringify(values), [values]);

  const cleEnregistree = useRef<string>("");
  const valeursEnregistrees = useRef<T | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ cle: string; values: T } | null>(null);
  const inFlightRef = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const saveRef = useRef(save);
  saveRef.current = save;

  // BUG-20 : file séquencée (une écriture en vol à la fois, dernière valeur
  // gagne), `cleEnregistree` mise à jour uniquement APRÈS succès réel.
  const flushQueue = useRef(async () => {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    try {
      while (pendingRef.current) {
        const next = pendingRef.current;
        pendingRef.current = null;
        if (next.cle === cleEnregistree.current) {
          continue;
        }
        const precedente = valeursEnregistrees.current;
        const ok = await saveRef.current(next.values, () => {
          if (!precedente) {
            return;
          }
          applyRef.current(precedente);
          pendingRef.current = null;
          valeursEnregistrees.current = precedente;
          cleEnregistree.current = JSON.stringify(precedente);
          void saveRef.current(precedente, () => {});
        });
        if (ok) {
          valeursEnregistrees.current = next.values;
          cleEnregistree.current = next.cle;
        } else {
          // Conserve la référence précédente pour ne jamais marquer « enregistré »
          // un état en échec : l'utilisateur peut retenter ou éditer.
          break;
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    // Premier passage : les valeurs viennent d'être chargées, elles ne sont pas
    // modifiées. On les note comme référence, sans rien écrire.
    if (cleEnregistree.current === "") {
      cleEnregistree.current = cle;
      valeursEnregistrees.current = values;
      return;
    }

    if (cle === cleEnregistree.current) {
      pendingRef.current = null;
      return;
    }

    pendingRef.current = { cle, values };
    if (minuteur.current) {
      clearTimeout(minuteur.current);
    }

    minuteur.current = setTimeout(() => {
      minuteur.current = null;
      void flushQueue.current();
    }, delay);

    return () => {
      if (minuteur.current) {
        clearTimeout(minuteur.current);
        minuteur.current = null;
      }
    };
  }, [cle, values, enabled, delay]);

  // BUG-20 : flush au démontage et à `pagehide` pour ne pas perdre une
  // modification dans la fenêtre de debounce.
  useEffect(() => {
    const onPageHide = () => {
      if (minuteur.current) {
        clearTimeout(minuteur.current);
        minuteur.current = null;
      }
      if (pendingRef.current) {
        void flushQueue.current();
      }
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      onPageHide();
    };
  }, []);
}
