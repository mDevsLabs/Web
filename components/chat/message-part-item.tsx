"use client";

import {
  buildMessageToolAnchorId,
  isToolMessagePart,
} from "@/lib/ai/tools/display";
import {
  type MergedReasoningState,
  type MessagePartItemProps,
  renderMessagePart,
} from "./message-part-renderer";

export type { MergedReasoningState, MessagePartItemProps };

export function MessagePartItem(props: MessagePartItemProps) {
  const rendered = renderMessagePart(props);
  if (!rendered) {
    return null;
  }
  if (!isToolMessagePart(props.part)) {
    return rendered;
  }
  const anchorId = buildMessageToolAnchorId(props.message.id, props.index);
  return (
    <div
      className="w-full scroll-mt-6 rounded-2xl transition-shadow"
      data-tool-anchor={anchorId}
      id={anchorId}
    >
      {rendered}
    </div>
  );
}
