"use client";

import { CalendarPlusIcon, DownloadIcon } from "@mdevs/icons";
import { toast } from "sonner";

type CalendarOutput = {
  allDay?: boolean;
  attendees?: string[];
  description?: string | null;
  endDate?: string | null;
  error?: string;
  filename?: string;
  googleUrl?: string;
  ics?: string;
  location?: string | null;
  outlookUrl?: string;
  startDate?: string;
  timeZone?: string;
  timezoneNote?: string;
  title?: string;
};

function formatFr(
  iso?: string | null,
  timeZone?: string,
  allDay?: boolean
): string {
  if (!iso) {
    return "";
  }
  try {
    return new Date(iso).toLocaleString("fr-FR", {
      dateStyle: "full",
      ...(allDay ? {} : { timeStyle: "short" as const }),
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return iso;
  }
}

export function CalendarReminderCard({
  output,
  state,
}: {
  output?: CalendarOutput;
  state?: string;
}) {
  if (state !== "output-available") {
    return (
      <div className="flex w-fit items-center gap-2 rounded-xl border border-border/50 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <CalendarPlusIcon className="size-3.5 animate-pulse" />
        Préparation de l'événement…
      </div>
    );
  }

  if (output?.error) {
    return (
      <div className="w-[min(100%,450px)] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {output.error}
      </div>
    );
  }

  const downloadIcs = () => {
    if (!output?.ics) {
      return;
    }
    const blob = new Blob([output.ics], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = output.filename || "evenement.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("Fichier .ics téléchargé");
  };

  return (
    <div className="w-[min(100%,460px)] overflow-hidden rounded-xl border border-border/50 bg-card/60 shadow-xs">
      <div className="flex items-center gap-2 border-b border-border/40 bg-gradient-to-r from-success/10 to-transparent px-3 py-2.5">
        <span className="flex size-8 items-center justify-center rounded-lg bg-success/15 text-success">
          <CalendarPlusIcon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">
            {output?.title || "Événement"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {formatFr(output?.startDate, output?.timeZone, output?.allDay)}
            {output?.endDate
              ? ` → ${formatFr(output.endDate, output?.timeZone, output?.allDay)}`
              : ""}
            {output?.timeZone ? ` · ${output.timeZone}` : ""}
          </p>
        </div>
      </div>

      <div className="space-y-1.5 px-3 py-2.5 text-[11.5px]">
        {output?.timezoneNote ? (
          <p className="rounded-lg border border-warning/30 bg-warning/10 px-2 py-1 text-[11px] text-warning">
            {output.timezoneNote}
          </p>
        ) : null}
        {output?.location ? (
          <p>
            <span className="font-semibold text-muted-foreground">Lieu :</span>{" "}
            {output.location}
          </p>
        ) : null}
        {output?.description ? (
          <p className="line-clamp-3 text-muted-foreground">
            {output.description}
          </p>
        ) : null}
        {output?.attendees && output.attendees.length > 0 ? (
          <p>
            <span className="font-semibold text-muted-foreground">
              Participants :
            </span>{" "}
            {output.attendees.join(", ")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-border/40 px-3 py-2.5">
        <button
          className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-2.5 py-1.5 text-[11.5px] font-semibold text-background transition-opacity hover:opacity-85"
          onClick={downloadIcs}
          type="button"
        >
          <DownloadIcon className="size-3.5" />
          Télécharger .ics
        </button>
        {output?.googleUrl ? (
          <a
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/50 px-2.5 py-1.5 text-[11.5px] font-semibold hover:bg-muted"
            href={output.googleUrl}
            rel="noreferrer"
            target="_blank"
          >
            Google Calendar
          </a>
        ) : null}
        {output?.outlookUrl ? (
          <a
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/50 px-2.5 py-1.5 text-[11.5px] font-semibold hover:bg-muted"
            href={output.outlookUrl}
            rel="noreferrer"
            target="_blank"
          >
            Outlook
          </a>
        ) : null}
      </div>
    </div>
  );
}
