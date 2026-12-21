"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useIdle, usePageVisible } from "@/hooks/use-idle";
import type {
  MayComputerLiveStateDTO,
  MayComputerUserInputPayload,
} from "@/lib/may/computer/constants";

/**
 * Synchronisation adaptative de l'état live et de l'écran de la VM partagée.
 *
 * Optimisée pour Vercel Fluid Compute :
 * - Pause totale lorsque l'onglet est masqué ou l'utilisateur inactif (`useIdle`).
 * - Panneau fermé : polling espacé (30 s au repos, 10 s si session active).
 * - Panneau ouvert en veille : 15 s.
 * - Panneau ouvert avec session active ou contrôle utilisateur : 2 s pour `/live`
 *   et 1,5 s pour `/screen` avec `If-None-Match` / `ETag` (`304 Not Modified`).
 */
export function useComputerLive(params: {
  apiBase?: "/api/computer" | "/api/may/computer";
  chatId?: string;
  enabled: boolean;
  includeTerminal?: boolean;
  panelOpen: boolean;
  screenActive?: boolean;
}) {
  const apiBase = params.apiBase ?? "/api/computer";
  const isVisible = usePageVisible();
  const isIdle = useIdle();

  const [live, setLive] = useState<MayComputerLiveStateDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [screenUrl, setScreenUrl] = useState<string | null>(null);
  const [isBusyAction, setIsBusyAction] = useState(false);

  const etagRef = useRef<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const liveInFlightRef = useRef(false);
  const screenInFlightRef = useRef(false);
  const hasLoadedRef = useRef(false);

  const revokeScreenUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    etagRef.current = null;
    setScreenUrl(null);
  }, []);

  useEffect(() => () => revokeScreenUrl(), [revokeScreenUrl]);

  const fetchLive = useCallback(async () => {
    if (!params.enabled || liveInFlightRef.current) return;
    liveInFlightRef.current = true;
    try {
      const search = new URLSearchParams();
      if (params.includeTerminal) search.set("includeTerminal", "1");
      if (params.chatId) search.set("chatId", params.chatId);
      const qs = search.toString() ? `?${search.toString()}` : "";
      const res = await fetch(`${apiBase}/live${qs}`, { cache: "no-store" });
      if (res.status === 403 || res.status === 401) {
        setError(null);
        return;
      }
      if (!res.ok) {
        setError("Impossible de lire l'état de la machine virtuelle.");
        return;
      }
      const data = (await res.json()) as MayComputerLiveStateDTO;
      setLive(data);
      setError(null);
      if (data.session?.status !== "active" || data.vmStatus !== "running") {
        revokeScreenUrl();
      }
    } catch {
      setError("Connexion à l'état de la VM interrompue.");
    } finally {
      liveInFlightRef.current = false;
      setLoading(false);
    }
  }, [
    apiBase,
    params.chatId,
    params.enabled,
    params.includeTerminal,
    revokeScreenUrl,
  ]);

  const fetchScreen = useCallback(async () => {
    if (
      !params.enabled ||
      !params.panelOpen ||
      !params.screenActive ||
      screenInFlightRef.current
    ) {
      return;
    }
    screenInFlightRef.current = true;
    try {
      const headers: Record<string, string> = {};
      if (etagRef.current) {
        headers["If-None-Match"] = etagRef.current;
      }
      const search = new URLSearchParams();
      if (params.chatId) search.set("chatId", params.chatId);
      const qs = search.toString() ? `?${search.toString()}` : "";
      const res = await fetch(`${apiBase}/screen${qs}`, {
        cache: "no-store",
        headers,
      });
      if (res.status === 304) {
        return;
      }
      if (res.status === 204 || res.status === 404 || res.status === 403) {
        revokeScreenUrl();
        return;
      }
      if (!res.ok) {
        return;
      }
      const blob = await res.blob();
      if (blob.size === 0) return;
      const nextUrl = URL.createObjectURL(blob);
      const prevUrl = objectUrlRef.current;
      objectUrlRef.current = nextUrl;
      etagRef.current = res.headers.get("etag");
      setScreenUrl(nextUrl);
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
    } catch {
      // Silencieux entre deux polls
    } finally {
      screenInFlightRef.current = false;
    }
  }, [
    apiBase,
    params.chatId,
    params.enabled,
    params.panelOpen,
    params.screenActive,
    revokeScreenUrl,
  ]);

  // Premier chargement dès l'activation ou l'ouverture du panneau.
  useEffect(() => {
    if (!params.enabled) return;
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      setLoading(true);
    }
    void fetchLive();
  }, [fetchLive, params.enabled]);

  // Polling adaptatif de `/live`.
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

  // Polling de la capture JPEG uniquement si le panneau et l'onglet Écran sont ouverts.
  useEffect(() => {
    if (
      !params.enabled ||
      !params.panelOpen ||
      !params.screenActive ||
      !isVisible ||
      isIdle
    ) {
      return;
    }
    const vmReady =
      live?.vmStatus === "running" && live?.session?.status === "active";
    if (!vmReady) return;

    void fetchScreen();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchScreen();
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [
    fetchScreen,
    isIdle,
    isVisible,
    live?.session?.status,
    live?.vmStatus,
    params.enabled,
    params.panelOpen,
    params.screenActive,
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
            data.message ?? "Impossible de prendre le contrôle de la VM."
          );
          return false;
        }
        etagRef.current = null;
        toast.success("Contrôle pris : l'IA est en pause.");
        await fetchLive();
        if (params.screenActive) {
          void fetchScreen();
        }
        return true;
      } finally {
        setIsBusyAction(false);
      }
    },
    [apiBase, fetchLive, fetchScreen, params.chatId, params.screenActive]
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
        if (input.action === "terminal") {
          void fetchLive();
        } else {
          void fetchLive();
          void fetchScreen();
        }
        return { data: data.data, ok: true as const };
      } catch {
        toast.error("L'action n'a pas pu être transmise à la VM.");
        return { ok: false as const };
      }
    },
    [apiBase, fetchLive, fetchScreen, params.chatId]
  );

  const cancelSession = useCallback(async () => {
    setIsBusyAction(true);
    try {
      const res = await fetch(`${apiBase}/cancel`, { method: "POST" });
      if (!res.ok) {
        toast.error("Impossible d'arrêter la session VM.");
        return false;
      }
      revokeScreenUrl();
      toast.success("Session VM arrêtée.");
      await fetchLive();
      return true;
    } finally {
      setIsBusyAction(false);
    }
  }, [apiBase, fetchLive, revokeScreenUrl]);

  const refresh = useCallback(async () => {
    await fetchLive();
    if (params.panelOpen && params.screenActive) {
      await fetchScreen();
    }
  }, [fetchLive, fetchScreen, params.panelOpen, params.screenActive]);

  return {
    cancelSession,
    error,
    isBusyAction,
    live,
    loading,
    refresh,
    releaseControl,
    screenUrl,
    sendInput,
    takeControl,
  };
}
