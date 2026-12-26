"use client";

import { DeepResearchChatCard } from "./deep-research-chat-card";

/**
 * Alias rétrocompatible conservé pour les éventuels importateurs existants.
 * La vue principale est désormais `DeepResearchChatCard` (intégrée au fil).
 */
export function DeepResearchProgressCard({ jobId }: { jobId: string }) {
  return <DeepResearchChatCard jobId={jobId} />;
}
