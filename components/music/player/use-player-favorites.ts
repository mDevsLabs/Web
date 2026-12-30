"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import type { MusicTrackDTO } from "@/lib/music/types";

/**
 * État optimiste des favoris mAI Music partagé par le lecteur global et les
 * panneaux d'écoute / assistant.
 */
export function usePlayerFavorites() {
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const favoriteIdsRef = useRef(favoriteIds);
  favoriteIdsRef.current = favoriteIds;
  // BUG-55 : sérialisation par piste (dernier état intentionnel + jeton) pour
  // éviter les désynchronisations UI/serveur lors de clics rapides.
  const toggleSeqRef = useRef(new Map<string, number>());
  const inFlightQueueRef = useRef(new Map<string, Promise<void>>());

  const applyFavoriteChanges = useCallback(
    (changes: readonly { favorite: boolean; trackId: string }[]) => {
      if (changes.length === 0) return;
      setFavoriteIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const item of changes) {
          if (item.favorite && !next.has(item.trackId)) {
            next.add(item.trackId);
            changed = true;
          } else if (!item.favorite && next.has(item.trackId)) {
            next.delete(item.trackId);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const registerFavoriteStates = useCallback(
    (tracks: readonly MusicTrackDTO[]) => {
      setFavoriteIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const t of tracks) {
          if (t.isFavorite === true && !next.has(t.id)) {
            next.add(t.id);
            changed = true;
          } else if (t.isFavorite === false && next.has(t.id)) {
            next.delete(t.id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const toggleFavorite = useCallback(async (trackId: string) => {
    // BUG-55 : calcul hors de l'updater React (aucun effet de bord dans setState)
    const currentlyFavorite = favoriteIdsRef.current.has(trackId);
    const nextState = !currentlyFavorite;
    const seq = (toggleSeqRef.current.get(trackId) ?? 0) + 1;
    toggleSeqRef.current.set(trackId, seq);

    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (nextState) next.add(trackId);
      else next.delete(trackId);
      favoriteIdsRef.current = next;
      return next;
    });

    const prevTask = inFlightQueueRef.current.get(trackId) ?? Promise.resolve();
    const run = prevTask.then(async () => {
      try {
        const res = await fetch("/api/music/favorites", {
          body: JSON.stringify({ favorite: nextState, trackId }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        if (!res.ok) {
          throw new Error("favorite_failed");
        }
      } catch {
        // Ne rollback que si aucun clic plus récent n'a modifié cette piste.
        if (toggleSeqRef.current.get(trackId) === seq) {
          setFavoriteIds((prev) => {
            const reverted = new Set(prev);
            if (nextState) reverted.delete(trackId);
            else reverted.add(trackId);
            favoriteIdsRef.current = reverted;
            return reverted;
          });
        }
        toast.error("Impossible de mettre à jour ce favori.");
      }
    });
    inFlightQueueRef.current.set(trackId, run);
    await run;
  }, []);

  return {
    applyFavoriteChanges,
    favoriteIds,
    registerFavoriteStates,
    toggleFavorite,
  };
}
