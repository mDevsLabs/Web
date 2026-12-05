export type PostVisibility = "public" | "followers" | "circle" | "private";

export interface UploadedMedia {
  alt_text?: string;
  file_name?: string;
  media_type: "image" | "video";
  mime_type?: string;
  size?: number;
  url: string;
}

export interface CollabCandidate {
  avatar_url?: string;
  display_name?: string;
  id: number;
  username: string;
}

export interface SelectedCoAuthor {
  avatar_url?: string;
  display_name?: string;
  username: string;
}

export const SCHEDULED_TIERS = ["Plus", "Pro", "Max"];

/** Options d'audience d'une publication. */
export const VISIBILITY_OPTIONS: Array<{
  value: PostVisibility;
  label: string;
  hint: string;
}> = [
  {
    hint: "Tout le monde peut voir cette publication",
    label: "Public",
    value: "public",
  },
  {
    hint: "Seuls vos abonnés verront cette publication",
    label: "Abonnés uniquement",
    value: "followers",
  },
  {
    hint: "Uniquement les membres de votre cercle",
    label: "Cercle Privé",
    value: "circle",
  },
];

/** Tons proposés pour la réécriture mAI. */
export const AI_TONES: Array<{ value: string; label: string }> = [
  { label: "Professionnel", value: "professionnel" },
  { label: "Amical", value: "amical" },
  { label: "Humoristique", value: "humoristique" },
  { label: "Direct", value: "direct" },
  { label: "Inspirant", value: "inspirant" },
];

/** Formatte une valeur datetime-local pour l'affichage français. */
export const formatScheduleLabel = (localValue: string): string => {
  try {
    const d = new Date(localValue);
    return d.toLocaleString("fr-FR", {
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      weekday: "short",
    });
  } catch {
    return localValue;
  }
};

/** Formate la date de sauvegarde d'un brouillon pour le bandeau de reprise. */
export const formatDraftDate = (ts: number): string => {
  try {
    const d = new Date(ts);
    const sameDay = new Date().toDateString() === d.toDateString();
    return sameDay
      ? `aujourd'hui à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
      : d.toLocaleString("fr-FR", {
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          month: "short",
        });
  } catch {
    return "";
  }
};

export function toLocalInputValue(iso: string): string {
  try {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return "";
  }
}
