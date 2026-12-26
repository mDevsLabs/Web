import { z } from "zod";

/**
 * Schémas Zod partagés entre les routes `/api/computer/*` et `/api/may/computer/*`.
 * Aucun import `server-only`.
 */

export const computerControlBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("take_over"),
    chatId: z.string().max(120).optional(),
    reason: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal("release"),
    chatId: z.string().max(120).optional(),
    summary: z.string().max(200).optional(),
  }),
]);

export const computerInputBodySchema = z.object({
  chatId: z.string().max(120).optional(),
  input: z.object({
    action: z.literal("terminal"),
    command: z.string().min(1).max(4000),
    cwd: z.string().trim().min(1).max(300).optional(),
  }),
});
