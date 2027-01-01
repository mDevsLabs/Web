import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getSkillVersions, restoreSkillVersion } from "@/lib/db/queries";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId } = session;
  const { id } = await params;

  const versions = await getSkillVersions({ skillId: id, userId });
  return Response.json(versions);
}

const restoreSchema = z.object({
  versionId: z.string().uuid(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId } = session;
  const { id } = await params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = restoreSchema.parse(bodyResult.data);
    const restored = await restoreSkillVersion({
      userId,
      versionId: parsed.versionId,
    });
    if (!restored || restored.id !== id) {
      return errorResponse("not_found", {
        message: "Version introuvable.",
      });
    }
    return Response.json(restored);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      const issues = err.issues
        .map((e) => `${e.path.join(".") || "champ"}: ${e.message}`)
        .join(" • ");
      return errorResponse("invalid_request", {
        message: `Données invalides : ${issues}`,
      });
    }
    logError("Erreur restauration version skill", err);
    return errorResponse("internal_error", {
      message: "Erreur lors de la restauration de la version.",
    });
  }
}
