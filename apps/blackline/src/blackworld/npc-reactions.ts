/**
 * Réactions instantanées des PNJ (module pur) : esquive des véhicules,
 * panique des témoins et répliques contextuelles.
 */

export type NpcReactionEvent = 'carjacked' | 'near_miss' | 'run_over' | 'crash_nearby' | 'explosion' | 'gunfire';

export interface MovingBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Demi-largeur de la carrosserie (m). */
  halfW: number;
}

export interface DodgeDecision {
  /** Direction d'esquive normalisée (perpendiculaire à la trajectoire). */
  x: number;
  z: number;
  /** Urgence 0..1 (1 = impact imminent). */
  urgency: number;
  /** Temps avant le passage du véhicule au plus près (s). */
  time: number;
}

/**
 * Un piéton en (px, pz) doit-il s'écarter de ce véhicule ? Prévoit le point de
 * passage le plus proche sur `horizon` secondes ; ne réagit pas à un véhicule
 * lent ou qui s'éloigne.
 */
export function vehicleDodge(px: number, pz: number, v: MovingBody, horizon = 1.6): DodgeDecision | null {
  const speed = Math.hypot(v.vx, v.vz);
  if (!(speed > 3.5)) return null;
  const dx = px - v.x;
  const dz = pz - v.z;
  const t = (dx * v.vx + dz * v.vz) / (speed * speed);
  if (t < 0 || t > horizon) return null;
  // Écart latéral signé (> 0 : piéton à gauche de la trajectoire).
  const ux = v.vx / speed;
  const uz = v.vz / speed;
  const side = dx * uz - dz * ux;
  const clearance = v.halfW + 1.4;
  if (Math.abs(side) >= clearance) return null;
  const s = side >= 0 ? 1 : -1;
  return {
    x: uz * s,
    z: -ux * s,
    urgency: Math.min(1, (1 - t / horizon) * 0.6 + (1 - Math.abs(side) / clearance) * 0.4 + 0.1),
    time: t,
  };
}

/** Durée de panique (s) d'un civil selon l'évènement et sa distance. */
export function panicDuration(event: NpcReactionEvent, distance: number): number {
  const base: Record<NpcReactionEvent, number> = {
    carjacked: 16,
    run_over: 12,
    explosion: 14,
    crash_nearby: 6,
    gunfire: 9,
    near_miss: 3.5,
  };
  const reach: Record<NpcReactionEvent, number> = {
    carjacked: 18,
    run_over: 16,
    explosion: 34,
    crash_nearby: 14,
    gunfire: 30,
    near_miss: 2.5,
  };
  if (!(distance >= 0) || distance > reach[event]) return 0;
  return Math.round(base[event] * (1 - (distance / reach[event]) * 0.5) * 10) / 10;
}

const LINES: Record<NpcReactionEvent, readonly string[]> = {
  carjacked: [
    'Ma voiture ! Au voleur !',
    'Hé ! Rendez-moi mes clés !',
    'Non mais ça va pas ?! J’appelle la Sentinelle !',
    'Ma bagnole… J’ai même pas fini de la payer !',
  ],
  near_miss: ['Hé ! Regardez où vous roulez !', 'Mais il est malade, lui !', 'Le trottoir, c’est pour les piétons !'],
  run_over: ['Aïe ! Chauffard !', 'Appelez une ambulance !'],
  crash_nearby: ['Il y a eu un accident !', 'Quelqu’un est blessé ?'],
  explosion: ['Ça a explosé ! Tout le monde dehors !', 'Courez !'],
  gunfire: ['Des tirs ! À couvert !', 'Ils tirent ! Partez !'],
};

/** Réplique déterministe (le tirage 0..1 est fourni par l'appelant). */
export function reactionLine(event: NpcReactionEvent, roll: number): string {
  const pool = LINES[event];
  const i = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(roll) ? roll : 0) * pool.length)));
  return pool[i];
}
