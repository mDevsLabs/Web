"use client";

import {
  CheckIcon,
  ClockIcon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from "@mdevs/icons";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FULL_HOUR_OPTIONS } from "@/lib/planning/hourly-policy";
import { cn } from "@/lib/utils";
import {
  formatHourChoice,
  KIND_LABELS,
  type MayScheduleItem,
  RECURRENCE_LABELS,
  SCHEDULE_TEMPLATES,
} from "./types";

/**
 * Section « Tâches planifiées » du hub May : filtres, modèles rapides, formulaire CRUD et actions immédiates.
 */
export function MayHubSchedulesSection({
  assistantName,
  disabled,
  onCloseDialog,
  open,
  timezone,
}: {
  assistantName: string;
  disabled: boolean;
  onCloseDialog: () => void;
  open: boolean;
  timezone?: string;
}) {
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
  const [formDayOfMonth, setFormDayOfMonth] = useState(1);
  const [formNotifyUrgent, setFormNotifyUrgent] = useState(false);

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

  useEffect(() => {
    if (!open) return;
    void loadSchedules();
  }, [loadSchedules, open]);

  const resetForm = () => {
    setEditingId(null);
    setFormTitle("");
    setFormInstructions("");
    setFormKind("watch");
    setFormRecurrence("hourly");
    setFormHour(9);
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
    setShowCreateForm(true);
  };

  const startEdit = (item: MayScheduleItem) => {
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormInstructions(item.instructions);
    setFormKind(item.kind);
    setFormRecurrence(item.recurrence);
    setFormHour(item.hour);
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
        minute: 0,
        notifyUrgent: formNotifyUrgent,
        recurrence: formRecurrence,
        timezone:
          timezone ||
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
      onCloseDialog();
    } finally {
      setRunningId(null);
    }
  };

  const filteredSchedules =
    scheduleFilter === "all"
      ? schedules
      : schedules.filter((s) => s.status === scheduleFilter);

  return (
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
              {f === "all" ? "Toutes" : f === "active" ? "Actives" : "En pause"}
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
                  <SelectItem value="background_task">Tâche de fond</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Récurrence
              </label>
              <Select
                onValueChange={(value) =>
                  setFormRecurrence(value as MayScheduleItem["recurrence"])
                }
                value={formRecurrence}
              >
                <SelectTrigger className="h-9 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hourly">Toutes les heures</SelectItem>
                  <SelectItem value="daily">Quotidien</SelectItem>
                  <SelectItem value="weekly">Hebdomadaire</SelectItem>
                  <SelectItem value="monthly">Mensuel</SelectItem>
                  <SelectItem value="once">Une fois</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Heure pleine (:00)
              </label>
              {formRecurrence === "hourly" ? (
                <div className="flex h-9 items-center rounded-md border border-border/60 bg-muted/40 px-2.5 text-xs text-muted-foreground">
                  Chaque heure (:00)
                </div>
              ) : (
                <Select
                  onValueChange={(value) => setFormHour(Number(value))}
                  value={String(formHour)}
                >
                  <SelectTrigger className="h-9 w-full font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FULL_HOUR_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Cadence horaire minimum (:00) : les tâches planifiées se déclenchent
            à l&apos;heure pleine, jamais en minutes.
          </p>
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
                    Math.min(31, Math.max(1, Number(e.target.value) || 1))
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
            Choisissez un modèle ci-dessus ou cliquez sur « Nouvelle tâche ».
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
                  {item.lastError ? (
                    <p className="mt-1.5 rounded-lg border border-destructive/20 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
                      Dernière erreur : {item.lastError}
                    </p>
                  ) : null}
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
                      item.status === "active" ? "Mettre en pause" : "Reprendre"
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
  );
}
