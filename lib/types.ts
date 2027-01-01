import type { InferUITool, UIMessage } from "ai";
import { z } from "zod";
import type { ArtifactKind } from "./artifacts/kinds";

export type { ArtifactKind } from "./artifacts/kinds";

import type {
  AgentArtifactRef,
  AgentPlan,
  AgentRunEvent,
  AgentSource,
  AgentStepEvent,
  AgentToolActivity,
} from "./agent/types";
import type { searchArxiv } from "./ai/tools/arxiv-search";
import type { askUser } from "./ai/tools/ask-user";
import type { audioGenerate } from "./ai/tools/audio-generate";
import type { audioPodcast } from "./ai/tools/audio-podcast";
import type { calculator } from "./ai/tools/calculator";
import type { calendarReminder } from "./ai/tools/calendar-reminder";
import type { codeExecution } from "./ai/tools/code-execution";
import type { createDocument } from "./ai/tools/create-document";
import type { cryptoTools } from "./ai/tools/crypto-tools";
import type { currencyConverter } from "./ai/tools/currency-converter";
import type { dataTableAnalyzer } from "./ai/tools/data-table-analyzer";
import type { dateTime } from "./ai/tools/datetime";
import type { designColorTools } from "./ai/tools/design-color-tools";
import type { devToolbox } from "./ai/tools/dev-toolbox";
import type { documentParser } from "./ai/tools/document-parser";
import type { editDocument } from "./ai/tools/edit-document";
import type { financeCalculator } from "./ai/tools/finance-calculator";
import type { generateChart } from "./ai/tools/generate-chart";
import type { generateDiagram } from "./ai/tools/generate-diagram";
import type { getAccountUsage } from "./ai/tools/get-account-usage";
import type { getUsageStatsTool } from "./ai/tools/get-usage-stats";
import type { getWeather } from "./ai/tools/get-weather";
import type { searchGithub } from "./ai/tools/github-search";
import type { httpNetworkToolbox } from "./ai/tools/http-network-toolbox";
import type { imageGenerate } from "./ai/tools/image-generate";
import type { maiMusicTool } from "./ai/tools/mai-music";
import type { markdownToolbox } from "./ai/tools/markdown-toolbox";
import type { memory } from "./ai/tools/memory";
import type { note } from "./ai/tools/note";
import type { qrCodeGenerator } from "./ai/tools/qr-code-generator";
import type { readUrl } from "./ai/tools/read-url";
import type { requestSuggestions } from "./ai/tools/request-suggestions";
import type { schemaFormatToolbox } from "./ai/tools/schema-format-toolbox";
import type { unitFormatConverter } from "./ai/tools/unit-format-converter";
import type { updateAccountProfile } from "./ai/tools/update-account-profile";
import type { updateDocument } from "./ai/tools/update-document";
import type { updateProfilePicture } from "./ai/tools/update-profile-picture";
import type { webCapture } from "./ai/tools/web-capture";
import type { webSearch } from "./ai/tools/web-search";
import type { DocumentPatchOp } from "./artifacts/patch";
import type { Suggestion } from "./db/schema";
import type { DeepResearchChatCardData } from "./research/types";

/**
 * Payload diffusé dans le flux AI SDK quand l'IA propose un patch ciblé.
 * `oldContent`/`newContent` permettent l'aperçu diff côté client ; l'application
 * réelle passe toujours par la route d'acceptation (revalidation serveur).
 */
export type DocumentProposalPayload = {
  baseContent: string;
  baseHash: string;
  chatId: string | null;
  description: string | null;
  documentId: string;
  id: string;
  ops: DocumentPatchOp[];
  /** Contenu résultant si le patch est appliqué tel quel (aperçu). */
  proposedContent: string;
};

export const messageMetadataSchema = z.object({
  createdAt: z.string(),
});

export type MessageMetadata = z.infer<typeof messageMetadataSchema>;

type weatherTool = InferUITool<typeof getWeather>;
type createDocumentTool = InferUITool<ReturnType<typeof createDocument>>;
type editDocumentTool = InferUITool<ReturnType<typeof editDocument>>;
type updateDocumentTool = InferUITool<ReturnType<typeof updateDocument>>;
type requestSuggestionsTool = InferUITool<
  ReturnType<typeof requestSuggestions>
>;
type imageGenerateTool = InferUITool<ReturnType<typeof imageGenerate>>;
type audioGenerateTool = InferUITool<ReturnType<typeof audioGenerate>>;
type audioPodcastTool = InferUITool<ReturnType<typeof audioPodcast>>;
type codeExecutionTool = InferUITool<typeof codeExecution>;
type calculatorTool = InferUITool<typeof calculator>;
type dateTimeTool = InferUITool<typeof dateTime>;
type noteTool = InferUITool<ReturnType<typeof note>>;
type memoryTool = InferUITool<ReturnType<typeof memory>>;
type webSearchTool = InferUITool<typeof webSearch>;
type searchGithubTool = InferUITool<typeof searchGithub>;
type searchArxivTool = InferUITool<typeof searchArxiv>;
type webCaptureTool = InferUITool<typeof webCapture>;
type readUrlTool = InferUITool<typeof readUrl>;
type documentParserTool = InferUITool<typeof documentParser>;
type generateChartTool = InferUITool<typeof generateChart>;
type generateDiagramTool = InferUITool<typeof generateDiagram>;
type calendarReminderTool = InferUITool<typeof calendarReminder>;
type cryptoToolsTool = InferUITool<typeof cryptoTools>;
type currencyConverterTool = InferUITool<typeof currencyConverter>;
type qrCodeGeneratorTool = InferUITool<typeof qrCodeGenerator>;
type askUserTool = InferUITool<typeof askUser>;
type quizzlyTool = {
  input: {
    difficulty?: "facile" | "moyen" | "difficile" | "expert";
    domain?: string;
    questions: {
      correctAnswers: number[];
      explanation: string;
      id: string;
      options: string[];
      question: string;
      type: "single_choice" | "multiple_choice";
    }[];
    theme: string;
    title: string;
  };
  output: unknown;
};
type updateAccountProfileTool = InferUITool<
  ReturnType<typeof updateAccountProfile>
>;
type updateProfilePictureTool = InferUITool<
  ReturnType<typeof updateProfilePicture>
>;
type getAccountUsageTool = InferUITool<ReturnType<typeof getAccountUsage>>;
// L'alias de type est suffixé `Ui` : la fonction importée porte déjà ce nom,
// et un alias identique la masquerait dans tout le fichier.
type getUsageStatsUiTool = InferUITool<ReturnType<typeof getUsageStatsTool>>;
type maiMusicUiTool = InferUITool<ReturnType<typeof maiMusicTool>>;
type unitFormatConverterUiTool = InferUITool<typeof unitFormatConverter>;
type devToolboxUiTool = InferUITool<typeof devToolbox>;
type dataTableAnalyzerUiTool = InferUITool<typeof dataTableAnalyzer>;
type markdownToolboxUiTool = InferUITool<typeof markdownToolbox>;
type httpNetworkToolboxUiTool = InferUITool<typeof httpNetworkToolbox>;
type schemaFormatToolboxUiTool = InferUITool<typeof schemaFormatToolbox>;
type designColorToolsUiTool = InferUITool<typeof designColorTools>;
type financeCalculatorUiTool = InferUITool<typeof financeCalculator>;

export type ChatTools = {
  getWeather: weatherTool;
  createDocument: createDocumentTool;
  editDocument: editDocumentTool;
  updateDocument: updateDocumentTool;
  requestSuggestions: requestSuggestionsTool;
  imageGenerate: imageGenerateTool;
  audioGenerate: audioGenerateTool;
  audioPodcast: audioPodcastTool;
  codeExecution: codeExecutionTool;
  calculator: calculatorTool;
  dateTime: dateTimeTool;
  note: noteTool;
  memory: memoryTool;
  webSearch: webSearchTool;
  searchGithub: searchGithubTool;
  searchArxiv: searchArxivTool;
  webCapture: webCaptureTool;
  readUrl: readUrlTool;
  documentParser: documentParserTool;
  generateChart: generateChartTool;
  generateDiagram: generateDiagramTool;
  calendarReminder: calendarReminderTool;
  cryptoTools: cryptoToolsTool;
  currencyConverter: currencyConverterTool;
  qrCodeGenerator: qrCodeGeneratorTool;
  askUser: askUserTool;
  quizzly: quizzlyTool;
  updateAccountProfile: updateAccountProfileTool;
  updateProfilePicture: updateProfilePictureTool;
  getAccountUsage: getAccountUsageTool;
  getUsageStats: getUsageStatsUiTool;
  maiMusic: maiMusicUiTool;
  unitFormatConverter: unitFormatConverterUiTool;
  devToolbox: devToolboxUiTool;
  dataTableAnalyzer: dataTableAnalyzerUiTool;
  markdownToolbox: markdownToolboxUiTool;
  httpNetworkToolbox: httpNetworkToolboxUiTool;
  schemaFormatToolbox: schemaFormatToolboxUiTool;
  designColorTools: designColorToolsUiTool;
  financeCalculator: financeCalculatorUiTool;
};

export type WaitingStatusData = {
  phase: "waiting" | "still-waiting" | "health" | "thinking";
  message: string;
  modelId: string;
  modelName: string;
};

// Événements Agent diffusés dans le flux AI SDK existant (data parts natifs) :
// mêmes garanties de reprise que le Chat, aucun protocole parallèle.
export type CustomUIDataTypes = {
  "agent-artifact": AgentArtifactRef;
  "agent-plan": AgentPlan;
  "agent-run": AgentRunEvent;
  "agent-sources": AgentSource[];
  "agent-step": AgentStepEvent;
  "agent-tool": AgentToolActivity;
  "deep-research": DeepResearchChatCardData;
  textDelta: string;
  imageDelta: string;
  audioDelta: string;
  sheetDelta: string;
  codeDelta: string;
  htmlDelta: string;
  suggestion: Suggestion;
  appendMessage: string;
  id: string;
  title: string;
  kind: ArtifactKind;
  clear: null;
  finish: null;
  // Proposition de modification ciblée d'un Artifact (patch IA à approuver).
  proposal: DocumentProposalPayload;
  "chat-created": {
    id: string;
    mode: "chat" | "agent" | "plan" | "may";
    title: string;
  };
  "chat-title": string;
  "waiting-status": WaitingStatusData;
  // La réflexion est un sous-ensemble des tokens de sortie : elle est déjà
  // comprise dans `total`, et n'est envoyée que pour l'affichage.
  usage: { reasoningTokens?: number; tokens: number; total: number };
  podcastProgress: { completed: number; id: string; total: number };
};

export type ChatMessage = UIMessage<
  MessageMetadata,
  CustomUIDataTypes,
  ChatTools
>;

/**
 * Partie d'outil générique, telle qu'accédée par les cartes de rendu
 * (components/chat/message.tsx). Le SDK livrant des unions discriminées que
 * le rendu ne distingue pas toujours, l'accès passe par ce gabarit : `state`
 * et `toolCallId` sont communs à toutes les parties d'outil, `input` /
 * `output` portent le contenu côté modèle.
 */
export type GenericToolState =
  | "approval-requested"
  | "approval-responded"
  | "input-available"
  | "input-streaming"
  | "output-available"
  | "output-denied"
  | "output-error";

export type GenericToolPart = {
  approval?: { id?: string | null } | null;
  args?: unknown;
  errorText?: string;
  input: unknown;
  output: unknown;
  state: GenericToolState;
  toolCallId: string;
  toolName?: string;
};

/**
 * Sortie d'outil lue comme un dictionnaire. Les sorties traversent le flux
 * en `unknown` : l'accès indexé passerait sinon par des `as any` épars.
 */
export function sortieDe(output: unknown): Record<string, unknown> {
  return output && typeof output === "object"
    ? (output as Record<string, unknown>)
    : {};
}

/** Champ texte d'une sortie d'outil, ou "" quand il est absent ou non textuel. */
export function champTexte(output: unknown, cle: string): string {
  const valeur = sortieDe(output)[cle];
  return typeof valeur === "string" ? valeur : "";
}

/** Payload de sortie de l'outil image (Chat `imageGenerate` et Agent `generate_image`). */
export type ImageToolOutputPayload = {
  error?: string;
  height?: number;
  image_url?: string;
  prompt?: string;
  width?: number;
};

export type Attachment = {
  contentType: string;
  name: string;
  /**
   * Référence DURABLE au blob privé (`uploads/<userId>/…`). L'`url` signée
   * expire ; le pathname permet de la renouveler côté serveur.
   */
  pathname?: string;
  /** Taille connue du fichier, utilisée pour appliquer les limites côté client. */
  size?: number;
  url: string;
};
