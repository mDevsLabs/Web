"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Position d'un message au sein d'un groupe consécutif du même auteur.
 * La queue courbée n'apparaît que sur `single` et `last`.
 */
export type MessageGroupPosition = "single" | "first" | "middle" | "last";

const DEFAULT_GROUP_WINDOW_MS = 5 * 60_000;

export type GroupableMessageLike = {
  authorKey: string;
  createdAt?: string | Date | number | null;
};

function toTimestampMs(
  value: string | Date | number | null | undefined
): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sameGroup(
  a: GroupableMessageLike | undefined,
  b: GroupableMessageLike | undefined,
  windowMs: number
): boolean {
  if (!a || !b) return false;
  if (a.authorKey !== b.authorKey) return false;
  const ta = toTimestampMs(a.createdAt);
  const tb = toTimestampMs(b.createdAt);
  if (ta === null || tb === null) return true;
  if (Math.abs(tb - ta) > windowMs) return false;
  const da = new Date(ta);
  const db = new Date(tb);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function computeMessageGroupPosition(
  items: readonly GroupableMessageLike[],
  index: number,
  windowMs = DEFAULT_GROUP_WINDOW_MS
): MessageGroupPosition {
  const current = items[index];
  if (!current) return "single";
  const joinsPrev = sameGroup(items[index - 1], current, windowMs);
  const joinsNext = sameGroup(current, items[index + 1], windowMs);
  if (joinsPrev && joinsNext) return "middle";
  if (joinsPrev) return "last";
  if (joinsNext) return "first";
  return "single";
}

export function shouldShowMessageTail(position: MessageGroupPosition): boolean {
  return position === "single" || position === "last";
}

/**
 * Formate un séparateur temporel centré (ex. « dimanche 17:00 », « lundi 20:33 »
 * ou « 12 janv. 09:15 » pour les dates plus anciennes).
 */
export function formatCenteredTimestamp(
  value: string | Date | number,
  nowMs = Date.now()
): string {
  const ms = toTimestampMs(value);
  if (ms === null) return "";
  const date = new Date(ms);
  const time = date.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const now = new Date(nowMs);
  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const dateStart = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.round((todayStart - dateStart) / 86_400_000);

  if (diffDays === 0) {
    return `Aujourd’hui ${time}`;
  }
  if (diffDays === 1) {
    return `Hier ${time}`;
  }
  if (diffDays > 1 && diffDays < 7) {
    const weekday = date.toLocaleDateString("fr-FR", { weekday: "long" });
    return `${weekday} ${time}`;
  }
  const dayLabel = date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${dayLabel} ${time}`;
}

export function shouldShowCenteredTimestamp(
  prev: string | Date | number | null | undefined,
  current: string | Date | number | null | undefined,
  gapMs = 60 * 60_000
): boolean {
  const tc = toTimestampMs(current);
  if (tc === null) return false;
  const tp = toTimestampMs(prev);
  if (tp === null) return true;
  if (Math.abs(tc - tp) >= gapMs) return true;
  const dp = new Date(tp);
  const dc = new Date(tc);
  return (
    dp.getFullYear() !== dc.getFullYear() ||
    dp.getMonth() !== dc.getMonth() ||
    dp.getDate() !== dc.getDate()
  );
}

/**
 * Queue courbée en alpha transparent : s'adapte à tout fond uni ou dégradé
 * sans artefact de découpe couleur de fond.
 */
export function MessageBubbleTail({
  className,
  color,
  direction,
}: {
  className?: string;
  color?: string;
  direction: "incoming" | "outgoing";
}) {
  return (
    <svg
      aria-hidden="true"
      className={cn(
        "msg-bubble-tail",
        direction === "incoming" ? "msg-bubble-tail-in" : "msg-bubble-tail-out",
        className
      )}
      fill="currentColor"
      style={color ? { color } : undefined}
      viewBox="0 0 20 20"
    >
      <path d="M0 0 H14 V10 C14 14.5 15.8 18.2 19.6 19.6 C14.5 20.1 10.6 18.8 8.2 16.2 C6.2 18.4 3.4 20 0 20 Z" />
    </svg>
  );
}

export function MessageBubble({
  children,
  className,
  direction,
  position = "single",
  showTail = true,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  direction: "incoming" | "outgoing";
  position?: MessageGroupPosition;
  showTail?: boolean;
}) {
  const renderTail = showTail && shouldShowMessageTail(position);
  return (
    <div
      className={cn(
        "msg-bubble px-3.5 py-2 text-[15px] leading-[1.38]",
        direction === "incoming"
          ? "msg-bubble-incoming"
          : "msg-bubble-outgoing",
        className
      )}
      data-direction={direction}
      data-group={position}
      {...rest}
    >
      <div className="relative z-[1] min-w-0">{children}</div>
      {renderTail ? <MessageBubbleTail direction={direction} /> : null}
    </div>
  );
}
