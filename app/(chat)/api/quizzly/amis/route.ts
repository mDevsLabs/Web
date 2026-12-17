import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { origineConfiance } from "@/lib/quizzly/http";
import {
  creerDefi,
  creerLiguePrivee,
  enregistrerScoreDefi,
  envoyerDemandeAmi,
  listerEspaceSocial,
  rejoindreLiguePrivee,
  repondreDemandeAmi,
} from "@/lib/quizzly/social-queries";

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
      challengeId: z.string().uuid(),
      score: z.number().int().min(0).max(20),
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
      inviteCode: z.string().trim().min(3).max(16),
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
  const body = await request.json().catch(() => null);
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
      challengeId: data.challengeId,
      score: data.score,
      userId: session.userId,
    });
    if (!res) {
      return errorResponse("not_found", { message: "Défi introuvable." });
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

  const res = await rejoindreLiguePrivee(session.userId, data.inviteCode);
  if (!res.ok) {
    return errorResponse("not_found", { message: res.message });
  }
  return NextResponse.json(res, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
