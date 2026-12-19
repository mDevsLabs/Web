import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createBusState, stepBusPhysics } from '../src/blackworld/bus-physics.ts';

test('BL-48 : bus et camion n’utilisent plus de spread complet des props de la ville', () => {
  const busStep = readFileSync(new URL('../src/blackworld/bus-controller-step.ts', import.meta.url), 'utf8');
  const truckStep = readFileSync(new URL('../src/blackworld/truck-controller-step.ts', import.meta.url), 'utf8');
  assert.equal(busStep.includes('[...staticColliders, ...dynamicVehicleBoxes]'), false);
  assert.equal(truckStep.includes('[...staticColliders, ...dynamicVehicleBoxes]'), false);
  assert.ok(busStep.includes('combineCollisionBoxes'));
  assert.ok(truckStep.includes('combineCollisionBoxes'));
});

test('BL-49 & BL-53 : streaming unifie le budget LOD0 et borne les scans bâtiments/enseignes', () => {
  const src = readFileSync(new URL('../src/blackworld/chunk-streamer-chunks.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('dist < 15'));
  assert.ok(src.includes('built < effectiveMaxBuilds'));
});

test('BL-50 : vendeurs de bâtiment exemptés du despawn tooFar', () => {
  const src = readFileSync(new URL('../src/blackworld/blackworld-controller-spawn.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('!npc.vendorBuildingId'));
});

test('BL-51 : GlassPanelSystem.dispose restaure la solidité des vitres', () => {
  const src = readFileSync(new URL('../src/blackworld/glass-panels.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('rec.prop.solid = true;'));
});

test('BL-62 : stepBusPhysics borne un dt anormalement grand', () => {
  const st = createBusState({ x: 0, z: 0, yaw: 0 });
  st.speed = 10;
  st.parkingBrake = false;
  const res = stepBusPhysics(st, { throttle: 1, brake: 0, steer: 0 }, 5, { isPlayer: true });
  assert.equal(typeof res.collided, 'boolean');
  assert.ok(Math.abs(st.z) < 2, `Le bus a sauté trop loin : z=${st.z}`);
});
