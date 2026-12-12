"use client";

import {
  BanIcon,
  CpuIcon,
  ExternalLinkIcon,
  EyeOffIcon,
  Loader2Icon,
  LockIcon,
  MessageSquareIcon,
  SearchIcon,
  ShieldIcon,
  SparklesIcon,
  UserCheckIcon,
  Volume2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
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
import { useAutosaveSection } from "@/hooks/use-autosave-section";
import { ApiService } from "@/lib/vibe/services/api";
import type { UserSettings } from "@/lib/vibe/types/vibe";

const SYSTEM_VOICE_SENTINEL = "__system__";

const VIBE_SETTINGS_KEY = "vibe_settings_cache";
const VIBE_CIRCLE_KEY = "vibe_circle_cache";
const VIBE_ME_KEY = "vibe_me_cache";
const VIBE_BLOCKED_KEY = "vibe_blocked_cache";
const VIBE_MUTED_KEY = "vibe_muted_cache";

type VibeSettingsSectionProps = {
  unifiedModel: string;
  setUnifiedModel: (m: string) => void;
  unifiedVoice: string;
  setUnifiedVoice: (v: string) => void;
  availableVoices: Array<{ id: string; name: string }>;
  userPrefData?: {
    defaultChatModel?: string | null;
    defaultAudioVoice?: string | null;
  } | null;
  mutateUserPref: () => Promise<unknown>;
};

export function VibeSettingsSection({
  unifiedModel,
  setUnifiedModel,
  unifiedVoice,
  setUnifiedVoice,
  availableVoices,
  userPrefData,
  mutateUserPref,
}: VibeSettingsSectionProps) {
  const [vibeLoading, setVibeLoading] = useState(true);

  // Fil & Contenu
  const [feedDefaultMode, setFeedDefaultMode] = useState<
    "for_you" | "stream" | "trending"
  >("for_you");
  const [hideReposts, setHideReposts] = useState(false);
  const [blockedKeywords, setBlockedKeywords] = useState("");
  const [contentFilter, setContentFilter] = useState<
    "low" | "medium" | "strict"
  >("medium");
  const [blurSensitive, setBlurSensitive] = useState(true);

  // Confidentialité & Sécurité
  const [allowDms, setAllowDms] = useState<"everyone" | "following" | "nobody">(
    "everyone"
  );
  const [dmAutoTranslate, setDmAutoTranslate] = useState(false);
  const [dmTranslateLang, setDmTranslateLang] = useState("FR");
  const [allowMentions, setAllowMentions] = useState<
    "everyone" | "following" | "nobody"
  >("everyone");
  const [hideVerifiedBadge, setHideVerifiedBadge] = useState(false);

  // IA mAI Vibe
  const [maiAutoApproveTools, setMaiAutoApproveTools] = useState(false);
  const [postsAIGeneratedByDefault, setPostsAIGeneratedByDefault] =
    useState(false);
  const [maiContextPosts, setMaiContextPosts] = useState(false);
  const [maiContextDms, setMaiContextDms] = useState(false);
  const [maiContextBooks, setMaiContextBooks] = useState(false);

  // Cercle privé
  const [defaultVibeAudience, setDefaultVibeAudience] = useState<
    "public" | "followers" | "circle"
  >("public");
  const [circleMembers, setCircleMembers] = useState<
    Array<{ id: string | number; username: string; display_name?: string }>
  >([]);
  const [circleSearchQuery, setCircleSearchQuery] = useState("");
  const [circleSearchResults, setCircleSearchResults] = useState<
    Array<{ id: number; username: string; display_name?: string }>
  >([]);
  const [isSearchingCircle, setIsSearchingCircle] = useState(false);
  const [circleActionLoading, setCircleActionLoading] = useState(false);

  const appliquerReglagesVibe = useCallback(
    (s: Partial<UserSettings>) => {
      setFeedDefaultMode(s.feed_default_mode || "for_you");
      setHideReposts(Boolean(s.hide_reposts));
      setBlockedKeywords(
        Array.isArray(s.blocked_keywords)
          ? s.blocked_keywords.join(", ")
          : s.blocked_keywords || ""
      );
      setAllowDms(s.allow_dms_from || s.allow_dms || "everyone");
      setDmAutoTranslate(Boolean(s.dm_auto_translate));
      setDmTranslateLang(s.dm_translate_lang || "FR");
      setAllowMentions(s.allow_mentions || "everyone");
      setContentFilter(s.content_filter_level || "medium");
      setBlurSensitive(s.blur_sensitive_content ?? true);
      setMaiAutoApproveTools(Boolean(s.mai_auto_approve_tools));
      setPostsAIGeneratedByDefault(Boolean(s.posts_ai_generated_by_default));
      setMaiContextPosts(Boolean(s.mai_context_posts));
      setMaiContextDms(Boolean(s.mai_context_dms));
      setMaiContextBooks(Boolean(s.mai_context_books));
      setHideVerifiedBadge(Boolean(s.hide_verified_badge));
      setDefaultVibeAudience(s.default_vibe_audience || "public");
      if (s.mai_default_model) {
        setUnifiedModel(s.mai_default_model);
      }
      if (s.mai_tts_voice) {
        setUnifiedVoice(s.mai_tts_voice);
      }
    },
    [setUnifiedModel, setUnifiedVoice]
  );

  const {
    data: vibeSettingsData,
    error: vibeSettingsError,
    isLoading: vibeSettingsLoading,
  } = useSWR(VIBE_SETTINGS_KEY, () => ApiService.getSettings(), {
    dedupingInterval: 15_000,
  });

  const { data: vibeCircleData } = useSWR(
    VIBE_CIRCLE_KEY,
    () => ApiService.getCircle(),
    { dedupingInterval: 15_000 }
  );

  const { data: vibeMeData, mutate: mutateVibeMe } = useSWR(
    VIBE_ME_KEY,
    () => ApiService.getCurrentUser(),
    { dedupingInterval: 15_000 }
  );

  const { data: vibeBlockedData, mutate: mutateVibeBlocked } = useSWR(
    VIBE_BLOCKED_KEY,
    () => ApiService.getBlockedUsers(),
    { dedupingInterval: 15_000 }
  );

  const { data: vibeMutedData, mutate: mutateVibeMuted } = useSWR(
    VIBE_MUTED_KEY,
    () => ApiService.getMutedUsers(),
    { dedupingInterval: 15_000 }
  );

  const [vibeUsernameDraft, setVibeUsernameDraft] = useState("");
  const [vibeDisplayNameDraft, setVibeDisplayNameDraft] = useState("");
  const [isSavingVibeProfile, setIsSavingVibeProfile] = useState(false);

  useEffect(() => {
    if (vibeMeData?.user || vibeMeData?.profile) {
      setVibeUsernameDraft(
        vibeMeData.profile?.username || vibeMeData.user?.username || ""
      );
      setVibeDisplayNameDraft(vibeMeData.profile?.displayName || "");
    }
  }, [vibeMeData]);

  useEffect(() => {
    if (vibeSettingsLoading) return;
    if (vibeSettingsError || !vibeSettingsData?.settings) {
      setVibeLoading(false);
      return;
    }
    const s = vibeSettingsData.settings;
    appliquerReglagesVibe(s);
    if (s.mai_default_model && !userPrefData?.defaultChatModel) {
      setUnifiedModel(s.mai_default_model);
    }
    if (s.mai_tts_voice && !userPrefData?.defaultAudioVoice) {
      setUnifiedVoice(s.mai_tts_voice);
    }
    setVibeLoading(false);
  }, [
    appliquerReglagesVibe,
    setUnifiedModel,
    setUnifiedVoice,
    userPrefData,
    vibeSettingsData,
    vibeSettingsError,
    vibeSettingsLoading,
  ]);

  useEffect(() => {
    if (vibeCircleData?.members) {
      setCircleMembers(vibeCircleData.members);
    }
  }, [vibeCircleData]);

  useEffect(() => {
    const q = circleSearchQuery.trim().replace(/^@/, "");
    if (!q) {
      setCircleSearchResults([]);
      setIsSearchingCircle(false);
      return;
    }
    setIsSearchingCircle(true);
    const timer = setTimeout(async () => {
      try {
        const res = await ApiService.searchUsers(q);
        setCircleSearchResults(res?.users || []);
      } catch {
        setCircleSearchResults([]);
      } finally {
        setIsSearchingCircle(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [circleSearchQuery]);

  const instantaneVibe = useMemo(
    () => ({
      allowDms,
      allowMentions,
      blockedKeywords,
      blurSensitive,
      contentFilter,
      defaultVibeAudience,
      dmAutoTranslate,
      dmTranslateLang,
      feedDefaultMode,
      hideReposts,
      hideVerifiedBadge,
      maiAutoApproveTools,
      maiContextBooks,
      maiContextDms,
      maiContextPosts,
      postsAIGeneratedByDefault,
      unifiedModel,
      unifiedVoice,
    }),
    [
      allowDms,
      allowMentions,
      blurSensitive,
      blockedKeywords,
      contentFilter,
      defaultVibeAudience,
      dmAutoTranslate,
      dmTranslateLang,
      feedDefaultMode,
      hideReposts,
      hideVerifiedBadge,
      maiAutoApproveTools,
      maiContextBooks,
      maiContextDms,
      maiContextPosts,
      postsAIGeneratedByDefault,
      unifiedModel,
      unifiedVoice,
    ]
  );

  const appliquerVibe = useCallback(
    (etat: typeof instantaneVibe) => {
      setAllowDms(etat.allowDms);
      setAllowMentions(etat.allowMentions);
      setBlurSensitive(etat.blurSensitive);
      setBlockedKeywords(etat.blockedKeywords);
      setContentFilter(etat.contentFilter);
      setDefaultVibeAudience(etat.defaultVibeAudience);
      setDmAutoTranslate(etat.dmAutoTranslate);
      setDmTranslateLang(etat.dmTranslateLang);
      setFeedDefaultMode(etat.feedDefaultMode);
      setHideReposts(etat.hideReposts);
      setHideVerifiedBadge(etat.hideVerifiedBadge);
      setMaiAutoApproveTools(etat.maiAutoApproveTools);
      setMaiContextBooks(etat.maiContextBooks);
      setMaiContextDms(etat.maiContextDms);
      setMaiContextPosts(etat.maiContextPosts);
      setPostsAIGeneratedByDefault(etat.postsAIGeneratedByDefault);
      setUnifiedModel(etat.unifiedModel);
      setUnifiedVoice(etat.unifiedVoice);
    },
    [setUnifiedModel, setUnifiedVoice]
  );

  const reconcilierVibe = useCallback(async () => {
    try {
      const res = await ApiService.getSettings();
      if (res?.settings) {
        appliquerReglagesVibe(res.settings);
      }
    } catch {
      // Ignorer
    }
    try {
      await mutateUserPref();
    } catch {
      // Ignorer
    }
  }, [appliquerReglagesVibe, mutateUserPref]);

  const ecrireVibe = useCallback(
    async (etat: typeof instantaneVibe) => {
      const motsCles = etat.blockedKeywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);

      const reponse = await fetch("/api/user/preferences", {
        body: JSON.stringify({
          defaultAudioVoice: etat.unifiedVoice,
          defaultChatModel: etat.unifiedModel,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!reponse.ok) {
        await reconcilierVibe();
        throw new Error(
          "Les préférences mAI n'ont pas pu être enregistrées. L'état confirmé a été relu."
        );
      }
      await mutateUserPref();

      try {
        await ApiService.updateSettings({
          allow_dms: etat.allowDms,
          allow_dms_from: etat.allowDms,
          allow_mentions: etat.allowMentions,
          blocked_keywords: motsCles,
          blur_sensitive_content: etat.blurSensitive,
          content_filter_level: etat.contentFilter,
          default_vibe_audience: etat.defaultVibeAudience,
          dm_auto_translate: etat.dmAutoTranslate,
          dm_translate_lang: etat.dmTranslateLang,
          feed_default_mode: etat.feedDefaultMode,
          hide_reposts: etat.hideReposts,
          hide_verified_badge: etat.hideVerifiedBadge,
          mai_auto_approve_tools: etat.maiAutoApproveTools,
          mai_context_books: etat.maiContextBooks,
          mai_context_dms: etat.maiContextDms,
          mai_context_posts: etat.maiContextPosts,
          mai_default_model: etat.unifiedModel,
          mai_tts_voice: etat.unifiedVoice,
          posts_ai_generated_by_default: etat.postsAIGeneratedByDefault,
        });
      } catch {
        await reconcilierVibe();
        throw new Error(
          "Les préférences mAI ont été enregistrées, mais Vibe ne les a pas acceptées. L'état confirmé a été relu : vérifiez puis réessayez."
        );
      }
    },
    [mutateUserPref, reconcilierVibe]
  );

  useAutosaveSection({
    apply: appliquerVibe,
    enabled: !vibeLoading,
    errorMessage: "Impossible d'enregistrer les paramètres Vibe.",
    successMessage: "Paramètres Vibe enregistrés",
    values: instantaneVibe,
    write: ecrireVibe,
  });

  const handleAddToCircle = async (username: string) => {
    if (!username || circleActionLoading) return;
    setCircleActionLoading(true);
    try {
      await ApiService.addToCircle(username);
      const res = await ApiService.getCircle();
      setCircleMembers(res?.members || []);
      setCircleSearchQuery("");
      setCircleSearchResults([]);
      toast.success(`@${username} ajouté à votre Cercle Privé`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Erreur lors de l'ajout au cercle.";
      toast.error(msg);
    } finally {
      setCircleActionLoading(false);
    }
  };

  const handleRemoveFromCircle = async (username: string) => {
    try {
      await ApiService.removeFromCircle(username);
      setCircleMembers((prev) => prev.filter((m) => m.username !== username));
      toast.info(`@${username} retiré de votre Cercle Privé.`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Erreur lors du retrait du cercle.";
      toast.error(msg);
    }
  };

  const handleSaveVibeIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = vibeUsernameDraft.trim().toLowerCase().replace(/^@/, "");
    if (!/^(?=.*[a-z_])[a-z0-9_]{2,30}$/.test(cleanUser)) {
      toast.error(
        "Le pseudonyme Vibe doit comporter entre 2 et 30 caractères (lettres minuscules, chiffres, _)."
      );
      return;
    }
    setIsSavingVibeProfile(true);
    try {
      await ApiService.updateProfile({
        displayName: vibeDisplayNameDraft.trim(),
        username: cleanUser,
      });
      await mutateVibeMe();
      toast.success("Identité Vibe mise à jour !");
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Impossible de mettre à jour le profil Vibe."
      );
    } finally {
      setIsSavingVibeProfile(false);
    }
  };

  const handleUnblockVibeUser = async (userId: string, username?: string) => {
    try {
      await ApiService.unblockUser(userId);
      await mutateVibeBlocked();
      toast.success(
        username ? `@${username} débloqué.` : "Utilisateur débloqué."
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Erreur lors du déblocage."
      );
    }
  };

  const handleUnmuteVibeUser = async (username?: string) => {
    if (!username) return;
    try {
      await ApiService.muteUser(username, false);
      await mutateVibeMuted();
      toast.success(`@${username} réactivé.`);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Erreur lors de la réactivation."
      );
    }
  };

  const vibeAccountUsername =
    vibeMeData?.profile?.username || vibeMeData?.user?.username || "";
  const blockedAccounts = vibeBlockedData?.blocked ?? [];
  const mutedAccounts = vibeMutedData?.muted ?? [];

  return (
    <section className="flex flex-col gap-6 scroll-mt-24" id="vibe">
      <div className="flex items-center justify-between border-b border-border/50 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <SparklesIcon className="size-4" />
          </span>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-foreground">
              Vibe
            </h3>
            <p className="text-xs text-muted-foreground">
              Réseau social autonome & Studio créatif mAI
            </p>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Chaque réglage est enregistré dès que vous le modifiez.
        </p>
      </div>

      {vibeLoading ? (
        <div className="surface-card flex items-center justify-center p-8 text-xs text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin mr-2 text-primary" />
          Chargement des réglages Vibe…
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <form
            className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
            id="vibe-account"
            onSubmit={handleSaveVibeIdentity}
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
                    setVibeUsernameDraft(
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
                  onChange={(e) => setVibeDisplayNameDraft(e.target.value)}
                  placeholder="Nom affiché sur Vibe"
                  type="text"
                  value={vibeDisplayNameDraft}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-muted-foreground">
                Votre session Vibe est liée à votre compte mAI (forfait{" "}
                <strong className="text-foreground">
                  {vibeMeData?.user?.tier || "Free"}
                </strong>
                ).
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

          <div
            className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
            id="vibe-ai"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <CpuIcon className="size-4 text-primary" />
              <span>Intelligence Artificielle mAI & Voix (Unifiées)</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Ce modèle et cette voix sont partagés avec vos préférences
              globales mAI: modifier ces valeurs ici met à jour le chat mAI et
              le Studio Vibe.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <SparklesIcon className="size-3 text-primary" /> Modèle par
                  défaut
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
                  <Volume2Icon className="size-3 text-primary" /> Voix de
                  lecture mAI
                </Label>
                <Select
                  onValueChange={(value) =>
                    setUnifiedVoice(
                      value === SYSTEM_VOICE_SENTINEL ? "" : value
                    )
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
                    setFeedDefaultMode(
                      value as "for_you" | "stream" | "trending"
                    )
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
                    setAllowMentions(
                      value as "everyone" | "following" | "nobody"
                    )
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
                    <SelectItem value="following">
                      Mes abonnés uniquement
                    </SelectItem>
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
                  <Select
                    onValueChange={setDmTranslateLang}
                    value={dmTranslateLang}
                  >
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

          <div
            className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
            id="vibe-circle"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                <LockIcon className="size-4 text-primary" />
                <span>Cercle Privé</span>
              </div>
              <span className="chip text-[11px]">
                {circleMembers.length} membre
                {circleMembers.length > 1 ? "s" : ""}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Partagez des publications exclusives visibles uniquement par les
              personnes sélectionnées.
            </p>

            <div className="flex flex-col gap-1.5">
              <Label
                className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider"
                htmlFor="vibe-default-audience"
              >
                Audience par défaut des nouvelles publications
              </Label>
              <Select
                onValueChange={(value) =>
                  setDefaultVibeAudience(
                    value as "public" | "followers" | "circle"
                  )
                }
                value={defaultVibeAudience}
              >
                <SelectTrigger
                  className="w-full text-xs"
                  id="vibe-default-audience"
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="public">
                    Publique (Tout le monde)
                  </SelectItem>
                  <SelectItem value="followers">Abonnés uniquement</SelectItem>
                  <SelectItem value="circle">
                    Cercle Privé uniquement
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                Ajouter un utilisateur au Cercle Privé
              </label>
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <input
                  className="field-input text-xs w-full pl-8 pr-3 py-1.5 rounded-lg border border-border/70 bg-card text-foreground placeholder:text-muted-foreground"
                  onChange={(e) => setCircleSearchQuery(e.target.value)}
                  placeholder="Rechercher par pseudonyme (@pseudo)…"
                  type="text"
                  value={circleSearchQuery}
                />
                {isSearchingCircle && (
                  <Loader2Icon className="absolute right-3 top-1/2 -translate-y-1/2 size-3.5 animate-spin text-muted-foreground" />
                )}
              </div>

              {circleSearchResults.length > 0 && (
                <div className="rounded-xl border border-border/60 bg-card p-2 flex flex-col gap-1 shadow-md">
                  {circleSearchResults.slice(0, 5).map((u) => {
                    const alreadyIn = circleMembers.some(
                      (m) => m.username === u.username
                    );
                    return (
                      <div
                        className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/30 transition-colors"
                        key={u.id}
                      >
                        <div className="flex items-center gap-2">
                          <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary text-[10px] font-bold uppercase">
                            {u.username[0]}
                          </span>
                          <div className="flex flex-col">
                            <span className="text-xs font-semibold text-foreground">
                              {u.display_name || u.username}
                            </span>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              @{u.username}
                            </span>
                          </div>
                        </div>
                        {alreadyIn ? (
                          <span className="text-[11px] text-muted-foreground font-medium">
                            Déjà membre
                          </span>
                        ) : (
                          <button
                            className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-[11px] font-semibold hover:bg-primary/20 transition-colors cursor-pointer"
                            disabled={circleActionLoading}
                            onClick={() => handleAddToCircle(u.username)}
                            type="button"
                          >
                            Ajouter
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2">
                {circleMembers.length === 0 ? (
                  <span className="text-xs text-muted-foreground italic">
                    Aucun membre dans le cercle privé.
                  </span>
                ) : (
                  circleMembers.map((m) => (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 border border-border/60 px-2.5 py-1 text-xs text-foreground"
                      key={m.username}
                    >
                      <span>@{m.username}</span>
                      <button
                        aria-label={`Retirer @${m.username}`}
                        className="text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                        onClick={() => handleRemoveFromCircle(m.username)}
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

          <div
            className="surface-card flex flex-col gap-4 p-5 scroll-mt-24"
            id="vibe-blocked"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                <BanIcon className="size-4 text-primary" />
                <span>Comptes bloqués &amp; masqués sur Vibe</span>
              </div>
              <span className="chip text-[11px]">
                {blockedAccounts.length} bloqué
                {blockedAccounts.length > 1 ? "s" : ""} · {mutedAccounts.length}{" "}
                masqué{mutedAccounts.length > 1 ? "s" : ""}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <BanIcon className="size-3" />
                  Bloqués ({blockedAccounts.length})
                </span>
                {blockedAccounts.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">
                    Aucun compte bloqué.
                  </p>
                ) : (
                  <div className="divide-y divide-border/50 rounded-xl border border-border/60 max-h-40 overflow-y-auto">
                    {blockedAccounts.map((b) => (
                      <div
                        className="flex items-center justify-between gap-2 p-2.5"
                        key={b.id}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">
                            {b.blocked_display_name || b.blocked_username}
                          </p>
                          <p className="text-[11px] text-muted-foreground font-mono truncate">
                            @{b.blocked_username}
                          </p>
                        </div>
                        <button
                          className="rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/50 cursor-pointer shrink-0"
                          onClick={() =>
                            void handleUnblockVibeUser(
                              b.blocked_user_id,
                              b.blocked_username
                            )
                          }
                          type="button"
                        >
                          Débloquer
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <EyeOffIcon className="size-3" />
                  Masqués ({mutedAccounts.length})
                </span>
                {mutedAccounts.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">
                    Aucun compte masqué.
                  </p>
                ) : (
                  <div className="divide-y divide-border/50 rounded-xl border border-border/60 max-h-40 overflow-y-auto">
                    {mutedAccounts.map((m) => (
                      <div
                        className="flex items-center justify-between gap-2 p-2.5"
                        key={m.id}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">
                            {m.muted_display_name || m.muted_username}
                          </p>
                          <p className="text-[11px] text-muted-foreground font-mono truncate">
                            @{m.muted_username}
                          </p>
                        </div>
                        <button
                          className="rounded-lg border border-border/60 px-2.5 py-1 text-[11px] font-medium hover:bg-muted/50 cursor-pointer shrink-0"
                          onClick={() =>
                            void handleUnmuteVibeUser(m.muted_username)
                          }
                          type="button"
                        >
                          Réactiver
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
