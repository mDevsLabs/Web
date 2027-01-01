/**
 * Géométrie pure du widget flottant mAI Music (pochette / mini-lecteur).
 *
 * Isolée de React et du DOM afin d'être testable directement : calcul des
 * bornes dans le viewport, ancrage doux au bord gauche ou droit, et
 * sérialisation normalisée en ratios pour survivre aux redimensionnements.
 */

export type FloatingWidgetCoords = {
  x: number;
  y: number;
};

export type PersistedWidgetPosition = {
  /** Bord d'ancrage horizontal privilégié. */
  anchorX: "left" | "right";
  /** Position verticale normalisée dans [0, 1] de la zone déplaçable. */
  yRatio: number;
  /** Position horizontale normalisée dans [0, 1] (mode libre). */
  xRatio: number;
};

export type ViewportMetrics = {
  height: number;
  margin: number;
  widgetHeight: number;
  widgetWidth: number;
  width: number;
};

/** Calcule les bornes sûres [minX..maxX] et [minY..maxY] dans le viewport. */
export function computeWidgetBounds(metrics: ViewportMetrics): {
  maxX: number;
  maxY: number;
  minX: number;
  minY: number;
} {
  const margin = Math.max(8, metrics.margin);
  const minX = margin;
  const minY = margin;
  const maxX = Math.max(minX, metrics.width - metrics.widgetWidth - margin);
  const maxY = Math.max(minY, metrics.height - metrics.widgetHeight - margin);
  return { maxX, maxY, minX, minY };
}

/** Contraint une position (x, y) à l'intérieur du viewport avec marge. */
export function clampWidgetPosition(
  coords: FloatingWidgetCoords,
  metrics: ViewportMetrics
): FloatingWidgetCoords {
  const { minX, maxX, minY, maxY } = computeWidgetBounds(metrics);
  return {
    x: Math.min(maxX, Math.max(minX, Math.round(coords.x))),
    y: Math.min(maxY, Math.max(minY, Math.round(coords.y))),
  };
}

/** Position par défaut : coin inférieur droit. */
export function defaultWidgetPosition(
  metrics: ViewportMetrics
): FloatingWidgetCoords {
  const { maxX, maxY } = computeWidgetBounds(metrics);
  return { x: Math.round(maxX), y: Math.round(maxY) };
}

/**
 * Si le widget est relâché à moins de `snapThreshold` px d'un bord horizontal,
 * l'aimante proprement contre ce bord ; sinon conserve la coordonnée libre.
 */
export function snapWidgetNearEdge(
  coords: FloatingWidgetCoords,
  metrics: ViewportMetrics,
  snapThreshold = 28
): FloatingWidgetCoords {
  const clamped = clampWidgetPosition(coords, metrics);
  const { minX, maxX, minY, maxY } = computeWidgetBounds(metrics);

  let nextX = clamped.x;
  if (clamped.x - minX <= snapThreshold) {
    nextX = minX;
  } else if (maxX - clamped.x <= snapThreshold) {
    nextX = maxX;
  }

  let nextY = clamped.y;
  if (clamped.y - minY <= snapThreshold) {
    nextY = minY;
  } else if (maxY - clamped.y <= snapThreshold) {
    nextY = maxY;
  }

  return { x: Math.round(nextX), y: Math.round(nextY) };
}

/** Convertit une position absolue en ratios persistables dans [0, 1]. */
export function toPersistedWidgetPosition(
  coords: FloatingWidgetCoords,
  metrics: ViewportMetrics
): PersistedWidgetPosition {
  const { minX, maxX, minY, maxY } = computeWidgetBounds(metrics);
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const clamped = clampWidgetPosition(coords, metrics);
  const xRatio = Math.min(1, Math.max(0, (clamped.x - minX) / spanX));
  const yRatio = Math.min(1, Math.max(0, (clamped.y - minY) / spanY));
  return {
    anchorX: xRatio <= 0.5 ? "left" : "right",
    xRatio: Number(xRatio.toFixed(4)),
    yRatio: Number(yRatio.toFixed(4)),
  };
}

/** Restaure une position absolue à partir des ratios persistés. */
export function fromPersistedWidgetPosition(
  persisted: PersistedWidgetPosition,
  metrics: ViewportMetrics
): FloatingWidgetCoords {
  const { minX, maxX, minY, maxY } = computeWidgetBounds(metrics);
  const xRatio = Number.isFinite(persisted.xRatio)
    ? Math.min(1, Math.max(0, persisted.xRatio))
    : 1;
  const yRatio = Number.isFinite(persisted.yRatio)
    ? Math.min(1, Math.max(0, persisted.yRatio))
    : 1;
  return clampWidgetPosition(
    {
      x: minX + xRatio * (maxX - minX),
      y: minY + yRatio * (maxY - minY),
    },
    metrics
  );
}

/** Valide un objet lu depuis localStorage avant restauration. */
export function parsePersistedWidgetPosition(
  raw: string | null
): PersistedWidgetPosition | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedWidgetPosition>;
    if (
      typeof parsed.xRatio !== "number" ||
      typeof parsed.yRatio !== "number" ||
      !Number.isFinite(parsed.xRatio) ||
      !Number.isFinite(parsed.yRatio)
    ) {
      return null;
    }
    return {
      anchorX: parsed.anchorX === "left" ? "left" : "right",
      xRatio: Math.min(1, Math.max(0, parsed.xRatio)),
      yRatio: Math.min(1, Math.max(0, parsed.yRatio)),
    };
  } catch {
    return null;
  }
}
