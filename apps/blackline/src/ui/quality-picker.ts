/**
 * Sélecteur de qualité graphique du menu pause : deux curseurs (profil graphique et
 * résolution précise 144p→4K) avec un mode Auto conservé pour le gouverneur adaptatif.
 * Reprend le modèle du sélecteur de difficulté : choix sauvegardé dans les réglages
 * et appliqué immédiatement au rendu, sans recharger la partie.
 */

import { type RenderResolution } from '../graphics-policy.ts';
import { renderBudget } from '../input.ts';
import { normalizeSettings, saveSettings } from '../storage.ts';
import type { QualitySetting } from '../types.ts';
import type { UI } from '../ui.ts';

export const QUALITY_OPTIONS: readonly { id: QualitySetting; label: string; description: string }[] = [
  { id: 'auto', label: 'AUTO', description: 'Palier et résolution s’adaptent en continu à l’appareil.' },
  { id: 'performance', label: 'PERF', description: 'Fluidité maximale, sans ombres ni bloom : idéal pour les PC modestes.' },
  { id: 'balanced', label: 'ÉQUILIBRÉ', description: 'Bon compromis entre détails et fluidité.' },
  { id: 'ultra', label: 'ULTRA', description: 'Détails maximaux : réservé aux cartes graphiques dédiées.' },
];

/** Bornes du curseur de résolution (hauteur verticale en pixels, 144p→4K). */
export const RESOLUTION_MIN = 144;
export const RESOLUTION_MAX = 2160;

export function clampRenderHeight(value: unknown): number {
  const n = Number(value);
  return Math.max(RESOLUTION_MIN, Math.min(RESOLUTION_MAX, Math.round(Number.isFinite(n) ? n : 1080)));
}

export function normalizeQualitySetting(value: unknown): QualitySetting {
  return QUALITY_OPTIONS.some((o) => o.id === value) ? (value as QualitySetting) : 'auto';
}

/** Définition de rendu associée au palier (« 720p », « 1080p »…), « Adaptative » pour Auto. */
export function qualityResolutionLabel(id: QualitySetting, mobile: boolean): string {
  return id === 'auto' ? 'Adaptative' : renderBudget(id, mobile).label;
}

const describe = (id: QualitySetting, mobile: boolean) => {
  const text = QUALITY_OPTIONS.find((o) => o.id === id)?.description ?? '';
  return `${qualityResolutionLabel(id, mobile)} · ${text}`;
};

export function qualityPickerMarkup(
  current: unknown,
  mobile = false,
  resolution: RenderResolution = 'auto',
  renderHeight = 1080,
  gtaoQuality: 'half' | 'full' = 'half'
): string {
  const active = normalizeQualitySetting(current);
  const rank = QUALITY_OPTIONS.findIndex((o) => o.id === active);
  const auto = resolution === 'auto';
  const maxRes = mobile ? 1080 : RESOLUTION_MAX;
  const height = Math.min(maxRes, clampRenderHeight(renderHeight));
  const profiles = QUALITY_OPTIONS.map((o) => o.label).join(' · ');
  const gtaoChecked = gtaoQuality === 'full' ? ' checked' : '';
  const gtaoRow = mobile
    ? ''
    : `<label class="quality-auto" title="En Ultra : demi-résolution par défaut (4× moins coûteux), décoché = plus fluide."><input type="checkbox" id="pause-graphics-gtao-full"${gtaoChecked}> GTAO pleine résolution (Ultra)</label>`;
  return `<div class="bw-difficulty compact quality-picker" data-mobile="${mobile}">
    <label class="tiny-overline" for="pause-graphics-profile">Profil graphique</label>
    <input type="range" id="pause-graphics-profile" min="0" max="${QUALITY_OPTIONS.length - 1}" step="1" value="${rank < 0 ? 0 : rank}" aria-describedby="pause-graphics-hint" title="${profiles}">
    <small id="pause-graphics-hint" class="bw-difficulty-hint">${describe(active, mobile)}</small>
    <label class="tiny-overline" for="pause-graphics-resolution">Résolution</label>
    <label class="quality-auto"><input type="checkbox" id="pause-graphics-auto"${auto ? ' checked' : ''}> Auto (recommandé)</label>
    <input type="range" id="pause-graphics-resolution" min="${RESOLUTION_MIN}" max="${maxRes}" step="1" value="${height}"${auto ? ' disabled' : ''} aria-describedby="pause-graphics-size">
    <small id="pause-graphics-size" class="bw-difficulty-hint" aria-live="polite"></small>
    ${gtaoRow}
  </div>`;
}

export function bindQualityPicker(root: ParentNode, ui: UI): void {
  const profile = root.querySelector<HTMLInputElement>('#pause-graphics-profile');
  const resolution = root.querySelector<HTMLInputElement>('#pause-graphics-resolution');
  const auto = root.querySelector<HTMLInputElement>('#pause-graphics-auto');
  const gtaoFull = root.querySelector<HTMLInputElement>('#pause-graphics-gtao-full');
  const hint = root.querySelector('#pause-graphics-hint');
  const size = root.querySelector('#pause-graphics-size');
  const refreshSize = () => {
    if (size && ui.game) size.textContent = `Rendu actuel : ${ui.game.resolution}`;
  };
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const flushSave = () => {
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    saveSettings(ui.settings);
  };
  const apply = (
    patch: { quality?: QualitySetting; renderResolution?: RenderResolution; renderHeight?: number; gtaoQuality?: 'half' | 'full' },
    immediate = false
  ) => {
    Object.assign(ui.settings, normalizeSettings({ ...ui.settings, ...patch }, ui.mobile));
    // BL-09 : regroupe les écritures localStorage pendant le glissement des curseurs.
    if (immediate) {
      flushSave();
    } else {
      if (saveTimer !== undefined) clearTimeout(saveTimer);
      saveTimer = setTimeout(flushSave, 220);
    }
    ui.game?.applySettings(ui.settings);
    ui.game?.audio.ui();
    refreshSize();
  };
  profile?.addEventListener('input', () => {
    const option = QUALITY_OPTIONS[Number(profile.value)] ?? QUALITY_OPTIONS[0];
    apply({ quality: option.id }, false);
    if (hint) hint.textContent = describe(option.id, ui.mobile);
  });
  profile?.addEventListener('change', flushSave);
  resolution?.addEventListener('input', () => {
    apply({ renderResolution: 'custom', renderHeight: clampRenderHeight(resolution.value) }, false);
  });
  resolution?.addEventListener('change', flushSave);
  auto?.addEventListener('change', () => {
    const on = !!auto.checked;
    if (resolution) resolution.disabled = on;
    apply(on ? { renderResolution: 'auto' } : { renderResolution: 'custom', renderHeight: clampRenderHeight(resolution?.value) }, true);
  });
  gtaoFull?.addEventListener('change', () => {
    apply({ gtaoQuality: gtaoFull.checked ? 'full' : 'half' }, true);
  });
  refreshSize();
}