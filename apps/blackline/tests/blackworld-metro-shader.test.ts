import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as T from 'three';
import { applyMetroPortalDiscard } from '../src/blackworld/chunk-streamer-terrain.ts';
import type { BlackowlWorldRenderer } from '../src/blackworld/chunk-streamer.ts';

test('applyMetroPortalDiscard génère un GLSL valide sans opérateur virgule et préserve customProgramCacheKey', () => {
  const mat = new T.MeshStandardMaterial({ color: 0x4b5456 });
  mat.customProgramCacheKey = () => 'biome-terrain-pbr-v1';

  applyMetroPortalDiscard({} as BlackowlWorldRenderer, mat);
  const firstKey = mat.customProgramCacheKey();
  assert.ok(firstKey.startsWith('biome-terrain-pbr-v1|metro-cut-v2-'));
  assert.ok(firstKey.length < 80, `Clé trop longue : ${firstKey}`);

  const shader = {
    fragmentShader: '#include <common>\n#include <clipping_planes_fragment>',
    vertexShader: '#include <common>\n#include <worldpos_vertex>',
  } as T.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as T.WebGLRenderer);

  assert.match(shader.vertexShader, /varying vec3 vMetroCutPos;/);
  assert.match(shader.vertexShader, /USE_INSTANCING/);
  assert.match(shader.fragmentShader, /bool isInsideMetroCutout\(vec3 pos\)/);
  assert.match(shader.fragmentShader, /if \(pos\.x </);
  assert.doesNotMatch(shader.fragmentShader, /\(\(p = /);
  assert.match(shader.fragmentShader, /if \(isInsideMetroCutout\(vMetroCutPos\)\) discard;/);

  // Idempotence : un second appel ne duplique pas les déclarations GLSL.
  applyMetroPortalDiscard({} as BlackowlWorldRenderer, mat);
  const shader2 = {
    fragmentShader: '#include <common>\n#include <clipping_planes_fragment>',
    vertexShader: '#include <common>\n#include <worldpos_vertex>',
  } as T.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader2, {} as T.WebGLRenderer);
  assert.equal((shader2.vertexShader.match(/varying vec3 vMetroCutPos;/g) ?? []).length, 1);
  assert.equal((shader2.fragmentShader.match(/varying vec3 vMetroCutPos;/g) ?? []).length, 1);
});
