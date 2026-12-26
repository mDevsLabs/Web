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

export function SettingsFormBottomSections(props: any) {
  const {
    addingUsername,
    blockedUsers,
    circleMembers,
    circleSearchQuery,
    circleSearchResults,
    clearCircleSearchResults,
    data,
    defaultVibeAudience,
    handleAddToCircle,
    handleExportData,
    handleRemoveFromCircle,
    handleUnblockUser,
    handleUnmuteUser,
    isExporting,
    isSaving,
    isSearchingCircleUsers,
    logout,
    maiAutoApproveTools,
    maiCatalog,
    maiContextBooks,
    maiContextDms,
    maiContextPosts,
    maiDefaultModel,
    maiEnabledTools,
    maiToolsLoaded,
    maiTtsVoice,
    models,
    mutedUsers,
    navigate,
    postsAIGeneratedByDefault,
    setBlockedUsers,
    setCircleSearchQuery,
    setCircleSearchResults,
    setDefaultVibeAudience,
    setMaiAutoApproveTools,
    setMaiContextBooks,
    setMaiContextDms,
    setMaiContextPosts,
    setMaiDefaultModel,
    setMaiEnabledTools,
    setMaiTtsVoice,
    setMutedUsers,
    setPostsAIGeneratedByDefault,
    startFullTour,
    tools,
    user,
    voices,
  } = props;
  return (
    <>
          {/* Section: Cercle Privé & Audience par défaut des Vibes (Pleine largeur) */}
          <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-900 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white font-bold text-sm sm:text-base">
                  <Users className="w-5 h-5 text-white" />
                  <span>Cercle Privé &amp; Audience par défaut des Vibes</span>
                </div>
                <p className="text-xs text-zinc-400">
                  Définissez l'audience appliquée par défaut à vos publications et composez votre liste de personnes autorisées.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono text-zinc-300 bg-zinc-900 border border-zinc-800 px-3 py-1 rounded-full flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-white" />
                  <span>{circleMembers.length} {circleMembers.length > 1? 'personnes autorisées': 'personne autorisée'}</span>
                </span>
              </div>
            </div>

            {/* 1. Audience par défaut des publications */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-zinc-300 font-semibold text-xs flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Audience par défaut dans les Vibes</span>
                </label>
                <span className="text-[10px] font-mono text-zinc-500 uppercase">Enregistré en table SQL</span>
              </div>
              <p className="text-[11px] text-zinc-400">
                L'audience sélectionnée sera choisie par défaut lors de la rédaction de chaque nouvelle publication Vibe.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {[
                  {
                    id: 'public',
                    label: 'Public',
                    icon: Globe,
                    badge: 'Par défaut',
                    description: 'Tout le monde peut voir et interagir avec vos publications sur le fil.',
                  },
                  {
                    id: 'followers',
                    label: 'Abonnés uniquement',
                    icon: Users,
                    badge: null,
                    description: 'Seuls les utilisateurs qui vous suivent ont accès à vos publications.',
                  },
                  {
                    id: 'circle',
                    label: 'Cercle Privé',
                    icon: Lock,
                    badge: `${circleMembers.length} membres`,
                    description: 'Uniquement les membres autorisés de votre cercle privé ci-dessous.',
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const isSelected = defaultVibeAudience === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDefaultVibeAudience(opt.id as any)}
                      className={`p-3.5 rounded-2xl border text-left transition-all relative flex flex-col justify-between gap-2.5 ${
                        isSelected
? 'bg-zinc-900 border-white ring-1 ring-white/50 text-white shadow-lg shadow-white/5'
: 'bg-zinc-900/40 border-zinc-800/80 text-zinc-300 hover:bg-zinc-900 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className={`w-7 h-7 rounded-xl flex items-center justify-center ${
                            isSelected? 'bg-white text-black': 'bg-zinc-800 text-zinc-300'
                          }`}>
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <span className="font-bold text-xs text-white">{opt.label}</span>
                        </div>
                        {isSelected? (
                          <span className="w-4 h-4 rounded-full bg-white text-black flex items-center justify-center shrink-0">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                        ): opt.badge? (
                          <span className="text-[9px] font-mono uppercase bg-zinc-800/80 text-zinc-400 px-1.5 py-0.5 rounded">
                            {opt.badge}
                          </span>
                        ): null}
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-snug">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Recherche & Sélection des personnes autorisées pour le Cercle Privé */}
            <div className="space-y-3 pt-4 border-t border-zinc-900">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="text-zinc-300 font-semibold text-xs flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Concevoir votre cercle privé</span>
                </label>
                <span className="text-[11px] text-zinc-500">
                  Recherchez et sélectionnez les noms d'utilisateurs autorisés
                </span>
              </div>

              {/* Champ de recherche */}
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-500">
                  {isSearchingCircleUsers? (
                    <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />
                  ): (
                    <Search className="w-4 h-4" />
                  )}
                </div>
                <input
                  type="text"
                  value={circleSearchQuery}
                  onChange={(e) => setCircleSearchQuery(e.target.value)}
                  placeholder="Rechercher un utilisateur par @pseudo ou nom complet..."
                  className="w-full pl-10 pr-10 py-2.5 rounded-2xl bg-zinc-900/90 border border-zinc-800 text-white placeholder-zinc-500 text-xs focus:outline-none focus:border-zinc-500 transition-colors"
                />
                {circleSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setCircleSearchQuery('');
                      setCircleSearchResults([]);
                    }}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-zinc-500 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Résultats de recherche en direct */}
              {circleSearchQuery.trim().length > 0 && (
                <div className="p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800 space-y-2 animate-fadeIn max-h-60 overflow-y-auto">
                  <div className="text-[11px] font-mono uppercase text-zinc-400 px-1 flex items-center justify-between">
                    <span>Résultats pour « {circleSearchQuery}»</span>
                    <span>{circleSearchResults.length} trouvé{circleSearchResults.length > 1? 's': ''}</span>
                  </div>

                  {isSearchingCircleUsers? (
                    <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>Recherche en cours...</span>
                    </div>
                  ): circleSearchResults.length === 0? (
                    <div className="py-4 text-center text-xs text-zinc-500">
                      Aucun utilisateur trouvé correspondant à « {circleSearchQuery}».
                    </div>
                  ): (
                    <div className="divide-y divide-zinc-800/60">
                      {circleSearchResults.map((u: any) => {
                        const isAlreadyMember = circleMembers.some(
                          (m: any) => m.username.toLowerCase() === u.username.toLowerCase()
                        );
                        const isAdding = addingUsername === u.username;
                        return (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-3 py-2 px-1 hover:bg-zinc-800/30 rounded-xl transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ProfileAvatar
                                src={u.avatar_url}
                                fallbackName={u.display_name || u.username}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-xs text-white truncate">
                                    {u.display_name || u.username}
                                  </span>
                                  {u.is_verified && <VerifiedBadge isVerified={true} size="xs" />}
                                </div>
                                <span className="text-[11px] text-zinc-400">@{u.username}</span>
                              </div>
                            </div>

                            {isAlreadyMember? (
                              <span className="shrink-0 px-2.5 py-1 rounded-full bg-zinc-800/80 border border-zinc-700/60 text-[11px] text-zinc-300 font-medium flex items-center gap-1">
                                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                <span>Déjà dans le cercle</span>
                              </span>
                            ): (
                              <button
                                type="button"
                                disabled={isAdding}
                                onClick={() => handleAddToCircle(u.username)}
                                className="shrink-0 px-3 py-1 rounded-full bg-white text-black font-bold text-xs hover:bg-zinc-200 transition-all flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                              >
                                {isAdding? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>Ajout...</span>
                                  </>
                                ): (
                                  <>
                                    <UserPlus className="w-3 h-3" />
                                    <span>Ajouter au cercle</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 3. Liste des personnes autorisées */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                    <Users className="w-3 h-3 text-zinc-400" />
                    <span>Personnes autorisées ({circleMembers.length})</span>
                  </p>
                  {circleMembers.length > 0 && (
                    <span className="text-[10px] text-zinc-500">
                      Ces membres ont un accès exclusif aux Vibes publiées en Cercle Privé
                    </span>
                  )}
                </div>

                {circleMembers.length === 0? (
                  <div className="p-4 rounded-2xl bg-zinc-900/40 border border-dashed border-zinc-800 text-center space-y-1">
                    <p className="text-zinc-400 text-xs font-medium">Votre cercle privé est actuellement vide.</p>
                    <p className="text-zinc-600 text-[11px]">
                      Recherchez des utilisateurs par leur pseudo ci-dessus pour composer votre cercle de personnes autorisées.
                    </p>
                  </div>
                ): (
                  <div className="divide-y divide-zinc-900 rounded-2xl border border-zinc-800 max-h-60 overflow-y-auto bg-zinc-900/30">
                    {circleMembers.map((m: any) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-3 p-2.5 hover:bg-zinc-900/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProfileAvatar
                            src={m.avatar_url}
                            fallbackName={m.display_name || m.username}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <span className="font-semibold text-white text-xs block truncate">
                              {m.display_name || m.username}
                            </span>
                            <span className="text-zinc-500 text-[11px]">@{m.username}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveFromCircle(m.username)}
                          className="px-2.5 py-1 rounded-full border border-zinc-800 text-zinc-400 hover:text-red-500 dark:hover:text-red-400 hover:border-red-900/50 hover:bg-red-950/20 text-xs transition-colors shrink-0 flex items-center gap-1"
                          title={`Retirer @${m.username} du cercle privé`}
                        >
                          <X className="w-3 h-3" />
                          <span>Retirer</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 6: Intelligence Artificielle mAI (Pleine largeur) */}
          <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <Sparkles className="w-4 h-4 text-white" />
              <span>Intelligence Artificielle mAI</span>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-center justify-between p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800">
                  <div>
                    <span className="font-semibold text-white">Approbation auto des outils mAI</span>
                    <p className="text-zinc-500 text-[11px]">
                      Exécuter ses requêtes sans confirmation manuelle
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={maiAutoApproveTools}
                    onChange={(e) => setMaiAutoApproveTools(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer ml-3 shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between p-3 rounded-2xl bg-zinc-900/60 border border-zinc-800">
                  <div>
                    <span className="font-semibold text-white">Posts marqués IA par défaut</span>
                    <p className="text-zinc-500 text-[11px]">
                      Badge « Créé avec l'IA» activé automatiquement
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={postsAIGeneratedByDefault}
                    onChange={(e) => setPostsAIGeneratedByDefault(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer ml-3 shrink-0"
                  />
                </div>
              </div>

              {/* mAI — personnalisation du contexte (opt-in) */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-900">
                <p className="text-zinc-200 font-bold text-xs flex items-center gap-1.5">
                  <Cpu className="w-3 h-3 text-zinc-400" /> mAI — Personnalisation du contexte
                </p>
                <p className="text-zinc-500 text-[11px]">
                  Autorisez mAI à connaître vos contenus pour des réponses plus personnalisées.
                </p>
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800">
                  <span className="text-xs text-zinc-300">Mes publications</span>
                  <input
                    type="checkbox"
                    checked={maiContextPosts}
                    onChange={(e) => setMaiContextPosts(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer shrink-0"
                  />
                </div>
                <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-zinc-300">Mes messages privés</span>
                    <input
                      type="checkbox"
                      checked={maiContextDms}
                      onChange={(e) => setMaiContextDms(e.target.checked)}
                      className="w-4 h-4 accent-white cursor-pointer shrink-0"
                    />
                  </div>
                  <p className="text-[11px] text-amber-600 dark:text-amber-400/90">
                     Confidentiel: seuls des extraits tronqués sont transmis à mAI, jamais cités verbatim.
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800">
                  <span className="text-xs text-zinc-300">Mes Vibe Books</span>
                  <input
                    type="checkbox"
                    checked={maiContextBooks}
                    onChange={(e) => setMaiContextBooks(e.target.checked)}
                    className="w-4 h-4 accent-white cursor-pointer shrink-0"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-900">
                {/* Modèle mAI par défaut */}
                <div className="space-y-1.5">
                  <label className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                    <Cpu className="w-3 h-3 text-zinc-400" />
                    Modèle mAI par défaut
                  </label>
                  {models.length > 0? (
                    <select
                      value={maiDefaultModel}
                      onChange={(e) => setMaiDefaultModel(e.target.value)}
                      className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500 text-xs"
                    >
                      {models.map((m: any) => (
                        <option key={m.id} value={m.id}>
                          {m.name}{m.provider? ` — ${m.provider}`: ''}
                        </option>
                      ))}
                    </select>
                  ): (
                    <div className="flex items-center gap-2 text-zinc-500 py-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Chargement des modèles…</span>
                    </div>
                  )}
                  <p className="text-zinc-600 text-[10px] font-mono truncate">{maiDefaultModel}</p>
                </div>

                {/* Voix de lecture mAI */}
                <div className="space-y-1.5">
                  <label className="text-zinc-400 font-mono uppercase text-[11px] flex items-center gap-1.5">
                    <Volume2 className="w-3 h-3 text-zinc-400" />
                    Voix de lecture mAI
                  </label>
                  {voices.length > 0? (
                    <select
                      value={maiTtsVoice}
                      onChange={(e) => setMaiTtsVoice(e.target.value)}
                      className="w-full p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white focus:outline-none focus:border-zinc-500 text-xs"
                    >
                      {voices.map((v: any) => (
                        <option key={v.id} value={v.id}>
                          {v.name || v.id}
                        </option>
                      ))}
                    </select>
                  ): (
                    <div className="flex items-center gap-2 text-zinc-500 py-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Chargement des voix…</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Outils mAI disponibles (catalogue lib/tools/index.json) */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-900">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-zinc-200 font-bold text-xs flex items-center gap-1.5">
                    <Wrench className="w-3 h-3 text-zinc-400" /> Outils disponibles pour mAI
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setMaiEnabledTools((prev: string[]) =>
                        prev.length === maiCatalog.length? []: maiCatalog.map((t: any) => t.id)
                      )
                    }
                    className="text-[10px] font-bold text-zinc-400 hover:text-white underline underline-offset-2"
                  >
                    {maiEnabledTools.length === maiCatalog.length? 'Tout désélectionner': 'Tout sélectionner'}
                  </button>
                </div>
                <p className="text-zinc-500 text-[11px]">
                  Choisissez les outils que mAI peut utiliser en votre nom. Les outils sensibles restent soumis à l'approbation ci-dessus.
                </p>
                {!maiToolsLoaded? (
                  <div className="flex items-center gap-2 text-zinc-500 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Chargement du catalogue…</span>
                  </div>
                ): (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {maiCatalog.map((tool: any) => {
                      const checked = maiEnabledTools.includes(tool.id);
                      return (
                        <label
                          key={tool.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                            checked? 'bg-zinc-900 border-zinc-600': 'bg-zinc-900/40 border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setMaiEnabledTools((prev: string[]) =>
                                prev.includes(tool.id)? prev.filter((id: string) => id!== tool.id): [...prev, tool.id]
                              )
                            }
                            className="w-4 h-4 accent-white cursor-pointer mt-0.5 shrink-0"
                          />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-semibold text-white">{tool.name}</span>
                              {tool.sensitive && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">sensible</span>
                              )}
                            </span>
                            <span className="block text-[10px] text-zinc-500 font-mono">{tool.slash_command}</span>
                            <span className="block text-[11px] text-zinc-400 line-clamp-2">{tool.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                <p className="text-zinc-600 text-[10px]">
                  {maiEnabledTools.length}/{maiCatalog.length} outils activés
                </p>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="py-3 px-8 rounded-full bg-white text-black font-bold text-xs hover:bg-zinc-200 transition-all shadow-lg active:scale-95 disabled:opacity-40"
            >
              {isSaving? 'Enregistrement...': 'Enregistrer les paramètres'}
            </button>
          </div>
    </>
  );
}

export function SettingsFooterCards(props: any) {
  const { handleExportData, isExporting, navigate, restartOnboarding, startFullTour } = props;
  return (
    <>

        {/* Section Aide & Tutoriel — rejoue l'intro ou la visite guidée */}
        <div data-tour="settings-tutorial" className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
          <div className="flex items-center gap-2 text-white font-bold text-sm">
            <GraduationCap className="w-4 h-4 text-white" />
            <span>Aide & Tutoriel</span>
          </div>

          <p className="text-xs text-zinc-400">
            Revoyez la visite guidée des pages (Accueil, Explorer, Profil, Statistiques…) ou l'intro de départ en 3 étapes (intérêts, comptes, premier post).
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => startFullTour(navigate)}
              className="py-2.5 px-5 rounded-2xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition-all flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Refaire le tutoriel</span>
            </button>
            <button
              type="button"
              onClick={restartOnboarding}
              className="py-2.5 px-5 rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-200 hover:text-white hover:bg-zinc-800 text-xs font-semibold transition-all flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>Revoir l'intro (3 étapes)</span>
            </button>
          </div>
        </div>

        {/* Section Données & Compte */}
        <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 space-y-4">
          <div className="flex items-center gap-2 text-white font-bold text-sm">
            <Download className="w-4 h-4 text-white" />
            <span>Données personnelles & Export</span>
          </div>

          <p className="text-xs text-zinc-400">
            Téléchargez une archive complète de vos publications, messages et paramètres au format JSON.
          </p>

          <button
            onClick={handleExportData}
            disabled={isExporting}
            className="py-2.5 px-5 rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-200 hover:text-white hover:bg-zinc-800 text-xs font-semibold transition-all flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>{isExporting? 'Exportation...': 'Télécharger mes données (JSON)'}</span>
          </button>
        </div>

        {/* Footer légal & version — sync package.json */}
        {/* APP_VERSION: 0.9.0 (sync package.json) */}
        <div className="p-5 sm:p-6 rounded-3xl bg-zinc-950 border border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-center">
          <div className="text-[11px] text-zinc-500">
            <p className="font-mono">Vibe v0.9.0</p>
            <p>© 2027 mAI Devs — Tous droits réservés</p>
          </div>
          <a
            href="https://mai-devs.vercel.app"
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-5 rounded-2xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-200 hover:text-white hover:bg-zinc-800 transition-all flex items-center gap-2"
          >
            <FileText className="w-4 h-4" />
            Conditions d'utilisation (CGU)
          </a>
        </div>
    </>
  );
}
