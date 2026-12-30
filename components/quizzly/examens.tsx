"use client";

import {
  CheckIcon,
  ClockIcon,
  GraduationCapIcon,
  SparklesIcon,
  ZapIcon,
} from "@mdevs/icons";
import { Badge, Button } from "@mdevs/ui/primitives";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { PROGRAM, type SchoolYear } from "@/lib/quizzly/program";
import type { PublicQuestion } from "@/lib/quizzly/schema";
import { cn, fetcher } from "@/lib/utils";

type ExamType = "brevet_blanc" | "bac_blanc" | "catchup";

type ExamQuestion = PublicQuestion & {
  quizId: string;
  subjectId: string;
  subjectLabel: string;
  title: string;
};

type ExamSession = {
  completedAt: string | null;
  durationSeconds: number;
  examType: ExamType;
  expiresAt: string;
  gemsAwarded: number;
  id: string;
  questions: ExamQuestion[];
  score: number | null;
  startedAt: string;
  status: string;
  subjectIds: string[];
  title: string;
  totalCount: number;
  xpAwarded: number;
};

type ExamListResponse = {
  sessions: Array<{
    completedAt: string | null;
    durationSeconds: number;
    examType: ExamType;
    id: string;
    score: number | null;
    startedAt: string;
    status: string;
    title: string;
    totalCount: number;
    xpAwarded: number;
  }>;
};

type SubmitOutcome = {
  correctCount: number;
  gemsAwarded: number;
  passed: boolean;
  totalCount: number;
  xpAwarded: number;
};

export function ExamensQuizzly() {
  const resume = useResumeQuizzly();
  const { mutate: mutateGlobal } = useSWRConfig();
  const { data: listData, mutate: mutateList } = useSWR<ExamListResponse>(
    "/api/quizzly/examens",
    fetcher
  );
  const year = (resume.data?.schoolYear ?? "3e") as SchoolYear;
  const matieres = PROGRAM[year] ?? [];

  const [examType, setExamType] = useState<ExamType>("catchup");
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [questionCount, setQuestionCount] = useState<number>(15);
  const [durationMinutes, setDurationMinutes] = useState<number>(20);
  const [busy, setBusy] = useState(false);

  const [activeExam, setActiveExam] = useState<ExamSession | null>(null);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null);

  const autoSubmittedExamIdRef = useRef<string | null>(null);
  const submitExamRef = useRef<() => Promise<void>>(async () => undefined);
  submitExamRef.current = submitExam;

  useEffect(() => {
    if (!activeExam || outcome) return;
    const updateTimer = () => {
      const rem = Math.max(
        0,
        Math.floor((Date.parse(activeExam.expiresAt) - Date.now()) / 1000)
      );
      setRemainingSec(rem);
      // BUG-32 (Q4 défaut A) : soumission automatique juste avant l'échéance
      // (marge réseau 2 s) afin de préserver la garde stricte serveur C-07.
      if (rem <= 2 && autoSubmittedExamIdRef.current !== activeExam.id) {
        autoSubmittedExamIdRef.current = activeExam.id;
        toast.info("Temps écoulé : envoi automatique de votre copie.");
        void submitExamRef.current();
      }
    };
    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [activeExam, outcome]);

  function toggleSubject(id: string) {
    setSelectedSubjects((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function startSession() {
    setBusy(true);
    setOutcome(null);
    try {
      const res = await fetch("/api/quizzly/examens", {
        body: JSON.stringify({
          durationSeconds: durationMinutes * 60,
          examType,
          questionCount,
          subjectIds: selectedSubjects,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as
        | (ExamSession & { message?: string })
        | null;
      if (!res.ok || !body) {
        toast.error(body?.message || "Impossible de démarrer l'examen.");
        return;
      }
      setActiveExam(body);
      setAnswers({});
      await mutateList();
    } finally {
      setBusy(false);
    }
  }

  async function submitExam() {
    if (!activeExam) return;
    setBusy(true);
    try {
      const formatted = activeExam.questions.map((q) => ({
        questionId: q.id,
        selectedIndexes: answers[q.id] ?? [],
      }));
      const res = await fetch(`/api/quizzly/examens/${activeExam.id}`, {
        body: JSON.stringify({ answers: formatted }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as
        | (SubmitOutcome & { message?: string })
        | null;
      if (!res.ok || !body) {
        toast.error(body?.message || "Correction impossible.");
        return;
      }
      setOutcome(body);
      await Promise.all([mutateList(), mutateGlobal("/api/quizzly/resume")]);
      toast.success(`Copie corrigée : ${body.correctCount}/${body.totalCount}`);
    } finally {
      setBusy(false);
    }
  }

  if (activeExam) {
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
        <div className="surface-card flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">{activeExam.title}</h1>
            <p className="text-xs text-muted-foreground">
              {activeExam.questions.length} questions · Mode sans interruption
            </p>
          </div>
          {outcome ? (
            <Badge tone={outcome.passed ? "success" : "warning"}>
              Score : {outcome.correctCount}/{outcome.totalCount} (+
              {outcome.xpAwarded} XP)
            </Badge>
          ) : (
            <Badge
              className="inline-flex items-center gap-1 tabular-nums"
              tone="warning"
            >
              <ClockIcon className="size-3.5" />
              <span>
                {mins}:{String(secs).padStart(2, "0")}
              </span>
            </Badge>
          )}
        </div>

        {outcome && (
          <div className="surface-card flex flex-wrap items-center justify-between gap-3 border-success/40 bg-success/5">
            <div>
              <p className="text-sm font-semibold">
                {outcome.passed
                  ? "Épreuve blanche réussie !"
                  : "Épreuve terminée — vos erreurs ont été ajoutées au deck FSRS."}
              </p>
              <p className="text-xs text-muted-foreground">
                +{outcome.xpAwarded} XP · +{outcome.gemsAwarded} gemmes
              </p>
            </div>
            <Button
              onClick={() => {
                setActiveExam(null);
                setOutcome(null);
              }}
              size="sm"
              type="button"
            >
              Retour aux épreuves
            </Button>
          </div>
        )}

        <div className="flex flex-col gap-4">
          {activeExam.questions.map((q, idx) => {
            const sel = answers[q.id] ?? [];
            return (
              <div className="surface-card flex flex-col gap-3" key={q.id}>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    Question {idx + 1}/{activeExam.questions.length} ·{" "}
                    {q.subjectLabel}
                  </span>
                  <span>
                    {q.type === "multiple_choice"
                      ? "Choix multiple"
                      : "Choix unique"}
                  </span>
                </div>
                <p className="text-sm font-semibold">{q.question}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {q.options.map((opt, pos) => {
                    const checked = sel.includes(pos);
                    return (
                      <button
                        className={cn(
                          "rounded-xl border p-3 text-left text-xs font-medium transition cursor-pointer",
                          checked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background hover:bg-muted"
                        )}
                        disabled={Boolean(outcome)}
                        key={`${q.id}-${pos}`}
                        onClick={() => {
                          if (outcome) return;
                          setAnswers((prev) => {
                            const cur = prev[q.id] ?? [];
                            const next =
                              q.type === "multiple_choice"
                                ? cur.includes(pos)
                                  ? cur.filter((x) => x !== pos)
                                  : [...cur, pos]
                                : [pos];
                            return { ...prev, [q.id]: next };
                          });
                        }}
                        type="button"
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {!outcome && (
          <div className="flex items-center justify-between gap-3">
            <Button
              onClick={() => setActiveExam(null)}
              type="button"
              variant="ghost"
            >
              Annuler
            </Button>
            <Button
              disabled={busy}
              onClick={() => void submitExam()}
              type="button"
            >
              <CheckIcon className="size-4" />
              <span>{busy ? "Correction…" : "Rendre ma copie"}</span>
            </Button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-6">
      <div className="surface-card flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-info">
          <GraduationCapIcon className="size-4" />
          <span>Mode Examen &amp; Rattrapage</span>
        </div>
        <h1 className="text-2xl font-semibold">
          Brevet blanc, Bac blanc &amp; Rattrapage ciblé
        </h1>
        <p className="text-xs text-muted-foreground">
          Composez une épreuve chronométrée multi-matières ou ciblez vos erreurs
          récentes pour consolider vos acquis.
        </p>
      </div>

      <div className="surface-card flex flex-col gap-4">
        <h2 className="text-sm font-semibold">Configurer une session</h2>
        <div className="flex flex-wrap gap-2">
          {(
            [
              {
                desc: "Priorité aux notions ratées récemment",
                id: "catchup",
                label: "Rattrapage ciblé",
              },
              {
                desc: "Épreuve type collège (sans perte de cœurs)",
                id: "brevet_blanc",
                label: "Brevet blanc",
              },
              {
                desc: "Épreuve type lycée & spécialités",
                id: "bac_blanc",
                label: "Bac blanc",
              },
            ] as const
          ).map((mode) => (
            <button
              className="chip flex flex-col items-start px-4 py-2 text-left"
              data-active={examType === mode.id ? "true" : "false"}
              key={mode.id}
              onClick={() => setExamType(mode.id)}
              type="button"
            >
              <span className="font-semibold text-xs">{mode.label}</span>
              <span className="text-[10px] opacity-80">{mode.desc}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium">
            <span>Nombre de questions</span>
            <select
              className="field-input"
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              value={questionCount}
            >
              <option value={10}>10 questions</option>
              <option value={15}>15 questions</option>
              <option value={20}>20 questions</option>
              <option value={30}>30 questions</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            <span>Durée de l&apos;épreuve</span>
            <select
              className="field-input"
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              value={durationMinutes}
            >
              <option value={10}>10 minutes</option>
              <option value={20}>20 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Matières incluses (vide = toutes vos matières de {year}) :
          </span>
          <div className="flex flex-wrap gap-1.5">
            {matieres.map((m) => (
              <button
                className="chip text-xs"
                data-active={selectedSubjects.includes(m.id) ? "true" : "false"}
                key={m.id}
                onClick={() => toggleSubject(m.id)}
                type="button"
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <Button
          disabled={busy}
          onClick={() => void startSession()}
          type="button"
        >
          <SparklesIcon className="size-4" />
          <span>{busy ? "Préparation…" : "Démarrer l'épreuve"}</span>
        </Button>
      </div>

      {listData && listData.sessions.length > 0 && (
        <div className="surface-card flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Épreuves récentes</h2>
          <ul className="flex flex-col gap-2">
            {listData.sessions.map((s) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                key={s.id}
              >
                <div>
                  <p className="font-semibold">{s.title}</p>
                  <p className="text-muted-foreground">
                    {s.score === null
                      ? `En cours (${s.totalCount} questions)`
                      : `Score : ${s.score}/${s.totalCount}`}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-medium text-q-level">
                  <ZapIcon className="size-3.5" />+{s.xpAwarded} XP
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
