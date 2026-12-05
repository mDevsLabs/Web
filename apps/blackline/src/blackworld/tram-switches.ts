/**
 * ============================================================================
 * SYSTÈME INTELLIGENT D'AIGUILLAGE & D'ENCLENCHEMENT TRAMWAY T1/T2/T3 (PUR TS)
 * ============================================================================
 *
 * Façonnage spécialisé au-dessus du moteur déterministe `RailInterlockingController` :
 *  - Pilote les aiguillages du tronc commun T1/T2 (z = 0) et des raccordements T3 ;
 *  - Applique la priorité stricte Voie Principale > Voie Secondaire, l'exclusion
 *    mutuelle sur section partagée et le verrouillage mécanique sous rame ;
 *  - Autorise la bascule manuelle `[X]` par le conducteur joueur sur les bifurcations
 *    divergentes libres (`T1 ↔ T2 ↔ T3`).
 */

import {
  RailInterlockingController,
  type RailSwitchSpec,
} from './rail-interlocking.ts';
import {
  projectPointOnTrack,
  type TramDirection,
  type TramLineId,
  type TramNetworkData,
  type TramSwitchSpec,
} from './tram-layout.ts';
import type { TramSignalAspect } from './tram-physics.ts';

export type SwitchPosition = TramLineId;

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
  /** Position animée des lames mobiles : 0 = voie principale (droit), 1 = voie secondaire (dévié). */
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
  sharedSectionBusy?: boolean;
  yieldingToMain?: boolean;
}

export interface SwitchTransferResult {
  switchId: string;
  targetLineId: TramLineId;
  targetDirection: TramDirection;
  targetS: number;
}

function toRailSwitchSpec(sw: TramSwitchSpec): RailSwitchSpec {
  const primaryLine: TramLineId = sw.primaryLineId ?? 'T1';
  const secondaryLine: TramLineId = sw.secondaryLineId ?? 'T2';
  return {
    id: sw.id,
    label: sw.label,
    network: 'tram',
    kind: sw.kind,
    x: sw.x,
    y: sw.y ?? 0,
    z: sw.z,
    yaw: sw.yaw,
    divergeSign: sw.divergeSign,
    primaryBranch: {
      lineId: primaryLine,
      direction: sw.t1Direction,
      s: sw.t1S,
    },
    secondaryBranch: {
      lineId: secondaryLine,
      direction: sw.t2Direction,
      s: sw.t2S,
    },
    sharedSectionId: sw.sharedSectionId,
    conflictGroup: sw.conflictGroup,
    holdDistance: 14,
  };
}

export class TramSwitchController {
  readonly states: SwitchRuntimeState[];
  private readonly core: RailInterlockingController;

  constructor(specs: readonly TramSwitchSpec[]) {
    this.core = new RailInterlockingController(specs.map(toRailSwitchSpec), {
      approachDist: 68,
      lockBefore: 16,
      lockAfter: 24,
      bladeSpeed: 2.4,
    });
    this.states = specs.map((spec) => ({
      spec,
      position: spec.primaryLineId ?? 'T1',
      bladeLerp: 0,
      lockedByUnitId: null,
      priorityUnitId: null,
      manualOverride: null,
    }));
  }

  private syncStates(): void {
    for (let i = 0; i < this.states.length; i++) {
      const dst = this.states[i];
      const src = this.core.states[i];
      dst.position = src.positionLineId as SwitchPosition;
      dst.bladeLerp = src.bladeLerp;
      dst.lockedByUnitId = src.lockedByUnitId;
      dst.priorityUnitId = src.priorityUnitId;
      dst.manualOverride = src.manualOverrideRole
        ? ((src.manualOverrideRole === 'primary'
            ? src.spec.primaryBranch.lineId
            : src.spec.secondaryBranch.lineId) as SwitchPosition)
        : null;
    }
  }

  get trunkOwnerLine(): TramLineId | null {
    const owner =
      this.core.getConflictOwnerLine('trunk-z0-eastbound') ??
      this.core.getConflictOwnerLine('trunk-z0-westbound');
    return (owner as TramLineId | null) ?? null;
  }

  update(dt: number, units: readonly SwitchUnitProbe[]): void {
    this.core.update(dt, units);
    this.syncStates();
  }

  signalForUnit(u: SwitchUnitProbe): { aspect: TramSignalAspect; distToSignal: number } {
    return this.core.signalForUnit(u);
  }

  toggleUpcomingForPlayer(u: SwitchUnitProbe): { ok: boolean; reason?: string; state?: SwitchRuntimeState } {
    const res = this.core.toggleUpcomingForPlayer(u);
    this.syncStates();
    if (!res.ok || !res.state) return { ok: false, reason: res.reason };
    const idx = this.core.states.indexOf(res.state);
    return { ok: true, state: idx >= 0 ? this.states[idx] : undefined };
  }

  checkDynamicBranchTransfer(
    u: SwitchUnitProbe,
    prevS: number,
    newS: number
  ): SwitchTransferResult | null {
    const res = this.core.checkDynamicBranchTransfer(u, prevS, newS);
    this.syncStates();
    if (!res) return null;
    return {
      switchId: res.switchId,
      targetLineId: res.targetLineId as TramLineId,
      targetDirection: res.targetDirection,
      targetS: res.targetS,
    };
  }

  upcomingSwitchForUnit(u: SwitchUnitProbe): UpcomingSwitchHud | null {
    const up = this.core.upcomingSwitchForUnit(u);
    if (!up) return null;
    return {
      id: up.id,
      label: up.label,
      dist: up.dist,
      position: up.positionLineId as SwitchPosition,
      locked: up.locked,
      canToggle: up.canToggle,
      kind: up.kind,
      sharedSectionBusy: up.sharedSectionBusy,
      yieldingToMain: up.yieldingToMain,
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
  ownerLine: 'T1' | 'T2' | null;
}

const DIAMOND_APPROACH = 78;
const DIAMOND_LOCK_BEFORE = 28;
const DIAMOND_LOCK_AFTER = 28;

/**
 * Enclenchement ferroviaire des 3 croisements perpendiculaires T1 × T2 :
 * attribue l'exclusivité de traversée à une seule ligne à la fois (priorité
 * à T1 en cas d'arrivée simultanée) et retient l'autre ligne en amont jusqu'à libération.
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
      let t1Approach = false;
      let t2Approach = false;

      for (const u of units) {
        if (u.isDepotSiding || (u.lineId !== 'T1' && u.lineId !== 'T2')) continue;
        const cS = z.sByLineDir[u.lineId][u.direction];
        const sign = u.reverser < 0 ? -1 : 1;
        const delta = (cS - u.s) * sign;
        if (delta >= -DIAMOND_LOCK_AFTER && delta <= DIAMOND_LOCK_BEFORE) {
          if (u.lineId === 'T1') t1Locked = true;
          else t2Locked = true;
        }
        if (delta > 0 && delta <= DIAMOND_APPROACH) {
          if (u.lineId === 'T1') t1Approach = true;
          else t2Approach = true;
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
        z.ownerLine = t1Approach ? 'T1' : t2Approach ? 'T2' : null;
      }
    }
  }

  /** Retourne un signal d'arrêt + distance libre maximale si la rame approche un croisement occupé par l'autre ligne. */
  signalForUnit(u: SwitchUnitProbe): { aspect: TramSignalAspect; distToStopLine: number } {
    if (u.isDepotSiding || (u.lineId !== 'T1' && u.lineId !== 'T2')) {
      return { aspect: 'proceed', distToStopLine: 250 };
    }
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
