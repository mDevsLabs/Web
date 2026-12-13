import { useCallback, useEffect, useRef } from "react";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import { dmDraftKey } from "@/components/vibe/messages";
import {
  DEFAULT_IDLE_DELAY_MS,
  useIdle,
  usePageVisible,
} from "@/hooks/use-idle";
import { useRealtimeConnected } from "@/lib/vibe/hooks/useRealtimeConnected";
import { ApiService, browserToDeepLCode } from "@/lib/vibe/services/api";
import { RealtimeService } from "@/lib/vibe/services/realtimeService";
import type { DirectMessage } from "@/lib/vibe/types/vibe";
import type {
  MessagesPageProps,
  MessagesPageStateCore,
} from "./useMessagesPageState";

/**
 * Chargement des conversations et du fil, plus les effets temps réel,
 * brouillons, permaliens et réglages de traduction.
 */
export function useMessagesPageData(
  state: MessagesPageStateCore,
  hydration: MessagesPageProps["hydration"]
) {
  const {
    user,
    setConversations,
    activePartnerId,
    setActivePartnerId,
    setActivePartner,
    messages,
    setMessages,
    setIsLoadingOlder,
    hasMoreMessages,
    setHasMoreMessages,
    loadingOlderRef,
    messageInput,
    setMessageInput,
    messagePlain,
    setIsLoading,
    setErrorMessage,
    editingMessage,
    setEditingMessage,
    setReplyTo,
    convMenuOpen,
    setTranslations,
    autoTranslateLang,
    setAutoTranslateLang,
    pendingMsgId,
    setPendingMsgId,
    setHighlightedMessageId,
    groupInfoOpen,
    setMentionQuery,
    setToolQuery,
    setBookPickerOpen,
    setBookPickerQuery,
    setAttachedPost,
    setPinnedMessages,
    setShowSchedule,
    setScheduledAt,
    convSearchOpen,
    setConvSearchOpen,
    convSearchQuery,
    setConvSearchQuery,
    setConvSearchApiResults,
    setFirstUnreadId,
    setShowJumpToUnread,
    threadRef,
    addMembersOpen,
    setActiveGroupInfo,
    isGroupConv,
    groupId,
    setDmDraftKeys,
    draftSaveTimer,
    messagesEndRef,
    lastFetchPartnerRef,
    richInputRef,
    setPartnerTyping,
    typingHideTimeoutRef,
    scrollToMessage,
  } = state;

  const conversationsSeedConsumedRef = useRef(false);
  const conversationsSeed = useCallback(() => {
    if (conversationsSeedConsumedRef.current || !hydration?.data) {
      return null;
    }
    if (hydration.as !== null) {
      if (user && String(hydration.as) !== String(user.id ?? "")) {
        return null;
      }
    } else if (user) {
      return null;
    }
    const d = hydration.data as { conversations?: any[] };
    return Array.isArray(d.conversations)
      ? { conversations: d.conversations }
      : null;
  }, [hydration, user]);

  const fetchConversations = useCallback(async () => {
    try {
      const seed = conversationsSeed();
      let res: { conversations: any[] };
      if (seed) {
        conversationsSeedConsumedRef.current = true;
        res = seed;
        ApiService.seedCache("/v1/dms/conversations", seed);
      } else {
        res = await ApiService.getConversations();
      }
      // Si une conversation est actuellement affichée, son compteur de non lu passe à 0
      const list = (res.conversations || []).map((c) =>
        activePartnerId && String(c.partner_id) === String(activePartnerId)
          ? { ...c, unread_count: 0 }
          : c
      );
      setConversations(list);
    } catch {
      // Ignore
    } finally {
      setIsLoading(false);
    }
  }, [activePartnerId, conversationsSeed, setIsLoading, setConversations]);

  const fetchMessages = useCallback(
    async (partnerId: string | number) => {
      lastFetchPartnerRef.current = partnerId;
      try {
        // Invalider le cache pour forcer la lecture réelle et fraîche
        ApiService.invalidateCache(`/v1/dms/messages/${partnerId}`);
        const res = await ApiService.getMessages(partnerId);
        // Une autre conversation a été demandée entre-temps : réponse obsolète
        if (String(lastFetchPartnerRef.current) !== String(partnerId)) return;
        const msgs = res.messages || [];
        setMessages(msgs);
        // Une page pleine (50) laisse supposer qu'il reste de l'historique.
        setHasMoreMessages(msgs.length >= 50);
        setPinnedMessages(res.pinned_messages || []);
        // Restaure les traductions mémorisées côté serveur (dernière langue par message)
        const restored: Record<string, string> = {};
        for (const mm of msgs as any[]) {
          const t = mm?.translations;
          if (t && typeof t === "object") {
            const langs = Object.keys(t);
            if (langs.length > 0) {
              const last = langs.sort(
                (a, b) => Date.parse(t[a]?.at || 0) - Date.parse(t[b]?.at || 0)
              )[langs.length - 1];
              if (last && t[last]?.text) restored[String(mm.id)] = t[last].text;
            }
          }
        }
        if (Object.keys(restored).length > 0) {
          setTranslations((prev) => ({ ...restored, ...prev }));
        }
        // Premier message non lu (hors messages propres) → séparateur + bouton ↓
        // Groupes : la lecture est suivie par read_by (is_read n'y est jamais posé)
        const isGroupThread = String(partnerId).startsWith("group:");
        const firstUnread = msgs.find((m) => {
          if (!user || String(m.sender_id) === String(user.id)) return false;
          if (isGroupThread) {
            const readers = (((m as any).read_by || []) as any[]).map(String);
            return !readers.includes(String(user.id));
          }
          return !m.is_read;
        });
        setFirstUnreadId(firstUnread ? String(firstUnread.id) : null);
        setShowJumpToUnread(Boolean(firstUnread));

        // Supprimer immédiatement le point/badge de non lu sur la conversation ouverte
        setConversations((prev) =>
          prev.map((c) =>
            String(c.partner_id) === String(partnerId)
              ? { ...c, unread_count: 0 }
              : c
          )
        );

        // Invalider le cache des conversations et actualiser les badges globaux
        ApiService.invalidateCache("/dms/conversations");
        ApiService.invalidateCache("/unread_count");
        window.dispatchEvent(new CustomEvent("vibe:unread_updated"));

        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 50);
        // Le séparateur « Non lus » disparaît 3 s après le scroll en bas
        setTimeout(() => {
          setShowJumpToUnread(false);
        }, 3000);
      } catch (err: any) {
        setErrorMessage(err.message || "Impossible de charger les messages.");
      }
    },
    [
      user,
      setPinnedMessages,
      setMessages,
      lastFetchPartnerRef.current, // Supprimer immédiatement le point/badge de non lu sur la conversation ouverte
      setConversations,
      setTranslations,
      setFirstUnreadId,
      lastFetchPartnerRef,
      setShowJumpToUnread,
      setErrorMessage, // Une page pleine (50) laisse supposer qu'il reste de l'historique.
      setHasMoreMessages,
      messagesEndRef.current?.scrollIntoView,
    ]
  );

  // Charge la page d'historique précédente (plus ancienne) et conserve la
  // position de défilement pour éviter tout saut visuel.
  const loadOlderMessages = useCallback(async () => {
    if (!activePartnerId || loadingOlderRef.current || !hasMoreMessages) return;
    const thread = threadRef.current;
    const oldest = messages[0];
    if (!thread || !oldest) {
      setHasMoreMessages(false);
      return;
    }
    loadingOlderRef.current = true;
    setIsLoadingOlder(true);
    const prevHeight = thread.scrollHeight;
    const prevTop = thread.scrollTop;
    try {
      const res = await ApiService.getMessages(
        activePartnerId,
        String(oldest.created_at)
      );
      const older = res.messages || [];
      if (older.length === 0) {
        setHasMoreMessages(false);
        return;
      }
      setMessages((prev) => [...older, ...prev]);
      // Préfixage : on rétablit la position après l'ajout du DOM.
      requestAnimationFrame(() => {
        const el = threadRef.current;
        if (el) el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
      });
      if (older.length < 50) setHasMoreMessages(false);
    } catch {
      // Erreur silencieuse : l'utilisateur peut réessayer en remontant.
    } finally {
      loadingOlderRef.current = false;
      setIsLoadingOlder(false);
    }
  }, [
    activePartnerId,
    hasMoreMessages,
    messages,
    setIsLoadingOlder,
    setMessages,
    setHasMoreMessages,
    threadRef.current,
    loadingOlderRef.current,
    loadingOlderRef,
  ]);

  const handleThreadScroll = useCallback(() => {
    const el = threadRef.current;
    if (!el) return;
    // Déclenche le chargement quand on approche du haut du fil.
    if (el.scrollTop < 120) loadOlderMessages();
  }, [loadOlderMessages, threadRef.current]);

  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const isRealtimeConnected = useRealtimeConnected();
  const canPoll = isVisible && !isIdle && !isRealtimeConnected;
  const wasActiveRef = useRef(isVisible && !isIdle);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  useEffect(() => {
    const active = isVisible && !isIdle;
    if (!wasActiveRef.current && active) {
      if (activePartnerId) fetchMessages(activePartnerId);
      fetchConversations();
    }
    wasActiveRef.current = active;
  }, [isVisible, isIdle, activePartnerId, fetchConversations, fetchMessages]);

  useEffect(() => {
    // Filet de sécurité coupé dès que RealtimeService (SSE) est connecté,
    // que l'onglet est masqué ou que l'utilisateur est inactif (> 10 min).
    if (!canPoll) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (activePartnerId) fetchMessages(activePartnerId);
      fetchConversations();
    }, 300_000);
    return () => clearInterval(timer);
  }, [canPoll, activePartnerId, fetchConversations, fetchMessages]);

  // ── Temps réel (SSE) : nouveaux messages + indicateur de frappe ──
  useEffect(() => {
    const unsubscribe = RealtimeService.on((type, payload) => {
      if (type === "dm_message" && payload) {
        const fromActivePartner =
          activePartnerId !== null &&
          (String(payload.sender_id) === String(activePartnerId) ||
            (isGroupConv &&
              payload.conversation_id &&
              String(payload.conversation_id) === String(groupId)));
        const mine =
          payload.sender_id !== null &&
          user &&
          String(payload.sender_id) === String(user.id);
        if (fromActivePartner && !mine) {
          // Dédupliqué contre l'optimiste/le rafraîchissement par id
          setMessages((prev) => {
            if (prev.some((m) => String(m.id) === String(payload.id)))
              return prev;
            return [...prev, payload as unknown as DirectMessage];
          });
          // Marque lu côté serveur + purge les caches DM (rattrapage silencieux)
          ApiService.invalidateCache(`/dms/messages/${activePartnerId}`);
          ApiService.getMessages(activePartnerId).catch(() => {});
          ApiService.invalidateCache("/dms/conversations");
          fetchConversations();
          // Traduction automatique des messages entrants (si activée dans les Paramètres)
          // Les clés serveur sont en minuscules : comparer sans tenir compte de la casse
          const autoTranslateKey = (autoTranslateLang || "").toLowerCase();
          const hasStoredTranslation = autoTranslateKey
            ? Object.keys(
                payload.translations && typeof payload.translations === "object"
                  ? (payload.translations as Record<string, unknown>)
                  : {}
              ).some((k) => k.toLowerCase() === autoTranslateKey)
            : false;
          if (autoTranslateLang && !hasStoredTranslation) {
            const plain = htmlToPlainText(String(payload.content || ""));
            if (plain.trim()) {
              ApiService.translateText(plain, autoTranslateLang)
                .then((tr) => {
                  if (tr?.translation) {
                    setTranslations((prev) => ({
                      ...prev,
                      [String(payload.id)]: tr.translation,
                    }));
                    ApiService.saveMessageTranslation(
                      String(payload.id),
                      autoTranslateLang,
                      tr.translation,
                      (tr as any).detected_language
                    ).catch(() => {});
                  }
                })
                .catch(() => {});
            }
          }
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
          }, 60);
        } else if (!mine) {
          // Autre conversation : met à jour la liste (aperçu, tri, badge)
          ApiService.invalidateCache("/dms/");
          fetchConversations();
        }
      } else if (type === "dm_message_edited" && payload) {
        setMessages((prev) =>
          prev.map((m) =>
            String(m.id) === String(payload.id)
              ? {
                  ...m,
                  content:
                    typeof payload.content === "string"
                      ? payload.content
                      : m.content,
                  edited_at:
                    typeof payload.edited_at === "string"
                      ? payload.edited_at
                      : new Date().toISOString(),
                  is_edited: true,
                }
              : m
          )
        );
        fetchConversations();
      } else if (type === "dm_message_deleted" && payload) {
        // « Supprimé pour tout le monde » : retire le message (et son épingle)
        setMessages((prev) =>
          prev.filter((m) => String(m.id) !== String(payload.id))
        );
        setPinnedMessages((prev) =>
          prev.filter((p) => String(p.id) !== String(payload.id))
        );
      } else if (type === "group_updated" && payload) {
        // Ajout/retrait de membre, renommage, transfert d'admin ou suppression du groupe
        ApiService.invalidateCache("/dms/");
        fetchConversations();
        const gid = payload?.conversation_id;
        if (isGroupConv && gid && String(gid) === String(groupId)) {
          if (payload.action === "deleted") {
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
      } else if (type === "dm_typing" && payload) {
        const fromActivePartner =
          activePartnerId !== null &&
          (String(payload.user_id) === String(activePartnerId) ||
            (isGroupConv &&
              payload.conversation_id &&
              String(payload.conversation_id) === String(activePartnerId)));
        if (!fromActivePartner) return;
        if (typingHideTimeoutRef.current)
          clearTimeout(typingHideTimeoutRef.current);
        if (payload.typing === false) {
          setPartnerTyping(false);
        } else {
          setPartnerTyping(true);
          // Disparaît si aucun nouveau signal n'arrive (l'émetteur throttle à 2,5 s)
          typingHideTimeoutRef.current = setTimeout(
            () => setPartnerTyping(false),
            6000
          );
        }
      }
    });
    return () => {
      unsubscribe();
      if (typingHideTimeoutRef.current)
        clearTimeout(typingHideTimeoutRef.current);
    };
  }, [
    activePartnerId,
    user,
    fetchConversations,
    fetchMessages,
    isGroupConv,
    groupId,
    autoTranslateLang,
    setActiveGroupInfo,
    setTranslations,
    messagesEndRef.current?.scrollIntoView,
    setActivePartnerId,
    setActivePartner,
    setMessages,
    typingHideTimeoutRef.current, // Disparaît si aucun nouveau signal n'arrive (l'émetteur throttle à 2,5 s)
    typingHideTimeoutRef,
    setPartnerTyping,
    setPinnedMessages,
  ]);

  // Réinitialise l'indicateur de frappe quand on change de conversation
  useEffect(() => {
    setPartnerTyping((prev) => (prev ? false : prev));
  }, [activePartnerId, setPartnerTyping]);

  // Détails de groupe : rafraîchis à l'ouverture du menu, de la modale d'ajout
  // ou de la modale d'infos (le premier rendu peut précéder fetchConversations).
  useEffect(() => {
    setActiveGroupInfo(null);
  }, [activePartnerId, setActiveGroupInfo]);

  useEffect(() => {
    if (
      (!convMenuOpen && !addMembersOpen && !groupInfoOpen) ||
      !isGroupConv ||
      !groupId
    )
      return;
    let cancelled = false;
    ApiService.getGroup(groupId)
      .then((res) => {
        if (!cancelled && res?.group) setActiveGroupInfo(res.group);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    convMenuOpen,
    addMembersOpen,
    groupInfoOpen,
    isGroupConv,
    groupId,
    setActiveGroupInfo,
  ]);

  // Réglage « traduction automatique » des messages entrants (Paramètres → Messages)
  useEffect(() => {
    ApiService.getSettings()
      .then((res) => {
        const s: any = res?.settings || {};
        if (s.dm_auto_translate) {
          setAutoTranslateLang(
            s.dm_translate_lang ||
              browserToDeepLCode(navigator.language || "fr-FR")
          );
        }
      })
      .catch(() => {});
  }, [setAutoTranslateLang]);

  // Brouillon DM : restaure à l'ouverture de la conversation.
  // `editingMessage` n'est lu que comme garde : l'ajouter aux dépendances
  // rejouerait l'effet (et annulerait l'édition) à chaque clic sur « modifier ».
  // biome-ignore lint/correctness/useExhaustiveDependencies: restauration au changement de conversation, par contrat.
  useEffect(() => {
    if (!activePartnerId) return;
    try {
      const saved = localStorage.getItem(dmDraftKey(activePartnerId)) || "";
      if (!editingMessage) {
        setMessageInput(saved);
        richInputRef.current?.setHTML(saved);
      }
    } catch {}
    setScheduledAt("");
    setShowSchedule(false);
    setConvSearchOpen(false);
    setConvSearchQuery("");
    setConvSearchApiResults([]);
    // Les états « réponse » et « édition » ne doivent pas fuir entre conversations
    setReplyTo(null);
    setEditingMessage(null);
    setMentionQuery(null);
    // Livre : pièce jointe + sélecteur de publications réinitialisés
    setToolQuery(null);
    setAttachedPost(null);
    setBookPickerOpen(false);
    setBookPickerQuery("");
  }, [activePartnerId]);

  // Brouillon DM : sauvegarde différée 500 ms après la frappe
  useEffect(() => {
    if (!activePartnerId || editingMessage) return;
    if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    draftSaveTimer.current = setTimeout(() => {
      try {
        if (messagePlain.trim()) {
          localStorage.setItem(dmDraftKey(activePartnerId), messageInput);
          setDmDraftKeys((prev) =>
            prev.includes(dmDraftKey(activePartnerId))
              ? prev
              : [...prev, dmDraftKey(activePartnerId)]
          );
        } else {
          localStorage.removeItem(dmDraftKey(activePartnerId));
          setDmDraftKeys((prev) =>
            prev.filter((k) => k !== dmDraftKey(activePartnerId))
          );
        }
      } catch {}
    }, 500);
    return () => {
      if (draftSaveTimer.current) clearTimeout(draftSaveTimer.current);
    };
  }, [
    messageInput,
    messagePlain,
    activePartnerId,
    editingMessage,
    setDmDraftKeys,
    draftSaveTimer,
  ]);

  // SSE : épinglage/désépinglage temps réel des deux côtés
  useEffect(() => {
    const unsubscribe = RealtimeService.on((type, payload) => {
      if (type !== "dm_pin_updated" || !payload || !activePartnerId) return;
      ApiService.invalidateCache(`/v1/dms/messages/${activePartnerId}`);
      ApiService.getMessages(activePartnerId)
        .then((res) => setPinnedMessages(res.pinned_messages || []))
        .catch(() => {});
    });
    return unsubscribe;
  }, [activePartnerId, setPinnedMessages]);

  // Deep-link : /messages?partner=<id> (recherche globale) ou
  // /messages?conv=<id>&msg=<id> (permalien copié depuis le menu message).
  // La conversation visée est lue UNE fois, au montage : ajouter
  // `activePartnerId`/`fetchMessages` rejouerait le parsing à chaque
  // changement de conversation, alors que l'URL initiale ne change pas.
  // biome-ignore lint/correctness/useExhaustiveDependencies: parsing du deep-link au montage, par contrat.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const partner = params.get("conv") || params.get("partner");
      const msgId = params.get("msg");
      if (partner && !activePartnerId) {
        const pid = partner;
        setActivePartnerId(pid);
        setActivePartner({
          id: pid,
          username: String(pid).startsWith("group:") ? "Groupe" : `user-${pid}`,
        });
        if (msgId) setPendingMsgId(msgId);
        fetchMessages(pid);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!pendingMsgId || messages.length === 0) return;
    if (!messages.some((m) => String(m.id) === String(pendingMsgId))) return;
    const id = pendingMsgId;
    setPendingMsgId(null);
    setTimeout(() => {
      scrollToMessage(id);
      setHighlightedMessageId(id);
      setTimeout(
        () => setHighlightedMessageId((cur) => (cur === id ? null : cur)),
        2500
      );
    }, 120);
  }, [
    messages,
    pendingMsgId,
    scrollToMessage,
    setHighlightedMessageId,
    setPendingMsgId,
  ]);

  useEffect(() => {
    const q = convSearchQuery.trim();
    if (!convSearchOpen || !activePartnerId || q.length < 3) {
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
        setConvSearchApiResults(
          (res.messages || []).filter((m) => !known.has(String(m.id)))
        );
      } catch {
        setConvSearchApiResults([]);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [
    convSearchQuery,
    convSearchOpen,
    activePartnerId,
    messages,
    setConvSearchApiResults,
  ]);

  return {
    conversationsSeedConsumedRef,
    conversationsSeed,
    fetchConversations,
    fetchMessages,
    loadOlderMessages,
    handleThreadScroll,
    isVisible,
    isIdle,
    isRealtimeConnected,
    canPoll,
    wasActiveRef,
  };
}

export type MessagesPageData = ReturnType<typeof useMessagesPageData>;
