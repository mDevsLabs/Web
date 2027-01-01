import {
  BalloonIcon,
  BrainCircuitIcon,
  CoffeeIcon,
  FlameIcon,
  GlassesIcon,
  GlassWaterIcon,
  HandHeartIcon,
  HandIcon,
  HandLoveYouIcon,
  HandshakeIcon,
  HeartIcon,
  LightbulbIcon,
  MedalIcon,
  MoodConfusedIcon,
  MoodCrazyHappyIcon,
  MoodCryIcon,
  MoodHeartIcon,
  MoodLookUpIcon,
  MoonStarIcon,
  MusicIcon,
  PartyPopperIcon,
  PizzaIcon,
  RainbowIcon,
  RocketIcon,
  SkullIcon,
  SparklesIcon,
  StarIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  ZapIcon,
} from "@mdevs/icons";
import type { ComponentType } from "react";

type IconComponent = ComponentType<{
  "aria-hidden"?: boolean | "true" | "false";
  className?: string;
}>;

/**
 * Palettes de stickers et réactions Vibe : les clés historiques restent des
 * émojis stockés en base, mais l'interface affiche des icônes vectorielles.
 */
export const STORY_STICKER_ICONS: Record<string, IconComponent> = {
  "\u{2764}\u{FE0F}": HeartIcon,
  "\u{1F525}": FlameIcon,
  "\u{1F60D}": MoodHeartIcon,
  "\u{1F602}": MoodCrazyHappyIcon,
  "\u{1F973}": PartyPopperIcon,
  "\u{1F60E}": GlassesIcon,
  "\u{1F929}": StarIcon,
  "\u{1F97A}": MoodCryIcon,
  "\u{1F92F}": BrainCircuitIcon,
  "\u{1F480}": SkullIcon,
  "\u{1F634}": MoonStarIcon,
  "\u{1F44F}": HandIcon,
  "\u{1F389}": PartyPopperIcon,
  "\u{2728}": SparklesIcon,
  "\u{1F4AF}": MedalIcon,
  "\u{1F308}": RainbowIcon,
  "\u{1F680}": RocketIcon,
  "\u{26A1}": ZapIcon,
  "\u{1F31F}": StarIcon,
  "\u{1F355}": PizzaIcon,
  "\u{2615}": CoffeeIcon,
  "\u{1F3B5}": MusicIcon,
  "\u{1F388}": BalloonIcon,
  "\u{1F379}": GlassWaterIcon,
  "\u{1F62E}": MoodLookUpIcon,
  "\u{1F44D}": ThumbsUpIcon,
  "\u{1F44E}": ThumbsDownIcon,
  "\u{2728}\u{FE0F}": SparklesIcon,
  "\u{1F64F}": HandHeartIcon,
  "\u{1F4A1}": LightbulbIcon,
  "\u{1F914}": MoodConfusedIcon,
  "\u{1F4AA}": HandLoveYouIcon,
  "\u{1F49B}": HeartIcon,
  "\u{1FAF6}": HandHeartIcon,
  "\u{1F91D}": HandshakeIcon,
  "\u{1F622}": MoodCryIcon,
  "\u{1F64C}": HandLoveYouIcon,
};

/** Libellés français accessibles des stickers et réactions Vibe. */
export const STORY_STICKER_LABELS: Record<string, string> = {
  "\u{2764}\u{FE0F}": "cœur",
  "\u{1F525}": "feu",
  "\u{1F60D}": "visage aux yeux en cœur",
  "\u{1F602}": "visage qui rit aux larmes",
  "\u{1F973}": "visage en fête",
  "\u{1F60E}": "visage avec lunettes de soleil",
  "\u{1F929}": "visage aux étoiles plein les yeux",
  "\u{1F97A}": "visage suppliant",
  "\u{1F92F}": "visage avec la tête qui explose",
  "\u{1F480}": "tête de mort",
  "\u{1F634}": "visage endormi",
  "\u{1F44F}": "applaudissements",
  "\u{1F389}": "cotillons",
  "\u{2728}": "étincelles",
  "\u{1F4AF}": "cent points",
  "\u{1F308}": "arc-en-ciel",
  "\u{1F680}": "fusée",
  "\u{26A1}": "éclair",
  "\u{1F31F}": "étoile brillante",
  "\u{1F355}": "part de pizza",
  "\u{2615}": "tasse de café",
  "\u{1F3B5}": "note de musique",
  "\u{1F388}": "ballon",
  "\u{1F379}": "cocktail",
  "\u{1F62E}": "visage surpris",
  "\u{1F44D}": "pouce levé",
  "\u{1F44E}": "pouce baissé",
  "\u{1F64F}": "mains en prière",
  "\u{1F4A1}": "ampoule",
  "\u{1F914}": "visage pensif",
  "\u{1F4AA}": "bras musclé",
  "\u{1F49B}": "cœur jaune",
  "\u{1FAF6}": "mains en cœur",
  "\u{1F91D}": "poignée de main",
  "\u{1F622}": "visage triste",
  "\u{1F64C}": "mains levées",
};

export function describeStorySticker(value: string): string {
  return STORY_STICKER_LABELS[value] ?? value;
}

/** Affiche un sticker : texte pour un badge, icône vectorielle sinon. */
export function StoryStickerGlyph({
  className,
  value,
}: {
  className?: string;
  value: string;
}) {
  const Icon = STORY_STICKER_ICONS[value];
  if (!Icon) {
    return <span className={className}>{value}</span>;
  }
  return <Icon aria-hidden="true" className={className ?? "size-8"} />;
}
