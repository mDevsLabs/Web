"use client";

import dynamic from "next/dynamic";
import { useMusicPlayer } from "@/components/music/music-player-provider";

const GlobalMusicPlayerBarClient = dynamic(
  () =>
    import("@/components/music/global-music-player-bar-client").then(
      (mod) => mod.GlobalMusicPlayerBarClient
    ),
  { ssr: false }
);

/**
 * Enveloppe légère du lecteur audio global : ne télécharge le chunk du
 * lecteur complet (sliders, égaliseur, visualiseur, drag & drop, plein écran)
 * qu'à partir du moment où une piste est réellement active.
 */
export function GlobalMusicPlayerBar() {
  const { currentTrack } = useMusicPlayer();
  if (!currentTrack) {
    return null;
  }
  return <GlobalMusicPlayerBarClient />;
}
