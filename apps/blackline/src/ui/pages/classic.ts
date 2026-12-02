import { ARENAS, MAP_IDS } from '../../maps/catalog.ts';
import { teamCounts } from '../../match-config.ts';
import { MODES, type ClassicMode } from '../../types.ts';
import type { UI } from '../../ui.ts';
import { blacklineLogo } from '../brand-logos.ts';
import { icon } from '../icons.ts';
import { mapGraphic } from '../map-graphic.ts';

const CLASSIC_MODES: ClassicMode[] = ['tdm', 'domination', 'hardpoint', 'survival'];

export function classicMarkup(ui: UI) {
  const { config } = ui;
  const activeMode: ClassicMode = config.mode === 'blackworld' ? 'tdm' : config.mode;
  const activeMap = config.map === 'blackowl' ? 'harbor' : config.map;
  const counts = teamCounts(config);

  return `<section class="sub-screen classic-screen">
    <div class="eyebrow"><span class="line"></span> BLACKLINE CLASSIQUE / CENTRE D’OPÉRATIONS</div>
    <div class="store-heading classic-heading">
      <div>
        <div class="classic-brand-row">${blacklineLogo('hero')}<div><span class="tiny-overline">FPS COMPÉTITIF D’ESCOUADE</span><h1 class="page-title">OPÉRATIONS CLASSIQUES<span>.</span></h1></div></div>
        <p class="page-intro">Affrontements tactiques en arènes fermées : ordres d’escouade en temps réel, séries d’éliminations et vagues intensives.</p>
      </div>
      <div class="credit-card classic-sector-card">
        <small>SECTEUR SÉLECTIONNÉ</small>
        <b>${ARENAS[activeMap].short}</b>
        <span>${ARENAS[activeMap].subtitle}</span>
      </div>
    </div>

    <div class="classic-ops-strip">
      <div><small>ORDRES ESCOUADE</small><strong>F1 SUIVRE · F2 TENIR · F3 ASSAUT</strong></div>
      <div><small>APPUI TACTIQUE</small><strong>3 DRONE · 5 LARGAGE · 7 SURCHARGE</strong></div>
      <div><small>EFFECTIF ACTIF</small><strong>${counts.allies} vs ${counts.enemies} · ${MODES[activeMode].short}</strong></div>
    </div>

    <div class="section-row">
      <h2><span>01</span> MODE D’ENGAGEMENT</h2>
      <span class="quiet">4 MODES CLASSIQUES ${icon('shield')}</span>
    </div>
    <div class="mode-grid">
      ${CLASSIC_MODES.map((id, i) => `<button type="button" class="mode-card ${activeMode === id ? 'selected' : ''}" data-mode="${id}" aria-pressed="${activeMode === id}">
        <div class="mode-number">0${i + 1}</div>
        <div class="mode-art ${id}">${icon(id === 'tdm' ? 'skull' : id === 'survival' ? 'wave' : id === 'hardpoint' ? 'clock' : 'flag')}<span class="art-ring"></span><span class="art-line"></span></div>
        <div class="mode-heading"><h3>${MODES[id].name}</h3><span class="mode-check">${icon(activeMode === id ? 'cross' : 'chevron')}</span></div>
        <p>${MODES[id].description}</p>
        <span class="mode-caption">${MODES[id].short}</span>
      </button>`).join('')}
    </div>

    <div class="deployment-bar">
      <div class="map-selector">
        <span class="tiny-overline">THÉÂTRE D’OPÉRATIONS</span>
        <div class="map-options">
          ${MAP_IDS.map((id) => `<button type="button" data-map="${id}" class="map-chip ${activeMap === id ? 'active' : ''}">${ARENAS[id].short}<span>${ARENAS[id].subtitle.split(' · ')[0]}</span></button>`).join('')}
        </div>
      </div>
      <div class="deploy-control">
        <label for="difficulty">DIFFICULTÉ</label>
        <select id="difficulty">${[['recruit', 'Recrue'], ['regular', 'Opérateur'], ['veteran', 'Vétéran']].map(([id, name]) => `<option value="${id}" ${config.difficulty === id ? 'selected' : ''}>${name}</option>`).join('')}</select>
      </div>
      <div class="deploy-control">
        <label for="allies">ÉQUIPIERS</label>
        <select id="allies">${Array.from({ length: 20 }, (_, i) => i + 1).map((n) => `<option value="${n}" ${teamCounts(config).allies === n ? 'selected' : ''}>${n} équipier${n > 1 ? 's' : ''}</option>`).join('')}</select>
      </div>
      <div class="deploy-control">
        <label for="enemies">ENNEMIS</label>
        <select id="enemies">${Array.from({ length: 20 }, (_, i) => i + 1).map((n) => `<option value="${n}" ${teamCounts(config).enemies === n ? 'selected' : ''}>${n} ennemi${n > 1 ? 's' : ''}</option>`).join('')}</select>
      </div>
      <div class="deploy-control duration-control">
        <label for="duration">DURÉE</label>
        <select id="duration" ${activeMode === 'survival' ? 'disabled' : ''}>${[[180, '3 minutes'], [300, '5 minutes'], [480, '8 minutes']].map(([n, label]) => `<option value="${n}" ${config.duration === n ? 'selected' : ''}>${label}</option>`).join('')}</select>
      </div>
      <button type="button" class="deploy-button" id="deploy"><span>DÉPLOYER</span>${icon('arrow')}<small>OPÉRATION CLASSIQUE</small></button>
    </div>

    <div class="classic-preview-card">
      ${mapGraphic(activeMap)}
      <div>
        <span class="tiny-overline">${ARENAS[activeMap].subtitle}</span>
        <h3>${ARENAS[activeMap].name}</h3>
        <p>${ARENAS[activeMap].description} Chaque partie classique rapporte des BW, de l’XP d’arme et fait avancer vos quêtes quotidiennes &amp; hebdomadaires.</p>
      </div>
    </div>
  </section>`;
}
