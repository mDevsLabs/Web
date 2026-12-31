"use client";

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  LockIcon,
  LockOpenIcon,
  RefreshCwIcon,
  SparklesIcon,
} from "@mdevs/icons";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";

const REDIRECT_GUARD_KEY = "mai.maintenance.lastRedirectAt";
const REDIRECT_COOLDOWN_MS = 10_000;
const BYPASS_STORAGE_KEY = "mai.maintenance.bypass";

type StoredMaintenanceBypass = {
  endAt: string;
  maintenanceId: string;
  validatedAt: string;
};

function readStoredMaintenanceBypass(): StoredMaintenanceBypass | null {
  try {
    const raw = window.localStorage.getItem(BYPASS_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredMaintenanceBypass> | null;
    if (
      !parsed ||
      typeof parsed.maintenanceId !== "string" ||
      !parsed.maintenanceId ||
      typeof parsed.endAt !== "string" ||
      typeof parsed.validatedAt !== "string"
    ) {
      window.localStorage.removeItem(BYPASS_STORAGE_KEY);
      return null;
    }
    const endMs = Date.parse(parsed.endAt);
    if (Number.isNaN(endMs) || endMs <= Date.now()) {
      window.localStorage.removeItem(BYPASS_STORAGE_KEY);
      return null;
    }
    return {
      endAt: parsed.endAt,
      maintenanceId: parsed.maintenanceId,
      validatedAt: parsed.validatedAt,
    };
  } catch {
    return null;
  }
}

function saveStoredMaintenanceBypass(record: StoredMaintenanceBypass): void {
  try {
    window.localStorage.setItem(BYPASS_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // localStorage indisponible (navigation privée stricte) : le cookie HttpOnly suffit.
  }
}

function clearStoredMaintenanceBypass(): void {
  try {
    window.localStorage.removeItem(BYPASS_STORAGE_KEY);
  } catch {
    // Ignorer si localStorage est indisponible.
  }
}

interface MaintenancePanelProps {
  initialMaintenance: {
    description: string;
    durationMinutes?: number;
    endAt: string;
    externalStatus?: string;
    id: string;
    name: string;
    phase?: "scheduled" | "in_progress" | "completed" | "cancelled";
    source?: "instatus" | "database";
    startAt: string;
    statusUrl?: string;
  } | null;
}

interface TimeRemaining {
  days: number;
  hours: number;
  isExpired: boolean;
  minutes: number;
  seconds: number;
}

function calculateTimeRemaining(endIso: string): TimeRemaining {
  const target = new Date(endIso).getTime();
  const diff = target - Date.now();

  if (diff <= 0 || Number.isNaN(diff)) {
    return { days: 0, hours: 0, isExpired: true, minutes: 0, seconds: 0 };
  }

  const seconds = Math.floor((diff / 1000) % 60);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  return { days, hours, isExpired: false, minutes, seconds };
}

function formatDateFr(isoDate: string): string {
  try {
    const d = new Date(isoDate);
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "full",
      timeStyle: "short",
    }).format(d);
  } catch {
    return isoDate;
  }
}

export function MaintenancePanel({
  initialMaintenance,
}: MaintenancePanelProps) {
  const [maintenance, setMaintenance] = useState(initialMaintenance);
  const [timeLeft, setTimeLeft] = useState<TimeRemaining>(() =>
    initialMaintenance?.endAt
      ? calculateTimeRemaining(initialMaintenance.endAt)
      : { days: 0, hours: 0, isExpired: true, minutes: 0, seconds: 0 }
  );
  const [isRefreshing, startTransition] = useTransition();
  const [accessCode, setAccessCode] = useState("");
  const [isSubmittingCode, setIsSubmittingCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeSuccess, setCodeSuccess] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const autoCheckedKeyRef = useRef<string | null>(null);

  // Si une validation locale existe déjà pour cette maintenance, vérifie
  // immédiatement le cookie auprès du serveur et redirige vers le site normal.
  useEffect(() => {
    const stored = readStoredMaintenanceBypass();
    if (!stored) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/maintenance/bypass", {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (cancelled || !res.ok) {
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          bypassed?: boolean;
          endAt?: string;
          maintenanceId?: string;
          redirectUrl?: string;
        };
        if (cancelled) {
          return;
        }
        if (data.bypassed) {
          if (data.maintenanceId && data.endAt) {
            saveStoredMaintenanceBypass({
              endAt: data.endAt,
              maintenanceId: data.maintenanceId,
              validatedAt: stored.validatedAt,
            });
          }
          window.location.replace(data.redirectUrl || "/");
          return;
        }
        clearStoredMaintenanceBypass();
      } catch {
        // Erreur réseau transitoire : laisser le formulaire accessible.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Mise à jour continue du compte à rebours chaque seconde
  useEffect(() => {
    if (!maintenance?.endAt) {
      return;
    }

    const timer = setInterval(() => {
      setTimeLeft(calculateTimeRemaining(maintenance.endAt));
    }, 1000);

    return () => clearInterval(timer);
  }, [maintenance?.endAt]);

  const tryRedirectHome = useCallback(() => {
    try {
      const lastRaw = window.sessionStorage.getItem(REDIRECT_GUARD_KEY);
      const lastAt = lastRaw ? Number(lastRaw) : 0;
      const now = Date.now();
      // Empêche tout ping-pong infini si deux instances serverless divergent
      // brièvement juste après la fin ou l'arrêt d'une maintenance.
      if (Number.isFinite(lastAt) && now - lastAt < REDIRECT_COOLDOWN_MS) {
        setSyncNotice(
          "La maintenance est en cours de finalisation. Patientez quelques secondes puis réessayez."
        );
        return;
      }
      window.sessionStorage.setItem(REDIRECT_GUARD_KEY, String(now));
    } catch {
      // sessionStorage indisponible (navigation privée stricte) : redirection simple.
    }
    window.location.href = "/";
  }, []);

  const refreshStatus = useCallback(() => {
    startTransition(async () => {
      try {
        const res = await fetch("/api/maintenance/status", {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          if (!data.isUnderMaintenance) {
            tryRedirectHome();
            return;
          }
          setSyncNotice(null);
          if (data.currentMaintenance) {
            setMaintenance(data.currentMaintenance);
            setTimeLeft(calculateTimeRemaining(data.currentMaintenance.endAt));
          }
        } else {
          setSyncNotice(
            "Impossible de vérifier l'état du serveur pour le moment. Réessayez dans quelques secondes."
          );
        }
      } catch {
        setSyncNotice(
          "Erreur réseau lors de la vérification. Réessayez dans quelques secondes."
        );
      }
    });
  }, [tryRedirectHome]);

  // À expiration du compte à rebours, vérifie automatiquement une seule fois
  // si la maintenance est terminée (évite toute boucle d'appels).
  useEffect(() => {
    if (!maintenance?.id || !maintenance.endAt || !timeLeft.isExpired) {
      return;
    }
    const key = `${maintenance.id}:${maintenance.endAt}`;
    if (autoCheckedKeyRef.current === key) {
      return;
    }
    autoCheckedKeyRef.current = key;
    refreshStatus();
  }, [maintenance?.endAt, maintenance?.id, refreshStatus, timeLeft.isExpired]);

  const handleRefresh = () => {
    setSyncNotice(null);
    try {
      window.sessionStorage.removeItem(REDIRECT_GUARD_KEY);
    } catch {
      // Ignorer si sessionStorage est indisponible.
    }
    refreshStatus();
  };

  const handleBypassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = accessCode.trim();
    if (!clean) {
      setCodeError("Veuillez saisir un code d'accès.");
      return;
    }

    setIsSubmittingCode(true);
    setCodeError(null);
    setCodeSuccess(null);

    try {
      const res = await fetch("/api/maintenance/bypass", {
        body: JSON.stringify({ code: clean }),
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        const bypassEndAt =
          typeof data.bypass?.endAt === "string"
            ? data.bypass.endAt
            : maintenance?.endAt;
        const bypassId =
          typeof data.bypass?.maintenanceId === "string"
            ? data.bypass.maintenanceId
            : maintenance?.id;
        if (bypassEndAt && bypassId) {
          saveStoredMaintenanceBypass({
            endAt: bypassEndAt,
            maintenanceId: bypassId,
            validatedAt:
              typeof data.bypass?.validatedAt === "string"
                ? data.bypass.validatedAt
                : new Date().toISOString(),
          });
        }
        setCodeSuccess(data.message || "Accès déverrouillé avec succès !");
        setTimeout(() => {
          window.location.replace(data.redirectUrl || "/");
        }, 400);
      } else {
        setCodeError(
          data.error || "Code d'accès invalide pour cette maintenance."
        );
      }
    } catch {
      setCodeError("Erreur de communication avec le serveur.");
    } finally {
      setIsSubmittingCode(false);
    }
  };

  const padZero = (n: number) => n.toString().padStart(2, "0");

  const title = maintenance?.name || "Maintenance et mise à niveau du système";
  const description =
    maintenance?.description ||
    "Le service fait actuellement l'objet d'une maintenance planifiée afin d'améliorer la fiabilité, la sécurité et les performances de vos services mAI.";
  const endFormatted = maintenance?.endAt
    ? formatDateFr(maintenance.endAt)
    : "Prochainement";
  const startFormatted = maintenance?.startAt
    ? formatDateFr(maintenance.startAt)
    : null;

  return (
    <main className="relative flex min-h-dvh w-full flex-col items-center justify-center p-4 sm:p-6 md:p-10 bg-background text-foreground overflow-hidden selection:bg-warning/20">
      {/* Halo d'ambiance d'arrière-plan */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 size-96 rounded-full bg-warning/10 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-2xl flex flex-col items-center text-center">
        {/* Logo mAI et badge de statut */}
        <div className="flex flex-col items-center gap-4 mb-6">
          <div className="relative flex size-20 items-center justify-center rounded-2xl bg-card border border-border/70 shadow-xs p-3">
            <Image
              alt="Logo mAI"
              className="size-full object-contain"
              height={80}
              priority
              src="/logo.png"
              width={80}
            />
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-warning/10 border border-warning/30 text-warning text-xs font-medium tracking-wide uppercase">
            <span className="relative flex size-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-warning opacity-75" />
              <span className="relative inline-flex rounded-full size-2 bg-warning" />
            </span>
            {maintenance?.phase === "scheduled"
              ? "Maintenance programmée"
              : "Maintenance du système en cours"}
          </div>
        </div>

        {/* Panneau de détails principal */}
        <div className="w-full rounded-2xl border border-border/80 bg-card/90 backdrop-blur-md p-6 sm:p-8 shadow-sm text-left">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground text-center">
            {title}
          </h1>

          <p className="mt-3 text-sm sm:text-base text-muted-foreground text-center leading-relaxed max-w-xl mx-auto">
            {description}
          </p>

          {/* Section Période & Heure de retour */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {startFormatted && (
              <div className="flex flex-col rounded-2xl border border-border/60 bg-muted/30 p-3.5">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Début de l'intervention
                </span>
                <span className="mt-1 text-sm font-medium text-foreground">
                  {startFormatted}
                </span>
              </div>
            )}
            <div
              className={`flex flex-col rounded-2xl border border-warning/30 bg-warning/5 p-3.5 ${startFormatted ? "" : "sm:col-span-2 text-center"}`}
            >
              <span className="text-xs font-medium text-warning uppercase tracking-wider">
                Date estimée de retour à la normale
              </span>
              <span className="mt-1 text-sm font-semibold text-foreground">
                {endFormatted}
                {maintenance?.durationMinutes
                  ? ` (${maintenance.durationMinutes} min estimées)`
                  : ""}
              </span>
            </div>
          </div>

          {/* Section Compte à rebours */}
          <div className="mt-6 pt-6 border-t border-border/60">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Temps estimé avant réouverture
              </span>
              {timeLeft.isExpired && (
                <span className="text-xs font-medium text-warning animate-pulse">
                  Intervention en phase finale
                </span>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 sm:gap-4 text-center">
              <div className="flex flex-col rounded-2xl border border-border/70 bg-background/80 p-3 sm:p-4">
                <span className="text-2xl sm:text-4xl font-semibold font-mono tracking-tight text-foreground">
                  {padZero(timeLeft.days)}
                </span>
                <span className="text-[10px] sm:text-xs font-medium text-muted-foreground mt-1 uppercase">
                  Jours
                </span>
              </div>

              <div className="flex flex-col rounded-2xl border border-border/70 bg-background/80 p-3 sm:p-4">
                <span className="text-2xl sm:text-4xl font-semibold font-mono tracking-tight text-foreground">
                  {padZero(timeLeft.hours)}
                </span>
                <span className="text-[10px] sm:text-xs font-medium text-muted-foreground mt-1 uppercase">
                  Heures
                </span>
              </div>

              <div className="flex flex-col rounded-2xl border border-border/70 bg-background/80 p-3 sm:p-4">
                <span className="text-2xl sm:text-4xl font-semibold font-mono tracking-tight text-foreground">
                  {padZero(timeLeft.minutes)}
                </span>
                <span className="text-[10px] sm:text-xs font-medium text-muted-foreground mt-1 uppercase">
                  Minutes
                </span>
              </div>

              <div className="flex flex-col rounded-2xl border border-border/70 bg-background/80 p-3 sm:p-4">
                <span className="text-2xl sm:text-4xl font-semibold font-mono tracking-tight text-foreground">
                  {padZero(timeLeft.seconds)}
                </span>
                <span className="text-[10px] sm:text-xs font-medium text-muted-foreground mt-1 uppercase">
                  Secondes
                </span>
              </div>
            </div>

            {timeLeft.isExpired && (
              <div className="mt-4 flex items-center justify-center gap-1.5 p-3 rounded-xl bg-warning/10 border border-warning/30 text-xs sm:text-sm text-foreground text-center">
                <SparklesIcon
                  aria-hidden="true"
                  className="size-3.5 text-warning shrink-0"
                />
                <span>
                  L'horaire estimé est atteint ! La mise en service est
                  imminente. Cliquez sur <strong>Actualiser</strong> pour
                  vérifier l'accès.
                </span>
              </div>
            )}
          </div>

          {/* Boutons d'action */}
          <div className="mt-8 flex flex-col sm:flex-row items-center gap-3">
            <Button
              className="w-full sm:flex-1 h-12 rounded-xl font-medium gap-2 text-sm"
              disabled={isRefreshing}
              onClick={handleRefresh}
              variant="default"
            >
              <RefreshCwIcon
                aria-hidden="true"
                className={`size-4 ${isRefreshing ? "animate-spin" : ""}`}
              />
              {isRefreshing ? "Vérification en cours..." : "Actualiser la page"}
            </Button>

            <Button
              asChild
              className="w-full sm:flex-1 h-12 rounded-xl font-medium gap-2 border-border/80 text-sm"
              variant="outline"
            >
              <a
                href={maintenance?.statusUrl || "https://mai.instatus.com/"}
                rel="noopener noreferrer"
                target="_blank"
              >
                <span>Statut des services (Instatus)</span>
                <ExternalLinkIcon
                  aria-hidden="true"
                  className="size-3.5 opacity-70"
                />
              </a>
            </Button>
          </div>

          {syncNotice && (
            <p className="mt-3 text-xs font-medium text-warning text-center">
              {syncNotice}
            </p>
          )}

          {/* Section Déverrouillage par code de maintenance */}
          <div className="mt-8 pt-6 border-t border-border/60">
            <div className="flex items-center gap-2 mb-2">
              <LockOpenIcon
                aria-hidden="true"
                className="size-4 text-warning shrink-0"
              />
              <h2 className="text-xs font-medium text-foreground uppercase tracking-wider">
                Déverrouiller l'accès au site
              </h2>
            </div>
            <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
              Vous disposez d'un code d'accès d'intervention ? Saisissez-le
              ci-dessous pour entrer dans le site malgré la maintenance.
            </p>

            <form
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              onSubmit={handleBypassSubmit}
            >
              <input
                autoCapitalize="none"
                autoComplete="off"
                autoCorrect="off"
                className="field-input flex-1 h-11 px-3.5 rounded-xl border border-border/70 bg-background/80 text-sm font-mono tracking-wider text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-warning/40"
                disabled={isSubmittingCode}
                onChange={(e) => {
                  setAccessCode(e.target.value);
                  if (codeError) setCodeError(null);
                }}
                placeholder="Code d'accès (sensible à la casse)"
                spellCheck="false"
                type="text"
                value={accessCode}
              />
              <Button
                className="h-11 px-5 rounded-xl font-medium text-sm shrink-0"
                disabled={isSubmittingCode || !accessCode.trim()}
                type="submit"
                variant="secondary"
              >
                {isSubmittingCode ? (
                  <span className="flex items-center gap-2">
                    <RefreshCwIcon
                      aria-hidden="true"
                      className="size-3.5 animate-spin"
                    />
                    Vérification...
                  </span>
                ) : (
                  "Déverrouiller l'accès"
                )}
              </Button>
            </form>

            {codeError && (
              <p className="mt-2 text-xs font-medium text-destructive flex items-center gap-1.5">
                <AlertCircleIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                {codeError}
              </p>
            )}

            {codeSuccess && (
              <p className="mt-2 text-xs font-medium text-success flex items-center gap-1.5">
                <CheckCircle2Icon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                {codeSuccess}
              </p>
            )}
          </div>
        </div>

        {/* Message de sécurité et réassurance en bas */}
        <p className="mt-6 text-xs text-muted-foreground flex items-center justify-center gap-1.5 text-center">
          <LockIcon
            aria-hidden="true"
            className="size-3.5 text-success shrink-0"
          />
          Vos données, comptes et clés API sont protégés en toute sécurité sous
          politique Zero Data Retention (ZDR).
        </p>
      </div>
    </main>
  );
}
