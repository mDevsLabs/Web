import "server-only";

export function extractInlineThinkTags(rawText: string): {
  reasoning: string;
  text: string;
} {
  const reasoningParts: string[] = [];
  const text = rawText
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_match, inner: string) => {
      if (inner.trim()) {
        reasoningParts.push(inner.trim());
      }
      return "";
    })
    .trim();
  return {
    reasoning: reasoningParts.join("\n"),
    text,
  };
}

/**
 * Découpeur incrémental `<think>...</think>` pour les flux SSE Ollama qui
 * incorporent le raisonnement directement dans `delta.content`.
 */
export function createThinkStreamSplitter() {
  let inThink = false;
  let pending = "";

  const OPEN_TAG = "<think>";
  const CLOSE_TAG = "</think>";

  const trailingTagPrefixLength = (value: string, tag: string): number => {
    const maxCheck = Math.min(value.length, tag.length - 1);
    for (let len = maxCheck; len > 0; len--) {
      if (value.slice(-len).toLowerCase() === tag.slice(0, len)) {
        return len;
      }
    }
    return 0;
  };

  return {
    flush(): Array<{ kind: "reasoning" | "text"; value: string }> {
      if (!pending) return [];
      const out = [
        {
          kind: inThink ? ("reasoning" as const) : ("text" as const),
          value: pending,
        },
      ];
      pending = "";
      return out;
    },
    push(chunk: string): Array<{ kind: "reasoning" | "text"; value: string }> {
      if (!chunk) return [];
      pending += chunk;
      const events: Array<{ kind: "reasoning" | "text"; value: string }> = [];

      while (pending.length > 0) {
        const lower = pending.toLowerCase();
        if (!inThink) {
          const openIdx = lower.indexOf(OPEN_TAG);
          if (openIdx !== -1) {
            if (openIdx > 0) {
              events.push({ kind: "text", value: pending.slice(0, openIdx) });
            }
            pending = pending.slice(openIdx + OPEN_TAG.length);
            inThink = true;
            continue;
          }
          const keep = trailingTagPrefixLength(pending, OPEN_TAG);
          const emitLen = pending.length - keep;
          if (emitLen > 0) {
            events.push({ kind: "text", value: pending.slice(0, emitLen) });
            pending = pending.slice(emitLen);
          }
          break;
        }

        const closeIdx = lower.indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          if (closeIdx > 0) {
            events.push({
              kind: "reasoning",
              value: pending.slice(0, closeIdx),
            });
          }
          pending = pending.slice(closeIdx + CLOSE_TAG.length);
          inThink = false;
          continue;
        }
        const keep = trailingTagPrefixLength(pending, CLOSE_TAG);
        const emitLen = pending.length - keep;
        if (emitLen > 0) {
          events.push({ kind: "reasoning", value: pending.slice(0, emitLen) });
          pending = pending.slice(emitLen);
        }
        break;
      }

      return events;
    },
  };
}
