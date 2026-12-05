import assert from 'node:assert/strict';
import test from 'node:test';
import type { Game } from '../src/game.ts';
import {
  buildMinigameSpotsFromZones,
  CityMinigamesSystem,
} from '../src/blackworld/city-minigames.ts';
import { getBlackowlCity } from '../src/blackworld/city-generator.ts';
import { ShootoutDirector } from '../src/blackworld/shootout-director.ts';

function fakeGameStub(playerPos = { x: 0, y: 0, z: 0 }) {
  const notices: string[] = [];
  const rewards: { bw: number; xp: number }[] = [];
  const game = {
    player: {
      x: playerPos.x,
      y: playerPos.y,
      z: playerPos.z,
      yaw: 0,
      pitch: 0,
      hp: 100,
    },
    time: 10,
    gun: { visible: true },
    audio: {
      ui() {},
      tone() {},
      burst() {},
    },
    effects: {
      emit() {},
    },
    hooks: {
      event(name: string, payload: Record<string, unknown>) {
        if (name === 'notice' && typeof payload.text === 'string') notices.push(payload.text);
        if (name === 'bw-reward') rewards.push({ bw: Number(payload.bw ?? 0), xp: Number(payload.xp ?? 0) });
      },
    },
  };
  return { game: game as unknown as Game, notices, rewards };
}

test('Mini-jeux urbains : couverture de tous les sports et cycle complet interactif', () => {
  const city = getBlackowlCity();
  const spots = buildMinigameSpotsFromZones(city.recreationZones);
  assert.ok(spots.length >= 6, 'Doit exposer plusieurs spots de mini-jeux');
  const kinds = new Set(spots.map((s) => s.kind));
  for (const required of ['basketball', 'football', 'handball', 'tennis', 'ping_pong', 'skatepark'] as const) {
    assert.equal(kinds.has(required), true, `Mini-jeu manquant : ${required}`);
  }
  for (const sp of spots) {
    assert.equal(Number.isFinite(sp.promptPos.x) && Number.isFinite(sp.promptPos.z), true);
    assert.equal(Number.isFinite(sp.goalPos.x) && Number.isFinite(sp.goalPos.z), true);
  }

  const basketSpot = spots.find((s) => s.kind === 'basketball')!;
  const { game } = fakeGameStub({ x: basketSpot.promptPos.x, y: 0, z: basketSpot.promptPos.z });
  const sys = new CityMinigamesSystem(game, city.recreationZones);
  assert.equal(sys.nearestSpot(game.player)?.id, basketSpot.id);

  // Démarrage via interaction [E] puis tir interactif et vérification HUD
  assert.equal(sys.toggleInteract(), true);
  let snap = sys.hudSnapshot();
  assert.ok(snap && snap.kind === 'basketball');

  // Vise l'arceau et effectue un lancer
  const dx = basketSpot.goalPos.x - game.player.x;
  const dz = basketSpot.goalPos.z - game.player.z;
  game.player.yaw = Math.atan2(-dx, -dz);
  assert.equal(sys.tryPerformAction(), true);
  for (let i = 0; i < 60; i++) sys.update(0.05);

  // Démarre également un parcours skatepark
  const skateSpot = spots.find((s) => s.kind === 'skatepark')!;
  sys.startSpot(skateSpot);
  snap = sys.hudSnapshot();
  assert.ok(snap && snap.kind === 'skatepark');
  for (let i = 0; i < 10; i++) sys.update(0.05);

  // Synchronisation de la balise de largage lors d'un évènement supply_drop
  sys.syncEventDropZone({ kind: 'supply_drop', position: { x: 10, y: 0, z: 20 }, zoneContested: true }, 1.2);
  sys.syncEventDropZone(null, 1.3);

  sys.reset();
  assert.equal(sys.hudSnapshot(), null);
  sys.dispose();
});

test('Évènements temporaires : mécaniques différenciées (largage contesté, escorte civils, prime)', () => {
  const dir = new ShootoutDirector();

  // 1. Largage de ravitaillement : bloqué si un hostile conteste la zone, puis validé en 8 s libre
  const drop = dir.triggerEvent({ x: 40, y: 0, z: -30 }, 'owl', 'supply_drop');
  drop.holdTargetSeconds = 8;
  assert.equal(drop.kind, 'supply_drop');

  let out = dir.step(4, { x: 40, y: 0, z: -30 }, [{ x: 42, z: -30 }]);
  assert.equal(out, null);
  assert.equal(drop.zoneContested, true);
  assert.equal(drop.holdSeconds, 0, 'Un hostile dans la zone doit stopper la sécurisation');

  out = dir.step(5, { x: 40, y: 0, z: -30 }, []);
  assert.equal(out, null);
  assert.equal(drop.zoneContested, false);
  assert.ok(drop.holdSeconds >= 5);

  out = dir.step(4, { x: 40, y: 0, z: -30 }, []);
  assert.ok(out && out.victory && out.event.kind === 'supply_drop');

  // 2. Protection des civils : échoue si tous les civils VIP tombent, réussit sinon
  const rescue = dir.triggerEvent({ x: -25, y: 0, z: 18 }, 'sylva', 'protect_citizens');
  rescue.protectedInitial = 2;
  rescue.protectedAlive = 2;
  out = dir.recordProtectedCitizenState(0);
  assert.ok(out && !out.victory && out.event.kind === 'protect_citizens');

  const rescueWin = dir.triggerEvent({ x: -25, y: 0, z: 18 }, 'sylva', 'protect_citizens');
  rescueWin.protectedInitial = 2;
  rescueWin.protectedAlive = 2;
  rescueWin.targetIds = [101, 102];
  rescueWin.targetCount = 2;
  assert.equal(dir.recordEnemyKill({ id: 101, x: -24, z: 18 }, false), null);
  out = dir.recordEnemyKill({ id: 102, x: -25, z: 19 }, false);
  assert.ok(out && out.victory && rescueWin.bonusDone, 'Tous les VIP sauvés valident le bonus d’escorte');

  // 3. Prime criminelle : bonus uniquement si headshot sur le chef désigné
  const bounty = dir.triggerEvent({ x: 12, y: 0, z: 12 }, 'port_aigue', 'bounty');
  bounty.bossTargetId = 777;
  bounty.targetIds = [777, 778];
  bounty.targetCount = 2;
  dir.recordEnemyKill({ id: 778, x: 12, z: 12 }, true, true);
  assert.equal(bounty.bonusDone, false, 'Un garde du corps tué en headshot ne valide pas le bonus du chef');
  out = dir.recordEnemyKill({ id: 777, x: 13, z: 12 }, true, true);
  assert.ok(out && out.victory && bounty.bonusDone, 'Un headshot sur le chef cible valide la prime bonus');
});
