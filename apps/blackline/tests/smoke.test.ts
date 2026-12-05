import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SMOKE_ACTIVE,
  SMOKE_DEPLOY,
  SMOKE_FADE,
  SMOKE_LIFETIME,
  SMOKE_OCCLUSION_THRESHOLD,
  type SmokeCloud,
  obscuredBySmoke,
  smokeDensity,
  smokePhase,
  smokeRadius,
  smokeStrength,
  smokeViewDensity,
} from '../src/game/smoke.ts';

const cloud: SmokeCloud = { x: 0, y: 1, z: 0, radius: 4.5, bornAt: 10, intensity: 1 };

test('le fumigène suit 0,9 s de déploiement, 10 s utiles et 3 s de dissipation', () => {
  assert.equal(smokePhase(cloud, 9.9), 'gone');
  assert.equal(smokePhase(cloud, 10), 'deploy');
  assert.equal(smokePhase(cloud, 10 + SMOKE_DEPLOY - 0.01), 'deploy');
  assert.equal(smokePhase(cloud, 10 + SMOKE_DEPLOY), 'active');
  assert.equal(smokePhase(cloud, 10 + SMOKE_ACTIVE - 0.01), 'active');
  assert.equal(smokePhase(cloud, 10 + SMOKE_ACTIVE), 'fading');
  assert.equal(smokePhase(cloud, 10 + SMOKE_LIFETIME - 0.01), 'fading');
  assert.equal(smokePhase(cloud, 10 + SMOKE_LIFETIME), 'gone');
  assert.equal(SMOKE_FADE, 3);
});

test('le rayon croît puis reste borné, et la densité épouse le volume', () => {
  assert.ok(smokeRadius(cloud, 10) < smokeRadius(cloud, 10 + SMOKE_DEPLOY));
  const activeRadius = smokeRadius(cloud, 10 + SMOKE_DEPLOY + 4);
  assert.ok(activeRadius >= 4.5 && activeRadius < 5);
  assert.ok(smokeRadius(cloud, 10 + SMOKE_LIFETIME) === 0);
  assert.equal(smokeStrength(cloud, 10), 0);
  assert.equal(smokeStrength(cloud, 10 + SMOKE_DEPLOY + 2), 1);
  assert.ok(smokeStrength(cloud, 10 + SMOKE_ACTIVE + 1.5) < 0.6);
  assert.equal(smokeDensity(cloud, { x: 0, y: 1, z: 0 }, 10 + SMOKE_DEPLOY + 2), 1);
  assert.equal(smokeDensity(cloud, { x: 20, y: 1, z: 0 }, 10 + SMOKE_DEPLOY + 2), 0);
});

test('l’occlusion dépend du seuil, de la durée et de la ligne de vue', () => {
  const eye = { x: -10, y: 1.2, z: 0 };
  const target = { x: 10, y: 1.2, z: 0 };
  assert.equal(obscuredBySmoke(eye, target, [cloud], 12), true);
  assert.equal(obscuredBySmoke(eye, { x: 10, y: 1.2, z: 20 }, [cloud], 12), false);
  assert.equal(obscuredBySmoke(eye, target, [cloud], 10 + SMOKE_LIFETIME), false);
  assert.equal(obscuredBySmoke(eye, target, [cloud], 12, 1.01), false);
  assert.ok(SMOKE_OCCLUSION_THRESHOLD > 0 && SMOKE_OCCLUSION_THRESHOLD < 1);
});

test('le voile HUD échantillonne la fumée devant le regard sans coût illimité', () => {
  const density = smokeViewDensity([cloud], { x: 0, y: 1, z: 10 }, { x: 0, y: 0, z: -1 }, 12);
  assert.ok(density > 0.4, `densité ${density}`);
  assert.equal(smokeViewDensity([], { x: 0, y: 1, z: 10 }, { x: 0, y: 0, z: -1 }, 12), 0);
  assert.equal(smokeViewDensity([cloud], { x: 0, y: 1, z: 10 }, { x: 0, y: 0, z: 0 }, 12), 0);
});