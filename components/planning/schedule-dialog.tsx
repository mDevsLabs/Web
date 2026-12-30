"use client";

/**
 * ============================================================================
 * CRÉATION D'UNE PLANIFICATION — trois étapes, un aperçu permanent
 * ============================================================================
 *
 * POURQUOI UN ASSISTANT
 *
 * Le formulaire précédent présentait onze champs à la suite dans une colonne
 * défilante : titre, date, prompt, agent, modèle, mode de discussion,
 * répétition, fuseau, jour du mois, fichiers, outils, consignes. Rien n'y
 * indiquait par quoi commencer, et l'aperçu des prochaines exécutions — la
 * seule information qui permet de se relire — arrivait en bas.
 *
 * La création est donc découpée selon la seule question que se pose
 * réellement l'utilisateur, dans l'ordre :
 *
 *   1. QUOI  — ce que l'IA doit produire (titre, consigne, modèle, agent) ;
 *   2. QUAND — l'instant (langage naturel, date, répétition, aperçu) ;
 *   3. COMMENT — les options d'exécution (fil, fichiers, outils, consignes).
 *
 * L'APERÇU EST PERMANENT
 *
 * Une bande de synthèse reste visible sous les étapes : elle reformule en une
 * phrase ce qui va être créé. C'est ce qui manquait le plus — un formulaire
 * long ne se relit pas, il se soumet.
 *
 * CE QUI N'A PAS CHANGÉ
 *
 * Le contrat serveur est identique : mêmes champs, mêmes noms, même validation
 * (le serveur tranche). Les champs calendaires (`hour`, `minute`, `timezone`,
 * `dayOfMonth`, `monthlyPolicy`) continuent de n'être envoyés que pour une
 * récurrence — le serveur recalcule l'UTC depuis l'heure murale.
 */

import {
  CalendarIcon,
  CheckCircle2Icon,
  MessagesSquareIcon,
} from "@mdevs/icons";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { CloudFilePickerDialog } from "@/components/chat/cloud-file-picker-dialog";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_CHAT_MODEL, FALLBACK_MODELS } from "@/lib/ai/models";
import { extractApiErrorMessage } from "@/lib/api/client-error";
import {
  alignLocalDateToFullHour,
  nextFullHourDate,
} from "@/lib/planning/hourly-policy";
import { parseNaturalDate } from "@/lib/planning/natural-date";
import {
  buildScheduleFromRecord,
  computeUpcomingOccurrences,
  listIANATimezones,
} from "@/lib/planning/recurrence";
import {
  DEFAULT_SCHEDULE_TOOL_MODE,
  deriveScheduleToolMode,
  type ScheduleToolMode,
} from "@/lib/planning/tool-mode";
import { cn, fetcher } from "@/lib/utils";

import { ScheduleToolsFilesAndInstructions } from "./schedule-dialog-options";
import {
  type ScheduleDialogProps,
  ScheduleSummaryFooter,
  STEPS,
  type StepId,
  TEMPLATES,
  toLocalInput,
} from "./schedule-dialog-parts";
import { ScheduleWhenStep } from "./schedule-dialog-when-step";

export function ScheduleDialog({
  agents,
  initialData,
  isOpen,
  onClose,
  onSuccess,
}: ScheduleDialogProps) {
  const baseId = useId();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const scheduledAtRef = useRef<HTMLInputElement>(null);
  const chatSelectRef = useRef<HTMLSelectElement>(null);
  const [step, setStep] = useState<StepId>("quoi");
  const [fieldErrors, setFieldErrors] = useState<{
    prompt?: string;
    scheduledAt?: string;
    selectedChatId?: string;
  }>({});
  const [title, setTitle] = useState("Envoi planifié");
  const [prompt, setPrompt] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [naturalWhen, setNaturalWhen] = useState("");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState(DEFAULT_CHAT_MODEL);
  const [createMode, setCreateMode] = useState<"new_chat" | "existing_chat">(
    "new_chat"
  );
  const [selectedChatId, setSelectedChatId] = useState<string>("");
  const [recurrence, setRecurrence] = useState<
    "none" | "hourly" | "daily" | "weekly" | "monthly"
  >("none");
  // Récurrence calendaire (migration 0046) : fuseau IANA, heure/minute
  // murales, jour du mois et politique des mois courts. L'aperçu affiche les
  // dix prochaines exécutions, recalculées à chaque frappe (aucun aller-retour
  // réseau : le même moteur que l'exécuteur sert prévision et réalité).
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris"
  );
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [monthlyPolicy, setMonthlyPolicy] = useState<
    "clamp" | "report" | "skip"
  >("clamp");
  const [toolMode, setToolMode] = useState<ScheduleToolMode>(
    DEFAULT_SCHEDULE_TOOL_MODE
  );
  const [cloudFileUrls, setCloudFileUrls] = useState<string[]>([]);
  const [cloudFileNames, setCloudFileNames] = useState<Record<string, string>>(
    {}
  );
  const [isCloudPickerOpen, setIsCloudPickerOpen] = useState(false);
  const [customInstructions, setCustomInstructions] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialData) {
      setTitle(initialData.title);
      setPrompt(initialData.prompt);
      setScheduledAt(
        toLocalInput(
          alignLocalDateToFullHour(new Date(initialData.scheduledAt))
        )
      );
      setSelectedAgentId(initialData.agentId ?? null);
      setSelectedModel(initialData.modelId || DEFAULT_CHAT_MODEL);
      setCreateMode((initialData.createMode as "new_chat") || "new_chat");
      setSelectedChatId(initialData.chatId || "");
      setRecurrence((initialData.recurrence as "none") || "none");
      setTimezone(
        (initialData as { timezone?: string | null }).timezone ||
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          "Europe/Paris"
      );
      setDayOfMonth(
        (initialData as { dayOfMonth?: number | null }).dayOfMonth || 1
      );
      setMonthlyPolicy(
        ((initialData as { monthlyPolicy?: string | null }).monthlyPolicy as
          | "clamp"
          | "report"
          | "skip") || "clamp"
      );
      setToolMode(
        deriveScheduleToolMode({
          enabledTools: initialData.enabledTools,
          storedMode: (initialData as { toolMode?: unknown }).toolMode,
        })
      );
      setCloudFileUrls((initialData.cloudFileUrls as string[]) || []);
      setCustomInstructions(initialData.customInstructions || "");
    } else {
      setTitle("Rapport matinal");
      setPrompt(
        "Génère un résumé complet des actualités technologiques et IA d'aujourd'hui."
      );
      const nextHour = nextFullHourDate();
      setScheduledAt(toLocalInput(nextHour));
      setSelectedAgentId(null);
      setSelectedModel(DEFAULT_CHAT_MODEL);
      setCreateMode("new_chat");
      setSelectedChatId("");
      setRecurrence("none");
      setTimezone(
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris"
      );
      setDayOfMonth(nextHour.getDate());
      setMonthlyPolicy("clamp");
      setToolMode(DEFAULT_SCHEDULE_TOOL_MODE);
      setCloudFileUrls([]);
      setCustomInstructions("");
    }
    // Une ouverture repart de la première question : arriver sur « Options »
    // sans avoir rien saisi désoriente plus qu'il n'aide.
    setStep("quoi");
    setNaturalWhen("");
    setFieldErrors({});
  }, [initialData]);

  // Liste des discussions pour le mode "Continuer un fil existant"
  const { data: availableChats } = useSWR<
    { id: string; title: string; createdAt: string | Date }[]
  >(
    isOpen && createMode === "existing_chat" ? "/api/planning/chats" : null,
    fetcher,
    {
      revalidateOnFocus: false,
    }
  );

  const natural = useMemo(
    () => (naturalWhen.trim() ? parseNaturalDate(naturalWhen) : null),
    [naturalWhen]
  );

  // Aperçu des dix prochaines exécutions : le même moteur que l'exécuteur
  // tourne côté client. Le point de départ est « maintenant » — l'aperçu
  // montre ce qui se passera réellement à l'enregistrement.
  const upcoming = useMemo(() => {
    if (recurrence === "none") return [];
    // L'heure murale de la première occurrence découle du datetime-local
    // choisi : on le projette dans le fuseau de la tâche.
    const chosen = scheduledAt
      ? alignLocalDateToFullHour(new Date(scheduledAt))
      : nextFullHourDate();
    const schedule = buildScheduleFromRecord(
      {
        dayOfMonth: recurrence === "monthly" ? dayOfMonth : null,
        hour: chosen.getHours(),
        minute: 0,
        monthlyPolicy,
        recurrence,
        timezone,
      },
      { scheduledAt: chosen }
    );
    try {
      return computeUpcomingOccurrences(schedule, new Date(), 10);
    } catch {
      return [];
    }
  }, [recurrence, scheduledAt, timezone, dayOfMonth, monthlyPolicy]);

  const availableTimezones = useMemo(() => listIANATimezones(), []);

  const setPresetHours = (hoursFromNow: number, fixedHour?: number) => {
    const target = nextFullHourDate(new Date(), hoursFromNow);
    if (typeof fixedHour === "number") {
      target.setHours(fixedHour, 0, 0, 0);
      if (target.getTime() <= Date.now()) {
        target.setDate(target.getDate() + 1);
      }
    }
    setScheduledAt(toLocalInput(target));
    setNaturalWhen("");
  };

  /** Applique la saisie en langage naturel quand elle est comprise. */
  const applyNaturalWhen = (value: string) => {
    setNaturalWhen(value);
    const guess = value.trim() ? parseNaturalDate(value) : null;
    if (guess) {
      setScheduledAt(toLocalInput(guess.at));
    }
  };

  const applyTemplate = (template: (typeof TEMPLATES)[number]) => {
    setTitle(template.title);
    setPrompt(template.prompt);
    setRecurrence(template.recurrence);
    toast.success(`Modèle « ${template.label}» appliqué.`);
  };

  const stepIndex = STEPS.findIndex((entry) => entry.id === step);

  /** Valide l'étape courante ; renvoie true si l'on peut avancer. */
  const validateStep = (id: StepId): boolean => {
    if (id === "quoi" && !prompt.trim()) {
      const msg = "Décrivez ce que l'IA doit produire.";
      setFieldErrors((prev) => ({ ...prev, prompt: msg }));
      toast.error(msg);
      requestAnimationFrame(() => promptRef.current?.focus());
      return false;
    }
    if (id === "quand" && !scheduledAt) {
      const msg = "Choisissez une date et une heure.";
      setFieldErrors((prev) => ({ ...prev, scheduledAt: msg }));
      toast.error(msg);
      requestAnimationFrame(() => scheduledAtRef.current?.focus());
      return false;
    }
    if (id === "comment" && createMode === "existing_chat" && !selectedChatId) {
      // Le fil est choisi À CETTE ÉTAPE : la validation doit y rester, sinon
      // l'utilisateur est renvoyé sur « Quand» pour un champ qui n'y est pas.
      const msg = "Sélectionnez la discussion à continuer.";
      setFieldErrors((prev) => ({ ...prev, selectedChatId: msg }));
      toast.error(msg);
      requestAnimationFrame(() => chatSelectRef.current?.focus());
      return false;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) {
      return;
    }
    const next = STEPS[Math.min(STEPS.length - 1, stepIndex + 1)];
    setStep(next.id);
  };

  const goPrevious = () => {
    const previous = STEPS[Math.max(0, stepIndex - 1)];
    setStep(previous.id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    for (const entry of STEPS) {
      if (!validateStep(entry.id)) {
        setStep(entry.id);
        return;
      }
    }

    const scheduledDate = alignLocalDateToFullHour(new Date(scheduledAt));
    if (scheduledDate.getTime() <= Date.now() && !initialData) {
      toast.warning("L'heure programmée est déjà passée ou très proche.");
    }

    setIsSubmitting(true);
    try {
      const payload = {
        agentId: selectedAgentId,
        cloudFileUrls,
        createMode,
        customInstructions: customInstructions.trim() || null,
        modelId: selectedModel,
        prompt: prompt.trim(),
        recurrence,
        scheduledAt: scheduledDate.toISOString(),
        title: title.trim() || "Envoi planifié",
        toolMode,
        // Champs calendaires envoyés pour toute récurrence (toujours à :00) :
        // le serveur recalcule l'UTC depuis l'heure murale et le fuseau.
        ...(recurrence === "none"
          ? { minute: 0 }
          : {
              hour: scheduledDate.getHours(),
              minute: 0,
              timezone,
              ...(recurrence === "monthly"
                ? {
                    dayOfMonth,
                    monthlyPolicy,
                  }
                : {}),
            }),
        ...(createMode === "existing_chat" ? { chatId: selectedChatId } : {}),
      };

      const url = initialData
        ? `/api/planning/${initialData.id}`
        : "/api/planning";
      const method = initialData ? "PATCH" : "POST";

      const res = await fetch(url, {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method,
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(
          extractApiErrorMessage(data) || "Erreur lors de l'enregistrement"
        );
      }

      const savedData = await res.json().catch(() => null);
      if (
        savedData &&
        savedData.wakeScheduled === false &&
        savedData.wakeReason &&
        savedData.wakeReason !== "disabled"
      ) {
        toast.warning(
          "Planification enregistrée, mais le déclenchement automatique n'a pas pu être programmé."
        );
      } else {
        toast.success(
          initialData
            ? "Planification modifiée avec succès"
            : "Message planifié avec succès !"
        );
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Une erreur est survenue");
    } finally {
      setIsSubmitting(false);
    }
  };

  const agentName =
    agents.find((agent) => agent.id === selectedAgentId)?.name ?? null;
  const recurrenceLabel =
    recurrence === "none"
      ? "une seule fois"
      : recurrence === "hourly"
        ? "toutes les heures"
        : recurrence === "daily"
          ? "chaque jour"
          : recurrence === "weekly"
            ? "chaque semaine"
            : "chaque mois";

  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open={isOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <CalendarIcon className="size-4" />
          </span>
          <div>
            <DialogTitle>
              {initialData
                ? "Modifier la planification"
                : "Nouvelle planification"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Trois questions : quoi, quand, et avec quels outils.
            </DialogDescription>
          </div>
        </div>

        {/* Fil des étapes — l'étape courante se reconnaît à `data-active`. */}
        <nav
          aria-label="Étapes de création"
          className="mt-4 flex items-center gap-1.5"
        >
          {STEPS.map((entry, index) => {
            const active = entry.id === step;
            const done = index < stepIndex;
            return (
              <button
                aria-current={active ? "step" : undefined}
                className={cn(
                  "chip min-h-11 flex-1 justify-center gap-2 py-1.5 text-xs",
                  done && "text-success"
                )}
                data-active={active ? "true" : undefined}
                key={entry.id}
                onClick={() => {
                  // Revenir en arrière est toujours permis ; avancer exige de
                  // valider ce qui précède.
                  if (index < stepIndex) {
                    setStep(entry.id);
                  } else if (index === stepIndex + 1 && validateStep(step)) {
                    setStep(entry.id);
                  }
                }}
                type="button"
              >
                <span className="font-mono text-[10px] opacity-70">
                  {done ? <CheckCircle2Icon className="size-3" /> : index + 1}
                </span>
                {entry.label}
              </button>
            );
          })}
        </nav>

        <form className="space-y-4 pt-3" onSubmit={handleSubmit}>
          {step === "quoi" && (
            <div className="space-y-4">
              {!initialData && (
                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATES.map((template) => (
                    <button
                      className="chip min-h-11 gap-1.5"
                      key={template.id}
                      onClick={() => applyTemplate(template)}
                      type="button"
                    >
                      <template.icon className="size-3" />
                      {template.label}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <Label
                  className="text-xs font-semibold text-muted-foreground"
                  htmlFor={`${baseId}-title`}
                >
                  Titre
                </Label>
                <Input
                  className="mt-1"
                  id={`${baseId}-title`}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. : Veille IA du matin"
                  value={title}
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <Label
                    className="text-xs font-semibold text-muted-foreground"
                    htmlFor={`${baseId}-prompt`}
                  >
                    Consigne envoyée à l'IA
                  </Label>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {prompt.trim().length} car.
                  </span>
                </div>
                <Textarea
                  aria-describedby={
                    fieldErrors.prompt ? `${baseId}-prompt-error` : undefined
                  }
                  aria-invalid={Boolean(fieldErrors.prompt)}
                  className={cn(
                    "mt-1 min-h-[110px] text-sm",
                    fieldErrors.prompt && "border-destructive"
                  )}
                  id={`${baseId}-prompt`}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    if (fieldErrors.prompt && e.target.value.trim()) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        prompt: undefined,
                      }));
                    }
                  }}
                  placeholder="Que voulez-vous demander à l'IA à cette date ?"
                  ref={promptRef}
                  required
                  value={prompt}
                />
                {fieldErrors.prompt ? (
                  <p
                    className="mt-1 text-xs text-destructive"
                    id={`${baseId}-prompt-error`}
                    role="alert"
                  >
                    {fieldErrors.prompt}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label
                    className="text-xs font-semibold text-muted-foreground"
                    htmlFor={`${baseId}-agent`}
                  >
                    Agent (optionnel)
                  </Label>
                  <select
                    className="field-input mt-1 text-sm"
                    id={`${baseId}-agent`}
                    onChange={(e) => {
                      const agId = e.target.value || null;
                      setSelectedAgentId(agId);
                      if (agId) {
                        const ag = agents.find((a) => a.id === agId);
                        if (ag?.defaultModelId) {
                          setSelectedModel(ag.defaultModelId);
                        }
                      }
                    }}
                    value={selectedAgentId || ""}
                  >
                    <option value="">Aucun (mAI Standard)</option>
                    {agents.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label
                    className="text-xs font-semibold text-muted-foreground"
                    htmlFor={`${baseId}-model`}
                  >
                    Modèle
                  </Label>
                  <div className="mt-1">
                    <ModelSelectorCompact
                      fallbackModels={FALLBACK_MODELS}
                      id={`${baseId}-model`}
                      modal
                      onModelChange={setSelectedModel}
                      placeholder="Modèle de langage"
                      selectedModelId={selectedModel}
                      source="chat"
                      variant="block"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === "quand" && (
            <ScheduleWhenStep
              applyNaturalWhen={applyNaturalWhen}
              availableTimezones={availableTimezones}
              baseId={baseId}
              dayOfMonth={dayOfMonth}
              fieldError={fieldErrors.scheduledAt}
              monthlyPolicy={monthlyPolicy}
              natural={natural}
              naturalWhen={naturalWhen}
              onChangeDayOfMonth={setDayOfMonth}
              onChangeMonthlyPolicy={setMonthlyPolicy}
              onChangeRecurrence={setRecurrence}
              onChangeScheduledAt={(value) => {
                setScheduledAt(value);
                setNaturalWhen("");
                if (fieldErrors.scheduledAt && value) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    scheduledAt: undefined,
                  }));
                }
              }}
              onChangeTimezone={setTimezone}
              onClearNaturalWhen={() => setNaturalWhen("")}
              recurrence={recurrence}
              recurrenceLabel={recurrenceLabel}
              scheduledAt={scheduledAt}
              scheduledAtRef={scheduledAtRef}
              setPresetHours={setPresetHours}
              timezone={timezone}
              upcoming={upcoming}
            />
          )}

          {step === "comment" && (
            <div className="space-y-4">
              <div>
                <span
                  className="text-xs font-semibold text-muted-foreground"
                  id={`${baseId}-destination-label`}
                >
                  Destination
                </span>
                <fieldset
                  aria-labelledby={`${baseId}-destination-label`}
                  className="m-0 mt-1 flex min-w-0 gap-2 border-0 p-0"
                >
                  <button
                    aria-pressed={createMode === "new_chat"}
                    className="chip min-h-11 flex-1 flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left normal-case"
                    data-active={createMode === "new_chat" ? "true" : undefined}
                    onClick={() => {
                      setCreateMode("new_chat");
                      setFieldErrors((prev) => ({
                        ...prev,
                        selectedChatId: undefined,
                      }));
                    }}
                    type="button"
                  >
                    <span className="text-xs font-semibold">
                      Nouvelle discussion
                    </span>
                    <span className="text-[11px] opacity-80">
                      Une discussion dédiée par exécution
                    </span>
                  </button>
                  <button
                    aria-pressed={createMode === "existing_chat"}
                    className="chip min-h-11 flex-1 flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left normal-case"
                    data-active={
                      createMode === "existing_chat" ? "true" : undefined
                    }
                    onClick={() => setCreateMode("existing_chat")}
                    type="button"
                  >
                    <span className="text-xs font-semibold">
                      Continuer un fil
                    </span>
                    <span className="text-[11px] opacity-80">
                      Les réponses s'ajoutent au fil choisi
                    </span>
                  </button>
                </fieldset>
                {createMode === "existing_chat" && (
                  <div className="mt-2">
                    <Label className="sr-only" htmlFor={`${baseId}-chat-id`}>
                      Discussion existante à continuer
                    </Label>
                    <select
                      aria-describedby={
                        fieldErrors.selectedChatId
                          ? `${baseId}-chat-id-error`
                          : undefined
                      }
                      aria-invalid={Boolean(fieldErrors.selectedChatId)}
                      className={cn(
                        "field-input text-sm",
                        fieldErrors.selectedChatId && "border-destructive"
                      )}
                      id={`${baseId}-chat-id`}
                      onChange={(e) => {
                        setSelectedChatId(e.target.value);
                        if (fieldErrors.selectedChatId && e.target.value) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            selectedChatId: undefined,
                          }));
                        }
                      }}
                      ref={chatSelectRef}
                      required
                      value={selectedChatId}
                    >
                      <option value="">
                        {availableChats
                          ? "Sélectionnez une discussion..."
                          : "Chargement des discussions..."}
                      </option>
                      {(availableChats || []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title || "Sans titre"}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.selectedChatId ? (
                      <p
                        className="mt-1 text-xs text-destructive"
                        id={`${baseId}-chat-id-error`}
                        role="alert"
                      >
                        {fieldErrors.selectedChatId}
                      </p>
                    ) : null}
                    {availableChats && availableChats.length === 0 && (
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                        <MessagesSquareIcon className="size-3" />
                        Aucune discussion existante. Créez-en une d'abord ou
                        choisissez « Nouvelle discussion ».
                      </p>
                    )}
                  </div>
                )}
              </div>

              <ScheduleToolsFilesAndInstructions
                baseId={baseId}
                cloudFileNames={cloudFileNames}
                cloudFileUrls={cloudFileUrls}
                customInstructions={customInstructions}
                onChangeCustomInstructions={setCustomInstructions}
                onChangeToolMode={setToolMode}
                onOpenCloudPicker={() => setIsCloudPickerOpen(true)}
                onRemoveCloudFile={(i, url) => {
                  setCloudFileUrls((prev) =>
                    prev.filter((_, idx) => idx !== i)
                  );
                  setCloudFileNames((prev) => {
                    const copy = { ...prev };
                    delete copy[url];
                    return copy;
                  });
                }}
                toolMode={toolMode}
              />
            </div>
          )}

          <ScheduleSummaryFooter
            agentName={agentName}
            goNext={goNext}
            goPrevious={goPrevious}
            hasInitialData={Boolean(initialData)}
            isSubmitting={isSubmitting}
            onClose={onClose}
            recurrenceLabel={recurrenceLabel}
            scheduledAt={scheduledAt}
            step={step}
            stepIndex={stepIndex}
            title={title}
          />
        </form>

        {/* Dialog cloud picker */}
        <CloudFilePickerDialog
          onOpenChange={setIsCloudPickerOpen}
          onSelectAttachments={(attachments) => {
            const toAdd = attachments.filter(
              (a) => !cloudFileUrls.includes(a.url)
            );
            const remaining = 10 - cloudFileUrls.length;
            const slice = toAdd.slice(0, remaining);
            if (slice.length > 0) {
              setCloudFileUrls((prev) => [...prev, ...slice.map((a) => a.url)]);
              setCloudFileNames((prev) => {
                const copy = { ...prev };
                for (const a of slice) {
                  copy[a.url] = a.name;
                }
                return copy;
              });
            }
          }}
          open={isCloudPickerOpen}
        />
      </DialogContent>
    </Dialog>
  );
}
