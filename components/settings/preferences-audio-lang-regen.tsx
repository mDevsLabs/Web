"use client";

import { LanguagesIcon, SettingsIcon, Volume2Icon } from "@mdevs/icons";
import type { MutableRefObject } from "react";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { AsyncErrorBanner } from "@/components/common/async-state";
import { OptionSelector } from "@/components/settings/option-selector";
import { VoiceOptionSelector } from "@/components/settings/option-selectors";
import { Label } from "@/components/ui/label";
import { DICTATION_LANGUAGES, TRANSLATION_TARGETS } from "@/lib/i18n/languages";

export function PreferencesAudioLangRegenSections({
  audioModels,
  audioModelsData,
  audioModelsError,
  audioModelVoices,
  audioSpeedDraggingRef,
  defaultAudioModel,
  defaultAudioSpeed,
  defaultAudioVoice,
  dictationLanguage,
  handleAudioModelChange,
  handleAudioSpeedCommit,
  handleAudioVoiceChange,
  handleDictationLanguageChange,
  handleRegenerateModeChange,
  handleTranslationLanguageChange,
  isLoadingAudioModels,
  isPrefsBlocked,
  isRegenBlocked,
  mutateAudioModels,
  mutateNotifPrefs,
  notifPrefsData,
  notifPrefsError,
  regenerateMode,
  setDefaultAudioSpeed,
  translationLanguage,
}: {
  audioModels: Array<{ id: string; name?: string; voices?: string[] }>;
  audioModelsData: unknown;
  audioModelsError: unknown;
  audioModelVoices: Array<{ description?: string; id: string; label?: string }>;
  audioSpeedDraggingRef: MutableRefObject<boolean>;
  defaultAudioModel: string;
  defaultAudioSpeed: number;
  defaultAudioVoice: string;
  dictationLanguage: string;
  handleAudioModelChange: (val: string) => void;
  handleAudioSpeedCommit: () => void;
  handleAudioVoiceChange: (val: string) => void;
  handleDictationLanguageChange: (val: string) => void;
  handleRegenerateModeChange: (mode: "fork" | "truncate") => void;
  handleTranslationLanguageChange: (val: string) => void;
  isLoadingAudioModels: boolean;
  isPrefsBlocked: boolean;
  isRegenBlocked: boolean;
  mutateAudioModels: () => unknown;
  mutateNotifPrefs: () => unknown;
  notifPrefsData: unknown;
  notifPrefsError: unknown;
  regenerateMode: string;
  setDefaultAudioSpeed: (val: number) => void;
  translationLanguage: string;
}) {
  return (
    <>
      <div
        className="surface-card flex flex-col gap-5 scroll-mt-6"
        id="prefs-audio"
      >
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-success/10 text-success ring-1 ring-success/20">
            <Volume2Icon className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Outil Synthèse Vocale & Audio
            </h3>
            <p className="text-xs text-muted-foreground">
              Configurez le modèle vocal, la voix par défaut et le rythme de
              lecture audio.
            </p>
          </div>
        </div>

        {audioModelsError && audioModels.length === 0 ? (
          <AsyncErrorBanner
            message="Impossible de charger les modèles de synthèse vocale."
            onRetry={() => void mutateAudioModels()}
          />
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-medium text-muted-foreground">
              Modèle audio par défaut
            </Label>
            <ModelSelectorCompact
              disabled={
                isPrefsBlocked || (isLoadingAudioModels && !audioModelsData)
              }
              models={
                audioModels.length > 0 ? (audioModels as never) : undefined
              }
              onModelChange={(val) => {
                handleAudioModelChange(val);
                const m = audioModels.find((am) => am.id === val);
                if (
                  m?.voices &&
                  Array.isArray(m.voices) &&
                  m.voices.length > 0
                ) {
                  handleAudioVoiceChange(m.voices[0]);
                }
              }}
              placeholder="Modèle audio par défaut"
              selectedModelId={defaultAudioModel}
              source="speech"
              variant="block"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label className="text-xs font-medium text-muted-foreground">
              Voix par défaut
            </Label>
            {audioModelVoices.length === 0 ? (
              <div className="h-10 flex items-center rounded-xl border border-border/60 bg-muted/30 px-3 text-sm text-muted-foreground">
                Voix par défaut du modèle
              </div>
            ) : (
              <VoiceOptionSelector
                disabled={isPrefsBlocked}
                onChange={handleAudioVoiceChange}
                value={defaultAudioVoice}
                voices={audioModelVoices as never}
              />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-2 border-t border-border/40">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium text-muted-foreground">
              Vitesse de lecture ({defaultAudioSpeed.toFixed(2)}x)
            </Label>
            <span className="text-[11px] text-muted-foreground font-mono">
              {defaultAudioSpeed === 1.0
                ? "Normal"
                : defaultAudioSpeed < 1.0
                  ? "Plus lent"
                  : "Plus rapide"}
            </span>
          </div>
          <input
            aria-label="Vitesse de lecture audio"
            className="w-full accent-foreground disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isPrefsBlocked}
            max={2.0}
            min={0.5}
            onChange={(e) =>
              setDefaultAudioSpeed(Number.parseFloat(e.target.value))
            }
            onKeyDown={() => {
              audioSpeedDraggingRef.current = true;
            }}
            onKeyUp={handleAudioSpeedCommit}
            onPointerDown={() => {
              audioSpeedDraggingRef.current = true;
            }}
            onPointerUp={handleAudioSpeedCommit}
            step={0.05}
            type="range"
            value={defaultAudioSpeed}
          />
        </div>
      </div>

      <div
        className="surface-card flex flex-col gap-5 scroll-mt-6"
        id="prefs-languages"
      >
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-info/10 text-info ring-1 ring-info/20">
            <LanguagesIcon className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">Langues</h3>
            <p className="text-xs text-muted-foreground">
              Langue de dictée vocale et langue de traduction par défaut des
              réponses.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-medium text-muted-foreground">
              Langue de dictée vocale
            </Label>
            <OptionSelector
              disabled={isPrefsBlocked}
              items={DICTATION_LANGUAGES.map((entry) => ({
                id: entry.value,
                label: entry.label,
              }))}
              onChange={handleDictationLanguageChange}
              value={dictationLanguage}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label className="text-xs font-medium text-muted-foreground">
              Traduire les réponses en
            </Label>
            <OptionSelector
              disabled={isPrefsBlocked}
              items={TRANSLATION_TARGETS.map((entry) => ({
                id: entry.code,
                label: entry.label,
              }))}
              onChange={handleTranslationLanguageChange}
              value={translationLanguage}
            />
          </div>
        </div>
      </div>

      <div
        className="surface-card flex flex-col gap-4 scroll-mt-6"
        id="prefs-regenerate"
      >
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-muted text-foreground ring-1 ring-border/60">
            <SettingsIcon className="size-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Mode régénération des messages
            </h3>
            <p className="text-xs text-muted-foreground">
              Choisissez le comportement du bouton « Régénérer » sur les
              messages de l'assistant.
            </p>
          </div>
        </div>
        {notifPrefsError && !notifPrefsData ? (
          <AsyncErrorBanner
            message="Impossible de charger le mode de régénération."
            onRetry={() => void mutateNotifPrefs()}
          />
        ) : null}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            className={`p-3 rounded-xl border text-left flex flex-col gap-1 cursor-pointer transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
              regenerateMode === "truncate"
                ? "bg-primary/10 border-primary/30 ring-1 ring-primary/20"
                : "bg-muted/20 border-border/50 hover:bg-muted/40"
            }`}
            disabled={isRegenBlocked}
            onClick={() => handleRegenerateModeChange("truncate")}
            type="button"
          >
            <span className="text-sm font-semibold text-foreground">
              Tronquer
            </span>
            <span className="text-xs text-muted-foreground leading-tight">
              Supprime les messages suivants et régénère à partir du message
              ciblé.
            </span>
          </button>
          <button
            className={`p-3 rounded-xl border text-left flex flex-col gap-1 cursor-pointer transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
              regenerateMode === "fork"
                ? "bg-primary/10 border-primary/30 ring-1 ring-primary/20"
                : "bg-muted/20 border-border/50 hover:bg-muted/40"
            }`}
            disabled={isRegenBlocked}
            onClick={() => handleRegenerateModeChange("fork")}
            type="button"
          >
            <span className="text-sm font-semibold text-foreground">
              Fork (Brancher)
            </span>
            <span className="text-xs text-muted-foreground leading-tight">
              Crée une nouvelle conversation branchée, l'historique original
              reste intact.
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
