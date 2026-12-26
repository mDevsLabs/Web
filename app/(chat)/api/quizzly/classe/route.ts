import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getClientIp } from "@/lib/net/client-ip";
import {
  creerClasse,
  creerDevoirClasse,
  listerClasses,
  noterDevoirClasseManuel,
  rejoindreClasse,
  rotationCodeClasse,
  soumettreDevoirClasse,
} from "@/lib/quizzly/classroom-queries";
import { origineConfiance } from "@/lib/quizzly/http";
import { SCHOOL_YEARS } from "@/lib/quizzly/program";
import { answerSchema } from "@/lib/quizzly/schema";
import {
  checkKeyedRateLimit,
  RateLimitUnavailableError,
} from "@/lib/ratelimit";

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
      inviteCode: z.string().trim().min(3).max(32),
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
      answers: z.array(answerSchema).max(50),
      assignmentId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("manual_grade"),
      assignmentId: z.string().uuid(),
      score: z.number().int().min(0).max(100),
      studentUserId: z.string().trim().min(1).max(120),
      totalCount: z.number().int().min(1).max(100),
    })
    .strict()
    .refine((d) => d.score <= d.totalCount, {
      message: "La note ne peut pas dépasser le total.",
      path: ["score"],
    }),
  z
    .object({
      action: z.literal("rotate_code"),
      classroomId: z.string().uuid(),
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
  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.STANDARD_CRUD,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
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
    const ip = getClientIp(request.headers) ?? "unknown";
    const codeHash = createHash("sha256")
      .update(data.inviteCode.trim().toUpperCase())
      .digest("hex")
      .slice(0, 32);
    try {
      const checks = await Promise.all([
        checkKeyedRateLimit({
          critical: true,
          key: `quizzly:classroom-join:user:${session.userId}`,
          limit: 10,
          scope: "quizzly-invite",
          windowSeconds: 300,
        }),
        checkKeyedRateLimit({
          critical: true,
          key: `quizzly:classroom-join:ip:${ip}`,
          limit: 20,
          scope: "quizzly-invite",
          windowSeconds: 300,
        }),
        checkKeyedRateLimit({
          critical: true,
          key: `quizzly:classroom-join:code:${codeHash}`,
          limit: 30,
          scope: "quizzly-invite",
          windowSeconds: 300,
        }),
      ]);
      const denied = checks.find((rl) => !rl.allowed);
      if (denied && !denied.allowed) {
        const res = errorResponse("rate_limited", {
          message: "Trop de tentatives de code de classe. Réessayez plus tard.",
        });
        res.headers.set("Retry-After", String(denied.retryAfterSeconds));
        return res;
      }
    } catch (err) {
      if (err instanceof RateLimitUnavailableError) {
        return errorResponse("service_unavailable", {
          message:
            "Vérification anti-abus indisponible. Réessayez dans quelques minutes.",
        });
      }
      throw err;
    }
    const res = await rejoindreClasse(session.userId, data.inviteCode);
    if (!res.ok) {
      return errorResponse("not_found", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (data.action === "rotate_code") {
    const res = await rotationCodeClasse(session.userId, data.classroomId);
    if (!res.ok) {
      return errorResponse("access_denied", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (data.action === "manual_grade") {
    const res = await noterDevoirClasseManuel({
      assignmentId: data.assignmentId,
      score: data.score,
      studentUserId: data.studentUserId,
      teacherId: session.userId,
      totalCount: data.totalCount,
    });
    if (!res.ok) {
      const code =
        res.status === "forbidden"
          ? "access_denied"
          : res.status === "not_found"
            ? "not_found"
            : "invalid_request";
      return errorResponse(code, { message: res.message });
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

  const res = await soumettreDevoirClasse({
    answers: data.answers,
    assignmentId: data.assignmentId,
    userId: session.userId,
  });
  if (!res.ok) {
    const code =
      res.status === "forbidden"
        ? "access_denied"
        : res.status === "not_found"
          ? "not_found"
          : "invalid_request";
    return errorResponse(code, { message: res.message });
  }
  return NextResponse.json(res, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
