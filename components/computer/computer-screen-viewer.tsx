"use client";

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GlobeIcon,
  Loader2Icon,
  Maximize2Icon,
  MoonIcon,
  RefreshCwIcon,
  TerminalIcon,
} from "@mdevs/icons";
import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
  type WheelEvent,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  MAY_COMPUTER_ALLOWED_KEYS,
  MAY_COMPUTER_VIEWPORT_HEIGHT,
  MAY_COMPUTER_VIEWPORT_WIDTH,
  type MayComputerAllowedKey,
  type MayComputerLiveStateDTO,
  type MayComputerUserInputPayload,
} from "@/lib/may/computer/constants";
import { cn } from "@/lib/utils";

const ALLOWED_KEY_SET = new Set<string>(MAY_COMPUTER_ALLOWED_KEYS);

/**
 * Visionneuse d'écran JPEG en direct de la VM (1280×720).
 * Supporte les clics/scroll/clavier et la navigation URL lorsque l'utilisateur
 * détient la main (`canInteract = true`).
 */
export function ComputerScreenViewer({
  canInteract,
  live,
  onInput,
  onOpenTerminalTab,
  screenUrl,
}: {
  canInteract: boolean;
  live: MayComputerLiveStateDTO | null;
  onInput: (input: MayComputerUserInputPayload) => Promise<unknown>;
  onOpenTerminalTab: () => void;
  screenUrl: string | null;
}) {
  const [urlDraft, setUrlDraft] = useState(live?.currentUrl ?? "");
  const [focused, setFocused] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingWheelRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const textBufferRef = useRef("");
  const textTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUrlDraft(live?.currentUrl ?? "");
  }, [live?.currentUrl]);

  useEffect(
    () => () => {
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      if (textTimerRef.current) clearTimeout(textTimerRef.current);
    },
    []
  );

  const viewportW = live?.viewportWidth || MAY_COMPUTER_VIEWPORT_WIDTH;
  const viewportH = live?.viewportHeight || MAY_COMPUTER_VIEWPORT_HEIGHT;

  const flushTextBuffer = () => {
    const text = textBufferRef.current;
    textBufferRef.current = "";
    if (text.length > 0 && canInteract) {
      void onInput({ action: "typeText", text });
    }
  };

  const handleScreenClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!canInteract || !screenUrl) return;
    screenBoxRef.current?.focus();
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * viewportW);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * viewportH);
    const button =
      e.button === 2 ? "right" : e.button === 1 ? "middle" : "left";
    void onInput({ action: "clickAt", button, x, y });
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!canInteract || !screenUrl) return;
    e.preventDefault();
    pendingWheelRef.current.dx += e.deltaX;
    pendingWheelRef.current.dy += e.deltaY;
    if (wheelTimerRef.current) return;
    wheelTimerRef.current = setTimeout(() => {
      const dx = Math.round(pendingWheelRef.current.dx);
      const dy = Math.round(pendingWheelRef.current.dy);
      pendingWheelRef.current = { dx: 0, dy: 0 };
      wheelTimerRef.current = null;
      if (dx !== 0 || dy !== 0) {
        void onInput({ action: "wheel", deltaX: dx, deltaY: dy });
      }
    }, 180);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!canInteract || !screenUrl) return;
    if (e.metaKey || e.ctrlKey) return;
    const mapped = e.key === " " ? "Space" : e.key;
    if (ALLOWED_KEY_SET.has(mapped)) {
      e.preventDefault();
      flushTextBuffer();
      void onInput({ action: "key", key: mapped as MayComputerAllowedKey });
      return;
    }
    if (e.key.length === 1) {
      e.preventDefault();
      textBufferRef.current += e.key;
      if (textTimerRef.current) clearTimeout(textTimerRef.current);
      textTimerRef.current = setTimeout(flushTextBuffer, 220);
    }
  };

  const handleNavigate = () => {
    if (!canInteract) return;
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    void onInput({ action: "open", url: normalized });
  };

  const isSleeping =
    !live ||
    (live.session?.status !== "active" &&
      live.session?.status !== "starting" &&
      live.queue?.status !== "waiting" &&
      (live.vmStatus === "suspended" ||
        live.vmStatus === "stopped" ||
        live.vmStatus === null ||
        live.vmStatus === "unconfigured"));

  const renderCanvas = (inModal = false) => {
    if (live?.queue?.status === "waiting") {
      return (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-border/60 bg-muted/20 p-6 text-center">
          <Loader2Icon className="size-6 animate-spin text-info" />
          <p className="text-xs font-medium text-foreground">
            En file d&apos;attente (position {live.queue.position})
          </p>
          <p className="text-[11px] text-muted-foreground">
            Attente estimée : ~
            {Math.max(
              1,
              Math.ceil((live.queue.estimatedWaitSeconds || 60) / 60)
            )}{" "}
            min.
          </p>
        </div>
      );
    }

    if (live?.session?.status === "starting" || live?.vmStatus === "starting") {
      return (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-border/60 bg-muted/20 p-6 text-center">
          <Loader2Icon className="size-6 animate-spin text-info" />
          <p className="text-xs font-medium text-foreground">
            Réveil de la machine virtuelle…
          </p>
          <p className="text-[11px] text-muted-foreground">
            L&apos;écran apparaîtra dès l&apos;ouverture du navigateur isolé.
          </p>
        </div>
      );
    }

    if (screenUrl) {
      return (
        <div
          aria-label={
            canInteract
              ? "Écran interactif de la VM (cliquez pour contrôler)"
              : "Aperçu en direct de la VM"
          }
          className={cn(
            "relative aspect-video w-full overflow-hidden rounded-xl border bg-background outline-none",
            canInteract
              ? focused
                ? "cursor-crosshair border-warning ring-2 ring-warning/30"
                : "cursor-crosshair border-warning/60"
              : "border-border/60",
            inModal && "max-h-[75dvh]"
          )}
          onBlur={() => setFocused(false)}
          onClick={handleScreenClick}
          onFocus={() => setFocused(true)}
          onKeyDown={handleKeyDown}
          onWheel={handleWheel}
          ref={inModal ? undefined : screenBoxRef}
          role={canInteract ? "application" : "img"}
          tabIndex={canInteract ? 0 : -1}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Blob JPEG éphémère de même origine */}
          <img
            alt={live?.currentTitle || "Écran actuel de la machine virtuelle"}
            className="size-full select-none object-contain"
            draggable={false}
            src={screenUrl}
          />
          {canInteract ? (
            <span className="pointer-events-none absolute right-2 top-2 rounded-full border border-warning/40 bg-background/90 px-2 py-0.5 text-[10px] font-medium text-warning backdrop-blur-sm">
              {focused ? "Clavier actif" : "Cliquez pour agir"}
            </span>
          ) : null}
        </div>
      );
    }

    if (isSleeping) {
      return (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/70 bg-muted/20 p-6 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <MoonIcon className="size-5" />
          </span>
          <p className="text-xs font-medium text-foreground">
            Machine virtuelle en veille
          </p>
          <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
            Elle se réveillera automatiquement dès que l&apos;IA
            l&apos;utilisera ou lorsque vous prendrez le contrôle.
          </p>
        </div>
      );
    }

    return (
      <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/70 bg-muted/20 p-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          {live?.activeSurface === "terminal" ? (
            <TerminalIcon className="size-5" />
          ) : (
            <GlobeIcon className="size-5" />
          )}
        </span>
        <p className="text-xs font-medium text-foreground">
          {live?.session?.status === "active" &&
          live.daemonStatus === "starting"
            ? "Démarrage du navigateur isolé…"
            : live?.session?.status === "active" &&
                live.daemonStatus === "exec_failed"
              ? "Impossible de lire l'écran en direct"
              : live?.session?.status === "active" && !live.daemonAvailable
                ? "Aperçu navigateur indisponible sur cette image"
                : live?.activeSurface === "terminal"
                  ? "L'IA travaille dans le terminal"
                  : "Aucune page ouverte pour le moment"}
        </p>
        <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
          {live?.session?.status === "active" &&
          live.daemonStatus === "starting"
            ? "La première capture d'écran apparaîtra dans quelques instants. Le terminal reste disponible."
            : live?.session?.status === "active" &&
                live.daemonStatus === "exec_failed"
              ? live.daemonDiagnostic
                ? `Erreur de lecture (${live.daemonDiagnostic}). Le terminal reste disponible.`
                : "La capture n'a pas pu être lue pour le moment. Le terminal reste disponible."
              : live?.session?.status === "active" && !live.daemonAvailable
                ? "L'image Docker active sur la VM ne contient pas encore le démon d'écran en direct. Le terminal reste disponible."
                : "Ouvrez une URL en mode contrôle utilisateur ou consultez l'onglet Terminal."}
        </p>
        <Button
          onClick={onOpenTerminalTab}
          size="sm"
          type="button"
          variant="outline"
        >
          <TerminalIcon className="mr-1.5 size-3.5" />
          Voir le terminal
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      {/* Barre d'adresse & navigation compacte */}
      <div className="flex items-center gap-1.5">
        <Button
          aria-label="Page précédente"
          disabled={!canInteract}
          onClick={() => void onInput({ action: "back" })}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <ArrowLeftIcon className="size-3.5" />
        </Button>
        <Button
          aria-label="Page suivante"
          disabled={!canInteract}
          onClick={() => void onInput({ action: "forward" })}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <ArrowRightIcon className="size-3.5" />
        </Button>
        <Button
          aria-label="Recharger la page"
          disabled={!canInteract}
          onClick={() => void onInput({ action: "reload" })}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <RefreshCwIcon className="size-3.5" />
        </Button>
        <form
          className="flex min-w-0 flex-1 items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            handleNavigate();
          }}
        >
          <Input
            aria-label="URL du navigateur de la VM"
            className="field-input h-8 min-w-0 flex-1 text-xs"
            disabled={!canInteract}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder={
              canInteract
                ? "https://exemple.com"
                : (live?.currentSite ?? "Aucune page ouverte")
            }
            value={urlDraft}
          />
          {canInteract ? (
            <Button size="sm" type="submit" variant="outline">
              Aller
            </Button>
          ) : null}
        </form>
        {screenUrl ? (
          <Button
            aria-label="Afficher l'écran en grand"
            onClick={() => setFullscreen(true)}
            size="icon-sm"
            title="Agrandir"
            type="button"
            variant="ghost"
          >
            <Maximize2Icon className="size-3.5" />
          </Button>
        ) : null}
      </div>

      {renderCanvas(false)}

      {canInteract ? (
        <p className="surface-muted px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground">
          L&apos;IA est en pause. Vos clics et frappes clavier ne sont ni
          enregistrés ni transmis au modèle.
        </p>
      ) : live?.screenUpdatedAt ? (
        <p className="text-[10.5px] text-muted-foreground">
          Dernière capture :{" "}
          {new Date(live.screenUpdatedAt).toLocaleTimeString("fr-FR")}
          {live.currentSite ? ` · ${live.currentSite}` : ""}
        </p>
      ) : null}

      <Dialog onOpenChange={setFullscreen} open={fullscreen}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {live?.currentTitle || "Écran de la machine virtuelle"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {canInteract
                ? "Mode contrôle utilisateur actif — l'IA est en pause."
                : "Aperçu en direct en lecture seule."}
            </DialogDescription>
          </DialogHeader>
          {renderCanvas(true)}
        </DialogContent>
      </Dialog>
    </div>
  );
}
