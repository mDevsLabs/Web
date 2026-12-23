export interface PerformanceStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  frameMedianMs: number;
  frameP95Ms: number;
  cpuMedianMs: number;
  cpuP95Ms: number;
  /** Statistiques du streaming BlackWorld, absentes en mode Classique. */
  blackWorld?: {
    activeChunks: number;
    builtThisFrame: number;
    rebuiltThisFrame: number;
    evictedThisFrame: number;
    buildMs: number;
    budgetMs: number;
    budgetExceeded: boolean;
    pendingTextures: number;
    pendingShaders: number;
  };
}

export interface BootMetrics {
  startedAt: number;
  importEngineMs?: number;
  preloadAssetsMs?: number;
  gameConstructMs?: number;
  pmremMs?: number;
  worldInitMs?: number;
  composerMs?: number;
  playerSetupMs?: number;
  warmupCriticalMs?: number;
  warmupDeferredMs?: number;
  initialChunksMs?: number;
  calibrationMs?: number;
  menuClickableMs?: number;
  firstPlayableFrameMs?: number;
}

const MAX_SAMPLES = 160;

/**
 * Échantillonnage zéro-allocation des métriques de frame et de `renderer.info`
 * à 1 Hz (ne trie ni ne lit `renderer.info` à chaque frame sur mobile).
 */
export class PerfTelemetry {
  private readonly frameSamples = new Float64Array(MAX_SAMPLES);
  private readonly cpuSamples = new Float64Array(MAX_SAMPLES);
  private readonly scratch = new Float64Array(MAX_SAMPLES);
  private count = 0;

  record(frameDeltaMs: number, cpuWorkMs: number): void {
    if (this.count >= MAX_SAMPLES) return;
    const idx = this.count++;
    this.frameSamples[idx] = Math.max(0, Math.min(250, frameDeltaMs));
    this.cpuSamples[idx] = Math.max(0, Math.min(250, cpuWorkMs));
  }

  sample(renderer?: {
    info?: {
      render?: { calls?: number; triangles?: number };
      memory?: { geometries?: number; textures?: number };
    };
  }): PerformanceStats {
    const n = this.count;
    this.count = 0;
    const frameMedianMs = percentileFromBuffer(this.frameSamples, this.scratch, n, 0.5);
    const frameP95Ms = percentileFromBuffer(this.frameSamples, this.scratch, n, 0.95);
    const cpuMedianMs = percentileFromBuffer(this.cpuSamples, this.scratch, n, 0.5);
    const cpuP95Ms = percentileFromBuffer(this.cpuSamples, this.scratch, n, 0.95);
    const info = renderer?.info;
    return {
      drawCalls: info?.render?.calls ?? 0,
      triangles: info?.render?.triangles ?? 0,
      geometries: info?.memory?.geometries ?? 0,
      textures: info?.memory?.textures ?? 0,
      frameMedianMs,
      frameP95Ms,
      cpuMedianMs,
      cpuP95Ms,
    };
  }
}

function percentileFromBuffer(
  source: Float64Array,
  scratch: Float64Array,
  count: number,
  q: number
): number {
  if (count <= 0) return 0;
  for (let i = 0; i < count; i++) scratch[i] = source[i];
  // Insertion sort sur <= 160 échantillons une fois par seconde : zéro allocation.
  for (let i = 1; i < count; i++) {
    const x = scratch[i];
    let j = i - 1;
    while (j >= 0 && scratch[j] > x) {
      scratch[j + 1] = scratch[j];
      j--;
    }
    scratch[j + 1] = x;
  }
  const index = Math.min(count - 1, Math.max(0, Math.floor((count - 1) * q)));
  return Math.round(scratch[index] * 10) / 10;
}

export function formatPerfSummary(fps: number, resolution: string, stats?: PerformanceStats): string {
  const base = resolution ? `${fps} FPS / ${resolution}` : `${fps} FPS`;
  if (!stats) return base;
  const triLabel =
    stats.triangles >= 1000
      ? `${(stats.triangles / 1000).toFixed(stats.triangles >= 100_000 ? 0 : 1)}k`
      : String(stats.triangles);
  return `${base} · DC ${stats.drawCalls} · ${triLabel} tri · ${stats.geometries} geo · ${stats.textures} tex · ${stats.frameMedianMs.toFixed(1)}/${stats.frameP95Ms.toFixed(1)} ms`;
}

export function publishBootMetric(key: keyof BootMetrics, valueMs: number): void {
  if (typeof window === 'undefined') return;
  const win = window as Window & { __BLACKLINE_BOOT_METRICS__?: BootMetrics };
  const store = (win.__BLACKLINE_BOOT_METRICS__ ??= { startedAt: performance.now() });
  store[key] = Math.round(valueMs * 10) / 10;
}
