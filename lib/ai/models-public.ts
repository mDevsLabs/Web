// Contrat minimisé de `GET /api/models`.
//
// La route exige une session valide (protégée par `proxy.ts`) et alimente le
// chat, l'Agent, les projets et les réglages. Son payload ne doit exposer que
// l'identité des modèles, leurs capacités et leurs niveaux de réflexion —
// jamais une tarification interne, une clé de fournisseur, ni un quota privé.
//
// Ce module isole la construction du payload pour que le contrat soit testable
// sans lancer la route ni la base.

import type { ChatModel } from "@/lib/ai/models";
import {
  type AgentModelEntry,
  buildModelRegistry,
  type ModelCapabilities,
} from "@/lib/ai/registry";

export type PublicModelsPayload = {
  capabilities: Record<string, ModelCapabilities>;
  entries: AgentModelEntry[];
  models: ChatModel[];
};

/**
 * Construit la réponse publique à partir du catalogue déjà filtré par forfait.
 *
 * N'ajoutez AUCUN champ issu de la base ou d'un fournisseur sans l'ajouter au
 * test de contrat `tests/unit/models-public-contract.test.ts`.
 */
export function buildPublicModelsPayload(
  models: ChatModel[]
): PublicModelsPayload {
  const registry = buildModelRegistry(models);
  return {
    capabilities: registry.capabilities,
    entries: registry.entries,
    models: registry.models,
  };
}
