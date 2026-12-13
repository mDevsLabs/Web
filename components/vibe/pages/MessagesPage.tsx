import type React from "react";
import { MessagesPageView } from "@/components/vibe/messages/page/MessagesPageView";
import { useMessagesPage } from "@/components/vibe/messages/page/useMessagesPage";

export const MessagesPage: React.FC<{
  hydration?: import("@/lib/vibe/types/vibe").VibeHydrationSeed<unknown>;
}> = ({ hydration }) => {
  const page = useMessagesPage({ hydration });
  return <MessagesPageView page={page} />;
};
