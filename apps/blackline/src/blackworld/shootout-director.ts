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
  rewardBw: number;
  rewardXp: number;
  bonusText: string;
  bonusBw: number;
}[] = [
  {
    kind: 'ambush',
    title: 'EMBUSCADE DE SECTEUR',
    description: 'Neutralisez les hostiles engagés dans la fusillade.',
    color: 0xff7b42,
    duration: 65,
    targetCount: 3,
    rewardBw: 145,
    rewardXp: 320,
    bonusText: 'Bonus +55 BW : 1 tir à la tête pendant l’évènement',
    bonusBw: 55,
  },
  {
    kind: 'protect_citizens',
    title: 'DÉFENSE DES CITOYENS',
    description: 'Repoussez les escouades hostiles dispersées dans le quartier.',
    color: 0x6ce8a8,
    duration: 70,
    targetCount: 3,
    rewardBw: 165,
    rewardXp: 360,
    bonusText: 'Bonus +60 BW : 1 tir à la tête de précision',
    bonusBw: 60,
  },
  {
    kind: 'bounty',
    title: 'PRIME SUR CIBLE HOSTILE',
    description: 'Éliminez le commando de faction dispersé dans l’affrontement.',
    color: 0xf0c954,
    duration: 60,
    targetCount: 3,
    rewardBw: 155,
    rewardXp: 340,
    bonusText: 'Bonus +60 BW : élimination par tir à la tête',
    bonusBw: 60,
  },
  {
    kind: 'supply_drop',
    title: 'ACCROCHAGE DE SECTEUR',
    description: 'Neutralisez les opposants engagés à travers le secteur (3 éliminations).',
    color: 0xc29eff,
    duration: 70,
    targetCount: 3,
    rewardBw: 150,
    rewardXp: 320,
    bonusText: 'Bonus +50 BW : 1 tir à la tête pendant l’affrontement',
    bonusBw: 50,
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
    if (headshot && byPlayer) ev.bonusDone = true;
    ev.progress = Math.min(ev.targetCount, ev.progress + 1);
    if (ev.progress >= ev.targetCount) {
      return this.resolve(true);
    }
    return null;
  }

  /** Avance le chronomètre de l'évènement à chaque tick physique. */
  step(dt: number, _playerPos: Vec3): ShootoutOutcome | null {
    this.shootoutHeat = Math.max(0, this.shootoutHeat - dt * 0.35);
    this.cooldown = Math.max(0, this.cooldown - dt);
    const ev = this.active;
    if (!ev || ev.completed || ev.failed) return null;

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
