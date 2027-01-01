"use client";

import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  clampWidgetPosition,
  defaultWidgetPosition,
  type FloatingWidgetCoords,
  fromPersistedWidgetPosition,
  type PersistedWidgetPosition,
  parsePersistedWidgetPosition,
  snapWidgetNearEdge,
  toPersistedWidgetPosition,
  type ViewportMetrics,
} from "@/lib/music/floating-widget-position";

const DRAG_THRESHOLD_PX = 5;
const DEFAULT_MARGIN_PX = 16;

function readMetrics(
  element: HTMLElement | null,
  fallbackWidth: number,
  fallbackHeight: number
): ViewportMetrics {
  const rect = element?.getBoundingClientRect();
  return {
    height: typeof window === "undefined" ? 800 : window.innerHeight,
    margin: DEFAULT_MARGIN_PX,
    widgetHeight: rect?.height || fallbackHeight,
    widgetWidth: rect?.width || fallbackWidth,
    width: typeof window === "undefined" ? 1280 : window.innerWidth,
  };
}

/**
 * Rend un widget flottant librement déplaçable à la souris comme au doigt
 * (Pointer Events unifiés), contraint au viewport avec aimantation douce aux
 * bords et persistance par ratios dans `localStorage`.
 */
export function useDraggableFloatingWidget(options: {
  fallbackHeight: number;
  fallbackWidth: number;
  storageKey: string;
}) {
  const { fallbackHeight, fallbackWidth, storageKey } = options;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<FloatingWidgetCoords | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const persistedRef = useRef<PersistedWidgetPosition | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    pointerStartX: number;
    pointerStartY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  const syncFromViewport = useCallback(() => {
    if (typeof window === "undefined") return;
    const metrics = readMetrics(
      containerRef.current,
      fallbackWidth,
      fallbackHeight
    );
    if (persistedRef.current) {
      setCoords(fromPersistedWidgetPosition(persistedRef.current, metrics));
    }
  }, [fallbackHeight, fallbackWidth]);

  // Restaure la position persistée après montage client
  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = parsePersistedWidgetPosition(
      window.localStorage.getItem(storageKey)
    );
    if (saved) {
      persistedRef.current = saved;
      const metrics = readMetrics(
        containerRef.current,
        fallbackWidth,
        fallbackHeight
      );
      setCoords(fromPersistedWidgetPosition(saved, metrics));
    }
  }, [fallbackHeight, fallbackWidth, storageKey]);

  // Maintient le widget dans l'écran lors d'un resize / changement d'orientation
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      syncFromViewport();
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [syncFromViewport]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      // Bouton principal uniquement sur souris
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const el = containerRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      dragOriginRef.current = {
        moved: false,
        pointerId: event.pointerId,
        pointerStartX: event.clientX,
        pointerStartY: event.clientY,
        startX: rect.left,
        startY: rect.top,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    []
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const origin = dragOriginRef.current;
      if (!origin || origin.pointerId !== event.pointerId) return;

      const dx = event.clientX - origin.pointerStartX;
      const dy = event.clientY - origin.pointerStartY;
      if (!origin.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
        return;
      }

      if (!origin.moved) {
        origin.moved = true;
        setIsDragging(true);
      }

      const metrics = readMetrics(
        containerRef.current,
        fallbackWidth,
        fallbackHeight
      );
      setCoords(
        clampWidgetPosition(
          { x: origin.startX + dx, y: origin.startY + dy },
          metrics
        )
      );
    },
    [fallbackHeight, fallbackWidth]
  );

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const origin = dragOriginRef.current;
      if (!origin || origin.pointerId !== event.pointerId) return;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      const wasMoved = origin.moved;
      dragOriginRef.current = null;
      setIsDragging(false);

      if (!wasMoved) return;

      const dx = event.clientX - origin.pointerStartX;
      const dy = event.clientY - origin.pointerStartY;
      const metrics = readMetrics(
        containerRef.current,
        fallbackWidth,
        fallbackHeight
      );
      const snapped = snapWidgetNearEdge(
        { x: origin.startX + dx, y: origin.startY + dy },
        metrics
      );
      setCoords(snapped);
      const nextPersisted = toPersistedWidgetPosition(snapped, metrics);
      persistedRef.current = nextPersisted;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(nextPersisted));
      } catch {
        // Stockage local indisponible (navigation privée stricte) : ignoré.
      }
    },
    [fallbackHeight, fallbackWidth, storageKey]
  );

  const resetPosition = useCallback(() => {
    persistedRef.current = null;
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignoré
    }
    const metrics = readMetrics(
      containerRef.current,
      fallbackWidth,
      fallbackHeight
    );
    setCoords(defaultWidgetPosition(metrics));
  }, [fallbackHeight, fallbackWidth, storageKey]);

  const floatingStyle: CSSProperties | undefined = coords
    ? {
        bottom: "auto",
        left: 0,
        right: "auto",
        top: 0,
        transform: `translate3d(${coords.x}px, ${coords.y}px, 0)`,
      }
    : undefined;

  return {
    containerRef,
    dragHandleProps: {
      onPointerCancel: finishDrag,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: finishDrag,
    },
    floatingStyle,
    hasCustomPosition: coords !== null,
    isDragging,
    resetPosition,
  };
}
