import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  creerClasse,
  creerDevoirClasse,
  listerClasses,
  rejoindreClasse,
  soumettreDevoirClasse,
} from "@/lib/quizzly/classroom-queries";
import { origineConfiance } from "@/lib/quizzly/http";
import { SCHOOL_YEARS } from "@/lib/quizzly/program";

const postSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("create"),
      name: z.string().trim().min(2).max(120),
      schoolYear: z.enum(SCHOOL_YEARS),
    })
    .strict(),
  z
    .object({
      action: z.literal("join"),
      inviteCode: z.string().trim().min(3).max(16),
    })
    .strict(),
  z
    .object({
      action: z.literal("assign"),
      classroomId: z.string().uuid(),
      dueAt: z.string().datetime().optional(),
      quizId: z.string().trim().min(3).max(160),
      title: z.string().trim().min(2).max(160),
    })
    .strict(),
  z
    .object({
      action: z.literal("submit"),
      assignmentId: z.string().uuid(),
      score: z.number().int().min(0).max(30),
      totalCount: z.number().int().min(1).max(30),
    })
    .strict(),
]);

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const classes = await listerClasses(session.userId);
  return NextResponse.json(
    { classes },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(request: Request) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
    });
  }
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const body = await request.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const data = parsed.data;
  if (data.action === "create") {
    const classroom = await creerClasse({
      name: data.name,
      schoolYear: data.schoolYear,
      teacherId: session.userId,
    });
    return NextResponse.json(
      { classroom },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (data.action === "join") {
    const res = await rejoindreClasse(session.userId, data.inviteCode);
    if (!res.ok) {
      return errorResponse("not_found", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (data.action === "assign") {
    const res = await creerDevoirClasse({
      classroomId: data.classroomId,
      dueAt: data.dueAt ? new Date(data.dueAt) : null,
      quizId: data.quizId,
      teacherId: session.userId,
      title: data.title,
    });
    if (!res.ok) {
      return errorResponse("invalid_request", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  await soumettreDevoirClasse({
    assignmentId: data.assignmentId,
    score: data.score,
    totalCount: data.totalCount,
    userId: session.userId,
  });
  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
