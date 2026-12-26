import { getMaiCodeApiV1Base } from "@mdevs/mai-auth"
import { OpenAIChat } from "../protocols/openai-chat.js"
import { OpenAIEmbeddings, type OptionsInput as OpenAIEmbeddingOptions } from "../protocols/openai-embeddings.js"
import { OpenAIImages } from "../protocols/openai-images.js"
import { OpenAISpeech } from "../protocols/openai-speech.js"
import { OpenAITranscription } from "../protocols/openai-transcription.js"
import { Provider } from "../provider.js"
import type { OpenAINativeOptionsInput } from "./openai-options.js"

/**
 * Fournisseur souverain unique mAI (API OpenAI-compatible authentifiée par JWT mAI).
 */
export const mai = Provider.make({
  id: "mai",
  name: "mAI",
  baseURL: getMaiCodeApiV1Base(),
  auth: Provider.apiKey("MAI_SESSION_TOKEN"),
  apis: {
    language: OpenAIChat.api.with<OpenAINativeOptionsInput>({}),
    image: OpenAIImages.api,
    embedding: OpenAIEmbeddings.api.with<OpenAIEmbeddingOptions>({}),
    speech: OpenAISpeech.api,
    transcription: OpenAITranscription.api,
  },
})

export type Settings = Provider.SettingsOf<typeof mai>

export const model = Provider.entrypoint(mai)

export * as MaiCode from "./mai.js"
