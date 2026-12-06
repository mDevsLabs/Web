"use client";

import { useEffect, useState } from "react";
import { RealtimeService } from "@/lib/vibe/services/realtimeService";

/**
 * Suit l'état de connexion du flux SSE `RealtimeService.isConnected`.
 * Permet de couper totalement les rafraîchissements périodiques de secours
 * tant que le temps réel est connecté.
 */
export function useRealtimeConnected(): boolean {
  const [connected, setConnected] = useState<boolean>(
    () => RealtimeService.isConnected
  );

  useEffect(() => {
    setConnected(RealtimeService.isConnected);
    return RealtimeService.onStateChange(setConnected);
  }, []);

  return connected;
}
