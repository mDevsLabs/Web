// Types et constantes partagés entre le hub May et ses sections.

export type MayHubSection =
  "schedules" | "search" | "favorites" | "computer" | "settings";

export type MayScheduleItem = {
  dayOfMonth: number | null;
  hour: number;
  id: string;
  instructions: string;
  kind: "background_task" | "reminder" | "watch";
  lastError: string | null;
  lastRunAt: string | null;
  minute: number;
  nextDueAt: string;
  notifyUrgent: boolean;
  recurrence: "once" | "hourly" | "daily" | "weekly" | "monthly";
  status: "active" | "paused";
  timezone: string;
  title: string;
  updatedAt: string;
};

export type SearchHit = {
  createdAt: string;
  excerpt: string;
  messageId: string;
  role: string;
};

export type PinItem = {
  createdAt: string;
  excerpt: string;
  id: string;
  kind: "pin" | "favorite";
  messageCreatedAt: string;
  messageId: string;
  role: string;
};

export const RECURRENCE_LABELS: Record<MayScheduleItem["recurrence"], string> =
  {
    daily: "Quotidien",
    hourly: "Toutes les heures",
    monthly: "Mensuel",
    once: "Une fois",
    weekly: "Hebdomadaire",
  };

export const KIND_LABELS: Record<MayScheduleItem["kind"], string> = {
  background_task: "Tâche",
  reminder: "Rappel",
  watch: "Veille",
};

export const SCHEDULE_TEMPLATES: Array<{
  description: string;
  hour: number;
  instructions: string;
  kind: MayScheduleItem["kind"];
  minute: number;
  recurrence: MayScheduleItem["recurrence"];
  title: string;
}> = [
  {
    description: "Point synthétique sur l'actualité IA & tech",
    hour: 9,
    instructions:
      "Fais une veille rapide sur les actualités IA, développement TypeScript et produits tech majeurs, avec sources cliquables et 3 points clés.",
    kind: "watch",
    minute: 0,
    recurrence: "hourly",
    title: "Veille tech horaire",
  },
  {
    description: "Organisation de la journée et priorités",
    hour: 8,
    instructions:
      "Prépare mon point du matin : priorités du jour, rappels actifs, et 3 actions concrètes pour avancer efficacement.",
    kind: "reminder",
    minute: 0,
    recurrence: "daily",
    title: "Briefing matinal",
  },
  {
    description: "Bilan hebdomadaire et revue de la semaine",
    hour: 18,
    instructions:
      "Résume mes sujets marquants de la semaine, ce qui est terminé et les points à préparer pour la semaine prochaine.",
    kind: "background_task",
    minute: 0,
    recurrence: "weekly",
    title: "Bilan hebdomadaire",
  },
  {
    description: "Revue des plugins, veilles et mémoire",
    hour: 10,
    instructions:
      "Fais le point sur mes tâches planifiées actives, mes centres d'intérêt et mes plugins installés pour proposer des optimisations utiles.",
    kind: "background_task",
    minute: 0,
    recurrence: "monthly",
    title: "Revue mensuelle May",
  },
];

export function pad2(n: number) {
  return String(n).padStart(2, "0");
}

export function formatHourChoice(hour: number, minute: number) {
  return `${pad2(hour)}:${pad2(minute)}`;
}
