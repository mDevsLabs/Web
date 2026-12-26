"use client";

import {
  AlertTriangleIcon,
  ArrowUpRightIcon,
  CheckIcon,
  ClockIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  PuzzleIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  XIcon,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import Link from "next/link";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MayAvatar } from "@/components/may/may-avatar";
import { Button } from "@/components/ui/button";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import type { MayCardPart } from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

/**
 * Cartes structurées rendues comme messages May spéciaux dans le fil unique.
 * Design achromatique noir et blanc mAI 1.0.0 + 4 accents sémantiques uniquement.
 */

const CARD_MARKDOWN_COMPONENTS = {
  a: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
    <a
      className="max-w-full break-words font-medium text-info underline underline-offset-2 [overflow-wrap:anywhere] hover:opacity-80"
      href={href}
      rel="noopener noreferrer"
      target="_blank"
    >
      {children}
    </a>
  ),
  li: ({ children }: { children?: React.ReactNode }) => (
    <li className="break-words [overflow-wrap:anywhere]">{children}</li>
  ),
  p: ({ children }: { children?: React.ReactNode }) => (
    <p className="break-words [overflow-wrap:anywhere]">{children}</p>
  ),
};

export function MayStructuredCard({
  assistantName = "May",
  card,
  onApprovalDecision,
  onExportMay,
  onQuickPrompt,
}: {
  assistantName?: string;
  card: MayCardPart;
  onApprovalDecision?: (
    approvalId: string,
    decision: "approved" | "denied"
  ) => Promise<void>;
  onExportMay?: () => void;
  onQuickPrompt?: (text: string) => void;
}) {
  const [busyApproval, setBusyApproval] = useState<
    "approved" | "denied" | null
  >(null);

  if (card.cardKind === "briefing") {
    return (
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="surface-card min-w-0 max-w-full space-y-4 overflow-hidden transition-shadow duration-200 hover:shadow-md"
        initial={{ opacity: 0, y: 6 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <MayAvatar
              alt=""
              className="size-7"
              mood="idee"
              variant="message"
            />
            <h3 className="truncate text-sm font-semibold text-foreground">
              Briefing du {card.dateLabel}
            </h3>
          </div>
          <span className="shrink-0 rounded-full border border-border/50 bg-muted/30 px-2 py-0.5 text-[11px] text-muted-foreground">
            Préparé par {assistantName}
          </span>
        </div>

        {card.summary ? (
          <div className="prose prose-sm dark:prose-invert max-w-none break-words text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
            <ReactMarkdown
              components={CARD_MARKDOWN_COMPONENTS}
              remarkPlugins={[remarkGfm]}
            >
              {card.summary}
            </ReactMarkdown>
          </div>
        ) : null}

        {card.topics.length > 0 ? (
          <div className="min-w-0 space-y-2.5">
            {card.topics.map((topic) => (
              <div
                className="min-w-0 overflow-hidden rounded-xl border border-border/50 bg-muted/20 p-3 transition-colors hover:border-border/80 hover:bg-muted/30"
                key={topic.topic}
              >
                <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {topic.topic}
                </h4>
                <ul className="space-y-2">
                  {topic.items.map((item) => (
                    <li
                      className="min-w-0 break-words text-sm [overflow-wrap:anywhere]"
                      key={`${topic.topic}-${item.title}`}
                    >
                      <div className="font-medium text-foreground">
                        <ReactMarkdown
                          components={CARD_MARKDOWN_COMPONENTS}
                          remarkPlugins={[remarkGfm]}
                        >
                          {item.title}
                        </ReactMarkdown>
                      </div>
                      <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground [&_p]:m-0">
                        <ReactMarkdown
                          components={CARD_MARKDOWN_COMPONENTS}
                          remarkPlugins={[remarkGfm]}
                        >
                          {item.summary}
                        </ReactMarkdown>
                      </div>
                      {item.sourceUrl ? (
                        <a
                          className="group/src mt-1 inline-flex max-w-full min-w-0 items-center gap-1 overflow-hidden text-[11px] font-medium text-info hover:underline"
                          href={item.sourceUrl}
                          rel="noopener noreferrer"
                          target="_blank"
                          title={item.sourceTitle || item.sourceUrl}
                        >
                          <span className="truncate">
                            {item.sourceTitle || item.sourceUrl}
                          </span>
                          <ExternalLinkIcon className="size-3 shrink-0 transition-transform group-hover/src:translate-x-0.5 group-hover/src:-translate-y-0.5" />
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}

        {card.pluginHighlights.length > 0 ? (
          <div className="min-w-0 overflow-hidden rounded-xl border border-border/60 bg-background/80 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <PuzzleIcon className="size-3.5 shrink-0" />
              <span>Revue de vos plugins</span>
            </div>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              {card.pluginHighlights.map((finding) => (
                <li
                  className="flex min-w-0 items-start justify-between gap-2"
                  key={finding.id}
                >
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                    <strong className="text-foreground">
                      {finding.pluginName}
                    </strong>{" "}
                    — {finding.detail}
                  </span>
                  {finding.severity === "urgent" ? (
                    <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                      Urgent
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {card.sources.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {card.sources.slice(0, 8).map((src) => (
              <a
                className="group/link inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/30 px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-border hover:bg-muted/50 hover:text-foreground"
                href={src.url}
                key={src.url}
                rel="noopener noreferrer"
                target="_blank"
              >
                <span className="max-w-[180px] truncate">{src.title}</span>
                <ArrowUpRightIcon className="size-3 shrink-0 transition-transform group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
              </a>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          {onQuickPrompt ? (
            <>
              <Button
                className="transition-transform active:scale-95"
                onClick={() =>
                  onQuickPrompt(
                    "Approfondis le premier sujet de mon briefing du jour."
                  )
                }
                size="sm"
                type="button"
                variant="outline"
              >
                Approfondir
              </Button>
              {card.pluginHighlights.length > 0 ? (
                <Button
                  className="transition-transform active:scale-95"
                  onClick={() =>
                    onQuickPrompt(
                      "Montre-moi le détail de la revue de mes plugins."
                    )
                  }
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Voir les plugins
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </motion.div>
    );
  }

  if (card.cardKind === "catchup") {
    return (
      <div className="surface-card min-w-0 max-w-full space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <MayAvatar
              alt=""
              className="size-6"
              mood="idee"
              variant="message"
            />
            <h3 className="truncate text-sm font-semibold text-foreground">
              Rattrapage du {card.periodStart} au {card.periodEnd}
            </h3>
          </div>
          <span className="shrink-0 rounded-full bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info">
            Résumé d&apos;absence
          </span>
        </div>
        <div className="prose prose-sm dark:prose-invert max-w-none break-words text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
          <ReactMarkdown
            components={CARD_MARKDOWN_COMPONENTS}
            remarkPlugins={[remarkGfm]}
          >
            {card.summary}
          </ReactMarkdown>
        </div>
        {card.topics.map((topic) => (
          <div
            className="min-w-0 overflow-hidden rounded-xl border border-border/50 bg-muted/20 p-3"
            key={topic.topic}
          >
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {topic.topic}
            </h4>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              {topic.items.map((item) => (
                <li
                  className="min-w-0 break-words [overflow-wrap:anywhere]"
                  key={item.title}
                >
                  <strong className="text-foreground">{item.title}</strong> —{" "}
                  <span className="[&_p]:inline">
                    <ReactMarkdown
                      components={CARD_MARKDOWN_COMPONENTS}
                      remarkPlugins={[remarkGfm]}
                    >
                      {item.summary}
                    </ReactMarkdown>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {card.sources.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {card.sources.slice(0, 8).map((src) => (
              <a
                className="inline-flex items-center gap-1 rounded-full border border-border/60 px-2.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                href={src.url}
                key={src.url}
                rel="noopener noreferrer"
                target="_blank"
              >
                <span className="max-w-[180px] truncate">{src.title}</span>
                <ArrowUpRightIcon className="size-3 shrink-0" />
              </a>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  if (card.cardKind === "plugin_review") {
    return (
      <div className="surface-card min-w-0 max-w-full space-y-3 overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <MayAvatar
              alt=""
              className="size-6"
              mood="idee"
              variant="message"
            />
            <h3 className="truncate text-sm font-semibold text-foreground">
              Revue de vos plugins
            </h3>
          </div>
          <Link
            className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            href="/settings?tab=may"
          >
            Historique
          </Link>
        </div>
        <p className="text-sm text-foreground/90">{card.summary}</p>
        <div className="space-y-2">
          {card.findings.map((finding) => (
            <div
              className={cn(
                "rounded-xl border p-3 text-xs",
                finding.severity === "urgent"
                  ? "border-destructive/40 bg-destructive/5"
                  : finding.severity === "warning"
                    ? "border-warning/40 bg-warning/5"
                    : "border-border/50 bg-muted/20"
              )}
              key={finding.id}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {finding.pluginName}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-medium",
                    finding.severity === "urgent"
                      ? "bg-destructive/15 text-destructive"
                      : finding.severity === "warning"
                        ? "bg-warning/15 text-warning"
                        : "bg-info/15 text-info"
                  )}
                >
                  {finding.findingType === "security"
                    ? "Sécurité"
                    : finding.findingType === "permission_expanded"
                      ? "Permissions élargies"
                      : finding.findingType === "update"
                        ? "Mise à jour"
                        : finding.findingType === "broken"
                          ? "En erreur"
                          : finding.findingType === "unused"
                            ? "Inutilisé"
                            : "Découverte"}
                </span>
              </div>
              <p className="mt-1 text-muted-foreground">{finding.detail}</p>
              {finding.proposedAction && onQuickPrompt ? (
                <div className="mt-2">
                  <Button
                    onClick={() =>
                      onQuickPrompt(
                        `${finding.proposedAction?.label} pour le plugin ${finding.pluginName}.`
                      )
                    }
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {finding.proposedAction.label}
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (card.cardKind === "task_result") {
    const failed = card.status === "failed";
    return (
      <div className="surface-card min-w-0 max-w-full space-y-2.5 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {!failed && card.status !== "cancelled" ? (
              <MayAvatar
                alt=""
                className="size-6"
                mood="contente"
                variant="message"
              />
            ) : null}
            <h3 className="truncate text-sm font-semibold text-foreground">
              {card.taskLabel}
            </h3>
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-medium",
              failed
                ? "bg-destructive/10 text-destructive"
                : card.status === "cancelled"
                  ? "bg-muted text-muted-foreground"
                  : "bg-success/10 text-success"
            )}
          >
            {failed
              ? "Échec"
              : card.status === "cancelled"
                ? "Annulée"
                : "Terminée"}
          </span>
        </div>
        <p className="text-sm leading-relaxed text-foreground/90">
          {card.summary}
        </p>
        {card.errorMessage ? (
          <p className="text-xs text-destructive">{card.errorMessage}</p>
        ) : null}
        {card.files && card.files.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {card.files.map((file) => (
              <a
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-xs text-foreground hover:bg-muted/60"
                href={file.url}
                key={file.url}
                rel="noopener noreferrer"
                target="_blank"
              >
                <FileTextIcon className="size-3.5" />
                <span>{file.name}</span>
              </a>
            ))}
          </div>
        ) : null}
        {card.links && card.links.length > 0 ? (
          <div className="flex min-w-0 flex-wrap gap-2">
            {card.links.map((link) => (
              <a
                className="inline-flex max-w-full min-w-0 items-center gap-1 overflow-hidden text-xs text-info hover:underline"
                href={link.url}
                key={link.url}
                rel="noopener noreferrer"
                target="_blank"
                title={link.title}
              >
                <span className="truncate">{link.title}</span>
                <ExternalLinkIcon className="size-3 shrink-0" />
              </a>
            ))}
          </div>
        ) : null}
        {failed && card.retryPrompt && onQuickPrompt ? (
          <Button
            onClick={() => onQuickPrompt(card.retryPrompt!)}
            size="sm"
            type="button"
            variant="outline"
          >
            <RefreshCwIcon className="mr-1.5 size-3.5" />
            Réessayer
          </Button>
        ) : null}
      </div>
    );
  }

  if (card.cardKind === "approval") {
    const isPending = card.status === "pending";
    const handleDecide = async (decision: "approved" | "denied") => {
      if (!onApprovalDecision) return;
      setBusyApproval(decision);
      try {
        await onApprovalDecision(card.approvalId, decision);
      } finally {
        setBusyApproval(null);
      }
    };

    return (
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          "surface-card space-y-3 transition-colors duration-200",
          isPending && "border-warning/50 shadow-sm",
          card.status === "approved" && "border-success/35",
          card.status === "denied" && "border-destructive/35"
        )}
        data-approval-id={card.approvalId}
        initial={{ opacity: 0, y: 6 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {card.status === "approved" ? (
              <MayAvatar
                alt=""
                className="size-6"
                mood="contente"
                variant="message"
              />
            ) : (
              <ShieldAlertIcon className="size-4 shrink-0 text-warning" />
            )}
            <h3 className="break-words text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
              Approbation requise — {card.title}
            </h3>
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors",
              card.status === "approved"
                ? "bg-success/10 text-success"
                : card.status === "denied"
                  ? "bg-destructive/10 text-destructive"
                  : card.status === "expired"
                    ? "bg-muted text-muted-foreground"
                    : "bg-warning/15 text-warning"
            )}
          >
            {isPending ? (
              <span className="inline-block size-1.5 animate-pulse rounded-full bg-warning" />
            ) : null}
            {card.status === "approved"
              ? "Approuvée"
              : card.status === "denied"
                ? "Refusée"
                : card.status === "expired"
                  ? "Expirée"
                  : "En attente"}
          </span>
        </div>

        <dl className="space-y-1.5 rounded-xl bg-muted/30 p-3 text-xs">
          <div>
            <dt className="font-medium text-foreground">Effet exact</dt>
            <dd className="text-muted-foreground">{card.effectDescription}</dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">Données concernées</dt>
            <dd className="text-muted-foreground">{card.dataSummary}</dd>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ClockIcon className="size-3" />
            <span>
              Expire le{" "}
              {new Date(card.expiresAt).toLocaleString("fr-FR", {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </span>
          </div>
        </dl>

        {isPending && onApprovalDecision ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={busyApproval !== null}
              onClick={() => void handleDecide("approved")}
              size="sm"
              type="button"
            >
              <CheckIcon className="mr-1.5 size-3.5" />
              {busyApproval === "approved" ? "Validation…" : "Approuver"}
            </Button>
            <Button
              disabled={busyApproval !== null}
              onClick={() => void handleDecide("denied")}
              size="sm"
              type="button"
              variant="outline"
            >
              <XIcon className="mr-1.5 size-3.5" />
              {busyApproval === "denied" ? "Refus…" : "Refuser"}
            </Button>
          </div>
        ) : null}

        <p className="text-[11px] text-muted-foreground">
          Une réaction emoji sur cette carte ne vaut jamais approbation.
        </p>
      </motion.div>
    );
  }

  if (card.cardKind === "urgent_alert") {
    return (
      <div className="surface-card space-y-2.5 border-destructive/40 bg-destructive/5">
        <div className="flex items-center gap-2 text-destructive">
          <AlertTriangleIcon className="size-4 shrink-0" />
          <h3 className="text-sm font-semibold">{card.title}</h3>
        </div>
        <p className="text-sm text-foreground/90">{card.reason}</p>
        <p className="text-xs text-muted-foreground">{card.recommendation}</p>
        {card.actionHref ? (
          <Button asChild size="sm" variant="outline">
            <Link href={card.actionHref}>
              {card.actionLabel || "Voir le détail"}
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  if (card.cardKind === "quota_exhausted") {
    return (
      <div className="surface-card space-y-2.5 border-warning/40 bg-warning/5">
        <div className="flex items-center gap-2 text-warning">
          <AlertTriangleIcon className="size-4 shrink-0" />
          <h3 className="text-sm font-semibold">Quota hebdomadaire atteint</h3>
        </div>
        <p className="text-sm text-foreground/90">{card.summary}</p>
        {card.resetAt ? (
          <p className="text-xs text-muted-foreground">
            Renouvellement prévu le{" "}
            {new Date(card.resetAt).toLocaleString("fr-FR", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
            .
          </p>
        ) : null}
        <Button asChild size="sm" variant="outline">
          <Link href="/settings?tab=may">Voir le quota {assistantName}</Link>
        </Button>
      </div>
    );
  }

  // card.cardKind === "frozen"
  return (
    <div className="surface-card space-y-3 border-border">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          {assistantName} est actuellement gelée
        </h3>
        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
          {card.graceDaysRemaining} j restants
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{card.summary}</p>
      <div className="flex flex-wrap gap-2">
        {onExportMay ? (
          <Button
            onClick={onExportMay}
            size="sm"
            type="button"
            variant="outline"
          >
            <DownloadIcon className="mr-1.5 size-3.5" />
            Exporter mes données {assistantName}
          </Button>
        ) : null}
        <Button asChild size="sm">
          <Link href={MAI_UPGRADE_URL}>Réactiver avec un forfait payant</Link>
        </Button>
      </div>
    </div>
  );
}
