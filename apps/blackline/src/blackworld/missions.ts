import { distance, seeded } from '../math.ts';
import type { DistrictId, Vec2 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { type BlackWorldDifficulty, scaleReward, scaleTimeLimit } from './difficulty.ts';
import { DISTRICTS } from './districts.ts';

import {
  type ActiveMissionState,
  type BonusObjectiveKind,
  CAMPAIGN_CHAPTERS,
  type CampaignChapter,
  campaignChapterOf,
  type ChapterCompletion,
  DEFAULT_STEALTH_ALERT,
  INTERACTIVE_OBJECTIVE_KINDS,
  type MissionDefinition,
  type MissionEventOutcome,
  type MissionGrade,
  type MissionHudSnapshot,
  type MissionStepSpec,
  buildCampaignMissions,
} from "./mission-catalog.ts";
import { buildSideMissions, generateContracts } from "./mission-contracts.ts";
export * from "./mission-catalog.ts";
export * from "./mission-contracts.ts";

export class MissionManager {
  readonly campaign: MissionDefinition[];
  readonly sideMissions: MissionDefinition[];
  completedCampaignIds = new Set<string>();
  completedSideIds = new Set<string>();
  claimedChapters = new Set<string>();
  missionGrades: Record<string, MissionGrade> = {};
  contractsCompleted = 0;
  active: ActiveMissionState | null = null;
  availableContracts: MissionDefinition[] = [];
  /** Synchronisée par le contrôleur : délais et primes affichés/appliqués. */
  difficulty: BlackWorldDifficulty = 'normal';
  private contractSeed = 1;

  constructor(private readonly city: BlackowlCityData) {
    this.campaign = buildCampaignMissions(city);
    this.sideMissions = buildSideMissions(city);
    this.availableContracts = generateContracts('owl', city, this.contractSeed);
  }

  init(
    savedCompleted?: string[],
    savedContractsCompleted = 0,
    district: DistrictId = 'owl',
    savedSideCompleted?: string[],
    savedGrades?: Record<string, MissionGrade>,
    savedClaimedChapters?: string[]
  ): void {
    this.completedCampaignIds = new Set(savedCompleted ?? []);
    this.completedSideIds = new Set(savedSideCompleted ?? []);
    this.claimedChapters = new Set(
      (savedClaimedChapters ?? []).filter((id) => CAMPAIGN_CHAPTERS.some((chapter) => chapter.id === id))
    );
    this.missionGrades = { ...(savedGrades ?? {}) };
    this.contractsCompleted = Math.max(0, savedContractsCompleted);
    this.contractSeed = 1 + this.contractsCompleted;
    this.availableContracts = generateContracts(district, this.city, this.contractSeed);
    this.active = null;
    const nextCampaign = this.nextCampaignMission();
    if (nextCampaign) {
      this.startMission(nextCampaign);
    }
  }

  nextCampaignMission(): MissionDefinition | null {
    return this.campaign.find((m) => !this.completedCampaignIds.has(m.id)) ?? null;
  }

  chapterFor(missionId: string): CampaignChapter | null {
    return campaignChapterOf(missionId);
  }

  /** Déverrouillage strictement séquentiel : chaque opération exige les précédentes. */
  isCampaignMissionUnlocked(missionId: string): boolean {
    const index = this.campaign.findIndex((mission) => mission.id === missionId);
    if (index < 0) return false;
    for (let i = 0; i < index; i++) {
      if (!this.completedCampaignIds.has(this.campaign[i].id)) return false;
    }
    return true;
  }

  chapterMissions(chapterId: string): MissionDefinition[] {
    const chapter = CAMPAIGN_CHAPTERS.find((entry) => entry.id === chapterId);
    if (!chapter) return [];
    return chapter.missionIds
      .map((id) => this.campaign.find((mission) => mission.id === id))
      .filter((mission): mission is MissionDefinition => !!mission);
  }

  chapterProgress(chapterId: string): number {
    return this.chapterMissions(chapterId).filter((mission) => this.completedCampaignIds.has(mission.id)).length;
  }

  chapterCompleted(chapterId: string): boolean {
    const missions = this.chapterMissions(chapterId);
    return missions.length > 0 && missions.every((mission) => this.completedCampaignIds.has(mission.id));
  }

  /** Grade agrégé : or seulement si les trois opérations sont en or, etc. */
  chapterGrade(chapterId: string): MissionGrade | null {
    if (!this.chapterCompleted(chapterId)) return null;
    const grades = this.chapterMissions(chapterId).map((mission) => this.missionGrades[mission.id]);
    if (grades.every((grade) => grade === 'gold')) return 'gold';
    if (grades.every((grade) => grade === 'gold' || grade === 'silver')) return 'silver';
    return 'bronze';
  }

  chapterRewardBwOf(chapter: CampaignChapter): number {
    return scaleReward(chapter.rewardBw, this.difficulty);
  }

  chapterRewardXpOf(chapter: CampaignChapter): number {
    return scaleReward(chapter.rewardXp, this.difficulty, 10);
  }

  refreshContracts(district: DistrictId): void {
    this.contractSeed++;
    this.availableContracts = generateContracts(district, this.city, this.contractSeed);
  }

  /** Délai de la mission ajusté à la difficulté (undefined = sans chrono). */
  timeLimitOf(def: MissionDefinition): number | undefined {
    return def.timeLimitSec === undefined ? undefined : scaleTimeLimit(def.timeLimitSec, this.difficulty);
  }

  /** Primes affichées, identiques à celles versées par le contrôleur. */
  rewardBwOf(def: MissionDefinition): number {
    return scaleReward(def.rewardBw, this.difficulty);
  }

  rewardXpOf(def: MissionDefinition): number {
    return scaleReward(def.rewardXp, this.difficulty, 10);
  }

  startMission(def: MissionDefinition): void {
    this.active = {
      def,
      stepIndex: 0,
      progress: 0,
      remainingSec: this.timeLimitOf(def) ?? null,
      elapsedSec: 0,
      civilianHarmed: false,
      headshots: 0,
      collectedPoints: [],
      stealthArmed: false,
    };
    // L'étape 0 doit être honorée dès l'acceptation (embuscade/escorte VIP) :
    // le contrôleur ne voyait `spawnAmbush` qu'au passage `step_advanced`.
    this.pendingInitialStep = true;
  }

  private pendingInitialStep = false;

  /**
   * Renvoie (une seule fois) l'étape 0 d'une mission fraîchement acceptée.
   *
   * Le contrôleur l'utilise pour déclencher l'embuscade et l'escorte VIP de
   * l'étape initiale, qui n'étaient auparavant traités qu'au `step_advanced`.
   */
  consumeInitialStep(): MissionStepSpec | null {
    if (!this.pendingInitialStep) return null;
    this.pendingInitialStep = false;
    return this.active ? (this.active.def.steps[0] ?? null) : null;
  }

  acceptContract(contractId: string): MissionDefinition | null {
    const found = this.availableContracts.find((c) => c.id === contractId);
    if (!found) return null;
    this.startMission(found);
    return found;
  }

  selectCampaignMission(missionId: string): MissionDefinition | null {
    const found = this.campaign.find((m) => m.id === missionId);
    if (!found) return null;
    if (!this.completedCampaignIds.has(found.id) && !this.isCampaignMissionUnlocked(found.id)) return null;
    this.startMission(found);
    return found;
  }

  selectSideMission(missionId: string): MissionDefinition | null {
    const found = this.sideMissions.find((m) => m.id === missionId);
    if (!found) return null;
    this.startMission(found);
    return found;
  }

  abandonActive(): void {
    this.active = null;
  }

  currentStep(): MissionStepSpec | null {
    if (!this.active) return null;
    return this.active.def.steps[this.active.stepIndex] ?? null;
  }

  /** Position cible active (prochain point non scanné ou `targetPos` de l'étape). */
  activeTargetPos(): Vec2 | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st) return null;
    if (st.targetPoints && st.targetPoints.length > 0) {
      for (let i = 0; i < st.targetPoints.length; i++) {
        if (!this.active.collectedPoints.includes(i)) {
          return st.targetPoints[i];
        }
      }
      return st.targetPoints[0];
    }
    return st.targetPos ?? null;
  }

  /** Props 3D à afficher pour l'étape courante : caches à détruire ou charges à désamorcer, hors points déjà traités. */
  activeObjectiveProps(): { kind: 'cache' | 'charge'; points: Vec2[] } | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st?.targetPoints?.length) return null;
    const kind = st.kind === 'destroy_cache' ? 'cache' : st.kind === 'disarm_charges' ? 'charge' : null;
    if (!kind) return null;
    const points = st.targetPoints.filter((_, i) => !this.active!.collectedPoints.includes(i));
    return points.length ? { kind, points } : null;
  }

  /** Vérifie si le joueur peut déclencher une interaction de mission `[E]` à sa position. */
  canInteractObjective(playerPos: Vec2): { label: string; sublabel: string } | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st || !INTERACTIVE_OBJECTIVE_KINDS.has(st.kind)) return null;
    const target = this.activeTargetPos();
    if (!target) return null;
    const radius = st.targetRadius ?? 4.8;
    if (distance(playerPos, target) > radius) return null;
    return {
      label: st.interactLabel ?? st.label.replace(/\s*\[E\]/i, ''),
      sublabel: `OBJECTIF MISSION · ${this.active.def.title}`,
    };
  }

  /** Déclenche l'interaction `[E]` d'un scan d'indice, sabotage de brouilleur ou reconnaissance. */
  tryInteractObjective(playerPos: Vec2): MissionEventOutcome | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st || !INTERACTIVE_OBJECTIVE_KINDS.has(st.kind)) return null;
    const radius = st.targetRadius ?? 4.8;

    if (st.targetPoints && st.targetPoints.length > 0) {
      for (let i = 0; i < st.targetPoints.length; i++) {
        if (this.active.collectedPoints.includes(i)) continue;
        if (distance(playerPos, st.targetPoints[i]) <= radius) {
          this.active.collectedPoints.push(i);
          this.active.progress = Math.min(st.targetCount, this.active.collectedPoints.length);
          if (this.active.progress >= st.targetCount) {
            return this.advanceOrComplete();
          }
          return null;
        }
      }
      return null;
    }

    if (st.targetPos && distance(playerPos, st.targetPos) <= radius) {
      this.active.progress = Math.min(st.targetCount, this.active.progress + 1);
      if (this.active.progress >= st.targetCount) {
        return this.advanceOrComplete();
      }
    }
    return null;
  }

  /**
   * Caches à détruire (`destroy_cache`) : un souffle de rayon `radius` centré en `origin` détruit chaque
   * point de l'étape qu'il atteint. Renvoie le nombre de caches détruites par ce souffle.
   */
  recordBlast(origin: Vec2, radius: number): { destroyed: number; outcome: MissionEventOutcome | null } {
    const none = { destroyed: 0, outcome: null };
    if (!this.active) return none;
    const st = this.currentStep();
    if (!st || st.kind !== 'destroy_cache' || !st.targetPoints?.length) return none;
    let destroyed = 0;
    const reach = Math.min(radius, st.targetRadius ?? radius);
    for (let i = 0; i < st.targetPoints.length; i++) {
      if (this.active.collectedPoints.includes(i)) continue;
      if (distance(origin, st.targetPoints[i]) <= reach) {
 this.active.collectedPoints.push(i);
        destroyed++;
      }
    }
    if (destroyed === 0) return none;
    this.active.progress = Math.min(st.targetCount, this.active.collectedPoints.length);
    return { destroyed, outcome: this.active.progress >= st.targetCount ? this.advanceOrComplete() : null };
  }

  recordCivilianHarm(): void {
    if (this.active) this.active.civilianHarmed = true;
  }

  recordHeadshot(): void {
    if (this.active) this.active.headshots += 1;
  }

  private evaluateBonus(cur: ActiveMissionState): { status: 'active' | 'met' | 'failed'; met: boolean } | null {
    const bonus = cur.def.bonusObjective;
    if (!bonus) return null;
    if (bonus.kind === 'no_civilian_harm') {
      return cur.civilianHarmed ? { status: 'failed', met: false } : { status: 'met', met: true };
    }
    if (bonus.kind === 'fast_clear') {
      const limit = bonus.targetSec ?? 120;
      return cur.elapsedSec <= limit ? { status: 'met', met: true } : { status: 'failed', met: false };
    }
    if (bonus.kind === 'precision_headshot') {
      return cur.headshots >= 1 ? { status: 'met', met: true } : { status: 'active', met: false };
    }
    return null;
  }

  private computeCompletionGrade(cur: ActiveMissionState, bonusMet: boolean): MissionGrade {
    if (bonusMet && !cur.civilianHarmed) {
      const limit = this.timeLimitOf(cur.def);
      const fastEnough = limit === undefined || cur.elapsedSec <= limit * 0.78;
      return fastEnough ? 'gold' : 'silver';
    }
    if (bonusMet || !cur.civilianHarmed) return 'silver';
    return 'bronze';
  }

  private advanceOrComplete(): MissionEventOutcome {
    const cur = this.active!;
    cur.stepIndex++;
    cur.progress = 0;
    cur.collectedPoints = [];
    cur.stealthArmed = false;
    if (cur.stepIndex >= cur.def.steps.length) {
      const finished = cur.def;
      const bonusEval = this.evaluateBonus(cur);
      const bonusMet = bonusEval?.met ?? false;
      const grade = this.computeCompletionGrade(cur, bonusMet);
      const mul = grade === 'gold' ? 1.3 : grade === 'silver' ? 1.15 : 1;

      const prevRank =
        this.missionGrades[finished.id] === 'gold'
          ? 3
          : this.missionGrades[finished.id] === 'silver'
            ? 2
            : this.missionGrades[finished.id] === 'bronze'
              ? 1
              : 0;
      const newRank = grade === 'gold' ? 3 : grade === 'silver' ? 2 : 1;
      if (newRank >= prevRank) this.missionGrades[finished.id] = grade;
      // Rejouer une mission de campagne/secondaire déjà accomplie ne redonne
      // PAS de prime : sans cette garde, le bouton « REJOUER » dupliquait BW/XP
      // à l'infini. Les contrats (id unique par graine) restent récompensés.
      const replay = prevRank > 0 && (finished.kind === 'campaign' || finished.kind === 'side');
      let totalBw = replay ? 0 : Math.round(finished.rewardBw * mul);
      let totalXp = replay ? 0 : Math.round(finished.rewardXp * mul);

      const chapter = finished.kind === 'campaign' ? campaignChapterOf(finished.id) : null;
      let chapterCompletion: ChapterCompletion | undefined;
      if (finished.kind === 'campaign') {
        this.completedCampaignIds.add(finished.id);
        if (chapter && !this.claimedChapters.has(chapter.id) && this.chapterCompleted(chapter.id)) {
          const aggregateGrade = this.chapterGrade(chapter.id) ?? 'bronze';
          const chapterBw = Math.round(this.chapterRewardBwOf(chapter) * mul);
          const chapterXp = Math.round(this.chapterRewardXpOf(chapter) * mul);
          this.claimedChapters.add(chapter.id);
          totalBw += chapterBw;
          totalXp += chapterXp;
          chapterCompletion = {
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            title: chapter.title,
            debrief: chapter.debrief,
            grade: aggregateGrade,
            rewardBw: chapterBw,
            rewardXp: chapterXp,
          };
        }
      } else if (finished.kind === 'side') {
        this.completedSideIds.add(finished.id);
      } else {
        this.contractsCompleted++;
        this.refreshContracts(finished.district);
      }
      this.active = null;
      // Les opérations s'enchaînent dans un chapitre, jamais entre chapitres :
      // le joueur doit lire le débrief et lancer lui-même le chapitre suivant.
      const chapterEnded = !!chapter && chapter.missionIds[chapter.missionIds.length - 1] === finished.id;
      if (finished.kind === 'campaign' && !chapterEnded) {
        const nextCamp = this.nextCampaignMission();
        if (nextCamp) this.startMission(nextCamp);
      }
      return { kind: 'completed', mission: finished, grade, bonusMet, totalBw, totalXp, chapter: chapterCompletion };
    }
    return {
      kind: 'step_advanced',
      mission: cur.def,
      nextStep: cur.def.steps[cur.stepIndex],
    };
  }

  /**
   * `alert` : niveau d'alerte courant (0..10). Une étape `stealth_reach` s'arme quand l'alerte est
   * sous le seuil ; une fois armée, repasser au-dessus fait échouer la mission (joueur repéré).
   */
  step(dt: number, playerPos: Vec2, activeBuildingId?: string | null, alert = 0, vip?: { pos: Vec2; alive: boolean }): MissionEventOutcome | null {
    if (!this.active) return null;
    this.active.elapsedSec += dt;
    if (this.active.remainingSec !== null) {
      this.active.remainingSec -= dt;
      if (this.active.remainingSec <= 0) {
        const failed = this.active.def;
        this.active = null;
        return { kind: 'failed', mission: failed, reason: 'timeout' };
      }
    }

    const st = this.currentStep();
    if (!st) return null;

    if (st.kind === 'reach_location') {
      const hitBuilding = !!st.targetBuildingId && activeBuildingId === st.targetBuildingId;
      const hitRadius =
        !!st.targetPos && distance(playerPos, st.targetPos) <= (st.targetRadius ?? 12);
      if (hitBuilding || hitRadius) {
        return this.advanceOrComplete();
      }
    } else if (st.kind === 'escort_vip') {
      // L'escorte n'est validée que si l'émissaire est VIVANT et parvenu dans
      // la zone : la seule arrivée du joueur ne suffit plus (le VIP pouvait
      // mourir sans faire échouer la mission).
      if (!vip || !vip.alive) {
        const failed = this.active.def;
        this.active = null;
        return { kind: 'failed', mission: failed, reason: 'vip_lost' };
      }
      if (st.targetPos && distance(vip.pos, st.targetPos) <= (st.targetRadius ?? 12)) {
        return this.advanceOrComplete();
      }
    } else if (st.kind === 'stealth_reach' && st.targetPos) {
      const limit = st.maxAlert ?? DEFAULT_STEALTH_ALERT;
      if (alert <= limit) {
 this.active.stealthArmed = true;
      } else if (this.active.stealthArmed) {
        const failed = this.active.def;
        this.active = null;
        return { kind: 'failed', mission: failed, reason: 'detected' };
      }
      if (distance(playerPos, st.targetPos) <= (st.targetRadius ?? 8) && alert <= limit) {
        return this.advanceOrComplete();
      }
    } else if (st.kind === 'hold_zone' && st.targetPos) {
      if (distance(playerPos, st.targetPos) <= (st.targetRadius ?? 12)) {
        this.active.progress = Math.min(st.targetCount, this.active.progress + dt);
        if (this.active.progress >= st.targetCount) {
          return this.advanceOrComplete();
        }
      }
    }
    return null;
  }

  recordEvent(
    kind:
      | 'dialogue'
      | 'eliminate_hostiles'
      | 'down_aircraft'
      | 'scan_clues'
      | 'sabotage_relay'
      | 'recon_landmark'
      | 'destroy_cache',
    delta = 1
  ): MissionEventOutcome | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st || st.kind !== kind) return null;
    this.active.progress = Math.min(st.targetCount, this.active.progress + delta);
    if (this.active.progress >= st.targetCount) {
      return this.advanceOrComplete();
    }
    return null;
  }

  snapshot(playerPos: Vec2): MissionHudSnapshot | null {
    if (!this.active) return null;
    const st = this.currentStep();
    if (!st) return null;
    const targetPos = this.activeTargetPos();
    const d = targetPos ? Math.round(distance(playerPos, targetPos)) : null;
    const bonusEval = this.evaluateBonus(this.active);
    const chapter = this.active.def.chapter ? campaignChapterOf(this.active.def.id) : null;
    return {
      id: this.active.def.id,
      kind: this.active.def.kind,
      chapter: this.active.def.chapter,
      chapterTitle: chapter?.title ?? null,
      operation: this.active.def.operation ?? null,
      chapterOperations: chapter?.missionIds.length ?? null,
      difficulty: this.active.def.difficulty,
      title: this.active.def.title,
      stepLabel: st.label,
      stepIndex: this.active.stepIndex + 1,
      totalSteps: this.active.def.steps.length,
      progress: st.kind === 'hold_zone' ? Math.floor(this.active.progress) : Math.round(this.active.progress),
      targetCount: st.targetCount,
      objectiveKind: st.kind,
      targetPos,
      distanceM: d,
      remainingSec: this.active.remainingSec !== null ? Math.max(0, Math.ceil(this.active.remainingSec)) : null,
      bonusLabel: this.active.def.bonusObjective?.label ?? null,
      bonusStatus: bonusEval?.status ?? null,
      rewardBw: this.rewardBwOf(this.active.def),
      rewardXp: this.rewardXpOf(this.active.def),
      district: this.active.def.district,
    };
  }
}
