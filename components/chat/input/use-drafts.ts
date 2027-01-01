"use client";

import type { Dispatch, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSettings } from "@/hooks/use-settings";
import type { ToolId } from "@/lib/ai/tools/config";
import { isChatToolId } from "@/lib/ai/tools/ids";
import {
  clearDraft,
  draftKeyForChatId,
  draftScopeForIdentity,
  loadDraft,
  NEW_CHAT_DRAFT_KEY,
  resolveNewChatDraftKey,
  saveDraft,
} from "@/lib/chat/drafts";
import type { PendingQuotedMessage } from "@/lib/chat/quoted-message";
import { MAI_PENDING_ATTACHMENT_KEY } from "@/lib/constants";
import type { Attachment } from "@/lib/types";

const RESTORE_DEBOUNCE_MS = 200;

// Persistance du brouillon de saisie : exclusivement locale au navigateur.
//
// Contrats :
// - un brouillon par conversation (`mai.draft:v1:<chatId>`), le contexte de
//   création d'une nouvelle conversation ayant sa clé dédiée — jamais de
//   restauration croisée entre chats ;
// - restauration UNIQUEMENT si le compositeur est vide : le brouillon ne
//   masque jamais une saisie en cours (navigation vers un chat où l'utilisateur
//   vient de taper du texte) ;
// - sauvegarde débounée à chaque frappe, suppression nette après envoi
//   (clearDraft + clearLocalStorageInput).
export function useDrafts(params: {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  setPendingTools: (tools: ToolId[]) => void;
  setQuotedMessage?: Dispatch<SetStateAction<PendingQuotedMessage | null>>;
  isNewChatInput: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const {
    chatId,
    input,
    setInput,
    setAttachments,
    setPendingTools,
    setQuotedMessage,
    isNewChatInput,
  } = params;

  // Clé namespacée par COMPTE et conversation. Le scope vient de la session
  // (e-mail ou nom d'utilisateur haché) ; tant qu'il n'est pas connu, on
  // n'écrit ni ne lit aucun brouillon — jamais de clé partagée entre comptes.
  const { data: settingsData } = useSettings({
    revalidateIfStale: false,
    revalidateOnFocus: false,
  });
  const draftScope = useMemo(() => {
    const identity =
      settingsData?.user?.email || settingsData?.user?.username || "";
    return identity ? draftScopeForIdentity(identity) : null;
  }, [settingsData]);
  const draftKey = draftScope
    ? isNewChatInput
      ? resolveNewChatDraftKey(draftScope)
      : draftKeyForChatId(chatId, draftScope)
    : null;

  // Restauration unique par clé : au montage et à chaque changement de
  // conversation (navigation SPA incluse), contrairement à l'ancien
  // comportement gelé au premier montage.
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!draftKey) {
      return;
    }
    if (restoredKeyRef.current === draftKey) {
      return;
    }
    restoredKeyRef.current = draftKey;

    // setState dans l'effet : volontairement après peinture pour laisser le
    // changement de page s'afficher d'abord. Une garde sur ref suffit — l'effet
    // ne se réexécute qu'au changement de chatId.
    const timer = setTimeout(() => {
      setInput((current) => {
        // Une saisie déjà présente (ex. l'utilisateur a commencé à écrire
        // avant la fin de l'hydratation) ne doit jamais être écrasée.
        if (current.trim()) {
          return current;
        }
        return loadDraft(draftKey);
      });
    }, RESTORE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draftKey, setInput]);

  // Sauvegarde débounée : chaque conversation écrit UNIQUEMENT dans sa propre
  // clé. La clé capturée au moment de l'effet protège contre une écriture
  // tardive dans la clé d'un chat quitté (course de navigation), et le flush
  // au démontage / pagehide préserve la dernière frappe (BUG-20).
  const latestDraftRef = useRef<{ key: string; value: string } | null>(null);
  useEffect(() => {
    if (!draftKey) {
      latestDraftRef.current = null;
      return;
    }
    latestDraftRef.current = { key: draftKey, value: input };
    const timer = setTimeout(() => {
      saveDraft(draftKey, input);
    }, RESTORE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      saveDraft(draftKey, input);
    };
  }, [draftKey, input]);

  useEffect(() => {
    const flush = () => {
      if (latestDraftRef.current) {
        saveDraft(latestDraftRef.current.key, latestDraftRef.current.value);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Handoff Cloud -> chat : consommer la pièce jointe en attente
  // (sessionStorage), une seule fois par montage du compositeur.
  const didConsumePendingAttachmentRef = useRef(false);
  useEffect(() => {
    if (!isNewChatInput || didConsumePendingAttachmentRef.current) {
      return;
    }
    if (typeof window === "undefined") {
      return;
    }
    didConsumePendingAttachmentRef.current = true;
    try {
      const raw = sessionStorage.getItem(MAI_PENDING_ATTACHMENT_KEY);
      if (!raw) {
        return;
      }
      sessionStorage.removeItem(MAI_PENDING_ATTACHMENT_KEY);
      const pending = JSON.parse(raw) as {
        mediaType?: string;
        name?: string;
        prompt?: string;
        quotedMessage?: PendingQuotedMessage;
        tools?: unknown;
        url?: string;
      };
      if (pending.url && pending.name) {
        setAttachments((prev) => [
          ...prev,
          {
            contentType: pending.mediaType ?? "",
            name: pending.name ?? "",
            url: pending.url ?? "",
          } satisfies Attachment,
        ]);
      }
      if (Array.isArray(pending.tools)) {
        setPendingTools(pending.tools.filter(isChatToolId));
      }
      if (
        setQuotedMessage &&
        pending.quotedMessage &&
        pending.quotedMessage.source === "may" &&
        typeof pending.quotedMessage.excerpt === "string"
      ) {
        setQuotedMessage(pending.quotedMessage);
      }
      if (pending.prompt) {
        setInput(pending.prompt);
      }
    } catch (error) {
      console.warn(
        "[chat-draft] Pièce jointe en attente illisible :",
        error instanceof Error ? error.message : error
      );
    }
  }, [
    isNewChatInput,
    setInput,
    setAttachments,
    setPendingTools,
    setQuotedMessage,
  ]);

  // Efface le brouillon de la conversation courante (après envoi). Expose
  // également un effacement de l'ancienne clé de compatibilité si un
  // navigateur en porte encore une.
  const clearCurrentDraft = useCallback(() => {
    if (draftKey) {
      clearDraft(draftKey);
    }
    // Ancienne clé globale : on la supprime, jamais on ne la lit.
    clearDraft(NEW_CHAT_DRAFT_KEY);
  }, [draftKey]);

  return {
    clearCurrentDraft,
    draftKey,
  };
}
