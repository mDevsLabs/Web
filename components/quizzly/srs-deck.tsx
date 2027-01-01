"use client";

import { CheckCircle2Icon, Loader2Icon, RotateCcwIcon } from "@mdevs/icons";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import type { SrsFlashcard, SrsGrade } from "@/lib/quizzly/srs";

type SrsSourceFilter = "all" | "mistake" | "curriculum" | "user_import";

type SrsQueueResponse = {
  dueCount: number;
  mistakeCount?: number;
  newCount: number;
  queue: SrsFlashcard[];
  reviewedTotal: number;
};

const fetcher = async (url: string): Promise<SrsQueueResponse> => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Impossible de charger la file SRS.");
  return res.json();
};

const GRADE_BUTTONS: Array<{
  grade: SrsGrade;
  hint: string;
  label: string;
}> = [
  { grade: 0, hint: "FSRS · Réinitialiser", label: "À revoir" },
  { grade: 1, hint: "FSRS · Court", label: "Difficile" },
  { grade: 2, hint: "FSRS · Optimal", label: "Bien" },
  { grade: 3, hint: "FSRS · Long", label: "Facile" },
];

const SOURCE_TABS: Array<{ id: SrsSourceFilter; label: string }> = [
  { id: "all", label: "Toutes" },
  { id: "mistake", label: "Erreurs récentes" },
  { id: "curriculum", label: "Programme" },
  { id: "user_import", label: "Mes cours" },
];

/**
 * File quotidienne « À réviser » (FSRS + cartes d'erreurs automatiques + filtres).
 */
export function SrsDeckClient() {
  const searchParams = useSearchParams();
  const initialSource = searchParams.get("source");
  const { mutate: mutateGlobal } = useSWRConfig();
  const [sourceFilter, setSourceFilter] = useState<SrsSourceFilter>(
    initialSource === "mistake" ||
      initialSource === "curriculum" ||
      initialSource === "user_import"
      ? initialSource
      : "all"
  );
  const [subjectFilter, setSubjectFilter] = useState<string>("toutes");

  useEffect(() => {
    if (
      initialSource === "mistake" ||
      initialSource === "curriculum" ||
      initialSource === "user_import" ||
      initialSource === "all"
    ) {
      setSourceFilter(initialSource);
    }
  }, [initialSource]);

  const queryUrl = `/api/quizzly/srs?source=${encodeURIComponent(sourceFilter)}&subject=${encodeURIComponent(subjectFilter)}`;
  const { data, isLoading, mutate } = useSWR<SrsQueueResponse>(
    queryUrl,
    fetcher,
    { revalidateOnFocus: false }
  );

  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneToday, setDoneToday] = useState(0);

  const currentCard = data?.queue[0] ?? null;
  const availableSubjects = Array.from(
    new Map(
      (data?.queue ?? [])
        .filter((c) => c.subjectId)
        .map((c) => [c.subjectId as string, c.subjectLabel])
    ).entries()
  );

  const handleGrade = async (grade: SrsGrade) => {
    if (!currentCard) return;
    setBusy(true);
    try {
      const res = await fetch("/api/quizzly/srs", {
        body: JSON.stringify({ cardId: currentCard.cardId, grade }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        toast.error("Impossible d'enregistrer la révision.");
        return;
      }
      const payload = (await res.json().catch(() => null)) as {
        gemsAwarded?: number;
        review?: { intervalDays?: number };
        xpAwarded?: number;
      } | null;
      const interval = payload?.review?.intervalDays;
      const xp = payload?.xpAwarded ?? 0;
      const gems = payload?.gemsAwarded ?? 0;
      if (xp > 0 || gems > 0 || interval) {
        toast.success(
          [
            xp > 0 ? `+${xp} XP` : null,
            gems > 0 ? `+${gems} gemmes` : null,
            interval ? `Prochaine révision : ${interval} j` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        );
      }
      setFlipped(false);
      setDoneToday((n) => n + 1);
      await Promise.all([mutate(), mutateGlobal("/api/quizzly/resume")]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-foreground">
            À réviser aujourd&apos;hui (FSRS)
          </h1>
          <p className="text-xs text-muted-foreground">
            Répétition espacée adaptative : programme unifié, cours importés et
            erreurs de quiz.
          </p>
        </div>
        {data && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Restantes : {data.queue.length}</span>
            <span>·</span>
            <span>Erreurs : {data.mistakeCount ?? 0}</span>
            <span>·</span>
            <span>Faites : {doneToday}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {SOURCE_TABS.map((tab) => (
          <button
            className="chip"
            data-active={sourceFilter === tab.id ? "true" : "false"}
            key={tab.id}
            onClick={() => {
              setFlipped(false);
              setSourceFilter(tab.id);
            }}
            type="button"
          >
            {tab.label}
          </button>
        ))}
        {availableSubjects.length > 1 && (
          <select
            aria-label="Filtrer par matière"
            className="field-input ml-auto py-1 text-xs"
            onChange={(e) => {
              setFlipped(false);
              setSubjectFilter(e.target.value);
            }}
            value={subjectFilter}
          >
            <option value="toutes">Toutes matières</option>
            {availableSubjects.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>

      {isLoading ? (
        <div className="surface-card flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Chargement de votre file quotidienne...
        </div>
      ) : currentCard ? (
        <div className="surface-card flex flex-col gap-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {currentCard.subjectLabel}
              {currentCard.source === "mistake" ? " · Carte d'erreur" : ""}
            </span>
            <span>{currentCard.title}</span>
          </div>

          <button
            className="min-h-44 rounded-2xl border border-border/60 bg-muted/20 p-6 text-center flex flex-col items-center justify-center gap-3 hover:bg-muted/30 transition cursor-pointer"
            onClick={() => setFlipped((f) => !f)}
            type="button"
          >
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {flipped ? "Réponse" : "Question (cliquez pour retourner)"}
            </span>
            <p className="text-base font-medium text-foreground leading-relaxed">
              {flipped ? currentCard.answer : currentCard.question}
            </p>
            {flipped && currentCard.hint && (
              <p className="text-xs text-info">Astuce : {currentCard.hint}</p>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground mt-2">
              <RotateCcwIcon className="size-3" />
              Retourner la carte
            </span>
          </button>

          {flipped && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {GRADE_BUTTONS.map((btn) => (
                <button
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer flex flex-col items-center"
                  disabled={busy}
                  key={btn.grade}
                  onClick={() => handleGrade(btn.grade)}
                  type="button"
                >
                  <span>{btn.label}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {btn.hint}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="surface-card flex flex-col items-center text-center gap-2 py-8">
          <CheckCircle2Icon className="size-8 text-success" />
          <p className="text-sm font-semibold text-foreground">
            Toutes vos cartes du jour sont révisées !
          </p>
          <p className="text-xs text-muted-foreground">
            Revenez demain, révisez un autre filtre ou importez un cours
            personnel.
          </p>
        </div>
      )}
    </div>
  );
}
