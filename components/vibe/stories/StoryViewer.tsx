import { CheckIcon, XIcon } from "@mdevs/icons";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { StoryRing } from "@/components/vibe/stories/StoryRing";
import {
  describeStorySticker,
  StoryStickerGlyph,
} from "@/components/vibe/stories/story-sticker-glyphs";
import {
  isBadgeSticker,
  resolveEffectiveStoryStyle,
  resolveStoryBackground,
  resolveStoryFilter,
  resolveStoryTextConfig,
} from "@/components/vibe/stories/story-styles";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import type {
  Story,
  StoryAuthor,
  StoryMedia,
  StoryViewer as StoryViewerType,
} from "@/lib/vibe/types/vibe";

/**
 * LECTEUR DE STORIES (StoryViewer.tsx)
 *
 * Reprend la grammaire de `feed/MediaLightbox.tsx` (barres, swipe, clavier,
 * haptique) avec deux écarts assumés:
 *
 * 1. Le portail se rend dans `.vibe-root`, et non dans `document.body`. MediaLightbox
 * sort du conteneur: il perd les tokens de thème de `vibe.css`. Un lecteur de
 * stories est un lecteur de thème, il doit rester dans le conteneur.
 * 2. La vidéo est muette et `playsInline`. Sans `muted`, l'autoplay est refusé par
 * le navigateur — les vidéos de post sont interactives, une story ne l'est pas.
 *
 * Navigation: tap gauche/droite pour reculer/avancer d'un média, fin de l'auteur
 * courant ⇒ auteur suivant, swipe vertical ⇒ changer d'auteur, `Escape` fermer.
 *
 * Une story SANS média est une story de texte: elle compte pour un item, rendu
 * sur un canevas à part. Stickers, mise en forme (`StoryStyle`) et sondage se
 * superposent aux deux formes.
 */

/** Durée d'affichage d'une photo ou d'un texte; une vidéo avance à la fin. */
const IMAGE_DURATION_MS = 6000;
const TICK_MS = 50;
/** Seuil de swipe, identique à MediaLightbox.tsx:95-104 pour une gesture cohérente. */
const SWIPE_THRESHOLD_PX = 60;

const REACTIONS = ["❤️", "🔥", "😮"] as const;

type Item = { media: StoryMedia | null; story: Story };

function aplatir(auteur?: StoryAuthor): Item[] {
  if (!auteur) return [];
  return auteur.stories.flatMap<Item>((story) =>
    story.media.length > 0
      ? story.media.map((media) => ({ media, story }))
      : [{ media: null, story }]
  );
}

export interface StoryViewerProps {
  authors: StoryAuthor[];
  initialAuthorIndex?: number;
  onClose: () => void;
}

export const StoryViewer: React.FC<StoryViewerProps> = ({
  authors,
  initialAuthorIndex = 0,
  onClose,
}) => {
  const [authorIndex, setAuthorIndex] = useState(initialAuthorIndex);
  const [itemIndex, setItemIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [maReaction, setMaReaction] = useState<string | null>(null);
  const [brouillon, setBrouillon] = useState("");
  const [envoi, setEnvoi] = useState<"erreur" | "envoye" | "envoi">("envoye");
  const [suppressionEnCours, setSuppressionEnCours] = useState(false);
  const [erreurSuppression, setErreurSuppression] = useState<string | null>(
    null
  );
  const [vues, setVues] = useState<StoryViewerType[] | null>(null);
  const [compteurVues, setCompteurVues] = useState(0);
  /** Votes de la session, par story: ils priment sur l'instantané du rail. */
  const [votes, setVotes] = useState<
    Record<string, { counts: number[]; myVote: number; total: number }>
  >({});

  const auteur = authors[authorIndex];
  const items = useMemo(() => aplatir(auteur), [auteur]);
  const courant = items[itemIndex];

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  /** Stories déjà comptabilisées pendant cette session de visionnage. */
  const vuesEnregistrees = useRef<Set<string>>(new Set());

  const passerAuteur = useCallback(
    (delta: number) => {
      setAuthorIndex((index) => {
        const suivant = index + delta;
        if (suivant < 0 || suivant >= authors.length) return index;
        return suivant;
      });
      setItemIndex(0);
      setProgress(0);
      setMaReaction(null);
      setVues(null);
    },
    [authors.length]
  );

  const avancer = useCallback(() => {
    haptics.selection();
    if (itemIndex + 1 < items.length) {
      setItemIndex((i) => i + 1);
      return;
    }
    if (authorIndex + 1 < authors.length) {
      passerAuteur(1);
      return;
    }
    onClose();
  }, [
    authorIndex,
    authors.length,
    itemIndex,
    items.length,
    onClose,
    passerAuteur,
  ]);

  const reculer = useCallback(() => {
    if (itemIndex > 0) {
      setItemIndex((i) => i - 1);
      return;
    }
    if (authorIndex > 0) {
      passerAuteur(-1);
      setItemIndex(Math.max(0, aplatir(authors[authorIndex - 1]).length - 1));
      return;
    }
    setProgress(0);
  }, [authorIndex, itemIndex, authors, passerAuteur]);

  // Changement d'item: on repart de zéro, et la story est comptée comme vue.
  const identiteCourante = courant
    ? `${courant.story.id}:${courant.media?.id ?? "texte"}`
    : "";
  useEffect(() => {
    setProgress(0);
    setMaReaction(null);
    setVues(null);
    setBrouillon("");
    setEnvoi("envoye");
    setErreurSuppression(null);
    if (!courant) return;

    const story = courant.story;
    setCompteurVues(0);
    if (!vuesEnregistrees.current.has(story.id)) {
      vuesEnregistrees.current.add(story.id);
      ApiService.viewStory(story.id).catch(() => {});
    }
  }, [identiteCourante, courant]);

  // Auto-avance des photos et des textes. Les vidéos avancent sur `ended`, pas
  // sur un timer.
  const estPhoto =
    Boolean(courant) &&
    (!courant?.media || courant.media.mediaType === "image");
  useEffect(() => {
    if (!estPhoto || paused || !courant) return;
    const step = (TICK_MS / IMAGE_DURATION_MS) * 100;
    const timer = setInterval(() => {
      setProgress((p) => Math.min(100, p + step));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [estPhoto, paused, courant]);

  useEffect(() => {
    if (progress >= 100 && estPhoto) avancer();
  }, [progress, estPhoto, avancer]);

  // Clavier: fermeture et navigation, comme le lightbox.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        Boolean(target?.isContentEditable);
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (inInput) {
        return;
      }
      if (e.key === "ArrowRight") {
        avancer();
      } else if (e.key === "ArrowLeft") {
        reculer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [avancer, reculer, onClose]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    return () => {
      previousFocus?.focus?.();
    };
  }, []);

  const reagir = useCallback(
    async (emoji: string) => {
      if (!courant) return;
      setMaReaction(emoji);
      haptics.light();
      try {
        await ApiService.reactStory(courant.story.id, emoji);
      } catch {
        // Une réaction perdue reste affichée localement: rien ne doit bloquer la
        // consultation d'une story pour un échec d'écriture.
      }
    },
    [courant]
  );

  const voter = useCallback(
    async (index: number) => {
      const story = courant?.story;
      if (!story?.poll) return;
      haptics.light();
      try {
        const res = await ApiService.voteStory(story.id, index);
        setVotes((actuel) => ({
          ...actuel,
          [story.id]: {
            counts: Array.isArray(res.counts) ? res.counts : [],
            myVote: Number.isInteger(res.myVote) ? res.myVote : index,
            total: Number(res.total || 0),
          },
        }));
      } catch {
        // Un vote perdu n'interrompt pas la lecture: le serveur reste seul
        // maître du dépouillement, le rail le reflétera au prochain chargement.
      }
    },
    [courant]
  );

  const repondre = useCallback(async () => {
    const texte = brouillon.trim();
    if (!texte || !auteur || envoi === "envoi") return;
    setEnvoi("envoi");
    try {
      await ApiService.sendMessage(auteur.authorId, texte);
      setBrouillon("");
      setEnvoi("envoye");
    } catch {
      setEnvoi("erreur");
    }
  }, [auteur, brouillon, envoi]);

  const afficherVues = useCallback(async () => {
    if (!courant || !auteur?.isMine) return;
    try {
      const res = await ApiService.getStoryViews(courant.story.id);
      setVues(res.viewers || []);
      setCompteurVues(res.count || 0);
    } catch {
      setVues([]);
    }
  }, [auteur?.isMine, courant]);

  const supprimer = useCallback(async () => {
    if (!courant || suppressionEnCours) return;
    setSuppressionEnCours(true);
    setErreurSuppression(null);
    try {
      await ApiService.deleteStory(courant.story.id);
      haptics.medium();
      avancer();
    } catch (err) {
      haptics.error();
      setErreurSuppression(
        err instanceof Error && err.message
          ? err.message
          : "Impossible de supprimer cette story. Veuillez réessayer."
      );
    } finally {
      setSuppressionEnCours(false);
    }
  }, [avancer, courant, suppressionEnCours]);

  if (!courant) {
    return null;
  }

  const estVideo = courant.media?.mediaType === "video";
  const sondage = courant.story.poll;
  const etatSondage = sondage
    ? (votes[courant.story.id] ?? {
        counts: sondage.counts,
        myVote: sondage.myVote,
        total: sondage.total,
      })
    : null;
  const sondageVerrouille =
    Boolean(auteur?.isMine) || (etatSondage?.myVote ?? null) !== null;
  const montrerResultats = sondageVerrouille;

  // Résolution de la mise en forme visuelle (serveur ou cache local de repli)
  const storyStyle = resolveEffectiveStoryStyle(courant.story);
  const presetFond = resolveStoryBackground(storyStyle?.backgroundId);
  const filtreMedia = resolveStoryFilter(storyStyle?.filterId);
  const mediaContain = storyStyle?.mediaContain ?? true;
  const mediaMirror = Boolean(storyStyle?.mediaMirror);
  const textConfig = resolveStoryTextConfig(
    storyStyle ??
      (courant.media
        ? {
            textAlign: "center",
            textPosition: "bottom",
            textStyle: "translucent",
          }
        : { textAlign: "center", textPosition: "center", textStyle: "clean" })
  );
  const captionText = courant.story.caption?.trim() || "";
  const canvasBackground =
    !courant.media || mediaContain ? presetFond.preview : "#000000";

  return createPortal(
    <div
      aria-label={`Stories de ${auteur?.displayName || "l'auteur"}`}
      aria-modal="true"
      className="vibe-story-viewer fixed inset-0 z-[90] flex flex-col bg-zinc-950"
      onPointerCancel={() => setPaused(false)}
      onPointerDown={(e) => {
        if (
          (e.target as HTMLElement).closest(
            "button, a, input, textarea, select"
          )
        ) {
          return;
        }
        pointerRef.current = { x: e.clientX, y: e.clientY };
        setPaused(true);
      }}
      onPointerUp={(e) => {
        const depart = pointerRef.current;
        pointerRef.current = null;
        setPaused(false);
        if (!depart) return;
        if (
          (e.target as HTMLElement).closest(
            "button, a, input, textarea, select"
          )
        ) {
          return;
        }
        const dx = e.clientX - depart.x;
        const dy = e.clientY - depart.y;
        if (Math.abs(dy) > SWIPE_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx)) {
          passerAuteur(dy < 0 ? 1 : -1);
          return;
        }
        if (Math.abs(dx) > SWIPE_THRESHOLD_PX) {
          if (dx < 0) avancer();
          else reculer();
          return;
        }
        // Tap: moitié gauche = précédent, moitié droite = suivant.
        const moitieDroite = e.clientX > window.innerWidth / 2;
        if (moitieDroite) avancer();
        else reculer();
      }}
      role="dialog"
    >
      {/* Barres de progression: un segment par item de l'auteur. */}
      <div className="flex gap-1 px-3 pt-3 shrink-0">
        {items.map((item, index) => (
          <div
            className="h-0.5 flex-1 overflow-hidden rounded-full bg-zinc-500/30"
            key={item.media?.id ?? item.story.id}
          >
            <div
              className="h-full bg-zinc-500 transition-[width] duration-75 ease-linear vibe-dark:bg-white"
              style={{
                width:
                  index < itemIndex
                    ? "100%"
                    : index === itemIndex
                      ? `${progress}%`
                      : "0%",
              }}
            />
          </div>
        ))}
      </div>

      {/* En-tête: auteur, état, fermeture. */}
      <div className="flex items-center gap-3 px-3 py-3 shrink-0">
        <StoryRing
          avatarUrl={auteur?.avatarUrl}
          displayName={auteur?.displayName}
          hasStory
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">
            {auteur?.displayName}
          </p>
          <p className="truncate text-[11px] text-white/60">
            @{auteur?.username} ·{" "}
            {new Date(courant.story.expiresAt).getTime() > Date.now()
              ? "il expire à minuit"
              : "archivée"}
          </p>
        </div>
        {auteur?.isMine ? (
          <button
            className="min-h-11 min-w-11 rounded-full px-3 py-2 text-[11px] text-white/80 hover:bg-white/10"
            onClick={(e) => {
              e.stopPropagation();
              afficherVues();
            }}
            type="button"
          >
            Vues
          </button>
        ) : null}
        <button
          aria-label="Fermer le lecteur de stories"
          className="flex size-11 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          type="button"
        >
          <XIcon className="size-5" />
        </button>
      </div>

      {/* Média, canevas de texte, stickers, légende et sondage. */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden"
        style={{
          background: canvasBackground,
          color: "#ffffff",
        }}
      >
        {/* Contrôles clavier accessibles en complément des zones tactiles */}
        <button
          aria-label="Story précédente"
          className="absolute left-3 top-1/2 z-30 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition hover:bg-black/75 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white"
          onClick={(e) => {
            e.stopPropagation();
            reculer();
          }}
          type="button"
        >
          ‹
        </button>
        <button
          aria-label="Story suivante"
          className="absolute right-3 top-1/2 z-30 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-sm transition hover:bg-black/75 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white"
          onClick={(e) => {
            e.stopPropagation();
            avancer();
          }}
          type="button"
        >
          ›
        </button>
        {estVideo ? (
          <video
            autoPlay
            className={`h-full w-full ${
              mediaContain ? "object-contain" : "object-cover"
            } ${mediaMirror ? "-scale-x-100" : ""}`}
            key={identiteCourante}
            muted
            onEnded={avancer}
            playsInline
            ref={videoRef}
            src={courant.media?.url}
            style={{ filter: filtreMedia.filter }}
          />
        ) : courant.media ? (
          <img
            alt={courant.media.altText || "Story"}
            className={`h-full w-full ${
              mediaContain ? "object-contain" : "object-cover"
            } ${mediaMirror ? "-scale-x-100" : ""}`}
            key={identiteCourante}
            src={courant.media.url}
            style={{ filter: filtreMedia.filter }}
          />
        ) : null}

        {/* Légende stylisée (positionnée selon le style de la story) */}
        {captionText ? (
          <div
            className={`absolute inset-x-6 ${textConfig.posClass} pointer-events-none z-10`}
          >
            <div
              className={`${textConfig.bgBoxClass} ${textConfig.alignClass}`}
              style={textConfig.bgBoxStyle}
            >
              <p
                className={`${textConfig.fontClass} text-balance ${
                  courant.media ? "text-base sm:text-lg" : "text-xl sm:text-2xl"
                } leading-snug`}
                style={textConfig.textColorStyle}
              >
                {captionText}
              </p>
            </div>
          </div>
        ) : null}

        {/* Stickers: positions relatives posées à la publication. */}
        {courant.story.stickers.map((sticker, index) => {
          const estBadge = isBadgeSticker(sticker.emoji);
          return (
            <span
              className={`pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 ${
                estBadge ? "vibe-story-badge shadow-xl" : "text-4xl drop-shadow"
              }`}
              key={`${sticker.emoji}-${index}`}
              style={{
                left: `${sticker.x * 100}%`,
                top: `${sticker.y * 100}%`,
              }}
            >
              {estBadge ? (
                sticker.emoji
              ) : (
                <StoryStickerGlyph
                  className="size-10 drop-shadow"
                  value={sticker.emoji}
                />
              )}
            </span>
          );
        })}

        {/* Sondage interactif */}
        {sondage && etatSondage ? (
          <div className="absolute inset-x-4 bottom-4 z-20 space-y-2">
            <div
              className="rounded-2xl p-3 backdrop-blur-sm border"
              style={{
                backgroundColor: "rgba(9, 9, 11, 0.88)",
                borderColor: "rgba(255, 255, 255, 0.15)",
                color: "#ffffff",
              }}
            >
              <p className="text-xs font-semibold" style={{ color: "#ffffff" }}>
                {sondage.question}
              </p>
              <div className="mt-2 space-y-1.5">
                {sondage.options.map((option, index) => {
                  const choisi = etatSondage.myVote === index;
                  const compteur = Number(etatSondage.counts[index] || 0);
                  const part =
                    etatSondage.total > 0
                      ? Math.round((compteur / etatSondage.total) * 100)
                      : 0;
                  return (
                    <button
                      className="relative block w-full overflow-hidden rounded-xl border px-3 py-1.5 text-left text-xs transition"
                      key={`${option}-${index}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!sondageVerrouille) voter(index);
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
                      style={{
                        borderColor: choisi
                          ? "rgba(255, 255, 255, 0.65)"
                          : "rgba(255, 255, 255, 0.22)",
                        color: choisi ? "#ffffff" : "rgba(255, 255, 255, 0.85)",
                      }}
                      type="button"
                    >
                      {montrerResultats ? (
                        <span
                          className="absolute inset-y-0 left-0"
                          style={{
                            backgroundColor: "rgba(255, 255, 255, 0.18)",
                            width: `${part}%`,
                          }}
                        />
                      ) : null}
                      <span className="relative flex items-center justify-between gap-2">
                        <span className="truncate">{option}</span>
                        {montrerResultats ? (
                          <span
                            className="shrink-0"
                            style={{ color: "rgba(255, 255, 255, 0.65)" }}
                          >
                            {part}%
                          </span>
                        ) : null}
                        {choisi ? (
                          <CheckIcon className="size-3.5 shrink-0" />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p
                className="mt-2 text-[10px]"
                style={{ color: "rgba(255, 255, 255, 0.55)" }}
              >
                {etatSondage.total} vote
                {etatSondage.total > 1 ? "s" : ""}
                {auteur?.isMine
                  ? " · sondage de votre story"
                  : etatSondage.myVote === null
                    ? " · touchez une option"
                    : ""}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Liste des vues, auteur seul. */}
      {vues ? (
        <div className="max-h-40 shrink-0 overflow-y-auto border-t border-white/10 bg-zinc-950 px-4 py-3">
          <p className="mb-2 text-[11px] uppercase tracking-wide text-white/50">
            {compteurVues} vue{compteurVues > 1 ? "s" : ""}
          </p>
          {vues.length === 0 ? (
            <p className="text-xs text-white/50">
              Personne ne l'a encore regardée.
            </p>
          ) : (
            <ul className="space-y-1">
              {vues.map((v) => (
                <li
                  className="flex items-center gap-2 text-xs text-white/80"
                  key={v.username}
                >
                  <StoryRing
                    avatarUrl={v.avatarUrl}
                    displayName={v.displayName}
                    size="sm"
                  />
                  <span className="truncate">{v.displayName}</span>
                  <span className="ml-auto text-white/40">@{v.username}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {/* Actions. */}
      <div className="shrink-0 space-y-2 border-t border-white/10 bg-zinc-950 px-3 py-3">
        <div className="flex items-center gap-1">
          {REACTIONS.map((emoji) => (
            <button
              aria-label={`Réagir avec ${describeStorySticker(emoji)}`}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 py-2 text-base transition ${
                maReaction === emoji
                  ? "bg-white/20 scale-110"
                  : "hover:bg-white/10"
              }`}
              key={emoji}
              onClick={() => reagir(emoji)}
              type="button"
            >
              <StoryStickerGlyph className="size-5" value={emoji} />
            </button>
          ))}
          {auteur?.isMine ? (
            <button
              className="ml-auto min-h-11 rounded-full px-3 py-2 text-[11px] text-red-600 hover:bg-white/10 disabled:opacity-50 vibe-dark:text-red-300"
              disabled={suppressionEnCours}
              onClick={supprimer}
              type="button"
            >
              {suppressionEnCours ? "Suppression…" : "Supprimer"}
            </button>
          ) : null}
        </div>

        {auteur?.isMine ? null : (
          <div className="flex items-center gap-2">
            <input
              aria-label={`Répondre à @${auteur?.username}`}
              className="min-h-11 flex-1 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus-visible:ring-2 focus-visible:ring-white/60"
              onChange={(e) => setBrouillon(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              placeholder={`Répondre à @${auteur?.username}…`}
              value={brouillon}
            />
            <button
              className="min-h-11 shrink-0 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
              disabled={!brouillon.trim() || envoi === "envoi"}
              onClick={(e) => {
                e.stopPropagation();
                repondre();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              type="button"
            >
              {envoi === "envoi" ? "…" : "Envoyer"}
            </button>
          </div>
        )}
        {erreurSuppression ? (
          <p
            className="text-[11px] text-red-600 vibe-dark:text-red-300"
            role="alert"
          >
            {erreurSuppression}
          </p>
        ) : null}
        {envoi === "erreur" ? (
          <p
            className="text-[11px] text-red-600 vibe-dark:text-red-300"
            role="alert"
          >
            Réponse non envoyée. Vérifiez votre connexion et réessayez.
          </p>
        ) : null}
      </div>
    </div>,
    document.querySelector(".vibe-root") || document.body
  );
};
