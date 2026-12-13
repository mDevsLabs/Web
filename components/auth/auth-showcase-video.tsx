"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";

// Vidéo d'illustration des pages de connexion et d'inscription.
// Muette (condition d'autoplay des navigateurs), en boucle, sans contrôles.
// `prefers-reduced-motion` : mise en pause pour ne pas imposer d'animation.
// Si la vidéo n'aboutit pas (réseau, proxy, codec, hors-ligne), on affiche le
// logo du site plutôt qu'un panneau vide : la zone reste décorative.
const VIDEO_SRC = "/preview.mp4";
const FALLBACK_SRC = "/site/logo.png";
const CHARGE_MAX_MS = 8000;
const GRACE_STALL_MS = 3000;

export function AuthShowcaseVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [failed, setFailed] = useState(false);

  const clearTimer = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const fail = useCallback(() => {
    clearTimer();
    setFailed(true);
  }, [clearTimer]);

  // Après le délai, bascule sur le logo si aucune image n'est décodable
  // (readyState < 2 = HAVE_CURRENT_DATA). Un simple `onStalled` immédiat
  // basculerait à tort sur un réseau lent : d'où ces délais de garde.
  const scheduleFailureCheck = useCallback(
    (delayMs: number) => {
      clearTimer();
      timer.current = setTimeout(() => {
        if ((ref.current?.readyState ?? 0) < 2) {
          setFailed(true);
        }
      }, delayMs);
    },
    [clearTimer]
  );

  useEffect(() => {
    if (failed) {
      return;
    }
    scheduleFailureCheck(CHARGE_MAX_MS);
    return clearTimer;
  }, [failed, scheduleFailureCheck, clearTimer]);

  // `prefers-reduced-motion` : on ne force pas la lecture.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if (reduce.matches) {
        ref.current?.pause();
      } else {
        ref.current?.play().catch(() => {
          // Lecture refusée : la première image (ou le logo) reste affichée.
        });
      }
    };
    apply();
    reduce.addEventListener("change", apply);
    return () => reduce.removeEventListener("change", apply);
  }, []);

  if (failed) {
    return (
      <Image
        alt=""
        aria-hidden="true"
        className="size-full rounded-tl-2xl object-contain p-8"
        height={676}
        src={FALLBACK_SRC}
        width={676}
      />
    );
  }

  return (
    <video
      aria-hidden="true"
      autoPlay
      className="size-full rounded-tl-2xl object-cover"
      loop
      muted
      onAbort={() => scheduleFailureCheck(GRACE_STALL_MS)}
      onCanPlay={() => {
        clearTimer();
        setFailed(false);
      }}
      onError={fail}
      onLoadedData={() => {
        clearTimer();
        setFailed(false);
      }}
      onStalled={() => scheduleFailureCheck(GRACE_STALL_MS)}
      playsInline
      poster={FALLBACK_SRC}
      preload="metadata"
      ref={ref}
    >
      {/* L'événement `error` est émis sur <source>, pas sur <video> : écouter les deux. */}
      <source onError={fail} src={VIDEO_SRC} type="video/mp4" />
    </video>
  );
}
