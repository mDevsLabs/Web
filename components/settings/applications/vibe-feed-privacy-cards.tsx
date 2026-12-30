"use client";

import { MessageSquareIcon, ShieldIcon } from "@mdevs/icons";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

/**
 * Carte des réglages du fil d'actualité et du filtrage de contenu Vibe.
 */
export function VibeFeedCard({
  blockedKeywords,
  blurSensitive,
  contentFilter,
  feedDefaultMode,
  hideReposts,
  setBlockedKeywords,
  setBlurSensitive,
  setContentFilter,
  setFeedDefaultMode,
  setHideReposts,
}: {
  blockedKeywords: string;
  blurSensitive: boolean;
  contentFilter: "low" | "medium" | "strict";
  feedDefaultMode: "for_you" | "stream" | "trending";
  hideReposts: boolean;
  setBlockedKeywords: (value: string) => void;
  setBlurSensitive: (value: boolean) => void;
  setContentFilter: (value: "low" | "medium" | "strict") => void;
  setFeedDefaultMode: (value: "for_you" | "stream" | "trending") => void;
  setHideReposts: (value: boolean) => void;
}) {
  return (
    <div
      className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
      id="vibe-feed"
    >
      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
        <MessageSquareIcon className="size-4 text-primary" />
        <span>Fil d&apos;actualité & Modération</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label
            className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            htmlFor="vibe-feed-default-mode"
          >
            Mode d&apos;affichage par défaut
          </Label>
          <Select
            onValueChange={(value) =>
              setFeedDefaultMode(value as "for_you" | "stream" | "trending")
            }
            value={feedDefaultMode}
          >
            <SelectTrigger
              className="w-full text-xs"
              id="vibe-feed-default-mode"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="for_you">
                Pour vous (Algorithme mAI)
              </SelectItem>
              <SelectItem value="stream">
                Flux continu (Chronologique)
              </SelectItem>
              <SelectItem value="trending">Tendances</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label
            className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            htmlFor="vibe-content-filter"
          >
            Filtrage du contenu
          </Label>
          <Select
            onValueChange={(value) =>
              setContentFilter(value as "low" | "medium" | "strict")
            }
            value={contentFilter}
          >
            <SelectTrigger
              className="w-full text-xs"
              id="vibe-content-filter"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="low">
                Faible (Moins de restrictions)
              </SelectItem>
              <SelectItem value="medium">Moyen (Recommandé)</SelectItem>
              <SelectItem value="strict">
                Strict (Protection maximale)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label
          className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
          htmlFor="vibe-blocked-keywords"
        >
          Mots-clés masqués (séparés par des virgules)
        </Label>
        <input
          className="field-input text-xs w-full py-1.5 px-2.5 rounded-lg border border-border/70 bg-card text-foreground placeholder:text-muted-foreground"
          id="vibe-blocked-keywords"
          onChange={(e) => setBlockedKeywords(e.target.value)}
          placeholder="spoiler, politique, sport…"
          type="text"
          value={blockedKeywords}
        />
      </div>

      <div className="flex flex-col sm:flex-row gap-3 pt-2">
        <div className="flex items-center gap-2.5">
          <Switch
            checked={hideReposts}
            id="vibe-hide-reposts-switch"
            onCheckedChange={setHideReposts}
          />
          <Label
            className="cursor-pointer text-xs font-normal text-foreground"
            htmlFor="vibe-hide-reposts-switch"
          >
            Masquer les partages (reposts) dans mon fil
          </Label>
        </div>
        <div className="flex items-center gap-2.5">
          <Switch
            checked={blurSensitive}
            id="vibe-blur-sensitive-switch"
            onCheckedChange={setBlurSensitive}
          />
          <Label
            className="cursor-pointer text-xs font-normal text-foreground"
            htmlFor="vibe-blur-sensitive-switch"
          >
            Flouter les médias sensibles
          </Label>
        </div>
      </div>
    </div>
  );
}

/**
 * Carte des réglages de confidentialité, mentions et traduction des messages privés.
 */
export function VibePrivacyCard({
  allowDms,
  allowMentions,
  dmAutoTranslate,
  dmTranslateLang,
  setAllowDms,
  setAllowMentions,
  setDmAutoTranslate,
  setDmTranslateLang,
}: {
  allowDms: "everyone" | "following" | "nobody";
  allowMentions: "everyone" | "following" | "nobody";
  dmAutoTranslate: boolean;
  dmTranslateLang: string;
  setAllowDms: (value: "everyone" | "following" | "nobody") => void;
  setAllowMentions: (value: "everyone" | "following" | "nobody") => void;
  setDmAutoTranslate: (value: boolean) => void;
  setDmTranslateLang: (value: string) => void;
}) {
  return (
    <div
      className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
      id="vibe-privacy"
    >
      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
        <ShieldIcon className="size-4 text-primary" />
        <span>Confidentialité & Interactions</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label
            className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            htmlFor="vibe-allow-dms"
          >
            Messages privés (DMs)
          </Label>
          <Select
            onValueChange={(value) =>
              setAllowDms(value as "everyone" | "following" | "nobody")
            }
            value={allowDms}
          >
            <SelectTrigger
              className="w-full text-xs"
              id="vibe-allow-dms"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="everyone">Tout le monde</SelectItem>
              <SelectItem value="following">
                Personnes que je suis uniquement
              </SelectItem>
              <SelectItem value="nobody">Personne</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label
            className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
            htmlFor="vibe-allow-mentions"
          >
            Autoriser les mentions (@vous)
          </Label>
          <Select
            onValueChange={(value) =>
              setAllowMentions(value as "everyone" | "following" | "nobody")
            }
            value={allowMentions}
          >
            <SelectTrigger
              className="w-full text-xs"
              id="vibe-allow-mentions"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="everyone">Tout le monde</SelectItem>
              <SelectItem value="following">Mes abonnés uniquement</SelectItem>
              <SelectItem value="nobody">Personne</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border/50 bg-muted/20">
        <Label
          className="flex flex-1 flex-col items-start cursor-pointer font-normal"
          htmlFor="vibe-dm-translate-switch"
        >
          <span className="text-xs font-semibold text-foreground">
            Traduction automatique des messages
          </span>
          <span className="text-[11px] text-muted-foreground">
            Traduire les messages reçus dans votre langue préférée
          </span>
        </Label>
        <div className="flex items-center gap-2.5 shrink-0">
          <Switch
            checked={dmAutoTranslate}
            id="vibe-dm-translate-switch"
            onCheckedChange={setDmAutoTranslate}
          />
          {dmAutoTranslate && (
            <Select onValueChange={setDmTranslateLang} value={dmTranslateLang}>
              <SelectTrigger
                aria-label="Langue de traduction des messages"
                className="w-28 text-xs"
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="FR">Français</SelectItem>
                <SelectItem value="EN-US">Anglais</SelectItem>
                <SelectItem value="ES">Espagnol</SelectItem>
                <SelectItem value="DE">Allemand</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
      </div>
    </div>
  );
}
