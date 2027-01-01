import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { memoryLimitForTier } from "@/lib/auth/plan";
import { requireMayAccess } from "@/lib/may/access";
import {
  createSharedMemoryFromMay,
  deleteSharedMemoryForUser,
  listSharedMemoriesForMay,
  updateSharedMemoryFromSettings,
} from "@/lib/may/memory";

const createMemorySchema = z.object({
  content: z.string().trim().min(1).max(2000),
  isImportant: z.boolean().optional(),
  kind: z.enum(["fact", "preference", "interest"]).optional(),
});

const patchMemorySchema = z.object({
  content: z.string().trim().min(1).max(2000).optional(),
  id: z.string().uuid(),
  isEnabled: z.boolean().optional(),
  isImportant: z.boolean().optional(),
  kind: z.enum(["fact", "preference", "interest"]).optional(),
});

const deleteMemorySchema = z.object({
  id: z.string().uuid(),
});

export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const memories = await listSharedMemoriesForMay({
      includeDisabled: true,
      userId: access.context.userId,
    });
    return Response.json(
      {
        limit: memoryLimitForTier(access.context.tier),
        memories,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/memory", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger la mémoire partagée.",
    });
  }
}

export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  try {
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
    const raw = bodyResult.data;
    const parsed = createMemorySchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Le contenu du souvenir est invalide.",
      });
    }

    const res = await createSharedMemoryFromMay({
      content: parsed.data.content,
      isImportant: parsed.data.isImportant,
      kind: parsed.data.kind ?? "fact",
      origin: "manual",
      tier: access.context.tier,
      userId: access.context.userId,
    });

    if (!res.ok) {
      return errorResponse(
        res.code === "limit_reached" ? "quota_exceeded" : "invalid_request",
        { message: res.message }
      );
    }

    return Response.json({ memory: res.memory, ok: true }, { status: 201 });
  } catch (error) {
    logError("POST /api/may/memory", error);
    return errorResponse("internal_error", {
      message: "Impossible d'ajouter ce souvenir.",
    });
  }
}

export async function PATCH(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const raw = bodyResult2.data;
    const parsed = patchMemorySchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Modification de souvenir invalide.",
      });
    }

    const updated = await updateSharedMemoryFromSettings({
      ...parsed.data,
      userId: access.context.userId,
    });
    if (!updated) {
      return errorResponse("not_found", { message: "Souvenir introuvable." });
    }
    return Response.json({ memory: updated, ok: true });
  } catch (error) {
    logError("PATCH /api/may/memory", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier ce souvenir.",
    });
  }
}

export async function DELETE(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const idFromQuery = searchParams.get("id");
    let raw: unknown;
    if (idFromQuery) {
      raw = { id: idFromQuery };
    } else {
      const deleteBody = await readBoundedJsonBody(
        request,
        BODY_LIMITS.STANDARD_CRUD,
        { fallbackOnInvalidJson: null }
      );
      if (!deleteBody.ok) {
        return deleteBody.response;
      }
      raw = deleteBody.data;
    }
    const parsed = deleteMemorySchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Identifiant de souvenir invalide.",
      });
    }

    const deleted = await deleteSharedMemoryForUser({
      id: parsed.data.id,
      userId: access.context.userId,
    });
    if (!deleted) {
      return errorResponse("not_found", { message: "Souvenir introuvable." });
    }
    return Response.json({ ok: true });
  } catch (error) {
    logError("DELETE /api/may/memory", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer ce souvenir.",
    });
  }
}
