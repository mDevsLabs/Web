import { z } from "zod";
import {
  MAY_COMPUTER_ALLOWED_KEYS,
  MAY_COMPUTER_VIEWPORT_HEIGHT,
  MAY_COMPUTER_VIEWPORT_WIDTH,
} from "@/lib/may/computer/constants";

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
  input: z.discriminatedUnion("action", [
    z.object({
      action: z.literal("clickAt"),
      button: z.enum(["left", "middle", "right"]).optional(),
      x: z.number().finite().min(0).max(MAY_COMPUTER_VIEWPORT_WIDTH),
      y: z.number().finite().min(0).max(MAY_COMPUTER_VIEWPORT_HEIGHT),
    }),
    z.object({
      action: z.literal("wheel"),
      deltaX: z.number().finite().min(-2000).max(2000),
      deltaY: z.number().finite().min(-2000).max(2000),
    }),
    z.object({
      action: z.literal("key"),
      key: z.enum(MAY_COMPUTER_ALLOWED_KEYS),
    }),
    z.object({
      action: z.literal("typeText"),
      text: z.string().min(1).max(500),
    }),
    z.object({
      action: z.literal("open"),
      url: z.string().url().max(2000),
    }),
    z.object({
      action: z.enum(["back", "forward", "reload", "snapshot"]),
    }),
    z.object({
      action: z.literal("terminal"),
      command: z.string().min(1).max(4000),
    }),
  ]),
});
