import { CheckIcon, ImagesIcon, SparklesIcon, XIcon } from "@mdevs/icons";
import type React from "react";
import {
  describeStorySticker,
  StoryStickerGlyph,
} from "@/components/vibe/stories/story-sticker-glyphs";
import {
  BACKGROUND_PRESETS,
  MEDIA_FILTERS,
  STICKER_CATEGORIES,
  TEXT_COLORS,
  TEXT_FONTS,
  TEXT_STYLES,
} from "@/components/vibe/stories/story-styles";
import { haptics } from "@/lib/vibe/services/haptics";
import {
  formatMediaLimit,
  STORY_MEDIA_MAX_BYTES,
} from "@/lib/vibe/services/tierLimits";
import type { StorySticker } from "@/lib/vibe/types/vibe";

export type StoryComposerTabId =
  "media" | "colors" | "text" | "stickers" | "filters" | "poll";

export interface StoryToolsColumnProps {
  activeFilterId: string;
  activeTab: StoryComposerTabId;
  ajouterOption: () => void;
  ajouterSticker: (glyph: string) => void;
  backgroundId: string;
  choix: Array<{ fichier: File; objetUrl: string; type: "image" | "video" }>;
  composerTabs: ReadonlyArray<readonly [StoryComposerTabId, string]>;
  indexMediaActif: number;
  inputRef: React.RefObject<HTMLInputElement | null>;
  isBadge: (glyph: string) => boolean;
  legende: string;
  majOption: (idx: number, val: string) => void;
  mediaSelectionne: {
    fichier: File;
    objetUrl: string;
    type: "image" | "video";
  } | null;
  retirer: (objetUrl: string) => void;
  retirerOption: (idx: number) => void;
  retirerSticker: (index: number) => void;
  SONDAGE_MAX_OPTIONS: number;
  STORY_MAX_ITEMS: number;
  STORY_MAX_STICKERS: number;
  selectionner: (files: FileList | null) => void;
  setActiveFilterId: (id: string) => void;
  setActiveTab: (tab: StoryComposerTabId) => void;
  setBackgroundId: (id: string) => void;
  setIndexMediaActif: (idx: number) => void;
  setLegende: (v: string) => void;
  setSondage: React.Dispatch<
    React.SetStateAction<{
      actif: boolean;
      options: string[];
      question: string;
    }>
  >;
  setStickerCategory: (cat: any) => void;
  setTextAlign: (a: "left" | "center" | "right") => void;
  setTextColor: (c: string) => void;
  setTextFont: (f: string) => void;
  setTextPosition: (p: "top" | "center" | "bottom") => void;
  setTextStyle: (s: any) => void;
  sondage: { actif: boolean; options: string[]; question: string };
  stickerCategory: keyof typeof STICKER_CATEGORIES;
  stickerCatKeys: readonly (keyof typeof STICKER_CATEGORIES)[];
  stickers: StorySticker[];
  stickerTabRefs: React.MutableRefObject<
    Record<string, HTMLButtonElement | null>
  >;
  tabRefs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>;
  textAlign: "left" | "center" | "right";
  textColor: string;
  textFont: string;
  textPosition: "top" | "center" | "bottom";
  textStyle: any;
}

export function StoryToolsColumn(props: StoryToolsColumnProps) {
  const {
    activeFilterId,
    activeTab,
    ajouterOption,
    ajouterSticker,
    backgroundId,
    choix,
    composerTabs,
    indexMediaActif,
    inputRef,
    isBadge,
    legende,
    majOption,
    mediaSelectionne,
    retirer,
    retirerOption,
    retirerSticker,
    selectionner,
    setActiveFilterId,
    setActiveTab,
    setBackgroundId,
    setIndexMediaActif,
    setLegende,
    setSondage,
    setStickerCategory,
    setTextAlign,
    setTextColor,
    setTextFont,
    setTextPosition,
    setTextStyle,
    sondage,
    SONDAGE_MAX_OPTIONS,
    stickerCategory,
    stickerCatKeys,
    stickerTabRefs,
    stickers,
    STORY_MAX_ITEMS,
    STORY_MAX_STICKERS,
    tabRefs,
    textAlign,
    textColor,
    textFont,
    textPosition,
    textStyle,
  } = props;
  return (
    <>
      {/* Barre d'onglets ergonomique */}
      <div
        aria-label="Outils de création de story"
        className="flex border-b border-white/10 overflow-x-auto no-scrollbar shrink-0 bg-zinc-900/30"
        role="tablist"
      >
        {composerTabs.map(([tabKey, label], tabIndex) => {
          const isSelected = activeTab === tabKey;
          return (
            <button
              aria-controls={`story-tabpanel-${tabKey}`}
              aria-selected={isSelected}
              className={`min-h-11 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap transition border-b-2 ${
                isSelected
                  ? "border-rose-500 text-white bg-white/5"
                  : "border-transparent text-white/60 hover:text-white hover:bg-white/5"
              }`}
              id={`story-tab-${tabKey}`}
              key={tabKey}
              onClick={() => {
                setActiveTab(tabKey);
                haptics.light();
              }}
              onKeyDown={(e) => {
                let nextIdx: number | null = null;
                if (e.key === "ArrowRight") {
                  nextIdx = (tabIndex + 1) % composerTabs.length;
                } else if (e.key === "ArrowLeft") {
                  nextIdx =
                    (tabIndex - 1 + composerTabs.length) % composerTabs.length;
                } else if (e.key === "Home") {
                  nextIdx = 0;
                } else if (e.key === "End") {
                  nextIdx = composerTabs.length - 1;
                }
                if (nextIdx !== null) {
                  e.preventDefault();
                  const nextTab = composerTabs[nextIdx][0];
                  setActiveTab(nextTab);
                  haptics.light();
                  tabRefs.current[nextTab]?.focus();
                }
              }}
              ref={(el) => {
                tabRefs.current[tabKey] = el;
              }}
              role="tab"
              tabIndex={isSelected ? 0 : -1}
              type="button"
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Contenu de l'onglet actif */}
      <div
        aria-labelledby={`story-tab-${activeTab}`}
        className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4"
        id={`story-tabpanel-${activeTab}`}
        role="tabpanel"
      >
        {/* ── Onglet 1: Média ─────────────────────────────────────── */}
        {activeTab === "media" ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-white">
                  Médias de la story
                </h3>
                <p className="text-[11px] text-white/50">
                  Photos ou vidéos jusqu'à{" "}
                  {formatMediaLimit(STORY_MEDIA_MAX_BYTES)}
                </p>
              </div>
              <span className="text-[11px] text-white/40">
                {choix.length}/{STORY_MAX_ITEMS}
              </span>
            </div>

            <input
              accept="image/*,video/*"
              className="hidden"
              multiple
              onChange={(e) => selectionner(e.target.files)}
              ref={inputRef}
              type="file"
            />

            {choix.length > 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {choix.map((c, i) => (
                  <div
                    className={`relative aspect-[9/16] overflow-hidden rounded-xl border-2 transition ${
                      indexMediaActif === i
                        ? "border-rose-500 ring-2 ring-rose-500/20"
                        : "border-white/10 hover:border-white/30"
                    }`}
                    key={c.objetUrl}
                  >
                    <button
                      aria-label={`Sélectionner le média ${i + 1}`}
                      aria-pressed={indexMediaActif === i}
                      className="block h-full w-full cursor-pointer"
                      onClick={() => setIndexMediaActif(i)}
                      type="button"
                    >
                      {c.type === "video" ? (
                        <video
                          className="h-full w-full object-cover"
                          muted
                          playsInline
                          src={c.objetUrl}
                        />
                      ) : (
                        <img
                          alt=""
                          className="h-full w-full object-cover"
                          src={c.objetUrl}
                        />
                      )}
                    </button>
                    <button
                      aria-label={`Supprimer le média ${i + 1}`}
                      className="absolute -right-2 -top-2 flex size-11 items-center justify-center rounded-full"
                      onClick={(e) => {
                        e.stopPropagation();
                        retirer(c.objetUrl);
                      }}
                      type="button"
                    >
                      <span
                        aria-hidden="true"
                        className="flex size-5 items-center justify-center rounded-full text-[10px]"
                        style={{
                          backgroundColor: "rgba(9, 9, 11, 0.78)",
                          color: "#ffffff",
                        }}
                      >
                        <XIcon className="size-3" />
                      </span>
                    </button>
                  </div>
                ))}

                {choix.length < STORY_MAX_ITEMS ? (
                  <button
                    className="flex aspect-[9/16] flex-col items-center justify-center rounded-xl border border-dashed border-white/20 text-white/60 hover:border-white/40 hover:text-white transition"
                    onClick={() => inputRef.current?.click()}
                    type="button"
                  >
                    <span className="text-xl">＋</span>
                    <span className="text-[10px] mt-1">Ajouter</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <button
                className="flex h-36 w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-white/15 bg-white/5 hover:border-rose-500/50 hover:bg-white/10 transition text-white/70"
                onClick={() => inputRef.current?.click()}
                type="button"
              >
                <ImagesIcon className="size-7" />
                <span className="text-xs font-semibold text-white">
                  Choisir une photo ou une vidéo
                </span>
                <span className="text-[11px] text-white/50">
                  ≤ 50 Mo · Ou composez une story de texte
                </span>
              </button>
            )}
          </div>
        ) : null}

        {/* ── Onglet 2: Fonds & Couleurs ──────────────────────────── */}
        {activeTab === "colors" ? (
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-white">
                Arrière-plan de la story
              </h3>
              <p className="text-[11px] text-white/50">
                Appliqué aux stories de texte ou en mode ajusté
              </p>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {BACKGROUND_PRESETS.map((preset) => {
                const isSelected = backgroundId === preset.id;
                return (
                  <button
                    className={`relative h-14 rounded-xl p-2 flex flex-col justify-end text-left border transition overflow-hidden group ${
                      isSelected
                        ? "border-rose-500 ring-2 ring-rose-500/30 scale-[1.02]"
                        : "border-white/15 hover:border-white/35"
                    }`}
                    key={preset.id}
                    onClick={() => {
                      setBackgroundId(preset.id);
                      haptics.light();
                    }}
                    style={{
                      background: preset.preview,
                      color: "#ffffff",
                    }}
                    type="button"
                  >
                    <span
                      className="text-[10px] font-bold truncate"
                      style={{
                        color: "#ffffff",
                        textShadow: "0 1px 4px rgba(0, 0, 0, 0.75)",
                      }}
                    >
                      {preset.name}
                    </span>
                    {isSelected ? (
                      <span
                        className="absolute top-1 right-1 size-4 rounded-full bg-rose-500 text-[9px] flex items-center justify-center font-bold shadow"
                        style={{ color: "#ffffff" }}
                      >
                        <CheckIcon className="size-3" />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* ── Onglet 3: Texte & Typographie ───────────────────────── */}
        {activeTab === "text" ? (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">
                  Texte & Légende
                </h3>
                <span className="text-[11px] text-white/40">
                  {legende.length}/500
                </span>
              </div>
              <textarea
                aria-label="Texte et légende de la story"
                className="mt-1.5 w-full resize-none rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-rose-500 focus-visible:ring-2 focus-visible:ring-rose-500/60 transition"
                maxLength={500}
                onChange={(e) => setLegende(e.target.value)}
                placeholder="Écrivez votre message ou légende ici..."
                rows={3}
                value={legende}
              />
            </div>

            {/* Polices */}
            <div>
              <p className="text-[11px] font-medium text-white/70 mb-1.5">
                Style de police
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TEXT_FONTS.map((f) => (
                  <button
                    className={`px-3 py-1.5 rounded-xl text-xs border transition ${
                      textFont === f.id
                        ? "border-rose-500 bg-rose-500/20 text-white font-semibold"
                        : "border-white/15 text-white/70 hover:border-white/30"
                    } ${f.className}`}
                    key={f.id}
                    onClick={() => setTextFont(f.id)}
                    type="button"
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Habillage du texte */}
            <div>
              <p className="text-[11px] font-medium text-white/70 mb-1.5">
                Habillage du texte
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {TEXT_STYLES.map((st) => (
                  <button
                    className={`px-2 py-1.5 rounded-xl text-xs border transition text-center ${
                      textStyle === st.id
                        ? "border-rose-500 bg-rose-500/20 text-white font-medium"
                        : "border-white/15 text-white/70 hover:border-white/30"
                    }`}
                    key={st.id}
                    onClick={() => setTextStyle(st.id)}
                    type="button"
                  >
                    {st.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Couleurs de texte */}
            <div>
              <p className="text-[11px] font-medium text-white/70 mb-1.5">
                Couleur du texte
              </p>
              <div className="flex items-center gap-2">
                {TEXT_COLORS.map((c) => (
                  <button
                    aria-label={c.name}
                    className={`size-6 rounded-full border-2 transition ${
                      textColor === c.value
                        ? "border-rose-500 ring-2 ring-rose-500/30 scale-110 shadow-md"
                        : "border-white/25 hover:scale-105"
                    }`}
                    key={c.value}
                    onClick={() => setTextColor(c.value)}
                    style={{ backgroundColor: c.value }}
                    type="button"
                  />
                ))}
              </div>
            </div>

            {/* Alignement et position */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <p className="text-[11px] font-medium text-white/70 mb-1.5">
                  Alignement
                </p>
                <div className="flex rounded-xl border border-white/15 overflow-hidden p-0.5 bg-white/5">
                  {(
                    [
                      ["left", "Gauche"],
                      ["center", "Centre"],
                      ["right", "Droite"],
                    ] as const
                  ).map(([val, lib]) => (
                    <button
                      className={`flex-1 py-1 text-[11px] rounded-lg transition ${
                        textAlign === val
                          ? "bg-white/20 text-white font-medium"
                          : "text-white/60 hover:text-white"
                      }`}
                      key={val}
                      onClick={() => setTextAlign(val)}
                      type="button"
                    >
                      {lib}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-medium text-white/70 mb-1.5">
                  Position
                </p>
                <div className="flex rounded-xl border border-white/15 overflow-hidden p-0.5 bg-white/5">
                  {(
                    [
                      ["top", "Haut"],
                      ["center", "Centre"],
                      ["bottom", "Bas"],
                    ] as const
                  ).map(([val, lib]) => (
                    <button
                      className={`flex-1 py-1 text-[11px] rounded-lg transition ${
                        textPosition === val
                          ? "bg-white/20 text-white font-medium"
                          : "text-white/60 hover:text-white"
                      }`}
                      key={val}
                      onClick={() => setTextPosition(val)}
                      type="button"
                    >
                      {lib}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* ── Onglet 4: Stickers ──────────────────────────────────── */}
        {activeTab === "stickers" ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-white">
                  Ajouter des stickers
                </h3>
                <p className="text-[11px] text-white/50">
                  Touchez pour ajouter, glissez sur l'aperçu pour positionner
                </p>
              </div>
              <span className="text-[11px] text-white/40">
                {stickers.length}/{STORY_MAX_STICKERS}
              </span>
            </div>

            {/* Sous-onglets de catégories */}
            <div
              aria-label="Catégories de stickers"
              className="flex gap-1 rounded-xl bg-white/5 p-1 border border-white/10"
              role="tablist"
            >
              {stickerCatKeys.map((cat, catIndex) => {
                const isCatActive = stickerCategory === cat;
                return (
                  <button
                    aria-selected={isCatActive}
                    className={`min-h-11 flex-1 py-1 rounded-lg text-[11px] font-medium transition ${
                      isCatActive
                        ? "bg-rose-500 shadow"
                        : "text-white/60 hover:text-white"
                    }`}
                    key={cat}
                    onClick={() => setStickerCategory(cat)}
                    onKeyDown={(e) => {
                      let nextIdx: number | null = null;
                      if (e.key === "ArrowRight") {
                        nextIdx = (catIndex + 1) % stickerCatKeys.length;
                      } else if (e.key === "ArrowLeft") {
                        nextIdx =
                          (catIndex - 1 + stickerCatKeys.length) %
                          stickerCatKeys.length;
                      }
                      if (nextIdx !== null) {
                        e.preventDefault();
                        const nextCat = stickerCatKeys[nextIdx];
                        setStickerCategory(nextCat);
                        stickerTabRefs.current[nextCat]?.focus();
                      }
                    }}
                    ref={(el) => {
                      stickerTabRefs.current[cat] = el;
                    }}
                    role="tab"
                    style={isCatActive ? { color: "#ffffff" } : undefined}
                    tabIndex={isCatActive ? 0 : -1}
                    type="button"
                  >
                    {STICKER_CATEGORIES[cat].label}
                  </button>
                );
              })}
            </div>

            {/* Palette de stickers de la catégorie */}
            <div className="flex flex-wrap gap-2 p-1">
              {STICKER_CATEGORIES[stickerCategory].stickers.map((st) => {
                const estBadge = isBadge(st);
                const label =
                  st === "HEURE_LOCALE"
                    ? "Heure"
                    : st === "DATE_JOUR"
                      ? "Date"
                      : describeStorySticker(st);
                return (
                  <button
                    aria-label={label}
                    className={`rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm transition hover:bg-white/15 active:scale-110 disabled:opacity-30 ${
                      estBadge ? "vibe-story-badge" : "text-2xl"
                    }`}
                    disabled={stickers.length >= STORY_MAX_STICKERS}
                    key={st}
                    onClick={() => ajouterSticker(st)}
                    type="button"
                  >
                    {estBadge ? (
                      label
                    ) : (
                      <StoryStickerGlyph className="size-6" value={st} />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Liste des stickers actifs */}
            {stickers.length > 0 ? (
              <div className="pt-2 border-t border-white/10">
                <p className="text-[11px] font-medium text-white/70 mb-2">
                  Stickers sur la story
                </p>
                <div className="flex flex-wrap gap-2">
                  {stickers.map((st, i) => (
                    <div
                      className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-white"
                      key={i}
                    >
                      <StoryStickerGlyph className="size-4" value={st.emoji} />
                      <button
                        aria-label={`Retirer le sticker ${describeStorySticker(st.emoji)}`}
                        className="flex min-h-11 min-w-11 items-center justify-center text-white/50 hover:text-white text-xs"
                        onClick={() => retirerSticker(i)}
                        type="button"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ── Onglet 5: Retouches & Filtres ───────────────────────── */}
        {activeTab === "filters" ? (
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-white">
                Filtres photo
              </h3>
              <p className="text-[11px] text-white/50">
                Sublimez l'ambiance visuelle de votre média
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MEDIA_FILTERS.map((f) => {
                const isSelected = activeFilterId === f.id;
                return (
                  <button
                    className={`p-2 rounded-xl border flex flex-col items-center gap-1.5 transition ${
                      isSelected
                        ? "border-rose-500 bg-rose-500/15"
                        : "border-white/10 bg-white/5 hover:border-white/30"
                    }`}
                    key={f.id}
                    onClick={() => {
                      setActiveFilterId(f.id);
                      haptics.light();
                    }}
                    type="button"
                  >
                    <div
                      className="size-12 rounded-lg flex items-center justify-center overflow-hidden border border-white/15"
                      style={{
                        background:
                          "linear-gradient(135deg, #f59e0b 0%, #f43f5e 50%, #3b82f6 100%)",
                        filter: f.filter,
                      }}
                    >
                      {mediaSelectionne ? (
                        mediaSelectionne.type === "video" ? (
                          <video
                            className="h-full w-full object-cover"
                            muted
                            playsInline
                            src={mediaSelectionne.objetUrl}
                          />
                        ) : (
                          <img
                            alt=""
                            className="h-full w-full object-cover"
                            src={mediaSelectionne.objetUrl}
                          />
                        )
                      ) : (
                        <span
                          className="text-base font-bold"
                          style={{ color: "#ffffff" }}
                        >
                          <SparklesIcon className="size-4" />
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] ${
                        isSelected ? "text-white font-bold" : "text-white/70"
                      }`}
                    >
                      {f.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* ── Onglet 6: Sondage ───────────────────────────────────── */}
        {activeTab === "poll" ? (
          <div className="space-y-4">
            <label className="flex items-center justify-between text-xs font-medium text-white/90 p-3 rounded-xl border border-white/15 bg-white/5 cursor-pointer">
              <div>
                <span>Activer un sondage interactif</span>
                <p className="text-[11px] text-white/40">
                  Vos spectateurs pourront voter directement
                </p>
              </div>
              <input
                checked={sondage.actif}
                className="size-4 accent-rose-500"
                onChange={(e) =>
                  setSondage((actuel) => ({
                    ...actuel,
                    actif: e.target.checked,
                  }))
                }
                type="checkbox"
              />
            </label>

            {sondage.actif ? (
              <div className="space-y-3 pt-1">
                <div>
                  <label
                    className="text-[11px] font-medium text-white/70"
                    htmlFor="story-poll-question"
                  >
                    Question du sondage
                  </label>
                  <input
                    className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-rose-500 focus-visible:ring-2 focus-visible:ring-rose-500/60"
                    id="story-poll-question"
                    maxLength={120}
                    onChange={(e) =>
                      setSondage((actuel) => ({
                        ...actuel,
                        question: e.target.value,
                      }))
                    }
                    placeholder="Ex: Vous préférez quoi?"
                    value={sondage.question}
                  />
                </div>

                <div className="space-y-2">
                  <span className="block text-[11px] font-medium text-white/70">
                    Options de réponse (2 à 4)
                  </span>
                  {sondage.options.map((option, index) => (
                    <div className="flex items-center gap-2" key={index}>
                      <input
                        aria-label={`Option ${index + 1}`}
                        className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-rose-500 focus-visible:ring-2 focus-visible:ring-rose-500/60"
                        maxLength={60}
                        onChange={(e) => majOption(index, e.target.value)}
                        placeholder={`Option ${index + 1}`}
                        value={option}
                      />
                      {sondage.options.length > 2 ? (
                        <button
                          aria-label={`Supprimer l'option ${index + 1}`}
                          className="size-11 rounded-full border border-white/15 text-white/50 hover:text-white hover:bg-white/10 flex items-center justify-center text-xs shrink-0"
                          onClick={() => retirerOption(index)}
                          type="button"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}

                  {sondage.options.length < SONDAGE_MAX_OPTIONS ? (
                    <button
                      className="mt-1 rounded-xl border border-dashed border-white/20 px-3 py-1.5 text-xs text-white/70 hover:border-white/40 hover:text-white transition w-full"
                      onClick={ajouterOption}
                      type="button"
                    >
                      ＋ Ajouter une option
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
