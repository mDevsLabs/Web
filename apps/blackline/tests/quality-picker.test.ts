import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeQualitySetting, qualityPickerMarkup, qualityResolutionLabel, QUALITY_OPTIONS } from '../src/ui/quality-picker.ts';
import { normalizeSettings } from '../src/settings-normalize.ts';
import { renderBudget } from '../src/input.ts';
import { renderDimensions } from '../src/graphics-policy.ts';

test('chaque palier PC est associé à sa définition : Perf 720p, Équilibré 1080p, Ultra 4K', () => {
  assert.equal(qualityResolutionLabel('performance', false), '720p');
  assert.equal(qualityResolutionLabel('balanced', false), '1080p');
  assert.equal(qualityResolutionLabel('ultra', false), '4K');
  assert.equal(qualityResolutionLabel('auto', false), 'Adaptative');
  assert.equal(qualityResolutionLabel('performance', true), '540p');
  for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]] as const) {
    const perf = renderDimensions(w, h, 1, renderBudget('performance', false));
    assert.ok(Math.abs(perf.height - 720) <= 1, `Perf ${w}×${h} → ${perf.height}p`);
    const balanced = renderDimensions(w, h, 1, renderBudget('balanced', false));
    assert.ok(Math.abs(balanced.height - 1080) <= 1, `Équilibré ${w}×${h} → ${balanced.height}p`);
  }
  // Un petit écran n'est jamais suréchantillonné.
  assert.deepEqual([renderDimensions(1280, 720, 1, renderBudget('balanced', false)).height], [720]);
});

/** Valeur du curseur de profil (0=auto … 3=ultra). */
const profileRange = (html: string) => html.match(/<input type="range" id="pause-graphics-profile"[^>]*value="(\d+)"/s)?.[1] ?? '';

test('le sélecteur affiche la définition du palier actif sous le curseur de profil', () => {
  const perf = qualityPickerMarkup('performance', false);
  assert.match(perf, /id="pause-graphics-hint"[^>]*>720p · /);
  assert.match(qualityPickerMarkup('balanced', false), /id="pause-graphics-hint"[^>]*>1080p · /);
  assert.match(qualityPickerMarkup('ultra', false), /id="pause-graphics-hint"[^>]*>4K · /);
  assert.match(qualityPickerMarkup('performance', true), /id="pause-graphics-hint"[^>]*>540p · /);
});

test('le curseur de profil couvre les quatre paliers et retient le palier actif', () => {
  assert.deepEqual(QUALITY_OPTIONS.map((o) => o.id), ['auto', 'performance', 'balanced', 'ultra']);
  assert.match(qualityPickerMarkup('auto'), /id="pause-graphics-profile"[^>]*value="0"/);
  assert.match(qualityPickerMarkup('performance'), /id="pause-graphics-profile"[^>]*value="1"/);
  assert.match(qualityPickerMarkup('balanced'), /id="pause-graphics-profile"[^>]*value="2"/);
  assert.match(qualityPickerMarkup('ultra'), /id="pause-graphics-profile"[^>]*value="3"/);
  const html = qualityPickerMarkup('balanced');
  assert.match(html, /for="pause-graphics-profile">Profil graphique</);
  assert.match(html, /id="pause-graphics-resolution"/);
  assert.match(html, /id="pause-graphics-auto"/);
});

test('le curseur de résolution va de 144p à 4K et reflète renderHeight', () => {
  const html = qualityPickerMarkup('balanced', false, 'custom', 1440);
  assert.match(html, /id="pause-graphics-resolution"[^>]*min="144"[^>]*max="2160"[^>]*value="1440"/);
  // Auto est coché et le curseur désactivé quand la résolution est auto.
  const auto = qualityPickerMarkup('balanced', false, 'auto');
  assert.match(auto, /id="pause-graphics-auto"[^>]*checked/);
  assert.match(auto, /id="pause-graphics-resolution"[^>]*disabled/);
});

test('une valeur inconnue retombe sur Auto', () => {
  assert.equal(normalizeQualitySetting('ultra'), 'ultra');
  assert.equal(normalizeQualitySetting('cinematic'), 'auto');
  assert.equal(normalizeQualitySetting(undefined), 'auto');
  assert.equal(profileRange(qualityPickerMarkup('nimporte')), '0');
});

test('renderDimensions vise la hauteur demandée en mode custom et respecte le plafond du palier', () => {
  const custom = renderDimensions(1920, 1080, 1, renderBudget('balanced', false), 'custom', undefined, 1, .5, 1440);
  assert.ok(Math.abs(custom.height - 1440) <= 1, `custom 1440p → ${custom.height}p`);
  const capped = renderDimensions(1920, 1080, 1, renderBudget('performance', false), 'custom', undefined, 1, .5, 1440);
  assert.ok(Math.abs(capped.height - 1080) <= 1, `performance custom 1440p → ${capped.height}p`);
});

test('un ancien profil passe en Auto, un choix explicite récent est conservé', () => {
  assert.equal(normalizeSettings({ quality: 'ultra' }).quality, 'auto');
  assert.equal(normalizeSettings({ graphicsVersion: 2, quality: 'performance' }).quality, 'performance');
  assert.equal(normalizeSettings({ graphicsVersion: 2, quality: 'ultra' }).quality, 'ultra');
});