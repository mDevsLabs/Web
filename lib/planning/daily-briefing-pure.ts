import { alertDayKey, normalizeAlertTimeZone } from "@/lib/search/alerts-logic";

/**
 * Logique pure du preset « Briefing quotidien » (Lot E).
 *
 * - Déduplication : 1 Page par jour calendaire dans le fuseau IANA du compte
 *   (défaut `Europe/Paris`), identifiée par son titre canonique
 *   `Briefing du YYYY-MM-DD`.
 * - Composition déterministe à partir des tâches du jour, mémoires pertinentes,
 *   nouveautés des veilles mAI Search et quêtes Quizzly (lecture seule).
 */

export const DAILY_BRIEFING_PROMPT_MARKER = "[MAI_PRESET:DAILY_BRIEFING]";
export const DAILY_BRIEFING_SCHEDULE_TITLE = "Briefing quotidien";

export function isDailyBriefingSchedule(schedule: {
  prompt?: string | null;
  title?: string | null;
}): boolean {
  return (
    typeof schedule.prompt === "string" &&
    schedule.prompt.startsWith(DAILY_BRIEFING_PROMPT_MARKER)
  );
}

export function buildBriefingPageTitle(
  date: Date,
  timezone?: string | null
): string {
  const dayKey = alertDayKey(date, normalizeAlertTimeZone(timezone));
  return `Briefing du ${dayKey}`;
}

export type BriefingInputs = {
  alerts: Array<{
    preview: Array<{ title: string; url: string }>;
    query: string;
  }>;
  date: Date;
  maxChars?: number;
  memories: Array<{ content: string; isImportant?: boolean }>;
  quizzlyQuests: Array<{
    completed: boolean;
    label: string;
    progress: number;
    target: number;
  }>;
  tasks: Array<{ scheduledAt: Date | string; title: string }>;
  timezone?: string | null;
};

/**
 * Assemble le contenu Markdown structuré du Briefing du jour (borné en
 * caractères selon le budget du forfait ; jamais une Page vide).
 */
export function composeDailyBriefingMarkdown(inputs: BriefingInputs): string {
  const tz = normalizeAlertTimeZone(inputs.timezone);
  const title = buildBriefingPageTitle(inputs.date, tz);
  const readableDate = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "full",
    timeZone: tz,
  }).format(inputs.date);

  const sections: string[] = [
    `# ${title}`,
    "",
    `> Généré automatiquement pour le ${readableDate} (${tz}).`,
    "",
  ];

  // 1. Tâches planifiées du jour
  sections.push("## Tâches planifiées du jour");
  if (inputs.tasks.length === 0) {
    sections.push("- Aucune autre tâche planifiée pour aujourd'hui.");
  } else {
    for (const task of inputs.tasks.slice(0, 15)) {
      const timeStr = new Intl.DateTimeFormat("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: tz,
      }).format(new Date(task.scheduledAt));
      sections.push(`- **${timeStr}** — ${task.title}`);
    }
  }
  sections.push("");

  // 2. Veilles mAI Search
  sections.push("## Nouveautés des veilles mAI Search");
  const withNews = inputs.alerts.filter((a) => a.preview.length > 0);
  if (withNews.length === 0) {
    sections.push("- Aucune nouveauté récente sur vos veilles actives.");
  } else {
    for (const alert of withNews.slice(0, 8)) {
      sections.push(`### ${alert.query}`);
      for (const hit of alert.preview.slice(0, 3)) {
        sections.push(`- [${hit.title}](${hit.url})`);
      }
    }
  }
  sections.push("");

  // 3. Mémoire pertinente
  sections.push("## Points de mémoire retenus");
  if (inputs.memories.length === 0) {
    sections.push("- Aucun élément de mémoire enregistré.");
  } else {
    const ordered = [...inputs.memories].sort(
      (a, b) => Number(Boolean(b.isImportant)) - Number(Boolean(a.isImportant))
    );
    for (const mem of ordered.slice(0, 8)) {
      const badge = mem.isImportant ? "**[Important]** " : "";
      sections.push(`- ${badge}${mem.content.trim().slice(0, 220)}`);
    }
  }
  sections.push("");

  // 4. Quêtes Quizzly du jour (lecture seule stricte)
  sections.push("## Quêtes Quizzly du jour");
  if (inputs.quizzlyQuests.length === 0) {
    sections.push("- Aucune quête active aujourd'hui.");
  } else {
    for (const quest of inputs.quizzlyQuests.slice(0, 6)) {
      const box = quest.completed ? "[x]" : "[ ]";
      sections.push(
        `- ${box} ${quest.label} (${quest.progress}/${quest.target})`
      );
    }
  }

  const full = sections.join("\n").trim();
  const cap = inputs.maxChars ?? 16_000;
  return full.length > cap ? `${full.slice(0, cap - 3)}...` : full;
}
