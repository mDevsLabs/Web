import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getClientIp } from "@/lib/net/client-ip";
import { origineConfiance } from "@/lib/quizzly/http";
import { answerSchema } from "@/lib/quizzly/schema";
import {
  creerDefi,
  creerLiguePrivee,
  enregistrerScoreDefi,
  envoyerDemandeAmi,
  listerEspaceSocial,
  rejoindreLiguePrivee,
  repondreDemandeAmi,
  rotationCodeLiguePrivee,
} from "@/lib/quizzly/social-queries";
import {
  checkKeyedRateLimit,
  RateLimitUnavailableError,
} from "@/lib/ratelimit";

const postSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("request"),
      identifiant: z.string().trim().min(2).max(120),
    })
    .strict(),
  z
    .object({
      action: z.literal("respond"),
      decision: z.enum(["accept", "decline", "remove"]),
      friendshipId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("challenge"),
      opponentId: z.string().min(1).max(120),
      quizId: z.string().min(3).max(160),
    })
    .strict(),
  z
    .object({
      action: z.literal("challenge_score"),
      answers: z.array(answerSchema).max(50),
      challengeId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("create_league"),
      name: z.string().trim().min(2).max(80),
    })
    .strict(),
  z
    .object({
      action: z.literal("join_league"),
      inviteCode: z.string().trim().min(3).max(32),
    })
    .strict(),
  z
    .object({
      action: z.literal("rotate_league_code"),
      leagueId: z.string().uuid(),
    })
    .strict(),
]);

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const social = await listerEspaceSocial(session.userId);
  return NextResponse.json(social, {
    headers: { "Cache-Control": "private, no-store" },
  });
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
    BODY_LIMITS.SIMPLE_ACTION,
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
  if (data.action === "request") {
    const res = await envoyerDemandeAmi(session.userId, data.identifiant);
    if (!res.ok) {
      return errorResponse("invalid_request", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  if (data.action === "respond") {
    const res = await repondreDemandeAmi(
      session.userId,
      data.friendshipId,
      data.decision
    );
    if (!res.ok) {
      return errorResponse("invalid_request", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  if (data.action === "challenge") {
    const res = await creerDefi({
      challengerId: session.userId,
      opponentId: data.opponentId,
      quizId: data.quizId,
    });
    if (!res.ok) {
      return errorResponse("invalid_request", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  if (data.action === "challenge_score") {
    const res = await enregistrerScoreDefi({
      answers: data.answers,
      challengeId: data.challengeId,
      userId: session.userId,
    });
    if (!res.ok) {
      if (res.status === "conflict") {
        return NextResponse.json(
          { error: res.message, message: res.message },
          { headers: { "Cache-Control": "private, no-store" }, status: 409 }
        );
      }
      const code = res.status === "not_found" ? "not_found" : "invalid_request";
      return errorResponse(code, { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  if (data.action === "create_league") {
    const league = await creerLiguePrivee(session.userId, data.name);
    return NextResponse.json(
      { league },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }

  if (data.action === "rotate_league_code") {
    const res = await rotationCodeLiguePrivee(session.userId, data.leagueId);
    if (!res.ok) {
      return errorResponse("access_denied", { message: res.message });
    }
    return NextResponse.json(res, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const ip = getClientIp(request.headers) ?? "unknown";
  const codeHash = createHash("sha256")
    .update(data.inviteCode.trim().toUpperCase())
    .digest("hex")
    .slice(0, 32);
  try {
    const checks = await Promise.all([
      checkKeyedRateLimit({
        critical: true,
        key: `quizzly:league-join:user:${session.userId}`,
        limit: 10,
        scope: "quizzly-invite",
        windowSeconds: 300,
      }),
      checkKeyedRateLimit({
        critical: true,
        key: `quizzly:league-join:ip:${ip}`,
        limit: 20,
        scope: "quizzly-invite",
        windowSeconds: 300,
      }),
      checkKeyedRateLimit({
        critical: true,
        key: `quizzly:league-join:code:${codeHash}`,
        limit: 30,
        scope: "quizzly-invite",
        windowSeconds: 300,
      }),
    ]);
    const denied = checks.find((rl) => !rl.allowed);
    if (denied && !denied.allowed) {
      const res = errorResponse("rate_limited", {
        message: "Trop de tentatives de code de ligue. Réessayez plus tard.",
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
  const res = await rejoindreLiguePrivee(session.userId, data.inviteCode);
  if (!res.ok) {
    return errorResponse("not_found", { message: res.message });
  }
  return NextResponse.json(res, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
