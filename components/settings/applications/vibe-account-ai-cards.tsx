"use client";

import {
  CpuIcon,
  ExternalLinkIcon,
  SparklesIcon,
  UserCheckIcon,
  Volume2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import type { FormEvent } from "react";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  SYSTEM_VOICE_SENTINEL,
  type VibeSettingsSectionProps,
} from "./vibe-section-moderation";

/**
 * Carte d'édition du pseudonyme, du nom d'affichage et de l'accès au profil Vibe.
 */
export function VibeIdentityCard({
  isSavingVibeProfile,
  onChangeDisplayName,
  onChangeUsername,
  onSubmit,
  tier,
  vibeAccountUsername,
  vibeDisplayNameDraft,
  vibeUsernameDraft,
}: {
  isSavingVibeProfile: boolean;
  onChangeDisplayName: (value: string) => void;
  onChangeUsername: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  tier?: string;
  vibeAccountUsername: string;
  vibeDisplayNameDraft: string;
  vibeUsernameDraft: string;
}) {
  return (
    <form
      className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
      id="vibe-account"
      onSubmit={onSubmit}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
          <UserCheckIcon className="size-4 text-primary" />
          <span>Compte &amp; Profil Vibe</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {vibeAccountUsername ? (
            <Link
              className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60 transition-colors"
              href={`/vibe/@${vibeAccountUsername}?edit=1`}
            >
              <span>Éditer bio, avatar &amp; bannière</span>
              <ExternalLinkIcon className="size-3" />
            </Link>
          ) : null}
          <Link
            className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60 transition-colors"
            href="/vibe/settings"
          >
            <span>Ouvrir Paramètres Vibe</span>
            <ExternalLinkIcon className="size-3" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Pseudonyme Vibe (@pseudo)
          </label>
          <input
            className="field-input text-xs w-full py-1.5 px-2.5 rounded-lg border border-border/70 bg-card text-foreground font-mono"
            maxLength={30}
            onChange={(e) =>
              onChangeUsername(
                e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "")
              )
            }
            placeholder="mon_pseudo"
            type="text"
            value={vibeUsernameDraft}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Nom d'affichage
          </label>
          <input
            className="field-input text-xs w-full py-1.5 px-2.5 rounded-lg border border-border/70 bg-card text-foreground"
            maxLength={80}
            onChange={(e) => onChangeDisplayName(e.target.value)}
            placeholder="Nom affiché sur Vibe"
            type="text"
            value={vibeDisplayNameDraft}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-muted-foreground">
          Votre session Vibe est liée à votre compte mAI (forfait{" "}
          <strong className="text-foreground">{tier || "Free"}</strong>).
        </span>
        <button
          className="rounded-lg bg-foreground text-background px-3.5 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
          disabled={isSavingVibeProfile || !vibeUsernameDraft.trim()}
          type="submit"
        >
          {isSavingVibeProfile
            ? "Enregistrement…"
            : "Mettre à jour l'identité Vibe"}
        </button>
      </div>
    </form>
  );
}

/**
 * Carte des réglages IA partagés entre mAI et Vibe (modèle, voix, contexte opt-in).
 */
export function VibeAiSettingsCard({
  availableVoices,
  maiAutoApproveTools,
  maiContextBooks,
  maiContextDms,
  maiContextPosts,
  postsAIGeneratedByDefault,
  setMaiAutoApproveTools,
  setMaiContextBooks,
  setMaiContextDms,
  setMaiContextPosts,
  setPostsAIGeneratedByDefault,
  setUnifiedModel,
  setUnifiedVoice,
  unifiedModel,
  unifiedVoice,
}: {
  availableVoices: VibeSettingsSectionProps["availableVoices"];
  maiAutoApproveTools: boolean;
  maiContextBooks: boolean;
  maiContextDms: boolean;
  maiContextPosts: boolean;
  postsAIGeneratedByDefault: boolean;
  setMaiAutoApproveTools: (value: boolean) => void;
  setMaiContextBooks: (value: boolean) => void;
  setMaiContextDms: (value: boolean) => void;
  setMaiContextPosts: (value: boolean) => void;
  setPostsAIGeneratedByDefault: (value: boolean) => void;
  setUnifiedModel: (value: string) => void;
  setUnifiedVoice: (value: string) => void;
  unifiedModel: string;
  unifiedVoice: string;
}) {
  return (
    <div
      className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
      id="vibe-ai"
    >
      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
        <CpuIcon className="size-4 text-primary" />
        <span>Intelligence Artificielle mAI & mAI Voice (Unifiées)</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Ce modèle et cette voix sont partagés avec vos préférences globales mAI:
        modifier ces valeurs ici met à jour le chat mAI et le Studio Vibe.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <SparklesIcon className="size-3 text-primary" /> Modèle par défaut
          </label>
          <ModelSelectorCompact
            onModelChange={(modelId) => setUnifiedModel(modelId)}
            selectedModelId={unifiedModel}
          />
          <span className="text-[10px] text-muted-foreground font-mono truncate">
            Actif: {unifiedModel}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label
            className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
            htmlFor="vibe-unified-voice"
          >
            <Volume2Icon className="size-3 text-primary" /> Voix de lecture mAI
          </Label>
          <Select
            onValueChange={(value) =>
              setUnifiedVoice(value === SYSTEM_VOICE_SENTINEL ? "" : value)
            }
            value={unifiedVoice || SYSTEM_VOICE_SENTINEL}
          >
            <SelectTrigger
              className="w-full text-xs"
              id="vibe-unified-voice"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={SYSTEM_VOICE_SENTINEL}>
                Voix système automatique
              </SelectItem>
              {availableVoices.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[10px] text-muted-foreground">
            Utilisée pour les lectures audio dans Vibe et le chat mAI.
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-border/40">
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border/50 bg-muted/20">
          <Label
            className="flex flex-1 flex-col items-start pr-2 cursor-pointer font-normal"
            htmlFor="vibe-auto-approve-switch"
          >
            <span className="text-xs font-semibold text-foreground">
              Approbation auto des outils
            </span>
            <span className="text-[11px] text-muted-foreground">
              Exécuter les outils dans Vibe sans confirmation manuelle
            </span>
          </Label>
          <Switch
            checked={maiAutoApproveTools}
            id="vibe-auto-approve-switch"
            onCheckedChange={setMaiAutoApproveTools}
          />
        </div>

        <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border/50 bg-muted/20">
          <Label
            className="flex flex-1 flex-col items-start pr-2 cursor-pointer font-normal"
            htmlFor="vibe-ai-badge-switch"
          >
            <span className="text-xs font-semibold text-foreground">
              Badge IA par défaut
            </span>
            <span className="text-[11px] text-muted-foreground">
              Activer automatiquement le badge « Créé avec l&apos;IA»
            </span>
          </Label>
          <Switch
            checked={postsAIGeneratedByDefault}
            id="vibe-ai-badge-switch"
            onCheckedChange={setPostsAIGeneratedByDefault}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2 pt-3 border-t border-border/40">
        <span className="text-xs font-semibold text-foreground">
          Partage de contexte mAI (Opt-in)
        </span>
        <p className="text-[11px] text-muted-foreground">
          Permettre à mAI d&apos;adapter ses suggestions en analysant vos
          contenus Vibe.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border/50 bg-muted/20">
            <Label
              className="flex-1 text-xs font-normal text-foreground cursor-pointer"
              htmlFor="vibe-context-posts-switch"
            >
              Publications
            </Label>
            <Switch
              checked={maiContextPosts}
              id="vibe-context-posts-switch"
              onCheckedChange={setMaiContextPosts}
            />
          </div>
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border/50 bg-muted/20">
            <Label
              className="flex-1 text-xs font-normal text-foreground cursor-pointer"
              htmlFor="vibe-context-dms-switch"
            >
              Messages privés
            </Label>
            <Switch
              checked={maiContextDms}
              id="vibe-context-dms-switch"
              onCheckedChange={setMaiContextDms}
            />
          </div>
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border/50 bg-muted/20">
            <Label
              className="flex-1 text-xs font-normal text-foreground cursor-pointer"
              htmlFor="vibe-context-books-switch"
            >
              Vibe Books
            </Label>
            <Switch
              checked={maiContextBooks}
              id="vibe-context-books-switch"
              onCheckedChange={setMaiContextBooks}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
