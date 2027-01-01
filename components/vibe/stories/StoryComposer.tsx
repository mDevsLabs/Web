import { SparklesIcon, XIcon } from "@mdevs/icons";
import { Dialog as DialogPrimitive } from "radix-ui";
import type React from "react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogDescription,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  describeStorySticker,
  StoryStickerGlyph,
} from "@/components/vibe/stories/story-sticker-glyphs";
import {
  BACKGROUND_PRESETS,
  type BackgroundPreset,
  isBadgeSticker,
  MEDIA_FILTERS,
  type MediaFilter,
  resolveStoryBackground,
  resolveStoryFilter,
  resolveStoryTextConfig,
  STICKER_CATEGORIES,
  saveLocalStoryStyle,
  TEXT_COLORS,
  TEXT_FONTS,
  TEXT_STYLES,
  type TextFont,
  type TextStyleOption,
} from "@/components/vibe/stories/story-styles";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import {
  formatMediaLimit,
  STORY_MEDIA_MAX_BYTES,
} from "@/lib/vibe/services/tierLimits";
import type { StorySticker, StoryStyle } from "@/lib/vibe/types/vibe";

import { StoryToolsColumn } from "./StoryToolsColumn";

export {
  BACKGROUND_PRESETS,
  type BackgroundPreset,
  MEDIA_FILTERS,
  type MediaFilter,
  STICKER_CATEGORIES,
  TEXT_COLORS,
  TEXT_FONTS,
  TEXT_STYLES,
  type TextFont,
  type TextStyleOption,
};

/**
 * COMPOSITEUR DE STORY (StoryComposer.tsx)
 *
 * Conçu dans une fenêtre contextuelle élégante (modale) ne recouvrant pas toute la page.
 * Prend en charge :
 * - Médias (photos / vidéos ≤ 50 Mo) avec retouches (filtres photo CSS, cadrage, miroir)
 * - Arrière-plans & palettes de couleurs (dégradés vibrants, teintes unies)
 * - Typographie et mise en page du texte avancées (polices, couleurs, styles de fond, alignement, position)
 * - Stickers organisés en catégories (Émotions, Vibes, Badges graphiques, Heure/Date dynamiques)
 * - Sondages interactifs (2 à 4 options)
 * - Choix de visibilité (Abonnés, Public, Moi seul)
 */

export const STORY_MAX_ITEMS = 10;
export const STORY_MAX_STICKERS = 6;
export const SONDAGE_MAX_OPTIONS = 4;

export type TabId =
  "media" | "colors" | "text" | "stickers" | "filters" | "poll";

type Choix = { fichier: File; objetUrl: string; type: "image" | "video" };

export interface StoryComposerProps {
  onClose: () => void;
  onPublished: () => void;
  open: boolean;
}

export const StoryComposer: React.FC<StoryComposerProps> = ({
  onClose,
  onPublished,
  open,
}) => {
  const titleId = useId();
  const descId = useId();
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(
    null
  );

  // Navigation par onglets dans la fenêtre contextuelle
  const [activeTab, setActiveTab] = useState<TabId>("media");
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const stickerTabRefs = useRef<
    Partial<Record<keyof typeof STICKER_CATEGORIES, HTMLButtonElement | null>>
  >({});

  useEffect(() => {
    setPortalContainer(
      (document.querySelector(".vibe-root") as HTMLElement | null) ??
        document.body
    );
  }, []);

  // Médias
  const [choix, setChoix] = useState<Choix[]>([]);
  const choixRef = useRef(choix);
  choixRef.current = choix;
  const [indexMediaActif, setIndexMediaActif] = useState(0);
  const [mediaContain, setMediaContain] = useState(false);
  const [mediaMirror, setMediaMirror] = useState(false);
  const [activeFilterId, setActiveFilterId] = useState<string>("none");

  // Fond & Couleurs
  const [backgroundId, setBackgroundId] = useState<string>("dark-vibe");

  // Texte & Typographie
  const [legende, setLegende] = useState("");
  const [textFont, setTextFont] = useState<string>("sans");
  const [textStyle, setTextStyle] = useState<
    "clean" | "translucent" | "solid" | "neon"
  >("clean");
  const [textColor, setTextColor] = useState<string>("#ffffff");
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">(
    "center"
  );
  const [textPosition, setTextPosition] = useState<"top" | "center" | "bottom">(
    "bottom"
  );

  // Stickers & Catégories
  const [stickerCategory, setStickerCategory] =
    useState<keyof typeof STICKER_CATEGORIES>("emotions");
  const [stickers, setStickers] = useState<StorySticker[]>([]);

  // Sondage & Visibilité
  const [visibilite, setVisibilite] = useState<
    "followers" | "public" | "private"
  >("followers");
  const [sondage, setSondage] = useState<{
    actif: boolean;
    options: string[];
    question: string;
  }>({ actif: false, options: ["", ""], question: "" });

  // États de publication
  const [publication, setPublication] = useState(false);
  const [erreur, setErreur] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const canevasRef = useRef<HTMLDivElement | null>(null);
  const glissementRef = useRef<number | null>(null);

  // Nettoyage des URLs d'aperçu à la fermeture
  useEffect(() => {
    if (!open) return;
    return () => {
      setChoix((actuels) => {
        for (const c of actuels) URL.revokeObjectURL(c.objetUrl);
        return [];
      });
      setLegende("");
      setErreur("");
      setPublication(false);
      setSondage({ actif: false, options: ["", ""], question: "" });
      setStickers([]);
      setActiveTab("media");
      setActiveFilterId("none");
      setMediaContain(false);
      setMediaMirror(false);
      setBackgroundId("dark-vibe");
      setTextFont("sans");
      setTextStyle("clean");
      setTextColor("#ffffff");
      setTextAlign("center");
      setTextPosition("bottom");
      setIndexMediaActif(0);
    };
  }, [open]);

  // Fermeture gérée nativement par Radix Dialog (Escape + piège à focus + retour focus).

  // Gestion des médias
  const selectionner = useCallback(
    (liste: FileList | null) => {
      if (!liste) return;
      const refus: string[] = [];
      const retenus: Choix[] = [];

      for (const fichier of Array.from(liste)) {
        if (choix.length + retenus.length >= STORY_MAX_ITEMS) {
          refus.push(`Une story accepte au plus ${STORY_MAX_ITEMS} médias.`);
          break;
        }
        const estImage = fichier.type.startsWith("image/");
        const estVideo = fichier.type.startsWith("video/");
        if (!estImage && !estVideo) {
          refus.push(`${fichier.name}: photo ou vidéo attendue.`);
          continue;
        }
        if (fichier.size > STORY_MEDIA_MAX_BYTES) {
          refus.push(
            `${fichier.name} dépasse ${formatMediaLimit(STORY_MEDIA_MAX_BYTES)}.`
          );
          continue;
        }
        retenus.push({
          fichier,
          objetUrl: URL.createObjectURL(fichier),
          type: estVideo ? "video" : "image",
        });
      }

      if (retenus.length > 0) {
        haptics.light();
        setChoix((actuels) => [...actuels, ...retenus]);
      }
      setErreur([...new Set(refus)].join(" "));
    },
    [choix.length]
  );

  const retirer = useCallback((objetUrl: string) => {
    URL.revokeObjectURL(objetUrl);
    const actuels = choixRef.current;
    const index = actuels.findIndex((c) => c.objetUrl === objetUrl);
    const restants = actuels.filter((c) => c.objetUrl !== objetUrl);
    setChoix(restants);
    setIndexMediaActif((courant) => {
      if (restants.length === 0) return 0;
      if (index >= 0 && index < courant) return courant - 1;
      return Math.min(courant, restants.length - 1);
    });
  }, []);

  // ── Stickers ──────────────────────────────────────────────────────────────
  const ajouterSticker = useCallback((valeur: string) => {
    setStickers((liste) => {
      if (liste.length >= STORY_MAX_STICKERS) return liste;
      let finalVal = valeur;

      if (valeur === "HEURE_LOCALE") {
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        finalVal = `${hh}:${mm}`;
      } else if (valeur === "DATE_JOUR") {
        const d = new Date();
        const jour = d.getDate();
        const mois = d
          .toLocaleDateString("fr-FR", { month: "short" })
          .toUpperCase()
          .replace(".", "");
        finalVal = `${jour} ${mois}`.slice(0, 8);
      }

      const decalage = liste.length * 0.08;
      return [
        ...liste,
        {
          emoji: finalVal,
          x: 0.5 + (liste.length % 2 === 0 ? -decalage : decalage),
          y: 0.35 + decalage,
        },
      ];
    });
    haptics.light();
  }, []);

  const retirerSticker = useCallback((index: number) => {
    setStickers((liste) => liste.filter((_, i) => i !== index));
    haptics.light();
  }, []);

  const demarrerGlissement = useCallback(
    (index: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      glissementRef.current = index;
    },
    []
  );

  const deplacerSticker = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const index = glissementRef.current;
      const rect = canevasRef.current?.getBoundingClientRect();
      if (index === null || !rect) return;
      const x = Math.min(
        0.95,
        Math.max(0.05, (e.clientX - rect.left) / rect.width)
      );
      const y = Math.min(
        0.95,
        Math.max(0.05, (e.clientY - rect.top) / rect.height)
      );
      setStickers((liste) =>
        liste.map((sticker, i) =>
          i === index ? { ...sticker, x, y } : sticker
        )
      );
    },
    []
  );

  const terminerGlissement = useCallback(() => {
    glissementRef.current = null;
  }, []);

  const deplacerStickerClavier = useCallback(
    (index: number, dxPx: number, dyPx: number) => {
      const rect = canevasRef.current?.getBoundingClientRect();
      const stepX = rect?.width ? dxPx / rect.width : dxPx / 270;
      const stepY = rect?.height ? dyPx / rect.height : dyPx / 480;
      setStickers((liste) =>
        liste.map((sticker, i) =>
          i === index
            ? {
                ...sticker,
                x: Math.min(0.95, Math.max(0.05, sticker.x + stepX)),
                y: Math.min(0.95, Math.max(0.05, sticker.y + stepY)),
              }
            : sticker
        )
      );
    },
    []
  );

  // ── Sondage ───────────────────────────────────────────────────────────────
  const majOption = useCallback((index: number, valeur: string) => {
    setSondage((actuel) => ({
      ...actuel,
      options: actuel.options.map((option, i) =>
        i === index ? valeur : option
      ),
    }));
  }, []);

  const ajouterOption = useCallback(() => {
    setSondage((actuel) =>
      actuel.options.length >= SONDAGE_MAX_OPTIONS
        ? actuel
        : { ...actuel, options: [...actuel.options, ""] }
    );
  }, []);

  const retirerOption = useCallback((index: number) => {
    setSondage((actuel) =>
      actuel.options.length <= 2
        ? actuel
        : {
            ...actuel,
            options: actuel.options.filter((_, i) => i !== index),
          }
    );
  }, []);

  // ── Validation et publication ─────────────────────────────────────────────
  const optionsSondage = useMemo(
    () => sondage.options.map((option) => option.trim()).filter(Boolean),
    [sondage.options]
  );
  const sondagePret =
    !sondage.actif ||
    (sondage.question.trim() !== "" && optionsSondage.length >= 2);
  const peutPublier =
    !publication &&
    (choix.length > 0 ||
      legende.trim() !== "" ||
      stickers.length > 0 ||
      (sondage.actif && sondagePret));

  const currentStoryStyle = useMemo<StoryStyle>(
    () => ({
      backgroundId,
      filterId: activeFilterId,
      mediaContain,
      mediaMirror,
      textAlign,
      textColor,
      textFont,
      textPosition,
      textStyle,
    }),
    [
      activeFilterId,
      backgroundId,
      mediaContain,
      mediaMirror,
      textAlign,
      textColor,
      textFont,
      textPosition,
      textStyle,
    ]
  );

  const publier = useCallback(async () => {
    if (!peutPublier) return;
    if (sondage.actif && !sondagePret) {
      setErreur(
        "Sondage incomplet: une question et au moins deux options requises."
      );
      return;
    }
    setPublication(true);
    setErreur("");
    try {
      const items: Parameters<typeof ApiService.createStory>[0]["items"] = [];
      for (const c of choix) {
        const res = await ApiService.uploadFile(c.fichier);
        items.push({
          media_type: c.type,
          pathname: res.pathname,
          url: res.url,
        });
      }
      const texteStory =
        legende.trim() ||
        (items.length === 0 && !(sondage.actif && sondagePret) ? " " : "");
      const created = await ApiService.createStory({
        caption: texteStory,
        items,
        poll:
          sondage.actif && sondagePret
            ? { options: optionsSondage, question: sondage.question.trim() }
            : null,
        stickers,
        style: currentStoryStyle,
        visibility: visibilite,
      });
      if (created?.id) {
        saveLocalStoryStyle(created.id, currentStoryStyle);
      }
      haptics.success();
      onPublished();
    } catch (err: any) {
      setErreur(err?.message || "Publication impossible. Veuillez réessayer.");
      haptics.error();
    } finally {
      setPublication(false);
    }
  }, [
    choix,
    currentStoryStyle,
    legende,
    onPublished,
    optionsSondage,
    peutPublier,
    sondage.actif,
    sondage.question,
    sondagePret,
    stickers,
    visibilite,
  ]);

  if (!open) return null;

  // Calcul des styles d'affichage
  const presetFondActif = resolveStoryBackground(backgroundId);
  const filtreActif = resolveStoryFilter(activeFilterId);
  const mediaSelectionne = choix[indexMediaActif] || choix[0];
  const textConfig = resolveStoryTextConfig(currentStoryStyle);

  // Le canevas utilise toujours le dégradé/couleur CSS réel (`preview`) quand
  // aucun média n'est sélectionné ou en mode ajusté (`mediaContain`), afin de ne
  // jamais subir l'inversion clair/sombre de `--color-zinc-*` dans `.vibe-root`.
  const canvasBackground =
    choix.length === 0 || mediaContain ? presetFondActif.preview : "#000000";

  const composerTabs = [
    ["media", "Média"],
    ["colors", "Couleurs"],
    ["text", "Texte"],
    ["stickers", "Stickers"],
    ["filters", "Filtres"],
    ["poll", "Sondage"],
  ] as const;

  const stickerCatKeys = Object.keys(STICKER_CATEGORIES) as Array<
    keyof typeof STICKER_CATEGORIES
  >;

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      open={open}
    >
      <DialogPortal container={portalContainer ?? undefined}>
        <DialogPrimitive.Overlay className="vibe-story-composer-backdrop fixed inset-0 z-[1050] bg-black/80 backdrop-blur-md" />
        <DialogPrimitive.Content
          aria-describedby={descId}
          aria-labelledby={titleId}
          aria-modal="true"
          className="vibe-story-composer-modal fixed left-1/2 top-1/2 z-[1051] flex w-[calc(100%-1rem)] max-w-4xl max-h-[94vh] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl outline-none sm:w-[calc(100%-2rem)] sm:max-h-[90vh] sm:rounded-3xl"
        >
          {/* ── En-tête contextuel ─────────────────────────────────────────── */}
          <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-white/10 bg-zinc-950/90 backdrop-blur-sm shrink-0">
            <div className="flex items-center gap-2.5">
              <div
                aria-hidden="true"
                className="size-8 rounded-full bg-gradient-to-tr from-rose-500 via-pink-500 to-amber-500 flex items-center justify-center text-xs font-bold shadow-md shadow-rose-500/20"
                style={{ color: "#ffffff" }}
              >
                <SparklesIcon className="size-4" />
              </div>
              <div>
                <DialogTitle
                  className="text-sm font-bold text-white tracking-wide"
                  id={titleId}
                >
                  Nouvelle Story
                </DialogTitle>
                <DialogDescription
                  className="text-[11px] text-white/50"
                  id={descId}
                >
                  Visible 24 heures par vos abonnés
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                aria-label="Fermer le compositeur de story"
                className="flex size-11 items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/10 transition"
                onClick={onClose}
                type="button"
              >
                <XIcon className="size-4" />
              </button>
            </div>
          </div>

          {/* ── Corps: 2 colonnes sur tablette/desktop, empilé sur mobile ── */}
          <div className="grid grid-cols-1 md:grid-cols-12 flex-1 overflow-hidden min-h-0">
            {/* ── Colonne Gauche: Canevas interactif (5 col / 12) ─────────── */}
            <div className="md:col-span-5 bg-zinc-900/60 p-4 sm:p-5 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-white/10 overflow-hidden relative">
              <div
                className="relative aspect-[9/16] w-full max-w-[240px] sm:max-w-[270px] rounded-2xl overflow-hidden shadow-2xl border border-white/15 touch-none select-none transition-all duration-300"
                ref={canevasRef}
                style={{
                  background: canvasBackground,
                  color: "#ffffff",
                }}
              >
                {/* Rendu média */}
                {mediaSelectionne ? (
                  mediaSelectionne.type === "video" ? (
                    <video
                      className={`h-full w-full pointer-events-none transition-all ${
                        mediaContain ? "object-contain" : "object-cover"
                      } ${mediaMirror ? "-scale-x-100" : ""}`}
                      muted
                      playsInline
                      src={mediaSelectionne.objetUrl}
                      style={{ filter: filtreActif.filter }}
                    />
                  ) : (
                    <img
                      alt="Aperçu"
                      className={`h-full w-full pointer-events-none transition-all ${
                        mediaContain ? "object-contain" : "object-cover"
                      } ${mediaMirror ? "-scale-x-100" : ""}`}
                      src={mediaSelectionne.objetUrl}
                      style={{ filter: filtreActif.filter }}
                    />
                  )
                ) : null}

                {/* Texte / Légende stylisée */}
                {legende.trim() ? (
                  <div
                    className={`absolute inset-x-3.5 ${textConfig.posClass} pointer-events-none`}
                  >
                    <div
                      className={`${textConfig.bgBoxClass} ${textConfig.alignClass}`}
                      style={textConfig.bgBoxStyle}
                    >
                      <p
                        className={`${textConfig.fontClass} text-balance text-sm sm:text-base leading-snug line-clamp-6`}
                        style={textConfig.textColorStyle}
                      >
                        {legende}
                      </p>
                    </div>
                  </div>
                ) : choix.length === 0 && stickers.length === 0 ? (
                  <p
                    className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-xs pointer-events-none"
                    style={{
                      color: "rgba(255, 255, 255, 0.72)",
                      textShadow: "0 1px 4px rgba(0, 0, 0, 0.5)",
                    }}
                  >
                    Votre texte ou média apparaîtra ici
                  </p>
                ) : null}

                {/* Stickers glissables */}
                {stickers.map((sticker, index) => {
                  const estBadge = isBadgeSticker(sticker.emoji);
                  return (
                    <div
                      className="absolute z-20 -translate-x-1/2 -translate-y-1/2 group"
                      key={`${sticker.emoji}-${index}`}
                      style={{
                        left: `${sticker.x * 100}%`,
                        top: `${sticker.y * 100}%`,
                      }}
                    >
                      <button
                        aria-label={`Sticker ${describeStorySticker(sticker.emoji)}. Utilisez les flèches pour déplacer (Maj pour grand pas)`}
                        aria-roledescription="autocollant déplaçable"
                        className="cursor-grab touch-none select-none rounded-lg border-0 bg-transparent p-0.5 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
                        onKeyDown={(e) => {
                          const pxStep = e.shiftKey ? 10 : 1;
                          if (e.key === "ArrowLeft") {
                            e.preventDefault();
                            deplacerStickerClavier(index, -pxStep, 0);
                          } else if (e.key === "ArrowRight") {
                            e.preventDefault();
                            deplacerStickerClavier(index, pxStep, 0);
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            deplacerStickerClavier(index, 0, -pxStep);
                          } else if (e.key === "ArrowDown") {
                            e.preventDefault();
                            deplacerStickerClavier(index, 0, pxStep);
                          } else if (
                            e.key === "Delete" ||
                            e.key === "Backspace"
                          ) {
                            e.preventDefault();
                            retirerSticker(index);
                          }
                        }}
                        onPointerCancel={terminerGlissement}
                        onPointerDown={demarrerGlissement(index)}
                        onPointerMove={deplacerSticker}
                        onPointerUp={terminerGlissement}
                        type="button"
                      >
                        {estBadge ? (
                          <span className="vibe-story-badge shadow-xl">
                            {sticker.emoji}
                          </span>
                        ) : (
                          <span className="block size-10 drop-shadow-lg sm:size-12">
                            <StoryStickerGlyph
                              className="size-full"
                              value={sticker.emoji}
                            />
                          </span>
                        )}
                      </button>
                      <button
                        aria-label={`Supprimer le sticker ${describeStorySticker(sticker.emoji)}`}
                        className="absolute -right-5 -top-5 flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-white"
                        onClick={(e) => {
                          e.stopPropagation();
                          retirerSticker(index);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className="flex size-5 items-center justify-center rounded-full text-[10px] font-bold shadow-md opacity-90 transition group-hover:opacity-100 group-hover:scale-110"
                          style={{
                            backgroundColor: "#ffffff",
                            color: "#09090b",
                          }}
                        >
                          <XIcon className="size-3" />
                        </span>
                      </button>
                    </div>
                  );
                })}

                {/* Aperçu du sondage sur le canevas */}
                {sondage.actif && sondage.question.trim() ? (
                  <div
                    className="absolute inset-x-3 bottom-14 rounded-xl p-2.5 backdrop-blur-md border pointer-events-none"
                    style={{
                      backgroundColor: "rgba(9, 9, 11, 0.85)",
                      borderColor: "rgba(255, 255, 255, 0.15)",
                      color: "#ffffff",
                    }}
                  >
                    <p className="text-[11px] font-semibold truncate">
                      {sondage.question}
                    </p>
                    <div className="mt-1.5 space-y-1">
                      {sondage.options.map((opt, i) => (
                        <div
                          className="rounded-lg border px-2 py-1 text-[10px] truncate"
                          key={i}
                          style={{
                            backgroundColor: "rgba(255, 255, 255, 0.08)",
                            borderColor: "rgba(255, 255, 255, 0.2)",
                            color: "rgba(255, 255, 255, 0.85)",
                          }}
                        >
                          {opt || `Option ${i + 1}`}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Barre de contrôles rapides sous le canevas */}
              {choix.length > 0 ? (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    className={`px-2.5 py-1 rounded-full text-[11px] border transition ${
                      mediaContain
                        ? "border-rose-500 bg-rose-500/20 text-white font-medium"
                        : "border-white/20 text-white/70 hover:border-white/40"
                    }`}
                    onClick={() => setMediaContain((v) => !v)}
                    title="Ajuster ou couvrir"
                    type="button"
                  >
                    {mediaContain ? "Ajusté" : "Remplir"}
                  </button>
                  <button
                    className={`px-2.5 py-1 rounded-full text-[11px] border transition ${
                      mediaMirror
                        ? "border-rose-500 bg-rose-500/20 text-white font-medium"
                        : "border-white/20 text-white/70 hover:border-white/40"
                    }`}
                    onClick={() => setMediaMirror((v) => !v)}
                    title="Effet miroir"
                    type="button"
                  >
                    Miroir
                  </button>
                  {activeFilterId === "none" ? null : (
                    <button
                      className="px-2.5 py-1 rounded-full text-[11px] border border-white/20 text-white/70 hover:border-white/40 transition"
                      onClick={() => setActiveFilterId("none")}
                      type="button"
                    >
                      Filtre : {filtreActif.name}
                      <XIcon className="size-3" />
                    </button>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-white/50 text-center">
                  Glissez les stickers sur l'aperçu pour les placer
                </p>
              )}
            </div>

            {/* ── Colonne Droite: Panneau d'outils (7 col / 12) ───────────── */}
            <div className="md:col-span-7 flex flex-col overflow-hidden bg-zinc-950">
              <StoryToolsColumn
                activeFilterId={activeFilterId}
                activeTab={activeTab}
                ajouterOption={ajouterOption}
                ajouterSticker={ajouterSticker}
                backgroundId={backgroundId}
                choix={choix}
                composerTabs={composerTabs}
                indexMediaActif={indexMediaActif}
                inputRef={inputRef}
                isBadge={isBadgeSticker}
                legende={legende}
                majOption={majOption}
                mediaSelectionne={mediaSelectionne}
                retirer={retirer}
                retirerOption={retirerOption}
                retirerSticker={retirerSticker}
                SONDAGE_MAX_OPTIONS={SONDAGE_MAX_OPTIONS}
                STORY_MAX_ITEMS={STORY_MAX_ITEMS}
                STORY_MAX_STICKERS={STORY_MAX_STICKERS}
                selectionner={selectionner}
                setActiveFilterId={setActiveFilterId}
                setActiveTab={setActiveTab}
                setBackgroundId={setBackgroundId}
                setIndexMediaActif={setIndexMediaActif}
                setLegende={setLegende}
                setSondage={setSondage}
                setStickerCategory={setStickerCategory}
                setTextAlign={setTextAlign}
                setTextColor={setTextColor}
                setTextFont={setTextFont}
                setTextPosition={setTextPosition}
                setTextStyle={setTextStyle}
                sondage={sondage}
                stickerCategory={stickerCategory}
                stickerCatKeys={stickerCatKeys}
                stickers={stickers}
                stickerTabRefs={stickerTabRefs}
                tabRefs={tabRefs}
                textAlign={textAlign}
                textColor={textColor}
                textFont={textFont}
                textPosition={textPosition}
                textStyle={textStyle}
              />

              {/* ── Pied de panneau: Visibilité & Publication ─────────────── */}
              <div className="p-4 sm:p-5 border-t border-white/10 bg-zinc-950 shrink-0 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-white/50">
                      Visibilité:
                    </span>
                    {(
                      [
                        ["followers", "Abonnés"],
                        ["public", "Public"],
                        ["private", "Moi seul"],
                      ] as const
                    ).map(([val, lib]) => (
                      <button
                        className={`px-2.5 py-1 rounded-full text-[11px] border transition ${
                          visibilite === val
                            ? "border-rose-500 bg-rose-500/20 text-white font-medium"
                            : "border-white/15 text-white/60 hover:text-white"
                        }`}
                        key={val}
                        onClick={() => setVisibilite(val)}
                        type="button"
                      >
                        {lib}
                      </button>
                    ))}
                  </div>

                  <button
                    className="rounded-full bg-gradient-to-r from-rose-500 to-amber-500 px-5 py-2 text-xs font-bold shadow-lg shadow-rose-500/25 hover:brightness-110 active:scale-95 disabled:opacity-40 transition shrink-0"
                    disabled={!peutPublier}
                    onClick={publier}
                    style={{ color: "#ffffff" }}
                    type="button"
                  >
                    {publication ? "Publication…" : "Publier la Story"}
                  </button>
                </div>

                {erreur ? (
                  <p className="text-xs text-rose-400 font-medium" role="alert">
                    {erreur}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
};
