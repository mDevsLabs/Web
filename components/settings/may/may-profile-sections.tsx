"use client";

import { ExternalLink, Plus, Trash2 } from "@mdevs/icons";
import Link from "next/link";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import {
  MAY_DISPLAY_NAME_MAX_LENGTH,
  MAY_EMOJI_LEVEL_LABELS,
  MAY_NAME,
  MAY_PROACTIVITY_LABELS,
  MAY_REACTIONS_MODE_LABELS,
  MAY_RESPONSE_LENGTH_LABELS,
  MAY_TONE_LABELS,
  type MayEmojiLevel,
  type MayProactivityLevel,
  type MayReactionsMode,
  type MayResponseLength,
  type MaySettingsDTO,
  type MayTone,
  resolveMayDisplayName,
} from "@/lib/may/contracts";
import type { InterestItem, SharedMemoryItem } from "./types";

/**
 * Sections 1 à 3 des paramètres May : profil/style, centres d'intérêt et
 * mémoire partagée avec Chat, Agent et Plan.
 */
export function MayProfileSections({
  assistantName,
  displayNameDraft,
  interests,
  memories,
  memoryLimit,
  memoryQuery,
  newInterest,
  newMemory,
  onAddInterest,
  onAddMemory,
  onDeleteInterest,
  onDeleteMemory,
  onDisplayNameDraftChange,
  onMemoryQueryChange,
  onNewInterestChange,
  onNewMemoryChange,
  onPatchSettings,
  onSaveDisplayName,
  savingDisplayName,
  settings,
}: {
  assistantName: string;
  displayNameDraft: string;
  interests: InterestItem[];
  memories: SharedMemoryItem[];
  memoryLimit: number;
  memoryQuery: string;
  newInterest: string;
  newMemory: string;
  onAddInterest: () => void;
  onAddMemory: () => void;
  onDeleteInterest: (id: string) => void;
  onDeleteMemory: (id: string) => void;
  onDisplayNameDraftChange: (value: string) => void;
  onMemoryQueryChange: (value: string) => void;
  onNewInterestChange: (value: string) => void;
  onNewMemoryChange: (value: string) => void;
  onPatchSettings: (patch: Record<string, unknown>) => void;
  onSaveDisplayName: (nextRaw: string | null) => void;
  savingDisplayName: boolean;
  settings: MaySettingsDTO;
}) {
  const declaredInterests = interests.filter((i) => i.origin !== "inferred");
  const inferredInterests = interests.filter((i) => i.origin === "inferred");
  const filteredMemories = memories.filter((m) =>
    memoryQuery.trim()
      ? m.content.toLowerCase().includes(memoryQuery.trim().toLowerCase())
      : true
  );

  return (
    <>
      <section className="surface-card space-y-4 scroll-mt-6" id="may-profile">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <MayAvatar interactive state="breathing" variant="header" />
            <div>
              <h2 className="text-base font-semibold">
                Profil de {resolveMayDisplayName(settings.displayName)}
              </h2>
              <p className="text-xs text-muted-foreground">
                Son nom est personnalisable. Son avatar étoile arc-en-ciel reste
                fixe.
              </p>
            </div>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href="/may">Ouvrir le fil</Link>
          </Button>
        </div>

        <div className="space-y-1.5">
          <label
            className="text-xs font-medium text-muted-foreground"
            htmlFor="may-display-name"
          >
            Nom affiché (avatar fixe)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className="field-input flex-1"
              id="may-display-name"
              maxLength={MAY_DISPLAY_NAME_MAX_LENGTH}
              onChange={(e) => onDisplayNameDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onSaveDisplayName(displayNameDraft);
                }
              }}
              placeholder={MAY_NAME}
              type="text"
              value={displayNameDraft}
            />
            <Button
              disabled={
                savingDisplayName ||
                resolveMayDisplayName(displayNameDraft) ===
                  resolveMayDisplayName(settings.displayName)
              }
              onClick={() => onSaveDisplayName(displayNameDraft)}
              size="sm"
              type="button"
              variant="outline"
            >
              {savingDisplayName ? "Enregistrement…" : "Enregistrer"}
            </Button>
            {resolveMayDisplayName(settings.displayName) === MAY_NAME ? null : (
              <Button
                disabled={savingDisplayName}
                onClick={() => onSaveDisplayName(null)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Réinitialiser
              </Button>
            )}
          </div>
        </div>

        <p className="surface-muted text-xs text-muted-foreground">
          {assistantName} suit également votre mémoire partagée et les consignes
          définies dans l&apos;onglet{" "}
          <Link
            className="font-medium text-foreground underline underline-offset-2"
            href="/settings?tab=personalization"
          >
            Personnalisation
          </Link>
          .
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Ton</span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                onPatchSettings({ tone: e.target.value as MayTone })
              }
              value={settings.tone}
            >
              <option value="warm_natural">
                {MAY_TONE_LABELS.warm_natural}
              </option>
              <option value="direct">{MAY_TONE_LABELS.direct}</option>
              <option value="calm">{MAY_TONE_LABELS.calm}</option>
              <option value="playful">{MAY_TONE_LABELS.playful}</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Emojis dans ses réponses
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                onPatchSettings({ emojiLevel: e.target.value as MayEmojiLevel })
              }
              value={settings.emojiLevel}
            >
              <option value="none">{MAY_EMOJI_LEVEL_LABELS.none}</option>
              <option value="subtle">{MAY_EMOJI_LEVEL_LABELS.subtle}</option>
              <option value="balanced">
                {MAY_EMOJI_LEVEL_LABELS.balanced}
              </option>
              <option value="expressive">
                {MAY_EMOJI_LEVEL_LABELS.expressive}
              </option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Longueur des réponses
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                onPatchSettings({
                  responseLength: e.target.value as MayResponseLength,
                })
              }
              value={settings.responseLength}
            >
              <option value="concise">
                {MAY_RESPONSE_LENGTH_LABELS.concise}
              </option>
              <option value="balanced">
                {MAY_RESPONSE_LENGTH_LABELS.balanced}
              </option>
              <option value="detailed">
                {MAY_RESPONSE_LENGTH_LABELS.detailed}
              </option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Proactivité
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                onPatchSettings({
                  proactivityLevel: e.target.value as MayProactivityLevel,
                })
              }
              value={settings.proactivityLevel}
            >
              <option value="low">{MAY_PROACTIVITY_LABELS.low}</option>
              <option value="balanced">
                {MAY_PROACTIVITY_LABELS.balanced}
              </option>
              <option value="high">{MAY_PROACTIVITY_LABELS.high}</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Réactions emoji de {assistantName}
            </span>
            <select
              className="field-input w-full"
              onChange={(e) =>
                onPatchSettings({
                  mayReactionsMode: e.target.value as MayReactionsMode,
                })
              }
              value={settings.mayReactionsMode}
            >
              <option value="off">{MAY_REACTIONS_MODE_LABELS.off}</option>
              <option value="discreet">
                {MAY_REACTIONS_MODE_LABELS.discreet} (par défaut)
              </option>
              <option value="expressive">
                {MAY_REACTIONS_MODE_LABELS.expressive}
              </option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">
              Fuseau horaire (minuit strict du briefing)
            </span>
            <input
              className="field-input w-full"
              defaultValue={settings.timezone}
              onBlur={(e) => {
                if (e.target.value.trim() !== settings.timezone) {
                  onPatchSettings({ timezone: e.target.value.trim() });
                }
              }}
            />
          </label>
        </div>
      </section>

      <section
        className="surface-card space-y-4 scroll-mt-6"
        id="may-interests"
      >
        <div>
          <h3 className="text-base font-semibold">Centres d&apos;intérêt</h3>
          <p className="text-xs text-muted-foreground">
            Les intérêts déduits affichent leur source exacte. En supprimer un
            empêche {assistantName} de le redéduire depuis cette même source.
            Les catégories sensibles (santé, politique, religion, orientation,
            finances personnelles, adresse précise) ne sont jamais déduites.
          </p>
        </div>

        <div className="flex gap-2">
          <input
            className="field-input flex-1"
            onChange={(e) => onNewInterestChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onAddInterest();
              }
            }}
            placeholder="Ajouter un centre d'intérêt…"
            value={newInterest}
          />
          <Button
            onClick={onAddInterest}
            size="sm"
            type="button"
            variant="outline"
          >
            <Plus className="mr-1 size-4" />
            Ajouter
          </Button>
        </div>

        <div className="space-y-3">
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Déclarés &amp; ajoutés manuellement ({declaredInterests.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {declaredInterests.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aucun pour l&apos;instant.
                </p>
              ) : (
                declaredInterests.map((item) => (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-3 py-1 text-xs"
                    key={item.id}
                  >
                    {item.label}
                    <button
                      aria-label={`Supprimer ${item.label}`}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => onDeleteInterest(item.id)}
                      type="button"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="border-t border-border/60 pt-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Déduits silencieusement par {assistantName} (
              {inferredInterests.length})
            </p>
            {inferredInterests.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Aucun intérêt déduit automatiquement pour le moment.
              </p>
            ) : (
              <div className="space-y-2">
                {inferredInterests.map((item) => (
                  <div
                    className="flex items-start justify-between gap-3 rounded-xl border border-border/60 p-3 text-xs"
                    key={item.id}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {item.label}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                          Confiance {Math.round(item.confidence * 100)} %
                        </span>
                        {item.sourceMessageDate && (
                          <span className="text-muted-foreground">
                            {new Date(
                              item.sourceMessageDate
                            ).toLocaleDateString("fr-FR")}
                          </span>
                        )}
                      </div>
                      {item.sourceMessageExcerpt && (
                        <p className="italic text-muted-foreground">
                          « {item.sourceMessageExcerpt} »
                        </p>
                      )}
                      {item.sourceMessageId && (
                        <Link
                          className="inline-flex items-center gap-1 text-info underline"
                          href={`/may?message=${encodeURIComponent(item.sourceMessageId)}`}
                        >
                          Voir le message source
                          <ExternalLink className="size-3" />
                        </Link>
                      )}
                    </div>
                    <Button
                      onClick={() => onDeleteInterest(item.id)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="surface-card space-y-4 scroll-mt-6" id="may-memory">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Mémoire partagée</h3>
            <p className="text-xs text-muted-foreground">
              Partagée avec Chat, Agent et Plan (Plan est strictement lecture
              seule). {memories.length} / {memoryLimit} souvenirs.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="field-input flex-1"
            onChange={(e) => onMemoryQueryChange(e.target.value)}
            placeholder="Filtrer vos souvenirs…"
            value={memoryQuery}
          />
          <div className="flex flex-1 gap-2">
            <input
              className="field-input flex-1"
              onChange={(e) => onNewMemoryChange(e.target.value)}
              placeholder="Ajouter un souvenir manuel…"
              value={newMemory}
            />
            <Button
              onClick={onAddMemory}
              size="sm"
              type="button"
              variant="outline"
            >
              Ajouter
            </Button>
          </div>
        </div>

        <div className="max-h-72 space-y-2 overflow-y-auto">
          {filteredMemories.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucun souvenir correspondant.
            </p>
          ) : (
            filteredMemories.map((mem) => (
              <div
                className="flex items-start justify-between gap-3 rounded-xl border border-border/60 p-3 text-xs"
                key={mem.id}
              >
                <div className="space-y-1">
                  <p className="text-foreground">{mem.content}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Origine : {mem.origin} · Type : {mem.kind} ·{" "}
                    {new Date(mem.createdAt).toLocaleDateString("fr-FR")}
                  </p>
                </div>
                <Button
                  onClick={() => onDeleteMemory(mem.id)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 className="size-3.5 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
}
