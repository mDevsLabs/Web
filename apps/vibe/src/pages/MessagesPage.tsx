/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — DIRECT MESSAGES (src/pages/MessagesPage.tsx)
 * Private chats with multi-media (50 Mo Free / 1 Go Plus — médias au total), speech & privacy controls
 * ============================================================================
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { haptics } from '../services/haptics';
import { motion } from 'framer-motion';
import { useMotionPrefs } from '../hooks/useMotionPrefs';
import { SendIcon as Send, ArrowUpIcon as ArrowUp, PlusIcon as Plus, ImageIcon, MicIcon as Mic, MicOffIcon as MicOff, SearchIcon as Search, ArrowLeftIcon as ArrowLeft, CheckIcon as Check, EyeIcon as Eye, LockIcon as Lock, MessageCircleIcon as MessageCircle, Loader2Icon as Loader2, AlertCircleIcon as AlertCircle, XIcon as X, MoreVerticalIcon as MoreVertical, ReplyIcon as Reply, ForwardIcon as Forward, CopyIcon as Copy, SparklesIcon as Sparkles, FlagIcon as Flag, Trash2Icon as Trash2, BanIcon as Ban, PencilIcon as Pencil, ScissorsIcon as Scissors, ExpandIcon as Expand, DramaIcon as Drama, Wand2Icon as Wand2, PenLineIcon as PenLine, InfoIcon as Info, PaletteIcon as Palette, LanguagesIcon as Languages, ClockIcon as Clock, PinIcon as Pin, PinOffIcon as PinOff, FileTextIcon as FileText, UsersIcon as Users, UserPlusIcon as UserPlus, BoldIcon as Bold, ItalicIcon as Italic, UnderlineIcon as Underline, StrikethroughIcon as Strikethrough, Link2Icon as Link2, BellRingIcon as BellRing, CrownIcon as Crown, BookOpenIcon as BookOpen } from "@mdevs/icons";
import { ApiService, browserToDeepLCode, TRANSLATION_LANGUAGES } from '../services/api';
import { getDmCharLimit, getMediaBytesLimit, formatMediaLimit } from '../services/tierLimits';
import { RealtimeService } from '../services/realtimeService';
import { DirectMessage, DMConversation, VibeBookPost } from '../types/vibe';
import { useAuth } from '../context/AuthContext';
import { useTheme, MESSAGE_BUBBLE_THEMES, CHAT_BACKGROUND_THEMES, MESSAGE_BUBBLE_SHAPES, MessageBubbleShape } from '../context/ThemeContext';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { VerifiedBadge } from '../components/common/VerifiedBadge';
import { ProfileAvatar } from '../components/common/ProfileAvatar';
import { RichContent, isRichHtml, htmlToPlainText } from '../components/common/RichContent';
import { stripUrlsFromHtml } from '../components/common/richTextUtils';
import { sanitizeRichHtml } from '../components/common/richSanitizer';
import { MessageRichInput, MessageRichInputHandle } from '../components/messages/MessageRichInput';
import { REACTION_EMOJIS } from '../components/messages/reactionEmojis';
import { RenameConversationModal, ReportConversationModal, MessageInfoModal } from '../components/messages/ConversationModals';
import { CreateGroupModal, AddMembersModal } from '../components/messages/GroupModals';
import { useConfirmDialog } from '../components/common/ConfirmDialog';
import { getBookIcon } from '../components/common/bookIcons';
import { ToolAutocomplete } from '../components/layout/ToolAutocomplete';
import { NotificationService } from '../services/notificationService';

import { createMessagesHandlers, type AttachedMedia } from "./messages/messagesActions";
import { MessagesSidebar } from "./messages/MessagesSidebar";
import { MessagesHeaderAndThread } from "./messages/MessagesHeaderAndThread";
import { MessagesComposer } from "./messages/MessagesComposer";
import { MessagesRightModals, MessagesGlobalModals } from "./messages/MessagesModals";
const dmDraftKey = (partnerId: string | number | null) => `vibe_dm_draft_${partnerId}`;

const formatFileSize = (bytes: number): string => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
};

export const MessagesPage: React.FC = () => {
  const { user } = useAuth();

  // Limites par forfait: messages 3 000 (Free) / 10 000 (Plus+) caractères,
  // médias 50 Mo (Free) / 1 Go (Plus+) au total par message.
  const messageCharLimit = getDmCharLimit(user?.tier);
  const mediaBytesLimit = getMediaBytesLimit(user?.tier);
  const mediaLimitLabel = formatMediaLimit(mediaBytesLimit);
  const {
    messageBubbleTheme,
    setMessageBubbleTheme,
    chatBackgroundTheme,
    setChatBackgroundTheme,
    messageBubbleShape,
    setMessageBubbleShape,
  } = useTheme();

  const [conversations, setConversations] = useState<DMConversation[]>([]);
  const [activePartnerId, setActivePartnerId] = useState<string | number | null>(null);
  const [activePartner, setActivePartner] = useState<{ id: string | number; username: string; display_name?: string; avatar_url?: string } | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [messageInput, setMessageInput] = useState('');
  // Texte brut du composeur riche (cap 3 000, mentions, envoi).
  const [messagePlain, setMessagePlain] = useState('');
  const [attachedMediaList, setAttachedMediaList] = useState<AttachedMedia[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const { play: playMotion, animationsEnabled } = useMotionPrefs();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Menu + d'import et options IA
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  // Édition de message (limite 60 minutes)
  const [editingMessage, setEditingMessage] = useState<DirectMessage | null>(null);

  // Modale Informations de message (date/heure, reçu, lu...)
  const [infoModalMessage, setInfoModalMessage] = useState<DirectMessage | null>(null);

  // Modale rapide de thème de discussion
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  // Interactions par message: réactions, réponse, transfert, copie
  const [actionMenuFor, setActionMenuFor] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<DirectMessage | null>(null);
  const [isGeneratingSuggestion, setIsGeneratingSuggestion] = useState(false);
  const [customPresetOpen, setCustomPresetOpen] = useState(false);
  const [customPresetText, setCustomPresetText] = useState('');

  // Modération: menu conversation, renommage, signalement, blocage, suppression
  const [convMenuOpen, setConvMenuOpen] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [isModerating, setIsModerating] = useState(false);

  // Traduction 1-clic des messages (mAI, texte brut sans post_id)
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingIds, setTranslatingIds] = useState<Set<string>>(new Set());
  // Langue cible choisie par l'utilisateur (mémorisée localement) + sous-menu du menu message
  const [translateLang, setTranslateLang] = useState<string>(() => {
    try {
      return localStorage.getItem('vibe_dm_translate_lang') || '';
    } catch {
      return '';
    }
  });
  const [translatePickerFor, setTranslatePickerFor] = useState<string | null>(null);
  // Traduction automatique des messages entrants (réglage Paramètres → Messages)
  const [autoTranslateLang, setAutoTranslateLang] = useState<string | null>(null);
  // Permalien (?conv=<id>&msg=<id>): scroll + surbrillance temporaire
  const [pendingMsgId, setPendingMsgId] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  // Modale de gestion du groupe (photo, nom, membres, administration)
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupSaving, setGroupSaving] = useState(false);
  const [groupAvatarUploading, setGroupAvatarUploading] = useState(false);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  // Mentions @: autocomplétion dans le composeur de groupe
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  // Livre: commande « /» → sélecteur des publications du Livre (carte jointe)
  const [toolQuery, setToolQuery] = useState<string | null>(null);
  const [bookPickerOpen, setBookPickerOpen] = useState(false);
  const [bookPickerQuery, setBookPickerQuery] = useState('');
  const [bookPickerPosts, setBookPickerPosts] = useState<VibeBookPost[]>([]);
  const [bookPickerLoading, setBookPickerLoading] = useState(false);
  const [attachedPost, setAttachedPost] = useState<{ id: string; username: string; excerpt: string; avatar_url?: string | null } | null>(null);
  // Messages épinglés (bannière, max 3, temps réel via SSE dm_pin_updated)
  const [pinnedMessages, setPinnedMessages] = useState<DirectMessage[]>([]);
  const [pinsCollapsed, setPinsCollapsed] = useState(false);
  // Envoi programmé (datetime-local + badge)
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  // Recherche dans la conversation (filtre local + API si < 3 résultats)
  const [convSearchOpen, setConvSearchOpen] = useState(false);
  const [convSearchQuery, setConvSearchQuery] = useState('');
  const [convSearchApiResults, setConvSearchApiResults] = useState<DirectMessage[]>([]);
  const [convSearchIndex, setConvSearchIndex] = useState(0);
  // Séparateur « Non lus» + bouton flottant ↓
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  const [showJumpToUnread, setShowJumpToUnread] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  // Conversations de groupe (migration 019)
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupSelected, setGroupSelected] = useState<Array<{ id: string | number; username: string; display_name?: string; avatar_url?: string }>>([]);
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [addMembersSelected, setAddMembersSelected] = useState<Array<{ id: string | number; username: string; display_name?: string; avatar_url?: string }>>([]);
  // Détails de groupe frais (is_admin fiable dès l'ouverture du menu ⋮)
  const [activeGroupInfo, setActiveGroupInfo] = useState<{
    is_admin: boolean;
    members: Array<{ user_id: string | number; username: string; display_name?: string; avatar_url?: string; role: string; joined_at?: string }>;
  } | null>(null);
  // Conversation active dérivée de la liste (nom personnalisé, état de blocage…)
  const activeConv = conversations.find((c) => String(c.partner_id) === String(activePartnerId)) || null;

  const isGroupConv = Boolean(activeConv?.is_group) || String(activePartnerId || '').startsWith('group:');
  const groupId = isGroupConv? String(activePartnerId).replace(/^group:/, ''): null;

  // Conversation de Livre: mêmes mécanismes que les groupes + publications
  // du Livre joignables via la commande « /» (carte cliquable).
  const isBookConv = Boolean(isGroupConv && activeConv?.is_book);
  const bookId = isBookConv? (activeConv?.book_id || null): null;
  const navigate = useNavigate();

  // Le nom/photo affichés se resynchronisent quand la liste des conversations arrive
  // (deep-link, renommage de groupe, nouvel avatar…)
  useEffect(() => {
    if (!activePartnerId ||!activeConv) return;
    setActivePartner((prev) => {
      if (!prev) return prev;
      const next = {
...prev,
        username: activeConv.partner_username || prev.username,
        display_name: activeConv.partner_display_name || prev.display_name,
        avatar_url: activeConv.partner_avatar_url || prev.avatar_url,
      };
      if (
        next.username === prev.username &&
        next.display_name === prev.display_name &&
        next.avatar_url === prev.avatar_url
      ) {
        return prev;
      }
      return next;
    });
  }, [activeConv, activePartnerId]);

  // Mentions urgentes: @tous (tout le groupe) ou @username (membre précis)
  const hasUrgentMention = /@[a-zA-Z0-9_]{1,30}/.test(messagePlain) && (
    /@tous\b/i.test(messagePlain) ||
    (activeConv?.members || []).some((m) => new RegExp(`@${m.username}\\b`, 'i').test(messagePlain))
  );

  // Brouillons DM (localStorage vibe_dm_draft_<partnerId>)
  const [dmDraftKeys, setDmDraftKeys] = useState<string[]>(() => {
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith('vibe_dm_draft_') && localStorage.getItem(k));
    } catch {
      return [];
    }
  });
  const draftSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activePartnerBlocked = Boolean(activeConv?.is_blocked);

  // New conversation user search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ id: string | number; username: string; display_name?: string; avatar_url?: string; is_verified?: boolean; tier?: string }>>([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Dernière conversation demandée: ignore les réponses réseau obsolètes
  const lastFetchPartnerRef = useRef<string | number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const richInputRef = useRef<MessageRichInputHandle>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Indicateur de frappe du partenaire (« @x est en train d'écrire…»)
  const [partnerTyping, setPartnerTyping] = useState(false);
  const typingHideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Heartbeat de notre propre frappe (throttlé côté client)
  const lastTypingSentRef = useRef(0);

  const {
    isListening,
    isSupported,
    startListening,
    stopListening,
    resetTranscript,
  } = useSpeechRecognition({
    onResult: (text) => {
      // Dictée: insertion au curseur (ou en fin) avec espace de séparation.
      const el = richInputRef.current;
      if (!el) {
        setMessageInput((prev) => (prev? `${prev} ${text}`: text));
        return;
      }
      const prefix = el.getText().trim()? ' ': '';
      el.insertText(`${prefix}${text}`);
    },
  });

  const [currentTimestamp] = useState(() => Date.now());

  const fetchConversations = useCallback(async () => {
    try {
      const res = await ApiService.getConversations();
      // Si une conversation est actuellement affichée, son compteur de non lu passe à 0
      const list = (res.conversations || []).map((c) =>
        activePartnerId && String(c.partner_id) === String(activePartnerId)
? {...c, unread_count: 0 }
: c
      );
      setConversations(list);
    } catch {
      // Ignore
    } finally {
      setIsLoading(false);
    }
  }, [activePartnerId]);

  const fetchMessages = useCallback(async (partnerId: string | number) => {
    lastFetchPartnerRef.current = partnerId;
    try {
      // Invalider le cache pour forcer la lecture réelle et fraîche
      ApiService.invalidateCache(`/v1/dms/messages/${partnerId}`);
      const res = await ApiService.getMessages(partnerId);
      // Une autre conversation a été demandée entre-temps: réponse obsolète
      if (String(lastFetchPartnerRef.current)!== String(partnerId)) return;
      const msgs = res.messages || [];
      setMessages(msgs);
      setPinnedMessages(res.pinned_messages || []);
      // Restaure les traductions mémorisées côté serveur (dernière langue par message)
      const restored: Record<string, string> = {};
      for (const mm of msgs as any[]) {
        const t = mm?.translations;
        if (t && typeof t === 'object') {
          const langs = Object.keys(t);
          if (langs.length > 0) {
            const last = langs.sort((a, b) => Date.parse(t[a]?.at || 0) - Date.parse(t[b]?.at || 0))[langs.length - 1];
            if (last && t[last]?.text) restored[String(mm.id)] = t[last].text;
          }
        }
      }
      if (Object.keys(restored).length > 0) {
        setTranslations((prev) => ({...restored,...prev }));
      }
      // Premier message non lu (hors messages propres) → séparateur + bouton ↓
      // Groupes: la lecture est suivie par read_by (is_read n'y est jamais posé)
      const isGroupThread = String(partnerId).startsWith('group:');
      const firstUnread = msgs.find((m) => {
        if (!user || String(m.sender_id) === String(user.id)) return false;
        if (isGroupThread) {
          const readers = (((m as any).read_by || []) as any[]).map(String);
          return!readers.includes(String(user.id));
        }
        return!m.is_read;
      });
      setFirstUnreadId(firstUnread? String(firstUnread.id): null);
      setShowJumpToUnread(Boolean(firstUnread));

      // Supprimer immédiatement le point/badge de non lu sur la conversation ouverte
      setConversations((prev) =>
        prev.map((c) =>
          String(c.partner_id) === String(partnerId)
? {...c, unread_count: 0 }
: c
        )
      );

      // Invalider le cache des conversations et actualiser les badges globaux
      ApiService.invalidateCache('/dms/conversations');
      ApiService.invalidateCache('/unread_count');
      window.dispatchEvent(new CustomEvent('vibe:unread_updated'));

      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
      // Le séparateur « Non lus» disparaît 3 s après le scroll en bas
      setTimeout(() => {
        setShowJumpToUnread(false);
      }, 3000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Impossible de charger les messages.');
    }
  }, [user]);

  useEffect(() => {
    fetchConversations();
    // Filet de sécurité: rafraîchissement léger toutes les 60 s.
    // L'instantanéité est assurée par le flux SSE (RealtimeService).
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (activePartnerId) fetchMessages(activePartnerId);
      fetchConversations();
    }, 60000);
    return () => clearInterval(timer);
  }, [activePartnerId, fetchConversations, fetchMessages]);

  // ── Temps réel (SSE): nouveaux messages + indicateur de frappe ──
  useEffect(() => {
    const unsubscribe = RealtimeService.on((type, payload) => {
      if (type === 'dm_message' && payload) {
        const fromActivePartner =
          activePartnerId!= null &&
          (String(payload.sender_id) === String(activePartnerId) ||
            (isGroupConv && payload.conversation_id && String(payload.conversation_id) === String(groupId)));
        const mine = payload.sender_id!= null && user && String(payload.sender_id) === String(user.id);
        if (fromActivePartner &&!mine) {
          // Dédupliqué contre l'optimiste/le rafraîchissement par id
          setMessages((prev) => {
            if (prev.some((m) => String(m.id) === String(payload.id))) return prev;
            return [...prev, payload as DirectMessage];
          });
          // Marque lu côté serveur + purge les caches DM (rattrapage silencieux)
          ApiService.invalidateCache(`/dms/messages/${activePartnerId}`);
          ApiService.getMessages(activePartnerId).catch(() => {});
          ApiService.invalidateCache('/dms/conversations');
          fetchConversations();
          // Traduction automatique des messages entrants (si activée dans les Paramètres)
          // Les clés serveur sont en minuscules: comparer sans tenir compte de la casse
          const autoTranslateKey = (autoTranslateLang || '').toLowerCase();
          const hasStoredTranslation = autoTranslateKey
? Object.keys((payload as any).translations || {}).some((k) => k.toLowerCase() === autoTranslateKey)
: false;
          if (autoTranslateLang &&!hasStoredTranslation) {
            const plain = htmlToPlainText(String(payload.content || ''));
            if (plain.trim()) {
              ApiService.translateText(plain, autoTranslateLang)
.then((tr) => {
                  if (tr?.translation) {
                    setTranslations((prev) => ({...prev, [payload.id]: tr.translation }));
                    ApiService.saveMessageTranslation(String(payload.id), autoTranslateLang, tr.translation, (tr as any).detected_language).catch(() => {});
                  }
                })
.catch(() => {});
            }
          }
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
          }, 60);
        } else if (!mine) {
          // Autre conversation: met à jour la liste (aperçu, tri, badge)
          ApiService.invalidateCache('/dms/');
          fetchConversations();
        }
      } else if (type === 'dm_message_edited' && payload) {
        setMessages((prev) =>
          prev.map((m) =>
            String(m.id) === String(payload.id)
? {
...m,
                  content: payload.content,
                  is_edited: true,
                  edited_at: payload.edited_at || new Date().toISOString(),
                }
: m
          )
        );
        fetchConversations();
      } else if (type === 'dm_message_deleted' && payload) {
        // « Supprimé pour tout le monde»: retire le message (et son épingle)
        setMessages((prev) => prev.filter((m) => String(m.id)!== String(payload.id)));
        setPinnedMessages((prev) => prev.filter((p) => String(p.id)!== String(payload.id)));
      } else if (type === 'group_updated' && payload) {
        // Ajout/retrait de membre, renommage, transfert d'admin ou suppression du groupe
        ApiService.invalidateCache('/dms/');
        fetchConversations();
        const gid = payload?.conversation_id;
        if (isGroupConv && gid && String(gid) === String(groupId)) {
          if (payload.action === 'deleted') {
            setActivePartnerId(null);
            setActivePartner(null);
            setMessages([]);
          } else {
            ApiService.getGroup(String(gid))
.then((res) => res?.group && setActiveGroupInfo(res.group))
.catch(() => {});
            if (activePartnerId) fetchMessages(activePartnerId);
          }
        }
      } else if (type === 'dm_typing' && payload) {
        const fromActivePartner =
          activePartnerId!= null && String(payload.user_id) === String(activePartnerId);
        if (!fromActivePartner) return;
        if (typingHideTimeoutRef.current) clearTimeout(typingHideTimeoutRef.current);
        if (payload.typing === false) {
          setPartnerTyping(false);
        } else {
          setPartnerTyping(true);
          // Disparaît si aucun nouveau signal n'arrive (l'émetteur throttle à 2,5 s)
          typingHideTimeoutRef.current = setTimeout(() => setPartnerTyping(false), 6000);
        }
      }
    });
    return () => {
      unsubscribe();
      if (typingHideTimeoutRef.current) clearTimeout(typingHideTimeoutRef.current);
    };
  }, [activePartnerId, user, fetchConversations, isGroupConv, groupId, autoTranslateLang]);

  // Réinitialise l'indicateur de frappe quand on change de conversation
  useEffect(() => {
    setPartnerTyping((prev) => (prev? false: prev));
  }, [activePartnerId]);

  // Détails de groupe: rafraîchis à l'ouverture du menu, de la modale d'ajout
  // ou de la modale d'infos (le premier rendu peut précéder fetchConversations).
  useEffect(() => {
    setActiveGroupInfo(null);
  }, [activePartnerId]);

  useEffect(() => {
    if ((!convMenuOpen &&!addMembersOpen &&!groupInfoOpen) ||!isGroupConv ||!groupId) return;
    let cancelled = false;
    ApiService.getGroup(groupId)
.then((res) => {
        if (!cancelled && res?.group) setActiveGroupInfo(res.group);
      })
.catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [convMenuOpen, addMembersOpen, groupInfoOpen, isGroupConv, groupId]);

  // Réglage « traduction automatique» des messages entrants (Paramètres → Messages)
  useEffect(() => {
    ApiService.getSettings()
.then((res) => {
        const s: any = res?.settings || {};
        if (s.dm_auto_translate) {
          setAutoTranslateLang(s.dm_translate_lang || browserToDeepLCode(navigator.language || 'fr-FR'));
        }
      })
.catch(() => {});
  }, []);

  // Brouillon DM: restaure à l'ouverture de la conversation
  useEffect(() => {
    if (!activePartnerId) return;
    try {
      const saved = localStorage.getItem(dmDraftKey(activePartnerId)) || '';
      if (!editingMessage) {
        setMessageInput(saved);
        richInputRef.current?.setHTML(saved);
      }
    } catch {}
    setScheduledAt('');
    setShowSchedule(false);
    setConvSearchOpen(false);
    setConvSearchQuery('');
    setConvSearchApiResults([]);
    // Les états « réponse» et « édition» ne doivent pas fuir entre conversations
    setReplyTo(null);
    setEditingMessage(null);
    setMentionQuery(null);
    // Livre: pièce jointe + sélecteur de publications réinitialisés
    setToolQuery(null);
    setAttachedPost(null);
    setBookPickerOpen(false);
    setBookPickerQuery('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePartnerId]);

  // Brouillon DM: sauvegarde différée 500 ms après la frappe
  useEffect(() => {
    if (!activePartnerId || editingMessage) return;
    if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    draftSaveTimer.current = setTimeout(() => {
      try {
        if (messagePlain.trim()) {
          localStorage.setItem(dmDraftKey(activePartnerId), messageInput);
          setDmDraftKeys((prev) => (prev.includes(dmDraftKey(activePartnerId))? prev: [...prev, dmDraftKey(activePartnerId)]));
        } else {
          localStorage.removeItem(dmDraftKey(activePartnerId));
          setDmDraftKeys((prev) => prev.filter((k) => k!== dmDraftKey(activePartnerId)));
        }
      } catch {}
    }, 500);
    return () => {
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    };
  }, [messageInput, messagePlain, activePartnerId, editingMessage]);

  // SSE: épinglage/désépinglage temps réel des deux côtés
  useEffect(() => {
    const unsubscribe = RealtimeService.on((type, payload) => {
      if (type!== 'dm_pin_updated' ||!payload ||!activePartnerId) return;
      ApiService.invalidateCache(`/v1/dms/messages/${activePartnerId}`);
      ApiService.getMessages(activePartnerId)
.then((res) => setPinnedMessages(res.pinned_messages || []))
.catch(() => {});
    });
    return unsubscribe;
  }, [activePartnerId]);

  // Deep-link: /messages?partner=<id> (recherche globale) ou
  // /messages?conv=<id>&msg=<id> (permalien copié depuis le menu message)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const partner = params.get('conv') || params.get('partner');
      const msgId = params.get('msg');
      if (partner &&!activePartnerId) {
        const pid = partner;
        setActivePartnerId(pid);
        setActivePartner({
          id: pid,
          username: String(pid).startsWith('group:')? 'Groupe': `user-${pid}`,
        });
        if (msgId) setPendingMsgId(msgId);
        fetchMessages(pid);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Permalien: scroll + surbrillance une fois le message chargé
  useEffect(() => {
    if (!pendingMsgId || messages.length === 0) return;
    if (!messages.some((m) => String(m.id) === String(pendingMsgId))) return;
    const id = pendingMsgId;
    setPendingMsgId(null);
    setTimeout(() => {
      scrollToMessage(id);
      setHighlightedMessageId(id);
      setTimeout(() => setHighlightedMessageId((cur) => (cur === id? null: cur)), 2500);
    }, 120);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, pendingMsgId]);

  const handleSelectConversation = (conv: DMConversation) => {
    haptics.light();
    setActivePartnerId(conv.partner_id);
    setActivePartner({
      id: conv.partner_id,
      username: conv.partner_username,
      display_name: conv.partner_display_name,
      avatar_url: conv.partner_avatar_url,
    });
    // Supprimer immédiatement le badge/point de non lu au clic
    setConversations((prev) =>
      prev.map((c) =>
        String(c.partner_id) === String(conv.partner_id)
? {...c, unread_count: 0 }
: c
      )
    );
    setConvMenuOpen(false);
    setErrorMessage(null);
    setAttachedMediaList([]);
    fetchMessages(conv.partner_id);
  };

  const { confirm, confirmInput, confirmDialog } = useConfirmDialog();

  // Admin fiable dès l'ouverture du menu (activeConv peut être null au 1er rendu)
  const groupIsAdmin = activeGroupInfo?.is_admin?? Boolean(activeConv?.is_admin);
  const groupMembers = activeGroupInfo?.members?? (activeConv?.members || []);
  const existingGroupMemberIds = new Set(groupMembers.map((mm) => String(mm.user_id)));

  /** Recherche dans la conversation: filtre local puis API si < 3 résultats. */
  useEffect(() => {
    const q = convSearchQuery.trim();
    if (!convSearchOpen ||!activePartnerId || q.length < 3) {
      setConvSearchApiResults([]);
      return;
    }
    const localCount = messages.filter((m) => m.content.includes(q)).length;
    if (localCount >= 3) {
      setConvSearchApiResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await ApiService.searchDMMessages(activePartnerId, q);
        const known = new Set(messages.map((m) => String(m.id)));
        setConvSearchApiResults((res.messages || []).filter((m) =>!known.has(String(m.id))));
      } catch {
        setConvSearchApiResults([]);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [convSearchQuery, convSearchOpen, activePartnerId, messages]);

  /** Surlignage des occurrences (découpage React, sans HTML brut). */
  const highlightMatches = (content: string, query: string): React.ReactNode => {
    if (!query) return content;
    const parts = content.split(query);
    if (parts.length <= 1) return content;
    return (
      <>
        {parts.map((part, i) => (
          <span key={i}>
            {part}
            {i < parts.length - 1 && <mark className="bg-yellow-400/60 text-inherit rounded-sm px-0.5">{query}</mark>}
          </span>
        ))}
      </>
    );
  };

  const scrollToMessage = (id: string) => {
    const el = messageRefs.current.get(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      haptics.light();
    }
  };

  const handleSearchUsers = (q: string) => {
    setSearchQuery(q);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

    if (!q.trim()) {
      setSearchResults([]);
      setIsSearchingUsers(false);
      return;
    }

    setIsSearchingUsers(true);
    searchDebounceRef.current = setTimeout(async () => {
      try {
        const res = await ApiService.searchUsers(q.trim());
        setSearchResults(res.users || []);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearchingUsers(false);
      }
    }, 300);
  };

  const handleStartConversationWith = (u: { id: string | number; username: string; display_name?: string; avatar_url?: string }) => {
    haptics.light();
    setActivePartnerId(u.id);
    setActivePartner(u);
    setMessages([]);
    setSearchQuery('');
    setSearchResults([]);
    setErrorMessage(null);
    setAttachedMediaList([]);
    fetchMessages(u.id);
  };

  const {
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
  } = createMessagesHandlers({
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
  });
  const formatTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const viewProps = {
    PRESET_OPTIONS,
    actionMenuFor,
    activeConv,
    activeGroupInfo,
    activePartner,
    activePartnerBlocked,
    activePartnerId,
    addMembersOpen,
    addMembersSelected,
    animationsEnabled,
    attachedMediaList,
    attachedPost,
    bookId,
    bookPickerLoading,
    bookPickerOpen,
    bookPickerQuery,
    chatBackgroundTheme,
    convMenuOpen,
    convSearchApiResults,
    convSearchIndex,
    convSearchOpen,
    convSearchQuery,
    conversations,
    currentTimestamp,
    customPresetOpen,
    customPresetText,
    dmDraftKey,
    dmDraftKeys,
    editingMessage,
    errorMessage,
    existingGroupMemberIds,
    fileInputRef,
    filteredBookPickerPosts,
    firstUnreadId,
    formatFileSize,
    formatTime,
    forwardingMessage,
    groupAvatarInputRef,
    groupAvatarUploading,
    groupId,
    groupInfoOpen,
    groupIsAdmin,
    groupMembers,
    groupModalOpen,
    groupName,
    groupNameDraft,
    groupSaving,
    groupSelected,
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
    handleSearchUsers,
    handleSendMessage,
    handleStartConversationWith,
    handleTogglePin,
    handleToggleReaction,
    handleToolbarCommand,
    handleTransferAdmin,
    handleTranslateMessage,
    hasUrgentMention,
    highlightMatches,
    highlightedMessageId,
    infoModalMessage,
    isBookConv,
    isCreatingGroup,
    isGeneratingSuggestion,
    isGroupConv,
    isListening,
    isLoading,
    isModerating,
    isSearchingUsers,
    isSending,
    isSupported,
    isUploading,
    justSent,
    mediaLimitLabel,
    mentionQuery,
    mentionSuggestions,
    messageBubbleShape,
    messageBubbleTheme,
    messageCharLimit,
    messageInput,
    messagePlain,
    messageRefs,
    messages,
    messagesEndRef,
    navigate,
    notifyTyping,
    openBookPostPicker,
    partnerTyping,
    pinnedMessages,
    pinsCollapsed,
    plusMenuOpen,
    renameModalOpen,
    replyTo,
    reportModalOpen,
    richInputRef,
    scheduledAt,
    scrollToMessage,
    searchQuery,
    searchResults,
    setActionMenuFor,
    setActivePartnerId,
    setAddMembersOpen,
    setAddMembersSelected,
    setAttachedMediaList,
    setAttachedPost,
    setBookPickerOpen,
    setBookPickerQuery,
    setChatBackgroundTheme,
    setConvMenuOpen,
    setConvSearchIndex,
    setConvSearchOpen,
    setConvSearchQuery,
    setCustomPresetOpen,
    setCustomPresetText,
    setEditingMessage,
    setForwardingMessage,
    setGroupInfoOpen,
    setGroupModalOpen,
    setGroupName,
    setGroupNameDraft,
    setGroupSelected,
    setInfoModalMessage,
    setIsSearchingUsers,
    setMentionQuery,
    setMessageBubbleShape,
    setMessageBubbleTheme,
    setMessageInput,
    setMessagePlain,
    setPinsCollapsed,
    setPlusMenuOpen,
    setRenameModalOpen,
    setReplyTo,
    setReportModalOpen,
    setScheduledAt,
    setSearchQuery,
    setSearchResults,
    setShowJumpToUnread,
    setShowSchedule,
    setThemeModalOpen,
    setToolQuery,
    setTranslatePickerFor,
    showJumpToUnread,
    showSchedule,
    startListening,
    stopListening,
    themeModalOpen,
    threadRef,
    toolQuery,
    translateLang,
    translatePickerFor,
    translatingIds,
    translations,
    user,
  };
  return (
    <div className="vibe-chat-page flex-1 flex min-h-screen border-r pb-16 md:pb-0 select-none">
      <MessagesSidebar {...viewProps} />
      <div className={`vibe-chat-main flex-1 flex flex-col ${!activePartnerId ? "hidden md:flex" : "flex"}`}>
        {activePartner ? (
          <>
            <MessagesHeaderAndThread {...viewProps} />
            <MessagesComposer {...viewProps} />
            <MessagesRightModals {...viewProps} />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-500 space-y-3">
            <MessageCircle className="w-12 h-12 text-zinc-300 dark:text-zinc-800" />
            <h3 className="text-sm font-bold text-black dark:text-white">Sélectionnez une conversation</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
              Communiquez en direct avec les autres membres de la communauté Vibe.
            </p>
          </div>
        )}
      </div>
      <MessagesGlobalModals {...viewProps} />
      {confirmDialog}
    </div>
  );
};