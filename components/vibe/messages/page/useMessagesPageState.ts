import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import type { AttachedMedia } from "@/components/vibe/messages";
import type { MessageRichInputHandle } from "@/components/vibe/messages/MessageRichInput";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { useTheme } from "@/lib/vibe/context/ThemeContext";
import { useMotionPrefs } from "@/lib/vibe/hooks/useMotionPrefs";
import { useSpeechRecognition } from "@/lib/vibe/hooks/useSpeechRecognition";
import { haptics } from "@/lib/vibe/services/haptics";
import {
  formatMediaLimit,
  getDmCharLimit,
  getMediaBytesLimit,
} from "@/lib/vibe/services/tierLimits";
import type {
  DirectMessage,
  DMConversation,
  VibeBookPost,
} from "@/lib/vibe/types/vibe";

export type MessagesPageProps = {
  hydration?: import("@/lib/vibe/types/vibe").VibeHydrationSeed<unknown>;
};

/**
 * État local de la messagerie : conversations, fil, composeur, recherche et
 * modales. Aucun accès réseau ici, seulement les setters et les valeurs
 * dérivées que les autres modules consomment.
 */
export function useMessagesPageState() {
  const { user } = useAuth();

  // Limites par forfait : messages 3 000 (Free) / 10 000 (Plus+) caractères,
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
  const [activePartnerId, setActivePartnerId] = useState<
    string | number | null
  >(null);
  const [activePartner, setActivePartner] = useState<{
    id: string | number;
    username: string;
    display_name?: string;
    avatar_url?: string;
  } | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  // Scroll infini : chargement de l'historique plus ancien vers le haut.
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const loadingOlderRef = useRef(false);
  const [messageInput, setMessageInput] = useState("");
  // Texte brut du composeur riche (cap 3 000, mentions, envoi).
  const [messagePlain, setMessagePlain] = useState("");
  const [attachedMediaList, setAttachedMediaList] = useState<AttachedMedia[]>(
    []
  );
  const [isUploading, setIsUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [justSent, setJustSent] = useState(false);

  /**
   * Dernier message envoyé par l'utilisateur, en texte brut : la flèche haut
   * d'un champ vide le rappelle (geste standard d'une messagerie).
   */
  const lastSentText = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (
        String(m.sender_id) === String(user?.id) ||
        m.sender_username === user?.username
      ) {
        return htmlToPlainText(m.content);
      }
    }
    return "";
  }, [messages, user]);
  const { play: playMotion, animationsEnabled } = useMotionPrefs();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Menu + d'import et options IA
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  // Édition de message (limite 60 minutes)
  const [editingMessage, setEditingMessage] = useState<DirectMessage | null>(
    null
  );

  // Modale Informations de message (date/heure, reçu, lu...)
  const [infoModalMessage, setInfoModalMessage] =
    useState<DirectMessage | null>(null);

  // Modale rapide de thème de discussion
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  // Interactions par message : réactions, réponse, transfert, copie
  const [actionMenuFor, setActionMenuFor] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);
  const [forwardingMessage, setForwardingMessage] =
    useState<DirectMessage | null>(null);
  const [isGeneratingSuggestion, setIsGeneratingSuggestion] = useState(false);
  const [customPresetOpen, setCustomPresetOpen] = useState(false);
  const [customPresetText, setCustomPresetText] = useState("");

  // Modération : menu conversation, renommage, signalement, blocage, suppression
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
      return localStorage.getItem("vibe_dm_translate_lang") || "";
    } catch {
      return "";
    }
  });
  const [translatePickerFor, setTranslatePickerFor] = useState<string | null>(
    null
  );
  // Traduction automatique des messages entrants (réglage Paramètres → Messages)
  const [autoTranslateLang, setAutoTranslateLang] = useState<string | null>(
    null
  );
  // Permalien (?conv=<id>&msg=<id>) : scroll + surbrillance temporaire
  const [pendingMsgId, setPendingMsgId] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(null);
  // Modale de gestion du groupe (photo, nom, membres, administration)
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState("");
  const [groupSaving, setGroupSaving] = useState(false);
  const [groupAvatarUploading, setGroupAvatarUploading] = useState(false);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  // Mentions @ : autocomplétion dans le composeur de groupe
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  // Livre : commande « / » → sélecteur des publications du Livre (carte jointe)
  const [toolQuery, setToolQuery] = useState<string | null>(null);
  const [bookPickerOpen, setBookPickerOpen] = useState(false);
  const [bookPickerQuery, setBookPickerQuery] = useState("");
  const [bookPickerPosts, setBookPickerPosts] = useState<VibeBookPost[]>([]);
  const [bookPickerLoading, setBookPickerLoading] = useState(false);
  const [attachedPost, setAttachedPost] = useState<{
    id: string;
    username: string;
    excerpt: string;
    avatar_url?: string | null;
  } | null>(null);
  // Messages épinglés (bannière, max 3, temps réel via SSE dm_pin_updated)
  const [pinnedMessages, setPinnedMessages] = useState<DirectMessage[]>([]);
  const [pinsCollapsed, setPinsCollapsed] = useState(false);
  // Envoi programmé (datetime-local + badge)
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  // Recherche dans la conversation (filtre local + API si < 3 résultats)
  const [convSearchOpen, setConvSearchOpen] = useState(false);
  const [convSearchQuery, setConvSearchQuery] = useState("");
  const [convSearchApiResults, setConvSearchApiResults] = useState<
    DirectMessage[]
  >([]);
  const [convSearchIndex, setConvSearchIndex] = useState(0);
  // Séparateur « Non lus » + bouton flottant ↓
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  const [showJumpToUnread, setShowJumpToUnread] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  // Conversations de groupe (migration 019)
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupSelected, setGroupSelected] = useState<
    Array<{
      id: string | number;
      username: string;
      display_name?: string;
      avatar_url?: string;
    }>
  >([]);
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [addMembersSelected, setAddMembersSelected] = useState<
    Array<{
      id: string | number;
      username: string;
      display_name?: string;
      avatar_url?: string;
    }>
  >([]);
  // Détails de groupe frais (is_admin fiable dès l'ouverture du menu ⋮)
  const [activeGroupInfo, setActiveGroupInfo] = useState<{
    is_admin: boolean;
    members: Array<{
      user_id: string | number;
      username: string;
      display_name?: string;
      avatar_url?: string;
      role: string;
      joined_at?: string;
    }>;
  } | null>(null);
  // Conversation active dérivée de la liste (nom personnalisé, état de blocage…)
  const activeConv =
    conversations.find(
      (c) => String(c.partner_id) === String(activePartnerId)
    ) || null;

  const isGroupConv =
    Boolean(activeConv?.is_group) ||
    String(activePartnerId || "").startsWith("group:");
  const groupId = isGroupConv
    ? String(activePartnerId).replace(/^group:/, "")
    : null;

  // Conversation de Livre : mêmes mécanismes que les groupes + publications
  // du Livre joignables via la commande « / » (carte cliquable).
  const isBookConv = Boolean(isGroupConv && activeConv?.is_book);
  const bookId = isBookConv ? activeConv?.book_id || null : null;

  // Le nom/photo affichés se resynchronisent quand la liste des conversations arrive
  // (deep-link, renommage de groupe, nouvel avatar…)
  useEffect(() => {
    if (!activePartnerId || !activeConv) return;
    setActivePartner((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        avatar_url: activeConv.partner_avatar_url || prev.avatar_url,
        display_name: activeConv.partner_display_name || prev.display_name,
        username: activeConv.partner_username || prev.username,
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

  // Mentions urgentes : @tous (tout le groupe) ou @username (membre précis)
  const hasUrgentMention =
    /@[a-zA-Z0-9_]{1,30}/.test(messagePlain) &&
    (/@tous\b/i.test(messagePlain) ||
      (activeConv?.members || []).some((m) =>
        new RegExp(`@${m.username}\\b`, "i").test(messagePlain)
      ));

  // Brouillons DM (localStorage vibe_dm_draft_<partnerId>)
  const [dmDraftKeys, setDmDraftKeys] = useState<string[]>(() => {
    try {
      return Object.keys(localStorage).filter(
        (k) => k.startsWith("vibe_dm_draft_") && localStorage.getItem(k)
      );
    } catch {
      return [];
    }
  });
  const draftSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activePartnerBlocked = Boolean(activeConv?.is_blocked);

  // New conversation user search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<
    Array<{
      id: string | number;
      username: string;
      display_name?: string;
      avatar_url?: string;
      is_verified?: boolean;
      tier?: string;
    }>
  >([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Dernière conversation demandée : ignore les réponses réseau obsolètes
  const lastFetchPartnerRef = useRef<string | number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const richInputRef = useRef<MessageRichInputHandle>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Indicateur de frappe du partenaire (« @x est en train d'écrire… »)
  const [partnerTyping, setPartnerTyping] = useState(false);
  const typingHideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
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
      // Dictée : insertion au curseur (ou en fin) avec espace de séparation.
      const el = richInputRef.current;
      if (!el) {
        setMessageInput((prev) => (prev ? `${prev} ${text}` : text));
        return;
      }
      const prefix = el.getText().trim() ? " " : "";
      el.insertText(`${prefix}${text}`);
    },
  });

  const [currentTimestamp] = useState(() => Date.now());

  const scrollToMessage = useCallback((id: string) => {
    const el = messageRefs.current.get(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      haptics.light();
    }
  }, []);

  const { confirm, confirmInput, confirmDialog } = useConfirmDialog();

  // Admin fiable dès l'ouverture du menu (activeConv peut être null au 1er rendu)
  const groupIsAdmin =
    activeGroupInfo?.is_admin ?? Boolean(activeConv?.is_admin);
  const groupMembers = activeGroupInfo?.members ?? (activeConv?.members || []);
  const existingGroupMemberIds = new Set(
    groupMembers.map((mm) => String(mm.user_id))
  );

  return {
    user,
    messageCharLimit,
    mediaBytesLimit,
    mediaLimitLabel,
    messageBubbleTheme,
    setMessageBubbleTheme,
    chatBackgroundTheme,
    setChatBackgroundTheme,
    messageBubbleShape,
    setMessageBubbleShape,
    conversations,
    setConversations,
    activePartnerId,
    setActivePartnerId,
    activePartner,
    setActivePartner,
    messages,
    setMessages,
    isLoadingOlder,
    setIsLoadingOlder,
    hasMoreMessages,
    setHasMoreMessages,
    loadingOlderRef,
    messageInput,
    setMessageInput,
    messagePlain,
    setMessagePlain,
    attachedMediaList,
    setAttachedMediaList,
    isUploading,
    setIsUploading,
    isLoading,
    setIsLoading,
    isSending,
    setIsSending,
    justSent,
    setJustSent,
    lastSentText,
    playMotion,
    animationsEnabled,
    errorMessage,
    setErrorMessage,
    plusMenuOpen,
    setPlusMenuOpen,
    editingMessage,
    setEditingMessage,
    infoModalMessage,
    setInfoModalMessage,
    themeModalOpen,
    setThemeModalOpen,
    actionMenuFor,
    setActionMenuFor,
    replyTo,
    setReplyTo,
    forwardingMessage,
    setForwardingMessage,
    isGeneratingSuggestion,
    setIsGeneratingSuggestion,
    customPresetOpen,
    setCustomPresetOpen,
    customPresetText,
    setCustomPresetText,
    convMenuOpen,
    setConvMenuOpen,
    renameModalOpen,
    setRenameModalOpen,
    reportModalOpen,
    setReportModalOpen,
    isModerating,
    setIsModerating,
    translations,
    setTranslations,
    translatingIds,
    setTranslatingIds,
    translateLang,
    setTranslateLang,
    translatePickerFor,
    setTranslatePickerFor,
    autoTranslateLang,
    setAutoTranslateLang,
    pendingMsgId,
    setPendingMsgId,
    highlightedMessageId,
    setHighlightedMessageId,
    groupInfoOpen,
    setGroupInfoOpen,
    groupNameDraft,
    setGroupNameDraft,
    groupSaving,
    setGroupSaving,
    groupAvatarUploading,
    setGroupAvatarUploading,
    groupAvatarInputRef,
    mentionQuery,
    setMentionQuery,
    toolQuery,
    setToolQuery,
    bookPickerOpen,
    setBookPickerOpen,
    bookPickerQuery,
    setBookPickerQuery,
    bookPickerPosts,
    setBookPickerPosts,
    bookPickerLoading,
    setBookPickerLoading,
    attachedPost,
    setAttachedPost,
    pinnedMessages,
    setPinnedMessages,
    pinsCollapsed,
    setPinsCollapsed,
    showSchedule,
    setShowSchedule,
    scheduledAt,
    setScheduledAt,
    convSearchOpen,
    setConvSearchOpen,
    convSearchQuery,
    setConvSearchQuery,
    convSearchApiResults,
    setConvSearchApiResults,
    convSearchIndex,
    setConvSearchIndex,
    firstUnreadId,
    setFirstUnreadId,
    showJumpToUnread,
    setShowJumpToUnread,
    threadRef,
    messageRefs,
    groupModalOpen,
    setGroupModalOpen,
    groupName,
    setGroupName,
    groupSelected,
    setGroupSelected,
    isCreatingGroup,
    setIsCreatingGroup,
    addMembersOpen,
    setAddMembersOpen,
    addMembersSelected,
    setAddMembersSelected,
    activeGroupInfo,
    setActiveGroupInfo,
    activeConv,
    isGroupConv,
    groupId,
    isBookConv,
    bookId,
    hasUrgentMention,
    dmDraftKeys,
    setDmDraftKeys,
    draftSaveTimer,
    activePartnerBlocked,
    searchQuery,
    setSearchQuery,
    searchResults,
    setSearchResults,
    isSearchingUsers,
    setIsSearchingUsers,
    messagesEndRef,
    lastFetchPartnerRef,
    fileInputRef,
    richInputRef,
    searchDebounceRef,
    partnerTyping,
    setPartnerTyping,
    typingHideTimeoutRef,
    lastTypingSentRef,
    isListening,
    isSupported,
    startListening,
    stopListening,
    resetTranscript,
    currentTimestamp,
    scrollToMessage,
    confirm,
    confirmInput,
    confirmDialog,
    groupIsAdmin,
    groupMembers,
    existingGroupMemberIds,
  };
}

export type MessagesPageStateCore = ReturnType<typeof useMessagesPageState>;
