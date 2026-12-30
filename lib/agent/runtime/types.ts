import "server-only";
import type { LanguageModel } from "ai";
import type { AgentContextResult } from "@/lib/agent/context/build";
import type { AgentFlags } from "@/lib/agent/flags";
import type { DurationCheckpoint } from "@/lib/agent/limits";
import type {
  AgentExecutionBudget,
  AgentPlan,
  ReasoningLevel,
  RegisteredAgentTool,
} from "@/lib/agent/types";
import type { ReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import type { ChatMessage } from "@/lib/types";

export type AgentStreamParams = {
  abortSignal?: AbortSignal;
  agentId?: string | null;
  approvalRequiredToolIds: string[];
  budget: AgentExecutionBudget;
  chatId: string;
  // Checkpoint persisté du run (reprise / ticks successifs) : la limite
  // produit s'appuie dessus, jamais sur un compteur local remis à zéro.
  checkpoint?: DurationCheckpoint | null;
  context: AgentContextResult;
  existingMessages: ChatMessage[];
  firstUserMessageForTitle: ChatMessage | null;
  flags: AgentFlags;
  isContinuation: boolean;
  mode?: "chat" | "agent" | "plan";
  model: LanguageModel;
  modelId: string;
  plan: AgentPlan | null;
  projectId: string | null;
  /** Réservation atomique du quota hebdomadaire (C-19). */
  quotaReservation?: {
    markCommitted: () => void;
    markUnreconciled?: () => void;
    release: () => Promise<void>;
    reservedTokens: number;
    weekStart?: string;
  };
  // Niveau réellement transmis au fournisseur. `null` quand le sélecteur est
  // coupé ou que le modèle n'expose aucun niveau contrôlable : dans ce cas on
  // n'envoie rien et le fournisseur applique son propre défaut. À ne pas
  // confondre avec `reasoningLevel`, qui est l'intention enregistrée.
  reasoningEffort?: ReasoningLevel | null;
  /**
   * Collecteur des blocs `reasoning_details`, branché sur le flux par
   * lib/ai/providers.ts. Transmis par l'appelant plutôt que créé ici : un run
   * Agent émet plusieurs appels de génération et le détail doit être celui de
   * l'appel qui vient de finir, pas celui d'un module partagé.
   */
  reasoningSink?: ReasoningDetailsSink;
  reasoningLevel: ReasoningLevel;
  revision?: number;
  runId: string;
  executionOwner?: string;
  sessionToken: string;
  shouldRenameAfterFirst: boolean;
  // Transport des parts de raisonnement : activé uniquement quand le modèle
  // déclare la capacité (capabilities.reasoning). Le SDK ne fabrique jamais de
  // chain-of-thought : seuls les parts explicitement fournis par le provider
  // pour affichage transitent — le même protocole que le Chat.
  sendReasoning: boolean;
  // Le catalogue déclare-t-il `tool_choice` ? Sinon la synthèse retire les
  // outils (`activeTools: []`) au lieu d'envoyer un paramètre ignoré.
  supportsToolChoice: boolean;
  // Indice de départ des étapes : sur une reprise (réponse, approbation), les
  // nouvelles étapes s'ajoutent à la suite au lieu de repartir de 0.
  startStepIndex?: number;
  // Nombre d'appels d'outils déjà consommés par les invocations précédentes du
  // même run : sans cette baseline, le budget d'outils repartait de zéro à
  // chaque reprise (approbation, réponse utilisateur, continuation).
  startToolCallCount?: number;
  startedAt: number;
  // L'utilisateur a activé l'option « Tâches » sur ce run. Le plan reste
  // injecté dans le prompt dans tous les cas (il cadre les tâches longues),
  // mais il n'est diffusé au client — donc affiché — que si ce drapeau est vrai.
  tasksEnabled: boolean;
  task: string;
  tier?: string;
  tools: RegisteredAgentTool[];
  truncateAfterMessageId?: string | null;
  regenerateVariant?: "default" | "shorter" | "longer" | null;
  userEmail: string;
  userId: string;
};

// Réexporté depuis le contrat d'instructions partagé : les tests et les
// appelants historiques continuent d'utiliser l'API publique du runtime.
export {
  AGENT_FALLBACK_FINAL_RESPONSE,
  AGENT_FINAL_RESPONSE_INSTRUCTION,
  composeAgentInstructions,
} from "@/lib/agent/instructions";

/**
 * Une étape de tool calling doit toujours pouvoir être suivie d'une étape de
 * synthèse. Le seuil est calculé sur le nombre total d'étapes déjà exécutées,
 * afin de réserver la dernière place du budget à cette réponse.
 */
export function shouldForceAgentFinalResponse(params: {
  elapsedMs: number;
  maxDurationMs: number;
  maxSteps: number;
  maxToolCalls: number;
  stepCount: number;
  toolCallCount: number;
  productLimitReached: boolean;
}): boolean {
  if (
    params.productLimitReached ||
    params.elapsedMs >= params.maxDurationMs ||
    params.toolCallCount >= params.maxToolCalls
  ) {
    return true;
  }
  return params.stepCount >= Math.max(0, params.maxSteps - 1);
}

/**
 * Dernière étape : une réponse texte, sans nouvel appel d'outil.
 *
 * Un modèle qui déclare `tool_choice` reçoit `none` et garde la liste des
 * outils. Les autres (Flint, par exemple) ne comprennent pas ce paramètre :
 * retirer les outils fait omettre `tools` et `tool_choice` par le SDK.
 */
export function agentFinalStepToolControl(
  supportsToolChoice: boolean
): { activeTools: [] } | { toolChoice: "none" } {
  if (supportsToolChoice) {
    return { toolChoice: "none" };
  }
  return { activeTools: [] };
}
