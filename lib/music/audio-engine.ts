import {
  clampEqGainDb,
  type MusicAudioEffectsConfig,
  type MusicTrackDTO,
  normalizeMusicMoodInput,
} from "./types";

/**
 * Moteur audio Web Audio API pour mAI Music (double platine A/B pour fondu
 * enchaîné à puissance constante, égaliseur 3 bandes, compresseur/normalisation,
 * élargissement stéréo doux et analyseur temps réel) + algorithmes purs de
 * courbe d'énergie de session.
 */

export type MusicDeckId = "A" | "B";

export type SmartSessionEnergyCurve =
  "ramp_up" | "wind_down" | "steady" | "wave";

const MOOD_FALLBACK_ENERGY: Record<string, number> = {
  chill: 84,
  detente: 72,
  energie: 132,
  epique: 114,
  focus: 100,
  nuit: 92,
};

/**
 * Calcule les gains à puissance constante (courbe cos/sin) pour un fondu
 * enchaîné sans creux sonore au milieu de la transition (`out² + in² = 1`).
 */
export function computeCrossfadeGains(progress: number): {
  incoming: number;
  outgoing: number;
} {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const angle = p * (Math.PI / 2);
  return {
    incoming: Math.sin(angle),
    outgoing: Math.cos(angle),
  };
}

/**
 * Estime un indice d'énergie numérique (proche du BPM) afin d'ordonner une
 * session musicale selon une progression énergétique cohérente.
 */
export function estimateTrackEnergy(track: MusicTrackDTO): number {
  if (
    typeof track.bpm === "number" &&
    Number.isFinite(track.bpm) &&
    track.bpm > 0
  ) {
    return track.bpm;
  }
  const moodKey = normalizeMusicMoodInput(track.mood) ?? "focus";
  return MOOD_FALLBACK_ENERGY[moodKey] ?? 100;
}

/**
 * Construit une session d'écoute ciblée par durée et courbe d'énergie à partir
 * des pistes réelles du catalogue mAI Music.
 */
export function buildSmartSessionTracks(params: {
  energyCurve: SmartSessionEnergyCurve;
  genre?: string;
  mood?: string;
  targetMinutes: number;
  tracks: readonly MusicTrackDTO[];
}): MusicTrackDTO[] {
  if (params.tracks.length === 0) return [];

  const targetSeconds = Math.max(5, Math.min(90, params.targetMinutes)) * 60;
  const normalizedMood = normalizeMusicMoodInput(params.mood);
  const normalizedGenre = params.genre?.trim().toLowerCase();

  const matching = params.tracks.filter((track) => {
    const moodOk =
      !normalizedMood ||
      track.mood.toLowerCase() === normalizedMood ||
      normalizeMusicMoodInput(track.mood) === normalizedMood;
    const genreOk =
      !normalizedGenre || track.genre.toLowerCase().includes(normalizedGenre);
    return moodOk && genreOk;
  });

  // Complète avec le reste du catalogue si le filtre strict est trop court.
  const pool: MusicTrackDTO[] =
    matching.length >= 2
      ? [...matching]
      : [
          ...matching,
          ...params.tracks.filter(
            (candidate) => !matching.some((m) => m.id === candidate.id)
          ),
        ];

  const byEnergyAsc = [...pool].sort(
    (a, b) =>
      estimateTrackEnergy(a) - estimateTrackEnergy(b) ||
      a.title.localeCompare(b.title, "fr")
  );

  // Sélectionne suffisamment de pistes réparties sur toute la plage d'énergie
  // pour couvrir la durée demandée sans doublons.
  const selected: MusicTrackDTO[] = [];
  let accumulatedSec = 0;

  // Échantillonnage équilibré sur la plage pour préserver la dynamique demandée.
  const strideIndices: number[] = [];
  const remaining = [...byEnergyAsc];
  while (remaining.length > 0 && selected.length < 30) {
    const pickIdx = selected.length % 2 === 0 ? 0 : remaining.length - 1;
    const picked = remaining.splice(pickIdx, 1)[0];
    if (!picked) break;
    selected.push(picked);
    strideIndices.push(pickIdx);
    accumulatedSec += Math.max(60, picked.durationSeconds || 180);
    if (accumulatedSec >= targetSeconds && selected.length >= 2) {
      break;
    }
  }
  void strideIndices;

  const sortedSelected = [...selected].sort(
    (a, b) => estimateTrackEnergy(a) - estimateTrackEnergy(b)
  );

  if (params.energyCurve === "ramp_up") {
    return sortedSelected;
  }

  if (params.energyCurve === "wind_down") {
    return [...sortedSelected].reverse();
  }

  if (params.energyCurve === "steady") {
    const energies = sortedSelected.map(estimateTrackEnergy);
    const median = energies[Math.floor(energies.length / 2)] ?? 100;
    return [...sortedSelected].sort(
      (a, b) =>
        Math.abs(estimateTrackEnergy(a) - median) -
        Math.abs(estimateTrackEnergy(b) - median)
    );
  }

  // Courbe « wave » : montée progressive jusqu'au pic central puis redescente.
  const rising: MusicTrackDTO[] = [];
  const falling: MusicTrackDTO[] = [];
  sortedSelected.forEach((track, idx) => {
    if (idx % 2 === 0) {
      rising.push(track);
    } else {
      falling.push(track);
    }
  });
  return [...rising, ...falling.reverse()];
}

type AudioContextConstructor = typeof AudioContext;

function getAudioContextCtor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & {
    webkitAudioContext?: AudioContextConstructor;
  };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Graphe Web Audio API pour les deux éléments `<audio>` (platines A et B).
 * S'initialise paresseusement au premier geste utilisateur et échoue sans
 * interrompre la lecture HTMLAudio standard si l'API n'est pas disponible.
 */
export class MusicWebAudioGraph {
  private ctx: AudioContext | null = null;
  private readonly sources = new WeakMap<
    HTMLAudioElement,
    MediaElementAudioSourceNode
  >();
  private deckGainA: GainNode | null = null;
  private deckGainB: GainNode | null = null;
  private lowFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private highFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private makeupGain: GainNode | null = null;
  private spatialDryGain: GainNode | null = null;
  private spatialWetGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private attached = false;

  get isAttached(): boolean {
    return this.attached && this.ctx !== null;
  }

  attachDecks(audioA: HTMLAudioElement, audioB: HTMLAudioElement): boolean {
    if (this.attached && this.ctx) {
      return true;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) return false;

    try {
      const ctx = this.ctx ?? new Ctor();
      this.ctx = ctx;

      const deckGainA = ctx.createGain();
      const deckGainB = ctx.createGain();
      deckGainA.gain.value = 1;
      deckGainB.gain.value = 0;

      const lowFilter = ctx.createBiquadFilter();
      lowFilter.type = "lowshelf";
      lowFilter.frequency.value = 100;
      lowFilter.gain.value = 0;

      const midFilter = ctx.createBiquadFilter();
      midFilter.type = "peaking";
      midFilter.frequency.value = 1000;
      midFilter.Q.value = 1;
      midFilter.gain.value = 0;

      const highFilter = ctx.createBiquadFilter();
      highFilter.type = "highshelf";
      highFilter.frequency.value = 8000;
      highFilter.gain.value = 0;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = 0;
      compressor.knee.value = 0;
      compressor.ratio.value = 1;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.25;

      const makeupGain = ctx.createGain();
      makeupGain.gain.value = 1;

      // Étage d'élargissement stéréo doux (micro-délai 11 ms sur canal droit),
      // mixé proprement via spatialDryGain / spatialWetGain sans clic au basculement.
      const spatialDryGain = ctx.createGain();
      spatialDryGain.gain.value = 1;
      const spatialWetGain = ctx.createGain();
      spatialWetGain.gain.value = 0;

      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const rightDelay = ctx.createDelay(0.05);
      rightDelay.delayTime.value = 0.011;

      const masterGain = ctx.createGain();
      masterGain.gain.value = 0.85;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;

      const srcA =
        this.sources.get(audioA) ?? ctx.createMediaElementSource(audioA);
      this.sources.set(audioA, srcA);
      const srcB =
        this.sources.get(audioB) ?? ctx.createMediaElementSource(audioB);
      this.sources.set(audioB, srcB);

      srcA.connect(deckGainA);
      srcB.connect(deckGainB);

      deckGainA.connect(lowFilter);
      deckGainB.connect(lowFilter);

      lowFilter.connect(midFilter);
      midFilter.connect(highFilter);
      highFilter.connect(compressor);
      compressor.connect(makeupGain);

      // Chemin direct (sec)
      makeupGain.connect(spatialDryGain);
      spatialDryGain.connect(masterGain);

      // Chemin spatialisé (humide)
      makeupGain.connect(splitter);
      splitter.connect(merger, 0, 0);
      splitter.connect(rightDelay, 1);
      rightDelay.connect(merger, 0, 1);
      merger.connect(spatialWetGain);
      spatialWetGain.connect(masterGain);

      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.deckGainA = deckGainA;
      this.deckGainB = deckGainB;
      this.lowFilter = lowFilter;
      this.midFilter = midFilter;
      this.highFilter = highFilter;
      this.compressor = compressor;
      this.makeupGain = makeupGain;
      this.spatialDryGain = spatialDryGain;
      this.spatialWetGain = spatialWetGain;
      this.masterGain = masterGain;
      this.analyser = analyser;
      this.attached = true;

      // Une fois routés dans le graphe, le volume maître est porté par masterGain.
      audioA.volume = 1;
      audioB.volume = 1;
      audioA.muted = false;
      audioB.muted = false;

      return true;
    } catch {
      this.attached = false;
      return false;
    }
  }

  async ensureResumed(): Promise<boolean> {
    if (!this.ctx) return false;
    if (this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    return this.ctx.state === "running";
  }

  applyEffects(effects: MusicAudioEffectsConfig): void {
    if (!this.ctx || !this.attached) return;
    const now = this.ctx.currentTime;
    const tau = 0.04;

    if (this.lowFilter) {
      this.lowFilter.gain.setTargetAtTime(
        clampEqGainDb(effects.eqBands.bass),
        now,
        tau
      );
    }
    if (this.midFilter) {
      this.midFilter.gain.setTargetAtTime(
        clampEqGainDb(effects.eqBands.mid),
        now,
        tau
      );
    }
    if (this.highFilter) {
      this.highFilter.gain.setTargetAtTime(
        clampEqGainDb(effects.eqBands.treble),
        now,
        tau
      );
    }
    if (this.compressor && this.makeupGain) {
      if (effects.normalizeVolume) {
        this.compressor.threshold.setTargetAtTime(-20, now, tau);
        this.compressor.knee.setTargetAtTime(24, now, tau);
        this.compressor.ratio.setTargetAtTime(4, now, tau);
        this.makeupGain.gain.setTargetAtTime(1.12, now, tau);
      } else {
        this.compressor.threshold.setTargetAtTime(0, now, tau);
        this.compressor.knee.setTargetAtTime(0, now, tau);
        this.compressor.ratio.setTargetAtTime(1, now, tau);
        this.makeupGain.gain.setTargetAtTime(1, now, tau);
      }
    }
    if (this.spatialDryGain && this.spatialWetGain) {
      if (effects.spatialMode) {
        this.spatialDryGain.gain.setTargetAtTime(0.68, now, tau);
        this.spatialWetGain.gain.setTargetAtTime(0.42, now, tau);
      } else {
        this.spatialDryGain.gain.setTargetAtTime(1, now, tau);
        this.spatialWetGain.gain.setTargetAtTime(0, now, tau);
      }
    }
  }

  setMasterVolume(volume: number, muted: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const target = muted ? 0 : Math.max(0, Math.min(1, volume));
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.025);
  }

  setDeckGain(deck: MusicDeckId, value: number, rampSeconds = 0): void {
    if (!this.ctx) return;
    const node = deck === "A" ? this.deckGainA : this.deckGainB;
    if (!node) return;
    const bounded = Math.max(0, Math.min(1, value));
    const now = this.ctx.currentTime;
    node.gain.cancelScheduledValues(now);
    if (rampSeconds <= 0.005) {
      node.gain.setValueAtTime(bounded, now);
      return;
    }
    node.gain.setValueAtTime(node.gain.value, now);
    node.gain.linearRampToValueAtTime(bounded, now + rampSeconds);
  }

  readFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.attached) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  readWaveformData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.attached) return false;
    this.analyser.getByteTimeDomainData(target);
    return true;
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.attached = false;
    this.deckGainA = null;
    this.deckGainB = null;
    this.lowFilter = null;
    this.midFilter = null;
    this.highFilter = null;
    this.compressor = null;
    this.makeupGain = null;
    this.spatialDryGain = null;
    this.spatialWetGain = null;
    this.masterGain = null;
    this.analyser = null;
  }
}
