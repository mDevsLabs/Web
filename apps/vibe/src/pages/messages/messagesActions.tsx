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


export interface AttachedMedia {
  url: string;
  type: "image" | "video" | "document";
  size: number;
  fileName?: string;
}

export function createMessagesHandlers(ctx: any) {
  const {
    mediaBytesLimit,
    mediaLimitLabel,
    activePartnerId,
    setActivePartnerId,
    activePartner,
    setActivePartner,
    messages,
    setMessages,
    messageInput,
    setMessageInput,
    messagePlain,
    setMessagePlain,
    attachedMediaList,
    setAttachedMediaList,
    setIsUploading,
    isSending,
    setIsSending,
    setJustSent,
    setErrorMessage,
    setPlusMenuOpen,
    editingMessage,
    setEditingMessage,
    setActionMenuFor,
    replyTo,
    setReplyTo,
    forwardingMessage,
    setForwardingMessage,
    isGeneratingSuggestion,
    setIsGeneratingSuggestion,
    setCustomPresetOpen,
    setConvMenuOpen,
    setGroupInfoOpen,
    groupNameDraft,
    groupSaving,
    setGroupSaving,
    setGroupAvatarUploading,
    mentionQuery,
    setMentionQuery,
    toolQuery,
    setToolQuery,
    setBookPickerOpen,
    bookPickerQuery,
    setBookPickerQuery,
    bookPickerPosts,
    setBookPickerPosts,
    setBookPickerLoading,
    attachedPost,
    setAttachedPost,
    setShowSchedule,
    scheduledAt,
    setScheduledAt,
    setActiveGroupInfo,
    activeConv,
    isGroupConv,
    groupId,
    isBookConv,
    bookId,
    setDmDraftKeys,
    activePartnerBlocked,
    messagesEndRef,
    fileInputRef,
    richInputRef,
    lastTypingSentRef,
    fetchConversations,
    fetchMessages,
    groupMembers,
    groupSelected,
    isCreatingGroup,
    setIsCreatingGroup,
    groupName,
    setGroupModalOpen,
    setGroupName,
    setGroupSelected,
    addMembersSelected,
    setAddMembersOpen,
    setAddMembersSelected,
    confirm,
    confirmInput,
    isModerating,
    setIsModerating,
    setRenameModalOpen,
    setReportModalOpen,
    setPinnedMessages,
    pinnedMessages,
    translations,
    setTranslations,
    translateLang,
    setTranslateLang,
    setTranslatingIds,
    setTranslatePickerFor,
    dmDraftKey,
    playMotion,
    user,
    isListening,
    stopListening,
    resetTranscript,
  } = ctx;

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const currentBytes = attachedMediaList.reduce((acc: number, m: AttachedMedia) => acc + m.size, 0);
    const newBytes = files.reduce((acc, f) => acc + f.size, 0);

    if (currentBytes + newBytes > mediaBytesLimit) {
      setErrorMessage(`La taille totale des médias dépasse la limite de ${mediaLimitLabel} (sélection: ${((currentBytes + newBytes) / (1024 * 1024)).toFixed(1)} Mo).`);
      return;
    }

    for (const f of files) {
      if (
!f.type.startsWith('image/') &&
!f.type.startsWith('video/') &&
!f.type.startsWith('application/') &&
        f.type!== 'text/plain'
      ) {
        setErrorMessage(`Type de fichier non pris en charge: ${f.name}`);
        return;
      }
    }

    setIsUploading(true);
    setErrorMessage(null);

    try {
      for (const file of files) {
        const res = await ApiService.uploadFile(file);
        if (res.url) {
          const type: 'image' | 'video' | 'document' = file.type.startsWith('video/')
? 'video'
: file.type.startsWith('image/')
? 'image'
: 'document';
          setAttachedMediaList((prev: AttachedMedia[]) => [...prev, { url: res.url, type, size: file.size, fileName: file.name }]);
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors de l’envoi des fichiers.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  /** Heartbeat « en train d'écrire»: throttlé à 2,5 s pendant la saisie. */
  const notifyTyping = () => {
    if (!activePartnerId || activePartnerBlocked) return;
    // L'indicateur de frappe n'existe qu'en 1-à-1 (partner_id numérique)
    if (isGroupConv) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      ApiService.sendTyping(activePartnerId, true).catch(() => {});
    }
  };

  /** Callback du composeur riche: mémorise le HTML + le texte brut. */
  const handleRichInputChange = (html: string, text: string) => {
    setMessageInput(html);
    setMessagePlain(text);
    // Autocomplétion @mention dans les groupes (dernier mot commençant par @)
    if (isGroupConv) {
      const mq = /@([a-zA-Z0-9_]{0,30})$/.exec(text);
      setMentionQuery(mq? mq[1]: null);
    } else if (mentionQuery!== null) {
      setMentionQuery(null);
    }
    // Commande « /» dans une conversation de Livre (joindre une publication)
    if (isBookConv) {
      const tq = /(?:^|\s)\/([a-zA-Z0-9_]{0,30})$/.exec(text);
      setToolQuery(tq? tq[1]: null);
    } else if (toolQuery!== null) {
      setToolQuery(null);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();

    // Mode modification de message existant
    if (editingMessage) {
      const msgId = editingMessage.id;
      const newHtml = sanitizeRichHtml(messageInput).trim();
      const newText = messagePlain.trim();
      const originalText = htmlToPlainText(editingMessage.content).trim();
      if (!newText || newText === originalText) {
        setEditingMessage(null);
        richInputRef.current?.clear();
        return;
      }
      setIsSending(true);
      setErrorMessage(null);
      // Mise à jour optimiste
      setMessages((prev: DirectMessage[]) =>
        prev.map((m: DirectMessage) =>
          m.id === msgId? {...m, content: newHtml, is_edited: true, edited_at: new Date().toISOString() }: m
        )
      );
      setEditingMessage(null);
      richInputRef.current?.clear();
      try {
        await ApiService.editMessage(String(msgId), newHtml);
        if (activePartnerId) {
          fetchMessages(activePartnerId);
        }
        fetchConversations();
      } catch (err: any) {
        setErrorMessage(err.message || 'Impossible de modifier le message.');
        if (activePartnerId) fetchMessages(activePartnerId);
      } finally {
        setIsSending(false);
      }
      return;
    }

    const safeHtml = sanitizeRichHtml(messageInput);
    const mediaUrls = attachedMediaList.map((m: AttachedMedia) => m.url).join(' ');
    const textToSend = mediaUrls
? `${safeHtml.trim()}${safeHtml.trim()? '<br>': ''}${mediaUrls}`.trim()
: safeHtml.trim();

    if (!messagePlain.trim() ||!activePartnerId || isSending || activePartnerBlocked) return;

    // Conversations de groupe: envoi via conversation_id "group:<uuid>"
    if (isGroupConv && groupId) {
      setIsSending(true);
      setErrorMessage(null);
      try {
        await ApiService.sendMessage(
          undefined as unknown as number,
          textToSend,
          replyTo &&!String(replyTo.id).startsWith('temp')? String(replyTo.id): undefined,
          undefined,
          `group:${groupId}`,
          undefined,
          attachedPost?.id
        );
        setReplyTo(null);
        setAttachedMediaList([]);
        setAttachedPost(null);
        richInputRef.current?.clear();
        haptics.success();
        fetchMessages(activePartnerId);
        fetchConversations();
      } catch (err: any) {
        setErrorMessage(err.message || 'Impossible d\'envoyer le message au groupe.');
      } finally {
        setIsSending(false);
      }
      return;
    }

    // Cesse l'indicateur de frappe dès l'envoi
    lastTypingSentRef.current = 0;
    ApiService.sendTyping(activePartnerId, false).catch(() => {});

    if (isListening) {
      stopListening();
      resetTranscript();
    }

    const tempId = Date.now().toString();
    const optimisticMsg: DirectMessage = {
      id: tempId,
      conversation_id: 'temp',
      sender_id: user? String(user.id): 'me',
      sender_username: user?.username || 'me',
      recipient_id: String(activePartnerId),
      content: textToSend,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    // Envoi programmé: la date doit être future
    let sendAtIso: string | undefined;
    if (scheduledAt) {
      const ts = Date.parse(scheduledAt);
      if (Number.isNaN(ts) || ts <= Date.now()) {
        setErrorMessage("La date d'envoi programmé doit être dans le futur.");
        setMessages((prev: DirectMessage[]) => prev.filter((m: DirectMessage) => m.id !== tempId));
        setIsSending(false);
        return;
      }
      sendAtIso = new Date(ts).toISOString();
    }

    setMessages((prev: DirectMessage[]) => [...prev, optimisticMsg]);
    richInputRef.current?.clear();
    setAttachedMediaList([]);
    setIsSending(true);
    setErrorMessage(null);

    try {
      await ApiService.sendMessage(activePartnerId, textToSend, replyTo &&!String(replyTo.id).startsWith('temp')? String(replyTo.id): undefined, sendAtIso);
      setReplyTo(null);
      // Brouillon consommé + programmation réinitialisée
      try {
        localStorage.removeItem(dmDraftKey(activePartnerId));
        setDmDraftKeys((prev: string[]) => prev.filter((k: string) => k !== dmDraftKey(activePartnerId)));
      } catch {}
      setScheduledAt('');
      setShowSchedule(false);
      haptics.success();
      playMotion('success');
      setJustSent(true);
      setTimeout(() => setJustSent(false), 1200);
      fetchMessages(activePartnerId);
      fetchConversations();
    } catch (err: any) {
      haptics.error();
      playMotion('error');
      setErrorMessage(err.message || 'Impossible d’envoyer le message.');
      setMessages((prev: DirectMessage[]) => prev.filter((m: DirectMessage) => m.id !== tempId));
    } finally {
      setIsSending(false);
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleToggleReaction = async (m: DirectMessage, emoji: string) => {
    if (String(m.id).startsWith('temp')) return;
    setActionMenuFor(null);
    // Mise à jour optimiste
    setMessages((prev: DirectMessage[]) => prev.map((msg: DirectMessage) => {
      if (msg.id!== m.id) return msg;
      const reactions: { emoji: string; count: number; mine: boolean }[] = [...((msg as any).reactions || [])];
      const g = reactions.find((r) => r.emoji === emoji);
      if (g) {
        if (g.mine) {
          g.count -= 1;
          g.mine = false;
          if (g.count <= 0) g.count = 0;
          playMotion('unlike');
        } else {
          g.count += 1;
          g.mine = true;
          playMotion('like');
        }
      } else {
        reactions.push({ emoji, count: 1, mine: true });
        playMotion('like');
      }
      return {...msg, reactions: reactions.filter((r) => r.count > 0) } as any;
    }));
    try {
      await ApiService.reactToMessage(String(m.id), emoji);
    } catch {
      fetchMessages(activePartnerId!); // resynchro en cas d'échec
    }
  };

  const handleCopyMessage = async (m: DirectMessage) => {
    setActionMenuFor(null);
    try {
      await navigator.clipboard.writeText(htmlToPlainText(m.content));
      haptics.success();
      NotificationService.showInAppToast('Copié', 'Message copié dans le presse-papiers.', 'success');
    } catch {
      haptics.error();
      NotificationService.showInAppToast('Erreur', 'Impossible de copier le message.', 'error');
    }
  };

  const handleForwardTo = async (conv: DMConversation) => {
    if (!forwardingMessage) return;
    try {
      await ApiService.sendMessage(
        conv.is_group? (undefined as unknown as number): conv.partner_id,
        forwardingMessage.content,
        undefined,
        undefined,
        conv.is_group? conv.partner_id: undefined,
        { message_id: String(forwardingMessage.id) }
      );
      setForwardingMessage(null);
      NotificationService.showInAppToast('Transféré', 'Le message a été transféré.', 'success');
    } catch (err: any) {
      NotificationService.showInAppToast('Erreur', err.message || 'Erreur lors du transfert.', 'error');
    }
  };

  // ── Gestion du groupe: photo, nom, administration, suppression ──
  const handleGroupAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file ||!groupId) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Choisissez un fichier image pour la photo du groupe.');
      return;
    }
    setGroupAvatarUploading(true);
    try {
      const up = await ApiService.uploadFile(file);
      if (up?.url) {
        await ApiService.updateGroup(groupId, { avatar_url: up.url });
        haptics.success();
        fetchConversations();
        const res = await ApiService.getGroup(groupId);
        if (res?.group) setActiveGroupInfo(res.group);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Impossible de changer la photo du groupe.');
    } finally {
      setGroupAvatarUploading(false);
    }
  };

  const handleSaveGroupName = async () => {
    if (!groupId ||!groupNameDraft.trim() || groupSaving) return;
    setGroupSaving(true);
    try {
      await ApiService.updateGroup(groupId, { name: groupNameDraft.trim() });
      haptics.success();
      fetchConversations();
      setGroupInfoOpen(false);
    } catch (err: any) {
      setErrorMessage(err.message || 'Impossible de renommer le groupe.');
    } finally {
      setGroupSaving(false);
    }
  };

  const handleTransferAdmin = async (targetUserId: string | number) => {
    if (!groupId) return;
    const target = groupMembers.find((mm: any) => String(mm.user_id) === String(targetUserId));
    const ok = await confirm({
      title: 'Nommer ce membre administrateur?',
      message: `@${target?.username || 'ce membre'} deviendra administrateur du groupe. Vous deviendrez simple membre.`,
      confirmLabel: 'Nommer admin',
    });
    if (!ok) return;
    try {
      await ApiService.transferGroupAdmin(groupId, targetUserId);
      haptics.success();
      const res = await ApiService.getGroup(groupId);
      if (res?.group) setActiveGroupInfo(res.group);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || 'Transfert impossible.');
    }
  };

  const handleDeleteGroup = async () => {
    if (!groupId) return;
    const ok = await confirm({
      title: 'Supprimer ce groupe?',
      message: 'Le groupe et tous ses messages seront définitivement supprimés. Cette action est irréversible.',
      confirmLabel: 'Supprimer',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await ApiService.deleteGroup(groupId);
      setGroupInfoOpen(false);
      setConvMenuOpen(false);
      setActivePartnerId(null);
      setActivePartner(null);
      setMessages([]);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || 'Suppression du groupe impossible.');
    }
  };

  // ── Mentions @: autocomplétion (membres du groupe) ──
  const mentionSuggestions = isGroupConv && mentionQuery!== null
? (activeConv?.members || [])
.filter((mm: any) => String(mm.user_id) !== String(user?.id))
.filter((mm: any) => mentionQuery === '' || mm.username.toLowerCase().startsWith(mentionQuery.toLowerCase()))
.slice(0, 6)
: [];

  const handleInsertMention = (username: string) => {
    try {
      // Supprime la requête tapée (« @xxx») puis insère la mention complète
      for (let i = 0; i < (mentionQuery?.length || 0) + 1; i++) {
        document.execCommand('delete', false);
      }
    } catch {}
    richInputRef.current?.insertText(`@${username} `);
    setMentionQuery(null);
  };

  // ── Livre: commande « /» → sélecteur des publications du Livre ──
  const openBookPostPicker = () => {
    try {
      // Supprime la requête tapée (« /xxx») comme pour les mentions
      for (let i = 0; i < (toolQuery?.length || 0) + 1; i++) {
        document.execCommand('delete', false);
      }
    } catch {}
    setToolQuery(null);
    setBookPickerOpen(true);
    setBookPickerQuery('');
    if (bookId) {
      setBookPickerLoading(true);
      ApiService.getBookPosts(bookId)
.then((res) => setBookPickerPosts(res.posts || []))
.catch(() => setBookPickerPosts([]))
.finally(() => setBookPickerLoading(false));
    }
  };

  // Publications du Livre filtrées (recherche locale par auteur / extrait), max 20
  const filteredBookPickerPosts = (() => {
    const q = bookPickerQuery.trim().toLowerCase();
    const list = q
? bookPickerPosts.filter((p: VibeBookPost) => {
          const plain = htmlToPlainText(p.content || '').toLowerCase();
          return plain.includes(q) || String(p.username || '').toLowerCase().includes(q);
        })
: bookPickerPosts;
    return list.slice(0, 20);
  })();

  const PRESET_OPTIONS: { key: 'shorten' | 'extend' | 'tone' | 'improve' | 'custom'; label: string; icon: React.ReactNode }[] = [
    { key: 'shorten', label: 'Réduire', icon: <Scissors className="w-3.5 h-3.5" /> },
    { key: 'extend', label: 'Allonger', icon: <Expand className="w-3.5 h-3.5" /> },
    { key: 'tone', label: 'Changer le ton', icon: <Drama className="w-3.5 h-3.5" /> },
    { key: 'improve', label: 'Améliorer', icon: <Wand2 className="w-3.5 h-3.5" /> },
    { key: 'custom', label: 'Personnalisé…', icon: <PenLine className="w-3.5 h-3.5" /> },
  ];

  const handleGenerateSuggestion = async (
    preset: 'improve' | 'shorten' | 'extend' | 'tone' | 'custom' = 'improve',
    customPrompt?: string
  ) => {
    if (!activePartnerId || isGeneratingSuggestion) return;
    if (!messagePlain.trim()) {
      setErrorMessage("Veuillez d'abord écrire un texte dans la bulle de message pour que mAI puisse l'améliorer.");
      return;
    }
    if (preset === 'custom' &&!customPrompt?.trim()) {
      setCustomPresetOpen(true);
      setPlusMenuOpen(false);
      return;
    }
    setIsGeneratingSuggestion(true);
    setErrorMessage(null);
    setCustomPresetOpen(false);
    try {
      const res = await ApiService.generateDMReply(activePartnerId, messagePlain.trim(), preset, customPrompt?.trim() || undefined);
      if (res?.suggestion) {
        const clean = res.suggestion
.replace(/User Safety:\s*safe\.?/gi, '')
.replace(/^User Safety:[^\n]*\n*/gi, '')
.trim();
        if (clean) {
          setMessageInput(clean);
          richInputRef.current?.setHTML(clean);
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'mAI n’a pas pu améliorer le message.');
    } finally {
      setIsGeneratingSuggestion(false);
    }
  };


  // ── Conversations de groupe (migration 019) ──
  const handleCreateGroup = async () => {
    if (groupSelected.length === 0 || isCreatingGroup) return;
    setIsCreatingGroup(true);
    setErrorMessage(null);
    try {
      const res = await ApiService.createGroup(groupName.trim() || 'Nouveau groupe', groupSelected.map((u: any) => u.id));
      setGroupModalOpen(false);
      setGroupName('');
      setGroupSelected([]);
      haptics.success();
      await fetchConversations();
      setActivePartnerId(`group:${res.conversation_id}`);
      setActivePartner({ id: `group:${res.conversation_id}`, username: res.name });
      fetchMessages(`group:${res.conversation_id}`);
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors de la création du groupe.');
    } finally {
      setIsCreatingGroup(false);
    }
  };

  const handleAddMembers = async () => {
    if (!groupId || addMembersSelected.length === 0) return;
    setIsCreatingGroup(true);
    try {
      await ApiService.addGroupMembers(groupId, addMembersSelected.map((u: any) => u.id));
      setAddMembersOpen(false);
      setAddMembersSelected([]);
      haptics.success();
      fetchConversations();
      if (activePartnerId) fetchMessages(activePartnerId);
      if (groupId) {
        ApiService.getGroup(groupId).then((res) => res?.group && setActiveGroupInfo(res.group)).catch(() => {});
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors de l'ajout des membres.");
    } finally {
      setIsCreatingGroup(false);
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!groupId) return;
    const ok = await confirm({
      title: 'Retirer ce membre?',
      message: "Cette personne n'aura plus accès à la conversation de groupe.",
      confirmLabel: 'Retirer',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await ApiService.removeGroupMember(groupId, memberUserId);
      haptics.light();
      fetchConversations();
      if (activePartnerId) fetchMessages(activePartnerId);
      if (groupId) {
        ApiService.getGroup(groupId).then((res) => res?.group && setActiveGroupInfo(res.group)).catch(() => {});
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors du retrait du membre.');
    }
  };

  const handleToolbarCommand = (cmd: 'bold' | 'italic' | 'underline' | 'strikeThrough') => {
    richInputRef.current?.execCommand(cmd);
  };

  const handleInsertLink = async () => {
    const url = await confirmInput({
      title: 'Insérer un lien',
      message: 'Saisissez l’URL à insérer dans le message.',
      confirmLabel: 'Insérer',
      input: { type: 'url', placeholder: 'https://…', maxLength: 500 },
    });
    if (url) richInputRef.current?.insertLink(url);
  };

  const handleRenameConversation = async (value: string) => {
    if (!activePartnerId || isModerating) return;
    setIsModerating(true);
    try {
      await ApiService.renameConversation(activePartnerId, value);
      setRenameModalOpen(false);
      setConvMenuOpen(false);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors du renommage.');
    } finally {
      setIsModerating(false);
    }
  };

  const handleReportConversation = async (reason: string) => {
    if (!activePartnerId || isModerating) return;
    setIsModerating(true);
    try {
      await ApiService.reportConversation(activePartnerId, reason);
      setReportModalOpen(false);
      setConvMenuOpen(false);
      setErrorMessage(null);
      NotificationService.showInAppToast('Signalement transmis', 'Merci de nous aider à garder Vibe sûr.', 'success');
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors du signalement.');
    } finally {
      setIsModerating(false);
    }
  };

  const handleBlockPartner = async () => {
    if (!activePartnerId || isModerating) return;
    setIsModerating(true);
    try {
      if (activePartnerBlocked) {
        await ApiService.unblockUser(activePartnerId);
      } else {
        const ok = await confirm({
          title: `Bloquer @${activePartner?.username}?`,
          message: 'Cette personne ne pourra plus vous envoyer de messages.',
          confirmLabel: 'Bloquer',
          tone: 'danger',
        });
        if (!ok) {
          setIsModerating(false);
          return;
        }
        await ApiService.blockUser(activePartnerId);
      }
      setConvMenuOpen(false);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors du blocage.');
    } finally {
      setIsModerating(false);
    }
  };

  const handleDeleteConversation = async () => {
    if (!activePartnerId || isModerating) return;
    const ok = await confirm({
      title: 'Supprimer la conversation?',
      message: 'Cette conversation et tous ses messages seront supprimés définitivement.',
      confirmLabel: 'Supprimer',
      tone: 'danger',
    });
    if (!ok) return;
    setIsModerating(true);
    try {
      await ApiService.deleteConversation(activePartnerId);
      setActivePartnerId(null);
      setActivePartner(null);
      setMessages([]);
      setConvMenuOpen(false);
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err.message || 'Erreur lors de la suppression.');
    } finally {
      setIsModerating(false);
    }
  };

  const handleDeleteMessage = async (m: DirectMessage) => {
    setActionMenuFor(null);
    const ok = await confirm({
      title: 'Supprimer ce message?',
      message: 'Le message sera supprimé pour tout le monde.',
      confirmLabel: 'Supprimer',
      tone: 'danger',
    });
    if (!ok) return;
    const snapshot = messages;
    setMessages((prev: any[]) => prev.filter((x) => x.id !== m.id));
    setPinnedMessages((prev: any[]) => prev.filter((p) => String(p.id) !== String(m.id)));
    try {
      await ApiService.deleteMessage(String(m.id));
    } catch (err: any) {
      setMessages(snapshot);
      setErrorMessage(err.message || 'Impossible de supprimer le message.');
    }
  };

  const handleTranslateMessage = async (m: DirectMessage, targetLang?: string) => {
    setActionMenuFor(null);
    setTranslatePickerFor(null);
    if (translations[m.id] && !targetLang) return;
    const target = (targetLang || translateLang || browserToDeepLCode(navigator.language || 'fr-FR')).toUpperCase();
    if (targetLang) {
      setTranslateLang(target);
      try {
        localStorage.setItem('vibe_dm_translate_lang', target);
      } catch {}
    }
    setTranslatingIds((prev: Set<string>) => new Set(prev).add(String(m.id)));
    try {
      const plain = htmlToPlainText(m.content);
      const res = await ApiService.translateText(plain, target);
      if (res?.translation) {
        setTranslations((prev: Record<string, string>) => ({ ...prev, [m.id]: res.translation }));
        haptics.success();
        ApiService.saveMessageTranslation(String(m.id), target, res.translation, (res as any).detected_language).catch(() => {});
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Traduction impossible.');
    } finally {
      setTranslatingIds((prev: Set<string>) => {
        const next = new Set(prev);
        next.delete(String(m.id));
        return next;
      });
    }
  };

  const handleHideMessage = async (m: DirectMessage) => {
    setActionMenuFor(null);
    const snapshot = messages;
    setMessages((prev: any[]) => prev.filter((x) => String(x.id) !== String(m.id)));
    setPinnedMessages((prev: any[]) => prev.filter((p) => String(p.id) !== String(m.id)));
    try {
      await ApiService.hideMessage(String(m.id));
      haptics.success();
    } catch (err: any) {
      setMessages(snapshot);
      setErrorMessage(err.message || 'Impossible de masquer le message.');
    }
  };

  const handleCopyMessageLink = async (m: DirectMessage) => {
    setActionMenuFor(null);
    try {
      const url = `${window.location.origin}/messages?conv=${encodeURIComponent(String(activePartnerId))}&msg=${m.id}`;
      await navigator.clipboard.writeText(url);
      haptics.success();
      NotificationService.showInAppToast('Copié', 'Lien du message copié dans le presse-papiers.', 'success');
    } catch {
      haptics.error();
      NotificationService.showInAppToast('Erreur', 'Impossible de copier le lien du message.', 'error');
    }
  };

  const handleTogglePin = async (m: DirectMessage) => {
    setActionMenuFor(null);
    if (!activePartnerId) return;
    const isPinned = pinnedMessages.some((p: any) => String(p.id) === String(m.id));
    try {
      if (isPinned) {
        await ApiService.unpinMessage(activePartnerId, String(m.id));
        setPinnedMessages((prev: any[]) => prev.filter((p) => String(p.id) !== String(m.id)));
      } else {
        await ApiService.pinMessage(activePartnerId, String(m.id));
        if (activePartnerId) fetchMessages(activePartnerId);
      }
      haptics.success();
    } catch (err: any) {
      haptics.error();
      setErrorMessage(err?.message || "L'épinglage a échoué.");
    }
  };

  const handleMarkUnread = async () => {
    if (!activePartnerId) return;
    setConvMenuOpen(false);
    try {
      await ApiService.markConversationUnread(activePartnerId);
      haptics.success();
      fetchConversations();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Marquage impossible.');
    }
  };

  return {
    PRESET_OPTIONS,
    filteredBookPickerPosts,
    mentionSuggestions,
    notifyTyping,
    openBookPostPicker,
    handleAddMembers,
    handleAttachFiles,
    handleBlockPartner,
    handleCopyMessage,
    handleCopyMessageLink,
    handleCreateGroup,
    handleDeleteConversation,
    handleDeleteGroup,
    handleDeleteMessage,
    handleForwardTo,
    handleGenerateSuggestion,
    handleGroupAvatarSelected,
    handleHideMessage,
    handleInsertLink,
    handleInsertMention,
    handleMarkUnread,
    handleRemoveMember,
    handleRenameConversation,
    handleReportConversation,
    handleRichInputChange,
    handleSaveGroupName,
    handleSendMessage,
    handleTogglePin,
    handleToggleReaction,
    handleToolbarCommand,
    handleTransferAdmin,
    handleTranslateMessage,
  };
}
