"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useIdle, usePageVisible } from "@/hooks/use-idle";
import type {
  MayComputerLiveStateDTO,
  MayComputerUserInputPayload,
} from "@/lib/may/computer/constants";

/**
 * Synchronisation adaptative de l'état live et du terminal de la VM partagée.
 *
 * - Pause totale lorsque l'onglet est masqué ou l'utilisateur inactif (`useIdle`).
 * - Panneau fermé : polling espacé (120 s au repos, 10 s si session active).
 * - Panneau ouvert en veille : 15 s.
 * - Panneau ouvert avec session active ou contrôle terminal utilisateur : 2 s.
 */
export function useComputerLive(params: {
  apiBase?: "/api/computer" | "/api/may/computer";
  chatId?: string;
  enabled: boolean;
  includeTerminal?: boolean;
  panelOpen: boolean;
}) {
  const apiBase = params.apiBase ?? "/api/computer";
  const isVisible = usePageVisible();
  const isIdle = useIdle();

  const [live, setLive] = useState<MayComputerLiveStateDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusyAction, setIsBusyAction] = useState(false);

  const liveInFlightRef = useRef<string | null>(null);
  const pendingRefetchRef = useRef(false);
  const currentKeyRef = useRef<string>("");
  const hasLoadedRef = useRef(false);

  const includeTerminal = params.includeTerminal ?? params.panelOpen;
  const requestKey = `${apiBase}|${params.chatId ?? ""}|${includeTerminal ? "1" : "0"}`;
  currentKeyRef.current = requestKey;

  const fetchLive = useCallback(async () => {
    if (!params.enabled) return;
    // BUG-28 : mémoriser la clé en vol ; si les paramètres changent pendant
    // le fetch, programmer un refetch immédiat dès la résolution.
    if (liveInFlightRef.current !== null) {
      if (liveInFlightRef.current !== requestKey) {
        pendingRefetchRef.current = true;
      }
      return;
    }
    const startedKey = requestKey;
    liveInFlightRef.current = startedKey;
    try {
      const search = new URLSearchParams();
      if (includeTerminal) {
        search.set("includeTerminal", "1");
      }
      if (params.chatId) search.set("chatId", params.chatId);
      const qs = search.toString() ? `?${search.toString()}` : "";
      const res = await fetch(`${apiBase}/live${qs}`, { cache: "no-store" });
      if (currentKeyRef.current !== startedKey) {
        return;
      }
      if (res.status === 403 || res.status === 401) {
        setError(null);
        return;
      }
      if (!res.ok) {
        setError("Impossible de lire l'état du terminal de la VM.");
        return;
      }
      const data = (await res.json()) as MayComputerLiveStateDTO;
      if (currentKeyRef.current !== startedKey) {
        return;
      }
      setLive(data);
      setError(null);
    } catch {
      if (currentKeyRef.current === startedKey) {
        setError("Connexion à la VM interrompue.");
      }
    } finally {
      const needsRefetch =
        pendingRefetchRef.current || currentKeyRef.current !== startedKey;
      liveInFlightRef.current = null;
      pendingRefetchRef.current = false;
      if (currentKeyRef.current === startedKey) {
        setLoading(false);
      }
      if (needsRefetch && params.enabled) {
        queueMicrotask(() => {
          void fetchLive();
        });
      }
    }
  }, [apiBase, includeTerminal, params.chatId, params.enabled, requestKey]);

  useEffect(() => {
    if (!params.enabled) return;
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      setLoading(true);
    }
    void fetchLive();
  }, [fetchLive, params.enabled]);

  useEffect(() => {
    if (!params.enabled || typeof window === "undefined") return;
    if (!isVisible || isIdle) return;

    const sessionHot =
      live?.session?.status === "active" ||
      live?.session?.status === "starting" ||
      live?.session?.status === "queued" ||
      live?.controlOwner === "user";

    const intervalMs = params.panelOpen
      ? sessionHot
        ? 2000
        : 15_000
      : sessionHot
        ? 10_000
        : 120_000;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLive();
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    fetchLive,
    isIdle,
    isVisible,
    live?.controlOwner,
    live?.session?.status,
    params.enabled,
    params.panelOpen,
  ]);

  const takeControl = useCallback(
    async (reason?: string) => {
      setIsBusyAction(true);
      try {
        const res = await fetch(`${apiBase}/control`, {
          body: JSON.stringify({
            action: "take_over",
            chatId: params.chatId,
            reason,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const data = (await res.json().catch(() => ({}))) as {
          message?: string;
          ok?: boolean;
        };
        if (!res.ok || !data.ok) {
          toast.error(
            data.message ?? "Impossible de prendre le contrôle du terminal."
          );
          return false;
        }
        toast.success("Contrôle du terminal pris : l'IA est en pause.");
        await fetchLive();
        return true;
      } catch {
        toast.error("Erreur réseau lors de la prise de contrôle du terminal.");
        return false;
      } finally {
        setIsBusyAction(false);
      }
    },
    [apiBase, fetchLive, params.chatId]
  );

  const releaseControl = useCallback(
    async (summary?: string) => {
      setIsBusyAction(true);
      try {
        const res = await fetch(`${apiBase}/control`, {
          body: JSON.stringify({
            action: "release",
            chatId: params.chatId,
            summary,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const data = (await res.json().catch(() => ({}))) as {
          message?: string;
          ok?: boolean;
        };
        if (!res.ok || !data.ok) {
          toast.error(data.message ?? "Impossible de rendre la main à l'IA.");
          return false;
        }
        toast.success("Main rendue à l'IA.");
        await fetchLive();
        return true;
      } catch {
        toast.error("Erreur réseau lors de la restitution du terminal.");
        return false;
      } finally {
        setIsBusyAction(false);
      }
    },
    [apiBase, fetchLive, params.chatId]
  );

  const sendInput = useCallback(
    async (input: MayComputerUserInputPayload) => {
      try {
        const res = await fetch(`${apiBase}/input`, {
          body: JSON.stringify({
            chatId: params.chatId,
            input,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const data = (await res.json().catch(() => ({}))) as {
          data?: Record<string, unknown>;
          message?: string;
          ok?: boolean;
        };
        if (!res.ok || !data.ok) {
          if (data.message) {
            toast.error(data.message);
          }
          return { message: data.message, ok: false as const };
        }
        void fetchLive();
        return { data: data.data, ok: true as const };
      } catch {
        toast.error("La commande n'a pas pu être transmise au terminal.");
        return { ok: false as const };
      }
    },
    [apiBase, fetchLive, params.chatId]
  );

  const cancelSession = useCallback(async () => {
    setIsBusyAction(true);
    try {
      const res = await fetch(`${apiBase}/cancel`, { method: "POST" });
      if (!res.ok) {
        toast.error("Impossible d'arrêter la session VM.");
        return false;
      }
      toast.success("Session VM arrêtée.");
      await fetchLive();
      return true;
    } catch {
      toast.error("Erreur réseau lors de l'arrêt de la session VM.");
      return false;
    } finally {
      setIsBusyAction(false);
    }
  }, [apiBase, fetchLive]);

  const refresh = useCallback(async () => {
    await fetchLive();
  }, [fetchLive]);

  return {
    cancelSession,
    error,
    isBusyAction,
    live,
    loading,
    refresh,
    releaseControl,
    sendInput,
    takeControl,
  };
}
