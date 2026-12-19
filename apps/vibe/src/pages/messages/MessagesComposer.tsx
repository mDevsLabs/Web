import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { haptics } from '../../services/haptics';
import { motion } from 'framer-motion';
import { useMotionPrefs } from '../../hooks/useMotionPrefs';
import { SendIcon as Send, ArrowUpIcon as ArrowUp, PlusIcon as Plus, ImageIcon, MicIcon as Mic, MicOffIcon as MicOff, SearchIcon as Search, ArrowLeftIcon as ArrowLeft, CheckIcon as Check, EyeIcon as Eye, LockIcon as Lock, MailIcon as Mail, Loader2Icon as Loader2, AlertCircleIcon as AlertCircle, XIcon as X, MoreVerticalIcon as MoreVertical, ReplyIcon as Reply, ForwardIcon as Forward, CopyIcon as Copy, SparklesIcon as Sparkles, FlagIcon as Flag, Trash2Icon as Trash2, BanIcon as Ban, PencilIcon as Pencil, ScissorsIcon as Scissors, ExpandIcon as Expand, DramaIcon as Drama, Wand2Icon as Wand2, PenLineIcon as PenLine, InfoIcon as Info, PaletteIcon as Palette, LanguagesIcon as Languages, ClockIcon as Clock, PinIcon as Pin, PinOffIcon as PinOff, FileTextIcon as FileText, UsersIcon as Users, UserPlusIcon as UserPlus, BoldIcon as Bold, ItalicIcon as Italic, UnderlineIcon as Underline, StrikethroughIcon as Strikethrough, Link2Icon as Link2, BellRingIcon as BellRing, CrownIcon as Crown, BookOpenIcon as BookOpen } from "@mdevs/icons";
import { ApiService, browserToDeepLCode, TRANSLATION_LANGUAGES } from '../../services/api';
import { getDmCharLimit, getMediaBytesLimit, formatMediaLimit } from '../../services/tierLimits';
import { RealtimeService } from '../../services/realtimeService';
import { DirectMessage, DMConversation, VibeBookPost } from '../../types/vibe';
import { useAuth } from '../../context/AuthContext';
import { useTheme, MESSAGE_BUBBLE_THEMES, CHAT_BACKGROUND_THEMES, MESSAGE_BUBBLE_SHAPES, MessageBubbleShape } from '../../context/ThemeContext';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { VerifiedBadge } from '../../components/common/VerifiedBadge';
import { ProfileAvatar } from '../../components/common/ProfileAvatar';
import { RichContent, isRichHtml, htmlToPlainText } from '../../components/common/RichContent';
import { stripUrlsFromHtml } from '../../components/common/richTextUtils';
import { sanitizeRichHtml } from '../../components/common/richSanitizer';
import { MessageRichInput, MessageRichInputHandle } from '../../components/messages/MessageRichInput';
import { REACTION_EMOJIS } from '../../components/messages/reactionEmojis';
import { RenameConversationModal, ReportConversationModal, MessageInfoModal } from '../../components/messages/ConversationModals';
import { CreateGroupModal, AddMembersModal } from '../../components/messages/GroupModals';
import { useConfirmDialog } from '../../components/common/ConfirmDialog';
import { getBookIcon } from '../../components/common/bookIcons';
import { ToolAutocomplete } from '../../components/layout/ToolAutocomplete';
import { NotificationService } from '../../services/notificationService';

import { BookHeartIcon } from "@mdevs/icons";

export function MessagesComposer(props: any) {
  const {
    activePartner,
    activePartnerBlocked,
    activePartnerId,
    PRESET_OPTIONS,
    animationsEnabled,
    attachedMediaList,
    attachedPost,
    bookPickerLoading,
    bookPickerOpen,
    bookPickerQuery,
    customPresetOpen,
    customPresetText,
    editingMessage,
    fileInputRef,
    filteredBookPickerPosts,
    formatFileSize,
    handleAttachFiles,
    handleGenerateSuggestion,
    handleInsertLink,
    handleInsertMention,
    handleRichInputChange,
    handleSendMessage,
    handleToolbarCommand,
    hasUrgentMention,
    isBookConv,
    isGeneratingSuggestion,
    isGroupConv,
    isListening,
    isSending,
    isSupported,
    isUploading,
    justSent,
    mentionQuery,
    mentionSuggestions,
    messageCharLimit,
    messageInput,
    messagePlain,
    mediaLimitLabel,
    navigate,
    notifyTyping,
    openBookPostPicker,
    plusMenuOpen,
    replyTo,
    richInputRef,
    scheduledAt,
    setAttachedMediaList,
    setAttachedPost,
    setBookPickerOpen,
    setBookPickerQuery,
    setCustomPresetOpen,
    setCustomPresetText,
    setEditingMessage,
    setMentionQuery,
    setMessageInput,
    setMessagePlain,
    setPlusMenuOpen,
    setReplyTo,
    setScheduledAt,
    setShowSchedule,
    setToolQuery,
    showSchedule,
    startListening,
    stopListening,
    toolQuery,
  } = props;
  return (
    <>
            {/* Attached Multi-Media Preview (images / vidéos / documents, 50 Mo / 1 Go selon forfait) */}
            {attachedMediaList.length > 0 && (
              <div className="vibe-chat-bottom-bar p-3 border-t flex items-center gap-2 overflow-x-auto">
                {attachedMediaList.map((media: any, idx: number) => (
                  <div key={idx} className="relative group shrink-0">
                    {media.type === 'video'? (
                      <video src={media.url} className="w-16 h-16 object-cover rounded-xl border border-zinc-200 dark:border-zinc-800" />
                    ): media.type === 'document'? (
                      <div className="w-40 h-16 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 px-2 overflow-hidden">
                        <FileText className="w-5 h-5 shrink-0 text-zinc-500" />
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold truncate">{media.fileName || 'Document'}</p>
                          <p className="text-[9px] text-zinc-500 font-mono">{formatFileSize(media.size)}</p>
                        </div>
                      </div>
                    ): (
                      <img src={media.url} alt="Aperçu" className="w-16 h-16 object-cover rounded-xl border border-zinc-200 dark:border-zinc-800" />
                    )}
                    <button
                      onClick={() => setAttachedMediaList((prev: any[]) => prev.filter((_, i) => i!== idx))}
                      className="vibe-chat-remove-media absolute -top-1 -right-1 p-1 rounded-full shadow"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <span className="text-[11px] text-zinc-500 pl-2">
                  {attachedMediaList.length} fichier(s) (max {mediaLimitLabel})
                </span>
              </div>
            )}

            {/* Message Input Box */}
            <form onSubmit={handleSendMessage} className="vibe-chat-bottom-bar p-3 space-y-2 relative">
              {activePartnerBlocked && (
                <p className="text-center text-[11px] text-zinc-500 py-1">
                  Utilisateur bloqué — l'envoi de messages est désactivé.
                </p>
              )}

              {/* Bandeau d'édition de message */}
              {editingMessage && (
                <div className="vibe-chat-banner flex items-center justify-between px-3.5 py-2 rounded-2xl text-xs animate-fadeIn">
                  <div className="flex items-center gap-2">
                    <Pencil className="w-3.5 h-3.5 text-black dark:text-white" />
                    <span>
                      Modification du message <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono">(limite 60 min)</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMessage(null);
                      richInputRef.current?.clear();
                    }}
                    className="vibe-chat-icon-btn p-1 shrink-0"
                    title="Annuler la modification"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Aperçu de réponse */}
              {replyTo &&!editingMessage && (
                <div className="vibe-chat-banner flex items-center justify-between px-3 py-1.5 rounded-xl text-[11px]">
                  <span className="truncate">
                    Réponse à <strong>@{replyTo.sender_username}</strong>: {htmlToPlainText(replyTo.content).slice(0, 60)}
                  </span>
                  <button type="button" onClick={() => setReplyTo(null)} className="vibe-chat-icon-btn text-zinc-500 shrink-0 ml-2">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Publication du Livre jointe (chip retirable, envoyée avec le message) */}
              {attachedPost &&!editingMessage && (
                <div className="vibe-chat-banner flex items-center justify-between px-3 py-1.5 rounded-xl text-[11px] animate-fadeIn">
                  <button
                    type="button"
                    onClick={() => navigate(`/post/${attachedPost.id}`)}
                    className="flex items-center gap-2 min-w-0 text-left"
                    title="Ouvrir la publication"
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Publication de <strong>@{attachedPost.username}</strong>: {attachedPost.excerpt.slice(0, 60)}
                    </span>
                  </button>
                  <button type="button" onClick={() => setAttachedPost(null)} className="vibe-chat-icon-btn text-zinc-500 shrink-0 ml-2">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {customPresetOpen &&!isGeneratingSuggestion && (
                <div className="flex items-center gap-2 mb-2">
                  <div className="vibe-chat-banner flex-1 flex items-center gap-2 px-3 py-1.5">
                    <PenLine className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
                    <input
                      type="text"
                      value={customPresetText}
                      onChange={(e) => setCustomPresetText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleGenerateSuggestion('custom', customPresetText);
                        }
                      }}
                      autoFocus
                      placeholder="Votre consigne pour mAI (ex.: rends-le plus drôle)…"
                      className="flex-1 bg-transparent text-xs text-black dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerateSuggestion('custom', customPresetText)}
                    disabled={!customPresetText.trim()}
                    className="vibe-chat-send-btn p-1.5 disabled:opacity-40 shrink-0 shadow"
                    title="Appliquer la consigne"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPresetOpen(false)}
                    className="p-1.5 rounded-full text-zinc-500 hover:text-black dark:hover:text-white shrink-0"
                    title="Annuler"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Programmation de l'envoi */}
              {showSchedule && (
                <div className="flex items-center gap-2 px-1 animate-fadeIn">
                  <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-black dark:text-white focus:outline-none"
                  />
                  {scheduledAt && (
                    <button
                      type="button"
                      onClick={() => {
                        setScheduledAt('');
                        setShowSchedule(false);
                      }}
                      className="text-zinc-500 hover:text-black dark:hover:text-white shrink-0"
                      title="Annuler la programmation"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
              {scheduledAt &&!showSchedule && (
                <button
                  type="button"
                  onClick={() => setShowSchedule(true)}
                  className="mx-1 w-fit flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-bold"
                >
                  <Clock className="w-3 h-3" />
                  Envoi prévu le {new Date(scheduledAt).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </button>
              )}

              {/* Barre de mise en forme AU-DESSUS de la bulle: gras, italique,
                  souligné, barré, lien, @tous + compteur de caractères */}
              {(!editingMessage || messagePlain.length >= 2400) && (
                <div className="flex items-center gap-0.5 px-1 flex-wrap">
                  {!editingMessage && (
                    <>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => handleToolbarCommand('bold')} className="vibe-chat-icon-btn p-1.5" title="Gras (ou **texte**)"><Bold className="w-3.5 h-3.5" /></button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => handleToolbarCommand('italic')} className="vibe-chat-icon-btn p-1.5" title="Italique (ou *texte*)"><Italic className="w-3.5 h-3.5" /></button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => handleToolbarCommand('underline')} className="vibe-chat-icon-btn p-1.5" title="Souligné"><Underline className="w-3.5 h-3.5" /></button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => handleToolbarCommand('strikeThrough')} className="vibe-chat-icon-btn p-1.5" title="Barré"><Strikethrough className="w-3.5 h-3.5" /></button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={handleInsertLink}
                        className="vibe-chat-icon-btn p-1.5"
                        title="Insérer un lien"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                      {isGroupConv && (
                        <>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => richInputRef.current?.insertText('@tous ')}
                            className="ml-1 px-2 py-1 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-black text-[10px] font-bold"
                            title="Mentionner tout le groupe (urgent)"
                          >
                            @tous
                          </button>
                          {hasUrgentMention && (
                            <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 text-[10px] font-bold animate-pulse">
                              <BellRing className="w-3 h-3" /> Mention urgente
                            </span>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {messagePlain.length >= messageCharLimit * 0.8 && (
                    <span className={`ml-auto text-[10px] font-mono ${messagePlain.length > messageCharLimit? 'text-red-500 font-bold': 'text-zinc-500'}`}>
                      {messagePlain.length}/{messageCharLimit.toLocaleString('fr-FR')}
                    </span>
                  )}
                </div>
              )}

              {/* Autocomplétion @mention (groupes) */}
              {isGroupConv && mentionQuery!== null && mentionSuggestions.length > 0 && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMentionQuery(null)} />
                  <div className="absolute bottom-full left-0 mb-2 z-50 w-64 rounded-2xl vibe-menu p-1.5 shadow-2xl animate-fadeIn max-h-48 overflow-y-auto">
                    {mentionSuggestions.map((mm: any) => (
                      <button
                        type="button"
                        key={mm.user_id}
                        onClick={() => handleInsertMention(mm.username)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item text-left"
                      >
                        <ProfileAvatar src={mm.avatar_url} alt={mm.username} fallbackName={mm.username} size="xs" />
                        <span className="truncate flex-1">@{mm.username}</span>
                        {mm.role === 'admin' && <span className="text-[9px] font-bold text-zinc-400">admin</span>}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* Livre: commande « /» → action « Joindre une publication» */}
              {isBookConv && toolQuery!== null &&!bookPickerOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setToolQuery(null)} />
                  <ToolAutocomplete
                    trigger="/"
                    query={`/${toolQuery}`}
                    showTools={false}
                    onSelect={() => {}}
                    onClose={() => setToolQuery(null)}
                    specialAction={{
                      label: '/post',
                      subtitle: 'Joindre une publication du Livre',
                      description: 'Sélectionner une Vibe du Livre (carte cliquable)',
                      onSelect: openBookPostPicker,
                    }}
                  />
                </>
              )}

              {/* Livre: sélecteur des publications du Livre */}
              {bookPickerOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setBookPickerOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-2 z-50 w-full max-w-md rounded-2xl vibe-menu p-2 shadow-2xl animate-fadeIn">
                    <div className="flex items-center gap-2 px-1 pb-2">
                      <BookOpen className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300 flex-1 truncate">
                        Publications du Livre
                      </span>
                      <button type="button" onClick={() => setBookPickerOpen(false)} className="vibe-chat-icon-btn p-1 shrink-0">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={bookPickerQuery}
                      onChange={(e) => setBookPickerQuery(e.target.value)}
                      placeholder="Filtrer par contenu ou @auteur…"
                      className="w-full mb-2 px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-black dark:text-white focus:outline-none"
                      autoFocus
                    />
                    <div className="max-h-56 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900">
                      {bookPickerLoading? (
                        <div className="p-4 text-center text-[11px] text-zinc-500 flex items-center justify-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Chargement…
                        </div>
                      ): filteredBookPickerPosts.length === 0? (
                        <div className="p-4 text-center text-[11px] text-zinc-500">
                          Aucune publication dans ce Livre pour le moment.
                        </div>
                      ): (
                        filteredBookPickerPosts.map((p: any) => (
                          <button
                            type="button"
                            key={p.id}
                            onClick={() => {
                              setAttachedPost({
                                id: p.id,
                                username: p.username || 'vibe',
                                excerpt: htmlToPlainText(p.content || '').slice(0, 120),
                                avatar_url: p.avatar_url || null,
                              });
                              setBookPickerOpen(false);
                              setBookPickerQuery('');
                            }}
                            className="w-full flex items-start gap-2 px-2 py-2 rounded-xl text-left hover:bg-black/5 dark:hover:bg-zinc-900 transition-colors"
                          >
                            <ProfileAvatar src={p.avatar_url} alt={p.username || 'vibe'} fallbackName={p.username || 'vibe'} size="xs" className="shrink-0 mt-0.5" />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="text-[10px] font-bold truncate">@{p.username}</span>
                                {p.is_pinned && (
                                  <span className="px-1 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[8px] font-bold text-zinc-500 flex items-center gap-0.5 shrink-0">
                                    <Pin className="w-2 h-2" /> épinglé
                                  </span>
                                )}
                              </span>
                              <span className="block text-[10px] opacity-75 truncate">{htmlToPlainText(p.content || '').slice(0, 100)}</span>
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 sm:gap-3">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleAttachFiles}
                  multiple
                  accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
                  className="hidden"
                />

                {/* Bouton + séparé à gauche avec menu déroulant */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setPlusMenuOpen((prev: boolean) =>!prev)}
                    className={`vibe-chat-plus-btn w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                      plusMenuOpen? 'rotate-45 shadow-md': ''
                    }`}
                    title="Ajouter des médias ou options mAI"
                  >
                    <Plus className="w-5 h-5 transition-transform" />
                  </button>

                  {/* Menu déroulant du bouton + */}
                  {plusMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setPlusMenuOpen(false)} />
                      <div className="absolute bottom-full left-0 mb-2.5 z-50 w-64 rounded-3xl vibe-menu p-2 shadow-2xl animate-fadeIn space-y-1">
                        {/* Importer fichiers / photos */}
                        <button
                          type="button"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            fileInputRef.current?.click();
                          }}
                          disabled={isUploading}
                          className="vibe-chat-menu-item w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-xs transition-colors text-left"
                        >
                          <div className="vibe-chat-modal-card p-2 rounded-xl shrink-0">
                            <ImageIcon className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="font-semibold text-zinc-900 dark:text-white">Importer photos & vidéos</p>
                            <p className="text-[10px] text-zinc-500">Jusqu'à {mediaLimitLabel} de médias au total</p>
                          </div>
                        </button>

                        <div className="border-t border-zinc-200 dark:border-zinc-800 my-1" />

                        {/* Presets mAI (1-1 et groupes) */}
                        <div className="px-3 pt-1 pb-1 text-[10px] uppercase font-bold tracking-wider text-zinc-500 flex items-center gap-1.5">
                          <Sparkles className="w-3 h-3 text-zinc-700 dark:text-white" />
                          <span>Assistant mAI</span>
                        </div>
                        {PRESET_OPTIONS.map((opt: any) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => {
                              setPlusMenuOpen(false);
                              handleGenerateSuggestion(opt.key);
                            }}
                            disabled={!messagePlain.trim() && opt.key!== 'custom'}
                            className="vibe-chat-menu-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors text-left disabled:opacity-40 disabled:hover:bg-transparent"
                          >
                            <span className="text-zinc-500 dark:text-zinc-400">{opt.icon}</span>
                            <span>{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Bulle de message ronde et séparée du reste avec bouton de dictée à l'intérieur */}
                <div className="vibe-chat-input-pill flex-1 flex items-end px-4 py-1.5 min-w-0">
                  <MessageRichInput
                    ref={richInputRef}
                    placeholder={
                      isListening
? 'Parlez, dictée en cours...'
: editingMessage
? 'Modifier votre message...'
: 'Écrire un message...'
                    }
                    maxChars={messageCharLimit}
                    disabled={activePartnerBlocked}
                    onChange={handleRichInputChange}
                    onUserInput={notifyTyping}
                    onEnterSend={() => {
                      if (!activePartnerBlocked &&!isSending) handleSendMessage();
                    }}
                    className="flex-1 min-w-0 py-1 text-xs max-h-32 overflow-y-auto whitespace-pre-wrap break-words"
                  />

                  {/* Bouton de dictée DANS la bulle de message */}
                  {isSupported && (
                    <button
                      type="button"
                      onClick={isListening? stopListening: startListening}
                      className={`p-1.5 rounded-full transition-colors ml-1.5 shrink-0 ${
                        isListening
? 'bg-red-500 text-white animate-pulse'
: 'vibe-chat-icon-btn'
                      }`}
                      title={isListening? 'Arrêter la dictée': 'Dicter le message'}
                    >
                      {isListening? <MicOff className="w-4 h-4" />: <Mic className="w-4 h-4" />}
                    </button>
                  )}
                </div>

                {/* Envoi programmé (horloge): visible si texte ou média, hors groupes */}
                {(messagePlain.trim() || attachedMediaList.length > 0) &&!activePartnerBlocked &&!editingMessage &&!isGroupConv && (
                  <button
                    type="button"
                    onClick={() => setShowSchedule(!showSchedule)}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-all shrink-0 ${
                      showSchedule || scheduledAt
? 'bg-zinc-900 text-white dark:bg-white dark:text-black'
: 'vibe-chat-icon-btn'
                    }`}
                    title="Programmer l'envoi"
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                )}
                {/* Bouton d'envoi séparé: flèche allant vers le haut (ArrowUp) */}
                <motion.button
                  type="submit"
                  whileTap={animationsEnabled? { scale: 0.85 }: undefined}
                  transition={{ type: 'spring', stiffness: 500, damping: 22 }}
                  disabled={activePartnerBlocked || (!messagePlain.trim() && attachedMediaList.length === 0) || isSending || messagePlain.length > messageCharLimit}
                  className={`vibe-chat-send-btn w-10 h-10 rounded-full flex items-center justify-center transition-all disabled:opacity-40 shrink-0 shadow cursor-pointer ${justSent? 'just-sent animate-pop': ''}`}
                  title={editingMessage? 'Enregistrer la modification': 'Envoyer le message'}
                >
                  {isSending? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ): justSent? (
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  ): (
                    <ArrowUp className="w-5 h-5 stroke-[2.5]" />
                  )}
                </motion.button>
              </div>
            </form>
    </>
  );
}
