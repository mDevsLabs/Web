import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { clearRoot, isMounted, setRoot, toggleRootClass, setRootProperty } from '../src/root.ts';
import {
  disposeActiveOverlay,
  disposeActivePhone,
  registerOverlayDisposer,
  registerPhoneDisposer,
} from '../src/ui/phone-lifecycle.ts';
import { UI } from '../src/ui.ts';
import { Game } from '../src/game.ts';

function fakeElement() {
  const classes = new Set<string>();
  const props = new Map<string, string>();
  const children = new Map<string, { remove: () => void }>();
  return {
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
      toggle: (c: string, force?: boolean) => {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return force;
      },
    },
    style: {
      setProperty: (k: string, v: string) => props.set(k, v),
      removeProperty: (k: string) => { props.delete(k); return ''; },
      getPropertyValue: (k: string) => props.get(k) ?? '',
    },
    querySelector: (sel: string) => children.get(sel) ?? null,
    _setChild: (sel: string, node: { remove: () => void }) => children.set(sel, node),
    _classes: classes,
    _props: props,
  };
}

test('BL-27 : clearRoot retire les classes et variables CSS posées par le jeu', () => {
  const el = fakeElement();
  setRoot(el as unknown as HTMLElement);
  assert.equal(isMounted(), true);
  toggleRootClass('touch-device', true);
  toggleRootClass('reduced-motion', true);
  setRootProperty('--touch-scale', '1.2');
  clearRoot();
  assert.equal(isMounted(), false);
  assert.equal(el._classes.size, 0);
  assert.equal(el._props.size, 0);
});

test('BL-17 / BL-92 : UI.dispose libère téléphone, overlay et couches DOM', () => {
  let phoneClosed = 0;
  let overlayClosed = 0;
  let removedLayers = 0;
  registerPhoneDisposer(() => { phoneClosed++; });
  registerOverlayDisposer(() => { overlayClosed++; });
  const app = fakeElement();
  app._setChild('#bw-phone-layer', { remove: () => { removedLayers++; } });
  app._setChild('#bw-overlay-layer', { remove: () => { removedLayers++; } });
  app._setChild('#pause-layer', { remove: () => { removedLayers++; } });
  const fakeUi = Object.assign(Object.create(UI.prototype), {
    app,
    toastTimer: 0,
    noticeTimer: 0,
    bannerTimer: 0,
    damageTimer: 0,
    bindingCapture: null,
    touchControls: null,
  }) as UI;
  const origWindow = globalThis.window;
  (globalThis as unknown as { window: { clearTimeout: (n: number) => void } }).window = { clearTimeout: () => {} };
  try {
    fakeUi.dispose();
  } finally {
    (globalThis as unknown as { window: typeof origWindow }).window = origWindow;
  }
  assert.equal(phoneClosed, 1);
  assert.equal(overlayClosed, 1);
  assert.equal(removedLayers, 3);
  // Idempotent : un second appel ne relance pas les disposers.
  disposeActivePhone();
  disposeActiveOverlay();
  assert.equal(phoneClosed, 1);
  assert.equal(overlayClosed, 1);
});

test('BL-18 / BL-92 : Game.dispose exécute forceContextLoss même si une étape lève', () => {
  let contextLost = false;
  let rendererDisposed = false;
  const fakeGame = Object.assign(Object.create(Game.prototype), {
    disposed: false,
    callbacks: [() => { throw new Error('boom listener'); }],
    touch: { reset: () => { throw new Error('boom touch'); } },
    audio: { dispose: () => { throw new Error('boom audio'); } },
    effects: { dispose: () => { throw new Error('boom effects'); } },
    smokeVolume: { dispose: () => {} },
    grenadeHand: null,
    gun: null,
    gunCache: new Map(),
    enemyMarkers: null,
    blackworld: null,
    world: { dispose: () => { throw new Error('boom world'); } },
    scene: { environment: null },
    envTarget: null,
    composer: { passes: [], dispose: () => {} },
    aoPass: null,
    renderer: {
      dispose: () => { rendererDisposed = true; },
      forceContextLoss: () => { contextLost = true; },
    },
    actors: [],
    brains: [],
    visuals: new Map(),
  }) as Game;
  fakeGame.dispose();
  assert.equal(rendererDisposed, true);
  assert.equal(contextLost, true);
});

test('BL-21 / BL-92 : mountBlackline exige container et root hors mode autonome', () => {
  const src = readFileSync(new URL('../src/entry.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('if (!standalone && (!options.container || !options.root))'));
  assert.equal(src.includes('new MutationObserver'), false);
});

test('BL-91 : runtime désactive renderer.info.autoReset pour cumuler les passes', () => {
  const src = readFileSync(new URL('../src/game/runtime.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('info.autoReset=false;info.reset();'));
});
