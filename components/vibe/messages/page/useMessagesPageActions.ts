import type React from "react";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import { sanitizeRichHtml } from "@/components/vibe/common/richSanitizer";
import { dmDraftKey } from "@/components/vibe/messages";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import type { DirectMessage, DMConversation } from "@/lib/vibe/types/vibe";
import type { MessagesPageData } from "./useMessagesPageData";
import type { MessagesPageStateCore } from "./useMessagesPageState";

/**
 * Actions du composeur, de la recherche et de la modération : elles reçoivent
 * l'état et les chargeurs, et ne conservent rien entre deux rendus.
 */
export function useMessagesPageActions(
  state: MessagesPageStateCore,
  data: MessagesPageData
) {
  const {
    user,
    mediaBytesLimit,
    mediaLimitLabel,
    setConversations,
    activePartnerId,
    setActivePartnerId,
    setActivePartner,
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
    playMotion,
    setErrorMessage,
    setPlusMenuOpen,
    editingMessage,
    setEditingMessage,
    replyTo,
    setReplyTo,
    isGeneratingSuggestion,
    setIsGeneratingSuggestion,
    setCustomPresetOpen,
    setConvMenuOpen,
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
    activeConv,
    isGroupConv,
    groupId,
    isBookConv,
    bookId,
    setDmDraftKeys,
    activePartnerBlocked,
    setSearchQuery,
    setSearchResults,
    setIsSearchingUsers,
    messagesEndRef,
    fileInputRef,
    richInputRef,
    searchDebounceRef,
    lastTypingSentRef,
    isListening,
    stopListening,
    resetTranscript,
    confirmInput,
  } = state;
  const { fetchConversations, fetchMessages } = data;

  const handleSelectConversation = (conv: DMConversation) => {
    haptics.light();
    setActivePartnerId(conv.partner_id);
    setActivePartner({
      avatar_url: conv.partner_avatar_url,
      display_name: conv.partner_display_name,
      id: conv.partner_id,
      username: conv.partner_username,
    });
    // Supprimer immédiatement le badge/point de non lu au clic
    setConversations((prev) =>
      prev.map((c) =>
        String(c.partner_id) === String(conv.partner_id)
          ? { ...c, unread_count: 0 }
          : c
      )
    );
    setConvMenuOpen(false);
    setErrorMessage(null);
    setAttachedMediaList([]);
    fetchMessages(conv.partner_id);
  };

  const handleToolbarCommand = (
    cmd: "bold" | "italic" | "underline" | "strikeThrough"
  ) => {
    richInputRef.current?.execCommand(cmd);
  };

  const handleInsertLink = async () => {
    const url = await confirmInput({
      confirmLabel: "Insérer",
      input: { maxLength: 500, placeholder: "https://…", type: "url" },
      message: "Saisissez l’URL à insérer dans le message.",
      title: "Insérer un lien",
    });
    if (url) richInputRef.current?.insertLink(url);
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

  const handleStartConversationWith = (u: {
    id: string | number;
    username: string;
    display_name?: string;
    avatar_url?: string;
  }) => {
    haptics.light();
    setActivePartnerId(u.id);
    setActivePartner(u);
    setMessages([]);
    setSearchQuery("");
    setSearchResults([]);
    setErrorMessage(null);
    setAttachedMediaList([]);
    fetchMessages(u.id);
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const currentBytes = attachedMediaList.reduce((acc, m) => acc + m.size, 0);
    const newBytes = files.reduce((acc, f) => acc + f.size, 0);

    if (currentBytes + newBytes > mediaBytesLimit) {
      setErrorMessage(
        `La taille totale des médias dépasse la limite de ${mediaLimitLabel} (sélection : ${((currentBytes + newBytes) / (1024 * 1024)).toFixed(1)} Mo).`
      );
      return;
    }

    for (const f of files) {
      if (
        !f.type.startsWith("image/") &&
        !f.type.startsWith("video/") &&
        !f.type.startsWith("application/") &&
        f.type !== "text/plain"
      ) {
        setErrorMessage(`Type de fichier non pris en charge : ${f.name}`);
        return;
      }
    }

    setIsUploading(true);
    setErrorMessage(null);

    try {
      for (const file of files) {
        const res = await ApiService.uploadFile(file);
        if (res.url) {
          const type: "image" | "video" | "document" = file.type.startsWith(
            "video/"
          )
            ? "video"
            : file.type.startsWith("image/")
              ? "image"
              : "document";
          setAttachedMediaList((prev) => [
            ...prev,
            { fileName: file.name, size: file.size, type, url: res.url },
          ]);
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erreur lors de l’envoi des fichiers.");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  /** Heartbeat « en train d'écrire » : throttlé à 2,5 s pendant la saisie. */
  const notifyTyping = () => {
    if (!activePartnerId || activePartnerBlocked) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      // Groupe : on diffuse via conversation_id "group:<uuid>".
      ApiService.sendTyping(
        activePartnerId,
        true,
        isGroupConv ? String(activePartnerId) : undefined
      ).catch(() => {});
    }
  };

  /** Callback du composeur riche : mémorise le HTML + le texte brut. */
  const handleRichInputChange = (html: string, text: string) => {
    setMessageInput(html);
    setMessagePlain(text);
    // Autocomplétion @mention dans les groupes (dernier mot commençant par @)
    if (isGroupConv) {
      const mq = /@([a-zA-Z0-9_]{0,30})$/.exec(text);
      setMentionQuery(mq ? mq[1] : null);
    } else if (mentionQuery !== null) {
      setMentionQuery(null);
    }
    // Commande « / » dans une conversation de Livre (joindre une publication)
    if (isBookConv) {
      const tq = /(?:^|\s)\/([a-zA-Z0-9_]{0,30})$/.exec(text);
      setToolQuery(tq ? tq[1] : null);
    } else if (toolQuery !== null) {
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
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                content: newHtml,
                edited_at: new Date().toISOString(),
                is_edited: true,
              }
            : m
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
        setErrorMessage(err.message || "Impossible de modifier le message.");
        if (activePartnerId) fetchMessages(activePartnerId);
      } finally {
        setIsSending(false);
      }
      return;
    }

    const safeHtml = sanitizeRichHtml(messageInput);
    const mediaUrls = attachedMediaList.map((m) => m.url).join(" ");
    const textToSend = mediaUrls
      ? `${safeHtml.trim()}${safeHtml.trim() ? "<br>" : ""}${mediaUrls}`.trim()
      : safeHtml.trim();

    if (
      !messagePlain.trim() ||
      !activePartnerId ||
      isSending ||
      activePartnerBlocked
    )
      return;

    // Conversations de groupe : envoi via conversation_id "group:<uuid>"
    if (isGroupConv && groupId) {
      setIsSending(true);
      setErrorMessage(null);
      try {
        await ApiService.sendMessage(
          undefined as unknown as number,
          textToSend,
          replyTo && !String(replyTo.id).startsWith("temp")
            ? String(replyTo.id)
            : undefined,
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
        setErrorMessage(
          err.message || "Impossible d'envoyer le message au groupe."
        );
      } finally {
        setIsSending(false);
      }
      return;
    }

    // Cesse l'indicateur de frappe dès l'envoi
    lastTypingSentRef.current = 0;
    ApiService.sendTyping(
      activePartnerId,
      false,
      isGroupConv ? String(activePartnerId) : undefined
    ).catch(() => {});

    if (isListening) {
      stopListening();
      resetTranscript();
    }

    const tempId = Date.now().toString();
    const optimisticMsg: DirectMessage = {
      content: textToSend,
      conversation_id: "temp",
      created_at: new Date().toISOString(),
      id: tempId,
      is_read: false,
      recipient_id: String(activePartnerId),
      sender_id: user ? String(user.id) : "me",
      sender_username: user?.username || "me",
    };

    // Envoi programmé : la date doit être future
    let sendAtIso: string | undefined;
    if (scheduledAt) {
      const ts = Date.parse(scheduledAt);
      if (Number.isNaN(ts) || ts <= Date.now()) {
        setErrorMessage("La date d'envoi programmé doit être dans le futur.");
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setIsSending(false);
        return;
      }
      sendAtIso = new Date(ts).toISOString();
    }

    setMessages((prev) => [...prev, optimisticMsg]);
    richInputRef.current?.clear();
    setAttachedMediaList([]);
    setIsSending(true);
    setErrorMessage(null);

    try {
      await ApiService.sendMessage(
        activePartnerId,
        textToSend,
        replyTo && !String(replyTo.id).startsWith("temp")
          ? String(replyTo.id)
          : undefined,
        sendAtIso
      );
      setReplyTo(null);
      // Brouillon consommé + programmation réinitialisée
      try {
        localStorage.removeItem(dmDraftKey(activePartnerId));
        setDmDraftKeys((prev) =>
          prev.filter((k) => k !== dmDraftKey(activePartnerId))
        );
      } catch {}
      setScheduledAt("");
      setShowSchedule(false);
      haptics.success();
      playMotion("success");
      setJustSent(true);
      setTimeout(() => setJustSent(false), 1200);
      fetchMessages(activePartnerId);
      fetchConversations();
    } catch (err: any) {
      haptics.error();
      playMotion("error");
      setErrorMessage(err.message || "Impossible d’envoyer le message.");
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      setIsSending(false);
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  };

  // ── Mentions @ : autocomplétion (membres du groupe) ──
  const mentionSuggestions =
    isGroupConv && mentionQuery !== null
      ? (activeConv?.members || [])
          .filter((mm) => String(mm.user_id) !== String(user?.id))
          .filter(
            (mm) =>
              mentionQuery === "" ||
              mm.username.toLowerCase().startsWith(mentionQuery.toLowerCase())
          )
          .slice(0, 6)
      : [];

  const handleInsertMention = (username: string) => {
    try {
      // Supprime la requête tapée (« @xxx ») puis insère la mention complète
      for (let i = 0; i < (mentionQuery?.length || 0) + 1; i++) {
        document.execCommand("delete", false);
      }
    } catch {}
    richInputRef.current?.insertText(`@${username} `);
    setMentionQuery(null);
  };

  // ── Livre : commande « / » → sélecteur des publications du Livre ──
  const openBookPostPicker = () => {
    try {
      // Supprime la requête tapée (« /xxx ») comme pour les mentions
      for (let i = 0; i < (toolQuery?.length || 0) + 1; i++) {
        document.execCommand("delete", false);
      }
    } catch {}
    setToolQuery(null);
    setBookPickerOpen(true);
    setBookPickerQuery("");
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
      ? bookPickerPosts.filter((p) => {
          const plain = htmlToPlainText(p.content || "").toLowerCase();
          return (
            plain.includes(q) ||
            String(p.username || "")
              .toLowerCase()
              .includes(q)
          );
        })
      : bookPickerPosts;
    return list.slice(0, 20);
  })();

  const handleGenerateSuggestion = async (
    preset: "improve" | "shorten" | "extend" | "tone" | "custom" = "improve",
    customPrompt?: string
  ) => {
    if (!activePartnerId || isGeneratingSuggestion) return;
    if (!messagePlain.trim()) {
      setErrorMessage(
        "Veuillez d'abord écrire un texte dans la bulle de message pour que mAI puisse l'améliorer."
      );
      return;
    }
    if (preset === "custom" && !customPrompt?.trim()) {
      setCustomPresetOpen(true);
      setPlusMenuOpen(false);
      return;
    }
    setIsGeneratingSuggestion(true);
    setErrorMessage(null);
    setCustomPresetOpen(false);
    try {
      const res = await ApiService.generateDMReply(
        activePartnerId,
        messagePlain.trim(),
        preset,
        customPrompt?.trim() || undefined
      );
      if (res?.suggestion) {
        const clean = res.suggestion
          .replace(/User Safety:\s*safe\.?/gi, "")
          .replace(/^User Safety:[^\n]*\n*/gi, "")
          .trim();
        if (clean) {
          setMessageInput(clean);
          richInputRef.current?.setHTML(clean);
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || "mAI n’a pas pu améliorer le message.");
    } finally {
      setIsGeneratingSuggestion(false);
    }
  };

  const formatTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  return {
    handleSelectConversation,
    handleToolbarCommand,
    handleInsertLink,
    handleSearchUsers,
    handleStartConversationWith,
    handleAttachFiles,
    notifyTyping,
    handleRichInputChange,
    handleSendMessage,
    mentionSuggestions,
    handleInsertMention,
    openBookPostPicker,
    filteredBookPickerPosts,
    handleGenerateSuggestion,
    formatTime,
  };
}

export type MessagesPageActions = ReturnType<typeof useMessagesPageActions>;
