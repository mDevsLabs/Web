import { wallet } from '../../../lib/game/shop-catalog.js';
import { getBlackowlCity } from '../../blackworld/city-generator.ts';
import { DISTRICTS } from '../../blackworld/districts.ts';
import { ACHIEVEMENTS } from '../../quests/achievements.ts';
import { WEAPONS, rankFor, weaponById } from '../../types.ts';
import type { UI } from '../../ui.ts';
import { number } from '../format.ts';
import { icon } from '../icons.ts';
import { blackworldLogo } from '../brand-logos.ts';
import { difficultyPickerMarkup } from '../difficulty-picker.ts';
import { weaponGraphic } from '../weapon-graphic.ts';

export function homeMarkup(ui: UI) {
  const { profile, config } = ui;
  const weapon = weaponById(config.weapon);
  const rank = rankFor(profile.xp);
  const bw = profile.blackworld;
  const city = getBlackowlCity();
  const totalEnterable = city.buildings.filter((b) => b.enterable).length;
  const discovered = bw?.discoveredDistricts?.length ?? 1;
  const visited = bw?.visitedBuildings?.length ?? 0;
  const shootouts = bw?.shootoutsWon ?? 0;
  const dialogues = bw?.dialoguesCompleted ?? 0;
  const achievementsCount = Object.keys(profile.achievements ?? {}).length;
  const currentDistrict = DISTRICTS[bw?.lastDistrict ?? 'owl'];
  const hasPlayedBW = (bw?.playSeconds ?? 0) > 0 || visited > 0 || dialogues > 0;

  return `<section class="play-screen command-home bw-home">
    <div class="hq-hero bw-hero">
      <div class="hq-hero-copy">
        <div class="eyebrow">${blackworldLogo('hero')}<div><span class="line"></span> BLACKWORLD</div></div>
        <h1>BLACKOWL<br><span>VOUS ATTEND.</span></h1>
        <p>Explorez la ville en monde ouvert, entrez dans les lieux visitables, échangez avec les habitants et remportez chaque affrontement.</p>
        <div class="hq-hero-actions">
          <button type="button" class="primary-button bw-play-cta" id="bw-deploy">${hasPlayedBW ? 'CONTINUER BLACKWORLD' : 'JOUER À BLACKWORLD'} ${icon('play')}</button>
          <button type="button" class="secondary-button" data-nav="quests">QUÊTES &amp; SUCCÈS ${icon('flag')}</button>
          <button type="button" class="secondary-button" data-nav="classic">MODES CLASSIQUES ${icon('target')}</button>
        </div>
        ${difficultyPickerMarkup(bw?.difficulty)}
      </div>

      <div class="hq-showcase">
        <div class="showcase-grid"></div>
        <span class="showcase-tag">ÉQUIPEMENT ACTIF / 0${WEAPONS.findIndex((w) => w.id === config.weapon) + 1}</span>
        ${weaponGraphic(config.weapon, false, profile.weaponProgress?.[config.weapon]?.skin)}
        <div class="showcase-caption">
          <div><small>${weapon.class}</small><h2>${weapon.name}</h2></div>
          <button type="button" data-nav="arsenal" aria-label="Modifier l’équipement">${icon('arrow')}</button>
        </div>
        <div class="showcase-readout">
          <span>${weapon.mag} CARTOUCHES</span><i>·</i><span>TENUE : ${(profile.career?.appearance?.self ?? 'ranger').toUpperCase()}</span>
        </div>
      </div>
    </div>

    <div class="bw-session-strip">
      <div class="bw-stat-pill"><small>SECTEUR ACTUEL</small><strong style="color:${currentDistrict.accentHex}">${currentDistrict.name}</strong></div>
      <div class="bw-stat-pill"><small>QUARTIERS</small><strong>${discovered} / 10</strong></div>
      <div class="bw-stat-pill"><small>BÂTIMENTS VISITÉS</small><strong>${visited} / ${totalEnterable}</strong></div>
      <div class="bw-stat-pill"><small>FUSILLADES</small><strong>${shootouts}</strong></div>
      <div class="bw-stat-pill"><small>DIALOGUES</small><strong>${dialogues}</strong></div>
      <div class="bw-stat-pill"><small>SUCCÈS</small><strong>${achievementsCount} / ${ACHIEVEMENTS.length}</strong></div>
    </div>

    <div class="hq-promos">
      <button type="button" class="hq-promo supply" data-nav="shop">
        <span class="tiny-overline">RAVITAILLEMENT BW</span>
        <b>ARMES, TENUES<br>&amp; COSMÉTIQUES.</b>
        <span>Nouveaux armements · skins · tenues · effets</span>
        <i>OUVRIR LA BOUTIQUE ${icon('arrow')}</i>
      </button>
      <div class="hq-promo profile-summary">
        <span class="tiny-overline">VOTRE DOSSIER</span>
        <div><b>${rank.level}</b><span>${rank.name}<small>${number(profile.xp)} XP · ${profile.kills} ÉLIMINATIONS</small></span></div>
        <i class="rank-progress"><em style="width:${rank.progress * 100}%"></em></i>
        <span>${wallet(profile).toLocaleString('fr-FR')} BW DISPONIBLES</span>
      </div>
      <button type="button" class="hq-promo terrain" data-nav="quests">
        <span class="tiny-overline">CONTRATS &amp; SUCCÈS</span>
        <b>MISSIONS<br>QUOTIDIENNES.</b>
        <span>5 contrats du jour · 5 hebdomadaires · ${ACHIEVEMENTS.length} succès</span>
        <i>VOIR LES QUÊTES ${icon('arrow')}</i>
      </button>
    </div>
  </section>`;
}
