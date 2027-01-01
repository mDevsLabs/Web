import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import {
  createOrRotatePublicChatShare,
  getChatPublicShareStatus,
  revokePublicChatShare,
} from "@/lib/chat/public-share";
import { getChatById } from "@/lib/db/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Gestion propriétaire du lien public lecture seule `/c/[token]` d'une
 * conversation. Le jeton clair n'est retourné qu'une seule fois à `POST`.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Conversation introuvable.",
      status: 404,
    });
  }
  const status = await getChatPublicShareStatus({
    chatId: id,
    userId: session.userId,
  });
  if (!status) {
    return errorResponse("not_found", {
      message: "Conversation introuvable.",
      status: 404,
    });
  }
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const limited = await enforceApiRateLimit({
    action: "chat_mutation",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Conversation introuvable.",
      status: 404,
    });
  }
  const existingChat = await getChatById({ id });
  if (!existingChat || existingChat.mode === "may") {
    return errorResponse("not_found", {
      message: "Conversation introuvable.",
      status: 404,
    });
  }
  const created = await createOrRotatePublicChatShare({
    chatId: id,
    userId: session.userId,
  });
  if (!created.ok) {
    return errorResponse(
      created.status === 404 ? "not_found" : "access_denied",
      { message: created.message, status: created.status }
    );
  }
  return NextResponse.json(
    {
      active: true,
      createdAt: created.createdAt,
      path: `/c/${created.token}`,
      token: created.token,
    },
    { headers: { "Cache-Control": "no-store" }, status: 201 }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const limited = await enforceApiRateLimit({
    action: "chat_mutation",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Conversation introuvable.",
      status: 404,
    });
  }
  const revoked = await revokePublicChatShare({
    chatId: id,
    userId: session.userId,
  });
  if (!revoked) {
    return errorResponse("not_found", {
      message: "Conversation introuvable.",
      status: 404,
    });
  }
  return NextResponse.json(
    { active: false, revoked: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
