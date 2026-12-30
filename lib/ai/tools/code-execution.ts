import { tool } from "ai";
import { z } from "zod";
import {
  CODE_EXECUTION_DEFAULT_TIMEOUT_MS,
  CODE_EXECUTION_MAX_TIMEOUT_MS,
  CODE_EXECUTION_MIN_TIMEOUT_MS,
  clampCodeExecutionTimeoutMs,
} from "@/lib/security/js-sandbox";

const MAX_CODE_LENGTH = 20_000;
const ALLOWED_LANGUAGES = ["python", "javascript", "js"] as const;

export type CodeExecutionLanguage = (typeof ALLOWED_LANGUAGES)[number];

export type CodeExecutionOutput =
  | {
      error: string;
      maxLength?: number;
      supported?: readonly string[];
    }
  | {
      code: string;
      durationMs?: number;
      error?: string;
      executedAt?: string;
      executionStatus?: "success" | "error";
      language: string;
      length: number;
      message: string;
      needsClientExecution: boolean;
      output?: string;
      timeoutMs: number;
    };

/**
 * Browser-only code execution tool.
 * The AI generates code; execution happens client-side via Pyodide or an
 * isolated JavaScript Worker.
 * Server just validates and returns the code payload with needsClientExecution.
 * The client component <CodeExecution> executes it on explicit user click and
 * sends the execution result (or error) back via addToolOutput once.
 */
export const codeExecution = tool({
  description:
    "Generate and execute code in the browser (Python via Pyodide ou JavaScript). Use when user asks to run, execute, test, or compute code. The code is executed client-side securely in an isolated worker. Provide full self-contained runnable code without markdown fences. The server does NOT execute the code; once the user runs it in the client card, the output or error is returned so you can explain it or fix the code.",
  execute: ({ code, language, timeoutMs }): CodeExecutionOutput => {
    const lang = (language || "python").toLowerCase();
    const trimmed = (code || "").trim();
    if (!trimmed) {
      return { error: "Code vide" };
    }
    if (trimmed.length > MAX_CODE_LENGTH) {
      return {
        error: `Code trop long (max ${MAX_CODE_LENGTH} caractères, reçu ${trimmed.length}).`,
        maxLength: MAX_CODE_LENGTH,
      };
    }
    if (
      !ALLOWED_LANGUAGES.includes(lang as (typeof ALLOWED_LANGUAGES)[number])
    ) {
      return {
        error: `Langage non pris en charge : "${lang}". Utilisez l'un des suivants : ${ALLOWED_LANGUAGES.join(", ")}.`,
        supported: ALLOWED_LANGUAGES,
      };
    }

    const safeTimeoutMs = clampCodeExecutionTimeoutMs(
      timeoutMs ?? CODE_EXECUTION_DEFAULT_TIMEOUT_MS
    );

    return {
      code: trimmed,
      language: lang,
      length: trimmed.length,
      message:
        "Code prêt pour exécution côté navigateur (worker isolé). Cliquez sur « Exécuter » pour lancer le code ; le résultat ou l'erreur sera transmis à l'assistant.",
      needsClientExecution: true,
      timeoutMs: safeTimeoutMs,
    };
  },
  inputSchema: z.object({
    code: z
      .string()
      .min(1)
      .max(MAX_CODE_LENGTH)
      .describe("Code complet exécutable, sans fences markdown ni balises ```"),
    language: z
      .enum(ALLOWED_LANGUAGES)
      .optional()
      .default("python")
      .describe("Langage à exécuter (python ou javascript/js)"),
    timeoutMs: z
      .number()
      .int()
      .min(CODE_EXECUTION_MIN_TIMEOUT_MS)
      .max(CODE_EXECUTION_MAX_TIMEOUT_MS)
      .optional()
      .describe(
        "Timeout d'exécution en millisecondes côté client (1000-60000, défaut 10000)"
      ),
  }),
});
