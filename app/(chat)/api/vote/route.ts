import { z } from "zod";
import { chatOwnerMatches } from "@/lib/agent/channel";
import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/api/bounded-body";
import { getMaiUser, type MaiUser } from "@/lib/auth/session";
import {
  getChatById,
  getVotesByChatId,
  messageBelongsToChat,
  voteMessage,
} from "@/lib/db/queries";
import type { Chat } from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";

const voteSchema = z.object({
  chatId: z.string(),
  messageId: z.string(),
  type: z.enum(["up", "down"]),
});

function isChatOwner(chat: Chat, maiUser: MaiUser): boolean {
  return chatOwnerMatches({
    chatUserId: chat.userId,
    email: maiUser.email,
    userId: maiUser.id,
    username: maiUser.username,
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const chatId = searchParams.get("chatId");

  if (!chatId) {
    return new ChatbotError(
      "bad_request:api",
      "Le paramètre chatId est requis."
    ).toResponse();
  }

  const maiUser = await getMaiUser();

  if (!maiUser) {
    return new ChatbotError("unauthorized:vote").toResponse();
  }

  const chat = await getChatById({ id: chatId });

  if (!chat) {
    return new ChatbotError("not_found:chat").toResponse();
  }

  if (!isChatOwner(chat, maiUser)) {
    return new ChatbotError("forbidden:vote").toResponse();
  }

  const votes = await getVotesByChatId({ id: chatId });

  return Response.json(votes, { status: 200 });
}

export async function PATCH(request: Request) {
  let chatId: string;
  let messageId: string;
  let type: "up" | "down";

  const bodyResult = await readBoundedJson(request, BODY_LIMITS.SIMPLE_ACTION);
  if (!bodyResult.ok) {
    if (bodyResult.reason === "too_large") {
      return payloadTooLargeResponse();
    }
    return new ChatbotError(
      "bad_request:api",
      "Les paramètres chatId, messageId et type sont requis."
    ).toResponse();
  }

  try {
    ({ chatId, messageId, type } = voteSchema.parse(bodyResult.data));
  } catch {
    return new ChatbotError(
      "bad_request:api",
      "Les paramètres chatId, messageId et type sont requis."
    ).toResponse();
  }

  const maiUser = await getMaiUser();

  if (!maiUser) {
    return new ChatbotError("unauthorized:vote").toResponse();
  }

  const chat = await getChatById({ id: chatId });

  if (!chat) {
    return new ChatbotError("not_found:vote").toResponse();
  }

  if (!isChatOwner(chat, maiUser)) {
    return new ChatbotError("forbidden:vote").toResponse();
  }

  if (!(await messageBelongsToChat({ chatId, messageId }))) {
    return new ChatbotError("not_found:vote").toResponse();
  }

  await voteMessage({
    chatId,
    messageId,
    type,
  });

  return new Response("Vote enregistré", { status: 200 });
}
