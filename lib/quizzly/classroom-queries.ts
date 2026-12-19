import "server-only";

import { randomInt } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  quizzlyAssignment,
  quizzlyAssignmentSubmission,
  quizzlyClassroom,
  quizzlyClassroomMember,
  quizzlyLeagueSeat,
} from "@/lib/db/schema";
import { corrigerQuiz } from "@/lib/quizzly/grade";
import { obtenirQuiz } from "@/lib/quizzly/load";
import { portraitsPour } from "@/lib/quizzly/portraits";
import type { SchoolYear } from "@/lib/quizzly/program";
import { jourParis, semaineIso } from "@/lib/quizzly/rules";
import type { SubmittedAnswer } from "@/lib/quizzly/schema";

const INVITE_CODE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function genererCodeClasse(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  // 10 caractères CSPRNG sur alphabet de 32 → 50 bits d'entropie ; tient dans varchar(16).
  for (let i = 0; i < 10; i += 1) {
    suffix += chars[randomInt(0, chars.length)] ?? "C";
  }
  return `CLS-${suffix}`;
}

export async function listerClasses(userId: string) {
  await dbReady();
  const db = getDb();
  const semaine = semaineIso(jourParis(new Date()));

  const memberships = await db
    .select()
    .from(quizzlyClassroomMember)
    .where(eq(quizzlyClassroomMember.userId, userId));

  const classIds = memberships.map((m) => m.classroomId);
  if (classIds.length === 0) {
    return [];
  }

  const [classes, allMembers, assignments, submissions] = await Promise.all([
    db
      .select()
      .from(quizzlyClassroom)
      .where(inArray(quizzlyClassroom.id, classIds))
      .orderBy(desc(quizzlyClassroom.createdAt)),
    db
      .select()
      .from(quizzlyClassroomMember)
      .where(inArray(quizzlyClassroomMember.classroomId, classIds)),
    db
      .select()
      .from(quizzlyAssignment)
      .where(inArray(quizzlyAssignment.classroomId, classIds))
      .orderBy(desc(quizzlyAssignment.createdAt)),
    db
      .select()
      .from(quizzlyAssignmentSubmission)
      .where(eq(quizzlyAssignmentSubmission.userId, userId)),
  ]);

  const userIds = [...new Set(allMembers.map((m) => m.userId))];
  const [portraits, seats] = await Promise.all([
    portraitsPour(userIds),
    userIds.length > 0
      ? db
          .select({
            userId: quizzlyLeagueSeat.userId,
            weeklyXp: quizzlyLeagueSeat.weeklyXp,
          })
          .from(quizzlyLeagueSeat)
          .where(
            and(
              inArray(quizzlyLeagueSeat.userId, userIds),
              eq(quizzlyLeagueSeat.weekKey, semaine)
            )
          )
      : Promise.resolve([]),
  ]);

  const xpMap = new Map(seats.map((s) => [s.userId, s.weeklyXp]));
  const subMap = new Map(submissions.map((s) => [s.assignmentId, s]));
  const roleMap = new Map(memberships.map((m) => [m.classroomId, m.role]));

  return classes.map((c) => {
    const myRole = roleMap.get(c.id) ?? "student";
    const members = allMembers
      .filter((m) => m.classroomId === c.id)
      .map((m) => {
        const p = portraits.get(m.userId);
        return {
          avatarUrl: p?.avatarUrl ?? null,
          displayName: p?.displayName ?? "Élève",
          role: m.role,
          userId: m.userId,
          username: p?.username ?? "",
          weeklyXp: xpMap.get(m.userId) ?? 0,
        };
      })
      .sort((a, b) => b.weeklyXp - a.weeklyXp);

    const devoirs = assignments
      .filter((a) => a.classroomId === c.id)
      .map((a) => {
        const sub = subMap.get(a.id);
        return {
          completed: Boolean(sub),
          dueAt: a.dueAt?.toISOString() ?? null,
          id: a.id,
          myScore: sub ? `${sub.score}/${sub.totalCount}` : null,
          quizId: a.quizId,
          title: a.title,
        };
      });

    return {
      assignments: devoirs,
      id: c.id,
      inviteCode: c.inviteCode,
      inviteExpiresAt: c.inviteExpiresAt?.toISOString() ?? null,
      members,
      name: c.name,
      role: myRole,
      schoolYear: c.schoolYear,
    };
  });
}

export async function creerClasse(params: {
  name: string;
  schoolYear: SchoolYear;
  teacherId: string;
}) {
  await dbReady();
  const db = getDb();
  const inviteCode = genererCodeClasse();
  const inviteExpiresAt = new Date(Date.now() + INVITE_CODE_TTL_MS);
  const [created] = await db
    .insert(quizzlyClassroom)
    .values({
      inviteCode,
      inviteExpiresAt,
      name: params.name.trim().slice(0, 120),
      schoolYear: params.schoolYear,
      teacherId: params.teacherId,
    })
    .returning();

  if (created) {
    await db
      .insert(quizzlyClassroomMember)
      .values({
        classroomId: created.id,
        role: "teacher",
        userId: params.teacherId,
      })
      .onConflictDoNothing();
  }
  return created ?? null;
}

export async function rotationCodeClasse(
  teacherId: string,
  classroomId: string
): Promise<
  | { inviteCode: string; inviteExpiresAt: string; ok: true }
  | { message: string; ok: false }
> {
  await dbReady();
  const db = getDb();
  const [member] = await db
    .select()
    .from(quizzlyClassroomMember)
    .where(
      and(
        eq(quizzlyClassroomMember.classroomId, classroomId),
        eq(quizzlyClassroomMember.userId, teacherId),
        eq(quizzlyClassroomMember.role, "teacher")
      )
    )
    .limit(1);
  if (!member) {
    return {
      message: "Seul l'enseignant de la classe peut renouveler le code.",
      ok: false,
    };
  }
  const inviteCode = genererCodeClasse();
  const inviteExpiresAt = new Date(Date.now() + INVITE_CODE_TTL_MS);
  const [updated] = await db
    .update(quizzlyClassroom)
    .set({ inviteCode, inviteExpiresAt })
    .where(eq(quizzlyClassroom.id, classroomId))
    .returning({
      inviteCode: quizzlyClassroom.inviteCode,
      inviteExpiresAt: quizzlyClassroom.inviteExpiresAt,
    });
  if (!updated) {
    return { message: "Classe introuvable.", ok: false };
  }
  return {
    inviteCode: updated.inviteCode,
    inviteExpiresAt: (updated.inviteExpiresAt ?? inviteExpiresAt).toISOString(),
    ok: true,
  };
}

export async function rejoindreClasse(
  userId: string,
  inviteCode: string
): Promise<{ classroomId: string; ok: true } | { message: string; ok: false }> {
  await dbReady();
  const db = getDb();
  const code = inviteCode.trim().toUpperCase();
  const [classe] = await db
    .select()
    .from(quizzlyClassroom)
    .where(eq(quizzlyClassroom.inviteCode, code))
    .limit(1);
  if (!classe) {
    return { message: "Code de classe introuvable.", ok: false };
  }
  if (classe.inviteExpiresAt && classe.inviteExpiresAt.getTime() < Date.now()) {
    return {
      message: "Ce code d'invitation de classe a expiré.",
      ok: false,
    };
  }
  await db
    .insert(quizzlyClassroomMember)
    .values({
      classroomId: classe.id,
      role: "student",
      userId,
    })
    .onConflictDoNothing();
  return { classroomId: classe.id, ok: true };
}

export async function creerDevoirClasse(params: {
  classroomId: string;
  dueAt?: Date | null;
  quizId: string;
  teacherId: string;
  title: string;
}): Promise<{ id: string; ok: true } | { message: string; ok: false }> {
  await dbReady();
  const db = getDb();
  const [member] = await db
    .select()
    .from(quizzlyClassroomMember)
    .where(
      and(
        eq(quizzlyClassroomMember.classroomId, params.classroomId),
        eq(quizzlyClassroomMember.userId, params.teacherId),
        eq(quizzlyClassroomMember.role, "teacher")
      )
    )
    .limit(1);

  if (!member) {
    return {
      message: "Seul l'enseignant de la classe peut assigner un devoir.",
      ok: false,
    };
  }

  const quiz = await obtenirQuiz(params.quizId);
  if (!quiz) {
    return { message: "Identifiant de quiz introuvable.", ok: false };
  }

  const [created] = await db
    .insert(quizzlyAssignment)
    .values({
      classroomId: params.classroomId,
      dueAt: params.dueAt ?? null,
      quizId: quiz.id,
      teacherId: params.teacherId,
      title: params.title.trim().slice(0, 160),
    })
    .returning({ id: quizzlyAssignment.id });

  return { id: created?.id ?? "", ok: true };
}

export async function soumettreDevoirClasse(params: {
  answers: SubmittedAnswer[];
  assignmentId: string;
  userId: string;
}): Promise<
  | { ok: true; score: number; totalCount: number }
  | {
      message: string;
      ok: false;
      status: "forbidden" | "invalid" | "not_found";
    }
> {
  await dbReady();
  const db = getDb();
  return db.transaction(async (tx) => {
    const [assignment] = await tx
      .select()
      .from(quizzlyAssignment)
      .where(eq(quizzlyAssignment.id, params.assignmentId))
      .limit(1);
    if (!assignment) {
      return {
        message: "Devoir introuvable.",
        ok: false as const,
        status: "not_found" as const,
      };
    }

    const [member] = await tx
      .select({ userId: quizzlyClassroomMember.userId })
      .from(quizzlyClassroomMember)
      .where(
        and(
          eq(quizzlyClassroomMember.classroomId, assignment.classroomId),
          eq(quizzlyClassroomMember.userId, params.userId)
        )
      )
      .limit(1);
    if (!member) {
      return {
        message: "Vous n'appartenez pas à la classe de ce devoir.",
        ok: false as const,
        status: "forbidden" as const,
      };
    }

    const quiz = await obtenirQuiz(assignment.quizId);
    if (!quiz || quiz.questions.length === 0) {
      return {
        message: "Le quiz associé à ce devoir est introuvable.",
        ok: false as const,
        status: "invalid" as const,
      };
    }

    const grade = corrigerQuiz(quiz.questions, params.answers);
    const totalCount = Math.max(1, quiz.questions.length);
    const score = Math.min(totalCount, Math.max(0, grade.correctCount));
    const now = new Date();

    await tx
      .insert(quizzlyAssignmentSubmission)
      .values({
        assignmentId: assignment.id,
        completedAt: now,
        score,
        totalCount,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          completedAt: now,
          score,
          totalCount,
        },
        target: [
          quizzlyAssignmentSubmission.assignmentId,
          quizzlyAssignmentSubmission.userId,
        ],
      });

    return { ok: true as const, score, totalCount };
  });
}

export async function noterDevoirClasseManuel(params: {
  assignmentId: string;
  score: number;
  studentUserId: string;
  teacherId: string;
  totalCount: number;
}): Promise<
  | { ok: true; score: number; totalCount: number }
  | {
      message: string;
      ok: false;
      status: "forbidden" | "invalid" | "not_found";
    }
> {
  if (
    !Number.isInteger(params.totalCount) ||
    params.totalCount < 1 ||
    !Number.isInteger(params.score) ||
    params.score < 0 ||
    params.score > params.totalCount
  ) {
    return {
      message: "La note doit être comprise entre 0 et le total.",
      ok: false,
      status: "invalid",
    };
  }

  await dbReady();
  const db = getDb();
  return db.transaction(async (tx) => {
    const [assignment] = await tx
      .select()
      .from(quizzlyAssignment)
      .where(eq(quizzlyAssignment.id, params.assignmentId))
      .limit(1);
    if (!assignment) {
      return {
        message: "Devoir introuvable.",
        ok: false as const,
        status: "not_found" as const,
      };
    }

    const [teacher] = await tx
      .select({ userId: quizzlyClassroomMember.userId })
      .from(quizzlyClassroomMember)
      .where(
        and(
          eq(quizzlyClassroomMember.classroomId, assignment.classroomId),
          eq(quizzlyClassroomMember.userId, params.teacherId),
          eq(quizzlyClassroomMember.role, "teacher")
        )
      )
      .limit(1);
    if (!teacher) {
      return {
        message:
          "Seul l'enseignant de la classe peut saisir une note manuelle.",
        ok: false as const,
        status: "forbidden" as const,
      };
    }

    const [student] = await tx
      .select({ userId: quizzlyClassroomMember.userId })
      .from(quizzlyClassroomMember)
      .where(
        and(
          eq(quizzlyClassroomMember.classroomId, assignment.classroomId),
          eq(quizzlyClassroomMember.userId, params.studentUserId)
        )
      )
      .limit(1);
    if (!student) {
      return {
        message: "L'élève ne fait pas partie de cette classe.",
        ok: false as const,
        status: "not_found" as const,
      };
    }

    const now = new Date();
    await tx
      .insert(quizzlyAssignmentSubmission)
      .values({
        assignmentId: assignment.id,
        completedAt: now,
        score: params.score,
        totalCount: params.totalCount,
        userId: params.studentUserId,
      })
      .onConflictDoUpdate({
        set: {
          completedAt: now,
          score: params.score,
          totalCount: params.totalCount,
        },
        target: [
          quizzlyAssignmentSubmission.assignmentId,
          quizzlyAssignmentSubmission.userId,
        ],
      });

    return {
      ok: true as const,
      score: params.score,
      totalCount: params.totalCount,
    };
  });
}
