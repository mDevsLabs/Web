import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { BotBrain, createActor } from '../src/ai.ts';
import {
  ballisticDrop,
  classicImpactMaterial,
  penetrationModifier,
  ricochetVector,
} from '../src/game/classic-ballistics.ts';
import {
  BARREL_DEFAULT_HP,
  ClassicDestructibles,
} from '../src/game/classic-destructibles.ts';
import { createMap } from '../src/maps.ts';
import { ARENAS, MAP_IDS } from '../src/maps/catalog.ts';
import { Navigation } from '../src/navigation.ts';
import { soldierProfileFor } from '../src/render/soldier-profiles.ts';
import { createSoldier } from '../src/render/soldiers.ts';
import { roleFor, squadOrders } from '../src/squad.ts';
import { chooseCover, idealRangeFor, shouldThrowSmoke } from '../src/tactics.ts';
import { weaponById } from '../src/types.ts';
import { disposeModel } from '../src/world.ts';

test('les 4 cartes classiques sont agrandies sous la limite A* de 250 m et contiennent épaves, bidons et bâtiments variés', () => {
  for (const id of MAP_IDS) {
    const meta = ARENAS[id];
    assert.ok(meta.width >= 180 && meta.width <= 240, `${id} width=${meta.width}`);
    assert.ok(meta.depth >= 150 && meta.depth <= 240, `${id} depth=${meta.depth}`);

    const map = createMap(id);
    const buildings = map.props.filter((p) => p.kind === 'building');
    assert.equal(buildings.length, 8, `${id}: 8 bâtiments attendus`);
    assert.equal(buildings.filter((b) => b.enterable).length, 4, `${id}: 4 bâtiments visitables attendus`);
    const styles = new Set(buildings.map((b) => b.style));
    assert.ok(styles.size >= 3, `${id}: au moins 3 styles architecturaux distincts`);

    assert.ok(map.props.some((p) => p.kind === 'wreck_car'), `${id}: voitures cassées présentes`);
    assert.ok(map.props.some((p) => p.kind === 'wreck_van'), `${id}: fourgonnettes cassées présentes`);
    assert.ok(map.props.some((p) => p.kind === 'barrel' && p.barrelId), `${id}: bidons explosifs présents`);
    assert.equal(map.spawns[0].length, 8, `${id}: 8 spawns équipe 0`);
    assert.equal(map.spawns[1].length, 8, `${id}: 8 spawns équipe 1`);
  }
});

test('balistique classique : chute longue portée, pénétration légère et ricochets métalliques', () => {
  assert.equal(ballisticDrop(25, 'ar'), 0);
  assert.ok(ballisticDrop(90, 'ar') > ballisticDrop(90, 'marksman'));
  assert.ok(ballisticDrop(90, 'marksman') > 0);

  const ar = weaponById('ar');
  const dmr = weaponById('dmr');
  const pistol = weaponById('pistol');
  const crate = { kind: 'crate', x: 0, z: 0, w: 2, d: 2, h: 1.5 };
  const wall = { kind: 'wall', x: 0, z: 0, w: 4, d: 1, h: 2.5 };
  const wreck = { kind: 'wreck_car', x: 0, z: 0, w: 4.5, d: 2, h: 1.4 };

  assert.ok(penetrationModifier(crate, dmr) > penetrationModifier(crate, ar));
  assert.ok(penetrationModifier(wreck, ar) > 0);
  assert.equal(penetrationModifier(wall, dmr), 0);
  assert.equal(penetrationModifier(crate, pistol), 0);

  assert.equal(classicImpactMaterial('wreck_car'), 'metal');
  assert.equal(classicImpactMaterial('crate'), 'wood');
  assert.equal(classicImpactMaterial('tree'), 'foliage');
  assert.equal(classicImpactMaterial('rock'), 'stone');

  const grazing = ricochetVector({ x: 0.96, y: 0, z: -0.28 }, { x: 0, y: 0, z: 1 }, 'metal');
  assert.ok(grazing && grazing.z > 0, 'ricochet attendu sur impact rasant métallique');
  assert.equal(ricochetVector({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 }, 'metal'), null);
  assert.equal(ricochetVector({ x: 0.96, y: 0, z: -0.28 }, { x: 0, y: 0, z: 1 }, 'stone'), null);
});

test('bidons explosifs classiques : embrasement, explosion, dégâts radiaux et réaction en chaîne', () => {
  const b1 = { kind: 'barrel', barrelId: 'b1', x: 0, z: 0, w: 0.85, d: 0.85, h: 1.18, hp: BARREL_DEFAULT_HP, solid: true };
  const b2 = { kind: 'barrel', barrelId: 'b2', x: 3.5, z: 0, w: 0.85, d: 0.85, h: 1.18, hp: BARREL_DEFAULT_HP, solid: true };
  const player = createActor(0, 'P', 0, weaponById('ar'), true);
  player.x = 12;
  const enemy = createActor(1, 'E', 1, weaponById('ar'));
  enemy.x = 2;
  enemy.protectedTime = 0;

  const destructibles = new ClassicDestructibles([b1, b2]);
  let explosions = 0;
  let totalDmg = 0;
  const hooks = {
    actors: [player, enemy],
    props: [b1, b2],
    player,
    onDamage: (t: typeof enemy, amt: number) => {
      if (t === enemy) totalDmg += amt;
    },
    onExplosionVisual: () => {
      explosions++;
    },
  };

  assert.equal(destructibles.hitBarrel(b1, 30, player, hooks), true);
  assert.equal(destructibles.barrels.get('b1')?.burning, true);
  assert.equal(explosions, 0);

  destructibles.update(0.6, hooks);
  assert.equal(explosions, 1);
  assert.equal(b1.solid, false);
  assert.ok(totalDmg > 40, `dégâts attendus sur l'ennemi proche (${totalDmg})`);
  assert.equal(destructibles.barrels.get('b2')?.burning, true, 'réaction en chaîne attendue');

  destructibles.update(0.3, hooks);
  assert.equal(explosions, 2);
  assert.equal(b2.solid, false);
});

test('corps PNJ variés par rôle tactique et respect du budget de maillages (< 32)', () => {
  const profiles = [0, 1, 2].map((id) => soldierProfileFor(id, 0, roleFor(id)));
  assert.deepEqual(
    profiles.map((p) => p.build),
    ['slim', 'standard', 'broad']
  );
  assert.equal(profiles[2].heavyArmor, true);
  assert.equal(profiles[0].lightRig, true);

  for (const p of profiles) {
    const soldier = createSoldier(0, weaponById('ar'), 'ranger', 'factory', p);
    let bodyMeshes = 0;
    soldier.root.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      let cur: T.Object3D | null = o;
      while (cur && cur !== soldier.weapon) cur = cur.parent;
      if (cur !== soldier.weapon) bodyMeshes++;
    });
    assert.ok(bodyMeshes < 32, `rôle ${p.role} : ${bodyMeshes} maillages corps (>= 32)`);
    disposeModel(soldier.root);
  }
});

test('IA tactique : distance par arme, évitement des bidons, fumigène et flanquement croisé', () => {
  assert.ok(idealRangeFor(weaponById('marksman'))[0] > idealRangeFor(weaponById('shotgun'))[1]);

  const map = createMap('harbor');
  const bot = createActor(1, 'BOT', 0, weaponById('ar'));
  bot.hp = 30;
  bot.x = 0;
  bot.z = 0;

  const smokePos = shouldThrowSmoke(bot, { x: 20, z: 0 }, [], 0.7);
  assert.ok(smokePos && smokePos.x > 5 && smokePos.x < 15);

  // Un point de couvert collé à un bidon explosif ne doit jamais être choisi
  const barrelMap = {
    ...map,
    props: [
      { kind: 'wall', x: 5, z: 0, w: 1, d: 4, h: 2.5 },
      { kind: 'barrel', barrelId: 'x', x: 3.5, z: 0, w: 0.85, d: 0.85, h: 1.18, solid: true },
    ],
  };
  const chosen = chooseCover(bot, { x: 14, z: 0 }, [{ x: 3.8, z: 0 }], barrelMap, [bot]);
  assert.equal(chosen, null, 'un couvert à moins de 4,2 m d’un bidon actif est rejeté');

  // Flanquement croisé : deux flankers reçoivent des axes opposés
  const f1 = createActor(3, 'F1', 0, weaponById('smg'));
  const f2 = createActor(6, 'F2', 0, weaponById('smg'));
  const nav = new Navigation(map.width, map.depth, map.props);
  const intel: [Map<number, { position: { x: number; z: number }; time: number }>, Map<number, { position: { x: number; z: number }; time: number }>] = [
    new Map([[99, { position: { x: 0, z: 0 }, time: 1 }]]),
    new Map(),
  ];
  const orders = squadOrders({
    time: 1.5,
    map,
    nav,
    actors: [f1, f2],
    objectives: [],
    mode: 'tdm',
    noises: [],
    intel,
    shoot: () => {},
  });
  const o1 = orders.get(3);
  const o2 = orders.get(6);
  assert.ok(o1 && o2 && o1.kind === 'flank' && o2.kind === 'flank');
  assert.ok(Math.hypot(o1.position.x - o2.position.x, o1.position.z - o2.position.z) > 6);

  // BotBrain exclut les bidons de ses coverPoints
  const brain = new BotBrain(bot, 'veteran', barrelMap);
  assert.ok(brain.coverPoints.every((pt) => Math.hypot(pt.x - 3.5, pt.z) > 0.5));
});
