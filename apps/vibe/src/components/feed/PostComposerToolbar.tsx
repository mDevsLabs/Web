import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { haptics } from '../../services/haptics';
import { useMotionPrefs } from '../../hooks/useMotionPrefs';
import { ImageIcon, MicIcon as Mic, MicOffIcon as MicOff, SendIcon as Send, XIcon as X, AlertCircleIcon as AlertCircle, Loader2Icon as Loader2, SparklesIcon as Sparkles, ClockIcon as Clock, LockIcon as Lock, CalendarClockIcon as CalendarClock, CheckIcon as Check, Wand2Icon as Wand2, GlobeIcon as Globe, UsersIcon as Users, Undo2Icon as Undo2, FileTextIcon as FileText, BarChart2Icon as BarChart2, BookHeartIcon as BookHeart } from "@mdevs/icons";
import { useAuth } from '../../context/AuthContext';
import { getPostCharLimit, getMediaBytesLimit, formatMediaLimit } from '../../services/tierLimits';
import { ApiService } from '../../services/api';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { NotificationService } from '../../services/notificationService';
import { ProfileAvatar } from '../common/ProfileAvatar';
import { RichTextEditor, RichTextEditorHandle } from '../common/RichTextEditor';
import { BookAttachModal } from './BookAttachModal';
import { htmlToPlainText } from '../common/RichContent';
import {
  readVibeDraft,
  saveVibeDraft,
  clearVibeDraft,
  draftToHTML,
  onDraftChanged,
  notifyDraftRestored,
  type VibeDraft,
} from '../../services/draftCookie';
import {
  saveDraftToServer,
  loadDraftsFromServer,
  deleteDraftFromServer,
  serverDraftToLocal,
} from '../../services/draftSync';
import type { Post } from '../../types/vibe';

type PostVisibility = 'public' | 'followers' | 'circle' | 'private';



/** Options d'audience d'une publication. */
export const VISIBILITY_OPTIONS: Array<{ value: PostVisibility; label: string; hint: string }> = [
  { value: 'public', label: 'Public', hint: 'Tout le monde peut voir cette publication' },
  { value: 'followers', label: 'Abonnés uniquement', hint: 'Seuls vos abonnés verront cette publication' },
  { value: 'circle', label: 'Cercle Privé', hint: 'Uniquement les membres de votre cercle' },
];

/** Tons proposés pour la réécriture mAI. */
export const AI_TONES: Array<{ value: string; label: string }> = [
  { value: 'professionnel', label: 'Professionnel' },
  { value: 'amical', label: 'Amical' },
  { value: 'humoristique', label: 'Humoristique' },
  { value: 'direct', label: 'Direct' },
  { value: 'inspirant', label: 'Inspirant' },
];

/** Formatte une valeur datetime-local pour l'affichage français. */
export const formatScheduleLabel = (localValue: string): string => {
  try {
    const d = new Date(localValue);
    return d.toLocaleString('fr-FR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return localValue;
  }
};

/** Formate la date de sauvegarde d'un brouillon pour le bandeau de reprise. */
export const formatDraftDate = (ts: number): string => {
  try {
    const d = new Date(ts);
    const sameDay = new Date().toDateString() === d.toDateString();
    return sameDay
      ? `aujourd'hui à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
      : d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};


export function PostComposerToolbar(props: any) {
  const {
    AI_TONES: _at,
    VISIBILITY_OPTIONS: _vo,
    activeVisibility,
    aiBusy,
    aiCompletionEnabled,
    aiMenuOpen,
    applyAiAction,
    canSchedule,
    collabQuery,
    collabResults,
    collabSearching,
    collabSelected,
    contentText,
    fileInputRef,
    formatScheduleLabel: _fsl,
    handleFilesSelected,
    handleSubmit,
    isAIGenerated,
    isEditing,
    isListening,
    isModal,
    isSubmitting,
    isSupported,
    isUploading,
    justSent,
    mediaLimitLabel,
    scheduledAt,
    setAiCompletionEnabled,
    setAiMenuOpen,
    setCollabQuery,
    setCollabSelected,
    setIsAIGenerated,
    setShowBookAttach,
    setShowCollab,
    setShowPoll,
    setShowSchedule,
    setShowVisibility,
    setVisibility,
    showBookAttach,
    showCollab,
    showPoll,
    showSchedule,
    showVisibility,
    startListening,
    stopListening,
    submitDisabled,
    validateSchedule,
    visibility,
  } = props;
  return (
    <>
          {/* Panneau co-auteur */}
          {showCollab && !isEditing && (
            <div className="p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Co-auteur
                </span>
                <button
                  type="button"
                  onClick={() => { setShowCollab(false); setCollabSelected(null); setCollabQuery(''); }}
                  className="p-1 rounded-full text-zinc-500 hover:text-white transition-colors"
                  title="Retirer le co-auteur"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {collabSelected ? (
                <div className="flex items-center gap-2.5">
                  <ProfileAvatar src={collabSelected.avatar_url} alt={collabSelected.username} fallbackName={collabSelected.username} size="sm" className="border border-zinc-700" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-white truncate">@{collabSelected.username}</p>
                    <p className="text-[10px] text-amber-400">Invitation en attente</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCollabSelected(null)}
                    className="text-[11px] text-zinc-400 hover:text-white"
                  >
                    Retirer
                  </button>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={collabQuery}
                    onChange={(e) => setCollabQuery(e.target.value)}
                    placeholder="Rechercher un utilisateur…"
                    className="w-full px-3 py-2 rounded-xl bg-black border border-zinc-800 text-sm text-white placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-500"
                  />
                  {collabSearching && <p className="text-[11px] text-zinc-500">Recherche…</p>}
                  {collabResults.map((u: any) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setCollabSelected({ username: u.username, display_name: u.display_name, avatar_url: u.avatar_url })}
                      className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-zinc-900 transition-colors text-left"
                    >
                      <ProfileAvatar src={u.avatar_url} alt={u.username} fallbackName={u.username} size="sm" className="border border-zinc-700" />
                      <span className="text-xs text-white font-semibold truncate">@{u.username}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}

          {/* Action Tools Bar */}
          <div
            className={`flex items-center justify-between border-t border-zinc-900 shrink-0 ${
              isModal ? 'pt-3.5 mt-auto pb-safe sm:pb-0' : 'pt-2'
            }`}
          >
            <div className="flex items-center gap-1 sm:gap-2">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFilesSelected}
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                className="hidden"
              />

              {/* Bouton unique pour l'import de photos ET vidéos */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
                title={`Ajouter photos ou vidéos (max ${mediaLimitLabel} au total)`}
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              {/* Référencer un Livre public (@livre) — carte sous la Vibe */}
              <button
                type="button"
                onClick={() => setShowBookAttach(true)}
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
                title="Référencer un Livre (@livre) : carte affichée sous la Vibe"
              >
                <BookHeart className="w-4 h-4" />
              </button>

              {/* Outils mAI : continuation Tab + actions rapides sur le brouillon */}
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setAiMenuOpen(!aiMenuOpen)}
                  disabled={aiBusy}
                  className={`p-2 rounded-full transition-colors ${
                    aiMenuOpen || aiBusy
                      ? 'bg-zinc-500/20 text-zinc-200'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title="mAI : corriger l'orthographe, allonger, réduire, changer le ton"
                >
                  {aiBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                </button>

                {aiMenuOpen && (
                  <div className="absolute left-0 bottom-full mb-1 z-20 w-56 vibe-menu rounded-2xl p-1.5 space-y-1 shadow-2xl">
                    <p className="px-3 pt-1 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      mAI transforme votre brouillon
                    </p>
                    <button
                      type="button"
                      onClick={() => applyAiAction('fix_spelling')}
                      disabled={!contentText.trim()}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-2"
                    >
                      <Check className="w-3.5 h-3.5 text-white" />
                      Corriger l'orthographe
                    </button>
                    <button
                      type="button"
                      onClick={() => applyAiAction('lengthen')}
                      disabled={!contentText.trim()}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-2"
                    >
                      <span className="w-3.5 h-3.5 flex items-center justify-center text-white text-xs font-bold">+</span>
                      Allonger
                    </button>
                    <button
                      type="button"
                      onClick={() => applyAiAction('shorten')}
                      disabled={!contentText.trim()}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-2"
                    >
                      <span className="w-3.5 h-3.5 flex items-center justify-center text-white text-xs font-bold">−</span>
                      Réduire
                    </button>
                    <div className="border-t border-zinc-800 my-1" />
                    <p className="px-3 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Changer le ton
                    </p>
                    {AI_TONES.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => applyAiAction('tone', t.value)}
                        disabled={!contentText.trim()}
                        className="w-full text-left px-3 py-1.5 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40"
                      >
                        {t.label}
                      </button>
                    ))}
                    <div className="border-t border-zinc-800 my-1" />
                    <button
                      type="button"
                      onClick={() => {
                        setAiCompletionEnabled(!aiCompletionEnabled);
                        setAiMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-white" />
                      <span className="flex-1">Suggestions automatiques (Tab)</span>
                      {aiCompletionEnabled && <Check className="w-3 h-3 ml-auto" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Audience : Public / Abonnés uniquement / Cercle Privé */}
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setShowVisibility(!showVisibility)}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors text-[11px] font-bold ${
                    showVisibility || visibility !== 'public'
                      ? 'bg-white/10 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title={`Audience : ${activeVisibility.label} — cliquer pour changer`}
                >
                  {visibility === 'public' && <Globe className="w-3.5 h-3.5" />}
                  {visibility === 'followers' && <Users className="w-3.5 h-3.5" />}
                  {(visibility === 'circle' || visibility === 'private') && (
                    <span className="relative inline-flex">
                      <Users className="w-3.5 h-3.5" />
                      <Lock className="w-2 h-2 absolute -top-0.5 -right-0.5" />
                    </span>
                  )}
                  <span className="hidden sm:inline max-w-[9rem] truncate">
                    {visibility === 'private' ? 'Privé' : activeVisibility.label}
                  </span>
                </button>

                {showVisibility && (
                  <div className="absolute left-0 bottom-full mb-1 z-20 w-56 vibe-menu rounded-2xl p-1.5 space-y-1 shadow-2xl">
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setVisibility(opt.value);
                          setShowVisibility(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-800 flex items-start gap-2"
                      >
                        <span className="mt-0.5 w-3.5 flex justify-center shrink-0">
                          {opt.value === 'public' && <Globe className="w-3.5 h-3.5 text-white" />}
                          {opt.value === 'followers' && <Users className="w-3.5 h-3.5 text-white" />}
                          {opt.value === 'circle' && <span className="inline-flex relative"><Users className="w-3.5 h-3.5 text-white" /><Lock className="w-2 h-2 absolute -top-0.5 -right-0.5 text-white" /></span>}
                        </span>
                        <span className="min-w-0">
                          <span className={`block text-xs font-bold ${visibility === opt.value ? 'text-white' : 'text-zinc-300'}`}>
                            {opt.label}
                          </span>
                          <span className="block text-[10px] text-zinc-500 leading-snug">{opt.hint}</span>
                        </span>
                        {visibility === opt.value && <Check className="w-3 h-3 ml-auto mt-1 shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Planification (Plus / Pro / Max) */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setShowSchedule(!showSchedule)}
                  className={`p-2 rounded-full transition-colors relative ${
                    showSchedule || scheduledAt
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title={canSchedule ? 'Planifier la publication' : 'Planification réservée aux abonnés Plus · Pro · Max'}
                >
                  {canSchedule ? <Clock className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
                  {!canSchedule && (
                    <Lock className="w-2 h-2 absolute top-1 right-1 text-zinc-400" />
                  )}
                </button>
              )}

              {/* Sondage */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setShowPoll(!showPoll)}
                  className={`p-2 rounded-full transition-colors ${
                    showPoll ? 'bg-white text-black' : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title="Ajouter un sondage (2-4 options)"
                >
                  <BarChart2 className="w-4 h-4" />
                </button>
              )}

              {/* Co-auteur */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setShowCollab(!showCollab)}
                  className={`p-2 rounded-full transition-colors ${
                    showCollab || collabSelected ? 'bg-white text-black' : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title="Inviter un co-auteur"
                >
                  <Users className="w-4 h-4" />
                </button>
              )}

              {/* Badge « Créé avec l'IA » (défaut = réglage posts_ai_generated_by_default) */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setIsAIGenerated(!isAIGenerated)}
                  className={`p-2 rounded-full transition-colors ${
                    isAIGenerated
                      ? 'bg-zinc-500/20 text-zinc-200'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title={isAIGenerated ? 'Publication marquée « créée avec l\'IA » — cliquer pour retirer' : 'Marquer cette publication comme créée avec l\'IA'}
                >
                  <Sparkles className="w-4 h-4" />
                </button>
              )}

              {isSupported && (
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  className={`p-2 rounded-full transition-colors ${
                    isListening
                      ? 'bg-red-500 text-white animate-pulse'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                  title={isListening ? 'Arrêter la dictée' : 'Dicter la vibe'}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono text-zinc-500 max-w-24 truncate">
                {scheduledAt && validateSchedule() === null ? `⏱ ${formatScheduleLabel(scheduledAt)}` : ''}
              </span>

              <button
                onClick={handleSubmit}
                disabled={submitDisabled && !justSent}
                style={{ backgroundColor: justSent ? '#22c55e' : 'var(--vibe-accent, #ffffff)' }}
                className={`py-2 px-5 rounded-full bg-white text-black font-bold text-xs hover:brightness-90 transition-all flex items-center gap-1.5 shadow-lg disabled:opacity-40 ${justSent ? 'animate-pop' : ''}`}
              >
                {justSent ? (
                  <Check className="w-3.5 h-3.5" />
                ) : isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : scheduledAt && canSchedule ? (
                  <CalendarClock className="w-3.5 h-3.5" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>
                  {justSent
                    ? 'Publié !'
                    : isEditing
                    ? 'Enregistrer'
                    : scheduledAt && canSchedule
                    ? 'Planifier'
                    : 'Poster une vibe'}
                </span>
              </button>
            </div>
          </div>
    </>
  );
}
