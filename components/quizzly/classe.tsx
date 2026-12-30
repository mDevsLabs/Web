"use client";

import {
  BookOpenIcon,
  CheckCircle2Icon,
  GraduationCapIcon,
  PlusIcon,
  UsersIcon,
} from "@mdevs/icons";
import { Badge, Button, Input } from "@mdevs/ui/primitives";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { SCHOOL_YEARS, type SchoolYear } from "@/lib/quizzly/program";
import { fetcher } from "@/lib/utils";

type ClassroomData = {
  classes: Array<{
    assignments: Array<{
      completed: boolean;
      dueAt: string | null;
      id: string;
      myScore: string | null;
      quizId: string;
      title: string;
    }>;
    id: string;
    inviteCode: string;
    members: Array<{
      displayName: string;
      role: string;
      userId: string;
      username: string;
      weeklyXp: number;
    }>;
    name: string;
    role: string;
    schoolYear: string;
  }>;
};

export function ClasseQuizzly() {
  const { data, isLoading, mutate } = useSWR<ClassroomData>(
    "/api/quizzly/classe",
    fetcher
  );
  const [className, setClassName] = useState("");
  const [schoolYear, setSchoolYear] = useState<SchoolYear>("3e");
  const [joinCode, setJoinCode] = useState("");
  const [assignTitle, setAssignTitle] = useState("");
  const [assignQuizId, setAssignQuizId] = useState(
    "3e/mathematiques/01/u1/q01"
  );
  const [busy, setBusy] = useState(false);

  async function callApi(payload: unknown, msg: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/quizzly/classe", {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        toast.error(body?.message || "Action impossible.");
        return;
      }
      toast.success(msg);
      await mutate();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-6">
      <div className="surface-card flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-info">
          <GraduationCapIcon className="size-4" />
          <span>Espace Classe &amp; Enseignant</span>
        </div>
        <h1 className="text-2xl font-semibold">
          Groupes-classes, Devoirs assignés &amp; Suivi
        </h1>
        <p className="text-xs text-muted-foreground">
          Créez votre classe pour assigner des quiz ou rejoignez celle de votre
          professeur grâce au code d&apos;invitation.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="surface-card flex flex-col gap-3">
          <h2 className="text-sm font-semibold">
            Rejoindre une classe (Élève)
          </h2>
          <div className="flex gap-2">
            <Input
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Code classe (ex: CLS-A1B2C3)"
              value={joinCode}
            />
            <Button
              disabled={busy || joinCode.trim().length < 3}
              onClick={() =>
                void callApi(
                  { action: "join", inviteCode: joinCode },
                  "Classe rejointe !"
                ).then(() => setJoinCode(""))
              }
              type="button"
            >
              Rejoindre
            </Button>
          </div>
        </div>

        <div className="surface-card flex flex-col gap-3">
          <h2 className="text-sm font-semibold">
            Créer une classe (Enseignant)
          </h2>
          <div className="flex flex-wrap gap-2">
            <Input
              className="flex-1 min-w-36"
              onChange={(e) => setClassName(e.target.value)}
              placeholder="Nom (ex: 3e B — Maths)"
              value={className}
            />
            <select
              className="field-input text-xs"
              onChange={(e) => setSchoolYear(e.target.value as SchoolYear)}
              value={schoolYear}
            >
              {SCHOOL_YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <Button
              disabled={busy || className.trim().length < 2}
              onClick={() =>
                void callApi(
                  { action: "create", name: className, schoolYear },
                  "Classe créée !"
                ).then(() => setClassName(""))
              }
              type="button"
            >
              <PlusIcon className="size-4" />
              <span>Créer</span>
            </Button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="surface-card text-xs text-muted-foreground">
          Chargement de vos classes…
        </div>
      ) : (data?.classes.length ?? 0) === 0 ? (
        <div className="surface-card text-xs text-muted-foreground">
          Vous n&apos;êtes inscrit dans aucune classe pour le moment.
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {data?.classes.map((cls) => (
            <div className="surface-card flex flex-col gap-4" key={cls.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">{cls.name}</h2>
                  <p className="text-xs text-muted-foreground">
                    Niveau {cls.schoolYear} · Code d&apos;invitation :{" "}
                    <span className="font-mono font-semibold text-foreground">
                      {cls.inviteCode}
                    </span>
                  </p>
                </div>
                <Badge tone={cls.role === "teacher" ? "accent" : "neutral"}>
                  {cls.role === "teacher" ? "Enseignant" : "Élève"}
                </Badge>
              </div>

              {cls.role === "teacher" && (
                <div className="flex flex-wrap gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                  <Input
                    className="flex-1 min-w-44 text-xs"
                    onChange={(e) => setAssignTitle(e.target.value)}
                    placeholder="Titre du devoir (ex: DM Théorème de Thalès)"
                    value={assignTitle}
                  />
                  <Input
                    className="flex-1 min-w-44 text-xs"
                    onChange={(e) => setAssignQuizId(e.target.value)}
                    placeholder="ID quiz (ex: 3e/mathematiques/01/u1/q01)"
                    value={assignQuizId}
                  />
                  <Button
                    disabled={
                      busy ||
                      assignTitle.trim().length < 2 ||
                      assignQuizId.trim().length < 3
                    }
                    onClick={() =>
                      void callApi(
                        {
                          action: "assign",
                          classroomId: cls.id,
                          quizId: assignQuizId.trim(),
                          title: assignTitle.trim(),
                        },
                        "Devoir assigné à la classe !"
                      ).then(() => setAssignTitle(""))
                    }
                    size="sm"
                    type="button"
                  >
                    Assigner un devoir
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <BookOpenIcon className="size-3.5" />
                    <span>Devoirs ({cls.assignments.length})</span>
                  </h3>
                  {cls.assignments.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Aucun devoir assigné.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {cls.assignments.map((a) => (
                        <li
                          className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-2.5 text-xs"
                          key={a.id}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{a.title}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {a.completed
                                ? `Rendu · Note : ${a.myScore}`
                                : "À faire"}
                            </p>
                          </div>
                          {a.completed ? (
                            <CheckCircle2Icon className="size-4 text-success shrink-0" />
                          ) : (
                            <Link
                              className="chip py-1 text-[11px]"
                              data-active="true"
                              href={`/quizzly/quiz/${a.quizId}`}
                            >
                              Faire
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <UsersIcon className="size-3.5" />
                    <span>Membres ({cls.members.length})</span>
                  </h3>
                  <ul className="flex flex-col gap-1.5">
                    {cls.members.map((m) => (
                      <li
                        className="flex items-center justify-between rounded-xl border border-border/60 px-3 py-2 text-xs"
                        key={m.userId}
                      >
                        <span>
                          {m.displayName}{" "}
                          <span className="text-[10px] text-muted-foreground">
                            ({m.role === "teacher" ? "Prof" : "Élève"})
                          </span>
                        </span>
                        <span className="font-medium text-q-level">
                          {m.weeklyXp} XP
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
