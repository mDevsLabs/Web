"use client";

import { Columns2Icon, Loader2Icon, SendIcon, XIcon } from "@mdevs/icons";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { evaluateCompareBudget } from "@/lib/chat/compare";
import { fetcher } from "@/lib/utils";
import {
  CompareModelsPanel,
  type CompareResultSlot,
} from "./compare-models-panel";

type ModelOption = {
  id: string;
  isFree?: boolean;
  name?: string;
};

/**
 * Fenêtre de comparaison de deux modèles côte-à-côte (Lot I) :
 * - réutilise strictement `POST /api/chat` (`compareRole: "primary"` et `"secondary"`) ;
 * - affiche le double décompte estimé avant envoi et propose le run simple si
 *   le quota ne couvre qu'un seul modèle ;
 * - permet de garder une réponse ou les deux via le fork existant.
 */
export function CompareModelsModal({
  chatId,
  onClose,
}: {
  chatId: string;
  onClose: () => void;
}) {
  const { data: modelsPayload } = useSWR<{ models?: ModelOption[] }>(
    "/api/models",
    fetcher,
    { revalidateOnFocus: false }
  );
  const { data: tierPayload } = useSWR<{ tier?: string; tokensUsed?: number }>(
    "/api/user/tier",
    fetcher,
    { revalidateOnFocus: false }
  );

  const models = useMemo(() => {
    const list = Array.isArray(modelsPayload)
      ? (modelsPayload as ModelOption[])
      : (modelsPayload?.models ?? []);
    return list.slice(0, 60);
  }, [modelsPayload]);

  const [primaryModel, setPrimaryModel] = useState<string>("");
  const [secondaryModel, setSecondaryModel] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState<CompareResultSlot | null>(null);
  const [right, setRight] = useState<CompareResultSlot | null>(null);

  const effectivePrimary = primaryModel || models[0]?.id || "";
  const effectiveSecondary =
    secondaryModel || models[1]?.id || models[0]?.id || "";

  const budget = useMemo(
    () =>
      evaluateCompareBudget({
        primaryModelAllowed: Boolean(effectivePrimary),
        primaryModelId: effectivePrimary,
        promptChars: prompt.length,
        secondaryModelAllowed: Boolean(effectiveSecondary),
        secondaryModelId: effectiveSecondary,
        tier: tierPayload?.tier ?? "free",
        tokensUsed: tierPayload?.tokensUsed ?? 0,
      }),
    [
      effectivePrimary,
      effectiveSecondary,
      prompt.length,
      tierPayload?.tier,
      tierPayload?.tokensUsed,
    ]
  );

  const runSide = async (
    modelId: string,
    role: "primary" | "secondary"
  ): Promise<{ error?: string; text: string }> => {
    const res = await fetch("/api/chat", {
      body: JSON.stringify({
        compareRole: role,
        compareSecondaryModel:
          role === "primary" ? effectiveSecondary : undefined,
        id: chatId,
        isGhostMode: role === "secondary",
        message: {
          id: crypto.randomUUID(),
          parts: [{ text: prompt.trim(), type: "text" }],
          role: "user",
        },
        selectedChatModel: modelId,
        selectedVisibilityType: "private",
      }),
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      return {
        error: data.error ?? data.message ?? `Erreur HTTP ${res.status}`,
        text: "",
      };
    }

    const raw = await res.text();
    // Extrait le texte utile du flux Data Stream / SSE AI SDK sans casser si
    // le format est texte brut.
    const lines = raw.split("\n");
    const chunks: string[] = [];
    for (const line of lines) {
      if (line.startsWith("data:")) {
        try {
          const parsed = JSON.parse(line.slice(5).trim()) as {
            delta?: string;
            textDelta?: string;
            type?: string;
          };
          if (typeof parsed.delta === "string") chunks.push(parsed.delta);
          else if (typeof parsed.textDelta === "string")
            chunks.push(parsed.textDelta);
        } catch {
          // ignorer les trames non JSON
        }
      }
    }
    return { text: chunks.join("").trim() || raw.slice(0, 4000) };
  };

  const handleRun = async () => {
    if (!prompt.trim() || !effectivePrimary || !effectiveSecondary) return;
    if (!budget.allowed) {
      toast.error(budget.message);
      return;
    }

    setRunning(true);
    const leftName =
      models.find((m) => m.id === effectivePrimary)?.name ?? effectivePrimary;
    const rightName =
      models.find((m) => m.id === effectiveSecondary)?.name ??
      effectiveSecondary;

    setLeft({
      loading: true,
      modelId: effectivePrimary,
      modelName: leftName,
      text: "",
    });
    setRight({
      loading: true,
      modelId: effectiveSecondary,
      modelName: rightName,
      text: "",
    });

    const [resLeft, resRight] = await Promise.all([
      runSide(effectivePrimary, "primary"),
      runSide(effectiveSecondary, "secondary"),
    ]);

    setLeft({
      error: resLeft.error ?? null,
      loading: false,
      modelId: effectivePrimary,
      modelName: leftName,
      text: resLeft.text,
    });
    setRight({
      error: resRight.error ?? null,
      loading: false,
      modelId: effectiveSecondary,
      modelName: rightName,
      text: resRight.text,
    });
    setRunning(false);
  };

  const handleKeepWinner = async (side: "left" | "right") => {
    const slot = side === "left" ? left : right;
    if (!slot?.text) return;
    await navigator.clipboard.writeText(slot.text).catch(() => undefined);
    toast.success(
      `Réponse de ${slot.modelName} sélectionnée et copiée${side === "left" ? " (conservée dans l'historique)" : ""}.`
    );
  };

  const handleKeepBoth = async () => {
    try {
      const res = await fetch(`/api/chats/${chatId}/fork`, {
        credentials: "same-origin",
        method: "POST",
      });
      if (res.ok) {
        toast.success("Conversation dupliquée pour conserver les deux pistes.");
      } else {
        toast.info(
          "Fork indisponible sur cette session : copiez la seconde réponse si besoin."
        );
      }
    } catch {
      toast.error("Impossible de dupliquer la conversation.");
    }
  };

  return (
    <div
      aria-label="Comparer deux modèles"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
    >
      <div className="surface-card w-full max-w-4xl max-h-[90vh] overflow-y-auto flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Columns2Icon className="size-4 text-foreground" />
            <h2 className="text-sm font-semibold text-foreground">
              Comparer deux modèles côte-à-côte
            </h2>
          </div>
          <button
            aria-label="Fermer"
            className="rounded-lg p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={onClose}
            type="button"
          >
            <XIcon className="size-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Modèle A (principal)
            <select
              className="field-input text-xs"
              onChange={(e) => setPrimaryModel(e.target.value)}
              value={effectivePrimary}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name ?? m.id}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Modèle B (fantôme)
            <select
              className="field-input text-xs"
              onChange={(e) => setSecondaryModel(e.target.value)}
              value={effectiveSecondary}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name ?? m.id}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <textarea
            className="field-input min-h-[84px] text-sm"
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Posez votre question pour comparer les deux modèles…"
            value={prompt}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              className={
                budget.allowed ? "text-muted-foreground" : "text-warning"
              }
            >
              {budget.allowed
                ? `Double décompte estimé : ~${budget.estimatedDoubleTokens.toLocaleString("fr-FR")} jetons (${budget.estimatedPercent} % du quota hebdomadaire)`
                : budget.message}
            </span>
            <button
              className="inline-flex items-center gap-1.5 rounded-xl bg-foreground text-background px-3.5 py-2 text-xs font-medium disabled:opacity-50 cursor-pointer"
              disabled={running || !prompt.trim() || !budget.allowed}
              onClick={handleRun}
              type="button"
            >
              {running ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <SendIcon className="size-3.5" />
              )}
              Comparer
            </button>
          </div>
        </div>

        {left && right && (
          <CompareModelsPanel
            left={left}
            onKeepBoth={handleKeepBoth}
            onKeepWinner={handleKeepWinner}
            promptPreview={prompt}
            right={right}
          />
        )}
      </div>
    </div>
  );
}
