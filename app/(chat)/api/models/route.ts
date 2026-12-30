import { type NextRequest, NextResponse } from "next/server";
import { fetchUserModels } from "@/lib/ai/models.server";
import { buildPublicModelsPayload } from "@/lib/ai/models-public";
import { errorResponse } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { GET as getImagesModels } from "./images/route";
import { GET as getSpeechModels } from "./speech/route";

// Source unique côté client : modèles du catalogue, capacités étendues (superset
// rétro-compatible de l'ancien payload) et entrées du registre utilisées par
// Agent (niveaux de réflexion, accès par forfait, limites de fichiers).
// Supporte également le filtrage ?type=image et ?type=audio pour compatibilité.
//
// CONTRAT AUTHENTIFIÉ ET MINIMISÉ : la route est protégée par `proxy.ts`
// (cohérent avec `?type=image` qui exige aussi une session). Le payload reste
// strictement limité à `capabilities`, `entries` et `models` (voir
// `lib/ai/models-public.ts`) ; aucun tarif interne, secret de fournisseur ou
// quota privé ne doit y apparaître. Le test
// `tests/unit/models-public-contract.test.ts` verrouille ce contrat et le
// maintien hors de `estRouteApiAutonome`.
export async function GET(req: NextRequest) {
  // SEC-40 : défense en profondeur — ne pas compter sur le seul proxy.
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }
  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type")?.toLowerCase()?.trim();

  if (type === "image" || type === "images") {
    return getImagesModels();
  }
  if (type === "audio" || type === "speech") {
    return getSpeechModels(req);
  }

  const models = await fetchUserModels();

  // Si un modèle promotionnel actif expire sous moins de 10 min, plafonner
  // `max-age` afin que le client rafraîchisse dès sa fin de validité.
  const nowMs = Date.now();
  let maxAgeSec = 600;
  for (const model of models) {
    if (!model.promo?.expiresAt) {
      continue;
    }
    const remainingSec = Math.floor(
      (Date.parse(model.promo.expiresAt) - nowMs) / 1000
    );
    if (Number.isFinite(remainingSec) && remainingSec > 0) {
      maxAgeSec = Math.min(maxAgeSec, Math.max(10, remainingSec));
    }
  }

  return NextResponse.json(buildPublicModelsPayload(models), {
    headers: {
      "Cache-Control": `private, max-age=${maxAgeSec}, stale-while-revalidate=${Math.min(1800, maxAgeSec * 3)}`,
    },
  });
}
