/**
 * ============================================================================
 * SMARTPHONE PERSONNEL BLACKWORLD — CONTRÔLEUR LAZY & NAVIGATION CLAVIER
 * ============================================================================
 *
 * Charge à la demande l'interface React OWL-OS propulsée par `@mdevs/ui`
 * (`bw-phone-app.tsx`), gère l'ouverture/fermeture, la pause silencieuse du jeu
 * et la navigation complète au clavier (Flèches 2D, Entrée, PageUp/Down,
 * Retour arrière et Échap).
 */

import { registerPhoneDisposer } from './phone-lifecycle.ts';
import { loadQuestCatalog } from '../quests/quest-catalog.ts';
import type { UI } from '../ui.ts';
import type { PhoneAppDef, PhoneAppHandle, PhoneAppId } from './bw-phone-app.tsx';
import {
  pickVisiblePhoneCandidate,
  resolvePhoneArrowNavigation,
  type PhoneNavCandidate,
  type PhoneNavDirection,
} from './phone-nav.ts';

const PHONE_APPS: readonly PhoneAppDef[] = [
  { id: 'pass', label: 'Pass BW', accent: '#20c997', iconName: 'pass' },
  { id: 'shop', label: 'Boutique', accent: '#f08c42', iconName: 'shop' },
  { id: 'house', label: 'Ma Maison', accent: '#22b8cf', iconName: 'home' },
  { id: 'valet', label: 'Voiturier', accent: '#06b6d4', iconName: 'car' },
  { id: 'radio', label: 'Radio FM', accent: '#ec4899', iconName: 'radio' },
  { id: 'arsenal', label: 'Arsenal', accent: '#f97316', iconName: 'swords' },
  { id: 'factions', label: 'Factions', accent: '#8b5cf6', iconName: 'users' },
  { id: 'map', label: 'Carte GPS', accent: '#12b886', iconName: 'map' },
  { id: 'logistics', label: 'Logistique', accent: '#0ea5e9', iconName: 'truck' },
  { id: 'missions', label: 'Missions', accent: '#eab308', iconName: 'target' },
  { id: 'quests', label: 'Quêtes', accent: '#40c057', iconName: 'trophy' },
  { id: 'bank', label: 'Banque BW', accent: '#d9a441', iconName: 'bank' },
  { id: 'messages', label: 'Messages', accent: '#4dabf7', iconName: 'mail' },
  { id: 'chapters', label: 'Chap. Futurs', accent: '#9775fa', iconName: 'flag' },
  { id: 'settings', label: 'Paramètres', accent: '#64748b', iconName: 'settings' },
  { id: 'difficulty', label: 'Difficulté', accent: '#ef4444', iconName: 'gauge' },
  { id: 'guides', label: 'Guides', accent: '#2f9e44', iconName: 'book' },
  { id: 'clock', label: 'Horloge', accent: '#f59f00', iconName: 'clock' },
];

const FREE_OUTFIT_LABELS: Readonly<Record<string, string>> = {
  ranger: 'Ranger Tactique',
  urban: 'Urbain Gris',
  desert: 'Sable Désert',
  arctic: 'Arctique Blanc',
};

let mountedHandle: PhoneAppHandle | null = null;
let focusedNavKey: string | null = null;
let phoneKeyCleanup: (() => void) | null = null;
let phonePreloadPromise: Promise<unknown> | null = null;

/** Précharge paresseusement le module du téléphone et sa feuille `@mdevs/ui` + police sans bloquer le jeu. */
export function preloadPhoneApp(idle = true, batterySaver = false): void {
  if (phonePreloadPromise || typeof window === 'undefined' || batterySaver) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') return;
  const trigger = () => {
    if (!phonePreloadPromise) {
      phonePreloadPromise = Promise.all([
        loadQuestCatalog().catch(() => null),
        import('./bw-phone-app.tsx'),
      ]).catch(() => {
        phonePreloadPromise = null;
      });
    }
  };
  if (!idle) {
    trigger();
    return;
  }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(trigger, { timeout: 1500 });
  } else {
    window.setTimeout(trigger, 350);
  }
}

function stopPhoneKeyboard(): void {
  phoneKeyCleanup?.();
  phoneKeyCleanup = null;
}

function unmountPhoneApp(): void {
  if (mountedHandle) {
    mountedHandle.unmount();
    mountedHandle = null;
  }
}

function stablePhoneNavKey(el: HTMLElement, idx: number): string {
  if (el.id) return `id:${el.id}`;
  for (const attr of [
    'data-phone-app',
    'data-phone-sfilter',
    'data-phone-buy',
    'data-phone-equip',
    'data-phone-personal',
    'phone-data-set-personal',
    'phone-data-veh-paint',
    'phone-data-garage-slot',
    'data-phone-light',
    'data-pass-unlock',
    'data-pset-tab',
    'data-pset-num',
    'data-pset-bool',
    'data-pset-str',
    'data-pguide-tab',
    'data-radio-station',
    'data-valet-slot',
    'data-valet-model',
    'data-phone-camp',
    'data-phone-side',
    'data-phone-contract',
    'data-phone-claim',
    'data-phone-ft',
    'data-contact-act',
  ]) {
    const val = el.getAttribute(attr);
    if (val) return `${attr}:${val}`;
  }
  return `idx:${idx}`;
}

function queryPhoneNavElements(layer: HTMLElement): { el: HTMLElement; key: string; inHeader: boolean; inGrid: boolean }[] {
  const nodes = layer.querySelectorAll<HTMLElement>(
    '.bw-phone-topbar button, .bw-phone-body button, .bw-phone-body [role="switch"], .bw-phone-body select, .bw-phone-body input, .bw-phone-body [data-phone-app]'
  );
  const items: { el: HTMLElement; key: string; inHeader: boolean; inGrid: boolean }[] = [];
  const seen = new Set<string>();
  nodes.forEach((el, idx) => {
    let key = stablePhoneNavKey(el, idx);
    if (seen.has(key)) key = `${key}#${idx}`;
    seen.add(key);
    el.dataset.bwNavKey = key;
    items.push({
      el,
      key,
      inHeader: Boolean(el.closest('.bw-phone-topbar')),
      inGrid: Boolean(el.closest('.bw-phone-grid')),
    });
  });
  return items;
}

function applyPhoneFocusVisual(layer: HTMLElement, targetKey: string | null, scrollIntoView = false): HTMLElement | null {
  layer.querySelectorAll<HTMLElement>('.bw-phone-focus').forEach((prev) => prev.classList.remove('bw-phone-focus'));
  if (!targetKey) return null;
  const target = Array.from(layer.querySelectorAll<HTMLElement>('[data-bw-nav-key]')).find(
    (el) => el.dataset.bwNavKey === targetKey
  );
  if (!target) return null;
  target.classList.add('bw-phone-focus');
  if (typeof target.focus === 'function') {
    target.focus({ preventScroll: true });
  }
  if (scrollIntoView && typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  return target;
}

export function closeSmartphone(ui: UI, resume = true): void {
  registerPhoneDisposer(null);
  stopPhoneKeyboard();
  unmountPhoneApp();
  focusedNavKey = null;
  const existing = ui.app.querySelector('#bw-phone-layer');
  if (existing) existing.remove();
  if (resume && ui.game?.state === 'paused' && !ui.app.querySelector('#bw-overlay-layer')) {
    ui.game.resume();
  }
}

export function toggleSmartphone(ui: UI): void {
  const existing = ui.app.querySelector('#bw-phone-layer');
  if (existing) {
    closeSmartphone(ui, true);
    return;
  }
  void openSmartphone(ui, 'home');
}

export async function openSmartphone(ui: UI, initialApp: string = 'home', filter?: string): Promise<void> {
  const game = ui.game;
  if (!game || game.config.mode !== 'blackworld') return;
  if (game.state !== 'playing' && game.state !== 'paused') return;

  closeSmartphone(ui, false);
  ui.app.querySelector('#bw-overlay-layer')?.remove();
  ui.app.querySelector('#pause-layer')?.remove();
  game.pause(true, true);

  const layer = document.createElement('div');
  layer.id = 'bw-phone-layer';
  layer.className = 'bw-phone-layer';
  layer.tabIndex = -1;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', 'Téléphone BlackWorld');
  ui.app.appendChild(layer);
  registerPhoneDisposer(() => closeSmartphone(ui, false));

  const isCurrent = () => ui.game === game && game.state === 'paused' && ui.app.contains(layer);
  const close = (resume = true) => {
    if (isCurrent()) closeSmartphone(ui, resume);
  };
  layer.addEventListener('click', (ev) => {
    if (ev.target === layer) close();
  });
  const showStatus = (failed: boolean) => {
    layer.innerHTML = failed
      ? '<div class="pause-card"><p role="alert">Le téléphone n’a pas pu s’ouvrir.</p><button type="button" class="secondary-button">Reprendre la partie</button></div>'
      : '<div class="pause-card"><p role="status">Ouverture du téléphone…</p><button type="button" class="secondary-button">Fermer</button></div>';
    const button = layer.querySelector('button');
    button?.addEventListener('click', () => close());
    button?.focus({ preventScroll: true });
  };
  showStatus(false);

  const onLoadingKeyDown = (ev: KeyboardEvent) => {
    if (!isCurrent() || (ev.code !== 'Escape' && ev.code !== 'KeyT')) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!ev.repeat) close();
  };
  const cleanupLoading = () => document.removeEventListener('keydown', onLoadingKeyDown, true);
  document.addEventListener('keydown', onLoadingKeyDown, true);
  phoneKeyCleanup = cleanupLoading;

  const startApp: PhoneAppId = PHONE_APPS.some((a) => a.id === initialApp) ? (initialApp as PhoneAppId) : 'home';
  void import('../blackworld/blackworld-pass.ts')
    .then((m) => m.syncBlackworldShopAndPassFromServer(ui.profile))
    .then((sync) => {
      if (sync?.offline && isCurrent()) {
        layer.dataset.syncStatus = 'offline';
        ui.notice('Mode hors ligne : boutique et Pass affichés depuis les données locales.');
      } else if (sync && isCurrent()) {
        layer.dataset.syncStatus = sync.ok ? 'online' : 'partial';
      }
    })
    .catch(() => {
      if (isCurrent()) {
        layer.dataset.syncStatus = 'offline';
        ui.notice('Mode hors ligne : boutique et Pass affichés depuis les données locales.');
      }
    });
  try {
    const [questCatalog, phoneModule] = await Promise.all([
      loadQuestCatalog().catch(() => null),
      import('./bw-phone-app.tsx'),
    ]);
    if (!isCurrent()) {
      cleanupLoading();
      return;
    }
    layer.replaceChildren();
    mountedHandle = phoneModule.mountPhoneApp(layer, {
      ui,
      apps: PHONE_APPS,
      outfitLabels: FREE_OUTFIT_LABELS,
      initialApp: startApp,
      initialShopFilter: filter ?? 'all',
      questCatalog,
      onClose: close,
    });
    stopPhoneKeyboard();
  } catch {
    if (isCurrent()) showStatus(true);
    else cleanupLoading();
    return;
  }

  const onPhoneKeyDown = (ev: KeyboardEvent) => {
    if (!layer.isConnected) {
      stopPhoneKeyboard();
      return;
    }
    if (ev.code === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.repeat) close();
      return;
    }
    const targetEl = ev.target instanceof HTMLElement ? ev.target : null;
    const isTextInput =
      targetEl instanceof HTMLTextAreaElement ||
      (targetEl instanceof HTMLInputElement &&
        ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(targetEl.type));
    if (isTextInput || targetEl?.isContentEditable) return;
    if (ev.code === 'KeyT') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.repeat) close();
      return;
    }

    if (
      targetEl instanceof HTMLInputElement &&
      targetEl.type === 'range' &&
      (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight')
    ) {
      ev.preventDefault();
      ev.stopPropagation();
      const step = Number(targetEl.step) || 0.05;
      const min = targetEl.min !== '' ? Number(targetEl.min) : 0;
      const max = targetEl.max !== '' ? Number(targetEl.max) : 100;
      const curVal = Number(targetEl.value) || 0;
      const delta = ev.code === 'ArrowRight' ? step : -step;
      const nextVal = Math.max(min, Math.min(max, Math.round((curVal + delta) * 1000) / 1000));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(targetEl, String(nextVal));
      else targetEl.value = String(nextVal);
      targetEl.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (
      targetEl instanceof HTMLSelectElement &&
      (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight')
    ) {
      ev.preventDefault();
      ev.stopPropagation();
      const len = targetEl.options.length;
      if (len > 0) {
        const dirStep = ev.code === 'ArrowRight' ? 1 : -1;
        targetEl.selectedIndex = (targetEl.selectedIndex + dirStep + len) % len;
        targetEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    const collectState = (el: HTMLElement) => {
      const items = queryPhoneNavElements(layer);
      const br = el.getBoundingClientRect();
      const candidates: PhoneNavCandidate[] = items.map((item) => {
        const r = item.el.getBoundingClientRect();
        return {
          key: item.key,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          disabled: (item.el as HTMLButtonElement).disabled === true,
          inHeader: item.inHeader,
          inGrid: item.inGrid,
        };
      });
      return {
        candidates,
        br,
        viewport: {
          top: br.top,
          bottom: br.bottom,
          scrollTop: el.scrollTop,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
        },
      };
    };

    const dirMap: Record<string, PhoneNavDirection> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const dir = dirMap[ev.code];
    const bodyEl = layer.querySelector<HTMLElement>('.bw-phone-body');
    if (dir && bodyEl) {
      ev.preventDefault();
      ev.stopPropagation();
      const { candidates, br, viewport } = collectState(bodyEl);
      const step = resolvePhoneArrowNavigation(candidates, focusedNavKey, dir, viewport, 92);
      if (step.scrollDelta !== 0) {
        if (typeof bodyEl.scrollBy === 'function') {
          bodyEl.scrollBy({ top: step.scrollDelta, behavior: 'smooth' });
        } else {
          bodyEl.scrollTop += step.scrollDelta;
        }
        const shiftedTop = br.top + step.scrollDelta;
        const shiftedBottom = br.bottom + step.scrollDelta;
        const curCand = candidates.find((c) => c.key === focusedNavKey);
        const curStillVisible =
          curCand &&
          curCand.top + curCand.height > shiftedTop + 8 &&
          curCand.top < shiftedBottom - 8;
        if (!curStillVisible) {
          const exposed = pickVisiblePhoneCandidate(
            candidates,
            { ...viewport, top: shiftedTop, bottom: shiftedBottom },
            dir === 'up'
          );
          if (exposed) {
            focusedNavKey = exposed;
            applyPhoneFocusVisual(layer, focusedNavKey, false);
          }
        }
        return;
      }
      if (step.nextKey) {
        focusedNavKey = step.nextKey;
        applyPhoneFocusVisual(layer, focusedNavKey, step.scrollIntoView);
        ui.game?.audio.ui();
      }
      return;
    }

    if (bodyEl && (ev.code === 'PageDown' || ev.code === 'PageUp' || ev.code === 'Home' || ev.code === 'End')) {
      ev.preventDefault();
      ev.stopPropagation();
      const pageJump = Math.max(180, bodyEl.clientHeight * 0.72);
      if (ev.code === 'Home') bodyEl.scrollTop = 0;
      else if (ev.code === 'End') bodyEl.scrollTop = bodyEl.scrollHeight;
      else bodyEl.scrollTop += ev.code === 'PageDown' ? pageJump : -pageJump;
      const { candidates, br } = collectState(bodyEl);
      const picked = pickVisiblePhoneCandidate(
        candidates,
        {
          top: br.top,
          bottom: br.bottom,
          scrollTop: bodyEl.scrollTop,
          scrollHeight: bodyEl.scrollHeight,
          clientHeight: bodyEl.clientHeight,
        },
        ev.code === 'End'
      );
      if (picked) {
        focusedNavKey = picked;
        applyPhoneFocusVisual(layer, focusedNavKey, false);
      }
      return;
    }

    if (ev.code === 'Enter' || ev.code === 'Space') {
      if (targetEl instanceof HTMLSelectElement) return;
      const activeEl = applyPhoneFocusVisual(layer, focusedNavKey, false);
      if (activeEl) {
        ev.preventDefault();
        ev.stopPropagation();
        activeEl.click();
      }
      return;
    }

    if (ev.code === 'Backspace') {
      ev.preventDefault();
      ev.stopPropagation();
      const backBtn = layer.querySelector<HTMLButtonElement>('#bw-phone-back');
      if (backBtn) {
        focusedNavKey = null;
        backBtn.click();
      } else {
        closeSmartphone(ui, true);
      }
    }
  };

  document.addEventListener('keydown', onPhoneKeyDown, true);
  phoneKeyCleanup = () => document.removeEventListener('keydown', onPhoneKeyDown, true);
}
