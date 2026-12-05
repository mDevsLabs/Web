/**
 * ============================================================================
 * MOTEUR UNIFIÉ D'ENCLENCHEMENT & D'AIGUILLAGES FERROVIAIRES (PUR TS)
 * ============================================================================
 *
 * Pilote de manière déterministe tous les appareils de voie motorisés du réseau
 * ferroviaire de Blackline — Tramways (`T1`/`T2`/`T3`) et Métros (`M1`/`M2`/`M3`) :
 *  1. Voie principale prioritaire par défaut (`primaryBranch`) sur la voie
 *     secondaire (`secondaryBranch`) à chaque convergence ;
 *  2. Voie secondaire cède le passage devant un signal lumineux `stop` (R17 / Carré Rouge) ;
 *  3. Section partagée exclusive (`sharedSectionId`) : un seul véhicule autorisé
 *     à la fois sur toute la section critique (viaducs étroits, troncs partagés,
 *     raccordements de service) ;
 *  4. Anti-conflit de trajectoires incompatibles (`conflictGroup`) : verrouillage
 *     croisé empêchant deux véhicules d'entrer simultanément sur des itinéraires sécants ;
 *  5. Verrouillage mécanique absolu sous rame + routage IA automatique selon la
 *     ligne/destination + bascule manuelle joueur `[X]` sur aiguillage divergent libre.
 */

import type { TramDirection, TramSignalAspect } from './tram-physics-types.ts';

export type RailNetworkKind = 'tram' | 'metro';
export type SwitchBranchRole = 'primary' | 'secondary';

export interface RailSwitchBranch {
  lineId: string;
  direction: TramDirection;
  s: number;
}

export interface RailSwitchSpec {
  id: string;
  label: string;
  network: RailNetworkKind;
  kind: 'converging' | 'diverging';
  x: number;
  y: number;
  z: number;
  yaw: number;
  divergeSign: 1 | -1;
  /** Voie principale bénéficiant de la priorité par défaut. */
  primaryBranch: RailSwitchBranch;
  /** Voie secondaire devant céder le passage à la voie principale. */
  secondaryBranch: RailSwitchBranch;
  /** Section partagée à occupation exclusive (ex. pont étroit ou raccordement M3). */
  sharedSectionId?: string;
  /** Groupe d'exclusion mutuelle entre aiguillages de trajectoires incompatibles. */
  conflictGroup?: string;
  /** Distance d'arrêt devant la pointe d'aiguille (m). */
  holdDistance?: number;
}

export interface RailUnitProbe {
  id: string;
  lineId: string;
  direction: TramDirection;
  s: number;
  speed: number;
  isDepotSiding: boolean;
  isPlayerDriver: boolean;
  reverser: -1 | 0 | 1;
}

export interface RailSwitchRuntimeState {
  spec: RailSwitchSpec;
  /** Identifiant de la ligne actuellement orientée par les lames (`primaryBranch.lineId` ou `secondaryBranch.lineId`). */
  positionLineId: string;
  /** Rôle actuellement actif ('primary' = droit, 'secondary' = dévié). */
  positionRole: SwitchBranchRole;
  /** Position animée des lames mobiles : 0 = voie principale (droit), 1 = voie secondaire (déviée). */
  bladeLerp: number;
  lockedByUnitId: string | null;
  priorityUnitId: string | null;
  priorityReason: 'clear' | 'main_priority' | 'shared_section' | 'conflict_lock' | 'under_train';
  manualOverrideRole: SwitchBranchRole | null;
}

export interface RailUpcomingSwitchHud {
  id: string;
  label: string;
  dist: number;
  positionLineId: string;
  positionRole: SwitchBranchRole;
  locked: boolean;
  canToggle: boolean;
  kind: 'converging' | 'diverging';
  sharedSectionBusy: boolean;
  yieldingToMain: boolean;
}

export interface RailBranchTransferResult {
  switchId: string;
  targetLineId: string;
  targetDirection: TramDirection;
  targetS: number;
}

interface MatchedSwitchUnit {
  u: RailUnitProbe;
  role: SwitchBranchRole;
  delta: number;
}

function matchUnitBranch(sw: RailSwitchSpec, u: RailUnitProbe): { role: SwitchBranchRole; s: number } | null {
  // Une rame en marche arrière doit AUSSI verrouiller mécaniquement la section
  // (sinon un autre convoi pouvait engager la même voie → collision).
  if (u.isDepotSiding) return null;
  if (u.lineId === sw.primaryBranch.lineId && u.direction === sw.primaryBranch.direction) {
    return { role: 'primary', s: sw.primaryBranch.s };
  }
  if (u.lineId === sw.secondaryBranch.lineId && u.direction === sw.secondaryBranch.direction) {
    return { role: 'secondary', s: sw.secondaryBranch.s };
  }
  return null;
}

export class RailInterlockingController {
  readonly states: RailSwitchRuntimeState[];
  private readonly approachDist: number;
  private readonly lockBefore: number;
  private readonly lockAfter: number;
  private readonly bladeSpeed: number;
  /** Occupant exclusif actuel par section partagée (`sharedSectionId -> unitId`). */
  private readonly sharedOwners = new Map<string, string>();
  /** Occupant exclusif actuel par groupe de conflit (`conflictGroup -> unitId`). */
  private readonly conflictOwners = new Map<string, string>();
  /** Ligne détenant actuellement chaque groupe de conflit (`conflictGroup -> lineId`). */
  private readonly conflictOwnerLines = new Map<string, string>();
  /** Emprise curviligne [minS, maxS] de chaque groupe de conflit par branche (`lineId:direction`). */
  private readonly conflictBranchSpans = new Map<string, Map<string, { minS: number; maxS: number }>>();

  constructor(
    specs: readonly RailSwitchSpec[],
    opts?: { approachDist?: number; lockBefore?: number; lockAfter?: number; bladeSpeed?: number }
  ) {
    this.approachDist = opts?.approachDist ?? 72;
    this.lockBefore = opts?.lockBefore ?? 18;
    this.lockAfter = opts?.lockAfter ?? 26;
    this.bladeSpeed = opts?.bladeSpeed ?? 2.4;

    this.states = specs.map((spec) => ({
      spec,
      positionLineId: spec.primaryBranch.lineId,
      positionRole: 'primary',
      bladeLerp: 0,
      lockedByUnitId: null,
      priorityUnitId: null,
      priorityReason: 'clear',
      manualOverrideRole: null,
    }));

    for (const spec of specs) {
      if (!spec.conflictGroup) continue;
      let byBranch = this.conflictBranchSpans.get(spec.conflictGroup);
      if (!byBranch) {
        byBranch = new Map();
        this.conflictBranchSpans.set(spec.conflictGroup, byBranch);
      }
      for (const b of [spec.primaryBranch, spec.secondaryBranch]) {
        const bKey = `${b.lineId}:${b.direction}`;
        const cur = byBranch.get(bKey);
        if (!cur) byBranch.set(bKey, { minS: b.s, maxS: b.s });
        else {
          cur.minS = Math.min(cur.minS, b.s);
          cur.maxS = Math.max(cur.maxS, b.s);
        }
      }
    }
  }

  getConflictOwnerLine(conflictGroup: string): string | null {
    return this.conflictOwnerLines.get(conflictGroup) ?? null;
  }

  /**
   * Met à jour l'enclenchement ferroviaire déterministe :
   * 1) Verrouillage mécanique sous rame et libération des sections partagées ;
   * 2) Attribution stricte des priorités (Voie Principale > Voie Secondaire,
   *    exclusion mutuelle par `sharedSectionId` et `conflictGroup`) ;
   * 3) Animation fluide des lames mobiles.
   */
  update(dt: number, units: readonly RailUnitProbe[]): void {
    // Étape A : recenser verrouillages physiques et approches pour chaque aiguillage
    const perSwitch = this.states.map((st) => {
      let locked: MatchedSwitchUnit | null = null;
      const approaching: MatchedSwitchUnit[] = [];
      for (const u of units) {
        const m = matchUnitBranch(st.spec, u);
        if (!m) continue;
        const delta = m.s - u.s;
        if (delta >= -this.lockAfter && delta <= this.lockBefore) {
          if (!locked || Math.abs(delta) < Math.abs(locked.delta)) {
            locked = { u, role: m.role, delta };
          }
        }
        if (delta > -this.lockAfter && delta <= this.approachDist) {
          approaching.push({ u, role: m.role, delta });
        }
      }
      return { st, locked, approaching };
    });

    // Étape B : mettre à jour les détenteurs exclusifs de sections partagées et groupes de conflit
    const activeSharedCandidates = new Map<string, MatchedSwitchUnit[]>();
    const activeConflictCandidates = new Map<string, (MatchedSwitchUnit & { inSpan: boolean })[]>();

    for (const item of perSwitch) {
      const { spec } = item.st;
      if (spec.sharedSectionId) {
        const list = activeSharedCandidates.get(spec.sharedSectionId) ?? [];
        for (const a of item.approaching) list.push(a);
        activeSharedCandidates.set(spec.sharedSectionId, list);
      }
      if (spec.conflictGroup) {
        const list = activeConflictCandidates.get(spec.conflictGroup) ?? [];
        for (const a of item.approaching) list.push({ ...a, inSpan: a.delta <= this.lockBefore });
        activeConflictCandidates.set(spec.conflictGroup, list);
      }
    }

    // Inclut les véhicules déjà engagés à l'intérieur d'un tronc commun entre aiguillage d'entrée et de sortie
    for (const [group, byBranch] of this.conflictBranchSpans) {
      const list = activeConflictCandidates.get(group) ?? [];
      const seen = new Set(list.map((c) => c.u.id));
      for (const u of units) {
        if (u.isDepotSiding || seen.has(u.id)) continue;
        const span = byBranch.get(`${u.lineId}:${u.direction}`);
        if (!span) continue;
        if (u.s >= span.minS - this.lockAfter && u.s <= span.maxS + this.lockBefore) {
          const sw = this.states.find((s) => s.spec.conflictGroup === group)?.spec;
          const role: SwitchBranchRole = sw?.secondaryBranch.lineId === u.lineId ? 'secondary' : 'primary';
          list.push({ u, role, delta: 0, inSpan: true });
          seen.add(u.id);
        }
      }
      activeConflictCandidates.set(group, list);
    }

    const resolveExclusiveOwner = (
      map: Map<string, string>,
      candidatesByKey: Map<string, (MatchedSwitchUnit & { inSpan?: boolean })[]>,
      lineMap?: Map<string, string>
    ) => {
      for (const [key, list] of candidatesByKey) {
        if (list.length === 0) {
          map.delete(key);
          lineMap?.delete(key);
          continue;
        }
        const prevOwner = map.get(key);
        const prevCand = prevOwner ? list.find((c) => c.u.id === prevOwner) : undefined;
        if (prevCand) {
          lineMap?.set(key, prevCand.u.lineId);
          // Maintient l'exclusivité tant que le véhicule détenteur n'a pas dégagé la section
          continue;
        }
        // Déterministe : engagé physiquement > voie principale > plus proche > id lexicographique
        list.sort((a, b) => {
          const aEng = a.inSpan || a.delta <= this.lockBefore ? 0 : 1;
          const bEng = b.inSpan || b.delta <= this.lockBefore ? 0 : 1;
          if (aEng !== bEng) return aEng - bEng;
          if (a.role !== b.role) return a.role === 'primary' ? -1 : 1;
          if (Math.abs(a.delta - b.delta) > 1.5) return a.delta - b.delta;
          return a.u.id.localeCompare(b.u.id);
        });
        map.set(key, list[0].u.id);
        lineMap?.set(key, list[0].u.lineId);
      }
      for (const key of [...map.keys()]) {
        if (!candidatesByKey.has(key)) {
          map.delete(key);
          lineMap?.delete(key);
        }
      }
    };

    resolveExclusiveOwner(this.sharedOwners, activeSharedCandidates);
    resolveExclusiveOwner(this.conflictOwners, activeConflictCandidates, this.conflictOwnerLines);

    // Étape C : décision finale par aiguillage + animation lames
    for (const { st, locked, approaching } of perSwitch) {
      const sw = st.spec;
      const sharedOwner = sw.sharedSectionId ? this.sharedOwners.get(sw.sharedSectionId) ?? null : null;
      const conflictOwner = sw.conflictGroup ? this.conflictOwners.get(sw.conflictGroup) ?? null : null;

      if (locked) {
        st.lockedByUnitId = locked.u.id;
        st.priorityUnitId = locked.u.id;
        st.priorityReason = 'under_train';
        if (!st.manualOverrideRole || !locked.u.isPlayerDriver) {
          st.positionRole = locked.role;
          st.positionLineId = locked.role === 'primary' ? sw.primaryBranch.lineId : sw.secondaryBranch.lineId;
        }
      } else {
        st.lockedByUnitId = null;
        if (approaching.length === 0) {
          st.priorityUnitId = null;
          st.priorityReason = 'clear';
          st.manualOverrideRole = null;
        } else {
          // Tri déterministe :
          // 1) Détenteur de section partagée / groupe de conflit prioritaire
          // 2) En convergence : Voie Principale prioritaire par défaut (sauf si secondaire déjà à < 18 m)
          // 3) Plus proche de la pointe d'aiguille
          approaching.sort((a, b) => {
            if (sharedOwner) {
              if (a.u.id === sharedOwner && b.u.id !== sharedOwner) return -1;
              if (b.u.id === sharedOwner && a.u.id !== sharedOwner) return 1;
            }
            if (conflictOwner) {
              if (a.u.id === conflictOwner && b.u.id !== conflictOwner) return -1;
              if (b.u.id === conflictOwner && a.u.id !== conflictOwner) return 1;
            }
            if (sw.kind === 'converging' && a.role !== b.role) {
              const aCommitted = a.delta <= this.lockBefore + 2;
              const bCommitted = b.delta <= this.lockBefore + 2;
              if (aCommitted !== bCommitted) return aCommitted ? -1 : 1;
              return a.role === 'primary' ? -1 : 1;
            }
            if (Math.abs(a.delta - b.delta) > 0.5) return a.delta - b.delta;
            return a.u.id.localeCompare(b.u.id);
          });

          const winner = approaching[0];
          const conflictLine = sw.conflictGroup ? this.conflictOwnerLines.get(sw.conflictGroup) ?? null : null;
          // Si une section partagée ou un groupe de conflit est détenu par une autre ligne hors de cet aiguillage, bloque ici !
          if (sharedOwner && sharedOwner !== winner.u.id) {
            st.priorityUnitId = sharedOwner;
            st.priorityReason = 'shared_section';
          } else if (conflictOwner && conflictOwner !== winner.u.id && conflictLine !== null && conflictLine !== winner.u.lineId) {
            st.priorityUnitId = conflictOwner;
            st.priorityReason = 'conflict_lock';
          } else {
            st.priorityUnitId = winner.u.id;
            st.priorityReason =
              approaching.length > 1 && sw.kind === 'converging' && winner.role === 'primary'
                ? 'main_priority'
                : 'clear';

            if (sw.kind === 'diverging' && winner.u.isPlayerDriver && st.manualOverrideRole) {
              st.positionRole = st.manualOverrideRole;
            } else {
              st.positionRole = winner.role;
              if (!winner.u.isPlayerDriver) st.manualOverrideRole = null;
            }
            st.positionLineId =
              st.positionRole === 'primary' ? sw.primaryBranch.lineId : sw.secondaryBranch.lineId;
          }
        }
      }

      // Animation douce des lames mobiles d'aiguille
      const targetLerp = st.positionRole === 'secondary' ? 1 : 0;
      const step = this.bladeSpeed * dt;
      if (st.bladeLerp < targetLerp) st.bladeLerp = Math.min(targetLerp, st.bladeLerp + step);
      else if (st.bladeLerp > targetLerp) st.bladeLerp = Math.max(targetLerp, st.bladeLerp - step);
    }
  }

  /** Retourne le signal ferroviaire R17 / Carré Rouge imposé par les aiguillages devant `u`. */
  signalForUnit(u: RailUnitProbe): { aspect: TramSignalAspect; distToSignal: number } {
    let worstAspect: TramSignalAspect = 'proceed';
    let bestDist = 220;

    for (const st of this.states) {
      const m = matchUnitBranch(st.spec, u);
      if (!m) continue;
      const delta = m.s - u.s;
      if (delta <= 2 || delta > this.approachDist) continue;

      const hold = st.spec.holdDistance ?? 15;
      const distToStopLine = Math.max(0, delta - hold);
      const blockedByPriority = st.priorityUnitId !== null && st.priorityUnitId !== u.id;
      const blockedByShared =
        st.spec.sharedSectionId !== undefined &&
        this.sharedOwners.get(st.spec.sharedSectionId) !== undefined &&
        this.sharedOwners.get(st.spec.sharedSectionId) !== u.id;
      const conflictLine = st.spec.conflictGroup ? this.conflictOwnerLines.get(st.spec.conflictGroup) : undefined;
      const blockedByConflict =
        st.spec.conflictGroup !== undefined &&
        this.conflictOwners.get(st.spec.conflictGroup) !== undefined &&
        this.conflictOwners.get(st.spec.conflictGroup) !== u.id &&
        conflictLine !== undefined &&
        conflictLine !== u.lineId;
      const bladeMismatch =
        st.spec.kind === 'converging' &&
        st.positionRole !== m.role &&
        st.lockedByUnitId !== null &&
        st.lockedByUnitId !== u.id;

      if (blockedByPriority || blockedByShared || blockedByConflict || bladeMismatch) {
        if (distToStopLine < bestDist) {
          bestDist = distToStopLine;
          worstAspect = 'stop';
        }
      } else if (delta < 40 && worstAspect === 'proceed') {
        bestDist = Math.min(bestDist, distToStopLine);
        worstAspect = 'caution';
      }
    }
    return { aspect: worstAspect, distToSignal: bestDist };
  }

  /** Bascule manuelle `[X]` par le conducteur joueur sur le prochain aiguillage divergent libre. */
  toggleUpcomingForPlayer(u: RailUnitProbe): { ok: boolean; reason?: string; state?: RailSwitchRuntimeState } {
    let best: { st: RailSwitchRuntimeState; delta: number } | null = null;
    for (const st of this.states) {
      if (st.spec.kind !== 'diverging') continue;
      const m = matchUnitBranch(st.spec, u);
      if (!m) continue;
      const delta = m.s - u.s;
      if (delta >= 6 && delta <= 88) {
        if (!best || delta < best.delta) best = { st, delta };
      }
    }
    if (!best) {
      return { ok: false, reason: 'Aucun aiguillage manœuvrable à proximité (< 85 m).' };
    }
    if (best.st.lockedByUnitId !== null) {
      return { ok: false, reason: 'Aiguillage verrouillé : une rame occupe déjà la zone !' };
    }
    const sw = best.st.spec;
    if (sw.conflictGroup && this.conflictOwners.get(sw.conflictGroup) && this.conflictOwners.get(sw.conflictGroup) !== u.id) {
      return { ok: false, reason: 'Conflit d’itinéraire : voie prioritaire réservée par une autre rame.' };
    }
    const nextRole: SwitchBranchRole = best.st.positionRole === 'primary' ? 'secondary' : 'primary';
    best.st.positionRole = nextRole;
    best.st.positionLineId = nextRole === 'primary' ? sw.primaryBranch.lineId : sw.secondaryBranch.lineId;
    best.st.manualOverrideRole = nextRole;
    return { ok: true, state: best.st };
  }

  /** Détecte le franchissement d'une bifurcation divergente orientée vers l'autre branche. */
  checkDynamicBranchTransfer(
    u: RailUnitProbe,
    prevS: number,
    newS: number
  ): RailBranchTransferResult | null {
    if (!u.isPlayerDriver || u.isDepotSiding) return null;
    for (const st of this.states) {
      const sw = st.spec;
      if (sw.kind !== 'diverging') continue;
      const m = matchUnitBranch(sw, u);
      if (!m) continue;
      // Franchissement dans les DEUX sens (marche avant ET marche arrière) :
      // un joueur reculant à travers l'aiguillage restait sur la mauvaise voie.
      const forward = prevS <= m.s && newS > m.s;
      const backward = prevS >= m.s && newS < m.s;
      if ((forward || backward) && st.positionRole !== m.role) {
        const overshoot = newS - m.s; // signé : + en marche avant, − en marche arrière
        const targetBranch = st.positionRole === 'primary' ? sw.primaryBranch : sw.secondaryBranch;
        st.manualOverrideRole = null;
        return {
          switchId: sw.id,
          targetLineId: targetBranch.lineId,
          targetDirection: targetBranch.direction,
          targetS: targetBranch.s + overshoot,
        };
      }
    }
    return null;
  }

  /** Retourne l'état HUD de l'aiguillage imminent devant la rame. */
  upcomingSwitchForUnit(u: RailUnitProbe): RailUpcomingSwitchHud | null {
    let best: { st: RailSwitchRuntimeState; delta: number; role: SwitchBranchRole } | null = null;
    for (const st of this.states) {
      const m = matchUnitBranch(st.spec, u);
      if (!m) continue;
      const delta = m.s - u.s;
      if (delta >= 0 && delta <= 92) {
        if (!best || delta < best.delta) best = { st, delta, role: m.role };
      }
    }
    if (!best) return null;
    const { st, delta, role } = best;
    const sharedBusy =
      st.spec.sharedSectionId !== undefined &&
      this.sharedOwners.get(st.spec.sharedSectionId) !== undefined &&
      this.sharedOwners.get(st.spec.sharedSectionId) !== u.id;
    const yielding =
      st.priorityUnitId !== null && st.priorityUnitId !== u.id && role === 'secondary';
    return {
      id: st.spec.id,
      label: st.spec.label,
      dist: Math.round(delta),
      positionLineId: st.positionLineId,
      positionRole: st.positionRole,
      locked: st.lockedByUnitId !== null && st.lockedByUnitId !== u.id,
      canToggle: st.spec.kind === 'diverging' && delta >= 6 && st.lockedByUnitId === null && !sharedBusy,
      kind: st.spec.kind,
      sharedSectionBusy: sharedBusy,
      yieldingToMain: yielding,
    };
  }
}
