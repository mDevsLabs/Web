/**
 * ============================================================================
 * SMARTPHONE TACTILE BLACKWORLD — OWL-OS (ICÔNES @mdevs/icons · MODE CLAIR · PASS)
 * ============================================================================
 *
 * Interface smartphone moderne importée paresseusement à l'ouverture (zéro
 * impact sur le chunk d'entrée `vite.config.ts`) :
 *  - Icônes vectorielles issues intégralement de `packages/icons` (`@mdevs/icons`) ;
 *  - Barre de navigation inférieure supprimée pour une surface utile agrandie ;
 *  - Mode Clair / Mode Sombre commutable en direct et synchronisé ;
 *  - BlackWorld Pass mensuel intégré (50 paliers × 150 BW, Mois + Année,
 *    récompense + boost par étape, exclusif BlackWorld) ;
 *  - Boutique synchronisée Neon, Ma Maison (domotique, coffre, radio, alarme,
 *    itinéraire permanent), Banque BW, Carte GPS, Missions, Quêtes, Horloge…
 */

import { equipLoadoutWeapon, normalizeCareer, OUTFITS } from '../../lib/game/career.js';
import {
  assignGarageSlot,
  equipItem,
  normalizeCollection,
  ownsOutfit,
  ownsSkin,
  ownsVehicle,
  ownsWeapon,
  purchase,
  setPersonalVehicleChoice,
  SHOP_ITEMS,
  STARTING_BW,
  wallet,
  XP_PER_BW,
} from '../../lib/game/shop-catalog.js';
import { WEAPON_IDS, weaponLevel } from '../../lib/game/weapon-progress.js';
import type { RadioStationId } from '../audio.ts';
import {
  addTimedBoost,
  buildLocalMonthlyPassTiers,
  claimedTiersForMonth,
  currentPassMonthKey,
  formatPassMonthLabel,
  getActiveBoosts,
  nextPassTier,
  PASS_TIER_COST_BW,
  PASS_TOTAL_TIERS,
  persistPassTierClaimToServer,
  syncBlackworldShopAndPassFromServer,
  unlockPassTierLocal,
} from '../blackworld/blackworld-pass.ts';
import {
  BLACKWORLD_DIFFICULTY_PROFILES,
  scaleShopPrice,
} from '../blackworld/difficulty.ts';
import { DISTRICT_IDS, DISTRICTS } from '../blackworld/districts.ts';
import {
  FUTURE_CHAPTERS,
  PHONE_CONTACTS,
  PLAYER_MAILBOX_ENTRIES,
  RADIO_STATIONS,
} from '../blackworld/player-house-interactions.ts';
import {
  HOUSE_ROOMS,
  PLAYER_HOUSE_LOT,
  PLAYER_HOUSE_NAME,
  type HomeTeleportTarget,
  type HouseRoomId,
} from '../blackworld/player-house-layout.ts';
import {
  DEFAULT_PERSONAL_VEHICLE,
  PERSONAL_VEHICLES,
  personalVehicleById,
  type PersonalVehicleModelId,
} from '../blackworld/vehicle-catalog.ts';
import { WAREHOUSE_HUB } from '../blackworld/truck-layout.ts';
import {
  formatHours,
  formatRealWorldClock,
  realTimeDayFactor,
  solarTimes,
  worldPhaseLabel,
} from '../blackworld/world-time.ts';
import { ACHIEVEMENTS, evaluateAchievements } from '../quests/achievements.ts';
import {
  pickVisiblePhoneCandidate,
  resolvePhoneArrowNavigation,
  type PhoneNavCandidate,
  type PhoneNavDirection,
} from './phone-nav.ts';
import { loadQuestCatalog } from '../quests/quest-catalog.ts';
import { quetesActives, reclamerQuete } from '../quests/quest-types.ts';
import { SKINS } from '../skin-catalog.ts';
import { normalizeSettings, saveProfile, saveSettings } from '../storage.ts';
import { rankFor, WEAPONS, type QualitySetting, type Settings } from '../types.ts';
import type { UI } from '../ui.ts';
import { applyBlackWorldDifficulty, bindDifficultyPicker, difficultyPickerMarkup, shopPriceFor } from './difficulty-picker.ts';
import { escape } from './format.ts';
import { BLACKLINE_GUIDE_STEPS, BLACKWORLD_GUIDE_STEPS } from './pages/guide.ts';
import { phoneIcon, type PhoneIconName } from './phone-icons.ts';
import { garageManagementMarkup, resolveVehicleColorHex, vehiclePreviewHtml } from './vehicle-card.ts';

export type PhoneAppId =
  | 'home'
  | 'pass'
  | 'shop'
  | 'house'
  | 'valet'
  | 'radio'
  | 'arsenal'
  | 'factions'
  | 'map'
  | 'logistics'
  | 'missions'
  | 'quests'
  | 'bank'
  | 'messages'
  | 'chapters'
  | 'settings'
  | 'difficulty'
  | 'guides'
  | 'clock';

interface PhoneAppDef {
  id: PhoneAppId;
  label: string;
  accent: string;
  iconName: PhoneIconName;
}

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

let clockTimerId: number | undefined;
let activeApp: PhoneAppId = 'home';
let shopFilter = 'all';
let settingsTab: 'audio' | 'visual' | 'controls' = 'audio';
let guideTab: 'house' | 'blackworld' | 'blackline' = 'house';
let focusedNavKey: string | null = null;
let phoneKeyCleanup: (() => void) | null = null;

function stopPhoneKeyboard(): void {
  phoneKeyCleanup?.();
  phoneKeyCleanup = null;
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
    '.bw-phone-topbar button, .bw-phone-body button, .bw-phone-body select, .bw-phone-body input, .bw-phone-body [data-phone-app]'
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

function emitHostSettingsUpdate(settings: Settings): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('blackline:settings-updated', {
      detail: { settings: { ...settings } },
    })
  );
}

function stopClockTimer(): void {
  if (clockTimerId !== undefined && typeof window !== 'undefined') {
    window.clearInterval(clockTimerId);
    clockTimerId = undefined;
  }
}

export function closeSmartphone(ui: UI, resume = true): void {
  stopClockTimer();
  stopPhoneKeyboard();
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
  if (!ui.game || ui.game.config.mode !== 'blackworld') return;
  ui.app.querySelector('#bw-overlay-layer')?.remove();
  ui.app.querySelector('#pause-layer')?.remove();
  ui.game.silentPause = true;
  if (ui.game.state === 'playing') ui.game.pause(true, true);

  activeApp = PHONE_APPS.some((a) => a.id === initialApp) ? (initialApp as PhoneAppId) : 'home';
  if (filter) shopFilter = filter;

  const [questCatalog] = await Promise.all([
    loadQuestCatalog().catch(() => null),
    syncBlackworldShopAndPassFromServer(ui.profile).catch(() => undefined),
  ]);
  if (!ui.game || ui.game.state !== 'paused') return;

  stopClockTimer();
  stopPhoneKeyboard();
  focusedNavKey = null;
  ui.app.querySelector('#bw-phone-layer')?.remove();

  const layer = document.createElement('div');
  layer.id = 'bw-phone-layer';
  layer.className = 'bw-phone-layer';
  layer.tabIndex = -1;
  ui.app.appendChild(layer);

  layer.addEventListener('click', (ev) => {
    if (ev.target === layer) closeSmartphone(ui, true);
  });

  const render = (preserveScroll = false) => {
    const prevScroll = preserveScroll
      ? layer.querySelector<HTMLElement>('.bw-phone-body')?.scrollTop ?? 0
      : 0;

    const bw = ui.game?.blackworld;
    const credits = wallet(ui.profile);
    const rank = rankFor(ui.profile.xp);
    const clk = formatRealWorldClock(new Date());
    const phase = worldPhaseLabel();
    const theme = ui.settings.phoneTheme === 'light' ? 'light' : 'dark';

    const headerTitle =
      activeApp === 'home'
        ? 'OWL-OS'
        : activeApp === 'pass'
          ? `PASS · ${formatPassMonthLabel(currentPassMonthKey()).toUpperCase()}`
          : PHONE_APPS.find((a) => a.id === activeApp)?.label.toUpperCase() ?? 'TÉLÉPHONE';

    const bodyHtml = renderAppBody(ui, activeApp, questCatalog);

    // Barre de navigation inférieure supprimée : retour fluide dans l'en-tête + solde en pilule supérieure.
    layer.innerHTML = `<div class="bw-phone-shell" data-phone-theme="${theme}" role="dialog" aria-label="Smartphone personnel BlackWorld">
      <div class="bw-phone-notch"><span class="bw-phone-speaker"></span><span class="bw-phone-cam"></span></div>
      <header class="bw-phone-statusbar">
        <div class="bw-phone-sb-left">
          <span id="bw-phone-sb-time">${escape(clk.time)}</span>
          <span id="bw-phone-sb-date">${escape(clk.shortDate)}</span>
        </div>
        <div class="bw-phone-sb-right">
          <span class="bw-phone-phase-pill">${escape(phase)}</span>
          <span class="bw-phone-sb-icon">${phoneIcon('signal', 13)} 5G</span>
          <span class="bw-phone-bat">${phoneIcon('battery', 14)} 94%</span>
        </div>
      </header>
      <div class="bw-phone-topbar">
        <div class="bw-phone-topbar-left">
          ${
            activeApp !== 'home'
              ? `<button type="button" class="bw-phone-icon-btn bw-phone-back" id="bw-phone-back" aria-label="Retour à l'accueil">${phoneIcon('chevronLeft', 16)}<span>Accueil</span></button>`
              : `<span class="bw-phone-brand">OWL-16 · ${escape(ui.settings.callsign)}</span>`
          }
        </div>
        <div class="bw-phone-topbar-center">
          <strong>${escape(headerTitle)}</strong>
          <small class="bw-phone-topbar-meta">Niv. ${rank.level} · <b>${credits.toLocaleString('fr-FR')} BW</b></small>
        </div>
        <div class="bw-phone-topbar-actions">
          <button type="button" class="bw-phone-icon-btn" id="bw-phone-theme-toggle" title="${theme === 'light' ? 'Passer en mode sombre' : 'Passer en mode clair'}" aria-label="Changer le thème du téléphone">
            ${phoneIcon(theme === 'light' ? 'moon' : 'sun', 16)}
          </button>
          <button type="button" class="bw-phone-icon-btn bw-phone-close-btn" id="bw-phone-close" title="Fermer [T / Échap]" aria-label="Fermer le téléphone">
            ${phoneIcon('close', 16)}
          </button>
        </div>
      </div>
      <div class="bw-phone-body" tabindex="-1">${bodyHtml}</div>
      <footer class="bw-phone-kb-hint">↑↓←→ Déplacer / Défiler · Entrée Valider · Retour Accueil</footer>
    </div>`;

    const bodyEl = layer.querySelector<HTMLElement>('.bw-phone-body');
    if (preserveScroll && bodyEl && prevScroll > 0) bodyEl.scrollTop = prevScroll;

    bindPhoneInteractions(ui, layer, render, questCatalog);

    const navItems = queryPhoneNavElements(layer);
    const keepCurrent = preserveScroll && focusedNavKey && navItems.some((item) => item.key === focusedNavKey);
    if (!keepCurrent) {
      const firstBody = navItems.find((item) => !item.inHeader && !(item.el as HTMLButtonElement).disabled);
      focusedNavKey = firstBody?.key ?? navItems[0]?.key ?? null;
    }
    applyPhoneFocusVisual(layer, focusedNavKey, false);
  };

  render(false);

  const onPhoneKeyDown = (ev: KeyboardEvent) => {
    if (!layer.isConnected) {
      stopPhoneKeyboard();
      return;
    }
    // Échap ferme toujours le téléphone sans afficher le menu Pause
    if (ev.code === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeSmartphone(ui, true);
      return;
    }
    const targetEl = ev.target instanceof HTMLElement ? ev.target : null;
    const isTextInput =
      targetEl instanceof HTMLTextAreaElement ||
      (targetEl instanceof HTMLInputElement &&
        ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].includes(targetEl.type));
    if (isTextInput) return;

    // Ajustement direct d'un curseur ou menu déroulant focalisé avec Gauche / Droite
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
      targetEl.value = String(nextVal);
      targetEl.dispatchEvent(new Event('input', { bubbles: true }));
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
      if (activeApp !== 'home') {
        activeApp = 'home';
        focusedNavKey = null;
        ui.game?.audio.ui();
        render(false);
      } else {
        closeSmartphone(ui, true);
      }
    }
  };
  document.addEventListener('keydown', onPhoneKeyDown, true);
  phoneKeyCleanup = () => document.removeEventListener('keydown', onPhoneKeyDown, true);

  clockTimerId = window.setInterval(() => {
    if (!layer.isConnected) {
      stopClockTimer();
      return;
    }
    const clk = formatRealWorldClock(new Date());
    const sbTime = layer.querySelector('#bw-phone-sb-time');
    const sbDate = layer.querySelector('#bw-phone-sb-date');
    const heroTime = layer.querySelector('#bw-phone-hero-time');
    const heroDate = layer.querySelector('#bw-phone-hero-date');
    const bigClk = layer.querySelector('#bw-phone-big-clock');
    const bigDate = layer.querySelector('#bw-phone-big-date');
    if (sbTime) sbTime.textContent = clk.time;
    if (sbDate) sbDate.textContent = clk.shortDate;
    if (heroTime) heroTime.textContent = clk.shortTime;
    if (heroDate) heroDate.textContent = clk.dateLabel;
    if (bigClk) bigClk.textContent = clk.time;
    if (bigDate) bigDate.textContent = clk.dateLabel;
  }, 1000);
}

function renderAppBody(
  ui: UI,
  app: PhoneAppId,
  questCatalog: Awaited<ReturnType<typeof loadQuestCatalog>> | null
): string {
  const bw = ui.game?.blackworld;
  const credits = wallet(ui.profile);
  const clk = formatRealWorldClock(new Date());
  const monthKey = currentPassMonthKey();
  const monthLabel = formatPassMonthLabel(monthKey);
  const passClaimed = claimedTiersForMonth(ui.profile, monthKey);
  const activeBoosts = getActiveBoosts(ui.profile);

  if (app === 'home') {
    const unreadMail = bw ? PLAYER_MAILBOX_ENTRIES.filter((m) => !bw.mailboxClaimed.has(m.id)).length : 0;
    const personal = personalVehicleById(bw?.personalVehicle ?? ui.profile.blackworld?.personalVehicle);
    const roomLabel = bw?.currentHouseRoom?.label ?? (bw ? DISTRICTS[bw.currentDistrict].name : 'Quartier Owl');
    const rad = bw?.radioStation ?? 'off';
    const radSpec = RADIO_STATIONS.find((s) => s.id === rad);
    return `<div class="bw-phone-hero">
      <div class="bw-phone-clock-widget">
        <strong id="bw-phone-hero-time">${escape(clk.shortTime)}</strong>
        <span id="bw-phone-hero-date">${escape(clk.dateLabel)}</span>
      </div>
      <div class="bw-phone-summary-pills">
        <span>${phoneIcon('mapPin', 12)} <b>${escape(roomLabel)}</b></span>
        <span>${phoneIcon('car', 12)} <b>${escape(personal.name)}</b></span>
        <span>${phoneIcon('home', 12)} Garage <b>${bw?.garageDoorOpen === false ? 'Fermé' : 'Ouvert'}</b></span>
        <span>${phoneIcon('pass', 12)} Pass <b>${passClaimed.length}/${PASS_TOTAL_TIERS}</b></span>
        ${rad !== 'off' && radSpec ? `<span>${phoneIcon('radio', 12)} <b>${escape(radSpec.freq)}</b></span>` : ''}
      </div>
      <div class="bw-phone-tp-quick">
        <button type="button" class="primary-button" data-phone-tp-home="entree">${phoneIcon('home', 13)} Villa · Hall</button>
        <button type="button" class="secondary-button" data-phone-tp-home="garage">${phoneIcon('car', 13)} Villa · Garage</button>
      </div>
      ${
        activeBoosts.length > 0
          ? `<div class="bw-phone-boost-bar">${activeBoosts
              .slice(0, 3)
              .map((b) => {
                const mins = Math.max(1, Math.ceil((b.expiresAt - Date.now()) / 60_000));
                return `<span>${phoneIcon('zap', 12)} ${escape(b.label)} · ${mins}m</span>`;
              })
              .join('')}</div>`
          : ''
      }
    </div>
    <div class="bw-phone-grid">
      ${PHONE_APPS.map((a) => {
        const badge =
          a.id === 'messages' && unreadMail > 0
            ? `<em class="bw-app-badge">${unreadMail}</em>`
            : a.id === 'bank'
              ? `<em class="bw-app-mini">${credits}</em>`
              : a.id === 'pass'
                ? `<em class="bw-app-mini bw-app-pass-mini">${passClaimed.length}/${PASS_TOTAL_TIERS}</em>`
                : a.id === 'radio' && rad !== 'off'
                  ? `<em class="bw-app-mini">FM</em>`
                  : a.id === 'logistics' && bw?.logistics.activeContract && !bw.logistics.activeContract.completed
                    ? `<em class="bw-app-mini">${bw.logistics.activeContract.parcels.filter((p) => p.status !== 'delivered').length}</em>`
                    : '';
        return `<button type="button" class="bw-phone-app-tile" data-phone-app="${a.id}" style="--app-accent:${a.accent}">
          <span class="bw-app-icon">${phoneIcon(a.iconName, 22)}${badge}</span>
          <small>${escape(a.label)}</small>
        </button>`;
      }).join('')}
    </div>`;
  }

  if (app === 'valet') {
    const col = normalizeCollection(
      ui.profile.collection,
      ui.profile.xp,
      ui.profile.bwBonus ?? 0,
      ui.profile.blackworld?.passSpent ?? 0
    );
    const slots = bw?.garageSlots ?? [DEFAULT_PERSONAL_VEHICLE, null];
    const summary = bw?.vehicles.garageSummary() ?? [];
    const px = ui.game?.player.x ?? 0;
    const pz = ui.game?.player.z ?? 0;
    const ownedOthers = PERSONAL_VEHICLES.filter((v) => ownsVehicle(col, v.id));

    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <span class="tiny-overline">${phoneIcon('car', 12)} SERVICE VOITURIER · BLACKOWL MOTORS</span>
        <h4>Livraison Express à Proximité</h4>
        <p>Appelez n’importe quel véhicule de votre garage sur la route dégagée la plus proche de votre position actuelle.</p>
        <div class="bw-phone-btn-row">
          <button type="button" class="secondary-button" id="phone-valet-repair">${phoneIcon('wrench', 13)} Réparer la flotte</button>
          <button type="button" class="secondary-button" data-phone-tp-home="garage">${phoneIcon('home', 13)} Aller au Garage</button>
        </div>
      </div>
      ${([0, 1] as const)
        .map((idx) => {
          const mid = slots[idx] as PersonalVehicleModelId | null;
          if (!mid) {
            return `<div class="bw-phone-card">
              <div class="bw-phone-row-item">
                <div><strong>Emplacement ${idx + 1} · Libre</strong><small>Assignez un véhicule ci-dessous ou dans l’app Ma Maison.</small></div>
                <span class="bw-phone-pill">VIDE</span>
              </div>
            </div>`;
          }
          const cat = personalVehicleById(mid);
          const live = summary.find((s) => s.slotIndex === idx);
          const dist = live ? Math.round(Math.hypot(live.x - px, live.z - pz)) : 0;
          const hpLabel = live ? `${live.hp}/${live.maxHp} PV` : 'Prêt';
          return `<div class="bw-phone-card">
            <div class="bw-phone-row-item">
              <div><strong>Slot ${idx + 1} · ${escape(cat.name)}</strong><small>${escape(cat.subtitle)} · ${hpLabel}${live ? ` · à ${dist} m` : ''}</small></div>
              <button type="button" class="primary-button" data-valet-slot="${idx}">LIVRER ICI</button>
            </div>
            ${vehiclePreviewHtml(cat.id, resolveVehicleColorHex(ui.profile, cat.id))}
          </div>`;
        })
        .join('')}
      <div class="bw-phone-card">
        <h4>${phoneIcon('car', 15)} Autres véhicules possédés (${ownedOthers.length})</h4>
        <div class="bw-phone-list">
          ${ownedOthers
            .map((v) => {
              const inSlot = slots.includes(v.id);
              return `<div class="bw-phone-row-item">
                <div><strong>${escape(v.name)}</strong><small>${escape(v.subtitle)}</small></div>
                <button type="button" class="secondary-button" data-valet-model="${v.id}">${inSlot ? 'APPELER' : 'SLOT 1 & LIVRER'}</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'radio') {
    const rad = bw?.radioState ?? { station: 'off' as RadioStationId, volume: 0.55 };
    const curSpec = RADIO_STATIONS.find((s) => s.id === rad.station) ?? RADIO_STATIONS[3];
    const playing = rad.station !== 'off';
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight bw-radio-hero">
        <div class="bw-phone-row-item">
          <div>
            <span class="tiny-overline">${phoneIcon('radio', 12)} RADIO BLACKOWL FM · HI-FI VILLA SYNCHRO</span>
            <h4>${escape(curSpec.freq)} · ${escape(curSpec.name)}</h4>
            <small>${escape(curSpec.genre)}</small>
          </div>
          <div class="bw-radio-eq ${playing ? 'playing' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        </div>
        <div class="bw-phone-btn-row">
          <button type="button" class="primary-button" id="phone-radio-toggle">${playing ? 'METTRE EN PAUSE' : 'LANCER LA RADIO'}</button>
        </div>
        <label class="bw-pset-row">
          <span>Volume Radio (${Math.round(rad.volume * 100)} %)</span>
          <input type="range" min="0" max="1" step="0.05" value="${rad.volume}" id="phone-radio-volume">
        </label>
      </div>
      <div class="bw-phone-card">
        <h4>${phoneIcon('music', 15)} Stations disponibles</h4>
        <div class="bw-phone-list">
          ${RADIO_STATIONS.map((st) => {
            const active = rad.station === st.id;
            return `<div class="bw-phone-row-item">
              <div><strong style="color:${st.color}">${escape(st.freq)} · ${escape(st.name)}</strong><small>${escape(st.genre)}</small></div>
              <button type="button" class="${active ? 'primary-button' : 'secondary-button'}" data-radio-station="${st.id}" ${active ? 'disabled' : ''}>${active ? 'ACTIF' : 'ÉCOUTER'}</button>
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'arsenal') {
    const col = normalizeCollection(
      ui.profile.collection,
      ui.profile.xp,
      ui.profile.bwBonus ?? 0,
      ui.profile.blackworld?.passSpent ?? 0
    );
    const activeWep = ui.profile.weapon;
    const wepProgress = ui.profile.weaponProgress?.[activeWep];
    const wepLvl = weaponLevel(wepProgress?.xp ?? 0);
    const activeSkin = wepProgress?.skin ?? 'factory';
    const curOutfit = ui.profile.career?.appearance?.self ?? 'ranger';
    const ownedWeapons = WEAPON_IDS.filter((id) => ownsWeapon(col, id));
    const ownedSkins = SKINS.filter((s) => ownsSkin(col, s.id, wepLvl));
    const ownedOutfits = OUTFITS.filter((id) => ownsOutfit(col, id));

    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <span class="tiny-overline">${phoneIcon('swords', 12)} ARSENAL &amp; TENUE TACTIQUE RAPIDE</span>
        <h4>Équipement actif</h4>
        <p>Arme : <b>${escape(WEAPONS.find((w) => w.id === activeWep)?.name ?? activeWep.toUpperCase())}</b> · Skin : <b>${escape(SKINS.find((s) => s.id === activeSkin)?.name ?? activeSkin)}</b> · Tenue : <b>${escape(FREE_OUTFIT_LABELS[curOutfit] ?? SHOP_ITEMS.find((s) => s.kind === 'outfit' && s.target === curOutfit)?.name ?? curOutfit)}</b></p>
      </div>
      <div class="bw-phone-card">
        <h4>Armes possédées (${ownedWeapons.length})</h4>
        <div class="bw-phone-list">
          ${ownedWeapons
            .map((wid) => {
              const spec = WEAPONS.find((w) => w.id === wid);
              const shop = SHOP_ITEMS.find((s) => s.kind === 'weapon' && s.target === wid);
              const label = spec?.name ?? shop?.name ?? wid.toUpperCase();
              const isAct = activeWep === wid;
              return `<div class="bw-phone-row-item">
                <div><strong>${escape(label)}</strong><small>${escape(shop?.subtitle ?? 'Dotation Blackline')}</small></div>
                <button type="button" class="${isAct ? 'primary-button' : 'secondary-button'}" data-arsenal-weapon="${wid}" ${isAct ? 'disabled' : ''}>${isAct ? 'ÉQUIPÉE' : 'ÉQUIPER'}</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
      <div class="bw-phone-card">
        <h4>Skins pour ${escape(WEAPONS.find((w) => w.id === activeWep)?.name ?? activeWep)} (${ownedSkins.length})</h4>
        <div class="bw-phone-list">
          ${ownedSkins
            .map((sk) => {
              const isAct = activeSkin === sk.id;
              return `<div class="bw-phone-row-item">
                <div><strong style="color:${sk.accent}">${escape(sk.name)}</strong><small>${escape(sk.pattern)}</small></div>
                <button type="button" class="${isAct ? 'primary-button' : 'secondary-button'}" data-arsenal-skin="${sk.id}" ${isAct ? 'disabled' : ''}>${isAct ? 'APPLIQUÉ' : 'APPLIQUER'}</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
      <div class="bw-phone-card">
        <h4>Tenues d’opérateur (${ownedOutfits.length})</h4>
        <div class="bw-phone-list">
          ${ownedOutfits
            .map((oid) => {
              const shop = SHOP_ITEMS.find((s) => s.kind === 'outfit' && s.target === oid);
              const label = FREE_OUTFIT_LABELS[oid] ?? shop?.name ?? oid.toUpperCase();
              const isAct = curOutfit === oid;
              return `<div class="bw-phone-row-item">
                <div><strong>${escape(label)}</strong><small>${escape(shop?.subtitle ?? 'Tenue réglementaire')}</small></div>
                <button type="button" class="${isAct ? 'primary-button' : 'secondary-button'}" data-arsenal-outfit="${oid}" ${isAct ? 'disabled' : ''}>${isAct ? 'PORTÉE' : 'PORTER'}</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'factions') {
    const reps = bw?.reputation ?? ui.profile.blackworld?.reputation ?? ({} as Partial<Record<(typeof DISTRICT_IDS)[number], number>>);
    const achMap = ui.profile.achievements ?? {};
    const unlockedCount = Object.keys(achMap).length;
    const kills = (bw?.sessionKills ?? 0) + (ui.profile.kills ?? 0);
    const distKm = ((bw?.sessionDistance ?? 0) / 1000).toFixed(2);
    const discoveredCount = bw?.discoveredDistricts.size ?? ui.profile.blackworld?.discoveredDistricts.length ?? 1;
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <span class="tiny-overline">${phoneIcon('users', 12)} RÉSEAU, FACTIONS &amp; STATISTIQUES</span>
        <div class="bw-phone-summary-pills">
          <span>Éliminations : <b>${kills}</b></span>
          <span>Distance session : <b>${distKm} km</b></span>
          <span>Secteurs : <b>${discoveredCount}/${DISTRICT_IDS.length}</b></span>
          <span>Succès : <b>${unlockedCount}/${ACHIEVEMENTS.length}</b></span>
        </div>
      </div>
      <div class="bw-phone-card">
        <h4>Réputation par quartier</h4>
        <div class="bw-phone-list">
          ${DISTRICT_IDS.map((id) => {
            const d = DISTRICTS[id];
            const val = reps[id] ?? 0;
            const pct = Math.max(0, Math.min(100, Math.round(((val + 100) / 200) * 100)));
            const status = val >= 30 ? 'Allié' : val <= -25 ? 'Hostile' : 'Neutre';
            return `<div class="bw-phone-card">
              <div class="bw-phone-row-item">
                <div><strong style="color:${d.accentHex}">${escape(d.name)}</strong><small>${status} · ${val >= 0 ? `+${val}` : val}</small></div>
                <span class="bw-phone-pill">${d.dangerLevel === 1 ? 'CALME' : d.dangerLevel === 2 ? 'TENDU' : 'CRITIQUE'}</span>
              </div>
              <div class="bw-rep-track"><i style="width:${pct}%;background:${d.accentHex}"></i></div>
            </div>`;
          }).join('')}
        </div>
      </div>
      <div class="bw-phone-card">
        <h4>Contacts Blackowl (${PHONE_CONTACTS.length})</h4>
        <div class="bw-phone-list">
          ${PHONE_CONTACTS.map(
            (c) => `<div class="bw-phone-row-item">
              <div><strong>${escape(c.name)}</strong><small>${escape(c.role)} — ${escape(c.note)}</small></div>
              <button type="button" class="secondary-button" data-contact-act="${c.actionType}">${escape(c.actionLabel)}</button>
            </div>`
          ).join('')}
        </div>
      </div>
      <div class="bw-phone-card">
        <h4>${phoneIcon('trophy', 15)} Succès récents (${unlockedCount}/${ACHIEVEMENTS.length})</h4>
        <div class="bw-phone-list">
          ${ACHIEVEMENTS.slice(0, 12)
            .map((a) => {
              const ok = Boolean(achMap[a.id]);
              return `<div class="bw-phone-row-item">
                <div><strong>${escape(a.titre)}</strong><small>${escape(a.description)}</small></div>
                <span class="bw-phone-pill ${ok ? 'bw-pill-ok' : ''}">${ok ? 'DÉBLOQUÉ ✓' : `+${a.recompenseBw} BW`}</span>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'pass') {
    const tiers = buildLocalMonthlyPassTiers(monthKey);
    const nextTier = nextPassTier(passClaimed);
    const pct = Math.round((passClaimed.length / PASS_TOTAL_TIERS) * 100);
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight bw-pass-hero">
        <div class="bw-phone-card-head">
          <span class="tiny-overline">${phoneIcon('pass', 13)} BLACKWORLD PASS</span>
          <span class="bw-phone-pill">${escape(monthLabel)}</span>
        </div>
        <h4>${escape(monthLabel)}</h4>
        <p>50 étapes mensuelles exclusives à BlackWorld · <b>${PASS_TIER_COST_BW} BW</b> par étape · Récompense + boost à chaque palier. Réinitialisé chaque mois.</p>
        <div class="bw-pass-progress-track"><i style="width:${pct}%"></i></div>
        <div class="bw-phone-card-head">
          <small><b>${passClaimed.length} / ${PASS_TOTAL_TIERS}</b> paliers débloqués</small>
          <small>Prochaine étape : <b>${nextTier <= PASS_TOTAL_TIERS ? `#${nextTier} (${PASS_TIER_COST_BW} BW)` : 'TERMINÉ ✓'}</b></small>
        </div>
      </div>
      ${
        activeBoosts.length > 0
          ? `<div class="bw-phone-card">
              <h4>${phoneIcon('zap', 15)} Boosts actifs (${activeBoosts.length})</h4>
              <div class="bw-phone-list">
                ${activeBoosts
                  .map((b) => {
                    const mins = Math.max(1, Math.ceil((b.expiresAt - Date.now()) / 60_000));
                    return `<div class="bw-phone-row-item">
                      <div><strong>${escape(b.label)}</strong><small>Actif en BlackWorld</small></div>
                      <span class="bw-phone-pill">${mins} min</span>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>`
          : ''
      }
      <div class="bw-pass-list">
        ${tiers
          .map((t) => {
            const unlocked = passClaimed.includes(t.tier);
            const isNext = t.tier === nextTier;
            const canBuy = isNext && credits >= t.costBw;
            return `<article class="bw-pass-tier ${unlocked ? 'claimed' : isNext ? 'next' : 'locked'}" style="--tier-color:${t.color}">
              <div class="bw-pass-tier-num"><span>#${t.tier}</span></div>
              <div class="bw-pass-tier-info">
                <strong>${escape(t.rewardName)}</strong>
                <small>${escape(t.rewardDescription)}</small>
                <span class="bw-pass-boost-tag">${phoneIcon('zap', 12)} ${escape(t.boostLabel)}</span>
              </div>
              <div class="bw-pass-tier-action">
                ${
                  unlocked
                    ? `<span class="bw-phone-pill bw-pill-ok">REÇU ✓</span>`
                    : isNext
                      ? `<button type="button" class="primary-button" data-pass-unlock="${t.tier}" ${canBuy ? '' : 'disabled'}>${canBuy ? `${t.costBw} BW` : `${t.costBw} BW`}</button>`
                      : `<span class="bw-phone-pill">VERROUILLÉ</span>`
                }
              </div>
            </article>`;
          })
          .join('')}
      </div>
    </div>`;
  }

  if (app === 'map') {
    const discovered = bw?.discoveredDistricts ?? new Set(['owl']);
    const gps = bw?.gpsTarget;
    const showHomeRoute = ui.settings.showHomeRoute !== false;
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <h4>${phoneIcon('navigation', 15)} Navigation &amp; Villa</h4>
        <div class="bw-phone-btn-row">
          <button type="button" class="primary-button" id="phone-tp-home">${phoneIcon('home', 14)} Rentrer à la Villa</button>
          <button type="button" class="secondary-button" id="phone-gps-home">${phoneIcon('mapPin', 14)} GPS : Ma Villa</button>
          <button type="button" class="secondary-button" id="phone-open-fullmap">${phoneIcon('map', 14)} Carte HD [M]</button>
        </div>
        <label class="bw-pset-row">
          <span>Chemin permanent vers ma Villa sur la carte</span>
          <input type="checkbox" ${showHomeRoute ? 'checked' : ''} data-pset-bool="showHomeRoute">
        </label>
        ${gps ? `<small class="bw-phone-muted">Balise GPS active en (${Math.round(gps.x)} ; ${Math.round(gps.z)}) — <button type="button" class="text-button" id="phone-gps-clear">Retirer</button></small>` : ''}
      </div>
      <div class="bw-phone-card">
        <h4>${phoneIcon('compass', 15)} Quartiers de Blackowl (${discovered.size}/6)</h4>
        <div class="bw-phone-list">
          ${DISTRICT_IDS.map((id) => {
            const d = DISTRICTS[id];
            const ok = discovered.has(id);
            const here = bw?.currentDistrict === id;
            return `<div class="bw-phone-row-item">
              <div><strong style="color:${d.accentHex}">${escape(d.name)}</strong><small>${escape(d.tagline)}</small></div>
              <button type="button" class="secondary-button" data-phone-ft="${id}" ${ok && !here ? '' : 'disabled'}>${here ? 'ICI' : ok ? 'VOYAGER' : 'VERROUILLÉ'}</button>
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'logistics') {
    const ov = bw?.getLogisticsOverview();
    if (!bw || !ov) {
      return `<div class="bw-phone-card"><p>Lancez BlackWorld pour accéder au Hub BlackFreight de Port-Aigue.</p></div>`;
    }
    const active = ov.activeContract;
    const statusLabel: Record<string, string> = {
      rack: 'Étagère (Entrepôt)',
      held: 'En main',
      truck: 'En soute camion',
      ground: 'Posé au sol',
      delivered: 'Livré ✓',
    };
    const kindLabel: Record<string, string> = {
      standard: 'STANDARD',
      fragile: 'FRAGILE',
      urgent: 'EXPRESS',
    };
    const hasRackParcels = Boolean(active && active.parcels.some((p) => p.status === 'rack'));
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <h4>${phoneIcon('truck', 15)} BlackFreight · Port-Aigue</h4>
        <p class="bw-phone-muted">Stock entrepôt : <strong>${ov.rackOccupied}/${ov.rackTotal} colis</strong> · Livrés : <strong>${ov.totalDelivered}</strong> (${ov.perfectDeliveries} intacts) · Gains : <strong>+${ov.totalEarnedBw} BW</strong></p>
        <div class="bw-phone-btn-row">
          <button type="button" class="secondary-button" id="phone-log-gps-hub">${phoneIcon('mapPin', 14)} GPS : Entrepôt</button>
          <button type="button" class="secondary-button" id="phone-log-recall" ${bw.trucks.isPlayerInTruck ? 'disabled' : ''}>${phoneIcon('truck', 14)} Rappeler BF-01 au Quai</button>
        </div>
      </div>
      ${
        active && !active.completed
          ? `<div class="bw-phone-card highlight">
              <h4>${phoneIcon('box', 15)} Tournée active · ${escape(active.title)}</h4>
              <div class="bw-phone-list">
                ${active.parcels
                  .map(
                    (pkg) => `<div class="bw-phone-row-item">
                    <div>
                      <strong>[${kindLabel[pkg.kind] ?? 'COLIS'}] ${escape(pkg.label)}</strong>
                      <small>${escape(pkg.destinationName)} · ${escape(DISTRICTS[pkg.district]?.short ?? pkg.district)} · ${statusLabel[pkg.status] ?? pkg.status} (${Math.round(pkg.integrity)}%)</small>
                    </div>
                    ${
                      pkg.status !== 'delivered'
                        ? `<button type="button" class="secondary-button" data-log-gps-stop="${pkg.id}">GPS</button>`
                        : '<span class="bw-phone-muted">OK</span>'
                    }
                  </div>`
                  )
                  .join('')}
              </div>
              <div class="bw-phone-btn-row">
                ${
                  hasRackParcels && ov.nearHub
                    ? `<button type="button" class="primary-button" id="phone-log-preload">${phoneIcon('box', 14)} Charger quai dans BF-01</button>`
                    : ''
                }
                <button type="button" class="secondary-button" id="phone-log-cancel">Annuler tournée</button>
              </div>
            </div>`
          : ''
      }
      <div class="bw-phone-card">
        <h4>${phoneIcon('box', 15)} Contrats d'expédition disponibles</h4>
        <div class="bw-phone-list">
          ${ov.availableContracts
            .map((c) => {
              const destSummary = c.parcels.map((p) => p.destinationName).join(' · ');
              return `<div class="bw-phone-row-item">
                <div>
                  <strong>${escape(c.title)} (${escape(c.tierLabel)})</strong>
                  <small>+${c.rewardBw} BW · +${c.rewardXp} XP${c.timeLimitSec ? ` · ⏱ ${c.timeLimitSec}s` : ''}<br>${escape(destSummary)}</small>
                </div>
                <button type="button" class="primary-button" data-log-accept="${c.id}" ${active && !active.completed ? 'disabled' : ''}>Accepter</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'missions') {
    const mm = bw?.missions;
    if (!mm) return `<div class="bw-phone-card"><p>Démarrez BlackWorld pour suivre les missions.</p></div>`;
    const active = mm.active;
    return `<div class="bw-phone-stack">
      ${
        active
          ? `<div class="bw-phone-card highlight">
              <span class="tiny-overline">${phoneIcon('target', 12)} MISSION ACTIVE</span>
              <h4>${escape(active.def.title)}</h4>
              <p>${escape(mm.currentStep()?.label ?? active.def.briefing)}</p>
              <button type="button" class="secondary-button" id="phone-abandon-mission">Abandonner</button>
            </div>`
          : ''
      }
      <div class="bw-phone-card">
        <h4>${phoneIcon('flag', 15)} Campagne Principale (${mm.completedCampaignIds.size}/${mm.campaign.length})</h4>
        <div class="bw-phone-list">
          ${mm.campaign
            .map((m, idx) => {
              const done = mm.completedCampaignIds.has(m.id);
              const isAct = active?.def.id === m.id;
              return `<div class="bw-phone-row-item">
                <div><strong>Ch.${idx + 1} · ${escape(m.title)}</strong><small>+${mm.rewardBwOf(m)} BW · +${mm.rewardXpOf(m)} XP</small></div>
                <button type="button" class="${isAct ? 'secondary-button' : 'primary-button'}" data-phone-camp="${m.id}" ${isAct ? 'disabled' : ''}>${isAct ? 'EN COURS' : done ? 'REJOUER' : 'LANCER'}</button>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'quests') {
    const mm = bw?.missions;
    const activeQuests = questCatalog ? quetesActives(questCatalog, ui.profile) : null;
    const allQ = activeQuests ? [...activeQuests.daily, ...activeQuests.weekly] : [];
    return `<div class="bw-phone-stack">
      ${
        allQ.length
          ? `<div class="bw-phone-card">
              <h4>${phoneIcon('trophy', 15)} Quêtes du Jour &amp; Hebdomadaires</h4>
              <div class="bw-phone-list">
                ${allQ
                  .map(
                    (q) => `<div class="bw-phone-row-item">
                      <div><strong>${escape(q.titre)}</strong><small>${q.progress}/${q.objectif} · +${q.recompenseBw} BW</small></div>
                      ${
                        q.claimed
                          ? '<span class="bw-phone-pill">OK</span>'
                          : q.completed
                            ? `<button type="button" class="primary-button" data-phone-claim="${escape(q.cle)}">RÉCLAMER</button>`
                            : `<span class="bw-phone-pill">${Math.round((q.progress / Math.max(1, q.objectif)) * 100)}%</span>`
                      }
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }
      ${
        mm
          ? `<div class="bw-phone-card">
              <h4>${phoneIcon('zap', 15)} Missions Secondaires &amp; Contrats</h4>
              <div class="bw-phone-list">
                ${mm.sideMissions
                  .map((m) => {
                    const done = mm.completedSideIds.has(m.id);
                    return `<div class="bw-phone-row-item">
                      <div><strong>${escape(m.title)}</strong><small>${escape(DISTRICTS[m.district].short)} · +${mm.rewardBwOf(m)} BW</small></div>
                      <button type="button" class="secondary-button" data-phone-side="${m.id}">${done ? 'REJOUER' : 'LANCER'}</button>
                    </div>`;
                  })
                  .join('')}
                ${mm.availableContracts
                  .map(
                    (c) => `<div class="bw-phone-row-item">
                      <div><strong>${escape(c.title)}</strong><small>Contrat · +${mm.rewardBwOf(c)} BW</small></div>
                      <button type="button" class="primary-button" data-phone-contract="${c.id}">ACCEPTER</button>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }
    </div>`;
  }

  if (app === 'chapters') {
    const doneCount = bw?.missions.completedCampaignIds.size ?? 0;
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <span class="tiny-overline">${phoneIcon('flag', 12)} FEUILLE DE ROUTE NARRATIVE</span>
        <h4>Chapitres Futurs de BlackWorld (11+)</h4>
        <p>Progression actuelle : <b>${doneCount} / 10</b> chapitres principaux accomplis.</p>
      </div>
      ${FUTURE_CHAPTERS.map(
        (ch) => `<div class="bw-phone-card">
          <div class="bw-phone-card-head">
            <span class="bw-phone-pill" style="color:${DISTRICTS[ch.district].accentHex}">${escape(DISTRICTS[ch.district].short)}</span>
            <em class="bw-phone-status">${escape(ch.status)}</em>
          </div>
          <h4>Chapitre ${ch.number} · ${escape(ch.title)}</h4>
          <p>${escape(ch.teaser)}</p>
          <small class="bw-phone-muted">Prérequis : ${escape(ch.prerequisite)}</small>
        </div>`
      ).join('')}
    </div>`;
  }

  if (app === 'settings') {
    const s = ui.settings;
    return `<div class="bw-phone-stack">
      <div class="bw-inline-tabs">
        <button type="button" data-pset-tab="audio" class="${settingsTab === 'audio' ? 'active' : ''}">Audio</button>
        <button type="button" data-pset-tab="visual" class="${settingsTab === 'visual' ? 'active' : ''}">Visuels</button>
        <button type="button" data-pset-tab="controls" class="${settingsTab === 'controls' ? 'active' : ''}">Contrôles</button>
      </div>
      <div class="bw-phone-card">
        ${
          settingsTab === 'audio'
            ? `<label class="bw-pset-row"><span>Volume principal (${Math.round(s.volume * 100)} %)</span><input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-pset-num="volume"></label>
               <label class="bw-pset-row"><span>Effets sonores d’impact</span><input type="checkbox" ${s.hitmarkerSound !== false ? 'checked' : ''} data-pset-bool="hitmarkerSound"></label>
               <label class="bw-pset-row"><span>Retour haptique (mobile)</span><input type="checkbox" ${s.vibration !== false ? 'checked' : ''} data-pset-bool="vibration"></label>`
            : settingsTab === 'visual'
              ? `<label class="bw-pset-row"><span>Apparence OWL-OS</span><select data-pset-str="phoneTheme">
                   <option value="dark" ${(s.phoneTheme ?? 'dark') === 'dark' ? 'selected' : ''}>Mode Sombre</option>
                   <option value="light" ${s.phoneTheme === 'light' ? 'selected' : ''}>Mode Clair</option>
                 </select></label>
                 <label class="bw-pset-row"><span>Chemin permanent vers la Villa</span><input type="checkbox" ${s.showHomeRoute !== false ? 'checked' : ''} data-pset-bool="showHomeRoute"></label>
                 <label class="bw-pset-row"><span>Qualité graphique</span><select data-pset-str="quality">
                   ${(['auto', 'performance', 'balanced', 'ultra'] as QualitySetting[]).map((q) => `<option value="${q}" ${s.quality === q ? 'selected' : ''}>${q.toUpperCase()}</option>`).join('')}
                 </select></label>
                 <label class="bw-pset-row"><span>Résolution de rendu</span><select data-pset-str="renderResolution">
                   ${(['auto', 'native', '1080p', '1440p', '4k', '8k'] as const).map((r) => `<option value="${r}" ${(s.renderResolution ?? 'auto') === r ? 'selected' : ''}>${r.toUpperCase()}</option>`).join('')}
                 </select></label>
                 <label class="bw-pset-row"><span>Champ de vision FOV (${s.fov}°)</span><input type="range" min="65" max="110" step="1" value="${s.fov}" data-pset-num="fov"></label>
                 <label class="bw-pset-row"><span>Afficher les FPS</span><input type="checkbox" ${s.showFPS ? 'checked' : ''} data-pset-bool="showFPS"></label>
                 <label class="bw-pset-row"><span>Effets d’écran / Bloom</span><input type="checkbox" ${s.screenEffects !== false ? 'checked' : ''} data-pset-bool="screenEffects"></label>
                 <label class="bw-pset-row"><span>Mouvements caméra</span><select data-pset-str="motionLevel">
                   ${(['full', 'reduced', 'off'] as const).map((m) => `<option value="${m}" ${(s.motionLevel ?? 'full') === m ? 'selected' : ''}>${m === 'full' ? 'Complets' : m === 'reduced' ? 'Réduits' : 'Désactivés'}</option>`).join('')}
                 </select></label>
                 <label class="bw-pset-row"><span>Économiseur batterie</span><input type="checkbox" ${s.batterySaver ? 'checked' : ''} data-pset-bool="batterySaver"></label>`
              : `<label class="bw-pset-row"><span>Sensibilité (${s.sensitivity.toFixed(2)})</span><input type="range" min="0.2" max="3" step="0.05" value="${s.sensitivity}" data-pset-num="sensitivity"></label>
                 <label class="bw-pset-row"><span>Sensibilité visée (${(s.adsSensitivity ?? 1).toFixed(2)})</span><input type="range" min="0.3" max="1.5" step="0.05" value="${s.adsSensitivity ?? 1}" data-pset-num="adsSensitivity"></label>
                 <label class="bw-pset-row"><span>Inverser axe Y</span><input type="checkbox" ${s.invertY ? 'checked' : ''} data-pset-bool="invertY"></label>
                 <label class="bw-pset-row"><span>Sprint automatique</span><input type="checkbox" ${s.autoSprint ? 'checked' : ''} data-pset-bool="autoSprint"></label>
                 <label class="bw-pset-row"><span>Rechargement automatique</span><input type="checkbox" ${s.autoReload !== false ? 'checked' : ''} data-pset-bool="autoReload"></label>
                 <label class="bw-pset-row"><span>Style de réticule</span><select data-pset-str="reticleStyle">
                   ${(['dot', 'cross', 'circle'] as const).map((r) => `<option value="${r}" ${(s.reticleStyle ?? 'dot') === r ? 'selected' : ''}>${r.toUpperCase()}</option>`).join('')}
                 </select></label>`
        }
        <small class="bw-phone-muted">Synchronisé en direct avec votre session et votre compte mAI.</small>
      </div>
    </div>`;
  }

  if (app === 'shop') {
    const col = normalizeCollection(
      ui.profile.collection,
      ui.profile.xp,
      ui.profile.bwBonus ?? 0,
      ui.profile.blackworld?.passSpent ?? 0
    );
    const personalId = ownsVehicle(col, ui.profile.blackworld?.personalVehicle)
      ? ui.profile.blackworld!.personalVehicle!
      : DEFAULT_PERSONAL_VEHICLE;
    const starter = PERSONAL_VEHICLES[0];
    const items = SHOP_ITEMS.filter(
      (i) =>
        shopFilter === 'all' ||
        (shopFilter === 'vehicles' && i.kind === 'vehicle') ||
        (shopFilter === 'weapons' && i.kind === 'weapon') ||
        (shopFilter === 'skins' && i.kind === 'skin') ||
        (shopFilter === 'outfits' && i.kind === 'outfit') ||
        (shopFilter === 'boosts' && i.kind === 'boost') ||
        (shopFilter === 'effects' && (i.kind === 'shot' || i.kind === 'kill'))
    );
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <div class="bw-phone-row-item">
          <div><strong>${phoneIcon('pass', 14)} BlackWorld Pass · ${escape(monthLabel)}</strong><small>${passClaimed.length}/${PASS_TOTAL_TIERS} paliers · ${PASS_TIER_COST_BW} BW/étape</small></div>
          <button type="button" class="primary-button" data-phone-app="pass">OUVRIR</button>
        </div>
      </div>
      <div class="bw-inline-tabs">
        ${[['all', 'Tout'], ['vehicles', 'Véhicules'], ['weapons', 'Armes'], ['outfits', 'Tenues'], ['skins', 'Skins'], ['boosts', 'Boosts'], ['effects', 'Effets']].map(
          ([id, lbl]) => `<button type="button" data-phone-sfilter="${id}" class="${shopFilter === id ? 'active' : ''}">${lbl}</button>`
        ).join('')}
      </div>
      ${shopFilter === 'all' || shopFilter === 'vehicles' ? garageManagementMarkup(ui.profile, 'phone-') : ''}
      ${
        shopFilter === 'all' || shopFilter === 'vehicles'
          ? `<div class="bw-phone-card">
              <div class="bw-phone-row-item">
                <div><strong>${escape(starter.name)}</strong><small>${escape(starter.subtitle)}</small></div>
                <button type="button" class="secondary-button" data-phone-personal="${starter.id}" ${personalId === starter.id ? 'disabled' : ''}>${personalId === starter.id ? 'ACTIF' : 'CHOISIR'}</button>
              </div>
              ${vehiclePreviewHtml(starter.id, resolveVehicleColorHex(ui.profile, starter.id))}
            </div>`
          : ''
      }
      ${items
        .map((item) => {
          const isBoost = item.kind === 'boost';
          const owned = !isBoost && col.purchases.includes(item.id);
          const price = scaleShopPrice(item.price, ui.profile.blackworld?.difficulty);
          const active =
            item.kind === 'weapon'
              ? ui.profile.weapon === item.target
              : item.kind === 'skin'
                ? (ui.profile.weaponProgress?.[ui.profile.weapon]?.skin ?? 'factory') === item.target
                : item.kind === 'outfit'
                  ? ui.profile.career?.appearance?.self === item.target
                  : item.kind === 'vehicle'
                    ? personalId === item.target
                    : item.kind === 'shot' || item.kind === 'kill'
                      ? col[item.kind] === item.target
                      : false;
          return `<div class="bw-phone-card">
            <div class="bw-phone-row-item">
              <div><strong>${escape(item.name)}</strong><small>${escape(item.subtitle)}</small></div>
              <button type="button" class="${owned ? 'secondary-button' : 'primary-button'}" ${owned ? `data-phone-equip="${item.id}"` : `data-phone-buy="${item.id}"`} ${(owned && active) || (!owned && credits < price) ? 'disabled' : ''}>
                ${owned ? (active ? 'ÉQUIPÉ' : 'ÉQUIPER') : `${price} BW`}
              </button>
            </div>
            ${item.kind === 'vehicle' ? vehiclePreviewHtml(item.target, resolveVehicleColorHex(ui.profile, item.target)) : `<small class="bw-phone-muted">${escape(item.description)}</small>`}
          </div>`;
        })
        .join('')}
    </div>`;
  }

  if (app === 'bank') {
    const xpBw = Math.floor((ui.profile.xp || 0) / XP_PER_BW);
    const bonusBw = ui.profile.bwBonus ?? 0;
    const history = bw?.bankHistory ?? ui.profile.blackworld?.bankHistory ?? [];
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <span class="tiny-overline">${phoneIcon('bank', 12)} BANQUE CENTRALE BLACKOWL · ${escape(ui.settings.callsign)}</span>
        <div class="bw-bank-balance">${credits.toLocaleString('fr-FR')} <em>BW</em></div>
        <div class="bw-phone-summary-pills">
          <span>Dotation : <b>${STARTING_BW} BW</b></span>
          <span>Expérience (1/${XP_PER_BW} XP) : <b>+${xpBw} BW</b></span>
          <span>Missions, Pass &amp; Courriers : <b>+${bonusBw} BW</b></span>
        </div>
      </div>
      <div class="bw-phone-card">
        <h4>Relevé des opérations récentes</h4>
        ${
          history.length
            ? `<div class="bw-phone-list">${history
                .slice(0, 15)
                .map(
                  (h) => `<div class="bw-phone-row-item">
                    <div><strong>${escape(h.label)}</strong><small>${new Date(h.at || Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</small></div>
                    <b class="${h.delta >= 0 ? 'bw-delta-pos' : 'bw-delta-neg'}">${h.delta >= 0 ? `+${h.delta}` : h.delta} BW</b>
                  </div>`
                )
                .join('')}</div>`
            : `<p class="bw-phone-muted">Aucune transaction enregistrée pour cette session. Achetez un objet ou débloquez une étape du BlackWorld Pass.</p>`
        }
      </div>
    </div>`;
  }

  if (app === 'guides') {
    const entries =
      guideTab === 'house'
        ? [
            { title: 'Villa 2 Étages (Quartier Owl)', text: 'RDC : Salon (TV & Radio Hi-Fi), Cuisine équipée (repas & boost endurance), Arsenal sécurisé, Hall & Panneau d’alarme, Garage 2 places avec atelier d’entretien. 1er étage : Bureau (PC & Coffre-fort), Chambre, Sport, Salle de bain et Dressing.' },
            { title: 'Itinéraire permanent sur la carte', text: 'Votre Villa est localisée en permanence sur la minimap et la carte [M] avec un itinéraire routier dédié en cyan.' },
            { title: 'Garage 2 Places & Boîte aux lettres', text: 'Assignez jusqu’à 2 véhicules (voitures, scooters et motos) dans votre garage, réparez-les à l’établi et relevez vos courriers.' },
          ]
        : guideTab === 'blackworld'
          ? BLACKWORLD_GUIDE_STEPS.map((s) => ({ title: s.title, text: `${s.text} — Astuce : ${s.tip}` }))
          : BLACKLINE_GUIDE_STEPS.map((s) => ({ title: s.title, text: `${s.text} — Astuce : ${s.tip}` }));
    return `<div class="bw-phone-stack">
      <div class="bw-inline-tabs">
        <button type="button" data-pguide-tab="house" class="${guideTab === 'house' ? 'active' : ''}">Ma Villa</button>
        <button type="button" data-pguide-tab="blackworld" class="${guideTab === 'blackworld' ? 'active' : ''}">BlackWorld</button>
        <button type="button" data-pguide-tab="blackline" class="${guideTab === 'blackline' ? 'active' : ''}">Combat</button>
      </div>
      ${entries
        .map((e) => `<div class="bw-phone-card"><h4>${escape(e.title)}</h4><p>${escape(e.text)}</p></div>`)
        .join('')}
    </div>`;
  }

  if (app === 'difficulty') {
    const cur = ui.game?.bwDifficulty ?? ui.profile.blackworld?.difficulty ?? 'normal';
    const prof = BLACKWORLD_DIFFICULTY_PROFILES[cur];
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card">
        <h4>${phoneIcon('gauge', 15)} Niveau de Difficulté BlackWorld</h4>
        ${difficultyPickerMarkup(cur, false)}
      </div>
      <div class="bw-phone-card highlight">
        <h4>Impact actif (${escape(prof.label)})</h4>
        <div class="bw-phone-list">
          <div class="bw-phone-row-item"><span>Prix en boutique</span><b>×${prof.shopPriceMult.toFixed(2)}</b></div>
          <div class="bw-phone-row-item"><span>Récompenses BW &amp; XP</span><b>×${prof.rewardMult.toFixed(2)}</b></div>
          <div class="bw-phone-row-item"><span>Résistance véhicules</span><b>×${prof.vehicleHealthMult.toFixed(2)}</b></div>
        </div>
      </div>
    </div>`;
  }

  if (app === 'house') {
    const doorOpen = bw?.garageDoorOpen ?? true;
    const securityOn = bw?.houseSecurityArmed ?? false;
    const stereoOn = bw?.houseStereoOn ?? false;
    const personal = personalVehicleById(bw?.personalVehicle ?? DEFAULT_PERSONAL_VEHICLE);
    const lights = (bw?.houseLights ?? {}) as Partial<Record<HouseRoomId, boolean>>;
    return `<div class="bw-phone-stack">
      <div class="bw-phone-card highlight">
        <span class="tiny-overline">${phoneIcon('home', 12)} ${PLAYER_HOUSE_NAME} · DOMOTIQUE &amp; SERVICES</span>
        <div class="bw-phone-btn-row">
          <button type="button" class="primary-button" id="phone-deliver-car">${phoneIcon('car', 14)} Livrer ${escape(personal.name)}</button>
          <button type="button" class="secondary-button" id="phone-garage-door">${doorOpen ? 'Fermer porte garage' : 'Ouvrir porte garage'}</button>
          <button type="button" class="secondary-button" id="phone-tp-home">Rentrer à la Villa</button>
          <button type="button" class="secondary-button" id="phone-reset-props">Ranger / Réparer la Villa</button>
        </div>
        <div class="bw-phone-btn-row">
          <button type="button" class="secondary-button ${securityOn ? 'active' : ''}" id="phone-house-security">${phoneIcon('shield', 14)} Sécurité : ${securityOn ? 'ARMÉE' : 'OFF'}</button>
          <button type="button" class="secondary-button ${stereoOn ? 'active' : ''}" id="phone-house-stereo">${phoneIcon('radio', 14)} Hi-Fi : ${stereoOn ? 'ON' : 'OFF'}</button>
          <button type="button" class="secondary-button" id="phone-house-safe">${phoneIcon('gift', 14)} Coffre-fort</button>
          <button type="button" class="secondary-button" id="phone-house-service">${phoneIcon('wrench', 14)} Entretien garage</button>
        </div>
      </div>
      ${garageManagementMarkup(ui.profile, 'phone-')}
      <div class="bw-phone-card">
        <h4>${phoneIcon('lightbulb', 15)} Éclairage des pièces (${HOUSE_ROOMS.length})</h4>
        <div class="bw-phone-lights-grid">
          ${HOUSE_ROOMS.map((r) => {
            const on = lights[r.id] !== false;
            return `<button type="button" class="bw-light-btn ${on ? 'on' : ''}" data-phone-light="${r.id}">
              <span>${escape(r.label)}</span>
              <b>${on ? 'ON' : 'OFF'}</b>
            </button>`;
          }).join('')}
        </div>
      </div>
    </div>`;
  }

  if (app === 'messages') {
    const claimed = bw?.mailboxClaimed ?? new Set<string>();
    const unread = PLAYER_MAILBOX_ENTRIES.filter((m) => !claimed.has(m.id)).length;
    return `<div class="bw-phone-stack">
      ${
        unread > 0
          ? `<div class="bw-phone-card highlight">
              <div class="bw-phone-row-item">
                <div><strong>${phoneIcon('mail', 14)} ${unread} colis en boîte aux lettres</strong><small>Réclamez vos courriers directement ou devant l'allée.</small></div>
                <button type="button" class="primary-button" id="phone-claim-mail">TOUT RELEVER</button>
              </div>
            </div>`
          : ''
      }
      ${PLAYER_MAILBOX_ENTRIES.map((m) => {
        const isClaimed = claimed.has(m.id);
        return `<div class="bw-phone-card">
          <div class="bw-phone-card-head"><strong>${escape(m.sender)}</strong><small>${escape(m.dateLabel)}</small></div>
          <h4>${escape(m.subject)}</h4>
          <p>${escape(m.body)}</p>
          <span class="bw-phone-pill">${isClaimed ? 'COLIS REÇU ✓' : `COLIS DISPONIBLE : +${m.rewardBw} BW · +${m.rewardXp} XP`}</span>
        </div>`;
      }).join('')}
    </div>`;
  }

  const now = new Date();
  const pct = Math.round(realTimeDayFactor(now) * 100);
  const sun = solarTimes(now);
  return `<div class="bw-phone-stack">
    <div class="bw-phone-card highlight bw-phone-clock-full">
      <span class="tiny-overline">${phoneIcon('clock', 12)} HORLOGE MONDIALE EN DIRECT</span>
      <strong id="bw-phone-big-clock">${escape(clk.time)}</strong>
      <span id="bw-phone-big-date">${escape(clk.dateLabel)}</span>
      <small>Luminosité actuelle à Blackowl : <b>${pct} % (${escape(worldPhaseLabel(now))})</b></small>
    </div>
    <div class="bw-phone-card">
      <h4>Soleil aujourd’hui</h4>
      <p>Aube ${formatHours(sun.dawn)} · Lever ${formatHours(sun.sunrise)} · Coucher ${formatHours(sun.sunset)} · Nuit ${formatHours(sun.dusk)}</p>
      <small>Le cycle jour / nuit suit votre heure locale et la saison.</small>
    </div>
  </div>`;
}

function applyShopBoostEffect(ui: UI, target: string): void {
  const g = ui.game;
  if (target === 'bw_mult_25') {
    addTimedBoost(ui.profile, { id: 'shop-bw-25', kind: 'bw_mult', label: 'Boost primes BW +25 %', value: 25 }, 30);
  } else if (target === 'xp_mult_30') {
    addTimedBoost(ui.profile, { id: 'shop-xp-30', kind: 'xp_mult', label: 'Boost XP +30 %', value: 30 }, 30);
  } else if (target === 'stamina_pro') {
    addTimedBoost(ui.profile, { id: 'shop-stamina', kind: 'stamina', label: 'Pack Endurance Pro +25 %', value: 25 }, 30);
    if (g) g.stamina = 100;
  } else if (target === 'kevlar_vest') {
    if (g) g.player.armor = Math.min(100, (g.player.armor ?? 0) + 35);
    addTimedBoost(ui.profile, { id: 'shop-kevlar', kind: 'armor', label: 'Gilet Kevlar +35 armure', value: 35 }, 30);
  } else if (target === 'vehicle_kit') {
    addTimedBoost(ui.profile, { id: 'shop-chassis', kind: 'vehicle_durability', label: 'Châssis renforcé +25 %', value: 25 }, 30);
    g?.blackworld?.serviceGarageVehicles();
  }
}

function bindPhoneInteractions(
  ui: UI,
  layer: HTMLElement,
  render: (preserveScroll?: boolean) => void,
  questCatalog: Awaited<ReturnType<typeof loadQuestCatalog>> | null
): void {
  const bw = ui.game?.blackworld;

  const applyPhoneSettingsChange = (patch: Partial<Settings>) => {
    const merged = normalizeSettings({ ...ui.settings, ...patch }, ui.mobile);
    Object.assign(ui.settings, merged);
    saveSettings(ui.settings);
    ui.game?.applySettings(ui.settings);
    emitHostSettingsUpdate(ui.settings);
  };

  layer.querySelector('#bw-phone-close')?.addEventListener('click', () => closeSmartphone(ui, true));
  layer.querySelector('#bw-phone-back')?.addEventListener('click', () => {
    activeApp = 'home';
    ui.game?.audio.ui();
    render(false);
  });
  layer.querySelector('#bw-phone-theme-toggle')?.addEventListener('click', () => {
    const next = ui.settings.phoneTheme === 'light' ? 'dark' : 'light';
    applyPhoneSettingsChange({ phoneTheme: next });
    ui.game?.audio.ui();
    render(true);
  });

  layer.querySelectorAll<HTMLElement>('[data-phone-app]').forEach((btn) => {
    btn.onclick = () => {
      activeApp = btn.dataset.phoneApp as PhoneAppId;
      ui.game?.audio.ui();
      render(false);
    };
  });

  // BlackWorld Pass : déblocage séquentiel 1 → 50 (150 BW / étape)
  layer.querySelectorAll<HTMLButtonElement>('[data-pass-unlock]').forEach((btn) => {
    btn.onclick = () => {
      const tierNum = Number(btn.dataset.passUnlock);
      const res = unlockPassTierLocal(ui.profile, tierNum);
      if (res.ok && res.tier) {
        if (res.armorBonus && ui.game) {
          ui.game.player.armor = Math.min(100, (ui.game.player.armor ?? 0) + res.armorBonus);
        }
        bw?.recordBankEntry(`Pass BW #${tierNum} · ${res.tier.rewardName}`, -res.tier.costBw, ui.profile);
        bw?.syncGarageFromProfile(ui.profile);
        evaluateAchievements(ui.profile);
        saveProfile(ui.profile);
        if (ui.game) {
          ui.game.bwBalance = wallet(ui.profile);
          ui.game.syncEquipment(ui.profile);
        }
        void persistPassTierClaimToServer(tierNum);
      }
      ui.notice(res.message);
      render(true);
    };
  });

  // Carte & Fast Travel + Téléportation Villa animée (Hall ou Garage)
  const triggerHomeTp = (dest: HomeTeleportTarget = 'entree') => {
    closeSmartphone(ui, true);
    if (bw?.requestTeleportHome(dest)) {
      ui.notice(dest === 'garage' ? 'Téléportation vers le Garage de votre Villa.' : 'Téléportation vers le Hall de votre Villa.');
    }
  };
  layer.querySelector('#phone-tp-home')?.addEventListener('click', () => triggerHomeTp('entree'));
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-tp-home]').forEach((b) => {
    b.onclick = () => triggerHomeTp((b.dataset.phoneTpHome as HomeTeleportTarget) || 'entree');
  });

  // Service Voiturier
  layer.querySelectorAll<HTMLButtonElement>('[data-valet-slot]').forEach((b) => {
    b.onclick = () => {
      const slot = Number(b.dataset.valetSlot) as 0 | 1;
      const res = bw?.callValetService(slot);
      if (res) {
        ui.notice(res.message);
        if (res.ok) closeSmartphone(ui, true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-valet-model]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.valetModel as PersonalVehicleModelId;
      const res = bw?.callValetService(id);
      if (res) {
        if (res.ok && setPersonalVehicleChoice(ui.profile, id)) {
          assignGarageSlot(ui.profile, 0, id);
          saveProfile(ui.profile);
        }
        ui.notice(res.message);
        if (res.ok) closeSmartphone(ui, true);
      }
    };
  });
  layer.querySelector('#phone-valet-repair')?.addEventListener('click', () => {
    bw?.serviceGarageVehicles(ui.profile);
    saveProfile(ui.profile);
    ui.notice('Voiturier : véhicules réparés à 100 % et blindage renforcé (+15 %).');
    render(true);
  });

  // Radio Blackowl FM
  layer.querySelector('#phone-radio-toggle')?.addEventListener('click', () => {
    const cur = bw?.radioStation ?? 'off';
    bw?.setRadio(cur === 'off' ? 'synthwave' : 'off');
    render(true);
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-radio-station]').forEach((b) => {
    b.onclick = () => {
      const st = b.dataset.radioStation as RadioStationId;
      bw?.setRadio(st);
      const spec = RADIO_STATIONS.find((s) => s.id === st);
      ui.notice(st === 'off' ? 'Radio Blackowl FM coupée.' : `Radio Blackowl FM · ${spec?.freq ?? ''} ${spec?.name ?? ''}`);
      render(true);
    };
  });
  layer.querySelector<HTMLInputElement>('#phone-radio-volume')?.addEventListener('input', (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    const cur = bw?.radioStation ?? 'off';
    bw?.setRadio(cur, val);
    const lbl = (ev.target as HTMLInputElement).previousElementSibling;
    if (lbl) lbl.textContent = `Volume Radio (${Math.round(val * 100)} %)`;
  });

  // Arsenal & Tenue rapide
  layer.querySelectorAll<HTMLButtonElement>('[data-arsenal-weapon]').forEach((b) => {
    b.onclick = () => {
      const wid = b.dataset.arsenalWeapon!;
      if (equipLoadoutWeapon(ui.profile, wid)) {
        ui.config.weapon = ui.profile.weapon;
        saveProfile(ui.profile);
        ui.game?.syncEquipment(ui.profile);
        ui.notice(`Arme équipée : ${WEAPONS.find((w) => w.id === wid)?.name ?? wid.toUpperCase()}`);
        render(true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-arsenal-skin]').forEach((b) => {
    b.onclick = () => {
      const sid = b.dataset.arsenalSkin!;
      const wid = ui.profile.weapon;
      const wp = ui.profile.weaponProgress?.[wid];
      const lvl = weaponLevel(wp?.xp ?? 0);
      const col = normalizeCollection(ui.profile.collection, ui.profile.xp, ui.profile.bwBonus ?? 0, ui.profile.blackworld?.passSpent ?? 0);
      if (ownsSkin(col, sid, lvl)) {
        if (wp) wp.skin = sid as NonNullable<typeof wp>['skin'];
        ui.profile.collection = col;
        saveProfile(ui.profile);
        ui.game?.syncEquipment(ui.profile);
        ui.notice(`Skin appliqué : ${SKINS.find((s) => s.id === sid)?.name ?? sid}`);
        render(true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-arsenal-outfit]').forEach((b) => {
    b.onclick = () => {
      const oid = b.dataset.arsenalOutfit!;
      const col = normalizeCollection(ui.profile.collection, ui.profile.xp, ui.profile.bwBonus ?? 0, ui.profile.blackworld?.passSpent ?? 0);
      if (ownsOutfit(col, oid)) {
        ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
        ui.profile.career.appearance.self = oid;
        saveProfile(ui.profile);
        ui.game?.syncEquipment(ui.profile);
        ui.notice(`Tenue équipée : ${FREE_OUTFIT_LABELS[oid] ?? SHOP_ITEMS.find((s) => s.kind === 'outfit' && s.target === oid)?.name ?? oid}`);
        render(true);
      }
    };
  });

  // Contacts & Actions rapides Factions
  layer.querySelectorAll<HTMLButtonElement>('[data-contact-act]').forEach((b) => {
    b.onclick = () => {
      const act = b.dataset.contactAct;
      if (act === 'valet') {
        activeApp = 'valet';
        render(false);
      } else if (act === 'quests') {
        activeApp = 'quests';
        render(false);
      } else if (act === 'shop_armory') {
        activeApp = 'shop';
        shopFilter = 'weapons';
        render(false);
      } else if (act === 'gps_villa') {
        bw?.setGpsTarget({ x: PLAYER_HOUSE_LOT.drivewayDelivery.x, z: PLAYER_HOUSE_LOT.drivewayDelivery.z });
        ui.notice('GPS réglé sur la Villa N° 1 Owl.');
      }
    };
  });
  layer.querySelector('#phone-gps-home')?.addEventListener('click', () => {
    bw?.setGpsTarget({ x: PLAYER_HOUSE_LOT.drivewayDelivery.x, z: PLAYER_HOUSE_LOT.drivewayDelivery.z });
    ui.notice('GPS réglé sur votre villa.');
    render(true);
  });
  layer.querySelector('#phone-gps-clear')?.addEventListener('click', () => {
    bw?.setGpsTarget(null);
    render(true);
  });
  layer.querySelector('#phone-log-gps-hub')?.addEventListener('click', () => {
    bw?.setGpsTarget({ x: WAREHOUSE_HUB.buildingCenter.x, z: WAREHOUSE_HUB.buildingCenter.z });
    ui.notice('GPS réglé sur le Hub Logistique BlackFreight (Port-Aigue).');
    render(true);
  });
  layer.querySelector('#phone-log-recall')?.addEventListener('click', () => {
    if (bw?.trucks.recallPlayerTruck()) {
      ui.notice('Camion BF-01 ramené sur QUAI 01 à Port-Aigue.');
      render(true);
    }
  });
  layer.querySelector('#phone-log-preload')?.addEventListener('click', () => {
    bw?.preloadWarehouseParcelsToTruck();
    render(true);
  });
  layer.querySelector('#phone-log-cancel')?.addEventListener('click', () => {
    bw?.cancelLogisticsContract();
    render(true);
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-log-accept]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.logAccept;
      if (id && bw?.acceptLogisticsContract(id)) {
        render(true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-log-gps-stop]').forEach((b) => {
    b.onclick = () => {
      const pid = b.dataset.logGpsStop;
      const pkg = bw?.logistics.activeContract?.parcels.find((p) => p.id === pid);
      if (pkg) {
        const pt = pkg.status === 'rack' || pkg.status === 'ground' ? { x: pkg.worldX, z: pkg.worldZ } : pkg.dropAnchor;
        bw?.setGpsTarget({ x: pt.x, z: pt.z });
        ui.notice(`GPS réglé vers ${pkg.destinationName}.`);
      }
    };
  });
  layer.querySelector('#phone-open-fullmap')?.addEventListener('click', () => {
    closeSmartphone(ui, false);
    ui.event('bw-toggle-map', {});
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-ft]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.phoneFt as keyof typeof DISTRICTS;
      if (ui.game?.fastTravel(id)) {
        closeSmartphone(ui, true);
        ui.notice(`Voyage rapide vers ${DISTRICTS[id].name}.`);
      }
    };
  });

  // Missions & Quêtes
  layer.querySelector('#phone-abandon-mission')?.addEventListener('click', () => {
    bw?.missions.abandonActive();
    bw?.syncMissionBeacon();
    ui.notice('Mission active abandonnée.');
    render(true);
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-camp]').forEach((b) => {
    b.onclick = () => {
      const m = bw?.missions.selectCampaignMission(b.dataset.phoneCamp!);
      if (m) {
        bw?.syncMissionBeacon();
        ui.notice(`Mission activée : ${m.title}`);
        closeSmartphone(ui, true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-side]').forEach((b) => {
    b.onclick = () => {
      const m = bw?.missions.selectSideMission(b.dataset.phoneSide!);
      if (m) {
        bw?.syncMissionBeacon();
        ui.notice(`Mission lancée : ${m.title}`);
        closeSmartphone(ui, true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-contract]').forEach((b) => {
    b.onclick = () => {
      const m = bw?.missions.acceptContract(b.dataset.phoneContract!);
      if (m) {
        bw?.syncMissionBeacon();
        ui.notice(`Contrat accepté : ${m.title}`);
        closeSmartphone(ui, true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-claim]').forEach((b) => {
    b.onclick = () => {
      if (!questCatalog) return;
      const res = reclamerQuete(questCatalog, ui.profile, b.dataset.phoneClaim!);
      if (res.ok) {
        bw?.recordBankEntry(`Quête · ${res.titre}`, res.bw, ui.profile);
        evaluateAchievements(ui.profile);
        saveProfile(ui.profile);
        if (ui.game) ui.game.bwBalance = wallet(ui.profile);
        ui.notice(`Quête réclamée : +${res.bw} BW !`);
        render(true);
      }
    };
  });

  // Paramètres en direct + synchro serveur mAI
  layer.querySelectorAll<HTMLButtonElement>('[data-pset-tab]').forEach((b) => {
    b.onclick = () => {
      settingsTab = b.dataset.psetTab as typeof settingsTab;
      render(false);
    };
  });
  layer.querySelectorAll<HTMLInputElement>('[data-pset-num]').forEach((inp) => {
    inp.oninput = () => {
      applyPhoneSettingsChange({ [inp.dataset.psetNum!]: Number(inp.value) } as Partial<Settings>);
      const lbl = inp.previousElementSibling;
      if (lbl && inp.dataset.psetNum === 'volume') lbl.textContent = `Volume principal (${Math.round(Number(inp.value) * 100)} %)`;
      if (lbl && inp.dataset.psetNum === 'fov') lbl.textContent = `Champ de vision FOV (${inp.value}°)`;
      if (lbl && inp.dataset.psetNum === 'sensitivity') lbl.textContent = `Sensibilité (${Number(inp.value).toFixed(2)})`;
      if (lbl && inp.dataset.psetNum === 'adsSensitivity') lbl.textContent = `Sensibilité visée (${Number(inp.value).toFixed(2)})`;
    };
  });
  layer.querySelectorAll<HTMLInputElement>('[data-pset-bool]').forEach((chk) => {
    chk.onchange = () => {
      applyPhoneSettingsChange({ [chk.dataset.psetBool!]: chk.checked } as Partial<Settings>);
    };
  });
  layer.querySelectorAll<HTMLSelectElement>('[data-pset-str]').forEach((sel) => {
    sel.onchange = () => {
      applyPhoneSettingsChange({ [sel.dataset.psetStr!]: sel.value } as Partial<Settings>);
      if (sel.dataset.psetStr === 'phoneTheme') render(true);
    };
  });

  // Boutique & Garage dans le téléphone
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-sfilter]').forEach((b) => {
    b.onclick = () => {
      shopFilter = b.dataset.phoneSfilter!;
      render(false);
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-buy]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.phoneBuy!;
      const price = shopPriceFor(id, ui.profile.blackworld?.difficulty);
      const res = purchase(ui.profile, id, price);
      if (res.ok) {
        ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
        if (res.boostTarget) {
          applyShopBoostEffect(ui, res.boostTarget);
        } else {
          equipItem(ui.profile, id);
          equipLoadoutWeapon(ui.profile, ui.profile.weapon);
          ui.config.weapon = ui.profile.weapon;
        }
        const itemObj = SHOP_ITEMS.find((s) => s.id === id);
        if (itemObj) bw?.recordBankEntry(`Achat · ${itemObj.name}`, -(price ?? itemObj.price), ui.profile);
        bw?.syncGarageFromProfile(ui.profile);
        evaluateAchievements(ui.profile);
        saveProfile(ui.profile);
        ui.game!.bwBalance = wallet(ui.profile);
        ui.game!.syncEquipment(ui.profile);
      }
      ui.notice(res.message);
      render(true);
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-equip]').forEach((b) => {
    b.onclick = () => {
      ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
      if (equipItem(ui.profile, b.dataset.phoneEquip!)) {
        equipLoadoutWeapon(ui.profile, ui.profile.weapon);
        ui.config.weapon = ui.profile.weapon;
        bw?.syncGarageFromProfile(ui.profile);
        saveProfile(ui.profile);
        ui.game!.syncEquipment(ui.profile);
        ui.notice('Équipement appliqué !');
        render(true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-personal], [phone-data-set-personal]').forEach((b) => {
    b.onclick = () => {
      const target = b.dataset.phonePersonal ?? b.getAttribute('phone-data-set-personal')!;
      if (setPersonalVehicleChoice(ui.profile, target)) {
        bw?.syncGarageFromProfile(ui.profile);
        saveProfile(ui.profile);
        ui.notice('Véhicule personnel sélectionné !');
        render(true);
      }
    };
  });
  layer.querySelectorAll<HTMLSelectElement>('[phone-data-garage-slot]').forEach((sel) => {
    sel.onchange = () => {
      const idx = Number(sel.getAttribute('phone-data-garage-slot')) as 0 | 1;
      const target = sel.value || null;
      if (assignGarageSlot(ui.profile, idx, target)) {
        bw?.syncGarageFromProfile(ui.profile);
        saveProfile(ui.profile);
        ui.notice(target ? `Place ${idx + 1} du garage mise à jour !` : `Place ${idx + 1} du garage libérée.`);
        render(true);
      }
    };
  });
  layer.querySelectorAll<HTMLButtonElement>('[phone-data-veh-paint]').forEach((btn) => {
    btn.onclick = () => {
      const [id, colStr] = (btn.getAttribute('phone-data-veh-paint') ?? '').split(':');
      const colVal = Number(colStr);
      if (id && Number.isFinite(colVal)) {
        ui.profile.blackworld = ui.profile.blackworld ?? ({ lastDistrict: 'owl', difficulty: 'normal', discoveredDistricts: ['owl'], visitedBuildings: [], dialoguesCompleted: 0, shootoutsWon: 0, eventsWon: 0, reputation: { owl: 20, sylva: 0, givremur: 0, braise: 0, port_aigue: 0, apex_chantier: 0, foret_est: 10, montagnes_ouest: 10, lac_nord: 10, zoo_sud: 10 }, playSeconds: 0, completedMissions: [], completedSideMissions: [], missionGrades: {}, contractsCompleted: 0, aircraftDowned: 0, npcMemory: {}, nightSeconds: 0, safehouseVisits: 0, greenhouseHarvests: 0, arcadeBestMs: 0, viewpoints: [], codexDistricts: [] });
        ui.profile.blackworld.vehicleColors = { ...(ui.profile.blackworld.vehicleColors ?? {}), [id]: colVal };
        bw?.syncGarageFromProfile(ui.profile);
        saveProfile(ui.profile);
        ui.notice('Couleur du véhicule mise à jour dans le garage.');
        render(true);
      }
    };
  });

  // Domotique Ma Maison, Services, Garage & Horloge
  layer.querySelector('#phone-garage-door')?.addEventListener('click', () => {
    const open = bw?.toggleGarageDoor();
    ui.notice(open ? 'Porte du garage ouverte.' : 'Porte du garage fermée.');
    render(true);
  });
  layer.querySelector('#phone-house-security')?.addEventListener('click', () => {
    const armed = bw?.toggleHouseSecurity();
    ui.notice(armed ? 'Alarme & sécurité de la Villa activées.' : 'Sécurité de la Villa désactivée.');
    render(true);
  });
  layer.querySelector('#phone-house-stereo')?.addEventListener('click', () => {
    const on = bw?.toggleHouseStereo();
    ui.notice(on ? 'Radio Hi-Fi du salon allumée.' : 'Radio Hi-Fi coupée.');
    render(true);
  });
  layer.querySelector('#phone-house-safe')?.addEventListener('click', () => {
    const res = bw?.claimDailyHouseSafe(ui.profile);
    if (res) {
      if (res.ok) {
        saveProfile(ui.profile);
        if (ui.game) ui.game.bwBalance = wallet(ui.profile);
      }
      ui.notice(res.message);
      render(true);
    }
  });
  layer.querySelector('#phone-house-service')?.addEventListener('click', () => {
    bw?.serviceGarageVehicles(ui.profile);
    saveProfile(ui.profile);
    ui.notice('Atelier Villa : véhicules réparés et carrosserie renforcée (+15 % · 15 min).');
    render(true);
  });
  layer.querySelector('#phone-deliver-car')?.addEventListener('click', () => {
    const id = (bw?.personalVehicle ?? ui.profile.blackworld?.personalVehicle ?? DEFAULT_PERSONAL_VEHICLE) as PersonalVehicleModelId;
    if (bw?.vehicles.deliverPersonalToDriveway(id, bw.vehicleColors)) {
      ui.notice(`${personalVehicleById(id).name} livré(e) devant votre allée !`);
    }
  });
  layer.querySelector('#phone-reset-props')?.addEventListener('click', () => {
    bw?.resetHouseProps();
    ui.notice('Villa rangée : vaisselle, objets et vitres réparés !');
    render(true);
  });
  layer.querySelectorAll<HTMLButtonElement>('[data-phone-light]').forEach((b) => {
    b.onclick = () => {
      bw?.toggleRoomLight(b.dataset.phoneLight as HouseRoomId);
      render(true);
    };
  });
  layer.querySelector('#phone-claim-mail')?.addEventListener('click', () => {
    const res = bw?.claimAllMailbox();
    if (res && res.claimedCount > 0) {
      saveProfile(ui.profile);
      ui.notice(`${res.claimedCount} courrier(s) réclamé(s) : +${res.bwTotal} BW !`);
    }
    render(true);
  });

  // Guides & Difficulté
  layer.querySelectorAll<HTMLButtonElement>('[data-pguide-tab]').forEach((b) => {
    b.onclick = () => {
      guideTab = b.dataset.pguideTab as typeof guideTab;
      render(false);
    };
  });
  bindDifficultyPicker(layer, (diff) => {
    applyBlackWorldDifficulty(ui, diff);
    render(true);
  });
}
