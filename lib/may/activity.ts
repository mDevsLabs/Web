/**
 * Étapes d'activité en direct affichées sous l'avatar et le nom de May.
 *
 * Module volontairement pur (importable côté client et serveur, sans `server-only`).
 */

export type MayActivityKind =
  | "thinking"
  | "analyzing"
  | "reading"
  | "writing"
  | "searching"
  | "browsing"
  | "executing"
  | "preparing";

export type MayActivityState = {
  kind: MayActivityKind;
  label: string;
};

export const MAY_ACTIVITY_DEFAULTS: Record<MayActivityKind, MayActivityState> =
  {
    analyzing: { kind: "analyzing", label: "Analyse…" },
    browsing: { kind: "browsing", label: "Navigation…" },
    executing: { kind: "executing", label: "Exécution…" },
    preparing: { kind: "preparing", label: "Finalisation…" },
    reading: { kind: "reading", label: "Lecture…" },
    searching: { kind: "searching", label: "Recherche…" },
    thinking: { kind: "thinking", label: "Réflexion…" },
    writing: { kind: "writing", label: "Rédaction…" },
  };

const TOOL_ACTIVITY_MAP: Record<string, MayActivityState> = {
  calculator: MAY_ACTIVITY_DEFAULTS.analyzing,
  computerbrowserclick: MAY_ACTIVITY_DEFAULTS.browsing,
  computerbrowserdownload: { kind: "reading", label: "Téléchargement…" },
  computerbrowseropen: MAY_ACTIVITY_DEFAULTS.browsing,
  computerbrowsersubmit: MAY_ACTIVITY_DEFAULTS.browsing,
  computerbrowsertype: MAY_ACTIVITY_DEFAULTS.browsing,
  computereraseworkspace: MAY_ACTIVITY_DEFAULTS.executing,
  computerfiledelete: MAY_ACTIVITY_DEFAULTS.executing,
  computerfilelist: MAY_ACTIVITY_DEFAULTS.reading,
  computerfileread: MAY_ACTIVITY_DEFAULTS.reading,
  computerfilesendtothread: MAY_ACTIVITY_DEFAULTS.writing,
  computerfilewrite: MAY_ACTIVITY_DEFAULTS.writing,
  computerterminalexec: MAY_ACTIVITY_DEFAULTS.executing,
  convert_units: MAY_ACTIVITY_DEFAULTS.analyzing,
  create_page: MAY_ACTIVITY_DEFAULTS.writing,
  fetch_rss: MAY_ACTIVITY_DEFAULTS.reading,
  get_datetime: MAY_ACTIVITY_DEFAULTS.analyzing,
  get_usage_stats: MAY_ACTIVITY_DEFAULTS.analyzing,
  list_agents: MAY_ACTIVITY_DEFAULTS.analyzing,
  list_notifications: MAY_ACTIVITY_DEFAULTS.analyzing,
  list_skills: MAY_ACTIVITY_DEFAULTS.analyzing,
  manage_background_tasks: MAY_ACTIVITY_DEFAULTS.executing,
  manage_documents: MAY_ACTIVITY_DEFAULTS.writing,
  manage_planning: MAY_ACTIVITY_DEFAULTS.analyzing,
  manage_projects: MAY_ACTIVITY_DEFAULTS.analyzing,
  manage_schedules: MAY_ACTIVITY_DEFAULTS.analyzing,
  manage_search_alerts: MAY_ACTIVITY_DEFAULTS.searching,
  react_to_message: MAY_ACTIVITY_DEFAULTS.preparing,
  read_documents: MAY_ACTIVITY_DEFAULTS.reading,
  read_url: MAY_ACTIVITY_DEFAULTS.reading,
  search_chats: MAY_ACTIVITY_DEFAULTS.searching,
  search_may_thread: MAY_ACTIVITY_DEFAULTS.searching,
  search_web: MAY_ACTIVITY_DEFAULTS.searching,
  suggest_followups: MAY_ACTIVITY_DEFAULTS.preparing,
  text_stats: MAY_ACTIVITY_DEFAULTS.analyzing,
};

/**
 * Traduit un nom d'outil interne May en libellé d'action concis en français.
 */
export function mapMayToolToActivity(toolName: string): MayActivityState {
  const normalized = toolName.trim().toLowerCase();
  if (TOOL_ACTIVITY_MAP[normalized]) {
    return TOOL_ACTIVITY_MAP[normalized];
  }
  if (normalized.includes("search")) {
    return MAY_ACTIVITY_DEFAULTS.searching;
  }
  if (normalized.includes("read") || normalized.includes("fetch")) {
    return MAY_ACTIVITY_DEFAULTS.reading;
  }
  if (normalized.includes("browser")) {
    return MAY_ACTIVITY_DEFAULTS.browsing;
  }
  if (normalized.includes("write") || normalized.includes("create")) {
    return MAY_ACTIVITY_DEFAULTS.writing;
  }
  if (normalized.includes("exec") || normalized.includes("terminal")) {
    return MAY_ACTIVITY_DEFAULTS.executing;
  }
  return MAY_ACTIVITY_DEFAULTS.analyzing;
}
