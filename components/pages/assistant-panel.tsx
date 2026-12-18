"use client";

import { useChat } from "@ai-sdk/react";
import {
  AtSignIcon,
  ChevronDownIcon,
  FileTextIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "@mdevs/icons";
import { DefaultChatTransport, type UIMessage } from "ai";
import { motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { MessageResponse } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { ArrowUpIcon, SparklesIcon, StopIcon } from "@/components/chat/icons";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { MessageReasoning } from "@/components/chat/message-reasoning";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { chatModels, DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import {
  buildPagePromptWithMentions,
  extractPageMentionOptions,
  type PageMentionItem,
  splitPagePromptMentions,
} from "@/lib/pages/mentions";
import type { SelectionAnchor } from "@/lib/pages/text";
import type {
  PageIntent,
  PageMessageView,
  PageProposalView,
  PageUpdatedEvent,
} from "@/lib/pages/types";
import { cn, fetcher } from "@/lib/utils";

type AssistantPanelProps = {
  accountModelId?: string | null;
  messages: PageMessageView[];
  modelId: string | null;
  onModelChange: (modelId: string) => void;
  onProposal: (proposal: PageProposalView) => void;
  onPromptSaved: (prompt: string) => void;
  onUpdated: (event: PageUpdatedEvent) => void;
  pageContent?: string;
  pageId: string;
  pageTitle?: string;
  pendingProposals: PageProposalView[];
  prompt: string;
  revision: number;
  selection: string;
  /** Ancrage de la sélection dans le contenu : transmis pour cibler la bonne occurrence. */
  selectionAnchor: SelectionAnchor | null;
};

interface PageSlashCommand {
  command: string;
  description: string;
  intent: PageIntent;
  label: string;
  text: string;
}

const SLASH_COMMANDS: PageSlashCommand[] = [
  {
    command: "/reecrire",
    description: "Clarifier et reformuler le passage ciblé",
    intent: "edit",
    label: "Réécrire",
    text: "Réécris le passage mentionné ou la sélection pour qu'il soit plus clair, sans changer le sens. S'il n'y a ni mention ni sélection, réécris le passage le plus confus de la page.",
  },
  {
    command: "/continuer",
    description: "Poursuivre la rédaction dans le même ton",
    intent: "edit",
    label: "Continuer",
    text: "Continue le texte juste après la sélection ou la mention, dans le même ton. S'il n'y a pas de sélection, poursuis la fin de la page.",
  },
  {
    command: "/corriger",
    description: "Corriger l'orthographe et la grammaire",
    intent: "edit",
    label: "Corriger",
    text: "Corrige l'orthographe et la grammaire du passage mentionné ou de la sélection. S'il n'y en a pas, corrige la page.",
  },
  {
    command: "/resumer",
    description: "Synthétiser en un résumé concis",
    intent: "edit",
    label: "Résumer",
    text: "Résume de façon concise le passage mentionné ou la sélection. S'il n'y en a pas, ajoute un résumé en tête de page.",
  },
  {
    command: "/structurer",
    description: "Organiser avec des titres et des listes",
    intent: "edit",
    label: "Structurer",
    text: "Structure le texte avec des titres et des listes, sans retirer d'information.",
  },
  {
    command: "/traduire",
    description: "Traduire en conservant le Markdown",
    intent: "edit",
    label: "Traduire",
    text: "Traduis le passage mentionné ou la sélection en français s'il est dans une autre langue, sinon en anglais. Conserve le Markdown.",
  },
  {
    command: "/expliquer",
    description: "Analyser et expliquer le contenu cité",
    intent: "propose",
    label: "Expliquer",
    text: "Explique clairement les idées clés et points techniques du passage mentionné ou de la page.",
  },
  {
    command: "/developper",
    description: "Enrichir avec plus de détails et d'exemples",
    intent: "edit",
    label: "Développer",
    text: "Développe et enrichis le passage mentionné ou la sélection avec des détails concrets, sans casser le style de la page.",
  },
];

const QUICK_ACTIONS = SLASH_COMMANDS.slice(0, 6);

function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text" && "text" in part)
    .map((part) => ("text" in part ? part.text : ""))
    .join("\n\n");
}

function reasoningOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "reasoning" && "text" in part)
    .map((part) => ("text" in part ? part.text : ""))
    .filter((text) => text.trim().length > 0)
    .join("\n\n");
}

function toUiMessages(messages: PageMessageView[]): UIMessage[] {
  return messages.map((message) => ({
    id: message.id,
    parts: message.parts as UIMessage["parts"],
    role: message.role,
  }));
}

function normalizeQuery(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function AssistantPanel({
  accountModelId,
  messages,
  modelId,
  onModelChange,
  onProposal,
  onPromptSaved,
  onUpdated,
  pageContent,
  pageId,
  pageTitle,
  pendingProposals,
  prompt,
  revision,
  selection,
  selectionAnchor,
}: AssistantPanelProps) {
  const [draft, setDraft] = useState("");
  const [pagePrompt, setPagePrompt] = useState(prompt);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [proposals, setProposals] = useState(pendingProposals);
  const [attachedMentions, setAttachedMentions] = useState<PageMentionItem[]>(
    []
  );
  const [autocompleteTrigger, setAutocompleteTrigger] = useState<
    "/" | "@" | null
  >(null);
  const [autocompleteQuery, setAutocompleteQuery] = useState("");
  const [activeAutocompleteIndex, setActiveAutocompleteIndex] = useState(0);

  const intentRef = useRef<PageIntent>("propose");
  const modelRef = useRef(modelId ?? "");
  const selectionRef = useRef(selection);
  const selectionAnchorRef = useRef(selectionAnchor);
  modelRef.current = modelId ?? "";
  selectionRef.current = selection;
  selectionAnchorRef.current = selectionAnchor;

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setPagePrompt(prompt);
  }, [prompt]);
  useEffect(() => {
    setProposals(pendingProposals);
  }, [pendingProposals]);

  const { data: _systemPrompt } = useSWR<{ prompt: string }>(
    `/api/pages/${pageId}/prompt`,
    fetcher
  );
  const { data: preferences } = useSWR<{ defaultChatModel?: string | null }>(
    accountModelId === undefined ? "/api/user/preferences" : null,
    fetcher
  );

  const resolvedAccountModelId =
    accountModelId ?? preferences?.defaultChatModel ?? null;
  const effectiveModelId =
    modelId || resolvedAccountModelId || DEFAULT_CHAT_MODEL;

  const mentionOptions = useMemo(
    () =>
      extractPageMentionOptions({
        pageContent,
        pageTitle,
        selection,
      }),
    [pageContent, pageTitle, selection]
  );

  const filteredSlashCommands = useMemo(() => {
    if (autocompleteTrigger !== "/") return [];
    const q = normalizeQuery(autocompleteQuery.replace(/^\/+/, ""));
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (cmd) =>
        normalizeQuery(cmd.command).includes(q) ||
        normalizeQuery(cmd.label).includes(q) ||
        normalizeQuery(cmd.description).includes(q)
    );
  }, [autocompleteQuery, autocompleteTrigger]);

  const filteredMentions = useMemo(() => {
    if (autocompleteTrigger !== "@") return [];
    const q = normalizeQuery(autocompleteQuery.replace(/^@+/, ""));
    if (!q) return mentionOptions;
    return mentionOptions.filter(
      (item) =>
        normalizeQuery(item.label).includes(q) ||
        normalizeQuery(item.tag).includes(q) ||
        normalizeQuery(item.preview).includes(q)
    );
  }, [autocompleteQuery, autocompleteTrigger, mentionOptions]);

  const activeListLength =
    autocompleteTrigger === "/"
      ? filteredSlashCommands.length
      : autocompleteTrigger === "@"
        ? filteredMentions.length
        : 0;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/pages/${pageId}/assistant`,
        prepareSendMessagesRequest: ({ messages: all }) => ({
          body: {
            intent: intentRef.current,
            messages: all,
            modelId: modelRef.current || undefined,
            selection: selectionRef.current || undefined,
            selectionAnchor: selectionAnchorRef.current ?? undefined,
          },
        }),
      }),
    [pageId]
  );

  const {
    messages: thread,
    sendMessage,
    status,
    stop,
  } = useChat({
    id: pageId,
    messages: toUiMessages(messages),
    onData: (part) => {
      if (part.type === "data-page-updated") {
        const data = part.data as PageUpdatedEvent;
        if (
          typeof data?.content === "string" &&
          typeof data.revision === "number"
        ) {
          onUpdated(data);
        }
      }
      if (part.type === "data-page-proposal") {
        const data = part.data as PageProposalView;
        if (data?.id) {
          setProposals((current) =>
            current.some((item) => item.id === data.id)
              ? current
              : [data, ...current]
          );
          onProposal(data);
        }
      }
    },
    transport,
  });

  useEffect(() => {
    if (thread.length > 0 || status === "streaming") {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [status, thread.length]);

  const busy = status === "streaming" || status === "submitted";
  const isWaitingFirstChunk = busy && thread.at(-1)?.role === "user";

  const submit = useCallback(
    async (text: string, intent: PageIntent) => {
      const trimmed = text.trim();
      if (!trimmed || status === "streaming" || status === "submitted") {
        return;
      }
      const composed = buildPagePromptWithMentions(trimmed, attachedMentions);
      intentRef.current = intent;
      setDraft("");
      setAttachedMentions([]);
      setAutocompleteTrigger(null);
      setAutocompleteQuery("");
      setActiveAutocompleteIndex(0);
      await sendMessage({
        parts: [{ text: composed, type: "text" }],
        role: "user",
      });
      intentRef.current = "propose";
    },
    [attachedMentions, sendMessage, status]
  );

  async function resolveProposal(
    proposal: PageProposalView,
    action: "accept" | "reject"
  ) {
    const response = await fetch(
      `/api/pages/${pageId}/proposals/${proposal.id}`,
      {
        body: JSON.stringify({ action, revision }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }
    );
    if (!response.ok) {
      return;
    }
    const body = await response.json();
    setProposals((current) =>
      current.filter((item) => item.id !== proposal.id)
    );
    if (action === "accept" && body.page) {
      onUpdated(body.page);
    }
  }

  const stripTrailingTriggerToken = useCallback((text: string) => {
    const words = text.split(/\s+/);
    words.pop();
    return words.length > 0 ? `${words.join(" ")} ` : "";
  }, []);

  const handleDraftChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = event.target.value;
    setDraft(text);

    const cursor = event.target.selectionStart ?? text.length;
    const textBeforeCursor = text.slice(0, cursor);
    const lastWord = textBeforeCursor.split(/\s+/).pop() || "";

    if (lastWord.startsWith("/") || lastWord.startsWith("@")) {
      const nextTrigger = lastWord[0] as "/" | "@";
      if (
        nextTrigger !== autocompleteTrigger ||
        lastWord !== autocompleteQuery
      ) {
        setActiveAutocompleteIndex(0);
      }
      setAutocompleteTrigger(nextTrigger);
      setAutocompleteQuery(lastWord);
    } else {
      if (autocompleteTrigger !== null || autocompleteQuery !== "") {
        setActiveAutocompleteIndex(0);
      }
      setAutocompleteTrigger(null);
      setAutocompleteQuery("");
    }
  };

  const handleSelectMention = useCallback(
    (item: PageMentionItem) => {
      setAttachedMentions((prev) =>
        prev.some((existing) => existing.id === item.id)
          ? prev
          : [...prev, item]
      );
      setDraft((prev) => {
        if (autocompleteTrigger === "@") {
          return stripTrailingTriggerToken(prev);
        }
        return prev;
      });
      setAutocompleteTrigger(null);
      setAutocompleteQuery("");
      setActiveAutocompleteIndex(0);
      textareaRef.current?.focus();
    },
    [autocompleteTrigger, stripTrailingTriggerToken]
  );

  const handleSelectSlashCommand = useCallback(
    (command: PageSlashCommand) => {
      const remaining = stripTrailingTriggerToken(draft).trim();
      setAutocompleteTrigger(null);
      setAutocompleteQuery("");
      setActiveAutocompleteIndex(0);
      if (!remaining) {
        void submit(command.text, command.intent);
        return;
      }
      setDraft(`${command.label} : ${remaining}`);
      textareaRef.current?.focus();
    },
    [draft, stripTrailingTriggerToken, submit]
  );

  const handleTextareaKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (autocompleteTrigger && activeListLength > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveAutocompleteIndex((i) => (i + 1) % activeListLength);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveAutocompleteIndex(
          (i) => (i - 1 + activeListLength) % activeListLength
        );
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setAutocompleteTrigger(null);
        setAutocompleteQuery("");
        setActiveAutocompleteIndex(0);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (autocompleteTrigger === "/") {
          const cmd = filteredSlashCommands[activeAutocompleteIndex];
          if (cmd) handleSelectSlashCommand(cmd);
        } else {
          const item = filteredMentions[activeAutocompleteIndex];
          if (item) handleSelectMention(item);
        }
        return;
      }
    }

    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submit(draft, "propose");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <ModelSelectorCompact
          allowEmpty={Boolean(modelId)}
          emptyLabel="Revenir au modèle du compte"
          fallbackModels={chatModels}
          fallbackToFirst
          onEmptySelect={() => onModelChange("")}
          onModelChange={onModelChange}
          selectedModelId={effectiveModelId}
          source="chat"
        />
        <button
          aria-expanded={showPromptEditor}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors",
            showPromptEditor || pagePrompt.trim()
              ? "bg-muted text-foreground font-medium"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          )}
          onClick={() => setShowPromptEditor((prev) => !prev)}
          title="Consignes propres à cette page"
          type="button"
        >
          <SlidersHorizontalIcon className="size-3.5" />
          <span>Consignes</span>
          {pagePrompt.trim() ? (
            <span className="size-1.5 rounded-full bg-info" />
          ) : null}
          <ChevronDownIcon
            className={cn(
              "size-3 transition-transform",
              showPromptEditor && "rotate-180"
            )}
          />
        </button>
      </div>

      {showPromptEditor ? (
        <div className="border-b border-border/60 bg-muted/20 px-3 py-2.5">
          <label className="block text-xs">
            <span className="font-medium text-foreground">
              Prompt de cette page
            </span>
            <textarea
              className="field-input mt-1 min-h-16 w-full px-2.5 py-1.5 text-xs"
              onBlur={() => onPromptSaved(pagePrompt)}
              onChange={(event) => setPagePrompt(event.target.value)}
              placeholder="Consignes propres à cette page…"
              value={pagePrompt}
            />
          </label>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {proposals.length > 0 ? (
          <ul className="space-y-2">
            {proposals.map((proposal) => (
              <li className="surface-muted text-xs" key={proposal.id}>
                <p>{proposal.description || "Modification proposée"}</p>
                <div className="mt-2 flex gap-2">
                  <button
                    className="chip"
                    data-active="true"
                    onClick={() => resolveProposal(proposal, "accept")}
                    type="button"
                  >
                    Accepter
                  </button>
                  <button
                    className="chip"
                    onClick={() => resolveProposal(proposal, "reject")}
                    type="button"
                  >
                    Refuser
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {thread.length === 0 ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="flex h-full min-h-[220px] flex-col items-center justify-center px-4 text-center"
            initial={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.25 }}
          >
            <div className="mb-3 flex size-10 items-center justify-center rounded-2xl bg-muted/70 text-foreground ring-1 ring-border/50">
              <SparklesIcon size={18} />
            </div>
            <p className="text-sm font-medium text-foreground">
              Comment puis-je vous aider sur cette page ?
            </p>
            <p className="mt-1 max-w-xs text-xs text-muted-foreground">
              Utilisez <span className="font-mono text-foreground">/</span> pour
              une action rapide ou{" "}
              <span className="font-mono text-foreground">@</span> pour citer un
              passage du document.
            </p>
          </motion.div>
        ) : (
          thread.map((message) => {
            const isUser = message.role === "user";
            const reasoning = reasoningOf(message);
            const rawText = textOf(message);
            const parsedUser = isUser ? splitPagePromptMentions(rawText) : null;

            return (
              <article
                className={cn(
                  "group/message w-full",
                  isUser
                    ? "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
                    : "message-fade-in"
                )}
                key={message.id}
              >
                {isUser ? (
                  <div className="flex flex-col items-end gap-1.5">
                    {parsedUser && parsedUser.labels.length > 0 ? (
                      <div className="flex max-w-[90%] flex-wrap justify-end gap-1">
                        {parsedUser.labels.map((label) => (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/70 px-2 py-0.5 text-[11px] text-muted-foreground"
                            key={label}
                          >
                            <FileTextIcon className="size-3" />
                            <span className="max-w-[180px] truncate">
                              {label}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {parsedUser?.text ? (
                      <div className="max-w-[90%] rounded-2xl bg-foreground px-3.5 py-2 text-sm text-background shadow-sm">
                        <p className="whitespace-pre-wrap">{parsedUser.text}</p>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-[calc(13px*1.65)] shrink-0 items-center">
                      <div className="flex size-7 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground ring-1 ring-border/50">
                        <SparklesIcon size={13} />
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
                      {reasoning ? (
                        <MessageReasoning
                          isLoading={
                            busy &&
                            message.id === thread.at(-1)?.id &&
                            message.role !== "user"
                          }
                          reasoning={reasoning}
                        />
                      ) : null}
                      {rawText ? (
                        <MessageResponse>{rawText}</MessageResponse>
                      ) : busy && message.id === thread.at(-1)?.id ? (
                        <div className="flex min-h-[calc(13px*1.65)] items-center text-[13px]">
                          <Shimmer
                            as="span"
                            className="font-medium"
                            duration={1}
                          >
                            Réflexion
                          </Shimmer>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}

        {isWaitingFirstChunk ? (
          <div className="flex items-start gap-2.5">
            <div className="flex h-[calc(13px*1.65)] shrink-0 items-center">
              <div className="flex size-7 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground ring-1 ring-border/50">
                <SparklesIcon size={13} />
              </div>
            </div>
            <div className="flex min-h-[calc(13px*1.65)] items-center text-[13px]">
              <Shimmer as="span" className="font-medium" duration={1}>
                Réflexion
              </Shimmer>
            </div>
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      <div className="relative space-y-2 border-t border-border/60 p-3">
        {/* Menu autocomplétion `/` (commandes) ou `@` (mentions du texte) */}
        {autocompleteTrigger ? (
          <div
            aria-label={
              autocompleteTrigger === "/"
                ? "Commandes de modification"
                : "Mentionner un passage de la page"
            }
            className="absolute inset-x-3 bottom-full z-30 mb-2 overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl"
            role="listbox"
          >
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
              <span>
                {autocompleteTrigger === "/"
                  ? "Actions rapides (/)"
                  : "Citer un extrait de la page (@)"}
              </span>
              <button
                aria-label="Fermer les suggestions"
                className="rounded p-0.5 hover:bg-muted hover:text-foreground"
                onClick={() => {
                  setAutocompleteTrigger(null);
                  setAutocompleteQuery("");
                }}
                type="button"
              >
                <XIcon className="size-3.5" />
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto p-1">
              {autocompleteTrigger === "/" ? (
                filteredSlashCommands.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">
                    Aucune commande correspondante.
                  </p>
                ) : (
                  filteredSlashCommands.map((cmd, idx) => (
                    <button
                      aria-selected={idx === activeAutocompleteIndex}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                        idx === activeAutocompleteIndex
                          ? "bg-muted text-foreground"
                          : "hover:bg-muted/60"
                      )}
                      key={cmd.command}
                      onClick={() => handleSelectSlashCommand(cmd)}
                      role="option"
                      type="button"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">
                          {cmd.label}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {cmd.description}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {cmd.command}
                      </span>
                    </button>
                  ))
                )
              ) : filteredMentions.length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  Aucun extrait disponible dans cette page.
                </p>
              ) : (
                filteredMentions.map((item, idx) => (
                  <button
                    aria-selected={idx === activeAutocompleteIndex}
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                      idx === activeAutocompleteIndex
                        ? "bg-muted text-foreground"
                        : "hover:bg-muted/60"
                    )}
                    key={item.id}
                    onClick={() => handleSelectMention(item)}
                    role="option"
                    type="button"
                  >
                    <AtSignIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">
                          {item.label}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {item.tag}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.preview}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}

        {selection ? (
          <p className="line-clamp-2 text-[11px] text-muted-foreground">
            Sélection active : {selection}
          </p>
        ) : null}

        {attachedMentions.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {attachedMentions.map((mention) => (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/60 px-2.5 py-1 text-[11px] text-foreground"
                key={mention.id}
              >
                <FileTextIcon className="size-3 text-muted-foreground" />
                <span className="max-w-[160px] truncate">{mention.label}</span>
                <button
                  aria-label={`Retirer ${mention.label}`}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() =>
                    setAttachedMentions((prev) =>
                      prev.filter((item) => item.id !== mention.id)
                    )
                  }
                  type="button"
                >
                  <XIcon className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-1">
          {QUICK_ACTIONS.map((action) => (
            <button
              className="chip"
              disabled={busy}
              key={action.label}
              onClick={() => void submit(action.text, action.intent)}
              type="button"
            >
              {action.label}
            </button>
          ))}
        </div>

        <form
          className="flex flex-col gap-1.5 rounded-[22px] border border-border/80 bg-card/85 px-3 py-2 shadow-sm transition-[border-color,box-shadow] focus-within:border-foreground/30 focus-within:ring-2 focus-within:ring-foreground/10"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(draft, "propose");
          }}
        >
          <textarea
            aria-label="Message à mAI"
            className="max-h-36 min-h-[40px] w-full resize-none bg-transparent py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-0"
            onChange={handleDraftChange}
            onKeyDown={handleTextareaKeyDown}
            placeholder="Demander une modification… (@ pour citer, / pour agir)"
            ref={textareaRef}
            rows={2}
            value={draft}
          />
          <div className="flex items-center justify-between gap-2">
            <button
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border/60 px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
              disabled={mentionOptions.length === 0}
              onClick={() => {
                setAutocompleteTrigger((prev) => (prev === "@" ? null : "@"));
                setAutocompleteQuery("");
                textareaRef.current?.focus();
              }}
              title="Mentionner un extrait de la page"
              type="button"
            >
              <AtSignIcon className="size-3" />
              <span>Mentionner</span>
            </button>

            <div className="flex items-center gap-1.5">
              <VoiceRecorderButton
                input={draft}
                setInput={setDraft}
                textareaRef={textareaRef}
              />
              {busy ? (
                <button
                  aria-label="Arrêter la génération"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-background transition-all hover:opacity-85 active:scale-95 shrink-0"
                  onClick={() => stop()}
                  title="Arrêter la génération"
                  type="button"
                >
                  <StopIcon size={14} />
                </button>
              ) : (
                <button
                  aria-label="Envoyer le message"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-background transition-all hover:opacity-85 active:scale-95 disabled:opacity-35 shrink-0"
                  disabled={!draft.trim()}
                  title="Envoyer"
                  type="submit"
                >
                  <ArrowUpIcon size={16} />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
