/**
 * ============================================================================
 * VIBE — ADAPTATEURS HÔTE (lib/vibe/server/api/host-adapters.ts)
 * ============================================================================
 *
 * Le portage couvre tout le domaine `/v1/**` de `vibe.ts`, `realtime.ts` et
 * `vibe-ai.ts`. Quatre routes vivaient dans d'AUTRES modules Val Town
 * (`models.ts`, `audio.ts`, `translate.ts`) et n'ont donc pas de copie :
 * elles sont ici, branchées sur les services de l'hôte. Enregistrées AVANT le
 * backend porté, elles ont priorité sur un éventuel doublon.
 *
 * Ce qui n'a PAS d'équivalent local (synthèse vocale, traduction serveur)
 * répond 501 avec un message lisible : une fonction absente doit se voir,
 * jamais se déguiser en 500.
 */
import type { Hono } from "hono";
import { chatModels } from "@/lib/ai/models";

const NO_STORE = { "Cache-Control": "no-store" };

export function registerHostAdapters(app: Hono) {
  // ── Catalogue de modèles ────────────────────────────────────────────────
  // Le client (`ApiService.getModels`) lit `data` ou `models` et accepte les
  // clés `name`, `maxContext`, `provider`. On sert le catalogue de l'hôte,
  // source unique de vérité pour le sélecteur de /vibe/mai.
  app.get("/v1/models", (c) => {
    const data = chatModels.map((model) => ({
      description: model.description || "",
      id: model.id,
      maxContext: model.maxContext ?? 128_000,
      name: model.name || model.id,
      object: "model",
      owned_by: model.provider || "mAI",
      provider: model.provider || "mAI",
    }));
    return c.json({ data, object: "list" }, 200, NO_STORE);
  });

  // ── Déconnexion Vibe ────────────────────────────────────────────────────
  // La session est le cookie de l'hôte : il n'y a plus de jeton Vibe à
  // révoquer. On répond OK pour que le client termine son parcours, et c'est
  // la route de déconnexion mAI qui efface le cookie.
  for (const path of ["/v1/logout", "/logout"]) {
    app.post(path, (c) => c.json({ success: true }, 200, NO_STORE));
  }

  // ── Fonctions sans équivalent hôte ──────────────────────────────────────
  // `POST /v1/audio/speech`, `/v1/speech`, `/v1/speech/voices` et
  // `/v1/translate` appartenaient à `audio.ts` / `translate.ts` (ElevenLabs,
  // DeepL). L'hôte expose ses propres routes (`/api/audio`, `/api/translate`)
  // pour le chat ; les recâbler ici changerait le contrat de Vibe.
  const notPorted = (feature: string) => (c: any) =>
    c.json(
      {
        code: "feature_unavailable",
        error: `${feature} n'est pas encore disponible dans Vibe hébergé par mAI.`,
        success: false,
      },
      501,
      NO_STORE
    );
  app.post("/v1/audio/speech", notPorted("La synthèse vocale"));
  app.post("/v1/speech", notPorted("La synthèse vocale"));
  app.get("/v1/speech/voices", notPorted("La synthèse vocale"));
  app.post("/v1/translate", notPorted("La traduction"));
}
