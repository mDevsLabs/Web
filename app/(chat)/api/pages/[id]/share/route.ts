import { revalidateTag } from "next/cache";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import {
  activerPageShare,
  getPageShareByPage,
  revoquerPageShare,
} from "@/lib/db/queries/pages";
import { getPageAccess } from "@/lib/pages/access";
import { pageErrorResponse, requirePageSession } from "@/lib/pages/http";
import { canManagePageShare } from "@/lib/pages/permissions";
import { presentPageShare } from "@/lib/pages/present";
import { pageShareTag } from "@/lib/pages/public";
import { origineConfiance } from "@/lib/security/origine-confiance";

type Params = { params: Promise<{ id: string }> };

const actionSchema = z.object({
  action: z.enum(["enable", "rotate"]).optional(),
});

async function auteurSeulement(pageId: string) {
  const auth = await requirePageSession();
  if ("error" in auth) {
    return { auth: null, access: null, error: auth.error };
  }
  const access = await getPageAccess({
    pageId,
    userEmail: auth.email,
    userId: auth.userId,
  });
  if (!access) {
    return {
      auth,
      access: null,
      error: errorResponse("not_found", { message: "Page introuvable." }),
    };
  }
  if (!canManagePageShare(access.role)) {
    return {
      auth,
      access,
      error: errorResponse("access_denied", {
        message: "Seul l'auteur peut partager cette page.",
      }),
    };
  }
  return { auth, access, error: null };
}

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await params;
    const { access, error } = await auteurSeulement(id);
    if (error || !access) {
      return error ?? errorResponse("not_found");
    }
    const row = await getPageShareByPage(access.page.id);
    return Response.json({ share: row ? presentPageShare(row) : null });
  } catch (error) {
    return pageErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    if (!origineConfiance(request)) {
      return errorResponse("access_denied", {
        message: "Origine de la requête refusée.",
      });
    }
    const { id } = await params;
    const { access, error } = await auteurSeulement(id);
    if (error || !access) {
      return error ?? errorResponse("not_found");
    }
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = actionSchema.parse(bodyResult.data);
    const share = await activerPageShare({
      pageId: access.page.id,
      rotate: body.action === "rotate",
    });
    if (!share) {
      return errorResponse("internal_error");
    }
    revalidateTag(pageShareTag(share.token), { expire: 0 });
    revalidateTag("page-shares", { expire: 0 });
    return Response.json({ share: presentPageShare(share) });
  } catch (error) {
    return pageErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    if (!origineConfiance(request)) {
      return errorResponse("access_denied", {
        message: "Origine de la requête refusée.",
      });
    }
    const { id } = await params;
    const { access, error } = await auteurSeulement(id);
    if (error || !access) {
      return error ?? errorResponse("not_found");
    }
    const share = await revoquerPageShare(access.page.id);
    if (!share) {
      return Response.json({ share: null });
    }
    revalidateTag(pageShareTag(share.token), { expire: 0 });
    revalidateTag("page-shares", { expire: 0 });
    return Response.json({ share: presentPageShare(share) });
  } catch (error) {
    return pageErrorResponse(error);
  }
}
