import { z } from "zod";

/**
 * Bornes et schémas purs de l'import de cours Quizzly (Lot F1).
 * Aligné sur les plafonds anti-bombe de `lib/agent/tools/internal/extract.ts`.
 */

export const MAX_COURSE_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 Mo
export const MIN_COURSE_TEXT_CHARS = 120;
export const MAX_COURSE_TEXT_CHARS = 60_000;
export const COURSE_PREVIEW_CHARS = 12_000;

export const ALLOWED_COURSE_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/markdown",
  "text/plain",
]);

export type CourseSourceKind = "docx" | "pdf" | "text";

export function detectCourseSourceKind(
  mimeType: string,
  filename?: string | null
): CourseSourceKind | null {
  const mime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const lowerName = (filename || "").toLowerCase();
  if (mime === "application/pdf" || lowerName.endsWith(".pdf")) {
    return "pdf";
  }
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowerName.endsWith(".docx")
  ) {
    return "docx";
  }
  if (
    mime === "text/plain" ||
    mime === "text/markdown" ||
    lowerName.endsWith(".txt") ||
    lowerName.endsWith(".md")
  ) {
    return "text";
  }
  return null;
}

export function validateCourseUploadBounds(params: {
  bytesLength: number;
  filename?: string | null;
  mimeType: string;
}):
  | { kind: CourseSourceKind; ok: true }
  | { message: string; ok: false; status: number } {
  if (params.bytesLength <= 0) {
    return { message: "Le fichier importé est vide.", ok: false, status: 400 };
  }
  if (params.bytesLength > MAX_COURSE_UPLOAD_BYTES) {
    return {
      message: "Le document dépasse la taille maximale autorisée (8 Mo).",
      ok: false,
      status: 413,
    };
  }
  const kind = detectCourseSourceKind(params.mimeType, params.filename);
  if (!kind) {
    return {
      message: "Format non pris en charge (acceptés : PDF, DOCX, TXT, MD).",
      ok: false,
      status: 415,
    };
  }
  return { kind, ok: true };
}

export function validateCourseText(
  rawText: string
): { ok: true; text: string } | { message: string; ok: false } {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (cleaned.length < MIN_COURSE_TEXT_CHARS) {
    return {
      message: `Le texte du cours est trop court (${cleaned.length} caractères, minimum ${MIN_COURSE_TEXT_CHARS}).`,
      ok: false,
    };
  }
  return {
    ok: true,
    text: cleaned.slice(0, MAX_COURSE_TEXT_CHARS),
  };
}

export const generatedCourseQuestionSchema = z.object({
  correctAnswers: z.array(z.number().int().min(0).max(3)).min(1).max(3),
  explanation: z.string().trim().min(5).max(400),
  id: z.string().trim().min(1).max(32),
  options: z.array(z.string().trim().min(1).max(160)).length(4),
  prompt: z.string().trim().min(5).max(300),
  type: z.enum(["single_choice", "multiple_choice"]),
});

export const generatedCoursePayloadSchema = z.object({
  questions: z.array(generatedCourseQuestionSchema).min(5).max(10),
  synthese: z.object({
    commonMistakes: z
      .array(z.string().trim().min(2).max(240))
      .max(6)
      .default([]),
    formulaOrRule: z.string().trim().max(240).nullable().optional(),
    keyPoints: z.array(z.string().trim().min(2).max(240)).min(2).max(8),
    mnemonic: z.string().trim().max(240).nullable().optional(),
    summary: z.string().trim().min(20).max(600),
  }),
  title: z.string().trim().min(3).max(160),
});

export type GeneratedCoursePayload = z.infer<
  typeof generatedCoursePayloadSchema
>;
