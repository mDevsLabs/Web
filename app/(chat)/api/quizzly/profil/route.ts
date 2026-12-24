import { z } from "zod";
import { fetchUserModels } from "@/lib/ai/models.server";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { modeleCoachEnregistrable } from "@/lib/quizzly/coach";
import {
  enregistrerNomAffiche,
  lireNomAffiche,
} from "@/lib/quizzly/display-name";
import { origineConfiance } from "@/lib/quizzly/http";
import { quizzlyPreferencesPatchSchema } from "@/lib/quizzly/preferences";
import { SCHOOL_YEARS } from "@/lib/quizzly/program";
import {
  choisirAnnee,
  enregistrerMatieres,
  enregistrerModeleQuizzly,
  enregistrerPreferencesQuizzly,
  equiperCadre,
  equiperInsigne,
  equiperTitre,
  resumeQuizzly,
} from "@/lib/quizzly/queries";

const corpsSchema = z
  .object({
    displayName: z.string().min(1).max(40).optional(),
    equippedBadge: z.string().min(1).max(40).nullable().optional(),
    equippedFrame: z.string().min(1).max(40).nullable().optional(),
    equippedTitle: z.string().min(1).max(40).nullable().optional(),
    modelId: z.string().max(120).nullable().optional(),
    preferences: quizzlyPreferencesPatchSchema.optional(),
    schoolYear: z.enum(SCHOOL_YEARS).optional(),
    subjects: z.array(z.string().min(1).max(40)).max(40).optional(),
  })
  .strict()
  .refine(
    (valeur) =>
      valeur.displayName !== undefined ||
      valeur.equippedBadge !== undefined ||
      valeur.equippedFrame !== undefined ||
      valeur.equippedTitle !== undefined ||
      valeur.modelId !== undefined ||
      valeur.preferences !== undefined ||
      valeur.schoolYear !== undefined ||
      valeur.subjects !== undefined,
    { message: "Aucune modification." }
  );

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const resume = await resumeQuizzly(session.userId, session.user);
    return Response.json(resume, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("GET /api/quizzly/profil", error);
    return errorResponse("database_error");
  }
}

export async function PUT(request: Request) {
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
  const parsed = corpsSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  try {
    let modelId: string | null | undefined;
    if (parsed.data.modelId !== undefined) {
      if (parsed.data.modelId === null) {
        modelId = null;
      } else {
        const tierResult = await resolveEffectiveUserTier(session.user);
        if (!tierResult.ok) {
          return tierResult.response;
        }
        const catalogue = await fetchUserModels();
        const accepte = modeleCoachEnregistrable({
          autorise: (id) => isModelAllowedForTier(id, tierResult.tier),
          catalogueIds: catalogue.map((modele) => modele.id),
          modelId: parsed.data.modelId,
        });
        if (!accepte) {
          return errorResponse("invalid_request", {
            message: "Ce modèle n'est pas disponible pour votre forfait.",
          });
        }
        modelId = parsed.data.modelId.trim();
      }
    }
    if (parsed.data.displayName !== undefined) {
      const ecrit = await enregistrerNomAffiche(
        session.userId,
        parsed.data.displayName
      );
      if (!ecrit.ok) {
        return errorResponse("invalid_request", { message: ecrit.message });
      }
    }
    if (parsed.data.schoolYear) {
      await choisirAnnee(session.userId, parsed.data.schoolYear);
    }
    if (parsed.data.subjects) {
      await enregistrerMatieres(session.userId, parsed.data.subjects);
    }
    if (modelId !== undefined) {
      await enregistrerModeleQuizzly(session.userId, modelId);
    }
    if (parsed.data.preferences !== undefined) {
      await enregistrerPreferencesQuizzly(
        session.userId,
        parsed.data.preferences
      );
    }
    if (parsed.data.equippedFrame !== undefined) {
      const equipe = await equiperCadre(
        session.userId,
        parsed.data.equippedFrame
      );
      if (!equipe.ok) {
        return errorResponse("invalid_request", { message: equipe.message });
      }
    }
    if (parsed.data.equippedTitle !== undefined) {
      const equipe = await equiperTitre(
        session.userId,
        parsed.data.equippedTitle
      );
      if (!equipe.ok) {
        return errorResponse("invalid_request", { message: equipe.message });
      }
    }
    if (parsed.data.equippedBadge !== undefined) {
      const equipe = await equiperInsigne(
        session.userId,
        parsed.data.equippedBadge
      );
      if (!equipe.ok) {
        return errorResponse("invalid_request", { message: equipe.message });
      }
    }
    const resume = await resumeQuizzly(session.userId, session.user);
    const nom = await lireNomAffiche(session.user);
    return Response.json(
      { ...resume, displayName: nom.displayName },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("PUT /api/quizzly/profil", error);
    return errorResponse("database_error");
  }
}
