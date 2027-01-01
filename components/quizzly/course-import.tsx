"use client";

import {
  BookOpenIcon,
  CheckIcon,
  FileTextIcon,
  Loader2Icon,
  Trash2Icon,
  UploadIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useResumeQuizzly } from "@/components/quizzly/shell";

type PublicQuestion = {
  id: string;
  options: string[];
  prompt: string;
  type: "multiple_choice" | "single_choice";
};

type UserQuizItem = {
  bestScore: number;
  createdAt: string;
  id: string;
  questions: PublicQuestion[];
  sourceFilename: string | null;
  sourceKind: string;
  subjectLabel: string;
  title: string;
  validatedAt: string | null;
};

type UserSyntheseItem = {
  commonMistakes: string[];
  formulaOrRule: string | null;
  id: string;
  keyPoints: string[];
  mnemonic: string | null;
  quizId: string;
  summary: string;
  title: string;
};

const fetcher = async (url: string) => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Erreur de chargement");
  return res.json();
};

/**
 * Parcours complet Lot F1 sous /quizzly/cours :
 * import PDF/DOCX/texte → aperçu éditable → génération → quiz jouable →
 * fiche de synthèse → suppression RGPD.
 */
export function CourseImportClient() {
  const resume = useResumeQuizzly();
  const { data, mutate } = useSWR<{
    quizzes: UserQuizItem[];
    syntheses: UserSyntheseItem[];
  }>("/api/quizzly/cours", fetcher, { revalidateOnFocus: false });

  const [courseText, setCourseText] = useState("");
  const [sourceKind, setSourceKind] = useState<"docx" | "pdf" | "text">("text");
  const [sourceFilename, setSourceFilename] = useState<string | null>(null);
  const [subjectLabel, setSubjectLabel] = useState("Cours personnel");
  const [extracting, setExtracting] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [activeQuiz, setActiveQuiz] = useState<UserQuizItem | null>(null);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    correctCount: number;
    gemsGained: number;
    passed: boolean;
    totalCount: number;
    xpGained: number;
  } | null>(null);

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setExtracting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/quizzly/cours/extract", {
        body: fd,
        credentials: "same-origin",
        method: "POST",
      });
      const json = (await res.json()) as {
        kind?: "docx" | "pdf" | "text";
        message?: string;
        preview?: string;
        truncated?: boolean;
      };
      if (!res.ok) {
        toast.error(json.message || "Document illisible ou trop volumineux.");
        return;
      }
      setCourseText(json.preview || "");
      setSourceKind(json.kind || "text");
      setSourceFilename(file.name);
      toast.success(
        json.truncated
          ? "Texte extrait (aperçu tronqué, modifiable avant génération)."
          : "Texte extrait avec succès."
      );
    } catch {
      toast.error("Erreur lors de l'extraction du document.");
    } finally {
      setExtracting(false);
    }
  };

  const handleGenerate = async () => {
    if (courseText.trim().length < 120) {
      toast.error("Saisissez ou importez au moins 120 caractères de cours.");
      return;
    }
    setGenerating(true);
    try {
      const res = await fetch("/api/quizzly/cours", {
        body: JSON.stringify({
          courseText: courseText.trim(),
          sourceFilename: sourceFilename ?? undefined,
          sourceKind,
          subjectLabel: subjectLabel.trim() || "Cours personnel",
        }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = (await res.json()) as {
        message?: string;
        quiz?: UserQuizItem;
      };
      if (!res.ok || !json.quiz) {
        toast.error(json.message || "Impossible de générer le quiz.");
        return;
      }
      toast.success("Quiz et fiche de synthèse générés !");
      setActiveQuiz(json.quiz);
      setAnswers({});
      setResult(null);
      await mutate();
    } catch {
      toast.error("Erreur réseau lors de la génération.");
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleOption = (q: PublicQuestion, optionIndex: number) => {
    setAnswers((prev) => {
      const current = prev[q.id] ?? [];
      if (q.type === "single_choice") {
        return { ...prev, [q.id]: [optionIndex] };
      }
      const exists = current.includes(optionIndex);
      return {
        ...prev,
        [q.id]: exists
          ? current.filter((i) => i !== optionIndex)
          : [...current, optionIndex],
      };
    });
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/quizzly/cours/${activeQuiz.id}/submit`, {
        body: JSON.stringify({ answers }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.message || "Impossible de valider ce quiz.");
        return;
      }
      setResult(json);
      await mutate();
      await resume.mutate();
      toast.success(
        json.passed
          ? `Quiz validé ! +${json.xpGained} XP, +${json.gemsGained} gemmes`
          : `Score : ${json.correctCount}/${json.totalCount}. Réessayez pour valider.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/quizzly/cours/${id}`, {
      credentials: "same-origin",
      method: "DELETE",
    });
    if (res.ok) {
      toast.success("Quiz, synthèse et données associées supprimés (RGPD).");
      if (activeQuiz?.id === id) {
        setActiveQuiz(null);
        setResult(null);
      }
      await mutate();
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 flex flex-col gap-6">
      <div className="surface-card flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <BookOpenIcon className="size-5 text-foreground" />
          <h1 className="text-lg font-semibold text-foreground">
            Quiz depuis mon cours (PDF / DOCX / Texte)
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer">
            {extracting ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <UploadIcon className="size-4" />
            )}
            Importer un PDF ou DOCX (max 8 Mo)
            <input
              accept=".pdf,.docx,.txt,.md"
              className="hidden"
              disabled={extracting}
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              type="file"
            />
          </label>
          <input
            aria-label="Matière"
            className="field-input text-xs w-48"
            onChange={(e) => setSubjectLabel(e.target.value)}
            placeholder="Matière (ex. Histoire)"
            type="text"
            value={subjectLabel}
          />
          {sourceFilename && (
            <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
              <FileTextIcon className="size-3.5" />
              {sourceFilename}
            </span>
          )}
        </div>

        <textarea
          aria-label="Aperçu du texte du cours"
          className="field-input min-h-40 text-xs leading-relaxed"
          onChange={(e) => setCourseText(e.target.value)}
          placeholder="Collez votre cours ici ou importez un fichier PDF / DOCX pour vérifier et modifier le texte extrait..."
          value={courseText}
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {courseText.trim().length} caractères (min. 120)
          </span>
          <button
            className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            disabled={generating || courseText.trim().length < 120}
            onClick={handleGenerate}
            type="button"
          >
            {generating && <Loader2Icon className="size-3.5 animate-spin" />}
            Générer le quiz et la synthèse
          </button>
        </div>
      </div>

      {activeQuiz && (
        <div className="surface-card flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              {activeQuiz.title}
            </h2>
            {result && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  result.passed
                    ? "bg-success/10 text-success"
                    : "bg-warning/10 text-warning"
                }`}
              >
                {result.correctCount}/{result.totalCount}
                {result.xpGained > 0 ? ` · +${result.xpGained} XP` : ""}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-4">
            {activeQuiz.questions.map((q, idx) => (
              <div
                className="rounded-xl border border-border/60 p-3 flex flex-col gap-2"
                key={q.id}
              >
                <p className="text-sm font-medium text-foreground">
                  {idx + 1}. {q.prompt}
                  {q.type === "multiple_choice" && (
                    <span className="ml-2 text-[11px] text-muted-foreground">
                      (plusieurs réponses possibles)
                    </span>
                  )}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {q.options.map((opt, optIdx) => {
                    const selected = (answers[q.id] ?? []).includes(optIdx);
                    return (
                      <button
                        className="chip justify-start text-left text-xs px-3 py-2 cursor-pointer"
                        data-active={selected ? "true" : "false"}
                        key={`${q.id}-${optIdx}`}
                        onClick={() => handleToggleOption(q, optIdx)}
                        type="button"
                      >
                        {selected && (
                          <CheckIcon className="size-3.5 mr-1.5 shrink-0" />
                        )}
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <button
            className="self-end inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-5 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            disabled={submitting}
            onClick={handleSubmitQuiz}
            type="button"
          >
            {submitting && <Loader2Icon className="size-3.5 animate-spin" />}
            Valider mes réponses
          </button>
        </div>
      )}

      {data && data.quizzes.length > 0 && (
        <div className="surface-card flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-foreground">
            Mes cours importés ({data.quizzes.length})
          </h2>
          <ul className="flex flex-col gap-2">
            {data.quizzes.map((q) => (
              <li
                className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-3 py-2.5 text-xs"
                key={q.id}
              >
                <button
                  className="text-left font-medium text-foreground hover:underline cursor-pointer"
                  onClick={async () => {
                    const res = await fetch(`/api/quizzly/cours/${q.id}`, {
                      credentials: "same-origin",
                    });
                    if (res.ok) {
                      const json = await res.json();
                      setActiveQuiz(json.quiz);
                      setAnswers({});
                      setResult(null);
                    }
                  }}
                  type="button"
                >
                  {q.title}{" "}
                  <span className="text-muted-foreground font-normal">
                    ({q.subjectLabel} · Meilleur score : {q.bestScore})
                  </span>
                </button>
                <button
                  aria-label="Supprimer définitivement ce cours (RGPD)"
                  className="rounded-lg p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                  onClick={() => handleDelete(q.id)}
                  type="button"
                >
                  <Trash2Icon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
