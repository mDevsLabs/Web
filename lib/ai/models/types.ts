export type ModelCapabilities = {
  tools: boolean;
  vision: boolean;
  image: boolean;
  file: boolean;
  reasoning: boolean;
};

/**
 * Capacités de réflexion déclarées par le fournisseur pour ce modèle.
 *
 * Relevé tel quel sur `GET /v1/models` (models.ts) : la forme est celle
 * d'OpenRouter, et chaque champ est facultatif — `supported_efforts` manque
 * notamment sur les modèles qui raisonnent sans exposer de niveaux
 * (ex. `minimax/minimax-m3`, alias mAI-2-Mini).
 */
export type ChatModelReasoning = {
  /** Le modèle ne peut pas produire de réponse sans raisonner. */
  mandatory?: boolean;
  /** La réflexion est-elle active par défaut chez ce fournisseur ? */
  default_enabled?: boolean;
  /** Niveau appliqué en l'absence de choix explicite. */
  default_effort?: string;
  /** Niveaux réellement acceptés, du plus intense au plus faible. */
  supported_efforts?: string[];
};

export type ChatModel = {
  id: string;
  name: string;
  provider: string;
  fournisseur?: string;
  description: string;
  maxContext?: number;
  maxOutput?: number;
  isFree?: boolean;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
    output_modalities?: string[];
    [key: string]: any;
  };
  reasoning?: ChatModelReasoning | null;
  supported_parameters?: string[];
};
