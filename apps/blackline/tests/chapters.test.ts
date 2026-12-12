import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import {
  CAMPAIGN_CHAPTERS,
  MissionManager,
  type MissionEventOutcome,
} from '../src/blackworld/missions.ts';
import { normalizeBlackWorldSave } from '../src/storage.ts';

const city = getBlackowlCity();
const manager = () => new MissionManager(city);

/** Termine l'opération active en empruntant le chemin léger de chaque type d'objectif. */
function finishActive(mm: MissionManager): MissionEventOutcome {
  let outcome: MissionEventOutcome | null = null;
  for (let guard = 0; mm.active && guard < 40; guard++) {
    const step = mm.currentStep();
    assert.ok(step, 'une étape doit rester disponible');
    const target = mm.activeTargetPos();
    switch (step.kind) {
      case 'reach_location':
      case 'stealth_reach':
        assert.ok(step.targetPos);
        outcome = mm.step(0.1, step.targetPos, null, 0);
        break;
      case 'escort_vip':
        assert.ok(step.targetPos);
        outcome = mm.step(0.1, step.targetPos, null, 0, { pos: step.targetPos, alive: true });
        break;
      case 'hold_zone':
        assert.ok(step.targetPos);
        outcome = mm.step(step.targetCount + 0.1, step.targetPos);
        break;
      case 'dialogue':
      case 'eliminate_hostiles':
      case 'down_aircraft':
        outcome = mm.recordEvent(step.kind, step.targetCount);
        break;
      case 'scan_clues':
      case 'sabotage_relay':
      case 'recon_landmark':
      case 'disarm_charges':
        assert.ok(target);
        outcome = mm.tryInteractObjective(target);
        break;
      case 'destroy_cache':
        assert.ok(target);
        outcome = mm.recordBlast(target, 8).outcome;
        break;
    }
    assert.notEqual(outcome?.kind, 'failed', `échec inattendu sur ${step.id}`);
    if (outcome?.kind === 'completed') return outcome;
  }
  assert.ok(outcome, 'une issue de mission est attendue');
  return outcome;
}

test('la saison 1 expose 4 chapitres de 3 opérations ordonnées', () => {
  const mm = manager();
  assert.equal(CAMPAIGN_CHAPTERS.length, 4);
  for (const [index, chapter] of CAMPAIGN_CHAPTERS.entries()) {
    assert.equal(chapter.number, index + 1);
    assert.equal(chapter.missionIds.length, 3);
    assert.equal(mm.chapterMissions(chapter.id).length, 3);
    assert.deepEqual(mm.chapterMissions(chapter.id).map((m) => m.operation), [1, 2, 3]);
    assert.ok(chapter.rewardBw > 0 && chapter.rewardXp > 0);
    assert.ok(chapter.briefing.length > 0 && chapter.debrief.length > 0);
  }
});

test('le déverrouillage est strictement séquentiel et une opération validée reste rejouable', () => {
  const mm = manager();
  mm.init();
  assert.equal(mm.active?.def.id, 'camp-1-owl');
  assert.equal(mm.isCampaignMissionUnlocked('camp-1-owl'), true);
  assert.equal(mm.isCampaignMissionUnlocked('camp-2-sylva'), false);
  assert.equal(mm.selectCampaignMission('camp-2-sylva'), null);
  assert.equal(mm.selectCampaignMission('camp-4-apex'), null);

  finishActive(mm);
  assert.equal(mm.active?.def.id, 'camp-2-sylva', 'l’opération suivante du même chapitre s’enchaîne');
  assert.equal(mm.isCampaignMissionUnlocked('camp-3-givremur'), false);
  assert.equal(mm.selectCampaignMission('camp-1-owl')?.id, 'camp-1-owl', 'le rejeu est autorisé');
});

test('un chapitre verse sa prime une seule fois, avec le grade agrégé des opérations', () => {
  const mm = manager();
  mm.init();
  const chapter = CAMPAIGN_CHAPTERS[0];
  let outcome = finishActive(mm);
  assert.equal(outcome.chapter, undefined, 'le chapitre reste ouvert après la première opération');
  outcome = finishActive(mm);
  assert.equal(outcome.chapter, undefined, 'le chapitre reste ouvert après la deuxième opération');
  outcome = finishActive(mm);

  assert.equal(outcome.mission.id, 'camp-3-givremur');
  assert.equal(mm.active, null, 'aucun enchaînement automatique entre chapitres');
  assert.equal(mm.chapterCompleted(chapter.id), true);
  assert.equal(mm.chapterGrade(chapter.id), 'silver');
  assert.ok(mm.claimedChapters.has(chapter.id));
  assert.equal(outcome.chapter?.chapterId, chapter.id);
  assert.equal(outcome.chapter?.grade, 'silver');
  assert.ok((outcome.chapter?.rewardBw ?? 0) > 0);
  assert.ok((outcome.totalBw ?? 0) > outcome.mission.rewardBw, 'la prime de chapitre s’ajoute au total');

  const replay = mm.selectCampaignMission('camp-3-givremur');
  assert.ok(replay);
  const replayOutcome = finishActive(mm);
  assert.equal(replayOutcome.chapter, undefined);
  assert.equal(replayOutcome.totalBw, 0, 'rejouer une opération ne reverse ni prime ni récompense');
  assert.equal(mm.claimedChapters.size, 1);
});

test('le grade de chapitre agrège les trois opérations sans arrondir vers le haut', () => {
  const mm = manager();
  const chapter = CAMPAIGN_CHAPTERS[1];
  mm.completedCampaignIds = new Set(chapter.missionIds);
  mm.missionGrades = {
    [chapter.missionIds[0]]: 'gold',
    [chapter.missionIds[1]]: 'gold',
    [chapter.missionIds[2]]: 'silver',
  };
  assert.equal(mm.chapterGrade(chapter.id), 'silver');
  mm.missionGrades[chapter.missionIds[2]] = 'bronze';
  assert.equal(mm.chapterGrade(chapter.id), 'bronze');
  mm.missionGrades[chapter.missionIds[2]] = 'gold';
  assert.equal(mm.chapterGrade(chapter.id), 'gold');

  mm.completedCampaignIds.delete(chapter.missionIds[1]);
  assert.equal(mm.chapterGrade(chapter.id), null);
  assert.equal(mm.chapterCompleted(chapter.id), false);
});

test('les sauvegardes legacy conservent les IDs et normalisent les chapitres réclamés', () => {
  const save = normalizeBlackWorldSave({
    completedMissions: ['camp-1-owl', 'camp-2-sylva'],
    missionGrades: { 'camp-1-owl': 'gold' },
    claimedChapters: ['chapter-1', 'chapter-1', 'chapter-2', 'inconnu', 42],
  });
  assert.deepEqual(save.completedMissions, ['camp-1-owl', 'camp-2-sylva']);
  assert.deepEqual(save.claimedChapters, ['chapter-1', 'chapter-2']);

  const mm = manager();
  mm.init(save.completedMissions, 0, 'owl', [], save.missionGrades, save.claimedChapters);
  assert.equal(mm.active?.def.id, 'camp-3-givremur');
  assert.equal(mm.claimedChapters.has('chapter-1'), true);
  assert.equal(mm.isCampaignMissionUnlocked('camp-3-givremur'), true);
  assert.equal(mm.isCampaignMissionUnlocked('camp-4-apex'), false);
});
