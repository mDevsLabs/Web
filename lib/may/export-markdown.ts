import type {
  MayCardPart,
  MayReplyPart,
  MayThreadMessage,
} from "@/lib/may/contracts";

/**
 * Utilitaire client pur d'extraction et d'export Markdown pour les messages May
 * (message unique ou sélection multiple).
 */

export function extractMayMessagePlainText(message: MayThreadMessage): string {
  const parts = (Array.isArray(message.parts) ? message.parts : []) as Record<
    string,
    unknown
  >[];

  const chunks: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    if (part.type === "text" && typeof part.text === "string") {
      const clean = part.text.trim();
      if (clean) chunks.push(clean);
    } else if (part.type === "data-may-card") {
      const card = part as unknown as MayCardPart;
      if ("title" in card && typeof card.title === "string" && card.title) {
        chunks.push(`### ${card.title}`);
      } else if (card.cardKind === "briefing") {
        chunks.push(`### Briefing du ${card.dateLabel}`);
      } else if (card.cardKind === "task_result") {
        chunks.push(`### ${card.taskLabel}`);
      }
      if (
        "summary" in card &&
        typeof card.summary === "string" &&
        card.summary
      ) {
        chunks.push(card.summary);
      }
      if ("reason" in card && typeof card.reason === "string" && card.reason) {
        chunks.push(card.reason);
      }
      if (
        "recommendation" in card &&
        typeof card.recommendation === "string" &&
        card.recommendation
      ) {
        chunks.push(card.recommendation);
      }
    }
  }
  return chunks.join("\n\n").trim();
}

export function extractMayMessageExcerpt(
  message: MayThreadMessage,
  maxLength = 140
): string {
  const raw = extractMayMessagePlainText(message).replace(/\s+/g, " ").trim();
  if (!raw) {
    const parts = (Array.isArray(message.parts) ? message.parts : []) as Record<
      string,
      unknown
    >[];
    if (parts.some((p) => p?.type === "file")) {
      return "Pièce jointe";
    }
    return "Message";
  }
  return raw.length > maxLength
    ? `${raw.slice(0, maxLength - 1).trim()}…`
    : raw;
}

export function formatMayMessagesToMarkdown(
  messages: MayThreadMessage[]
): string {
  const sorted = [...messages].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const sections = sorted.map((msg) => {
    const author =
      msg.role === "user" ? "Vous" : msg.role === "system" ? "Système" : "May";
    const dateLabel = new Date(msg.createdAt).toLocaleString("fr-FR", {
      dateStyle: "short",
      timeStyle: "short",
    });

    const parts = (Array.isArray(msg.parts) ? msg.parts : []) as Record<
      string,
      unknown
    >[];
    const replyPart = parts.find(
      (p): p is MayReplyPart =>
        p?.type === "data-may-reply" &&
        typeof p.replyToMessageId === "string" &&
        typeof p.replyToExcerpt === "string"
    );

    const lines: string[] = [`## ${author} · ${dateLabel}`, ""];

    if (replyPart) {
      const replyAuthor = replyPart.replyToRole === "user" ? "Vous" : "May";
      lines.push(
        `> *En réponse à ${replyAuthor}* : ${replyPart.replyToExcerpt}`,
        ""
      );
    }

    const body = extractMayMessagePlainText(msg);
    if (body) {
      lines.push(body);
    }

    const sources = parts.filter(
      (p) => p?.type === "source-url" && typeof p.url === "string"
    );
    if (sources.length > 0) {
      lines.push("", "**Sources :**");
      for (const s of sources) {
        const title = typeof s.title === "string" ? s.title : String(s.url);
        lines.push(`- [${title}](${String(s.url)})`);
      }
    }

    const files = parts.filter(
      (p) => p?.type === "file" && typeof p.url === "string"
    );
    if (files.length > 0) {
      lines.push("", "**Pièces jointes :**");
      for (const f of files) {
        const name = String(f.filename ?? f.name ?? "Fichier");
        lines.push(`- [${name}](${String(f.url)})`);
      }
    }

    return lines.join("\n").trim();
  });

  return `# Export May\n\n${sections.join("\n\n---\n\n")}\n`;
}

export function downloadMayMarkdown(
  messages: MayThreadMessage[],
  filename?: string
): void {
  if (messages.length === 0 || typeof document === "undefined") return;
  const markdown = formatMayMessagesToMarkdown(messages);
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download =
    filename ??
    (messages.length === 1
      ? `may-message-${new Date(messages[0].createdAt).toISOString().slice(0, 10)}.md`
      : `may-selection-${new Date().toISOString().slice(0, 10)}.md`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
