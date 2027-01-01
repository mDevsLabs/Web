"use client";

import {
  AlertCircleIcon,
  CalendarClockIcon,
  CalendarIcon,
  CheckCircle2Icon,
  ClockIcon,
  CloudIcon,
  Edit2Icon,
  ExternalLinkIcon,
  Loader2Icon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  RepeatIcon,
  SearchIcon,
  Trash2Icon,
  XCircleIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { BotGlyph } from "@/components/agents/bot-avatar";
import { PageBackButton } from "@/components/chat/page-back-button";
import { PlanningRemindersPanel } from "@/components/planning/planning-reminders";
import { ScheduleDialog } from "@/components/planning/schedule-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_IDLE_DELAY_MS,
  useIdle,
  usePageVisible,
} from "@/hooks/use-idle";
import { normalizeModelDisplayName } from "@/lib/ai/models";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import type { Agent, ScheduledMessage } from "@/lib/db/schema";
import {
  DAILY_BRIEFING_PROMPT_MARKER,
  DAILY_BRIEFING_SCHEDULE_TITLE,
  isDailyBriefingSchedule,
} from "@/lib/planning/daily-briefing-pure";
import { formatInZone } from "@/lib/planning/recurrence";
import {
  deriveScheduleToolMode,
  SCHEDULE_TOOL_MODE_META,
} from "@/lib/planning/tool-mode";
import { cn, fetcher } from "@/lib/utils";

interface PlanningClientProps {
  initialAgents: Agent[];
  initialSchedules: ScheduledMessage[];
  userId: string;
}

export function PlanningClient({
  initialAgents,
  initialSchedules,
  userId,
}: PlanningClientProps) {
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ScheduledMessage | null>(null);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isTriggeringDue, setIsTriggeringDue] = useState(false);
  const [briefingBusy, setBriefingBusy] = useState(false);
  const [briefingHour, setBriefingHour] = useState(8);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const canPoll = isVisible && !isIdle;

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  const {
    data: schedules,
    mutate,
    error: schedulesError,
  } = useSWR<ScheduledMessage[]>(
    `/api/planning?status=${filterStatus}`,
    fetcher,
    {
      fallbackData:
        filterStatus === "all"
          ? initialSchedules
          : initialSchedules.filter((item) => item.status === filterStatus),
      refreshInterval: canPoll ? 900_000 : 0,
      revalidateOnFocus: false,
    }
  );

  // Liste dédiée des exécutions EN ATTENTE : les alertes « avant exécution »
  // et le compte à rebours ne doivent pas dépendre du filtre d'affichage de
  // la page. Clé distincte, donc pas de collision avec la liste filtrée.
  const { data: pendingSchedules, mutate: mutatePending } = useSWR<
    ScheduledMessage[]
  >("/api/planning?status=pending", fetcher, {
    fallbackData: initialSchedules.filter((item) => item.status === "pending"),
    refreshInterval: canPoll ? 900_000 : 0,
    revalidateOnFocus: false,
  });

  const wasActiveRef = useRef(canPoll);
  useEffect(() => {
    if (!wasActiveRef.current && canPoll) {
      void mutate();
      void mutatePending();
    }
    wasActiveRef.current = canPoll;
  }, [canPoll, mutate, mutatePending]);

  const dueItems = (schedules || []).filter(
    (item) =>
      nowMs !== null &&
      item.status === "pending" &&
      new Date(item.scheduledAt).getTime() <= nowMs
  );

  const activeBriefing = (pendingSchedules || []).find((item) =>
    isDailyBriefingSchedule(item)
  );

  const handleToggleDailyBriefing = async () => {
    setBriefingBusy(true);
    try {
      if (activeBriefing) {
        const res = await fetch(`/api/planning/${activeBriefing.id}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          throw new Error("Impossible de désactiver le briefing quotidien.");
        }
        toast.success("Briefing quotidien désactivé.");
      } else {
        const timezone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
        const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
        tomorrow.setHours(briefingHour, 0, 0, 0);
        const res = await fetch("/api/planning", {
          body: JSON.stringify({
            createMode: "new_chat",
            hour: briefingHour,
            minute: 0,
            prompt: `${DAILY_BRIEFING_PROMPT_MARKER} Compose la Page Briefing du jour.`,
            recurrence: "daily",
            scheduledAt: tomorrow.toISOString(),
            timezone,
            title: DAILY_BRIEFING_SCHEDULE_TITLE,
            toolMode: "none",
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          throw new Error(
            err.message || "Impossible d'activer le briefing quotidien."
          );
        }
        toast.success(`Briefing quotidien activé à ${briefingHour}h00.`);
      }
      await Promise.all([mutate(), mutatePending()]);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erreur briefing quotidien."
      );
    } finally {
      setBriefingBusy(false);
    }
  };

  const handleExecuteAllDue = async () => {
    setIsTriggeringDue(true);
    try {
      const res = await fetch("/api/cron/planning", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          extractApiErrorMessage(data) || "Erreur lors de l'exécution"
        );
      }
      if (data.executedCount > 0) {
        toast.success(
          `${data.executedCount} message(s) planifié(s) exécuté(s) avec succès !`
        );
      } else {
        toast.info("Aucun message planifié n'était en attente d'exécution.");
      }
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Échec de l'exécution des tâches en attente");
    } finally {
      setIsTriggeringDue(false);
    }
  };

  const filteredList = (schedules || []).filter((item) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.prompt.toLowerCase().includes(q) ||
      item.modelId.toLowerCase().includes(q)
    );
  });

  const handleExecuteNow = async (id: string) => {
    setExecutingId(id);
    try {
      const res = await fetch(`/api/planning/${id}/execute`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          extractApiErrorMessage(data) || "Erreur lors de l'exécution"
        );
      }
      toast.success("Message planifié exécuté avec succès !");
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Échec de l'exécution");
    } finally {
      setExecutingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deletingId) return;
    try {
      const res = await fetch(`/api/planning/${deletingId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error("Erreur lors de la suppression");
      }
      toast.success("Planification supprimée");
      setDeletingId(null);
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Échec de la suppression");
    }
  };

  const handleStatusChange = async (
    id: string,
    status: "pending" | "cancelled"
  ) => {
    try {
      const res = await fetch(`/api/planning/${id}`, {
        body: JSON.stringify({ status }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(
          extractApiErrorMessage(data) || "Erreur lors de la mise à jour"
        );
      }
      toast.success(
        status === "cancelled"
          ? "Planification annulée"
          : "Planification réactivée"
      );
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Échec de la mise à jour");
    }
  };

  const RECURRENCE_LABELS: Record<string, string> = {
    daily: "Quotidien",
    hourly: "Toutes les heures",
    monthly: "Mensuel",
    weekly: "Hebdomadaire",
  };

  const formatDateTime = (dateStr: string | Date) => {
    const d = new Date(dateStr);
    return d.toLocaleString("fr-FR", {
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge
            className="border-warning/20 bg-warning/10 text-warning"
            variant="outline"
          >
            <ClockIcon className="mr-1 size-3" />
            En attente
          </Badge>
        );
      case "processing":
        return (
          <Badge
            className="border-info/20 bg-info/10 text-info"
            variant="outline"
          >
            <Loader2Icon className="mr-1 size-3 animate-spin" />
            En cours
          </Badge>
        );
      case "completed":
        return (
          <Badge
            className="border-success/20 bg-success/10 text-success"
            variant="outline"
          >
            <CheckCircle2Icon className="mr-1 size-3" />
            Terminé
          </Badge>
        );
      case "failed":
        return (
          <Badge
            className="bg-destructive/10 text-destructive border-destructive/20"
            variant="outline"
          >
            <AlertCircleIcon className="mr-1 size-3" />
            Échoué
          </Badge>
        );
      case "cancelled":
        return (
          <Badge
            className="bg-muted text-muted-foreground border-border"
            variant="outline"
          >
            <XCircleIcon className="mr-1 size-3" />
            Annulé
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getAgentName = (agentId: string | null) => {
    if (!agentId) return null;
    const ag = initialAgents.find((a) => a.id === agentId);
    return ag ? (
      <span className="flex items-center gap-1">
        <BotGlyph className="size-3" />
        <span>{ag.name}</span>
      </span>
    ) : null;
  };

  return (
    <div
      className="flex h-full flex-col overflow-y-auto bg-background"
      data-app-update-blocked={Boolean(executingId || isTriggeringDue)}
    >
      {/* Header */}
      <div className="border-b border-border/40 px-6 py-6 sm:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2.5">
              <PageBackButton />
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-xs">
                <CalendarClockIcon className="size-5" />
              </span>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                Planification
              </h1>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Programmez l'envoi de messages automatiques à l'IA à des dates et
              heures précises.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {dueItems.length > 0 && (
              <Button
                className="gap-2 border-warning/30 bg-warning/10 text-warning hover:bg-warning/20 shadow-xs text-xs"
                disabled={isTriggeringDue}
                onClick={handleExecuteAllDue}
                size="sm"
                variant="outline"
              >
                {isTriggeringDue ? (
                  <Loader2Icon className="size-3.5 animate-spin" />
                ) : (
                  <PlayIcon className="size-3.5 fill-current" />
                )}
                <span>
                  Exécuter {dueItems.length} tâche
                  {dueItems.length > 1 ? "s" : ""} échue
                  {dueItems.length > 1 ? "s" : ""}
                </span>
              </Button>
            )}

            <Button
              className="gap-2 shadow-xs"
              onClick={() => {
                setEditingItem(null);
                setIsDialogOpen(true);
              }}
            >
              <PlusIcon className="size-4" />
              <span>Nouvelle planification</span>
            </Button>
          </div>
        </div>

        {/* Preset Briefing quotidien (Lot E) */}
        <div className="mt-4 surface-muted flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-semibold text-foreground">
              Briefing quotidien (Page automatique)
            </p>
            <p className="text-muted-foreground mt-0.5">
              Compose chaque matin une Page unique regroupant vos tâches du
              jour, vos veilles Search, votre mémoire et vos quêtes Quizzly.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!activeBriefing && (
              <select
                aria-label="Heure du briefing quotidien"
                className="field-input text-xs py-1"
                onChange={(e) => setBriefingHour(Number(e.target.value))}
                value={briefingHour}
              >
                {[6, 7, 8, 9, 10, 12, 18].map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
            )}
            <Button
              disabled={briefingBusy}
              onClick={handleToggleDailyBriefing}
              size="sm"
              variant={activeBriefing ? "outline" : "default"}
            >
              {briefingBusy && (
                <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
              )}
              {activeBriefing
                ? "Désactiver le briefing"
                : "Activer le briefing"}
            </Button>
          </div>
        </div>

        {/* Filtres & Recherche */}
        <div className="mt-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "all", label: "Tous" },
              { id: "pending", label: "En attente" },
              { id: "processing", label: "En cours" },
              { id: "completed", label: "Terminés" },
              { id: "failed", label: "Échecs" },
              { id: "cancelled", label: "Annulés" },
            ].map((st) => (
              <button
                aria-pressed={filterStatus === st.id}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer",
                  filterStatus === st.id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
                key={st.id}
                onClick={() => setFilterStatus(st.id)}
                type="button"
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Rechercher une planification"
              className="h-8 pl-8 text-xs"
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher..."
              value={searchQuery}
            />
          </div>
        </div>
      </div>

      {/* Contenu principal */}
      <div className="flex-1 p-6 sm:p-8">
        {/* Rappels d'appareil + alerte d'exécution */}
        <PlanningRemindersPanel
          accountId={userId}
          schedules={pendingSchedules || []}
        />

        {schedulesError ? (
          <div
            className="surface-muted flex flex-col items-center gap-3 text-center text-destructive"
            role="alert"
          >
            <p>Impossible d’actualiser les planifications.</p>
            <Button onClick={() => void mutate()} variant="outline">
              Réessayer
            </Button>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 p-8 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CalendarClockIcon className="size-6" />
            </div>
            <h3 className="mt-4 font-semibold text-foreground">
              {searchQuery.trim() || filterStatus !== "all"
                ? "Aucune planification ne correspond aux filtres"
                : "Aucun message planifié"}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              {searchQuery.trim() || filterStatus !== "all"
                ? "Essayez une autre recherche ou sélectionnez Tous pour afficher vos planifications."
                : "Planifiez un envoi automatique pour vos résumés, veilles d’actualité ou rappels IA."}
            </p>
            <Button
              className="mt-5 gap-2"
              onClick={() => {
                setEditingItem(null);
                setIsDialogOpen(true);
              }}
              size="sm"
            >
              <PlusIcon className="size-4" />
              Créer une planification
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredList.map((item) => {
              const isDue =
                nowMs !== null && new Date(item.scheduledAt).getTime() <= nowMs;
              const isExec = executingId === item.id;
              const agentLabel = getAgentName(item.agentId);

              return (
                <div
                  className="flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-5 shadow-xs transition hover:border-border hover:shadow-sm"
                  key={item.id}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-semibold text-[15px] text-foreground">
                            {item.title}
                          </h4>
                          {getStatusBadge(item.status)}
                          {item.recurrence && item.recurrence !== "none" && (
                            <Badge
                              className="border-info/20 bg-info/10 text-info"
                              variant="outline"
                            >
                              <RepeatIcon className="mr-1 size-3" />
                              {RECURRENCE_LABELS[item.recurrence] ||
                                item.recurrence}
                            </Badge>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <CalendarIcon className="size-3.5" />
                          <span>
                            {item.recurrence && item.recurrence !== "none"
                              ? "Prochain envoi le"
                              : "Prévu le"}{" "}
                            {formatDateTime(item.scheduledAt)}
                          </span>
                          {item.status === "pending" && isDue && (
                            <span className="font-medium text-warning">
                              (Échéance atteinte)
                            </span>
                          )}
                        </div>
                        {/* Détails techniques : prochain envoi dans le fuseau
                            de la tâche ET en UTC — la ligne locale ci-dessus
                            reste dans le fuseau du navigateur. */}
                        {item.recurrence && item.recurrence !== "none" && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-muted-foreground/80">
                            <span>
                              {item.timezone || "Europe/Paris"}:{" "}
                              {formatInZone(
                                item.timezone || "Europe/Paris",
                                new Date(item.scheduledAt)
                              )}
                            </span>
                            <span>
                              UTC:{" "}
                              {new Date(item.scheduledAt)
                                .toISOString()
                                .slice(0, 16)
                                .replace("T", " ")}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {item.status === "pending" && (
                          <>
                            <Button
                              className="size-8"
                              disabled={isExec}
                              onClick={() => handleExecuteNow(item.id)}
                              size="icon"
                              title="Exécuter maintenant"
                              variant="outline"
                            >
                              {isExec ? (
                                <Loader2Icon className="size-3.5 animate-spin" />
                              ) : (
                                <PlayIcon className="size-3.5 text-success" />
                              )}
                            </Button>
                            <Button
                              className="size-8"
                              onClick={() =>
                                handleStatusChange(item.id, "cancelled")
                              }
                              size="icon"
                              title="Annuler"
                              variant="ghost"
                            >
                              <XCircleIcon className="size-3.5 text-muted-foreground" />
                            </Button>
                          </>
                        )}
                        {(item.status === "failed" ||
                          item.status === "cancelled") && (
                          <Button
                            className="size-8"
                            onClick={() =>
                              handleStatusChange(item.id, "pending")
                            }
                            size="icon"
                            title="Réactiver"
                            variant="outline"
                          >
                            <RefreshCwIcon className="size-3.5 text-warning" />
                          </Button>
                        )}
                        <Button
                          className="size-8"
                          onClick={() => {
                            setEditingItem(item);
                            setIsDialogOpen(true);
                          }}
                          size="icon"
                          title="Modifier"
                          variant="ghost"
                        >
                          <Edit2Icon className="size-3.5 text-muted-foreground" />
                        </Button>
                        <Button
                          className="size-8 hover:text-destructive"
                          onClick={() => setDeletingId(item.id)}
                          size="icon"
                          title="Supprimer"
                          variant="ghost"
                        >
                          <Trash2Icon className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Aperçu du prompt */}
                    <div className="mt-3.5 rounded-xl border border-border/30 bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
                      <p className="line-clamp-3 font-mono">{item.prompt}</p>
                    </div>

                    {/* Détails de configuration */}
                    <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs">
                      {agentLabel && (
                        <div className="flex items-center rounded-md border border-border/40 bg-background px-2 py-1 text-muted-foreground">
                          {agentLabel}
                        </div>
                      )}
                      <div className="rounded-md border border-border/40 bg-background px-2 py-1 text-muted-foreground font-medium text-[11px]">
                        {normalizeModelDisplayName(item.modelId)}
                      </div>
                      {Array.isArray(item.cloudFileUrls) &&
                        (item.cloudFileUrls as string[]).length > 0 && (
                          <span className="flex items-center gap-1 rounded-md bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info">
                            <CloudIcon className="size-3" />
                            <span>
                              {(item.cloudFileUrls as string[]).length}{" "}
                              fichier(s)
                            </span>
                          </span>
                        )}
                      <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                        Outils :{" "}
                        {
                          SCHEDULE_TOOL_MODE_META[
                            deriveScheduleToolMode({
                              enabledTools: item.enabledTools,
                              storedMode: item.toolMode,
                            })
                          ].label
                        }
                      </span>
                    </div>

                    {item.lastError && (
                      <div className="mt-3 rounded-lg border border-destructive/20 bg-destructive/10 p-2 text-xs text-destructive">
                        Erreur : {item.lastError}
                      </div>
                    )}
                  </div>

                  {/* Footer de la carte */}
                  <div className="mt-4 flex items-center justify-between border-t border-border/30 pt-3 text-xs text-muted-foreground">
                    <div>
                      {item.executedAt ? (
                        <span>
                          Exécuté le {formatDateTime(item.executedAt)}
                        </span>
                      ) : (
                        <span>Créé le {formatDateTime(item.createdAt)}</span>
                      )}
                    </div>

                    {item.resultChatId && (
                      <Link
                        className="flex items-center gap-1 font-medium text-primary hover:underline"
                        href={`/chat/${item.resultChatId}`}
                      >
                        <span>Voir la discussion</span>
                        <ExternalLinkIcon className="size-3.5" />
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Dialog Création / Édition */}
      <ScheduleDialog
        agents={initialAgents}
        initialData={editingItem}
        isOpen={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
        onSuccess={() => mutate()}
      />

      {/* Dialog Confirmation de suppression */}
      <AlertDialog
        onOpenChange={(open) => !open && setDeletingId(null)}
        open={Boolean(deletingId)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer cette planification ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est irréversible. Le message ne sera plus envoyé
              automatiquement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDelete}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
