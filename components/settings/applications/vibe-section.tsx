"use client";

import { Loader2Icon, SparklesIcon } from "@mdevs/icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useAutosaveSection } from "@/hooks/use-autosave-section";
import { ApiService } from "@/lib/vibe/services/api";
import type { UserSettings } from "@/lib/vibe/types/vibe";

import { VibeAiSettingsCard, VibeIdentityCard } from "./vibe-account-ai-cards";
import { VibeCircleAndBlockedSections } from "./vibe-circle-and-blocked";
import { VibeFeedCard, VibePrivacyCard } from "./vibe-feed-privacy-cards";
import {
  VIBE_BLOCKED_KEY,
  VIBE_CIRCLE_KEY,
  VIBE_ME_KEY,
  VIBE_MUTED_KEY,
  VIBE_SETTINGS_KEY,
  type VibeSettingsSectionProps,
} from "./vibe-section-moderation";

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
          <VibeIdentityCard
            isSavingVibeProfile={isSavingVibeProfile}
            onChangeDisplayName={setVibeDisplayNameDraft}
            onChangeUsername={setVibeUsernameDraft}
            onSubmit={handleSaveVibeIdentity}
            tier={vibeMeData?.user?.tier}
            vibeAccountUsername={vibeAccountUsername}
            vibeDisplayNameDraft={vibeDisplayNameDraft}
            vibeUsernameDraft={vibeUsernameDraft}
          />

          <VibeAiSettingsCard
            availableVoices={availableVoices}
            maiAutoApproveTools={maiAutoApproveTools}
            maiContextBooks={maiContextBooks}
            maiContextDms={maiContextDms}
            maiContextPosts={maiContextPosts}
            postsAIGeneratedByDefault={postsAIGeneratedByDefault}
            setMaiAutoApproveTools={setMaiAutoApproveTools}
            setMaiContextBooks={setMaiContextBooks}
            setMaiContextDms={setMaiContextDms}
            setMaiContextPosts={setMaiContextPosts}
            setPostsAIGeneratedByDefault={setPostsAIGeneratedByDefault}
            setUnifiedModel={setUnifiedModel}
            setUnifiedVoice={setUnifiedVoice}
            unifiedModel={unifiedModel}
            unifiedVoice={unifiedVoice}
          />

          <VibeFeedCard
            blockedKeywords={blockedKeywords}
            blurSensitive={blurSensitive}
            contentFilter={contentFilter}
            feedDefaultMode={feedDefaultMode}
            hideReposts={hideReposts}
            setBlockedKeywords={setBlockedKeywords}
            setBlurSensitive={setBlurSensitive}
            setContentFilter={setContentFilter}
            setFeedDefaultMode={setFeedDefaultMode}
            setHideReposts={setHideReposts}
          />

          <VibePrivacyCard
            allowDms={allowDms}
            allowMentions={allowMentions}
            dmAutoTranslate={dmAutoTranslate}
            dmTranslateLang={dmTranslateLang}
            setAllowDms={setAllowDms}
            setAllowMentions={setAllowMentions}
            setDmAutoTranslate={setDmAutoTranslate}
            setDmTranslateLang={setDmTranslateLang}
          />

          <VibeCircleAndBlockedSections
            blockedAccounts={blockedAccounts}
            circleActionLoading={circleActionLoading}
            circleMembers={circleMembers}
            circleSearchQuery={circleSearchQuery}
            circleSearchResults={circleSearchResults}
            defaultVibeAudience={defaultVibeAudience}
            isSearchingCircle={isSearchingCircle}
            mutedAccounts={mutedAccounts}
            onAddToCircle={handleAddToCircle}
            onChangeAudience={setDefaultVibeAudience}
            onChangeSearchQuery={setCircleSearchQuery}
            onRemoveFromCircle={handleRemoveFromCircle}
            onUnblock={handleUnblockVibeUser}
            onUnmute={handleUnmuteVibeUser}
          />
        </div>
      )}
    </section>
  );
}
