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


export function MessagesRightModals(props: any) {
  const {
    activeConv,
    activeGroupInfo,
    activePartner,
    chatBackgroundTheme,
    conversations,
    forwardingMessage,
    groupAvatarInputRef,
    groupAvatarUploading,
    groupId,
    groupInfoOpen,
    groupIsAdmin,
    groupMembers,
    groupNameDraft,
    groupSaving,
    handleDeleteGroup,
    handleForwardTo,
    handleGroupAvatarSelected,
    handleRemoveMember,
    handleRenameConversation,
    handleReportConversation,
    handleSaveGroupName,
    handleTransferAdmin,
    infoModalMessage,
    isGroupConv,
    isModerating,
    messageBubbleShape,
    messageBubbleTheme,
    renameModalOpen,
    reportModalOpen,
    setChatBackgroundTheme,
    setForwardingMessage,
    setGroupInfoOpen,
    setGroupNameDraft,
    setInfoModalMessage,
    setMessageBubbleShape,
    setMessageBubbleTheme,
    setRenameModalOpen,
    setReportModalOpen,
    setThemeModalOpen,
    themeModalOpen,
    user,
  } = props;
  return (
    <>
            {/* Modale de renommage de conversation */}
            <RenameConversationModal
              open={renameModalOpen}
              initialValue={activeConv?.custom_name || ''}
              fallbackName={activePartner?.display_name || activePartner?.username}
              busy={isModerating}
              onClose={() => setRenameModalOpen(false)}
              onSave={handleRenameConversation}
            />

            {/* Modale de signalement */}
            <ReportConversationModal
              open={reportModalOpen}
              username={activePartner?.username}
              busy={isModerating}
              onClose={() => setReportModalOpen(false)}
              onSubmit={handleReportConversation}
            />

            {/* Modale d'informations et de gestion du groupe */}
            {groupInfoOpen && isGroupConv && groupId && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
                onClick={() => setGroupInfoOpen(false)}
              >
                <div
                  className="w-full max-w-sm vibe-chat-modal-content rounded-3xl p-5 space-y-4 animate-scaleUp text-zinc-900 dark:text-white"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4" />
                      <h3 className="text-sm font-bold">Infos du groupe</h3>
                    </div>
                    <button type="button" onClick={() => setGroupInfoOpen(false)} className="vibe-chat-icon-btn p-1">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Photo du groupe */}
                  <div className="flex flex-col items-center gap-2">
                    <ProfileAvatar
                      src={(activeGroupInfo as any)?.group_avatar_url || activeConv?.partner_avatar_url}
                      alt={activeConv?.partner_username || 'Groupe'}
                      fallbackName={activeConv?.partner_display_name || activeConv?.partner_username || 'Groupe'}
                      size="lg"
                    />
                    <input
                      type="file"
                      ref={groupAvatarInputRef}
                      onChange={handleGroupAvatarSelected}
                      accept="image/*"
                      className="hidden"
                    />
                    {groupIsAdmin && (
                      <button
                        type="button"
                        onClick={() => groupAvatarInputRef.current?.click()}
                        disabled={groupAvatarUploading}
                        className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 hover:underline disabled:opacity-40 flex items-center gap-1"
                      >
                        {groupAvatarUploading? <Loader2 className="w-3 h-3 animate-spin" />: <ImageIcon className="w-3 h-3" />}
                        {groupAvatarUploading? 'Envoi…': 'Changer la photo'}
                      </button>
                    )}
                  </div>

                  {/* Nom du groupe */}
                  {groupIsAdmin? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={groupNameDraft}
                        onChange={(e) => setGroupNameDraft(e.target.value)}
                        maxLength={100}
                        placeholder="Nom du groupe"
                        className="flex-1 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-zinc-500"
                      />
                      <button
                        type="button"
                        onClick={handleSaveGroupName}
                        disabled={groupSaving ||!groupNameDraft.trim()}
                        className="px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-black text-[11px] font-bold disabled:opacity-40 flex items-center gap-1"
                      >
                        {groupSaving? <Loader2 className="w-3 h-3 animate-spin" />: <Check className="w-3 h-3" />}
                        Enregistrer
                      </button>
                    </div>
                  ): (
                    <p className="text-center text-sm font-bold">{activeConv?.partner_display_name || activeConv?.partner_username || 'Groupe'}</p>
                  )}

                  {/* Membres + rôles + administration */}
                  <div className="space-y-1">
                    <p className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 px-1">
                      Membres ({groupMembers.length})
                    </p>
                    <div className="max-h-44 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800">
                      {groupMembers.map((mm: any) => (
                        <div key={mm.user_id} className="flex items-center gap-2 px-3 py-2 text-[11px]">
                          <ProfileAvatar src={mm.avatar_url} alt={mm.username} fallbackName={mm.username} size="xs" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold">@{mm.username}</p>
                            {mm.display_name && <p className="truncate text-[10px] text-zinc-500">{mm.display_name}</p>}
                          </div>
                          {mm.role === 'admin' && <span className="text-[9px] font-bold text-zinc-400 shrink-0">admin</span>}
                          {groupIsAdmin && String(mm.user_id)!== String(user?.id) && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTransferAdmin(mm.user_id)}
                                className="text-zinc-600 dark:text-zinc-400 hover:underline text-[10px] font-semibold"
                                title="Transférer le rôle d'administrateur"
                              >
                                Transférer
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(String(mm.user_id))}
                                className="text-red-500 hover:text-red-400"
                                title="Exclure du groupe"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Actions quitter / supprimer */}
                  <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-1">
                    {groupIsAdmin? (
                      <button
                        type="button"
                        onClick={handleDeleteGroup}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-[11px] text-red-500 hover:bg-red-500/10 transition-colors font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Supprimer le groupe
                      </button>
                    ): (
                      <button
                        type="button"
                        onClick={() => {
                          setGroupInfoOpen(false);
                          if (user?.id) handleRemoveMember(String(user.id));
                        }}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-[11px] text-red-500 hover:bg-red-500/10 transition-colors font-semibold"
                      >
                        <X className="w-3.5 h-3.5" /> Quitter le groupe
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Modale de transfert */}
            {forwardingMessage && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn" onClick={() => setForwardingMessage(null)}>
                <div className="w-full max-w-sm vibe-chat-modal-content rounded-3xl p-4 space-y-3 animate-scaleUp text-zinc-900 dark:text-white" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Transférer le message</h3>
                    <button onClick={() => setForwardingMessage(null)} className="vibe-chat-icon-btn p-1">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 p-2 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 truncate">
                    {forwardingMessage.content.slice(0, 120)}
                  </p>
                  <div className="max-h-64 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800">
                    {conversations.length === 0 && (
                      <p className="p-4 text-center text-xs text-zinc-500">Aucune conversation disponible.</p>
                    )}
                    {conversations.map((conv: any) => (
                      <button
                        key={conv.partner_id}
                        onClick={() => handleForwardTo(conv)}
                        className="vibe-chat-menu-item w-full p-3 flex items-center gap-3 transition-colors text-left"
                      >
                        <ProfileAvatar
                          src={conv.partner_avatar_url}
                          alt={conv.partner_username}
                          fallbackName={conv.partner_username}
                          size="sm"
                          className="border border-zinc-200 dark:border-zinc-800 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-zinc-900 dark:text-white truncate">{conv.partner_display_name || conv.partner_username}</p>
                          <p className="text-[10px] text-zinc-500 font-mono">@{conv.partner_username}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Modale d'informations sur le message */}
            <MessageInfoModal message={infoModalMessage} onClose={() => setInfoModalMessage(null)} />

            {/* Modale de personnalisation du thème de discussion */}
            {themeModalOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
                onClick={() => setThemeModalOpen(false)}
              >
                <div
                  className="w-full max-w-md vibe-chat-modal-content rounded-3xl p-5 space-y-4 animate-scaleUp text-zinc-900 dark:text-white max-h-[90vh] overflow-y-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-zinc-900 dark:text-white" />
                      <h3 className="text-sm font-bold">Personnaliser la discussion</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setThemeModalOpen(false)}
                      className="vibe-chat-icon-btn p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Section 1: Couleur ou Dégradé des bulles envoyées */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                      <span>Bulle des messages envoyés</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.values(MESSAGE_BUBBLE_THEMES).map((themeOpt) => {
                        const isSelected = messageBubbleTheme === themeOpt.id;
                        return (
                          <button
                            key={themeOpt.id}
                            type="button"
                            onClick={() => setMessageBubbleTheme(themeOpt.id)}
                            className={`vibe-chat-modal-card p-2.5 text-left flex items-center gap-2.5 transition-all ${
                              isSelected? 'selected shadow-md': ''
                            }`}
                          >
                            <span
                              className="w-6 h-6 rounded-full shrink-0 border border-black/10 dark:border-white/20 shadow-inner"
                              style={{ background: themeOpt.gradient, border: themeOpt.border }}
                            />
                            <span className="text-[11px] font-semibold truncate text-zinc-800 dark:text-zinc-200">
                              {themeOpt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section 2: Fond de la zone de messages */}
                  <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-900">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Fond de la discussion</label>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.values(CHAT_BACKGROUND_THEMES).map((bgOpt) => {
                        const isSelected = chatBackgroundTheme === bgOpt.id;
                        return (
                          <button
                            key={bgOpt.id}
                            type="button"
                            onClick={() => setChatBackgroundTheme(bgOpt.id)}
                            className={`vibe-chat-modal-card p-2.5 text-left flex items-center gap-2.5 transition-all ${
                              isSelected? 'selected shadow-md': ''
                            }`}
                          >
                            <span
                              className={`w-6 h-6 rounded-full shrink-0 border border-black/10 dark:border-white/20 ${bgOpt.previewBg}`}
                              style={{ background: bgOpt.style || undefined }}
                            />
                            <span className="text-[11px] font-semibold truncate text-zinc-800 dark:text-zinc-200">
                              {bgOpt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section 3: Forme de la bulle */}
                  <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-900">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">Forme de la bulle</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(Object.keys(MESSAGE_BUBBLE_SHAPES) as MessageBubbleShape[]).map((shapeKey) => {
                        const isSelected = messageBubbleShape === shapeKey;
                        const s = MESSAGE_BUBBLE_SHAPES[shapeKey];
                        return (
                          <button
                            key={shapeKey}
                            type="button"
                            onClick={() => setMessageBubbleShape(shapeKey)}
                          className={`vibe-chat-modal-card py-2 px-2 text-center text-[11px] font-semibold transition-all ${
                            isSelected? 'selected font-bold shadow': ''
                          }`}
                          >
                            {s.label.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setThemeModalOpen(false)}
                      className="vibe-chat-send-btn py-2 px-5 text-xs font-bold transition-colors shadow"
                    >
                      Terminer
                    </button>
                  </div>
                </div>
              </div>
            )}
    </>
  );
}

export function MessagesGlobalModals(props: any) {
  const {
    addMembersOpen,
    addMembersSelected,
    existingGroupMemberIds,
    groupModalOpen,
    groupName,
    handleAddMembers,
    handleCreateGroup,
    isCreatingGroup,
    setAddMembersOpen,
    setAddMembersSelected,
    setGroupModalOpen,
    setGroupName,
    setGroupSelected,
    groupSelected,
  } = props;
  return (
    <>
      {/* Modale: créer un groupe */}
      <CreateGroupModal
        open={groupModalOpen}
        name={groupName}
        onNameChange={setGroupName}
        selected={groupSelected}
        onToggleUser={(u: any) =>
          setGroupSelected((prev: any[]) =>
            prev.some((s: any) => String(s.id) === String(u.id))
? prev.filter((s: any) => String(s.id)!== String(u.id))
: [...prev, u]
          )
        }
        busy={isCreatingGroup}
        onClose={() => setGroupModalOpen(false)}
        onCreate={handleCreateGroup}
      />

      {/* Modale: ajouter des membres au groupe (admin) */}
      <AddMembersModal
        open={addMembersOpen}
        selected={addMembersSelected}
        onToggleUser={(u: any) =>
          setAddMembersSelected((prev: any[]) =>
            prev.some((s: any) => String(s.id) === String(u.id))
? prev.filter((s: any) => String(s.id)!== String(u.id))
: [...prev, u]
          )
        }
        existingMemberIds={existingGroupMemberIds}
        busy={isCreatingGroup}
        onClose={() => setAddMembersOpen(false)}
        onAdd={handleAddMembers}
      />
    </>
  );
}
