import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import {
  deleteOrSuppressMayInterest,
  listMayInterests,
  upsertDeclaredOrManualInterest,
} from "@/lib/may/interests";

const postInterestSchema = z.object({
  label: z.string().trim().min(1).max(120),
});

const deleteInterestSchema = z.object({
  id: z.string().uuid(),
});

export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const interests = await listMayInterests({
      includeSuppressed: false,
      userId: access.context.userId,
    });
    return Response.json(
      { interests },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/interests", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger vos centres d'intérêt.",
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
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = postInterestSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Centre d'intérêt invalide.",
      });
    }

    const res = await upsertDeclaredOrManualInterest({
      label: parsed.data.label,
      origin: "manual",
      tier: access.context.tier,
      userId: access.context.userId,
    });

    if (!res.ok) {
      return errorResponse("invalid_request", { message: res.message });
    }

    return Response.json({ interest: res.interest, ok: true }, { status: 201 });
  } catch (error) {
    logError("POST /api/may/interests", error);
    return errorResponse("internal_error", {
      message: "Impossible d'ajouter ce centre d'intérêt.",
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
        BODY_LIMITS.SIMPLE_ACTION,
        { fallbackOnInvalidJson: null }
      );
      if (!deleteBody.ok) {
        return deleteBody.response;
      }
      raw = deleteBody.data;
    }
    const parsed = deleteInterestSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Identifiant de centre d'intérêt invalide.",
      });
    }

    const removed = await deleteOrSuppressMayInterest({
      id: parsed.data.id,
      userId: access.context.userId,
    });
    if (!removed) {
      return errorResponse("not_found", {
        message: "Centre d'intérêt introuvable.",
      });
    }
    return Response.json({ ok: true });
  } catch (error) {
    logError("DELETE /api/may/interests", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer ce centre d'intérêt.",
    });
  }
}
