/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — SETTINGS PAGE (src/pages/SettingsPage.tsx)
 * Personalize Feeds, Security (2FA), Privacy (DMs, Mentions), Moderation & Data Export
 * ============================================================================
 */

import React, { useState, useEffect } from 'react';
import { SettingsIcon as Settings, BellIcon as Bell, ShieldIcon as Shield, DownloadIcon as Download, CheckIcon as Check, SlidersIcon as Sliders, EyeOffIcon as EyeOff, SparklesIcon as Sparkles, PaletteIcon as Palette, TypeIcon as Type, SunIcon as Sun, MoonIcon as Moon, LaptopIcon as Laptop, BanIcon as Ban, Loader2Icon as Loader2, UsersIcon as Users, Volume2Icon as Volume2, CpuIcon as Cpu, LanguagesIcon as Languages, XIcon as X, SearchIcon as Search, UserPlusIcon as UserPlus, GlobeIcon as Globe, LockIcon as Lock, SmartphoneIcon as Smartphone, FileTextIcon as FileText, GraduationCapIcon as GraduationCap, RotateCcwIcon as RotateCcw, WrenchIcon as Wrench } from "@mdevs/icons";
import { useNavigate } from 'react-router-dom';
import { startFullTour } from '../services/tutorialService';
import { useAuth } from '../context/AuthContext';
import { haptics } from '../services/haptics';
import { getAnimationsEnabled, setAnimationsEnabled } from '../services/animationPrefs';
import {
  useTheme,
  ACCENT_COLORS,
  MESSAGE_BUBBLE_THEMES,
  CHAT_BACKGROUND_THEMES,
  MESSAGE_BUBBLE_SHAPES,
  MessageBubbleTheme,
  ChatBackgroundTheme,
  MessageBubbleShape
} from '../context/ThemeContext';
import { ApiService, TRANSLATION_LANGUAGES, browserToDeepLCode } from '../services/api';
import { NotificationService } from '../services/notificationService';
import { ProfileAvatar } from '../components/common/ProfileAvatar';
import { VerifiedBadge } from '../components/common/VerifiedBadge';
import { InstallAppHint } from '../components/common/InstallAppHint';
import { ChatAppearanceSection } from '../components/settings/ChatAppearanceSection';

/** Encart indiquant l'état réel de la permission notifications de l'appareil */
import { SettingsFormBottomSections, SettingsFooterCards } from "./SettingsBottomSections";
const DevicePermissionHint: React.FC = () => {
  const [state, setState] = useState<ReturnType<typeof NotificationService.getPermissionState>>(() =>
    NotificationService.getPermissionState()
  );

  if (state === 'granted' || state === 'unsupported') return null;

  return (
    <div className="p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between gap-3">
      <p className="text-[11px] text-zinc-400">
        {state === 'denied'
? 'Les notifications sont bloquées pour ce site. Modifiez les réglages de votre navigateur pour les réactiver.'
: "Les notifications ne sont pas encore autorisées sur cet appareil."}
      </p>
      {state === 'default' && (
        <button
          type="button"
          onClick={async () => {
            const res = await NotificationService.requestPermission();
            setState(res);
          }}
          className="shrink-0 py-1.5 px-3 rounded-full bg-white text-black text-[11px] font-bold hover:bg-zinc-200"
        >
          Autoriser
        </button>
      )}
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const { user, restartOnboarding } = useAuth();
  const navigate = useNavigate();
  const {
    theme,
    setTheme,
    accentColor,
    setAccentColor,
    fontSize,
    setFontSize,
    messageBubbleTheme,
    setMessageBubbleTheme,
    chatBackgroundTheme,
    setChatBackgroundTheme,
    messageBubbleShape,
    setMessageBubbleShape,
    scheduledTheme,
    setScheduledTheme,
  } = useTheme();

  // Feed customization
  const [feedDefaultMode, setFeedDefaultMode] = useState<'for_you' | 'stream' | 'trending'>('for_you');
  const [hideReposts, setHideReposts] = useState(false);
  const [blockedKeywords, setBlockedKeywords] = useState('');

  // Security & Privacy
  const [allowDms, setAllowDms] = useState<'everyone' | 'following' | 'nobody'>('everyone');
  // Traduction automatique des messages reçus (DM)
  const [dmAutoTranslate, setDmAutoTranslate] = useState(false);
  const [dmTranslateLang, setDmTranslateLang] = useState('EN-US');
  const [dmsEnabled, setDmsEnabled] = useState(true);
  const [allowMentions, setAllowMentions] = useState<'everyone' | 'following' | 'nobody'>('everyone');

  // Moderation & Notifications
  const [contentFilter, setContentFilter] = useState<'low' | 'medium' | 'strict'>('medium');
  const [blurSensitive, setBlurSensitive] = useState(true);
  const [emailNotifs, setEmailNotifs] = useState(true);
  const [pushNotifs, setPushNotifs] = useState(true);
  const [hapticsEnabled, setHapticsEnabled] = useState(() => haptics.isEnabled());
  const hapticsSupported = haptics.isSupported();
  const [animationsEnabled, setAnimationsEnabledState] = useState(() => getAnimationsEnabled());
  const [maiAutoApproveTools, setMaiAutoApproveTools] = useState(false);
  // Outils mAI disponibles (catalogue lib/tools, importé via GET /v1/mai/tools)
  const [maiCatalog, setMaiCatalog] = useState<Array<{ id: string; name: string; description: string; category: string; sensitive: boolean; slash_command: string }>>([]);
  const [maiEnabledTools, setMaiEnabledTools] = useState<string[]>([]);
  const [maiToolsLoaded, setMaiToolsLoaded] = useState(false);
  // Co-signatures acceptées automatiquement quand je suis désigné co-auteur
  const [collabAutoAccept, setCollabAutoAccept] = useState(false);
  const [postsAIGeneratedByDefault, setPostsAIGeneratedByDefault] = useState(false);
  // mAI: modèle par défaut (toutes les requêtes mAI) + voix de lecture
  const [maiDefaultModel, setMaiDefaultModel] = useState('poolside/laguna-xs-2.1:free');
  const [maiTtsVoice, setMaiTtsVoice] = useState('flux-alexis-en');
  // Langue cible de traduction ('' = langue du navigateur, résolue à l'appel)
  const [uiLanguage, setUiLanguage] = useState('');
  const [models, setModels] = useState<Array<{ id: string; name: string; provider?: string }>>([]);
  const [voices, setVoices] = useState<Array<{ id: string; name: string }>>([]);
  // Cercle Privé (membres autorisés à voir les posts « Cercle Privé»)
  const [circleMembers, setCircleMembers] = useState<Array<{ id: string | number; username: string; display_name?: string; avatar_url?: string }>>([]);
  // Audience par défaut des publications Vibe ('public', 'followers', 'circle')
  const [defaultVibeAudience, setDefaultVibeAudience] = useState<'public' | 'followers' | 'circle'>('public');
  // mAI — personnalisation du contexte (opt-in granulaire)
  const [maiContextPosts, setMaiContextPosts] = useState(false);
  const [maiContextDms, setMaiContextDms] = useState(false);
  const [maiContextBooks, setMaiContextBooks] = useState(false);
  // Coche bleue (badge vérifié) masquée par le propriétaire — comptes Plus/Pro/Max
  const [hideVerifiedBadge, setHideVerifiedBadge] = useState(false);
  // Recherche & sélection des personnes autorisées dans le Cercle Privé
  const [circleSearchQuery, setCircleSearchQuery] = useState('');
  const [circleSearchResults, setCircleSearchResults] = useState<Array<{
    id: number;
    username: string;
    display_name?: string;
    avatar_url?: string;
    is_verified?: boolean;
    followers_count?: number;
  }>>([]);
  const [isSearchingCircleUsers, setIsSearchingCircleUsers] = useState(false);
  const [addingUsername, setAddingUsername] = useState<string | null>(null);

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Éligibilité à la coche bleue: compte vérifié ou abonnement Plus/Pro/Max
  const canHideVerifiedBadge = Boolean(
    user?.is_verified || ['plus', 'pro', 'max'].includes((user?.tier || '').toLowerCase().trim())
  );

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const res = await ApiService.getSettings();
        if (res.settings) {
          const s = res.settings;
          setFeedDefaultMode(s.feed_default_mode || 'for_you');
          setHideReposts(s.hide_reposts?? false);
          setBlockedKeywords(Array.isArray(s.blocked_keywords)? s.blocked_keywords.join(', '): (s.blocked_keywords || ''));
          setAllowDms(s.allow_dms || s.allow_dms_from || 'everyone');
          setDmsEnabled(s.dms_enabled?? true);
          setDmAutoTranslate(Boolean(s.dm_auto_translate));
          setDmTranslateLang(String(s.dm_translate_lang || browserToDeepLCode(navigator.language || 'fr-FR')));
          setAllowMentions(s.allow_mentions || 'everyone');
          setContentFilter(s.content_filter_level || 'medium');
          setBlurSensitive(s.blur_sensitive_content?? true);
          setEmailNotifs(s.email_notifications?? true);
          setPushNotifs(s.push_notifications?? true);
          if (s.mai_auto_approve_tools!== undefined) {
            setMaiAutoApproveTools(Boolean(s.mai_auto_approve_tools));
          }
          if (s.posts_ai_generated_by_default!== undefined) {
            setPostsAIGeneratedByDefault(Boolean(s.posts_ai_generated_by_default));
          }
          if (s.mai_default_model) {
            setMaiDefaultModel(String(s.mai_default_model));
          }
          setMaiTtsVoice(s.mai_tts_voice || 'flux-alexis-en');
          setUiLanguage(String(s.ui_language || ''));
          // Miroir local: PostCard/CommentSection lisent la langue sans re-appel API
          ApiService.setUiLanguageMirror(String(s.ui_language || ''));
          if (s.accent_color && s.accent_color in ACCENT_COLORS) {
            setAccentColor(s.accent_color as any);
          }
          if (s.font_size && ['small', 'medium', 'large'].includes(s.font_size)) {
            setFontSize(s.font_size as any);
          }
          if (s.message_bubble_theme && s.message_bubble_theme in MESSAGE_BUBBLE_THEMES) {
            setMessageBubbleTheme(s.message_bubble_theme as any);
          }
          if (s.chat_background_theme && s.chat_background_theme in CHAT_BACKGROUND_THEMES) {
            setChatBackgroundTheme(s.chat_background_theme as any);
          }
          if (s.message_bubble_shape && s.message_bubble_shape in MESSAGE_BUBBLE_SHAPES) {
            setMessageBubbleShape(s.message_bubble_shape as any);
          }
          if (s.default_vibe_audience && ['public', 'followers', 'circle'].includes(s.default_vibe_audience)) {
            setDefaultVibeAudience(s.default_vibe_audience as any);
          }
          if (s.mai_context_posts!== undefined) setMaiContextPosts(Boolean(s.mai_context_posts));
          if (s.mai_context_dms!== undefined) setMaiContextDms(Boolean(s.mai_context_dms));
          if (s.mai_context_books!== undefined) setMaiContextBooks(Boolean(s.mai_context_books));
          if (s.hide_verified_badge!== undefined) setHideVerifiedBadge(Boolean(s.hide_verified_badge));
          if (s.collab_auto_accept!== undefined) setCollabAutoAccept(Boolean(s.collab_auto_accept));
          // Outils mAI: liste activée (vide/null = tout activé → on coche tout)
          if (Array.isArray(s.mai_enabled_tools) && s.mai_enabled_tools.length > 0) {
            setMaiEnabledTools(s.mai_enabled_tools.map(String));
          }
        }
      } catch {}
    };
    loadSettings();
  }, [setTheme, setAccentColor, setFontSize, setMessageBubbleTheme, setChatBackgroundTheme, setMessageBubbleShape]);

  // Charge le catalogue d'outils mAI depuis l'index (GET /v1/mai/tools)
  useEffect(() => {
    ApiService.getMAITools()
.then((res) => {
        const tools = (res?.tools || []).map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          category: t.category,
          sensitive: Boolean(t.sensitive),
          slash_command: t.slash_command,
        }));
        setMaiCatalog(tools);
        setMaiEnabledTools((prev) => {
          if (prev.length > 0) {
            // Filtre les ids inconnus du catalogue courant
            const valid = new Set(tools.map((t) => t.id));
            return prev.filter((id) => valid.has(id));
          }
          // Aucune sélection enregistrée = tous les outils activés
          return tools.map((t) => t.id);
        });
        setMaiToolsLoaded(true);
      })
.catch(() => setMaiToolsLoaded(true));
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const keywordsArray = blockedKeywords
.split(',')
.map((k) => k.trim())
.filter(Boolean);

      await ApiService.updateSettings({
        feed_default_mode: feedDefaultMode,
        hide_reposts: hideReposts,
        blocked_keywords: keywordsArray,
        two_factor_auth: true,
        allow_dms: allowDms,
        allow_dms_from: allowDms,
        dms_enabled: dmsEnabled,
        dm_auto_translate: dmAutoTranslate,
        dm_translate_lang: dmTranslateLang,
        allow_mentions: allowMentions,
        content_filter_level: contentFilter,
        blur_sensitive_content: blurSensitive,
        email_notifications: emailNotifs,
        push_notifications: pushNotifs,
        theme_preference: theme,
        accent_color: accentColor,
        font_size: fontSize,
        mai_auto_approve_tools: maiAutoApproveTools,
        posts_ai_generated_by_default: postsAIGeneratedByDefault,
        mai_default_model: maiDefaultModel,
        mai_tts_voice: maiTtsVoice,
        ui_language: uiLanguage,
        message_bubble_theme: messageBubbleTheme,
        chat_background_theme: chatBackgroundTheme,
        message_bubble_shape: messageBubbleShape,
        default_vibe_audience: defaultVibeAudience,
        mai_context_posts: maiContextPosts,
        mai_context_dms: maiContextDms,
        mai_context_books: maiContextBooks,
        hide_verified_badge: hideVerifiedBadge,
        collab_auto_accept: collabAutoAccept,
        mai_enabled_tools: maiEnabledTools,
      });

      // Miroir local immédiat (traduction des posts sans recharger les réglages)
      ApiService.setUiLanguageMirror(uiLanguage);

      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err.message || 'La sauvegarde des réglages a échoué.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportData = async () => {
    setIsExporting(true);
    try {
      const data = await ApiService.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vibe-export-${user?.username || 'user'}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err?.message || "Erreur lors de l'export. Vérifiez votre connexion.", 'error');
    } finally {
      setIsExporting(false);
    }
  };

  // ── Comptes bloqués & masqués (mute) ─────────────────────────────────
  const [blockedAccounts, setBlockedAccounts] = useState<Array<{ id: string; blocked_user_id: string; blocked_username?: string; blocked_display_name?: string; blocked_avatar_url?: string }>>([]);
  const [mutedAccounts, setMutedAccounts] = useState<Array<{ id: string; muted_user_id: string; muted_username?: string; muted_display_name?: string; muted_avatar_url?: string }>>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);

  useEffect(() => {
    Promise.all([
      ApiService.getBlockedUsers().catch(() => ({ blocked: [] })),
      ApiService.getMutedUsers().catch(() => ({ muted: [] })),
    ])
.then(([blockedRes, mutedRes]) => {
        setBlockedAccounts(blockedRes?.blocked || []);
        setMutedAccounts(mutedRes?.muted || []);
      })
.finally(() => setIsLoadingAccounts(false));

    // Liste des modèles mAI (API /v1/models) et des voix de lecture (API speech)
    ApiService.getModels().then((res) => setModels(res.models || [])).catch(() => {});
    ApiService.getSpeechVoices().then((res) => setVoices(res.voices || [])).catch(() => {});
    // Membres du Cercle Privé
    ApiService.getCircle().then((res) => setCircleMembers(res.members || [])).catch(() => {});
  }, []);

  // Recherche en direct d'utilisateurs pour le Cercle Privé
  useEffect(() => {
    const q = circleSearchQuery.trim().replace(/^@/, '');
    const timer = setTimeout(async () => {
      if (!q) {
        setCircleSearchResults([]);
        setIsSearchingCircleUsers(false);
        return;
      }
      setIsSearchingCircleUsers(true);
      try {
        const res = await ApiService.searchUsers(q);
        const filtered = (res?.users || []).filter(
          (u) => u.username?.toLowerCase()!== user?.username?.toLowerCase()
        );
        setCircleSearchResults(filtered);
      } catch {
        setCircleSearchResults([]);
      } finally {
        setIsSearchingCircleUsers(false);
      }
    }, q? 250: 0);
    return () => clearTimeout(timer);
  }, [circleSearchQuery, user?.username]);

  const handleAddToCircle = async (username: string) => {
    if (!username || addingUsername) return;
    setAddingUsername(username);
    try {
      await ApiService.addToCircle(username);
      const res = await ApiService.getCircle();
      setCircleMembers(res?.members || []);
      setCircleSearchQuery('');
      setCircleSearchResults([]);
      NotificationService.showInAppToast(
        'Cercle Privé ',
        `@${username} a été ajouté à votre cercle privé avec succès.`,
        'success'
      );
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err?.message || "Impossible d'ajouter cet utilisateur au cercle.", 'error');
    } finally {
      setAddingUsername(null);
    }
  };

  const handleRemoveFromCircle = async (username: string) => {
    try {
      await ApiService.removeFromCircle(username);
      setCircleMembers((prev) => prev.filter((m) => m.username!== username));
      NotificationService.showInAppToast('Cercle Privé', `@${username} a été retiré de votre cercle.`, 'info');
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err?.message || 'Le retrait du cercle a échoué.', 'error');
    }
  };

  const handleUnblockAccount = async (userId: string, username?: string) => {
    try {
      await ApiService.unblockUser(userId);
      setBlockedAccounts((prev) => prev.filter((b) => b.blocked_user_id!== userId));
      NotificationService.showInAppToast(
        'Compte débloqué',
        `@${username || 'ce compte'} peut de nouveau interagir avec vous.`,
        'info'
      );
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err?.message || 'Le déblocage a échoué.', 'error');
    }
  };

  const handleUnmuteAccount = async (username?: string) => {
    if (!username) return;
    try {
      await ApiService.muteUser(username, false);
      setMutedAccounts((prev) => prev.filter((m) => m.muted_username!== username));
      NotificationService.showInAppToast(
        'Compte réactivé',
        `Les publications de @${username} réapparaissent dans votre fil.`,
        'info'
      );
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err?.message || 'La réactivation a échoué.', 'error');
    }
  };

  return (
    <div className="flex-1 min-h-screen border-r border-zinc-800 bg-black pb-8 select-none">
      {/* Header */}
      <header className="sticky top-0 z-20 backdrop-blur-md bg-black/80 border-b border-zinc-800 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
        <h1 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
          <Settings className="w-5 h-5 text-white" />
          <span>Paramètres & Personnalisation</span>
        </h1>
      </header>

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-5xl mx-auto w-full">
        {savedSuccess && (
          <div className="p-3.5 rounded-2xl bg-zinc-900 border border-zinc-700 text-xs text-zinc-200 flex items-center gap-2 animate-fadeIn shadow-lg">
            <Check className="w-4 h-4 text-white" />
            <span>Vos paramètres ont été enregistrés avec succès.</span>
          </div>
        )}

        <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Row 1: Apparence globale & Langue (Grid 2 cols sur desktop, 1 col sur mobile) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Section 0: Apparence & Thème d'affichage */}
            <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-white font-bold text-sm">
                    <Sun className="w-4 h-4 text-white" />
                    <span>Apparence & Thème</span>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-400 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded-full uppercase">Par défaut: Clair</span>
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed">
                  Choisissez l’affichage qui vous convient le mieux. Le thème clair est défini par défaut, ou optez pour le thème système ou sombre.
                </p>

                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    {
                      id: 'light',
                      label: 'Clair',
                      badge: 'Par défaut',
                      icon: Sun,
                      iconColor: 'text-zinc-200',
                      previewBg: 'bg-white border-zinc-200 text-zinc-900',
                    },
                    {
                      id: 'system',
                      label: 'Système',
                      badge: 'Auto OS',
                      icon: Laptop,
                      iconColor: 'text-zinc-200',
                      previewBg: 'bg-gradient-to-r from-white to-zinc-900 border-zinc-500 text-zinc-800',
                    },
                    {
                      id: 'dark',
                      label: 'Sombre',
                      badge: 'Nuit',
                      icon: Moon,
                      iconColor: 'text-zinc-200',
                      previewBg: 'bg-zinc-950 border-zinc-800 text-white',
                    },
                  ].map((item) => {
                    const isSelected = theme === item.id;
                    const IconComponent = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTheme(item.id as any)}
                        className={`relative p-3 rounded-2xl border text-left transition-all flex flex-col justify-between gap-3 min-h-[96px] ${
                          isSelected
? 'bg-zinc-900 border-white text-white shadow-lg ring-1 ring-white/30'
: 'bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="p-1.5 rounded-xl bg-zinc-800/80">
                            <IconComponent className={`w-4 h-4 ${item.iconColor}`} />
                          </div>
                          {isSelected? (
                            <div className="w-4 h-4 rounded-full bg-white text-black flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </div>
                          ): (
                            <div className="w-3.5 h-3.5 rounded-full border border-zinc-700" />
                          )}
                        </div>

                        <div>
                          <div className="font-bold text-xs text-white">
                            {item.label}
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            {item.badge}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Thème programmé (bascule automatique) */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-900">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-zinc-200 font-bold text-xs flex items-center gap-1.5">
                      <Moon className="w-3 h-3 text-zinc-400" /> Thème programmé
                    </p>
                    <p className="text-zinc-500 text-[11px]">
                      Bascule automatique clair/sombre (ex. 22h–7h = sombre). Inactif en mode « Système».
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={scheduledTheme.enabled}
                    onChange={(e) => setScheduledTheme({...scheduledTheme, enabled: e.target.checked })}
                    className="w-4 h-4 accent-white cursor-pointer ml-3 shrink-0"
                  />
                </div>
                {scheduledTheme.enabled && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] font-mono uppercase text-zinc-500">Sombre dès</span>
                      <input
                        type="time"
                        value={scheduledTheme.darkStart}
                        onChange={(e) => setScheduledTheme({...scheduledTheme, darkStart: e.target.value || '22:00' })}
                        className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500 text-xs"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] font-mono uppercase text-zinc-500">Clair dès</span>
                      <input
                        type="time"
                        value={scheduledTheme.darkEnd}
                        onChange={(e) => setScheduledTheme({...scheduledTheme, darkEnd: e.target.value || '07:00' })}
                        className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500 text-xs"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Taille du texte */}
              <div className="space-y-2 pt-3 border-t border-zinc-900">
                <label className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                  <Type className="w-3 h-3 text-zinc-400" /> Taille du texte
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'small', label: 'Petite', sample: 'text-[11px]' },
                    { id: 'medium', label: 'Moyenne', sample: 'text-xs' },
                    { id: 'large', label: 'Grande', sample: 'text-sm' },
                  ] as const).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setFontSize(s.id as any)}
                      className={`py-2 px-3 rounded-xl border font-semibold transition-all flex flex-col items-center gap-0.5 ${
                        fontSize === s.id
? 'bg-white text-black border-white'
: 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <span className={s.sample}>Aa</span>
                      <span className="text-[10px]">{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 0b & 0c: Accent & Langue de traduction */}
            <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-white font-bold text-sm">
                  <Palette className="w-4 h-4 text-white" />
                  <span>Personnalisation & Langue</span>
                </div>

                {/* Couleur d'accent */}
                <div className="space-y-2">
                  <label className="text-zinc-400 font-mono uppercase text-[11px] flex items-center justify-between">
                    <span>Couleur d'accent</span>
                    <span className="text-zinc-500 font-normal lowercase">{ACCENT_COLORS[accentColor]?.label || accentColor}</span>
                  </label>
                  <p className="text-zinc-500 text-[11px]">Boutons d'action et éléments interactifs clés.</p>
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {(Object.keys(ACCENT_COLORS) as Array<keyof typeof ACCENT_COLORS>).map((key) => {
                      const c = ACCENT_COLORS[key];
                      const isSelected = accentColor === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setAccentColor(key as any)}
                          title={c.label}
                          className={`relative w-8 h-8 rounded-full border-2 transition-all hover:scale-110 ${
                            isSelected? 'border-white shadow-lg ring-1 ring-white/50': 'border-zinc-700'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {isSelected && (
                            <Check className="w-4 h-4 text-black stroke-[3] absolute inset-0 m-auto" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Langue de traduction */}
              <div className="space-y-2 pt-3 border-t border-zinc-900">
                <div className="flex items-center justify-between">
                  <label className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                    <Languages className="w-3 h-3 text-zinc-400" /> Langue de traduction
                  </label>
                  <span className="text-[10px] font-mono text-zinc-500 uppercase">
                    Auto: {browserToDeepLCode(typeof navigator!== 'undefined'? navigator.language: '')}
                  </span>
                </div>
                <p className="text-zinc-500 text-[11px]">
                  Langue cible du bouton « Traduire» sur les publications et réponses.
                </p>
                <select
                  value={uiLanguage}
                  onChange={(e) => setUiLanguage(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500 text-xs"
                >
                  <option value="">Langue du navigateur (automatique)</option>
                  {TRANSLATION_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Row 2: Personnalisation des discussions & messages (composant dedie) */}
          <ChatAppearanceSection />

          {/* Row 3: Fils d'actualité & Modération (Grid 2 cols sur desktop, 1 col sur mobile) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Section 1: Personnalisation des Fils */}
            <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Sliders className="w-4 h-4 text-white" />
                <span>Personnalisation des Fils d’actualité</span>
              </div>

              <div className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-zinc-400 font-mono uppercase text-[11px]">Fil d'actualité par défaut</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'for_you', label: 'Pour Vous (IA)' },
                      { id: 'stream', label: 'Abonnements' },
                      { id: 'trending', label: 'Tendances' },
                    ].map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setFeedDefaultMode(mode.id as any)}
                        className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                          feedDefaultMode === mode.id
? 'bg-white text-black border-white'
: 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-zinc-900">
                  <div>
                    <span className="font-semibold text-white">Masquer les repartages (reposts)</span>
                    <p className="text-zinc-500 text-[11px]">N'affiche que les publications originales dans votre flux</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={hideReposts}
                    onChange={(e) => setHideReposts(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-zinc-900">
                  <label className="text-zinc-400 font-mono uppercase text-[11px]">Mots-clés & #Hashtags masqués</label>
                  <input
                    type="text"
                    value={blockedKeywords}
                    onChange={(e) => setBlockedKeywords(e.target.value)}
                    placeholder="spoilers, politique, crypto (séparés par des virgules)"
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-500"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Modération & Contenu */}
            <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <EyeOff className="w-4 h-4 text-white" />
                <span>Modération du contenu</span>
              </div>

              <div className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-zinc-400 font-mono uppercase text-[11px]">Filtre IA de toxicité</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['low', 'medium', 'strict'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setContentFilter(lvl)}
                        className={`py-2 px-3 rounded-xl border text-xs font-semibold capitalize transition-all ${
                          contentFilter === lvl
? 'bg-white text-black border-white'
: 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {lvl === 'low'? 'Léger': lvl === 'medium'? 'Modéré': 'Strict'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-zinc-900">
                  <div>
                    <span className="font-semibold text-white">Flouter les médias sensibles</span>
                    <p className="text-zinc-500 text-[11px]">Affiche un filtre d'avertissement sur les images sensibles</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={blurSensitive}
                    onChange={(e) => setBlurSensitive(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Row 4: Sécurité & Notifications (Grid 2 cols sur desktop, 1 col sur mobile) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Section 2: Sécurité & Confidentialité */}
            <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Shield className="w-4 h-4 text-white" />
                <span>Sécurité & Confidentialité</span>
              </div>

              <div className="space-y-4 text-xs">
                {/* 2FA — Actif et obligatoire */}
                <div className="flex items-center gap-3 p-3 rounded-2xl bg-zinc-900 border border-zinc-800">
                  <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0">
                    <Shield className="w-4 h-4 text-white" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white text-xs">Double authentification (2FA)</span>
                      <span className="text-[10px] bg-white text-black px-2 py-0.5 rounded-full font-bold">ACTIF</span>
                    </div>
                    <p className="text-zinc-500 text-[11px] mt-0.5">
                      La 2FA est activée sur votre compte et obligatoire sur Vibe.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-zinc-900">
                  <label className="text-zinc-400 font-mono uppercase text-[11px]">Qui peut vous envoyer des messages privés (DM)</label>
                  <select
                    value={allowDms}
                    onChange={(e) => setAllowDms(e.target.value as any)}
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500"
                  >
                    <option value="everyone">Tout le monde</option>
                    <option value="following">Mes abonnements uniquement</option>
                    <option value="nobody">Personne (DMs désactivés)</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-900">
                  <div>
                    <span className="font-semibold text-white">Traduction automatique des messages</span>
                    <p className="text-zinc-500 text-[11px]">
                      Traduit automatiquement les messages privés reçus dans la langue choisie.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={dmAutoTranslate}
                    onChange={(e) => setDmAutoTranslate(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer shrink-0"
                  />
                </div>
                {dmAutoTranslate && (
                  <div className="space-y-1.5">
                    <label className="text-zinc-400 font-mono uppercase text-[11px]">Langue de la traduction automatique</label>
                    <select
                      value={dmTranslateLang}
                      onChange={(e) => setDmTranslateLang(e.target.value)}
                      className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500"
                    >
                      {TRANSLATION_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-zinc-900">
                  <label className="text-zinc-400 font-mono uppercase text-[11px]">Qui peut vous mentionner (@pseudo)</label>
                  <select
                    value={allowMentions}
                    onChange={(e) => setAllowMentions(e.target.value as any)}
                    className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500"
                  >
                    <option value="everyone">Tout le monde</option>
                    <option value="following">Mes abonnements uniquement</option>
                    <option value="nobody">Personne</option>
                  </select>
                </div>

                {/* Co-auteurs: auto-acceptation des co-signatures (sans invitation) */}
                <div className="flex items-center justify-between pt-2 border-t border-zinc-900">
                  <div>
                    <span className="font-semibold text-white">Co-auteurs sans invitation</span>
                    <p className="text-zinc-500 text-[11px]">
                      Quand quelqu'un vous désigne co-auteur d'une publication, la co-signature est acceptée automatiquement (simple notification, aucune validation).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={collabAutoAccept}
                    onChange={(e) => setCollabAutoAccept(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer"
                  />
                </div>

                {canHideVerifiedBadge && (
                  <div className="flex items-center justify-between pt-2 border-t border-zinc-900">
                    <div>
                      <span className="font-semibold text-white">Masquer la coche bleue</span>
                      <p className="text-zinc-500 text-[11px]">
                        Retire le badge vérifié de votre profil public, même avec un abonnement Plus, Pro ou Max.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={hideVerifiedBadge}
                      onChange={(e) => setHideVerifiedBadge(e.target.checked)}
                      className="w-4 h-4 accent-white cursor-pointer"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Section 4: Notifications */}
            <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Bell className="w-4 h-4 text-white" />
                <span>Notifications</span>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-white">Notifications par e-mail</span>
                    <p className="text-zinc-500 text-[11px]">Réception de résumés d'activités et messages importants</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={emailNotifs}
                    onChange={(e) => setEmailNotifs(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer"
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-zinc-900">
                  <div>
                    <span className="font-semibold text-white">Notifications push sur l'appareil</span>
                    <p className="text-zinc-500 text-[11px]">Alertes en direct pour les likes, partages et messages</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={pushNotifs}
                    onChange={(e) => setPushNotifs(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer"
                  />
                </div>

                <DevicePermissionHint />

                <InstallAppHint />

                {/* Section Retour Haptique & Vibrations Tactiles */}
                <div className="pt-3 border-t border-zinc-900 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-white">
                        <Smartphone className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Animations & effets visuels</span>
                      </div>
                      <p className="text-zinc-500 text-[11px] mt-0.5">
                        Burst de likes, particules, spring navigation, transitions. Coupé auto si « Réduire les animations» OS.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={animationsEnabled}
                      onChange={(e) => {
                        const val = e.target.checked;
                        setAnimationsEnabledState(val);
                        setAnimationsEnabled(val);
                      }}
                      className="w-4 h-4 accent-white cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-white">
                        <Smartphone className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Vibrations & retour haptique mobile</span>
                      </div>
                      <p className="text-zinc-500 text-[11px] mt-0.5">
                        {hapticsSupported
? 'Sensations tactiles lors des likes (battement de cœur), publications, signets et navigation'
: 'Retour haptique non disponible sur cet appareil.'}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={hapticsEnabled}
                      disabled={!hapticsSupported}
                      onChange={(e) => {
                        const val = e.target.checked;
                        setHapticsEnabled(val);
                        haptics.setEnabled(val);
                        if (val) haptics.like();
                      }}
                      className="w-4 h-4 accent-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    />
                  </div>

                  {hapticsEnabled && hapticsSupported && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => haptics.like()}
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-rose-500 dark:text-rose-400 text-xs font-medium transition-all active:scale-95 flex items-center gap-1.5"
                      >
                         Tester le Like (Heartbeat)
                      </button>
                      <button
                        type="button"
                        onClick={() => haptics.selection()}
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 dark:text-zinc-400 text-xs font-medium transition-all active:scale-95 flex items-center gap-1.5"
                      >
                         Tester la Sélection
                      </button>
                      <button
                        type="button"
                        onClick={() => haptics.success()}
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-600 dark:text-emerald-400 text-xs font-medium transition-all active:scale-95 flex items-center gap-1.5"
                      >
                         Tester le Succès
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Row 5: Comptes bloqués & masqués (Pleine largeur) */}
          <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Ban className="w-4 h-4 text-white" />
                <span>Comptes bloqués &amp; masqués</span>
              </div>
              <span className="text-[10px] font-mono text-zinc-500 uppercase">Modération personnelle</span>
            </div>

            {isLoadingAccounts? (
              <div className="flex items-center gap-2 text-xs text-zinc-500 py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Chargement des listes…
              </div>
            ): (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {/* Comptes bloqués */}
                <div className="space-y-2">
                  <p className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                    <Ban className="w-3 h-3 text-zinc-400" />
                    Bloqués ({blockedAccounts.length}) — contact coupé
                  </p>
                  {blockedAccounts.length === 0? (
                    <p className="text-zinc-600 text-[11px]">Aucun compte bloqué.</p>
                  ): (
                    <div className="divide-y divide-zinc-900 rounded-2xl border border-zinc-800 max-h-40 overflow-y-auto">
                      {blockedAccounts.map((b) => (
                        <div key={b.id} className="flex items-center gap-3 p-2.5">
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-white block truncate">
                              {b.blocked_display_name || b.blocked_username}
                            </span>
                            <span className="text-zinc-500">@{b.blocked_username}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUnblockAccount(b.blocked_user_id, b.blocked_username)}
                            className="px-3 py-1 rounded-full border border-zinc-700 text-zinc-300 font-semibold hover:bg-zinc-900 hover:text-white transition-colors shrink-0 text-xs"
                          >
                            Débloquer
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Comptes masqués */}
                <div className="space-y-2">
                  <p className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                    <EyeOff className="w-3 h-3 text-zinc-400" />
                    Masqués ({mutedAccounts.length}) — silencieux
                  </p>
                  {mutedAccounts.length === 0? (
                    <p className="text-zinc-600 text-[11px]">Aucun compte masqué.</p>
                  ): (
                    <div className="divide-y divide-zinc-900 rounded-2xl border border-zinc-800 max-h-40 overflow-y-auto">
                      {mutedAccounts.map((m) => (
                        <div key={m.id} className="flex items-center gap-3 p-2.5">
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-white block truncate">
                              {m.muted_display_name || m.muted_username}
                            </span>
                            <span className="text-zinc-500">@{m.muted_username}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleUnmuteAccount(m.muted_username)}
                            className="px-3 py-1 rounded-full border border-zinc-700 text-zinc-300 font-semibold hover:bg-zinc-900 hover:text-white transition-colors shrink-0 text-xs"
                          >
                            Réactiver
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <SettingsFormBottomSections
            addingUsername={addingUsername}
            blockedUsers={blockedAccounts}
            circleMembers={circleMembers}
            circleSearchQuery={circleSearchQuery}
            circleSearchResults={circleSearchResults}
            defaultVibeAudience={defaultVibeAudience}
            handleAddToCircle={handleAddToCircle}
            handleRemoveFromCircle={handleRemoveFromCircle}
            handleUnblockUser={handleUnblockAccount}
            handleUnmuteUser={handleUnmuteAccount}
            isSaving={isSaving}
            isSearchingCircleUsers={isSearchingCircleUsers}
            maiAutoApproveTools={maiAutoApproveTools}
            maiCatalog={maiCatalog}
            maiContextBooks={maiContextBooks}
            maiContextDms={maiContextDms}
            maiContextPosts={maiContextPosts}
            maiDefaultModel={maiDefaultModel}
            maiEnabledTools={maiEnabledTools}
            maiToolsLoaded={maiToolsLoaded}
            maiTtsVoice={maiTtsVoice}
            models={models}
            mutedUsers={mutedAccounts}
            postsAIGeneratedByDefault={postsAIGeneratedByDefault}
            setCircleSearchQuery={setCircleSearchQuery}
            setDefaultVibeAudience={setDefaultVibeAudience}
            setMaiAutoApproveTools={setMaiAutoApproveTools}
            setMaiContextBooks={setMaiContextBooks}
            setMaiContextDms={setMaiContextDms}
            setMaiContextPosts={setMaiContextPosts}
            setMaiDefaultModel={setMaiDefaultModel}
            setMaiEnabledTools={setMaiEnabledTools}
            setMaiTtsVoice={setMaiTtsVoice}
            setPostsAIGeneratedByDefault={setPostsAIGeneratedByDefault}
            voices={voices}
          />
        </form>

        <SettingsFooterCards
          handleExportData={handleExportData}
          isExporting={isExporting}
          navigate={navigate}
          restartOnboarding={restartOnboarding}
          startFullTour={startFullTour}
        />
      </div>
    </div>
  );
};
