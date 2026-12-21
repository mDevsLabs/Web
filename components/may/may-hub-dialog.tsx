"use client";

import {
  CalendarClockIcon,
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  DownloadIcon,
  ExternalLinkIcon,
  Loader2Icon,
  MonitorIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ComputerWorkspacePanel } from "@/components/computer/computer-workspace-panel";
import {
  MayAvatar,
  type MayAvatarState,
  type MayMood,
} from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  MAY_PROACTIVITY_LABELS,
  MAY_REACTIONS_MODE_LABELS,
  MAY_TONE_LABELS,
  type MaySettingsDTO,
} from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

export type MayHubSection =
  "schedules" | "search" | "favorites" | "computer" | "settings";

type MayScheduleItem = {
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

type SearchHit = {
  createdAt: string;
  excerpt: string;
  messageId: string;
  role: string;
};

type PinItem = {
  createdAt: string;
  excerpt: string;
  id: string;
  kind: "pin" | "favorite";
  messageCreatedAt: string;
  messageId: string;
  role: string;
};

const RECURRENCE_LABELS: Record<MayScheduleItem["recurrence"], string> = {
  daily: "Quotidien",
  hourly: "Toutes les heures",
  monthly: "Mensuel",
  once: "Une fois",
  weekly: "Hebdomadaire",
};

const KIND_LABELS: Record<MayScheduleItem["kind"], string> = {
  background_task: "Tâche",
  reminder: "Rappel",
  watch: "Veille",
};

const SCHEDULE_TEMPLATES: Array<{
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

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function formatHourChoice(hour: number, minute: number) {
  return `${pad2(hour)}:${pad2(minute)}`;
}

/**
 * Fenêtre contextuelle centrale ouverte depuis la bulle animée May en haut de page.
 * Regroupe : Tâches planifiées (avec modèles & sélecteur d'heure), Recherche,
 * Favoris/épingles et Paramètres rapides.
 */
export function MayHubDialog({
  assistantName = "May",
  avatarState,
  disabled = false,
  initialSection = "schedules",
  mood,
  onExportMay,
  onJumpToDate,
  onJumpToMessage,
  onOpenChange,
  onUnpin,
  open,
  quota,
  settings,
  statusLabel,
}: {
  assistantName?: string;
  avatarState: MayAvatarState;
  disabled?: boolean;
  initialSection?: MayHubSection;
  mood?: MayMood;
  onExportMay: () => void;
  onJumpToDate: (date: string) => void;
  onJumpToMessage: (messageId: string) => void;
  onOpenChange: (open: boolean) => void;
  onUnpin: (messageId: string, kind: "pin" | "favorite") => Promise<void>;
  open: boolean;
  quota: {
    exhausted: boolean;
    limit: number;
    percent: number;
    resetAt: string;
    used: number;
  };
  settings: MaySettingsDTO;
  statusLabel: string;
}) {
  const [section, setSection] = useState<MayHubSection>(initialSection);

  // ── Tâches planifiées ──
  const [schedules, setSchedules] = useState<MayScheduleItem[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [scheduleFilter, setScheduleFilter] = useState<
    "all" | "active" | "paused"
  >("all");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const [formTitle, setFormTitle] = useState("");
  const [formInstructions, setFormInstructions] = useState("");
  const [formKind, setFormKind] = useState<MayScheduleItem["kind"]>("watch");
  const [formRecurrence, setFormRecurrence] =
    useState<MayScheduleItem["recurrence"]>("hourly");
  const [formHour, setFormHour] = useState(9);
  const [formMinute, setFormMinute] = useState(0);
  const [formDayOfMonth, setFormDayOfMonth] = useState(1);
  const [formNotifyUrgent, setFormNotifyUrgent] = useState(false);

  // ── Recherche ──
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [jumpDate, setJumpDate] = useState("");

  // ── Favoris ──
  const [pins, setPins] = useState<PinItem[]>([]);
  const [loadingPins, setLoadingPins] = useState(false);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [initialSection, open]);

  const loadSchedules = useCallback(async () => {
    setLoadingSchedules(true);
    try {
      const res = await fetch("/api/may/schedules", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { schedules?: MayScheduleItem[] };
      setSchedules(data.schedules ?? []);
    } finally {
      setLoadingSchedules(false);
    }
  }, []);

  const loadPins = useCallback(async () => {
    setLoadingPins(true);
    try {
      const res = await fetch("/api/may/pins", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: PinItem[] };
      setPins(data.items ?? []);
    } finally {
      setLoadingPins(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (section === "schedules") {
      void loadSchedules();
    } else if (section === "favorites") {
      void loadPins();
    }
  }, [loadPins, loadSchedules, open, section]);

  const resetForm = () => {
    setEditingId(null);
    setFormTitle("");
    setFormInstructions("");
    setFormKind("watch");
    setFormRecurrence("hourly");
    setFormHour(9);
    setFormMinute(0);
    setFormDayOfMonth(1);
    setFormNotifyUrgent(false);
  };

  const applyTemplate = (tpl: (typeof SCHEDULE_TEMPLATES)[number]) => {
    setEditingId(null);
    setFormTitle(tpl.title);
    setFormInstructions(tpl.instructions);
    setFormKind(tpl.kind);
    setFormRecurrence(tpl.recurrence);
    setFormHour(tpl.hour);
    setFormMinute(tpl.minute);
    setShowCreateForm(true);
  };

  const startEdit = (item: MayScheduleItem) => {
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormInstructions(item.instructions);
    setFormKind(item.kind);
    setFormRecurrence(item.recurrence);
    setFormHour(item.hour);
    setFormMinute(item.minute);
    setFormDayOfMonth(item.dayOfMonth ?? 1);
    setFormNotifyUrgent(item.notifyUrgent);
    setShowCreateForm(true);
  };

  const handleSaveSchedule = async () => {
    if (!formTitle.trim() || !formInstructions.trim()) {
      toast.error("Indiquez un titre et une consigne.");
      return;
    }
    setSavingSchedule(true);
    try {
      const payload = {
        dayOfMonth: formRecurrence === "monthly" ? formDayOfMonth : null,
        hour: formHour,
        instructions: formInstructions.trim(),
        kind: formKind,
        minute: formMinute,
        notifyUrgent: formNotifyUrgent,
        recurrence: formRecurrence,
        timezone:
          settings.timezone ||
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          "Europe/Paris",
        title: formTitle.trim(),
      };
      const res = await fetch(
        editingId ? `/api/may/schedules/${editingId}` : "/api/may/schedules",
        {
          body: JSON.stringify(payload),
          headers: { "Content-Type": "application/json" },
          method: editingId ? "PATCH" : "POST",
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(err.message || "Impossible d'enregistrer cette tâche.");
        return;
      }
      toast.success(
        editingId ? "Tâche planifiée mise à jour." : "Tâche planifiée créée."
      );
      setShowCreateForm(false);
      resetForm();
      await loadSchedules();
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleToggleStatus = async (item: MayScheduleItem) => {
    const nextStatus = item.status === "active" ? "paused" : "active";
    const res = await fetch(`/api/may/schedules/${item.id}`, {
      body: JSON.stringify({ status: nextStatus }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    if (!res.ok) {
      toast.error("Impossible de changer l'état de la tâche.");
      return;
    }
    toast.success(
      nextStatus === "active" ? "Tâche réactivée." : "Tâche mise en pause."
    );
    await loadSchedules();
  };

  const handleDeleteSchedule = async (item: MayScheduleItem) => {
    const res = await fetch(`/api/may/schedules/${item.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toast.error("Impossible de supprimer la tâche.");
      return;
    }
    toast.success("Tâche planifiée supprimée.");
    setSchedules((prev) => prev.filter((s) => s.id !== item.id));
  };

  const handleRunNow = async (item: MayScheduleItem) => {
    setRunningId(item.id);
    try {
      const res = await fetch(`/api/may/schedules/${item.id}/run`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(err.message || "Exécution impossible.");
        return;
      }
      toast.success(`« ${item.title} » lancée en arrière-plan.`);
      onOpenChange(false);
    } finally {
      setRunningId(null);
    }
  };

  const runSearch = useCallback(async () => {
    const clean = searchQuery.trim();
    if (!clean) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(
        `/api/may/messages/search?q=${encodeURIComponent(clean)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { results?: SearchHit[] };
      setSearchHits(data.results ?? []);
    } finally {
      setSearching(false);
    }
  }, [searchQuery]);

  const filteredSchedules =
    scheduleFilter === "all"
      ? schedules
      : schedules.filter((s) => s.status === scheduleFilter);
  const filteredPins = pins;

  const navItems: Array<{
    icon: typeof CalendarClockIcon;
    id: MayHubSection;
    label: string;
  }> = [
    { icon: CalendarClockIcon, id: "schedules", label: "Tâches planifiées" },
    { icon: MonitorIcon, id: "computer", label: "Ordinateur" },
    { icon: SearchIcon, id: "search", label: "Recherche" },
    { icon: StarIcon, id: "favorites", label: "Favoris" },
    { icon: SettingsIcon, id: "settings", label: "Paramètres" },
  ];

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="flex h-[88dvh] max-h-[92dvh] w-[95vw] max-w-[95vw] flex-col gap-0 overflow-hidden p-0 transition-all sm:max-w-6xl">
        <DialogHeader className="shrink-0 border-b border-border/50 px-5 pt-4 pb-3">
          <div className="flex items-center gap-3">
            <MayAvatar
              className="size-11 shrink-0"
              interactive
              mood={mood}
              state={avatarState}
              variant="header"
            />
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex items-center gap-2 text-base">
                <span>{assistantName}</span>
                <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                  {statusLabel}
                </span>
              </DialogTitle>
              <DialogDescription className="text-xs">
                Tâches planifiées, ordinateur en direct, recherche, favoris et
                réglages rapides.
              </DialogDescription>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  className="chip cursor-pointer gap-1.5 text-xs"
                  data-active={section === item.id ? "true" : undefined}
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  type="button"
                >
                  <Icon className="size-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
          {section === "schedules" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(["all", "active", "paused"] as const).map((f) => (
                    <button
                      className="chip cursor-pointer text-xs"
                      data-active={scheduleFilter === f ? "true" : undefined}
                      key={f}
                      onClick={() => setScheduleFilter(f)}
                      type="button"
                    >
                      {f === "all"
                        ? "Toutes"
                        : f === "active"
                          ? "Actives"
                          : "En pause"}
                    </button>
                  ))}
                </div>
                <Button
                  disabled={disabled}
                  onClick={() => {
                    if (showCreateForm) {
                      setShowCreateForm(false);
                      resetForm();
                    } else {
                      resetForm();
                      setShowCreateForm(true);
                    }
                  }}
                  size="sm"
                  type="button"
                >
                  {showCreateForm ? (
                    <>
                      <XIcon className="mr-1.5 size-3.5" />
                      Fermer
                    </>
                  ) : (
                    <>
                      <PlusIcon className="mr-1.5 size-3.5" />
                      Nouvelle tâche
                    </>
                  )}
                </Button>
              </div>

              {/* Modèles rapides avec sélection de l'heure */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Modèles d&apos;exécution
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {SCHEDULE_TEMPLATES.map((tpl) => (
                    <button
                      className="cursor-pointer rounded-xl border border-border/60 bg-card/60 p-3 text-left transition-colors hover:border-foreground/30 hover:bg-muted/40"
                      disabled={disabled}
                      key={tpl.title}
                      onClick={() => applyTemplate(tpl)}
                      type="button"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {tpl.title.replace(/\bMay\b/g, assistantName)}
                        </span>
                        <span className="rounded-full border border-border/50 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {RECURRENCE_LABELS[tpl.recurrence]} ·{" "}
                          {formatHourChoice(tpl.hour, tpl.minute)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {tpl.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {showCreateForm ? (
                <div className="space-y-3 rounded-2xl border border-border/70 bg-muted/20 p-4">
                  <p className="text-xs font-semibold text-foreground">
                    {editingId
                      ? "Modifier la tâche planifiée"
                      : `Planifier une tâche ${assistantName}`}
                  </p>
                  <Input
                    className="field-input text-sm"
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Titre (ex. Veille actualités IA)"
                    value={formTitle}
                  />
                  <Textarea
                    className="min-h-[84px] resize-none text-sm"
                    onChange={(e) => setFormInstructions(e.target.value)}
                    placeholder={`Ce que ${assistantName} doit exécuter à chaque échéance…`}
                    value={formInstructions}
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Type
                      </label>
                      <Select
                        onValueChange={(value) =>
                          setFormKind(value as MayScheduleItem["kind"])
                        }
                        value={formKind}
                      >
                        <SelectTrigger className="h-9 w-full text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="watch">Veille</SelectItem>
                          <SelectItem value="reminder">Rappel</SelectItem>
                          <SelectItem value="background_task">
                            Tâche de fond
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Récurrence
                      </label>
                      <Select
                        onValueChange={(value) =>
                          setFormRecurrence(
                            value as MayScheduleItem["recurrence"]
                          )
                        }
                        value={formRecurrence}
                      >
                        <SelectTrigger className="h-9 w-full text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="hourly">
                            Toutes les heures
                          </SelectItem>
                          <SelectItem value="daily">Quotidien</SelectItem>
                          <SelectItem value="weekly">Hebdomadaire</SelectItem>
                          <SelectItem value="monthly">Mensuel</SelectItem>
                          <SelectItem value="once">Une fois</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Heure d&apos;exécution
                      </label>
                      <Input
                        className="h-9 w-full text-xs"
                        onChange={(e) => {
                          const [hStr, mStr] = e.target.value.split(":");
                          const h = Number(hStr);
                          const m = Number(mStr);
                          if (Number.isFinite(h)) setFormHour(h);
                          if (Number.isFinite(m)) setFormMinute(m);
                        }}
                        type="time"
                        value={`${pad2(formHour)}:${pad2(formMinute)}`}
                      />
                    </div>
                  </div>
                  {formRecurrence === "monthly" ? (
                    <div className="max-w-[160px]">
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Jour du mois (1–31)
                      </label>
                      <Input
                        className="field-input h-9 text-xs"
                        max={31}
                        min={1}
                        onChange={(e) =>
                          setFormDayOfMonth(
                            Math.min(
                              31,
                              Math.max(1, Number(e.target.value) || 1)
                            )
                          )
                        }
                        type="number"
                        value={formDayOfMonth}
                      />
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                      <Checkbox
                        checked={formNotifyUrgent}
                        onCheckedChange={(checked) =>
                          setFormNotifyUrgent(Boolean(checked))
                        }
                      />
                      Notifier en priorité à la fin
                    </label>
                    <Button
                      disabled={savingSchedule}
                      onClick={() => void handleSaveSchedule()}
                      size="sm"
                      type="button"
                    >
                      {savingSchedule ? (
                        <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                      ) : (
                        <CheckIcon className="mr-1.5 size-3.5" />
                      )}
                      {editingId ? "Mettre à jour" : "Enregistrer"}
                    </Button>
                  </div>
                </div>
              ) : null}

              {/* Liste des tâches */}
              <div className="space-y-2">
                {loadingSchedules ? (
                  <div className="space-y-2">
                    <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
                    <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
                  </div>
                ) : filteredSchedules.length === 0 ? (
                  <div className="surface-muted py-6 text-center text-xs text-muted-foreground">
                    Aucune tâche planifiée dans {assistantName} pour le moment.
                    Choisissez un modèle ci-dessus ou cliquez sur « Nouvelle
                    tâche ».
                  </div>
                ) : (
                  filteredSchedules.map((item) => (
                    <div
                      className="rounded-xl border border-border/60 bg-card/70 p-3"
                      key={item.id}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {item.title}
                            </span>
                            <span
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                                item.status === "active"
                                  ? "bg-success/10 text-success"
                                  : "bg-warning/10 text-warning"
                              )}
                            >
                              {item.status === "active" ? "Active" : "En pause"}
                            </span>
                            <span className="rounded-full border border-border/50 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {KIND_LABELS[item.kind]} ·{" "}
                              {RECURRENCE_LABELS[item.recurrence]}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground">
                            {item.instructions}
                          </p>
                          <p className="mt-1 flex items-center gap-1 text-[10.5px] text-muted-foreground">
                            <ClockIcon className="size-3" />
                            Prochaine :{" "}
                            {new Date(item.nextDueAt).toLocaleString("fr-FR", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}{" "}
                            ({formatHourChoice(item.hour, item.minute)})
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            disabled={disabled || runningId === item.id}
                            onClick={() => void handleRunNow(item)}
                            size="icon-sm"
                            title="Exécuter maintenant"
                            type="button"
                            variant="ghost"
                          >
                            {runningId === item.id ? (
                              <Loader2Icon className="size-3.5 animate-spin" />
                            ) : (
                              <PlayIcon className="size-3.5" />
                            )}
                          </Button>
                          <Button
                            disabled={disabled}
                            onClick={() => void handleToggleStatus(item)}
                            size="icon-sm"
                            title={
                              item.status === "active"
                                ? "Mettre en pause"
                                : "Reprendre"
                            }
                            type="button"
                            variant="ghost"
                          >
                            {item.status === "active" ? (
                              <PauseIcon className="size-3.5" />
                            ) : (
                              <ClockIcon className="size-3.5" />
                            )}
                          </Button>
                          <Button
                            disabled={disabled}
                            onClick={() => startEdit(item)}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Modifier
                          </Button>
                          <Button
                            aria-label="Supprimer la tâche"
                            className="text-muted-foreground hover:text-destructive"
                            disabled={disabled}
                            onClick={() => void handleDeleteSchedule(item)}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                          >
                            <TrashIcon className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : section === "search" ? (
            <div className="space-y-3">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch();
                }}
              >
                <Input
                  className="field-input flex-1 text-sm"
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Rechercher dans tout le fil ${assistantName}…`}
                  value={searchQuery}
                />
                <Button disabled={searching} size="sm" type="submit">
                  Chercher
                </Button>
              </form>
              <div className="flex items-center gap-2 border-b border-border/50 pb-3">
                <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
                <input
                  aria-label="Aller à une date"
                  className="field-input h-8 flex-1 text-xs"
                  onChange={(e) => setJumpDate(e.target.value)}
                  type="date"
                  value={jumpDate}
                />
                <Button
                  disabled={!jumpDate}
                  onClick={() => {
                    if (jumpDate) {
                      onOpenChange(false);
                      onJumpToDate(jumpDate);
                    }
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Aller
                </Button>
              </div>
              <div className="space-y-2">
                {searching ? (
                  <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
                ) : searchHits.length === 0 && searchQuery.trim() ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Aucun résultat pour « {searchQuery.trim()} ».
                  </p>
                ) : (
                  searchHits.map((hit) => (
                    <button
                      className="w-full cursor-pointer rounded-xl border border-border/50 bg-card/60 p-3 text-left transition-colors hover:bg-muted/40"
                      key={hit.messageId}
                      onClick={() => {
                        onOpenChange(false);
                        onJumpToMessage(hit.messageId);
                      }}
                      type="button"
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {hit.role === "user" ? "Vous" : assistantName}
                        </span>
                        <span>
                          {new Date(hit.createdAt).toLocaleDateString("fr-FR")}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {hit.excerpt}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : section === "favorites" ? (
            <div className="space-y-3">
              {loadingPins ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
              ) : filteredPins.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Aucun message favori pour le moment.
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredPins.map((item) => (
                    <div
                      className="rounded-xl border border-border/50 bg-card/60 p-3"
                      key={item.id}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-medium text-foreground">
                          <StarIcon className="size-3 text-warning" />
                          {item.role === "user" ? "Vous" : assistantName}
                        </span>
                        <button
                          aria-label="Retirer"
                          className="cursor-pointer rounded p-1 text-muted-foreground hover:text-destructive"
                          onClick={async () => {
                            await onUnpin(item.messageId, item.kind);
                            setPins((prev) =>
                              prev.filter((p) => p.id !== item.id)
                            );
                          }}
                          type="button"
                        >
                          <TrashIcon className="size-3" />
                        </button>
                      </div>
                      <button
                        className="w-full cursor-pointer text-left text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          onOpenChange(false);
                          onJumpToMessage(item.messageId);
                        }}
                        type="button"
                      >
                        {item.excerpt || "Message multimédia"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : section === "computer" ? (
            <ComputerWorkspacePanel
              apiBase="/api/may/computer"
              isFree={false}
              readOnly={disabled}
              variant="dialog"
            />
          ) : (
            <div className="space-y-4">
              <div className="surface-card space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    Quota hebdomadaire
                  </span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      quota.exhausted
                        ? "text-destructive"
                        : quota.percent >= 80
                          ? "text-warning"
                          : "text-foreground"
                    )}
                  >
                    {quota.percent}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      quota.exhausted
                        ? "bg-destructive"
                        : quota.percent >= 80
                          ? "bg-warning"
                          : "bg-foreground"
                    )}
                    style={{ width: `${Math.min(100, quota.percent)}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Renouvellement :{" "}
                  {new Date(quota.resetAt).toLocaleDateString("fr-FR", {
                    dateStyle: "medium",
                  })}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border/50 bg-card/60 p-3">
                  <p className="text-[10.5px] text-muted-foreground">
                    Fuseau horaire
                  </p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {settings.timezone}
                  </p>
                </div>
                <div className="rounded-xl border border-border/50 bg-card/60 p-3">
                  <p className="text-[10.5px] text-muted-foreground">
                    Réactions emoji
                  </p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {MAY_REACTIONS_MODE_LABELS[settings.mayReactionsMode] ??
                      settings.mayReactionsMode}
                  </p>
                </div>
                <div className="rounded-xl border border-border/50 bg-card/60 p-3">
                  <p className="text-[10.5px] text-muted-foreground">
                    Proactivité
                  </p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {MAY_PROACTIVITY_LABELS[settings.proactivityLevel] ??
                      settings.proactivityLevel}
                  </p>
                </div>
                <div className="rounded-xl border border-border/50 bg-card/60 p-3">
                  <p className="text-[10.5px] text-muted-foreground">Ton</p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {MAY_TONE_LABELS[settings.tone] ?? settings.tone}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href="/settings?tab=may">
                    <SettingsIcon className="mr-1.5 size-3.5" />
                    Tous les paramètres {assistantName}
                    <ExternalLinkIcon className="ml-1.5 size-3" />
                  </Link>
                </Button>
                <Button
                  onClick={onExportMay}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <DownloadIcon className="mr-1.5 size-3.5" />
                  Exporter mes données
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
