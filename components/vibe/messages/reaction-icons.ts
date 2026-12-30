import {
  FlameIcon,
  HeartIcon,
  MoodCrazyHappyIcon,
  MoodCryIcon,
  MoodLookUpIcon,
  ThumbsUpIcon,
} from "@mdevs/icons";
import type { ComponentType } from "react";

type IconComponent = ComponentType<{
  "aria-hidden"?: boolean | "true" | "false";
  className?: string;
}>;

/**
 * Correspondance d'affichage uniquement : les clés de réaction restent les
 * émojis partagés avec le serveur et les messages existants.
 */
export const REACTION_EMOJI_ICONS: Record<string, IconComponent> = {
  "\u{2764}\u{FE0F}": HeartIcon,
  "\u{1F602}": MoodCrazyHappyIcon,
  "\u{1F44D}": ThumbsUpIcon,
  "\u{1F62E}": MoodLookUpIcon,
  "\u{1F622}": MoodCryIcon,
  "\u{1F525}": FlameIcon,
};

/** Libellés français accessibles des réactions rapides. */
export const REACTION_EMOJI_LABELS: Record<string, string> = {
  "\u{2764}\u{FE0F}": "cœur",
  "\u{1F602}": "visage qui rit aux larmes",
  "\u{1F44D}": "pouce levé",
  "\u{1F62E}": "visage surpris",
  "\u{1F622}": "visage triste",
  "\u{1F525}": "feu",
};
