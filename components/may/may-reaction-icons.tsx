import {
  BrainCircuitIcon,
  DumbbellIcon,
  FlameIcon,
  GlassesIcon,
  HandHeartIcon,
  HandIcon,
  HandLoveYouIcon,
  HandshakeIcon,
  HeartIcon,
  LightbulbIcon,
  MoodConfusedIcon,
  MoodCrazyHappyIcon,
  MoodCryIcon,
  MoodHeartIcon,
  MoodLookUpIcon,
  PartyPopperIcon,
  RocketIcon,
  SparklesIcon,
  StarIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "@mdevs/icons";
import type { ComponentType } from "react";

type IconComponent = ComponentType<{
  "aria-hidden"?: boolean | "true" | "false";
  className?: string;
}>;

/**
 * Correspondance entre les clés de réaction May (émojis historiques stockés
 * tels quels) et les icônes vectorielles réelles affichées dans l'interface.
 */
export const MAY_REACTION_ICONS: Record<string, IconComponent> = {
  "\u{2764}\u{FE0F}": HeartIcon,
  "\u{1F602}": MoodCrazyHappyIcon,
  "\u{1F62E}": MoodLookUpIcon,
  "\u{1F622}": MoodCryIcon,
  "\u{1F44D}": ThumbsUpIcon,
  "\u{1F44E}": ThumbsDownIcon,
  "\u{1F44F}": HandIcon,
  "\u{1F525}": FlameIcon,
  "\u{1F389}": PartyPopperIcon,
  "\u{2728}": SparklesIcon,
  "\u{1F64F}": HandHeartIcon,
  "\u{1F4A1}": LightbulbIcon,
  "\u{1F914}": MoodConfusedIcon,
  "\u{1F973}": PartyPopperIcon,
  "\u{1F4AA}": DumbbellIcon,
  "\u{1F31F}": StarIcon,
  "\u{1F60D}": MoodHeartIcon,
  "\u{1F92F}": BrainCircuitIcon,
  "\u{1F64C}": HandLoveYouIcon,
  "\u{1F49B}": HeartIcon,
  "\u{1F680}": RocketIcon,
  "\u{1FAF6}": HandHeartIcon,
  "\u{1F60E}": GlassesIcon,
  "\u{1F91D}": HandshakeIcon,
};

/** Affiche une réaction May sous forme d'icône vectorielle. */
export function MayReactionIcon({
  className,
  emoji,
}: {
  className?: string;
  emoji: string;
}) {
  const Icon = MAY_REACTION_ICONS[emoji];
  if (!Icon) {
    return (
      <span aria-hidden="true" className={className}>
        {emoji}
      </span>
    );
  }
  return <Icon aria-hidden="true" className={className} />;
}
