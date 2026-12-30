import { z } from "zod";
import { chatOwnerMatches } from "@/lib/agent/channel";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  hashChatPin,
  isLegacyChatPinHash,
  verifyChatPin,
} from "@/lib/chat/pin-hash";
import {
  clearChatUnlockCookie,
  setChatUnlockCookie,
} from "@/lib/chat/unlock-cookie";
import { isChatUnlockConfigured } from "@/lib/chat/unlock-token";
import {
  deleteChatSecurity,
  getChatById,
  getChatSecurity,
  refreshChatPinHash,
  upsertChatSecurity,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { checkChatPinAttempt, resetChatPinAttempt } from "@/lib/ratelimit";

const pinValue = z
  .string()
  .regex(/^\d{4,6}$/, "Le code PIN doit contenir 4 à 6 chiffres.");

const saveSchema = z
  .object({
    confirmPin: pinValue,
    currentPin: pinValue.optional(),
    pin: pinValue,
  })
  .refine((value) => value.pin === value.confirmPin, {
    message: "Les deux codes PIN ne correspondent pas.",
    path: ["confirmPin"],
  });

const removeSchema = z.object({ currentPin: pinValue });

function invalidId() {
  return errorResponse("invalid_request", {
    message: "Identifiant de conversation invalide.",
  });
}

// Routes de gestion du PIN : réservées au propriétaire, à tout forfait.
// `POST` crée ou remplace, `DELETE` retire. Une conversation privée ou Agent
// ne peut pas être sécurisée ; le retrait reste possible sur une ligne
// résiduelle pour ne jamais enfermer un propriétaire.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return invalidId();
  }

  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const { user, userId } = session;

  try {
    const chat = await getChatById({ id });
    if (!chat || chat.mode === "may") {
      return errorResponse("not_found", {
        message: "Conversation introuvable.",
      });
    }
    if (
      !chatOwnerMatches({
        chatUserId: chat.userId,
        email: user.email,
        userId,
        username: user.username,
      })
    ) {
      return errorResponse("access_denied");
    }
    if (chat.visibility !== "public") {
      return errorResponse("invalid_request", {
        message: "Seules les conversations publiques peuvent être sécurisées.",
      });
    }
    if (chat.mode !== "chat") {
      return errorResponse("invalid_request", {
        message: "Seules les conversations classiques peuvent être sécurisées.",
      });
    }
    if (!isChatUnlockConfigured()) {
      return errorResponse("service_unavailable", {
        message:
          "Le verrouillage des conversations est momentanément indisponible.",
      });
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
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: parsed.error.issues[0]?.message ?? "Données invalides.",
      });
    }

    const existing = await getChatSecurity({ chatId: id });
    if (existing) {
      if (!parsed.data.currentPin) {
        return errorResponse("invalid_request", {
          message: "Le code PIN actuel est requis pour modifier la protection.",
        });
      }
      const limited = await checkChatPinAttempt({ chatId: id, userId });
      if (!limited.allowed) {
        return errorResponse("rate_limited", {
          details: { retryAfterSeconds: limited.retryAfterSeconds },
          message: "Trop de tentatives. Réessayez dans quelques minutes.",
        });
      }
      if (!(await verifyChatPin(parsed.data.currentPin, existing.pinHash))) {
        return errorResponse("access_denied", {
          message: "Code PIN actuel incorrect.",
        });
      }
      await resetChatPinAttempt({ chatId: id, userId });
      // Hash hérité encore valide : il est ré-encodé au passage, avant même
      // le remplacement demandé. `upsertChatSecurity` réécrit le hash de toute
      // façon ; ce chemin couvre le cas où l'écriture qui suit échoue.
      if (isLegacyChatPinHash(existing.pinHash)) {
        await refreshChatPinHash({
          chatId: id,
          pinHash: await hashChatPin(parsed.data.currentPin),
        }).catch((error) => {
          console.error("Ré-encodage du PIN impossible :", error);
        });
      }
    }

    const saved = await upsertChatSecurity({
      chatId: id,
      pinHash: await hashChatPin(parsed.data.pin),
    });
    if (!saved) {
      return errorResponse("invalid_request", {
        message:
          "Seules les conversations publiques peuvent être sécurisées. Vérifiez la visibilité de la conversation.",
      });
    }

    const cookieSet = await setChatUnlockCookie({
      chatId: id,
      pinVersion: saved.pinVersion,
      userId,
    });
    if (!cookieSet) {
      return errorResponse("service_unavailable", {
        message:
          "Le verrouillage des conversations est momentanément indisponible.",
      });
    }

    return Response.json({ isSecure: true, secured: true });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    console.error("Erreur d'épinglage du chat :", error);
    return errorResponse("database_error");
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return invalidId();
  }

  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const { user, userId } = session;

  try {
    const chat = await getChatById({ id });
    if (!chat || chat.mode === "may") {
      return errorResponse("not_found", {
        message: "Conversation introuvable.",
      });
    }
    if (
      !chatOwnerMatches({
        chatUserId: chat.userId,
        email: user.email,
        userId,
        username: user.username,
      })
    ) {
      return errorResponse("access_denied");
    }

    const existing = await getChatSecurity({ chatId: id });
    if (!existing) {
      await clearChatUnlockCookie(id);
      return Response.json({ isSecure: false, secured: false });
    }

    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const body = bodyResult2.data;
    const parsed = removeSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: parsed.error.issues[0]?.message ?? "Code PIN actuel requis.",
      });
    }

    const limited = await checkChatPinAttempt({ chatId: id, userId });
    if (!limited.allowed) {
      return errorResponse("rate_limited", {
        details: { retryAfterSeconds: limited.retryAfterSeconds },
        message: "Trop de tentatives. Réessayez dans quelques minutes.",
      });
    }
    if (!(await verifyChatPin(parsed.data.currentPin, existing.pinHash))) {
      return errorResponse("access_denied", {
        message: "Code PIN actuel incorrect.",
      });
    }
    await resetChatPinAttempt({ chatId: id, userId });

    await deleteChatSecurity({ chatId: id });
    await clearChatUnlockCookie(id);
    return Response.json({ isSecure: false, secured: false });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    console.error("Erreur de désépinglage du chat :", error);
    return errorResponse("database_error");
  }
}
