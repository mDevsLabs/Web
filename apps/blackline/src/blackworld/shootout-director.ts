/**
 * ============================================================================
 * DIRECTEUR DYNAMIQUE DE FUSILLADES — ÉVÈNEMENTS TEMPORAIRES & PRIMES
 * ============================================================================
 *
 * Chaque fusillade déclenchée dans Blackowl génère automatiquement :
 *  - Un évènement temporaire chronométré (45–80 s) avec balise 3D & radar ;
 *  - Une prime en BW + XP à la réussite ;
 *  - Un défi express bonus (ex. tir à la tête) ;
 *  - La progression automatique des quêtes (`fusillades_resolues`,
 *    `evenements_reussis`, `quartiers_securises`) et des succès.
 */

import type { DistrictId, Vec3 } from '../types.ts';
import { type BlackWorldDifficulty, scaleEnemyCount, scaleReward, scaleTimeLimit } from './difficulty.ts';
import { DISTRICTS } from './districts.ts';

export type ShootoutEventKind =
  | 'ambush'
  | 'protect_citizens'
  | 'bounty'
  | 'supply_drop';

export interface ActiveShootoutEvent {
  id: string;
  kind: ShootoutEventKind;
  title: string;
  description: string;
  district: DistrictId;
  position: Vec3;
  color: number;
  duration: number;
  remaining: number;
  targetCount: number;
  /** Identifiants des PNJ réellement recrutés pour cet évènement. */
  targetIds: number[];
  progress: number;
  holdSeconds: number;
  /** Durée de maintien requise dans la zone (ex. 8 s pour Largage contesté). */
  holdTargetSeconds: number;
  /** Vrai si un hostile conteste actuellement le périmètre de capture. */
  zoneContested?: boolean;
  /** Cible prioritaire désignée lors d'un évènement `bounty`. */
  bossTargetId?: number;
  bossLabel?: string;
  /** Citoyens désignés à protéger lors d'un évènement `protect_citizens`. */
  protectedIds: number[];
  protectedAlive: number;
  protectedInitial: number;
  statusDetail?: string;
  rewardBw: number;
  rewardXp: number;
  bonusText: string;
  bonusDone: boolean;
  bonusBw: number;
  completed: boolean;
  failed: boolean;
}

export interface ShootoutOutcome {
  event: ActiveShootoutEvent;
  victory: boolean;
  totalBw: number;
  totalXp: number;
}

const EVENT_TEMPLATES: {
  kind: ShootoutEventKind;
  title: string;
  description: string;
  color: number;
  duration: number;
  targetCount: number;
  holdTargetSeconds: number;
  rewardBw: number;
  rewardXp: number;
  bonusText: string;
  bonusBw: number;
}[] = [
  {
    kind: 'ambush',
    title: 'EMBUSCADE DE SECTEUR',
    description: 'Déjouez le contournement tactique des hostiles à couvert.',
    color: 0xff7b42,
    duration: 65,
    targetCount: 3,
    holdTargetSeconds: 0,
    rewardBw: 145,
    rewardXp: 320,
    bonusText: 'Bonus +55 BW : 1 tir à la tête pendant l’embuscade',
    bonusBw: 55,
  },
  {
    kind: 'protect_citizens',
    title: 'ESCORTE & PROTECTION CIVILE',
    description: 'Protégez les habitants désignés avec les secouristes et repoussez les assaillants.',
    color: 0x6ce8a8,
    duration: 75,
    targetCount: 3,
    holdTargetSeconds: 0,
    rewardBw: 175,
    rewardXp: 380,
    bonusText: 'Bonus +75 BW : tous les civils protégés indemnes (ou tir tête)',
    bonusBw: 75,
  },
  {
    kind: 'bounty',
    title: 'PRIME SUR CIBLE PRIORITAIRE',
    description: 'Éliminez le chef blindé de faction et dispersez sa garde rapprochée.',
    color: 0xf0c954,
    duration: 65,
    targetCount: 3,
    holdTargetSeconds: 0,
    rewardBw: 180,
    rewardXp: 390,
    bonusText: 'Bonus +70 BW : élimination du chef par tir à la tête',
    bonusBw: 70,
  },
  {
    kind: 'supply_drop',
    title: 'LARGAGE TACTIQUE CONTESTÉ',
    description: 'Maintenez la zone de caisse 8 s sans hostile (ou neutralisez l’escouade).',
    color: 0xc29eff,
    duration: 75,
    targetCount: 3,
    holdTargetSeconds: 8,
    rewardBw: 165,
    rewardXp: 350,
    bonusText: 'Bonus +65 BW : sécuriser la caisse sans perte de temps',
    bonusBw: 65,
  },
];

export class ShootoutDirector {
  active: ActiveShootoutEvent | null = null;
  shootoutHeat = 0;
  cooldown = 0;
  /** Synchronisée par le contrôleur : durée, cibles et primes des prochains évènements. */
  difficulty: BlackWorldDifficulty = 'normal';
  private seq = 0;

  /** Signale un échange de tirs dans Blackowl : augmente la tension et déclenche un évènement. */
  registerGunfire(
    pos: Vec3,
    district: DistrictId,
    intensity = 1
  ): ActiveShootoutEvent | null {
    this.shootoutHeat = Math.min(10, this.shootoutHeat + intensity);
    if (this.active || this.cooldown > 0) return null;
    if (this.shootoutHeat >= 2) {
      return this.triggerEvent(pos, district);
    }
    return null;
  }

  /** Déclenche immédiatement un évènement temporaire (ex. via dialogue citoyen ou fusillade). */
  triggerEvent(
    pos: Vec3,
    district: DistrictId,
    preferredKind?: ShootoutEventKind
  ): ActiveShootoutEvent {
    const tpl = preferredKind
      ? (EVENT_TEMPLATES.find((t) => t.kind === preferredKind) ?? EVENT_TEMPLATES[0])
      : EVENT_TEMPLATES[this.seq % EVENT_TEMPLATES.length];
    this.seq += 1;
    const dangerMult = 1 + DISTRICTS[district].dangerLevel * 0.15;
    const duration = scaleTimeLimit(tpl.duration, this.difficulty);
    const ev: ActiveShootoutEvent = {
      id: `bw-ev-${this.seq}`,
      kind: tpl.kind,
      title: `${tpl.title} · ${DISTRICTS[district].short}`,
      description: tpl.description,
      district,
      position: { x: pos.x, y: 0, z: pos.z },
      color: tpl.color,
      duration,
      remaining: duration,
      targetCount: scaleEnemyCount(tpl.targetCount, this.difficulty),
      progress: 0,
      targetIds: [],
      holdSeconds: 0,
      holdTargetSeconds: tpl.holdTargetSeconds,
      protectedIds: [],
      protectedAlive: 0,
      protectedInitial: 0,
      rewardBw: scaleReward(Math.round((tpl.rewardBw * dangerMult) / 5) * 5, this.difficulty),
      rewardXp: scaleReward(Math.round((tpl.rewardXp * dangerMult) / 10) * 10, this.difficulty, 10),
      bonusText: tpl.bonusText,
      bonusDone: false,
      bonusBw: scaleReward(tpl.bonusBw, this.difficulty),
      completed: false,
      failed: false,
    };
    this.active = ev;
    this.shootoutHeat = Math.max(this.shootoutHeat, 4);
    return ev;
  }

  /**
   * Appelé lorsqu'un hostile tombe pendant une fusillade. Seules les cibles
   * rattachées à l'évènement comptent, et une cible lointaine ne valide rien.
   */
  recordEnemyKill(
    victim: { id: number; x?: number; z?: number },
    headshot: boolean,
    byPlayer = true
  ): ShootoutOutcome | null {
    const ev = this.active;
    if (!ev || ev.completed || ev.failed) return null;
    if (ev.targetIds.length > 0 && !ev.targetIds.includes(victim.id)) return null;
    if (victim.x !== undefined && victim.z !== undefined) {
      const distance = Math.hypot(victim.x - ev.position.x, victim.z - ev.position.z);
      if (distance > 24) return null;
    }
    if (headshot && byPlayer) {
      if (ev.kind !== 'bounty' || !ev.bossTargetId || victim.id === ev.bossTargetId) {
        ev.bonusDone = true;
      }
    }
    ev.progress = Math.min(ev.targetCount, ev.progress + 1);
    // `protect_citizens` : sans civil désigné (protectedInitial === 0), le
    // bonus est réputé acquis à la neutralisation de l'escouade.
    if (ev.kind === 'protect_citizens' && (ev.protectedInitial === 0 || ev.protectedAlive >= ev.protectedInitial)) {
      if (ev.progress >= ev.targetCount) ev.bonusDone = true;
    }
    if (ev.progress >= ev.targetCount) {
      return this.resolve(true);
    }
    return null;
  }

  /** Met à jour le nombre de civils protégés encore vivants pendant `protect_citizens`. */
  recordProtectedCitizenState(aliveCount: number): ShootoutOutcome | null {
    const ev = this.active;
    if (!ev || ev.completed || ev.failed || ev.kind !== 'protect_citizens') return null;
    ev.protectedAlive = Math.max(0, aliveCount);
    ev.statusDetail = ev.protectedInitial > 0 ? `Civils protégés : ${ev.protectedAlive}/${ev.protectedInitial}` : undefined;
    if (ev.protectedInitial > 0 && ev.protectedAlive <= 0) {
      return this.resolve(false);
    }
    return null;
  }

  /** Avance le chronomètre de l'évènement et la capture de caisse (`supply_drop`) à chaque tick. */
  step(
    dt: number,
    playerPos: Vec3,
    hostilePositions: readonly { x: number; z: number }[] = []
  ): ShootoutOutcome | null {
    this.shootoutHeat = Math.max(0, this.shootoutHeat - dt * 0.35);
    this.cooldown = Math.max(0, this.cooldown - dt);
    const ev = this.active;
    if (!ev || ev.completed || ev.failed) return null;

    if (ev.kind === 'supply_drop' && ev.holdTargetSeconds > 0) {
      const dPlayer = Math.hypot(playerPos.x - ev.position.x, playerPos.z - ev.position.z);
      const contested = hostilePositions.some(
        (h) => Math.hypot(h.x - ev.position.x, h.z - ev.position.z) <= 7.0
      );
      ev.zoneContested = contested;
      if (dPlayer <= 7.5 && !contested) {
        ev.holdSeconds = Math.min(ev.holdTargetSeconds, ev.holdSeconds + dt);
        ev.statusDetail = `Sécurisation : ${ev.holdSeconds.toFixed(1)} / ${ev.holdTargetSeconds.toFixed(0)} s`;
        if (ev.holdSeconds >= ev.holdTargetSeconds) {
          ev.bonusDone = true;
          return this.resolve(true);
        }
      } else if (contested && dPlayer <= 9.5) {
        ev.statusDetail = 'Zone contestée : repoussez l’ennemi près de la caisse !';
      } else {
        ev.statusDetail = `Approchez la caisse (${Math.round(dPlayer)} m) · ${ev.holdSeconds.toFixed(1)}/${ev.holdTargetSeconds} s`;
      }
    } else if (ev.kind === 'bounty' && ev.bossLabel) {
      ev.statusDetail = `Cible : ${ev.bossLabel}`;
    }

    ev.remaining = Math.max(0, ev.remaining - dt);
    if (ev.remaining <= 0) {
      return this.resolve(false);
    }
    return null;
  }

  private resolve(victory: boolean): ShootoutOutcome {
    const ev = this.active!;
    ev.completed = victory;
    ev.failed = !victory;
    this.active = null;
    // 2 à 4 minutes entre deux évènements : une fusillade n'est pas un feu
    // d'artifice permanent.
    this.cooldown = victory ? 120 : 240;
    this.shootoutHeat = 0;
    const totalBw = victory ? ev.rewardBw + (ev.bonusDone ? ev.bonusBw : 0) : 0;
    const totalXp = victory ? ev.rewardXp : 0;
    return { event: ev, victory, totalBw, totalXp };
  }

  reset(): void {
    this.active = null;
    this.shootoutHeat = 0;
    this.cooldown = 0;
  }
}
