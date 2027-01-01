"use client";

import { ClockIcon, RepeatIcon } from "@mdevs/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  combineLocalDateAndHour,
  FULL_HOUR_OPTIONS,
  splitLocalDateAndHour,
} from "@/lib/planning/hourly-policy";
import { formatInZone } from "@/lib/planning/recurrence";
import { cn } from "@/lib/utils";

/**
 * Étape « Quand » de la création/édition d'une planification : langage naturel,
 * raccourcis horaires, date et heure pleine (:00), récurrence calendaire,
 * fuseau et aperçu des dix prochaines exécutions.
 */
export function ScheduleWhenStep({
  applyNaturalWhen,
  availableTimezones,
  baseId,
  dayOfMonth,
  fieldError,
  monthlyPolicy,
  natural,
  naturalWhen,
  onChangeDayOfMonth,
  onChangeMonthlyPolicy,
  onChangeRecurrence,
  onChangeScheduledAt,
  onChangeTimezone,
  onClearNaturalWhen,
  recurrence,
  recurrenceLabel,
  scheduledAt,
  scheduledAtRef,
  setPresetHours,
  timezone,
  upcoming,
}: {
  applyNaturalWhen: (value: string) => void;
  availableTimezones: string[];
  baseId: string;
  dayOfMonth: number;
  fieldError?: string;
  monthlyPolicy: "clamp" | "report" | "skip";
  natural: { label: string } | null;
  naturalWhen: string;
  onChangeDayOfMonth: (value: number) => void;
  onChangeMonthlyPolicy: (value: "clamp" | "report" | "skip") => void;
  onChangeRecurrence: (
    value: "none" | "hourly" | "daily" | "weekly" | "monthly"
  ) => void;
  onChangeScheduledAt: (value: string) => void;
  onChangeTimezone: (value: string) => void;
  onClearNaturalWhen: () => void;
  recurrence: "none" | "hourly" | "daily" | "weekly" | "monthly";
  recurrenceLabel: string;
  scheduledAt: string;
  scheduledAtRef: React.RefObject<HTMLInputElement | null>;
  setPresetHours: (hoursFromNow: number, fixedHour?: number) => void;
  timezone: string;
  upcoming: Date[];
}) {
  return (
    <div className="space-y-4">
      <div>
        <Label
          className="text-xs font-semibold text-muted-foreground"
          htmlFor={`${baseId}-natural`}
        >
          En une phrase
        </Label>
        <div className="mt-1 flex items-center gap-2">
          <Input
            className="font-mono text-sm"
            id={`${baseId}-natural`}
            onChange={(e) => applyNaturalWhen(e.target.value)}
            placeholder="demain 9h · dans 2 heures · lundi prochain 8h"
            value={naturalWhen}
          />
          <span
            className={cn(
              "shrink-0 text-[11px]",
              natural ? "text-success" : "text-muted-foreground"
            )}
          >
            {natural ? natural.label : "—"}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {[
            { hours: 1, label: "Prochaine heure" },
            { fixedHour: 19, hours: 1, label: "Ce soir 19h" },
            { fixedHour: 8, hours: 18, label: "Demain 8h" },
            { fixedHour: 9, hours: 72, label: "Dans 3 jours 9h" },
          ].map((preset) => (
            <button
              className="chip min-h-11"
              key={preset.label}
              onClick={() => setPresetHours(preset.hours, preset.fixedHour)}
              type="button"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <Label
          className="text-xs font-semibold text-muted-foreground"
          htmlFor={`${baseId}-scheduled-at`}
        >
          Date &amp; heure pleine d&apos;exécution (:00)
        </Label>
        {(() => {
          const { date: datePart, hour: hourPart } =
            splitLocalDateAndHour(scheduledAt);
          return (
            <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                aria-describedby={
                  fieldError ? `${baseId}-scheduled-at-error` : undefined
                }
                aria-invalid={Boolean(fieldError)}
                className={cn(
                  "font-mono text-sm",
                  fieldError && "border-destructive"
                )}
                id={`${baseId}-scheduled-at`}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  onChangeScheduledAt(
                    nextDate ? combineLocalDateAndHour(nextDate, hourPart) : ""
                  );
                }}
                ref={scheduledAtRef}
                required
                type="date"
                value={datePart}
              />
              <select
                aria-label="Heure pleine d'exécution"
                className="field-input h-9 font-mono text-sm"
                id={`${baseId}-scheduled-hour`}
                onChange={(e) => {
                  const nextHour = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(nextHour)) {
                    onChangeScheduledAt(
                      combineLocalDateAndHour(datePart, nextHour)
                    );
                    onClearNaturalWhen();
                  }
                }}
                value={hourPart}
              >
                {FULL_HOUR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        })()}
        <p className="mt-1 text-[11px] text-muted-foreground">
          Exécution alignée sur le déclenchement horaire (:00, sans
          configuration en minutes).
        </p>
        {fieldError ? (
          <p
            className="mt-1 text-xs text-destructive"
            id={`${baseId}-scheduled-at-error`}
            role="alert"
          >
            {fieldError}
          </p>
        ) : null}
      </div>

      <div>
        <span
          className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"
          id={`${baseId}-recurrence-label`}
        >
          <RepeatIcon className="size-3.5" />
          Répétition
        </span>
        <fieldset
          aria-labelledby={`${baseId}-recurrence-label`}
          className="m-0 mt-1 grid min-w-0 grid-cols-2 gap-1.5 border-0 p-0 sm:grid-cols-5"
        >
          {(
            [
              { id: "none", label: "Une fois" },
              { id: "hourly", label: "Horaire" },
              { id: "daily", label: "Quotidien" },
              { id: "weekly", label: "Hebdo" },
              { id: "monthly", label: "Mensuel" },
            ] as const
          ).map((r) => (
            <button
              aria-pressed={recurrence === r.id}
              className="chip min-h-11 justify-center py-1.5"
              data-active={recurrence === r.id ? "true" : undefined}
              key={r.id}
              onClick={() => onChangeRecurrence(r.id)}
              type="button"
            >
              {r.label}
            </button>
          ))}
        </fieldset>
        {recurrence !== "none" && (
          <>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Réexécution automatique {recurrenceLabel}
              {recurrence === "hourly"
                ? " (alignée sur le tick horaire)"
                : ", à la même heure"}{" "}
              : une notification vous prévient à chaque fois.
            </p>

            {/* Fuseau IANA explicite + réglages mensuels */}
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <Label
                  className="text-xs font-semibold text-muted-foreground"
                  htmlFor={`${baseId}-timezone`}
                >
                  Fuseau horaire
                </Label>
                <select
                  className="field-input mt-1 text-sm"
                  id={`${baseId}-timezone`}
                  onChange={(e) => onChangeTimezone(e.target.value)}
                  value={timezone}
                >
                  {availableTimezones.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              {recurrence === "monthly" && (
                <div>
                  <Label
                    className="text-xs font-semibold text-muted-foreground"
                    htmlFor={`${baseId}-day-of-month`}
                  >
                    Jour du mois (1–31)
                  </Label>
                  <Input
                    className="mt-1"
                    id={`${baseId}-day-of-month`}
                    max={31}
                    min={1}
                    onChange={(e) => {
                      const v = Number.parseInt(e.target.value, 10);
                      if (!Number.isNaN(v)) {
                        onChangeDayOfMonth(Math.min(31, Math.max(1, v)));
                      }
                    }}
                    type="number"
                    value={dayOfMonth}
                  />
                </div>
              )}
            </div>
            {recurrence === "monthly" && (
              <div className="mt-2">
                <span
                  className="text-xs font-semibold text-muted-foreground"
                  id={`${baseId}-monthly-policy-label`}
                >
                  Si le jour n'existe pas (ex. 31 en février)
                </span>
                <fieldset
                  aria-labelledby={`${baseId}-monthly-policy-label`}
                  className="m-0 mt-1 grid min-w-0 grid-cols-3 gap-1.5 border-0 p-0"
                >
                  {(
                    [
                      {
                        hint: "31 janv. → 28 févr.",
                        id: "clamp",
                        label: "Dernier jour",
                      },
                      {
                        hint: "pas d'exécution en février",
                        id: "skip",
                        label: "Sauter",
                      },
                      {
                        hint: "31 janv. → 3 mars",
                        id: "report",
                        label: "Reporter",
                      },
                    ] as const
                  ).map((p) => (
                    <button
                      aria-pressed={monthlyPolicy === p.id}
                      className="chip min-h-11 flex-col items-center gap-0.5 py-1.5 text-center"
                      data-active={monthlyPolicy === p.id ? "true" : undefined}
                      key={p.id}
                      onClick={() => onChangeMonthlyPolicy(p.id)}
                      type="button"
                    >
                      <span>{p.label}</span>
                      <span className="text-[10px] opacity-75">{p.hint}</span>
                    </button>
                  ))}
                </fieldset>
              </div>
            )}

            {/* Aperçu des dix prochaines exécutions */}
            {upcoming.length > 0 && (
              <div className="surface-muted mt-3">
                <div className="flex items-center gap-1.5">
                  <ClockIcon className="size-3.5 text-muted-foreground" />
                  <span className="text-xs font-semibold text-foreground">
                    Dix prochaines exécutions
                  </span>
                </div>
                <ol className="mt-2 space-y-1">
                  {upcoming.map((at, i) => (
                    <li
                      className="flex items-baseline justify-between gap-2 text-[11px]"
                      key={at.toISOString()}
                    >
                      <span className="w-6 shrink-0 text-muted-foreground">
                        #{i + 1}
                      </span>
                      <span className="font-mono text-foreground">
                        {formatInZone(timezone, at)}
                      </span>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {at.toISOString().slice(0, 16).replace("T", " ")} UTC
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="mt-1.5 text-[10px] text-muted-foreground">
                  Heures affichées dans le fuseau {timezone}, avec la conversion
                  UTC correspondante.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
