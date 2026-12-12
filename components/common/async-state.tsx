"use client";

import { AlertCircleIcon, Loader2Icon, RefreshCwIcon } from "@mdevs/icons";
import type { ComponentType, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Bandeau ou carte d'état asynchrone partagé (chargement, erreur avec reprise,
 * liste vide). Distingue explicitement une erreur réseau d'une liste vide pour
 * ne jamais afficher un faux état vide ni de fausses valeurs par défaut.
 */

export interface AsyncErrorBannerProps {
  className?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  title?: string;
}

export function AsyncErrorBanner({
  className,
  message = "Impossible de récupérer les données. Vérifiez votre connexion et réessayez.",
  onRetry,
  retryLabel = "Réessayer",
  title = "Erreur de chargement",
}: AsyncErrorBannerProps) {
  return (
    <div
      className={cn(
        "surface-muted flex flex-col gap-3 border-destructive/35 bg-destructive/5 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
      role="alert"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircleIcon
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-destructive"
        />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{message}</p>
        </div>
      </div>

      {onRetry ? (
        <Button
          className="min-h-11 shrink-0 gap-1.5 text-xs"
          onClick={onRetry}
          size="sm"
          type="button"
          variant="outline"
        >
          <RefreshCwIcon aria-hidden="true" className="size-3.5" />
          <span>{retryLabel}</span>
        </Button>
      ) : null}
    </div>
  );
}

export interface AsyncStateProps {
  children: ReactNode;
  className?: string;
  emptyAction?: ReactNode;
  emptyDescription?: string;
  emptyIcon?: ComponentType<{ className?: string }>;
  emptyTitle?: string;
  error?: unknown;
  errorMessage?: string;
  errorTitle?: string;
  isEmpty?: boolean;
  isLoading: boolean;
  loadingLabel?: string;
  onRetry?: () => void;
}

export function AsyncState({
  children,
  className,
  emptyAction,
  emptyDescription,
  emptyIcon: EmptyIcon,
  emptyTitle = "Aucun élément",
  error,
  errorMessage = "Une erreur réseau ou serveur est survenue lors du chargement.",
  errorTitle = "Chargement impossible",
  isEmpty = false,
  isLoading,
  loadingLabel = "Chargement en cours…",
  onRetry,
}: AsyncStateProps) {
  if (isLoading) {
    return (
      <div
        aria-busy="true"
        className={cn(
          "flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground",
          className
        )}
        role="status"
      >
        <Loader2Icon
          aria-hidden="true"
          className="size-7 animate-spin text-primary"
        />
        <span className="text-xs">{loadingLabel}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={cn(
          "surface-card flex flex-col items-center justify-center gap-3 border-destructive/35 bg-destructive/5 py-16 text-center",
          className
        )}
        role="alert"
      >
        <div className="flex size-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <AlertCircleIcon aria-hidden="true" className="size-5" />
        </div>
        <div className="max-w-sm">
          <h3 className="text-sm font-semibold text-foreground">
            {errorTitle}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">{errorMessage}</p>
        </div>
        {onRetry ? (
          <Button
            className="mt-1 min-h-11 gap-1.5 text-xs"
            onClick={onRetry}
            size="sm"
            type="button"
            variant="outline"
          >
            <RefreshCwIcon aria-hidden="true" className="size-3.5" />
            <span>Réessayer</span>
          </Button>
        ) : null}
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div
        className={cn(
          "surface-card flex flex-col items-center justify-center gap-3 border-dashed py-20 text-center",
          className
        )}
      >
        {EmptyIcon ? (
          <div className="flex size-12 items-center justify-center rounded-xl bg-muted/50 text-muted-foreground">
            <EmptyIcon aria-hidden="true" className="size-6" />
          </div>
        ) : null}
        <div className="max-w-sm">
          <h3 className="text-sm font-semibold text-foreground">
            {emptyTitle}
          </h3>
          {emptyDescription ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {emptyDescription}
            </p>
          ) : null}
        </div>
        {emptyAction}
      </div>
    );
  }

  return <>{children}</>;
}
