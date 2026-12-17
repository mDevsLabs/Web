import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  quizzlyAssignment,
  quizzlyAssignmentSubmission,
  quizzlyClassroom,
  quizzlyClassroomMember,
  quizzlyLeagueSeat,
} from "@/lib/db/schema";
import { obtenirQuiz } from "@/lib/quizzly/load";
import { portraitsPour } from "@/lib/quizzly/portraits";
import type { SchoolYear } from "@/lib/quizzly/program";
import { jourParis, semaineIso } from "@/lib/quizzly/rules";

function genererCodeClasse(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)] ?? "C";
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
  const [created] = await db
    .insert(quizzlyClassroom)
    .values({
      inviteCode,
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
  assignmentId: string;
  score: number;
  totalCount: number;
  userId: string;
}) {
  await dbReady();
  const db = getDb();
  await db
    .insert(quizzlyAssignmentSubmission)
    .values({
      assignmentId: params.assignmentId,
      completedAt: new Date(),
      score: params.score,
      totalCount: Math.max(1, params.totalCount),
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        completedAt: new Date(),
        score: params.score,
        totalCount: Math.max(1, params.totalCount),
      },
      target: [
        quizzlyAssignmentSubmission.assignmentId,
        quizzlyAssignmentSubmission.userId,
      ],
    });
}
