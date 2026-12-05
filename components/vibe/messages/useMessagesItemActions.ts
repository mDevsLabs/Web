import type React from "react";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";
import { toVibeAbsoluteUrl } from "@/components/vibe/router";
import { ApiService, browserToDeepLCode } from "@/lib/vibe/services/api";
import { type HapticType, haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type { DirectMessage, DMConversation } from "@/lib/vibe/types/vibe";

export interface UseMessagesItemActionsParams {
  activePartnerId: string | number | null;
  confirm: (opts: {
    confirmLabel?: string;
    message: string;
    title: string;
    tone?: "danger" | "default";
  }) => Promise<boolean>;
  fetchMessages: (partnerId: string | number) => void;
  forwardingMessage: DirectMessage | null;
  messages: DirectMessage[];
  pinnedMessages: DirectMessage[];
  playMotion: (type?: HapticType) => void;
  setActionMenuFor: React.Dispatch<React.SetStateAction<string | null>>;
  setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setForwardingMessage: React.Dispatch<
    React.SetStateAction<DirectMessage | null>
  >;
  setMessages: React.Dispatch<React.SetStateAction<DirectMessage[]>>;
  setPinnedMessages: React.Dispatch<React.SetStateAction<DirectMessage[]>>;
  setTranslateLang: React.Dispatch<React.SetStateAction<string>>;
  setTranslatePickerFor: React.Dispatch<React.SetStateAction<string | null>>;
  setTranslatingIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setTranslations: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  translateLang: string;
  translations: Record<string, string>;
}

export function useMessagesItemActions({
  activePartnerId,
  confirm,
  fetchMessages,
  forwardingMessage,
  messages,
  pinnedMessages,
  playMotion,
  setActionMenuFor,
  setErrorMessage,
  setForwardingMessage,
  setMessages,
  setPinnedMessages,
  setTranslateLang,
  setTranslatePickerFor,
  setTranslatingIds,
  setTranslations,
  translateLang,
  translations,
}: UseMessagesItemActionsParams) {
  const handleDeleteMessage = async (m: DirectMessage) => {
    setActionMenuFor(null);
    const ok = await confirm({
      confirmLabel: "Supprimer",
      message: "Le message sera supprimé pour tout le monde.",
      title: "Supprimer ce message ?",
      tone: "danger",
    });
    if (!ok) return;
    const snapshot = messages;
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
    setPinnedMessages((prev) =>
      prev.filter((p) => String(p.id) !== String(m.id))
    );
    try {
      await ApiService.deleteMessage(String(m.id));
    } catch (err: any) {
      setMessages(snapshot);
      setErrorMessage(err.message || "Impossible de supprimer le message.");
    }
  };

  /** Traduction d'un message (langue cible choisie ou langue par défaut), mémorisée côté serveur. */
  const handleTranslateMessage = async (
    m: DirectMessage,
    targetLang?: string
  ) => {
    setActionMenuFor(null);
    setTranslatePickerFor(null);
    if (translations[m.id] && !targetLang) return;
    const target = (
      targetLang ||
      translateLang ||
      browserToDeepLCode(navigator.language || "fr-FR")
    ).toUpperCase();
    if (targetLang) {
      setTranslateLang(target);
      try {
        localStorage.setItem("vibe_dm_translate_lang", target);
      } catch {}
    }
    setTranslatingIds((prev) => new Set(prev).add(String(m.id)));
    try {
      const plain = htmlToPlainText(m.content);
      const res = await ApiService.translateText(plain, target);
      if (res?.translation) {
        setTranslations((prev) => ({ ...prev, [m.id]: res.translation }));
        haptics.success();
        // Mémorisation serveur (survit au rechargement, partagée entre appareils)
        ApiService.saveMessageTranslation(
          String(m.id),
          target,
          res.translation,
          (res as any).detected_language
        ).catch(() => {});
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Traduction impossible.");
    } finally {
      setTranslatingIds((prev) => {
        const next = new Set(prev);
        next.delete(String(m.id));
        return next;
      });
    }
  };

  /** Supprime le message pour soi uniquement (les autres membres le conservent). */
  const handleHideMessage = async (m: DirectMessage) => {
    setActionMenuFor(null);
    const snapshot = messages;
    setMessages((prev) => prev.filter((x) => String(x.id) !== String(m.id)));
    setPinnedMessages((prev) =>
      prev.filter((p) => String(p.id) !== String(m.id))
    );
    try {
      await ApiService.hideMessage(String(m.id));
      haptics.success();
    } catch (err: any) {
      setMessages(snapshot);
      setErrorMessage(err.message || "Impossible de masquer le message.");
    }
  };

  /** Copie le permalien du message (?conv=…&msg=…) dans le presse-papiers. */
  const handleCopyMessageLink = async (m: DirectMessage) => {
    setActionMenuFor(null);
    try {
      const url = toVibeAbsoluteUrl(
        `/messages?conv=${encodeURIComponent(String(activePartnerId))}&msg=${m.id}`
      );
      await navigator.clipboard.writeText(url);
      haptics.success();
      NotificationService.showInAppToast(
        "Copié",
        "Lien du message copié dans le presse-papiers.",
        "success"
      );
    } catch {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        "Impossible de copier le lien du message.",
        "error"
      );
    }
  };

  /** Épingle / désépingle un message (max 3 par conversation). */
  const handleTogglePin = async (m: DirectMessage) => {
    setActionMenuFor(null);
    if (!activePartnerId) return;
    const isPinned = pinnedMessages.some((p) => String(p.id) === String(m.id));
    try {
      if (isPinned) {
        await ApiService.unpinMessage(activePartnerId, String(m.id));
        setPinnedMessages((prev) =>
          prev.filter((p) => String(p.id) !== String(m.id))
        );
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

  const handleToggleReaction = async (m: DirectMessage, emoji: string) => {
    if (String(m.id).startsWith("temp")) return;
    setActionMenuFor(null);
    // Mise à jour optimiste
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== m.id) return msg;
        const reactions: { emoji: string; count: number; mine: boolean }[] = [
          ...((msg as any).reactions || []),
        ];
        const g = reactions.find((r) => r.emoji === emoji);
        if (g) {
          if (g.mine) {
            g.count -= 1;
            g.mine = false;
            if (g.count <= 0) g.count = 0;
            playMotion("unlike");
          } else {
            g.count += 1;
            g.mine = true;
            playMotion("like");
          }
        } else {
          reactions.push({ count: 1, emoji, mine: true });
          playMotion("like");
        }
        return {
          ...msg,
          reactions: reactions.filter((r) => r.count > 0),
        } as any;
      })
    );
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
      NotificationService.showInAppToast(
        "Copié",
        "Message copié dans le presse-papiers.",
        "success"
      );
    } catch {
      haptics.error();
      NotificationService.showInAppToast(
        "Erreur",
        "Impossible de copier le message.",
        "error"
      );
    }
  };

  const handleForwardTo = async (conv: DMConversation) => {
    if (!forwardingMessage) return;
    try {
      await ApiService.sendMessage(
        conv.is_group ? (undefined as unknown as number) : conv.partner_id,
        forwardingMessage.content,
        undefined,
        undefined,
        conv.is_group ? conv.partner_id : undefined,
        { message_id: String(forwardingMessage.id) }
      );
      setForwardingMessage(null);
      NotificationService.showInAppToast(
        "Transféré",
        "Le message a été transféré.",
        "success"
      );
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Erreur",
        err.message || "Erreur lors du transfert.",
        "error"
      );
    }
  };

  return {
    handleCopyMessage,
    handleCopyMessageLink,
    handleDeleteMessage,
    handleForwardTo,
    handleHideMessage,
    handleTogglePin,
    handleToggleReaction,
    handleTranslateMessage,
  };
}
