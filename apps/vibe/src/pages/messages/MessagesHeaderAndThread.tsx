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
import { useTheme, MESSAGE_BUBBLE_THEMES, CHAT_BACKGROUND_THEMES, MESSAGE_BUBBLE_SHAPES, type ChatBackgroundTheme, type MessageBubbleTheme, type MessageBubbleShape } from '../../context/ThemeContext';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { VerifiedBadge } from '../../components/common/VerifiedBadge';
import { ProfileAvatar } from '../../components/common/ProfileAvatar';
import { RichContent, isRichHtml, htmlToPlainText } from '../../components/common/RichContent';
import { stripUrlsFromHtml } from '../../components/common/richTextUtils';
import { sanitizeRichHtml } from '../../components/common/richSanitizer';
import { MessageRichInput, MessageRichInputHandle } from '../../components/messages/MessageRichInput';
import { REACTION_EMOJI_ICONS, REACTION_EMOJI_LABELS } from '../../components/messages/reaction-icons';
import { REACTION_EMOJIS } from '../../components/messages/reactionEmojis';
import { RenameConversationModal, ReportConversationModal, MessageInfoModal } from '../../components/messages/ConversationModals';
import { CreateGroupModal, AddMembersModal } from '../../components/messages/GroupModals';
import { useConfirmDialog } from '../../components/common/ConfirmDialog';
import { getBookIcon } from '../../components/common/bookIcons';
import { ToolAutocomplete } from '../../components/layout/ToolAutocomplete';
import { NotificationService } from '../../services/notificationService';


export function MessagesHeaderAndThread(props: any) {
  const {
    actionMenuFor,
    activeConv,
    activePartner,
    activePartnerBlocked,
    animationsEnabled,
    bookId,
    chatBackgroundTheme,
    convMenuOpen,
    convSearchApiResults,
    convSearchIndex,
    convSearchOpen,
    convSearchQuery,
    currentTimestamp,
    errorMessage,
    firstUnreadId,
    formatTime,
    groupIsAdmin,
    groupMembers,
    handleBlockPartner,
    handleCopyMessage,
    handleCopyMessageLink,
    handleDeleteConversation,
    handleDeleteMessage,
    handleHideMessage,
    handleMarkUnread,
    handleRemoveMember,
    handleTogglePin,
    handleToggleReaction,
    handleTransferAdmin,
    handleTranslateMessage,
    highlightMatches,
    highlightedMessageId,
    isBookConv,
    isGroupConv,
    isModerating,
    messageRefs,
    messages,
    messagesEndRef,
    navigate,
    partnerTyping,
    pinnedMessages,
    pinsCollapsed,
    richInputRef,
    scrollToMessage,
    setActionMenuFor,
    setActivePartnerId,
    setAddMembersOpen,
    setConvMenuOpen,
    setConvSearchIndex,
    setConvSearchOpen,
    setConvSearchQuery,
    setEditingMessage,
    setForwardingMessage,
    setGroupInfoOpen,
    setGroupNameDraft,
    setInfoModalMessage,
    setPinsCollapsed,
    setRenameModalOpen,
    setReplyTo,
    setReportModalOpen,
    setShowJumpToUnread,
    setThemeModalOpen,
    setTranslatePickerFor,
    showJumpToUnread,
    threadRef,
    translateLang,
    translatePickerFor,
    translatingIds,
    translations,
    user,
    messageBubbleShape,
    messageBubbleTheme,
  } = props;
  const _chatBg = CHAT_BACKGROUND_THEMES[chatBackgroundTheme as ChatBackgroundTheme];
  return (
    <>
            {/* Chat Top Header */}
            <div className="vibe-chat-header px-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3.5 border-b flex items-center justify-between sticky top-0 z-10 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActivePartnerId(null)}
                  className="vibe-chat-icon-btn md:hidden p-1.5"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                {isBookConv? (
                  <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    {(() => {
                      const HeaderBookIcon = getBookIcon(activeConv?.book_icon || 'BookHeart');
                      return <HeaderBookIcon className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />;
                    })()}
                  </span>
                ): (
                  <ProfileAvatar
                    src={activePartner.avatar_url}
                    alt="Avatar"
                    fallbackName={isGroupConv? '#': activePartner.username}
                    size="sm"
                    className="border border-zinc-200 dark:border-zinc-800 shrink-0"
                  />
                )}
                <div>
                  <h3 className="text-xs font-bold text-black dark:text-white flex items-center gap-1.5">
                    {isBookConv? <BookOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />: isGroupConv? <Users className="w-3.5 h-3.5 text-zinc-400 shrink-0" />: null}
                    {isBookConv && bookId? (
                      <button
                        type="button"
                        onClick={() => navigate(`/books/${bookId}`)}
                        className="hover:underline underline-offset-2"
                        title="Ouvrir le Livre"
                      >
                        {activePartner.display_name || activePartner.username}
                      </button>
                    ): (
                      <span>{activeConv?.custom_name || activePartner.display_name || activePartner.username}</span>
                    )}
                    {!isGroupConv && activeConv?.custom_name && <span className="text-[10px] text-zinc-500 font-normal">(@{activePartner.username})</span>}
                    {!isGroupConv && <VerifiedBadge isVerified={(activePartner as any).is_verified} tier={(activePartner as any).tier} size="xs" />}
                    {isGroupConv &&!isBookConv && (
                      <span className="text-[10px] text-zinc-500 font-normal">
                        {((activeConv?.members || []) as any[]).length > 0
? `· ${((activeConv?.members || []) as any[]).length} membre${((activeConv?.members || []) as any[]).length > 1? 's': ''}`
: '· groupe'}
                      </span>
                    )}
                    {isBookConv && (
                      <span className="px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[9px] font-bold text-zinc-500 shrink-0">
                        Livre
                      </span>
                    )}
                    {activePartnerBlocked && (
                      <span className="text-[9px] bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 px-1.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                        <Ban className="w-2.5 h-2.5" /> Bloqué
                      </span>
                    )}
                  </h3>
                  <span className="text-[11px] text-zinc-500 font-mono">
                    {isBookConv
? 'Conversation du Livre · « /» pour joindre une publication'
: isGroupConv
? `${((activeConv?.members || []) as any[]).map((mm: any) => '@' + mm.username).slice(0, 3).join(' ')}${((activeConv?.members || []) as any[]).length > 3? '…': ''}`
: `@${activePartner.username}`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {/* Recherche dans la conversation */}
                {convSearchOpen? (
                  <div className="flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-900 px-2 py-1">
                    <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <input
                      type="text"
                      value={convSearchQuery}
                      onChange={(e) => {
                        setConvSearchQuery(e.target.value);
                        setConvSearchIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setConvSearchOpen(false);
                          setConvSearchQuery('');
                        }
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setConvSearchIndex((i: number) => i + 1);
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setConvSearchIndex((i: number) => Math.max(0, i - 1));
                        }
                      }}
                      autoFocus
                      placeholder="Filtrer…"
                      className="w-28 sm:w-40 bg-transparent text-xs text-black dark:text-white placeholder-zinc-500 focus:outline-none"
                    />
                    <button
                      onClick={() => {
                        setConvSearchOpen(false);
                        setConvSearchQuery('');
                      }}
                      className="text-zinc-500 hover:text-black dark:hover:text-white"
                      title="Fermer la recherche"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ): (
                  <button
                    type="button"
                    onClick={() => setConvSearchOpen(true)}
                    className="vibe-chat-icon-btn p-2 transition-colors"
                    title="Rechercher dans la conversation"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setThemeModalOpen(true)}
                  className="vibe-chat-icon-btn p-2 transition-colors"
                  title="Personnaliser les couleurs et le fond de discussion"
                >
                  <Palette className="w-4 h-4" />
                </button>

                {/* Menu modération de la conversation */}
                <div className="relative">
                  <button
                    onClick={() => setConvMenuOpen(!convMenuOpen)}
                    className="vibe-chat-icon-btn p-2 transition-colors"
                    title="Options de la conversation"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                {convMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setConvMenuOpen(false)} />
                    <div className="absolute right-0 top-full mt-1 w-56 z-30 p-1.5 rounded-2xl vibe-menu shadow-2xl animate-fadeIn">
                      {isBookConv && bookId && (
                        <button
                          onClick={() => {
                            setConvMenuOpen(false);
                            navigate(`/books/${bookId}`);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] vibe-chat-menu-item text-left"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> Ouvrir le Livre
                        </button>
                      )}
                      {isGroupConv &&!isBookConv && groupIsAdmin && (
                        <button
                          onClick={() => setAddMembersOpen(true)}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] vibe-chat-menu-item text-left"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Ajouter des membres
                        </button>
                      )}
                      {isGroupConv &&!isBookConv && (
                        <button
                          onClick={() => {
                            setGroupNameDraft(activeConv?.partner_display_name || activeConv?.partner_username || '');
                            setGroupInfoOpen(true);
                            setConvMenuOpen(false);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] vibe-chat-menu-item text-left"
                        >
                          <Info className="w-3.5 h-3.5" /> Infos du groupe
                        </button>
                      )}
                      {isGroupConv &&!isBookConv && (
                        <>
                          <div className="px-3 pt-1 pb-0.5 text-[9px] uppercase font-bold tracking-wider text-zinc-400">
                            Membres
                          </div>
                          {groupMembers.map((mm: any) => (
                            <div
                              key={mm.user_id}
                              className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] text-left"
                            >
                              <ProfileAvatar src={mm.avatar_url} alt={mm.username} fallbackName={mm.username} size="xs" />
                              <span className="truncate flex-1">@{mm.username}</span>
                              {mm.role === 'admin' && <span className="text-[9px] font-bold text-zinc-400">admin</span>}
                              {groupIsAdmin && mm.role!== 'admin' && String(mm.user_id)!== String(user?.id) && (
                                <span className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    onClick={() => handleTransferAdmin(mm.user_id)}
                                    className="text-amber-500 hover:text-amber-400"
                                    title="Nommer administrateur"
                                  >
                                    <Crown className="w-3 h-3" />
                                  </button>
                                  <button onClick={() => handleRemoveMember(String(mm.user_id))} className="text-red-500 hover:text-red-400" title="Retirer du groupe">
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              )}
                            </div>
                          ))}
                          <div className="border-t border-zinc-200 dark:border-zinc-800 my-1" />
                        </>
                      )}
                      {!isGroupConv && (
                        <button
                          onClick={handleMarkUnread}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] vibe-chat-menu-item text-left"
                        >
                          <Mail className="w-3.5 h-3.5" /> Marquer comme non lu
                        </button>
                      )}
                      {!isBookConv && (
                        <button
                          onClick={() => setRenameModalOpen(true)}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] vibe-chat-menu-item text-left"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Renommer la conversation
                        </button>
                      )}
                      {!isGroupConv && (
                        <button
                          onClick={handleBlockPartner}
                          disabled={isModerating}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] vibe-chat-menu-item text-left disabled:opacity-40"
                        >
                          <Ban className="w-3.5 h-3.5" /> {activePartnerBlocked? 'Débloquer cet utilisateur': 'Bloquer cet utilisateur'}
                        </button>
                      )}
                      {!isGroupConv && (
                        <button
                          onClick={() => setReportModalOpen(true)}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] text-amber-500 hover:bg-amber-500/10 text-left"
                        >
                          <Flag className="w-3.5 h-3.5" /> Signaler la conversation
                        </button>
                      )}
                      {!isGroupConv && (
                        <>
                          <div className="border-t border-zinc-200 dark:border-zinc-800 my-1" />
                          <button
                            onClick={handleDeleteConversation}
                            disabled={isModerating}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] text-red-500 hover:bg-red-500/10 text-left disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Supprimer la conversation
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

            {/* Error Banner */}
            {errorMessage && (
              <div className="m-3 p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center gap-2 animate-fadeIn">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Bandeau utilisateur bloqué */}
            {activePartnerBlocked && (
              <div className="vibe-chat-banner m-3 p-3 text-xs flex items-center gap-2">
                <Ban className="w-4 h-4 text-red-400 shrink-0" />
                <span>
                  Vous avez bloqué <strong>@{activePartner.username}</strong>. Vous ne pouvez plus échanger de messages.
                  Débloquez-le depuis le menu <strong>⋮</strong> en haut à droite.
                </span>
              </div>
            )}

            {/* Indicateur de frappe du partenaire (temps réel) */}
            {partnerTyping &&!activePartnerBlocked && (
              <div className="px-4 pt-1.5 pb-0.5 flex items-center gap-2 animate-fadeIn" aria-live="polite">
                <div className="vibe-chat-typing flex items-center gap-1.5 px-3 py-1.5 rounded-full">
                  <span className="flex gap-0.5">
                    <span className="w-1 h-1 rounded-full bg-zinc-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1 h-1 rounded-full bg-zinc-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1 h-1 rounded-full bg-zinc-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </span>
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    @{activePartner?.username} est en train d'écrire…
                  </span>
                </div>
              </div>
            )}

            {/* Bannière messages épinglés (repliable) */}
            {pinnedMessages.length > 0 && (
              <div className="mx-3 mt-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 overflow-hidden">
                <button
                  onClick={() => setPinsCollapsed(!pinsCollapsed)}
                  className="w-full flex items-center gap-1.5 px-3 py-2 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span> Messages épinglés ({pinnedMessages.length})</span>
                  <span className="ml-auto text-zinc-400">{pinsCollapsed? '▸': '▾'}</span>
                </button>
                {!pinsCollapsed && (
                  <div className="px-3 pb-2 space-y-1">
                    {pinnedMessages.map((p: any) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setPinsCollapsed(true);
                          scrollToMessage(String(p.id));
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                        title="Aller au message"
                      >
                        <p className="text-[11px] text-zinc-600 dark:text-zinc-300 truncate">
                          {String(p.content || '').slice(0, 40) || '(média)'}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Messages Thread */}
            <div
              ref={threadRef}
              className="vibe-chat-thread relative flex-1 p-4 space-y-0.5 overflow-y-auto"
              style={{
                background: chatBackgroundTheme === 'default'? undefined: _chatBg?.style,
                maxHeight: 'calc(100dvh - 140px - var(--vibe-kb-offset, 0px))',
              }}
            >
              {(() => {
                const q = convSearchOpen? convSearchQuery.trim(): '';
                if (!q) return null;
                const local = messages.filter((m: any) => m.content.includes(q));
                const combined = [...local,...convSearchApiResults];
                if (combined.length === 0) {
                  return (
                    <p className="text-center text-[11px] text-zinc-500 py-2">
                      Aucun message contenant « {q}»
                    </p>
                  );
                }
                const active = combined[Math.min(convSearchIndex, combined.length - 1)];
                return (
                  <div className="sticky top-0 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900 text-white text-[11px] shadow-lg w-fit mx-auto">
                    <span>{Math.min(convSearchIndex + 1, combined.length)}/{combined.length} résultat(s)</span>
                    <button
                      onClick={() => {
                        const next = Math.max(0, convSearchIndex - 1);
                        setConvSearchIndex(next);
                        scrollToMessage(String(combined[next]?.id));
                      }}
                      className="px-1 font-bold"
                      title="Résultat précédent (↑)"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => {
                        const next = Math.min(combined.length - 1, convSearchIndex + 1);
                        setConvSearchIndex(next);
                        scrollToMessage(String(combined[next]?.id));
                      }}
                      className="px-1 font-bold"
                      title="Résultat suivant (↓)"
                    >
                      ↓
                    </button>
                    {active && (
                      <button
                        onClick={() => scrollToMessage(String(active.id))}
                        className="underline underline-offset-2"
                      >
                        Voir
                      </button>
                    )}
                  </div>
                );
              })()}
              {messages.map((m: any, index: number) => {
                const isMe = user && (String(m.sender_id) === String(user.id) || m.sender_username === user.username);
                const authorKey = String(m.sender_id ?? m.sender_username ?? '');
                const prevM = index > 0 ? messages[index - 1] : null;
                const nextM = index < messages.length - 1 ? messages[index + 1] : null;
                const sameAuthorWindow = (other: any) => {
                  if (!other) return false;
                  const otherKey = String(other.sender_id ?? other.sender_username ?? '');
                  if (otherKey !== authorKey) return false;
                  const t1 = Date.parse(other.created_at);
                  const t2 = Date.parse(m.created_at);
                  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return true;
                  return Math.abs(t2 - t1) <= 5 * 60_000;
                };
                const joinsPrev = sameAuthorWindow(prevM);
                const joinsNext = sameAuthorWindow(nextM);
                const groupPosition =
                  joinsPrev && joinsNext ? 'middle' : joinsPrev ? 'last' : joinsNext ? 'first' : 'single';
                const showTail = groupPosition === 'single' || groupPosition === 'last';
                const isGroupStart = groupPosition === 'single' || groupPosition === 'first';
                // Contenu riche (HTML de l'éditeur) ou texte brut historique
                const richMsg = isRichHtml(m.content);
                const plainSrc = richMsg? htmlToPlainText(m.content): m.content;
                // Liens markdown [label](url): rendus inline par RichContent, pas en média
                const mdLinkRe = /\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g;
                const hasMdLinks =!richMsg && mdLinkRe.test(m.content);
                const contentForMedia = richMsg? plainSrc: m.content.replace(mdLinkRe, ' ');
                // Extract possible media URLs inside message (hors liens markdown)
                const urls = contentForMedia.match(/https?:\/\/[^\s]+/g) || [];
                const nonUrlText = contentForMedia.replace(/https?:\/\/[^\s]+/g, '').trim();
                // HTML sans les URLs média en texte (les <a href> restent intacts)
                const richSource = richMsg && urls.length > 0? stripUrlsFromHtml(m.content): m.content;
                const isMediaOnly = urls.length > 0 &&!nonUrlText &&!hasMdLinks &&!(m as any).reply_to_content;
                const canEdit = isMe &&!String(m.id).startsWith('temp') && (currentTimestamp - new Date(m.created_at).getTime()) <= 60 * 60 * 1000;

                const currentThemeConfig = MESSAGE_BUBBLE_THEMES[messageBubbleTheme as MessageBubbleTheme] || MESSAGE_BUBBLE_THEMES.monochrome;
                const currentShapeConfig = MESSAGE_BUBBLE_SHAPES[messageBubbleShape as MessageBubbleShape] || MESSAGE_BUBBLE_SHAPES.pill;

                const isFirstUnread = firstUnreadId!= null && String(m.id) === String(firstUnreadId);
                const searchQ = convSearchOpen? convSearchQuery.trim(): '';
                const matchesSearch = searchQ? plainSrc.includes(searchQ): false;
                // Groupe: affiche le pseudo de l'expéditeur + surligne les mentions urgentes
                const isUrgent = isGroupConv && Array.isArray((m as any).urgent_mentions) && (m as any).urgent_mentions.length > 0;
                return (
                  <React.Fragment key={m.id}>
                    {/* Mention urgente (@tous / @user): bandeau au-dessus du message */}
                    {isUrgent && (
                      <div className="flex justify-center my-0.5">
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 text-[9px] font-bold uppercase tracking-wide">
                          <BellRing className="w-2.5 h-2.5" />
                          Mention urgente — {((m as any).urgent_mentions || []).join(', ')}
                        </span>
                      </div>
                    )}
                    {/* Groupe: nom de l'expéditeur au début d'une rafale des autres */}
                    {isGroupConv &&!isMe && isGroupStart && (
                      <span className="text-[10px] font-bold text-zinc-500 px-1 mb-0.5 mt-1 block">
                        @{m.sender_username || 'membre'}
                      </span>
                    )}
                    {/* Séparateur « Non lus» (style WhatsApp) */}
                    {isFirstUnread && (
                      <div className="flex items-center gap-2 py-1" aria-label="Messages non lus">
                        <div className="flex-1 h-px bg-red-500/70" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-red-500 bg-red-500/10 px-2 py-0.5 rounded-full">
                          Non lus
                        </span>
                        <div className="flex-1 h-px bg-red-500/70" />
                      </div>
                    )}
                  <div
                    key={m.id}
                    ref={(el) => {
                      if (el) messageRefs.current.set(String(m.id), el);
                      else messageRefs.current.delete(String(m.id));
                    }}
                    className={`flex flex-col ${isMe? 'items-end': 'items-start'} relative ${showTail ? 'mb-1.5' : 'mb-0.5'} group ${matchesSearch? 'rounded-2xl ring-1 ring-yellow-400/60': ''} ${highlightedMessageId === String(m.id)? 'rounded-2xl ring-2 ring-zinc-400/70 bg-zinc-500/10 px-1': ''} ${animationsEnabled? 'animate-messageIn': ''}`}
                  >
                    {/* Ligne de message avec le bouton d'actions parfaitement aligné */}
                    <div className={`flex items-center gap-1.5 max-w-[85%] sm:max-w-[75%] ${isMe? 'flex-row-reverse': 'flex-row'}`}>
                      {/* Bulle du message */}
                      {isMediaOnly? (
                        <div
                          className={`vibe-msg-media-bubble relative overflow-hidden shadow-sm ${
                            isMe? currentShapeConfig.meRadius: currentShapeConfig.partnerRadius
                          }`}
                        >
                          {urls.map((url: string, i: number) => {
                            const isVid = url.includes('.mp4') || url.includes('.webm') || url.includes('video');
                            const isImage = /\.(png|jpe?g|webp|gif|svg|bmp)(\?|#|$)/i.test(url);
                            if (isVid) {
                              return <video key={i} src={url} controls className="rounded-2xl max-h-64 w-full object-cover" />;
                            }
                            if (!isImage) {
                              const fileName = (() => {
                                try {
                                  return decodeURIComponent(url.split('?')[0].split('/').pop() || 'Document');
                                } catch {
                                  return 'Document';
                                }
                              })();
                              return (
                                <a
                                  key={i}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 transition-colors max-w-[240px]"
                                >
                                  <FileText className="w-6 h-6 shrink-0" />
                                  <span className="min-w-0">
                                    <span className="block text-[11px] font-bold truncate">{fileName}</span>
                                    <span className="block text-[10px] opacity-70">Ouvrir le document</span>
                                  </span>
                                </a>
                              );
                            }
                            return <img key={i} src={url} alt="Pièce jointe" className="rounded-2xl max-h-64 w-full object-cover" />;
                          })}
                        </div>
                      ): (
                        <div
                          data-group={groupPosition}
                          style={
                            isMe && currentThemeConfig.id!== 'monochrome'
? {
                                  background: currentThemeConfig.gradient,
                                  border: currentThemeConfig.border,
                                  '--vibe-bubble-tail-color': currentThemeConfig.tailColor,
                                } as React.CSSProperties
: undefined
                          }
                          className={`px-3.5 py-2.5 text-xs leading-relaxed relative shadow-sm min-w-[48px] ${
                            isMe
? `vibe-msg-grouped-me ${currentShapeConfig.meRadius} ${
                                  currentThemeConfig.id === 'monochrome'
? 'vibe-msg-bubble-me-mono'
: currentThemeConfig.textColor === 'light'
? 'vibe-msg-text-light'
: currentThemeConfig.textColor === 'dark'
? 'vibe-msg-text-dark'
: 'vibe-msg-text-adaptive'
                                } font-medium`
: `vibe-msg-grouped-partner ${currentShapeConfig.partnerRadius} vibe-msg-bubble-partner`
                          }`}
                        >
                          {showTail && (
                            <svg
                              aria-hidden="true"
                              className={`vibe-msg-tail ${isMe ? 'vibe-msg-tail-out' : 'vibe-msg-tail-in'}`}
                              fill="currentColor"
                              style={
                                isMe && currentThemeConfig.id !== 'monochrome' && currentThemeConfig.tailColor
                                  ? { color: currentThemeConfig.tailColor }
                                  : undefined
                              }
                              viewBox="0 0 20 20"
                            >
                              <path d="M0 0 H14 V10 C14 14.5 15.8 18.2 19.6 19.6 C14.5 20.1 10.6 18.8 8.2 16.2 C6.2 18.4 3.4 20 0 20 Z" />
                            </svg>
                          )}
                          <div className="relative z-[1]">
                          {/* Attribution d'un message transféré */}
                          {(m as any).forwarded_from?.username && (
                            <p className="text-[10px] font-semibold opacity-70 mb-1.5 flex items-center gap-1">
                              <Forward className="w-3 h-3 shrink-0" />
                              Transféré de @{(m as any).forwarded_from.username}
                            </p>
                          )}

                          {/* Citation du message auquel on répond */}
                          {(m as any).reply_to_content && (
                            <div
                              className={`mb-2 p-2 rounded-xl text-left border-l-4 transition-colors ${
                                isMe
? currentThemeConfig.id!== 'monochrome'
? 'vibe-msg-quote-gradient'
: 'vibe-msg-quote-me-mono'
: 'vibe-msg-quote-partner'
                              }`}
                            >
                              <p className="text-[10px] font-bold flex items-center gap-1 opacity-90 truncate">
                                <Reply className="w-3 h-3 shrink-0" />
                                <span>@{(m as any).reply_to_username || 'message'}</span>
                              </p>
                              <p className="text-[10px] opacity-90 truncate max-w-[240px] mt-0.5">
                                {htmlToPlainText((m as any).reply_to_content)}
                              </p>
                            </div>
                          )}

                          {/* Publication du Livre jointe (carte cliquable) */}
                          {(m as DirectMessage).attached_post && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/post/${(m as DirectMessage).attached_post!.id}`);
                              }}
                              className="w-full mb-2 p-2 rounded-xl text-left bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 transition-colors flex items-start gap-2"
                              title="Ouvrir la publication"
                            >
                              <ProfileAvatar
                                src={(m as DirectMessage).attached_post!.avatar_url || undefined}
                                alt={(m as DirectMessage).attached_post!.username}
                                fallbackName={(m as DirectMessage).attached_post!.username}
                                size="xs"
                                className="shrink-0"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-[10px] font-bold truncate">
                                  @{(m as DirectMessage).attached_post!.username} · Publication du Livre
                                </span>
                                <span className="block text-[10px] opacity-80 truncate max-w-[240px]">
                                  {(m as DirectMessage).attached_post!.excerpt}
                                </span>
                              </span>
                            </button>
                          )}

                          {nonUrlText && (matchesSearch && searchQ? (
                            <p className="leading-relaxed break-words">{highlightMatches(nonUrlText, searchQ)}</p>
                          ): (
                            <RichContent
                              content={richMsg? richSource: hasMdLinks? m.content: nonUrlText}
                              className="leading-relaxed"
                            />
                          ))}

                          {urls.length > 0 && (
                            <div className="mt-2 space-y-1.5">
                              {urls.map((url: string, i: number) => {
                                const isVid = url.includes('.mp4') || url.includes('.webm') || url.includes('video');
                                const isImage = /\.(png|jpe?g|webp|gif|svg|bmp)(\?|#|$)/i.test(url);
                                if (isVid) {
                                  return <video key={i} src={url} controls className="rounded-xl max-h-48 w-full object-cover" />;
                                }
                                if (!isImage) {
                                  const fileName = (() => {
                                    try {
                                      return decodeURIComponent(url.split('?')[0].split('/').pop() || 'Document');
                                    } catch {
                                      return 'Document';
                                    }
                                  })();
                                  return (
                                    <a
                                      key={i}
                                      href={url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 transition-colors max-w-[240px]"
                                    >
                                      <FileText className="w-6 h-6 shrink-0" />
                                      <span className="min-w-0">
                                        <span className="block text-[11px] font-bold truncate">{fileName}</span>
                                        <span className="block text-[10px] opacity-70">Ouvrir le document</span>
                                      </span>
                                    </a>
                                  );
                                }
                                return <img key={i} src={url} alt="Pièce jointe" className="rounded-xl max-h-48 w-full object-cover" />;
                              })}
                            </div>
                          )}
                          </div>
                        </div>
                      )}

                      {/* Bouton d'options (⋮): centré verticalement, apparaît au survol sans décaler la page */}
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTranslatePickerFor(null);
                            setActionMenuFor(actionMenuFor === m.id? null: m.id);
                          }}
                          className="vibe-chat-icon-btn p-1.5 transition-colors"
                          title="Options du message"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Menu d'actions flottant au-dessus du message avec backdrop click-outside */}
                    {actionMenuFor === m.id && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setActionMenuFor(null)}
                        />
                        <div
                          className={`absolute z-40 bottom-full ${
                            isMe? 'right-0': 'left-0'
                          } mb-2 p-1.5 rounded-2xl vibe-menu shadow-2xl flex flex-col gap-0.5 animate-fadeIn min-w-[210px]`}
                        >
                          <div className="flex items-center justify-between px-1.5 py-1">
                            {REACTION_EMOJIS.map((emoji) => {
                              const Icon = REACTION_EMOJI_ICONS[emoji];
                              const label = REACTION_EMOJI_LABELS[emoji] ?? emoji;
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  aria-label={`Réagir : ${label}`}
                                  title={label}
                                  onClick={() => handleToggleReaction(m, emoji)}
                                  className="p-1 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 text-base transition-transform hover:scale-125"
                                >
                                  {Icon ? (
                                    <Icon aria-hidden="true" className="size-4" />
                                  ) : (
                                    emoji
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          <div className="w-full border-t border-zinc-200 dark:border-zinc-800 my-0.5" />

                          {/* Option Modifier le message (limite 60 min) */}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMessage(m);
                                setActionMenuFor(null);
                                requestAnimationFrame(() => {
                                  richInputRef.current?.setHTML(m.content);
                                  richInputRef.current?.focus();
                                });
                              }}
                              className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                            >
                              <Pencil className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Modifier le message
                            </button>
                          )}

                          {/* Option Informations */}
                          <button
                            type="button"
                            onClick={() => {
                              setInfoModalMessage(m);
                              setActionMenuFor(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            <Info className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Informations
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo(m);
                              setActionMenuFor(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            <Reply className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Répondre
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setForwardingMessage(m);
                              setActionMenuFor(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            <Forward className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Transférer
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyMessage(m)}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            <Copy className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Copier le message
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyMessageLink(m)}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            <Link2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Copier le lien du message
                          </button>

                          <button
                            type="button"
                            onClick={() => setTranslatePickerFor(translatePickerFor === String(m.id)? null: String(m.id))}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            <Languages className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                            Traduire
                            <span className="ml-auto text-[9px] text-zinc-400 font-mono">
                              {translateLang || browserToDeepLCode(navigator.language || 'fr-FR')}
                            </span>
                          </button>
                          {translatePickerFor === String(m.id) && (
                            <div className="max-h-44 overflow-y-auto border-t border-zinc-200 dark:border-zinc-800 pt-1 pl-2">
                              {TRANSLATION_LANGUAGES.map((lg) => (
                                <button
                                  key={lg.code}
                                  type="button"
                                  onClick={() => handleTranslateMessage(m, lg.code)}
                                  className="w-full text-left px-3 py-1 rounded-lg text-[10px] text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-zinc-800/60 transition-colors"
                                >
                                  {lg.label}
                                </button>
                              ))}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => handleTogglePin(m)}
                            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] vibe-chat-menu-item transition-colors text-left"
                          >
                            {pinnedMessages.some((p: any) => String(p.id) === String(m.id))? (
                              <><PinOff className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Désépingler</>
                            ): (
                              <><Pin className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" /> Épingler</>
                            )}
                          </button>

                          {isMe &&!String(m.id).startsWith('temp') && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(m)}
                              className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] text-red-500 hover:bg-red-500/10 transition-colors text-left"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Supprimer pour tout le monde
                            </button>
                          )}

                          {!String(m.id).startsWith('temp') && (
                            <button
                              type="button"
                              onClick={() => handleHideMessage(m)}
                              className="w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] text-red-500 hover:bg-red-500/10 transition-colors text-left"
                            >
                              <X className="w-3.5 h-3.5" /> Supprimer pour moi
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {/* Réactions affichées sous la bulle */}
                    {Array.isArray((m as any).reactions) && (m as any).reactions.length > 0 && (
                      <div className="flex gap-1 mt-1">
                        {(m as any).reactions.map((r: { emoji: string; count: number; mine: boolean }) => {
                          const Icon = REACTION_EMOJI_ICONS[r.emoji];
                          return (
                            <motion.button
                              whileTap={animationsEnabled? { scale: 0.8 }: undefined}
                              transition={{ type: 'spring', stiffness: 500, damping: 20 }}
                              key={r.emoji}
                              onClick={() => handleToggleReaction(m, r.emoji)}
                              className={`vibe-chat-reaction-chip px-1.5 py-0.5 rounded-full text-[10px] border transition-colors ${animationsEnabled? 'animate-reactionPop': ''} ${
                                r.mine? 'bg-zinc-500/20 border-zinc-400 text-zinc-600 dark:text-zinc-200': ''
                              }`}
                            >
                              <span className="inline-flex items-center gap-1">
                                {Icon ? (
                                  <Icon aria-hidden="true" className="size-3" />
                                ) : (
                                  r.emoji
                                )}
                                {r.count}
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    )}

                    {/* Traduction mAI sous la bulle originale */}
                    {translations[m.id] && (
                      <div className="max-w-[85%] sm:max-w-[75%] mt-1 pl-2 border-l-2 border-zinc-300 dark:border-zinc-700">
                        <p className="text-[11px] italic text-zinc-500 dark:text-zinc-400 leading-relaxed break-words">
                          {translations[m.id]}
                        </p>
                        <p className="text-[9px] text-zinc-400 dark:text-zinc-600 mt-0.5">
                          Traduit avec mAI
                        </p>
                      </div>
                    )}
                    {translatingIds.has(String(m.id)) && (
                      <p className="text-[10px] text-zinc-500 mt-1 flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Traduction…
                      </p>
                    )}
                    {/* Badge envoi programmé */}
                    {(m as any).status === 'scheduled' && (
                      <span className="mt-1 inline-flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Clock className="w-2.5 h-2.5" />
                        Envoi prévu{(m as any).send_at? ` le ${formatTime((m as any).send_at)}`: ''}
                      </span>
                    )}

                    <div className="flex items-center gap-1.5 mt-1 text-[10px] text-zinc-500 px-1 font-mono">
                      <span>{formatTime(m.created_at)}</span>
                      {m.is_edited && (
                        <span className="text-[9px] text-zinc-400 italic" title={m.edited_at? `Modifié à ${formatTime(m.edited_at)}`: 'Modifié'}>
                          (modifié)
                        </span>
                      )}
                      {isMe && (
                        (m.is_read || (m as any).read_at)? (
                          <span title="Vu" className="inline-flex items-center gap-0.5 text-zinc-400 font-medium">
                            <Eye className="w-3 h-3" />
                            <span className="text-[9px]">Vu</span>
                          </span>
                        ): (
                          <span title="Envoyé" className="inline-flex items-center gap-0.5 text-zinc-400">
                            <Check className="w-3 h-3" />
                            <span className="text-[9px]">Envoyé</span>
                          </span>
                        )
                      )}
                    </div>
                  </div>
                  </React.Fragment>
                );
              })}
              <div ref={messagesEndRef} />

              {/* Bouton flottant « ↓ N non lus» */}
              {showJumpToUnread && firstUnreadId && (
                <button
                  onClick={() => {
                    scrollToMessage(firstUnreadId);
                    setTimeout(() => setShowJumpToUnread(false), 3000);
                  }}
                  className="sticky bottom-3 ml-auto flex items-center gap-1 px-3 py-1.5 rounded-full bg-zinc-900 text-white text-[11px] font-bold shadow-xl hover:bg-zinc-800 transition-colors w-fit"
                >
                  ↓ Non lus
                </button>
              )}
            </div>
    </>
  );
}
