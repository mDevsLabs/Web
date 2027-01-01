import type {
  UIMessage,
  UIMessagePart,
} from 'ai';
import { type ClassValue, clsx } from 'clsx';
import { formatISO } from 'date-fns';
import { twMerge } from 'tailwind-merge';
import { API_TO_LEGACY, isApiErrorCode } from '@/lib/api/error-codes';
import { extractApiErrorMessage } from '@/lib/api/client-error';
import { isDevelopmentEnvironment } from '@/lib/constants';
import type { DBMessage, Document } from '@/lib/db/schema';
import { ChatbotError, type ErrorCode } from './errors';
import type { ChatMessage, ChatTools, CustomUIDataTypes } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function throwResponseError(errData: unknown, response: Response): never {
  const msg = extractApiErrorMessage(errData) || response.statusText;
  const code = (errData as { code?: unknown } | null)?.code;

  if (isApiErrorCode(code)) {
    throw new ChatbotError(API_TO_LEGACY[code], undefined, {
      apiCode: code,
      messageOverride: msg || undefined,
      statusCode: response.status,
    });
  }

  const legacyCode =
    typeof code === 'string' && code.includes(':') ? code : 'bad_request:api';
  throw new ChatbotError(legacyCode as ErrorCode, msg);
}

export const fetcher = async (url: string) => {
  const response = await fetch(url);

  if (!response.ok) {
    let errData: unknown = {};
    try {
      errData = await response.json();
    } catch (error) {
      if (isDevelopmentEnvironment) {
        console.warn('Réponse d\'erreur non-JSON pour', url, error);
      }
    }
    throwResponseError(errData, response);
  }

  return response.json();
};

export async function fetchWithErrorHandlers(
  input: RequestInfo | URL,
  init?: RequestInit,
) {
  try {
    const response = await fetch(input, init);

    if (!response.ok) {
      let errData: unknown = {};
      try {
        errData = await response.json();
      } catch (error) {
        if (isDevelopmentEnvironment) {
          console.warn('Réponse d\'erreur non-JSON pour', input, error);
        }
      }
      throwResponseError(errData, response);
    }

    return response;
  } catch (error: unknown) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new ChatbotError('offline:chat');
    }

    throw error;
  }
}

export function generateUUID(): string {
  // BUG-79 : utiliser CSPRNG (`crypto.randomUUID` / `crypto.getRandomValues`)
  // plutôt que `Math.random()`.
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
      ""
    );
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error("Générateur cryptographique indisponible.");
}

export function getDocumentTimestampByIndex(
  documents: Document[],
  index: number,
) {
  if (!documents || index < 0 || index >= documents.length) { return new Date(); }
  const doc = documents[index];
  if (!doc) { return new Date(); }

  return doc.createdAt;
}

export function sanitizeText(text: string) {
  // BUG-80 : retirer toutes les occurrences, pas seulement la première.
  return text.replaceAll("<has_function_call>", "");
}

export function convertToUIMessages(messages: DBMessage[]): ChatMessage[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role as 'user' | 'assistant' | 'system',
    parts: message.parts as UIMessagePart<CustomUIDataTypes, ChatTools>[],
    metadata: {
      createdAt: formatISO(message.createdAt),
    },
  }));
}

export function getTextFromMessage(message: ChatMessage | UIMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => (part as { type: 'text'; text: string}).text)
    .join('');
}

export function formatImageSrc(url?: string | null): string {
  if (!url || typeof url !== "string") {
    return "";
  }
  const clean = url.trim().replace(/^["']|["']$/g, "");
  if (!clean) {
    return "";
  }

  if (
    clean.startsWith("http://") ||
    clean.startsWith("https://") ||
    clean.startsWith("data:") ||
    clean.startsWith("blob:") ||
    clean.startsWith("/")
  ) {
    return clean;
  }

  // Base64 detection
  let mime = "image/png";
  if (clean.startsWith("/9j/")) {
    mime = "image/jpeg";
  } else if (clean.startsWith("R0lGOD")) {
    mime = "image/gif";
  } else if (clean.startsWith("UklGR")) {
    mime = "image/webp";
  } else if (clean.startsWith("PHN2Zy") || clean.startsWith("PD94bWw")) {
    mime = "image/svg+xml";
  }

  return `data:${mime};base64,${clean}`;
}

export async function downloadImage(url: string, filename = "mai-image.png") {
  if (typeof window === "undefined" || !url) {
    return;
  }
  const src = formatImageSrc(url);
  try {
    if (src.startsWith("data:") || src.startsWith("blob:")) {
      const a = document.createElement("a");
      a.href = src;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    const response = await fetch(src, { mode: "cors" });
    if (!response.ok) {
      throw new Error("Fetch failed");
    }
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch {
    const a = document.createElement("a");
    a.href = src;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}

export async function copyImageToClipboard(content: string): Promise<boolean> {
  if (typeof window === "undefined" || !content) {
    return false;
  }
  const src = formatImageSrc(content);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0);
        canvas.toBlob(async (blob) => {
          if (blob && navigator.clipboard && window.ClipboardItem) {
            try {
              await navigator.clipboard.write([
                new ClipboardItem({ "image/png": blob }),
              ]);
              resolve(true);
              return;
            } catch {}
          }
          try {
            await navigator.clipboard.writeText(src);
            resolve(true);
          } catch {
            resolve(false);
          }
        }, "image/png");
      } catch {
        navigator.clipboard
          .writeText(src)
          .then(() => resolve(true))
          .catch(() => resolve(false));
      }
    };
    img.onerror = () => {
      navigator.clipboard
        .writeText(src)
        .then(() => resolve(true))
        .catch(() => resolve(false));
    };
    img.src = src;
  });
}

export function formatImageModelName(modelId?: string | null): string {
  if (!modelId) {
    return "Black Forest FLUX";
  }
  const id = modelId.toLowerCase().trim();
  if (
    id.includes("flux-schnell") ||
    id.includes("flux-1-schnell") ||
    id.includes("black-forest-labs/flux-schnell") ||
    id.includes("black-forest-labs/flux-1-schnell") ||
    id === "flux"
  ) {
    return "Black Forest FLUX.1 Schnell";
  }
  if (
    id.includes("flux-dev") ||
    id.includes("flux-1-dev") ||
    id.includes("black-forest-labs/flux-dev") ||
    id.includes("black-forest-labs/flux-1-dev")
  ) {
    return "Black Forest FLUX.1 Dev";
  }
  if (id.includes("flux-pro") || id.includes("flux-1.1-pro")) {
    return "Black Forest FLUX 1.1 Pro";
  }
  if (id.includes("ultra") && id.includes("flux")) {
    return "Black Forest FLUX 1.1 Pro Ultra";
  }
  if (id.includes("gpt-image")) {
    return "Black Forest FLUX";
  }
  if (id.includes("dall-e-3") || id.includes("dalle-3")) {
    return "DALL-E 3";
  }
  if (id.includes("dall-e-2") || id.includes("dalle-2")) {
    return "DALL-E 2";
  }
  if (id.includes("sd3") || id.includes("stable-diffusion-3.5")) {
    return "Stable Diffusion 3.5";
  }
  if (id.includes("sdxl")) {
    return "Stable Diffusion XL";
  }
  if (id.includes("midjourney")) {
    return "Midjourney v6";
  }
  if (id.includes("recraft")) {
    return "Recraft V3";
  }
  if (id.includes("ideogram")) {
    return "Ideogram V2";
  }
  if (id.includes("imagen")) {
    return "Google Imagen 3";
  }
  if (id.includes("photon")) {
    return "Luma Photon";
  }
  return modelId.replace(/^[^/]+\//, "");
}

export function formatAudioModelName(modelId?: string | null): string {
  if (!modelId) {
    return "Flux TTS";
  }
  const id = modelId.toLowerCase().trim();
  if (id.includes("deepgram") || id.includes("flux-tts")) {
    return "Deepgram Flux TTS";
  }
  if (id.includes("tts-1-hd")) {
    return "OpenAI TTS HD";
  }
  if (id.includes("tts-1")) {
    return "OpenAI TTS";
  }
  return modelId.replace(/:free$/i, "").replace(/^[^/]+\//, "");
}
