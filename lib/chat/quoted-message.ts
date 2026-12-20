/**
 * Format et helpers client-safe pour la mention d'un message transféré depuis May
 * vers une nouvelle discussion Chat via `sessionStorage[MAI_PENDING_ATTACHMENT_KEY]`.
 */

export type PendingQuotedMessage = {
  author: "May" | "Vous" | "Sélection May";
  excerpt: string;
  messageId: string;
  source: "may";
  text: string;
};

export function formatQuotedMessagePrompt(
  quoted: PendingQuotedMessage,
  userText: string
): string {
  const sourceText = quoted.text.trim() || quoted.excerpt.trim();
  const quotedLines = sourceText
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  const header = `> **${quoted.author}** *(depuis May)*`;
  const cleanUser = userText.trim();
  return cleanUser
    ? `${header}\n${quotedLines}\n\n${cleanUser}`
    : `${header}\n${quotedLines}`;
}
