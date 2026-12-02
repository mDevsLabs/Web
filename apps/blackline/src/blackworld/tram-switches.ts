/**
 * ============================================================================
 * SYSTÈME INTELLIGENT D'AIGUILLAGE & D'ENCLENCHEMENT FERROVIAIRE (PUR TS)
 * ============================================================================
 *
 * Pilote les 4 appareils de voie motorisés reliant le tronc commun central
 * T1/T2 (z = 0, x = -240..+240) aux branches de la Ligne T2 Express :
 *  - Verrouillage mécanique sous rame (impossible de manœuvrer une lame tant
 *    qu'une rame de 23,6 m occupe la zone d'aiguillage [-24 m .. +16 m]) ;
 *  - Arbitrage automatique de priorité sur les aiguillages convergents :
 *    la rame prioritaire reçoit voie libre, la rame concurrente reçoit un
 *    signal R17 « ARRÊT » et patiente avant la pointe d'aiguille ;
 *  - Orientation automatique selon la ligne pour les rames IA ;
 *  - Bascule manuelle `[A]` / bouton HUD pour le conducteur joueur avant une
 *    bifurcation divergente, permettant de passer dynamiquement de T1 à T2
 *    (et inversement) en franchissant l'aiguillage !
 */

import { projectPointOnTrack, type TramDirection, type TramLineId, type TramNetworkData, type TramSwitchSpec } from './tram-layout.ts';
import type { TramSignalAspect } from './tram-physics.ts';

export type SwitchPosition = TramLineId; // 'T1' = voie droite, 'T2' = branche déviée

export interface SwitchUnitProbe {
  id: string;
  lineId: TramLineId;
  direction: TramDirection;
  s: number;
  speed: number;
  isDepotSiding: boolean;
  isPlayerDriver: boolean;
  reverser: -1 | 0 | 1;
}

export interface SwitchRuntimeState {
  spec: TramSwitchSpec;
  position: SwitchPosition;
  /** Position animée des lames mobiles : 0 = T1 (droit), 1 = T2 (dévié). */
  bladeLerp: number;
  lockedByUnitId: string | null;
  priorityUnitId: string | null;
  manualOverride: SwitchPosition | null;
}

export interface UpcomingSwitchHud {
  id: string;
  label: string;
  dist: number;
  position: SwitchPosition;
  locked: boolean;
  canToggle: boolean;
  kind: 'converging' | 'diverging';
}

export interface SwitchTransferResult {
  switchId: string;
  targetLineId: TramLineId;
  targetDirection: TramDirection;
  targetS: number;
}

const APPROACH_DIST = 82;
const LOCK_BEFORE = 22;
const LOCK_AFTER = 28;
const BLADE_SPEED = 2.4;

/** Calcule l'abscisse d'aiguille correspondante si la rame circule sur une des 2 branches de cet aiguillage. */
function switchSForUnit(sw: TramSwitchSpec, u: SwitchUnitProbe): number | null {
  if (u.isDepotSiding || u.reverser < 0) return null;
  if (u.lineId === 'T1' && u.direction === sw.t1Direction) return sw.t1S;
  if (u.lineId === 'T2' && u.direction === sw.t2Direction) return sw.t2S;
  return null;
}

export class TramSwitchController {
  readonly states: SwitchRuntimeState[];
  /** Ligne disposant actuellement de l'exclusivité sur le tronc commun central z = 0 (null = libre). */
  trunkOwnerLine: TramLineId | null = null;
  private readonly trunkIntervals: {
    T1: Record<TramDirection, { entryS: number; exitS: number; entrySwitchId: string }>;
    T2: Record<TramDirection, { entryS: number; exitS: number; entrySwitchId: string }>;
  } | null = null;

  constructor(specs: readonly TramSwitchSpec[]) {
    this.states = specs.map((spec) => ({
      spec,
      position: 'T1',
      bladeLerp: 0,
      lockedByUnitId: null,
      priorityUnitId: null,
      manualOverride: null,
    }));

    const ws = specs.find((s) => s.id === 'sw-west-south');
    const es = specs.find((s) => s.id === 'sw-east-south');
    const en = specs.find((s) => s.id === 'sw-east-north');
    const wn = specs.find((s) => s.id === 'sw-west-north');
    if (ws && es && en && wn) {
      this.trunkIntervals = {
        T1: {
          outbound: { entryS: en.t1S, exitS: wn.t1S, entrySwitchId: en.id },
          inbound: { entryS: ws.t1S, exitS: es.t1S, entrySwitchId: ws.id },
        },
        T2: {
          outbound: { entryS: ws.t2S, exitS: es.t2S, entrySwitchId: ws.id },
          inbound: { entryS: en.t2S, exitS: wn.t2S, entrySwitchId: en.id },
        },
      };
    }
  }

  /** Vérifie si une rame occupe (ou engage déjà) le tronc commun central z = 0. */
  private isUnitInTrunk(u: SwitchUnitProbe): boolean {
    if (!this.trunkIntervals || u.isDepotSiding) return false;
    const iv = this.trunkIntervals[u.lineId][u.direction];
    const lo = Math.min(iv.entryS, iv.exitS) - LOCK_BEFORE;
    const hi = Math.max(iv.entryS, iv.exitS) + LOCK_AFTER;
    return u.s >= lo && u.s <= hi;
  }

  /** Met à jour l'enclenchement, les verrouillages, priorités et l'animation des lames mobiles. */
  update(dt: number, units: readonly SwitchUnitProbe[]): void {
    // 1. Exclusivité stricte du tronc commun z = 0 : T1 et T2 ne circulent jamais simultanément dessus.
    if (this.trunkIntervals) {
      let t1Occupying = false;
      let t2Occupying = false;
      let bestApproachLine: TramLineId | null = null;
      let bestApproachDelta = Infinity;

      for (const u of units) {
        if (u.isDepotSiding) continue;
        // Une rame abandonnée à l'arrêt complet ne monopolise pas indéfiniment la voie opposée, sauf si conduite par le joueur ou en service IA
        const activeUnit = u.isPlayerDriver || Math.abs(u.speed) > 0.05 || u.id.startsWith('ai-');
        if (activeUnit && this.isUnitInTrunk(u)) {
          if (u.lineId === 'T1') t1Occupying = true;
          else t2Occupying = true;
        }
        const iv = this.trunkIntervals[u.lineId][u.direction];
        const delta = iv.entryS - u.s;
        if (delta > 0 && delta <= APPROACH_DIST && delta < bestApproachDelta) {
          bestApproachDelta = delta;
          bestApproachLine = u.lineId;
        }
      }

      if (this.trunkOwnerLine === 'T1' && t1Occupying) {
        this.trunkOwnerLine = 'T1';
      } else if (this.trunkOwnerLine === 'T2' && t2Occupying) {
        this.trunkOwnerLine = 'T2';
      } else if (t1Occupying && !t2Occupying) {
        this.trunkOwnerLine = 'T1';
      } else if (t2Occupying && !t1Occupying) {
        this.trunkOwnerLine = 'T2';
      } else if (!t1Occupying && !t2Occupying) {
        this.trunkOwnerLine = bestApproachLine;
      }
    }

    for (const st of this.states) {
      const sw = st.spec;
      let lockedUnit: { u: SwitchUnitProbe; delta: number } | null = null;
      const approaching: { u: SwitchUnitProbe; delta: number }[] = [];

      for (const u of units) {
        const swS = switchSForUnit(sw, u);
        if (swS === null) continue;
        const delta = swS - u.s;
        if (delta >= -LOCK_AFTER && delta <= LOCK_BEFORE) {
          if (!lockedUnit || Math.abs(delta) < Math.abs(lockedUnit.delta)) {
            lockedUnit = { u, delta };
          }
        }
        if (delta > -LOCK_AFTER && delta <= APPROACH_DIST) {
          approaching.push({ u, delta });
        }
      }

      if (lockedUnit) {
        // Verrouillage mécanique absolu sous rame : la lame reste figée jusqu'à libération complète
        st.lockedByUnitId = lockedUnit.u.id;
        st.priorityUnitId = lockedUnit.u.id;
        if (!st.manualOverride || lockedUnit.u.isPlayerDriver === false) {
          st.position = lockedUnit.u.lineId;
        }
      } else {
        st.lockedByUnitId = null;
        if (approaching.length === 0) {
          st.priorityUnitId = null;
          st.manualOverride = null;
        } else {
          // Sur un aiguillage convergent vers le tronc commun, priorité absolue à la ligne propriétaire du tronc commun
          approaching.sort((a, b) => {
            if (sw.kind === 'converging' && this.trunkOwnerLine) {
              const aOwn = a.u.lineId === this.trunkOwnerLine ? 0 : 1;
              const bOwn = b.u.lineId === this.trunkOwnerLine ? 0 : 1;
              if (aOwn !== bOwn) return aOwn - bOwn;
            }
            return a.delta - b.delta;
          });
          const winner = approaching[0].u;
          st.priorityUnitId = winner.id;

          if (sw.kind === 'diverging' && winner.isPlayerDriver && st.manualOverride) {
            st.position = st.manualOverride;
          } else {
            st.position = winner.lineId;
            if (!winner.isPlayerDriver) st.manualOverride = null;
          }
        }
      }

      // Mouvement fluide des lames mobiles d'aiguille
      const targetLerp = st.position === 'T2' ? 1 : 0;
      const step = BLADE_SPEED * dt;
      if (st.bladeLerp < targetLerp) st.bladeLerp = Math.min(targetLerp, st.bladeLerp + step);
      else if (st.bladeLerp > targetLerp) st.bladeLerp = Math.max(targetLerp, st.bladeLerp - step);
    }
  }

  /** Retourne le signal ferroviaire R17 imposé par les aiguillages et le tronc commun devant la rame `u`. */
  signalForUnit(u: SwitchUnitProbe): { aspect: TramSignalAspect; distToSignal: number } {
    let worstAspect: TramSignalAspect = 'proceed';
    let bestDist = 200;

    // Retenue stricte en amont du tronc commun z = 0 tant que l'autre ligne l'occupe
    if (this.trunkIntervals && !u.isDepotSiding && u.reverser >= 0 && this.trunkOwnerLine && this.trunkOwnerLine !== u.lineId) {
      const iv = this.trunkIntervals[u.lineId][u.direction];
      const delta = iv.entryS - u.s;
      if (delta > 2 && delta <= APPROACH_DIST + 16) {
        const distToStopLine = Math.max(0, delta - 18);
        worstAspect = 'stop';
        bestDist = Math.min(bestDist, distToStopLine);
      }
    }

    for (const st of this.states) {
      const swS = switchSForUnit(st.spec, u);
      if (swS === null) continue;
      const delta = swS - u.s;
      if (delta <= 2 || delta > APPROACH_DIST) continue;

      const distToStopLine = Math.max(0, delta - 16);
      const blockedByOther = st.priorityUnitId !== null && st.priorityUnitId !== u.id;
      const bladeMismatch =
        st.spec.kind === 'converging' &&
        st.position !== u.lineId &&
        st.lockedByUnitId !== null &&
        st.lockedByUnitId !== u.id;

      if (blockedByOther || bladeMismatch) {
        if (distToStopLine < bestDist) {
          bestDist = distToStopLine;
          worstAspect = 'stop';
        }
      } else if (delta < 38 && worstAspect === 'proceed') {
        bestDist = Math.min(bestDist, distToStopLine);
        worstAspect = 'caution';
      }
    }
    return { aspect: worstAspect, distToSignal: bestDist };
  }

  /** Permet au conducteur joueur de basculer manuellement le prochain aiguillage divergent (`[A]`). */
  toggleUpcomingForPlayer(u: SwitchUnitProbe): { ok: boolean; reason?: string; state?: SwitchRuntimeState } {
    let best: { st: SwitchRuntimeState; delta: number } | null = null;
    for (const st of this.states) {
      if (st.spec.kind !== 'diverging') continue;
      const swS = switchSForUnit(st.spec, u);
      if (swS === null) continue;
      const delta = swS - u.s;
      if (delta >= 6 && delta <= 82) {
        if (!best || delta < best.delta) best = { st, delta };
      }
    }
    if (!best) {
      return { ok: false, reason: 'Aucun aiguillage manœuvrable à proximité (< 80 m).' };
    }
    if (best.st.lockedByUnitId !== null) {
      return { ok: false, reason: 'Aiguillage verrouillé : une rame occupe déjà la zone !' };
    }
    const nextPos: SwitchPosition = best.st.position === 'T1' ? 'T2' : 'T1';
    best.st.position = nextPos;
    best.st.manualOverride = nextPos;
    return { ok: true, state: best.st };
  }

  /**
   * Détecte si la rame du joueur vient de franchir une pointe d'aiguillage divergente
   * orientée vers l'autre ligne, et retourne la voie cible exacte pour basculer dynamiquement !
   */
  checkDynamicBranchTransfer(
    u: SwitchUnitProbe,
    prevS: number,
    newS: number
  ): SwitchTransferResult | null {
    if (!u.isPlayerDriver || u.isDepotSiding || u.reverser < 0) return null;
    for (const st of this.states) {
      const sw = st.spec;
      if (sw.kind !== 'diverging') continue;
      const swS = switchSForUnit(sw, u);
      if (swS === null) continue;
      if (prevS <= swS && newS > swS && st.position !== u.lineId) {
        const overshoot = newS - swS;
        const targetLineId = st.position;
        const targetDirection = targetLineId === 'T1' ? sw.t1Direction : sw.t2Direction;
        const targetS = (targetLineId === 'T1' ? sw.t1S : sw.t2S) + overshoot;
        st.manualOverride = null;
        return {
          switchId: sw.id,
          targetLineId,
          targetDirection,
          targetS,
        };
      }
    }
    return null;
  }

  /** Retourne l'aiguillage imminent devant la rame pour l'affichage HUD pupitre. */
  upcomingSwitchForUnit(u: SwitchUnitProbe): UpcomingSwitchHud | null {
    let best: { st: SwitchRuntimeState; delta: number } | null = null;
    for (const st of this.states) {
      const swS = switchSForUnit(st.spec, u);
      if (swS === null) continue;
      const delta = swS - u.s;
      if (delta >= 0 && delta <= 88) {
        if (!best || delta < best.delta) best = { st, delta };
      }
    }
    if (!best) return null;
    const st = best.st;
    return {
      id: st.spec.id,
      label: st.spec.label,
      dist: Math.round(best.delta),
      position: st.position,
      locked: st.lockedByUnitId !== null && st.lockedByUnitId !== u.id,
      canToggle: st.spec.kind === 'diverging' && best.delta >= 6 && st.lockedByUnitId === null,
      kind: st.spec.kind,
    };
  }
}

/** Les 3 croisements perpendiculaires à niveau entre la Ligne T1 et la Ligne T2 Express. */
export const T1_T2_DIAMOND_CROSSINGS: readonly { id: string; x: number; z: number }[] = [
  { id: 'diamond-ne', x: 360, z: -240 },
  { id: 'diamond-sw', x: -240, z: 240 },
  { id: 'diamond-se', x: 240, z: 240 },
];

interface DiamondCrossingZone {
  id: string;
  x: number;
  z: number;
  sByLineDir: {
    T1: Record<TramDirection, number>;
    T2: Record<TramDirection, number>;
  };
  ownerLine: TramLineId | null;
}

const DIAMOND_APPROACH = 78;
const DIAMOND_LOCK_BEFORE = 28;
const DIAMOND_LOCK_AFTER = 28;

/**
 * Enclenchement ferroviaire des 3 croisements perpendiculaires T1 × T2 :
 * attribue l'exclusivité de traversée à une seule ligne à la fois et retient
 * l'autre ligne nettement en amont jusqu'à libération complète de la zone.
 */
export class TramDiamondInterlock {
  readonly zones: DiamondCrossingZone[];

  constructor(network: TramNetworkData) {
    this.zones = T1_T2_DIAMOND_CROSSINGS.map((c) => ({
      id: c.id,
      x: c.x,
      z: c.z,
      sByLineDir: {
        T1: {
          outbound: projectPointOnTrack(network.lines.T1.outbound, c.x, c.z).s,
          inbound: projectPointOnTrack(network.lines.T1.inbound, c.x, c.z).s,
        },
        T2: {
          outbound: projectPointOnTrack(network.lines.T2.outbound, c.x, c.z).s,
          inbound: projectPointOnTrack(network.lines.T2.inbound, c.x, c.z).s,
        },
      },
      ownerLine: null,
    }));
  }

  update(units: readonly SwitchUnitProbe[]): void {
    for (const z of this.zones) {
      let t1Locked = false;
      let t2Locked = false;
      let closestLine: TramLineId | null = null;
      let closestDelta = Infinity;

      for (const u of units) {
        if (u.isDepotSiding) continue;
        const cS = z.sByLineDir[u.lineId][u.direction];
        const sign = u.reverser < 0 ? -1 : 1;
        const delta = (cS - u.s) * sign;
        if (delta >= -DIAMOND_LOCK_AFTER && delta <= DIAMOND_LOCK_BEFORE) {
          if (u.lineId === 'T1') t1Locked = true;
          else t2Locked = true;
        }
        if (delta > 0 && delta <= DIAMOND_APPROACH && delta < closestDelta) {
          closestDelta = delta;
          closestLine = u.lineId;
        }
      }

      if (z.ownerLine === 'T1' && t1Locked) {
        z.ownerLine = 'T1';
      } else if (z.ownerLine === 'T2' && t2Locked) {
        z.ownerLine = 'T2';
      } else if (t1Locked && !t2Locked) {
        z.ownerLine = 'T1';
      } else if (t2Locked && !t1Locked) {
        z.ownerLine = 'T2';
      } else if (!t1Locked && !t2Locked) {
        z.ownerLine = closestLine;
      }
    }
  }

  /** Retourne un signal d'arrêt + distance libre maximale si la rame approche un croisement occupé par l'autre ligne. */
  signalForUnit(u: SwitchUnitProbe): { aspect: TramSignalAspect; distToStopLine: number } {
    if (u.isDepotSiding) return { aspect: 'proceed', distToStopLine: 250 };
    let aspect: TramSignalAspect = 'proceed';
    let bestStop = 250;
    const sign = u.reverser < 0 ? -1 : 1;

    for (const z of this.zones) {
      if (!z.ownerLine || z.ownerLine === u.lineId) continue;
      const cS = z.sByLineDir[u.lineId][u.direction];
      const delta = (cS - u.s) * sign;
      if (delta > 0 && delta <= DIAMOND_APPROACH) {
        const stopDist = Math.max(0, delta - 22);
        if (stopDist < bestStop) {
          bestStop = stopDist;
          aspect = 'stop';
        }
      }
    }
    return { aspect, distToStopLine: bestStop };
  }
}
