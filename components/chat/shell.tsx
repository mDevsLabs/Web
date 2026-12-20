"use client";

import { AlertCircleIcon, XIcon } from "@mdevs/icons";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentShell } from "@/components/agent/agent-shell";
import { AgentUpgradeDialog } from "@/components/agent/agent-upgrade-dialog";
import { PlanShell } from "@/components/plan/plan-shell";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useActiveChat } from "@/hooks/use-active-chat";
import { useAgentFlags } from "@/hooks/use-agent-flags";
import { useAgentMode } from "@/hooks/use-agent-mode";
import {
  initialArtifactData,
  useArtifact,
  useArtifactSelector,
} from "@/hooks/use-artifact";
import { useIsDesktopApp } from "@/hooks/use-is-desktop-app";
import { useSharedDraft } from "@/hooks/use-shared-draft";
import { useTier } from "@/hooks/use-tier";
import type { AgentMode } from "@/lib/agent/channel";
import { resolveChatExperience } from "@/lib/agent/mode-gate";
import { isInFlightChat } from "@/lib/chat/in-flight";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Artifact } from "./artifact";
import { ChatHeader } from "./chat-header";
import { DataStreamHandler } from "./data-stream-handler";
import { HomeModeSwitcher } from "./home-mode-switcher";
import { submitEditedMessage } from "./message-editor";
import { Messages } from "./messages";
import { MultimodalInput } from "./multimodal-input";
import { SecureChatGate } from "./secure-chat-gate";

export function ChatShell() {
  const pathname = usePathname();
  const router = useRouter();
  const isChatRoute = pathname === "/" || pathname?.startsWith("/chat");
  const { mode, setMode } = useAgentMode();
  const { isDesktop } = useIsDesktopApp();
  const { flags, tier: flagsTier } = useAgentFlags();
  // Tier indépendant de /api/agent/flags : useSettings est déjà chargé par le
  // compositeur (quota). Un échec de l'un des deux canaux ne doit plus forcer
  // un retour silencieux à Chat pour un abonné payant — le serveur arbitre.
  const { isFree: isSettingsFree, loaded: isSettingsTierLoaded } = useTier();
  const [agentUpgradeOpen, setAgentUpgradeOpen] = useState(false);

  // Le sélecteur est visible pour tout le monde, mais un utilisateur Free ne
  // peut pas activer Agent : la garde réelle reste côté serveur (plan_required),
  // ceci n'est que l'explication affichée.
  // Tier client = source chargée uniquement ; sinon null → pas de verrou client.

  const {
    chatId,
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    regenerate,
    addToolApprovalResponse,
    input,
    setInput,
    visibilityType,
    isLocked,
    isOwner,
    isReadonly,
    isSecure,
    isLoading,
    votes,
    currentModelId,
    setCurrentModelId,
    refreshChat,
    showCreditCardAlert,
    setShowCreditCardAlert,
    chatError,
    clearChatError,
  } = useActiveChat();

  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(
    null
  );
  // Les pièces jointes vivent dans le brouillon partagé (hooks/use-shared-draft)
  // et non dans un état local : ce store est monté au-dessus de ChatShell, donc
  // au-dessus de la bascule Chat ⇄ Agent, et survit au démontage du
  // compositeur. Un `useState` ici perdait les images à chaque bascule.
  const {
    attachments,
    consumePreserveRequest,
    requestPreserveDraft,
    setAttachments,
  } = useSharedDraft();
  const isArtifactVisible = useArtifactSelector((state) => state.isVisible);
  const { setArtifact } = useArtifact();

  const stopRef = useRef(stop);
  stopRef.current = stop;

  const prevChatIdRef = useRef(chatId);
  useEffect(() => {
    if (prevChatIdRef.current !== chatId) {
      const preserved = consumePreserveRequest();
      const memeFlux = isInFlightChat(chatId);
      prevChatIdRef.current = chatId;
      // L'envoi promeut l'accueil vers /chat/<id> sans changer de conversation.
      // Couper ici tronquait la réponse au milieu d'une phrase.
      if (!memeFlux) {
        stopRef.current();
        setArtifact(initialArtifactData);
        setEditingMessage(null);
        // Une bascule de mode conserve les pièces jointes ; tout autre changement
        // de conversation les purge, parce que des images choisies pour la
        // conversation A n'ont rien à faire dans la conversation B.
        if (!preserved) {
          setAttachments([]);
        }
      }
    }
  }, [chatId, consumePreserveRequest, setArtifact, setAttachments]);

  const handleEditMessage = useCallback(
    (msg: ChatMessage) => {
      const text = msg.parts
        ?.filter((p) => p.type === "text")
        .map((p) => p.text)
        .join("");
      setInput(text ?? "");
      setEditingMessage(msg);
    },
    [setInput]
  );

  const handleCancelEdit = useCallback(() => {
    setEditingMessage(null);
    setInput("");
  }, [setInput]);

  const handleSendEditedMessage = useCallback(async () => {
    if (!editingMessage) {
      return;
    }

    const msg = editingMessage;
    setEditingMessage(null);
    await submitEditedMessage({
      message: msg,
      regenerate,
      setMessages,
      text: input,
    });
    setInput("");
  }, [editingMessage, input, regenerate, setInput, setMessages]);

  if (!isChatRoute) {
    return null;
  }

  // La gate passe AVANT la branche Agent : une conversation sécurisée ne doit
  // jamais monter AgentShell (ni son compositeur) sans PIN.
  if (isLocked) {
    return (
      <SecureChatGate
        chatId={chatId}
        isOwner={isOwner}
        onUnlocked={refreshChat}
      />
    );
  }

  // Tier « connu » : au moins un canal (flags ou settings) a répondu. Tant que
  // rien n'est chargé — ou que tout a échoué — on ne verrouille PAS côté
  // client : la garde serveur (plan_required) fait foi à l'envoi.
  const knownTier =
    flagsTier ??
    (isSettingsTierLoaded ? (isSettingsFree ? "free" : "paid") : null);

  const experience = resolveChatExperience({
    agentEnabled: flags["agent.enabled"],
    isDesktop,
    mode,
    tier: knownTier,
  });

  const handleModeChange = (next: AgentMode) => {
    if (next === "may") {
      router.push("/may");
      return;
    }
    // Garde d'interface : un clic « Agent » depuis Chat peut être bloqué si le
    // flag est coupé ou si le tier CONNU est free sur le Web. Sur Desktop,
    // Agent et Plan locaux sont ouverts dès Free.
    const probe = resolveChatExperience({
      agentEnabled: flags["agent.enabled"],
      isDesktop,
      mode: next,
      tier: knownTier,
    });
    if (probe.status === "blocked") {
      handleBlockedAgentSelect();
      return;
    }
    if ((next === "agent" || next === "plan") && pathname !== "/") {
      requestPreserveDraft();
    }
    setMode(next);
    if ((next === "agent" || next === "plan") && pathname !== "/") {
      router.push("/");
    }
  };

  const handleBlockedAgentSelect = () => {
    if (!flags["agent.enabled"]) {
      toast.error("Agent est momentanément indisponible.");
      return;
    }
    setAgentUpgradeOpen(true);
  };

  if (experience.status === "plan") {
    return (
      <>
        <PlanShell
          onBlockedAgentSelect={handleBlockedAgentSelect}
          onModeChange={handleModeChange}
        />
        <AgentUpgradeDialog
          onOpenChange={setAgentUpgradeOpen}
          open={agentUpgradeOpen}
        />
      </>
    );
  }

  if (experience.status === "agent") {
    const fromCode =
      typeof window !== "undefined" &&
      !isDesktop &&
      new URLSearchParams(window.location.search).get("source") === "code";
    return (
      <>
        {fromCode ? (
          <div className="mx-auto mt-3 w-full max-w-3xl px-3">
            <div className="surface-muted flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                <strong className="text-foreground">
                  mAI Code est intégré à Agent et Plan :
                </strong>{" "}
                sur le Web, Agent s&apos;exécute dans le Cloud (APIs et MCP,
                sans VM). Téléchargez{" "}
                <strong className="text-foreground">mAI Desktop</strong> pour
                l&apos;exécution locale (fichiers, terminal PTY, Git, LSP).
              </span>
              <a
                className="font-medium text-primary underline underline-offset-2"
                href="/site/downloads"
              >
                Télécharger mAI Desktop
              </a>
            </div>
          </div>
        ) : null}
        <AgentShell onBlockedAgentSelect={handleBlockedAgentSelect} />
        <AgentUpgradeDialog
          onOpenChange={setAgentUpgradeOpen}
          open={agentUpgradeOpen}
        />
      </>
    );
  }

  return (
    <>
      <div className="flex h-[100dvh] w-full flex-row overflow-hidden supports-[height:100dvh]:h-[100dvh]">
        <div
          className={cn(
            "flex min-w-0 flex-col bg-sidebar transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,1)]",
            isArtifactVisible ? "w-full md:w-[40%]" : "w-full",
            isArtifactVisible && "hidden md:flex"
          )}
        >
          <ChatHeader
            chatId={chatId}
            isReadonly={isReadonly}
            isSecure={isSecure}
            selectedVisibilityType={visibilityType}
          />

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background md:rounded-tl-[12px] md:border-t md:border-l md:border-border/40">
            {/* Le sélecteur Chat | Agent n'est plus une rangée autonome : il
                est rendu par la pile d'accueil (via `modeSwitcher`), à la
                même place que sur l'accueil Agent, et seulement quand
                l'accueil est affiché (aucune conversation). */}
            <Messages
              addToolApprovalResponse={addToolApprovalResponse}
              chatId={chatId}
              isArtifactVisible={isArtifactVisible}
              isLoading={isLoading}
              isReadonly={isReadonly}
              messages={messages}
              modeSwitcher={
                messages.length === 0 && !isLoading ? (
                  <HomeModeSwitcher
                    mode={
                      experience.status === "blocked" ||
                      experience.status === "may"
                        ? "chat"
                        : experience.status
                    }
                    onBlockedAgentSelect={handleBlockedAgentSelect}
                    onModeChange={handleModeChange}
                  />
                ) : null
              }
              onEditMessage={handleEditMessage}
              regenerate={regenerate}
              selectedModelId={currentModelId}
              setMessages={setMessages}
              status={status}
              votes={votes}
            />

            {chatError ? (
              <div
                className={cn(
                  "mx-auto mb-2 flex w-full max-w-3xl items-start gap-2.5 px-3 md:px-4"
                )}
                role="alert"
              >
                <div
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm shadow-xs",
                    chatError.isQuotaOrLimit
                      ? "border-warning/40 bg-warning/10 text-warning"
                      : "border-destructive/40 bg-destructive/10 text-destructive"
                  )}
                >
                  <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-medium leading-snug text-foreground">
                      {chatError.message}
                    </p>
                    {chatError.isQuotaOrLimit ? (
                      <Link
                        className="inline-flex text-xs font-medium underline underline-offset-4 hover:opacity-80"
                        href="/settings#usage"
                      >
                        Voir ma consommation et mon forfait
                      </Link>
                    ) : null}
                  </div>
                  <button
                    aria-label="Fermer l'alerte"
                    className="shrink-0 rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    onClick={clearChatError}
                    type="button"
                  >
                    <XIcon className="size-4" />
                  </button>
                </div>
              </div>
            ) : null}

            {/* Barre de message collante en bas : mêmes largeur (max-w-3xl),
                paddings et bordure supérieure que la barre d'Agent, pour que
                l'accueil des deux modes partage le même gabarit. */}
            <div className="sticky bottom-0 z-30 mx-auto flex w-full max-w-3xl gap-2 border-t border-border/10 bg-background px-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-2 md:px-4 md:pb-[calc(env(safe-area-inset-bottom)+1rem)] md:pt-3 supports-[padding:env(safe-area-inset-bottom)]:pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
              {!isReadonly && (
                <MultimodalInput
                  attachments={attachments}
                  chatId={chatId}
                  editingMessage={editingMessage}
                  input={input}
                  isLoading={isLoading}
                  messages={messages}
                  onCancelEdit={handleCancelEdit}
                  onModelChange={setCurrentModelId}
                  selectedModelId={currentModelId}
                  selectedVisibilityType={visibilityType}
                  sendMessage={
                    editingMessage ? handleSendEditedMessage : sendMessage
                  }
                  setAttachments={setAttachments}
                  setInput={setInput}
                  setMessages={setMessages}
                  status={status}
                  stop={stop}
                />
              )}
            </div>
          </div>
        </div>

        <Artifact
          addToolApprovalResponse={addToolApprovalResponse}
          attachments={attachments}
          chatId={chatId}
          input={input}
          isReadonly={isReadonly}
          messages={messages}
          regenerate={regenerate}
          selectedModelId={currentModelId}
          selectedVisibilityType={visibilityType}
          sendMessage={sendMessage}
          setAttachments={setAttachments}
          setInput={setInput}
          setMessages={setMessages}
          status={status}
          stop={stop}
          votes={votes}
        />
      </div>

      <DataStreamHandler />

      <AgentUpgradeDialog
        onOpenChange={setAgentUpgradeOpen}
        open={agentUpgradeOpen}
      />

      <AlertDialog
        onOpenChange={setShowCreditCardAlert}
        open={showCreditCardAlert}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Service momentanément indisponible
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cette fonctionnalité n&apos;est pas disponible pour le moment.
              Réessayez dans un instant.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Fermer</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
