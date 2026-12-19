import './bw-session-style.ts';
import { registerOverlayDisposer } from './phone-lifecycle.ts';
import { equipLoadoutWeapon, normalizeCareer } from '../../lib/game/career.js';
import { assignGarageSlot, equipItem, normalizeCollection, ownsVehicle, purchase, setPersonalVehicleChoice, SHOP_ITEMS, wallet } from '../../lib/game/shop-catalog.js';
import { scaleShopPrice } from '../blackworld/difficulty.ts';
import { shopPriceFor } from './difficulty-picker.ts';
import {
  CHAIRLIFT_END,
  CHAIRLIFT_START,
  getBiomeLayouts,
  ZOO_ENCLOSURES,
} from '../blackworld/biome-layouts.ts';
import { ARCHETYPE_LABELS, type InteractionKind } from '../blackworld/buildings-data.ts';
import { CAMPAIGN_CHAPTERS } from '../blackworld/missions.ts';
import { getBlackowlCity } from '../blackworld/city-generator.ts';
import {
  BLACKOWL_HALF,
  BLACKOWL_SIZE,
  CITY_HALF,
  CITY_SIZE,
  DISTRICT_IDS,
  DISTRICTS,
} from '../blackworld/districts.ts';
import { PLAYER_HOUSE_LOT, roomAtHousePosition } from '../blackworld/player-house-layout.ts';
import {
  ALPINE_POND_CENTER,
  forestStreamCenterX,
  SLED_TRACKS,
} from '../blackworld/terrain.ts';
import { DEFAULT_PERSONAL_VEHICLE, PERSONAL_VEHICLES, type PersonalVehicleModelId } from '../blackworld/vehicle-catalog.ts';
import { evaluateAchievements } from '../quests/achievements.ts';
import { getQuestCatalogSync, loadQuestCatalog } from '../quests/quest-catalog.ts';
import { compterQuetesReclamables, quetesActives, reclamerQuete, type QueteActiveBW } from '../quests/quest-types.ts';
import { SKINS } from '../skin-catalog.ts';
import { saveProfile } from '../storage.ts';
import type { BuildingArchetype, DistrictId } from '../types.ts';
import type { UI } from '../ui.ts';
import { keyLabel } from '../keybindings.ts';
import { escape } from './format.ts';
import { garageManagementMarkup, resolveVehicleColorHex, vehiclePreviewHtml } from './vehicle-card.ts';
import { weaponGraphic } from './weapon-graphic.ts';

import { closeBwOverlay, inlinePreview, mapColorForArchetype } from "./bw-overlay-helpers.ts";
import { toggleBlackowlMap } from "./bw-map-overlay.ts";

export async function openBuildingOverlay(
  ui: UI,
  kind: InteractionKind,
  buildingName: string,
  defaultFilter?: string
): Promise<void> {
  if (!ui.game) return;
  if (kind === 'metro') {
    toggleBlackowlMap(ui);
    return;
  }

  ui.game.pause(true, true);
  ui.app.querySelector('#pause-layer')?.remove();
  ui.app.querySelector('#bw-overlay-layer')?.remove();

  const isStore =
    kind === 'shop' || kind === 'armory' || kind === 'fashion_shop' || kind === 'tech_store';
  let activeFilter =
    defaultFilter ??
    (kind === 'armory'
      ? 'weapons'
      : kind === 'fashion_shop'
        ? 'outfits'
        : kind === 'tech_store'
          ? 'effects'
          : 'all');

  const headerArchetype: BuildingArchetype =
    kind === 'armory'
      ? 'armory'
      : kind === 'fashion_shop'
        ? 'fashion_shop'
        : kind === 'tech_store'
          ? 'tech_store'
          : kind === 'quest_terminal'
            ? 'hq_tower'
            : 'shop';

  const renderModal = async (preserveScroll = false) => {
    const prevBody = ui.app.querySelector<HTMLElement>('#bw-overlay-layer .bw-modal-body');
    const savedScroll = preserveScroll && prevBody ? prevBody.scrollTop : 0;

    // Charge le catalogue de quêtes avant de remplacer le DOM (zéro écran vide)
    const questCatalog = kind === 'quest_terminal' ? await loadQuestCatalog() : null;

    const existing = ui.app.querySelector('#bw-overlay-layer');
    existing?.remove();

    const layer = document.createElement('div');
    layer.id = 'bw-overlay-layer';
    layer.className = 'bw-overlay-layer';
    const credits = wallet(ui.profile);
    const col = normalizeCollection(ui.profile.collection, ui.profile.xp, ui.profile.bwBonus ?? 0);
    ui.profile.career = normalizeCareer(ui.profile.career, col, ui.profile.weapon);

    let tabsHtml = '';
    let bodyHtml = '';

    if (isStore) {
      const filterDefs = [
        ['all', 'Tout'],
        ['weapons', 'Armes'],
        ['vehicles', 'Voitures & Motos'],
        ['skins', 'Skins armes'],
        ['outfits', 'Tenues'],
        ['effects', 'Effets'],
      ] as const;
      tabsHtml = `<div class="bw-inline-tabs" role="group" aria-label="Filtrer la boutique">${filterDefs
        .map(
          ([id, label]) =>
            `<button type="button" data-inline-filter="${id}" class="${activeFilter === id ? 'active' : ''}" aria-pressed="${activeFilter === id}">${label}</button>`
        )
        .join('')}</div>`;

      const items = SHOP_ITEMS.filter(
        (i) =>
          activeFilter === 'all' ||
          (activeFilter === 'weapons' && i.kind === 'weapon') ||
          (activeFilter === 'vehicles' && i.kind === 'vehicle') ||
          (activeFilter === 'skins' && i.kind === 'skin') ||
          (activeFilter === 'outfits' && i.kind === 'outfit') ||
          (activeFilter === 'effects' && (i.kind === 'shot' || i.kind === 'kill'))
      );
      const personalId = ownsVehicle(col, ui.profile.blackworld?.personalVehicle)
        ? ui.profile.blackworld!.personalVehicle!
        : DEFAULT_PERSONAL_VEHICLE;
      const starter = PERSONAL_VEHICLES[0];
      const starterCard =
        activeFilter === 'all' || activeFilter === 'vehicles'
          ? `<article class="bw-inline-card ${personalId === starter.id ? 'equipped' : ''}" style="--item-color:${resolveVehicleColorHex(ui.profile, starter.id)}">
              <div class="bw-inline-art">${vehiclePreviewHtml(starter.id, resolveVehicleColorHex(ui.profile, starter.id))}</div>
              <div>
                <span class="tiny-overline">${escape(starter.subtitle)}</span>
                <h3>${escape(starter.name)}</h3>
                <p>${escape(starter.description)}</p>
              </div>
              <div class="bw-inline-foot">
                <b>${personalId === starter.id ? 'ACTIF ✓' : 'INCLUS'}</b>
                <button type="button" class="secondary-button" data-set-personal="${starter.id}" ${personalId === starter.id ? 'disabled' : ''}>${personalId === starter.id ? 'ACTIF' : 'CHOISIR'}</button>
              </div>
            </article>`
          : '';

      const garageHtml = activeFilter === 'vehicles' || activeFilter === 'all' ? garageManagementMarkup(ui.profile) : '';
      bodyHtml = `${garageHtml}<div class="bw-inline-shop-grid">${starterCard}${items
        .map((item) => {
          const owned = col.purchases.includes(item.id);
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
          const price = scaleShopPrice(item.price, ui.profile.blackworld?.difficulty);
          const disabled = (active && owned) || (!owned && credits < price);
          return `<article class="bw-inline-card ${active && owned ? 'equipped' : ''}" style="--item-color:${item.color}">
            <div class="bw-inline-art">${inlinePreview(item, ui)}</div>
            <div>
              <span class="tiny-overline">${escape(item.subtitle)}</span>
              <h3>${escape(item.name)}</h3>
              <p>${escape(item.description)}</p>
            </div>
            <div class="bw-inline-foot">
              <b>${owned ? (active ? 'ÉQUIPÉ ✓' : 'ACQUIS') : `${price} BW`}</b>
              <button type="button" class="${owned ? 'secondary-button' : 'primary-button'}" ${owned ? `data-inline-equip="${item.id}"` : `data-inline-buy="${item.id}"`} ${disabled ? 'disabled' : ''}>
                ${owned ? (active ? 'ÉQUIPÉ' : 'ÉQUIPER') : credits < price ? 'BW INSUFFISANTS' : 'ACHETER'}
              </button>
            </div>
          </article>`;
        })
        .join('')}</div>`;
    } else if (kind === 'quest_terminal' && questCatalog) {
      const { daily, weekly } = quetesActives(questCatalog, ui.profile);
      const list = [...daily, ...weekly];
      bodyHtml = `<div class="bw-inline-shop-grid">${list
        .map((q) => {
          const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.objectif)) * 100));
          return `<article class="bw-inline-card ${q.completed ? 'equipped' : ''}">
            <div>
              <span class="tiny-overline">${q.portee === 'daily' ? 'QUOTIDIENNE' : 'HEBDOMADAIRE'} · +${q.recompenseBw} BW</span>
              <h3>${escape(q.titre)}</h3>
              <p>${escape(q.description)} (${q.progress}/${q.objectif})</p>
            </div>
            <div class="bw-inline-foot">
              <b>${pct} %</b>
              ${
                q.claimed
                  ? `<span>RÉCLAMÉE ✓</span>`
                  : q.completed
                    ? `<button type="button" class="primary-button" data-inline-claim="${q.cle}">RÉCLAMER</button>`
                    : `<span>EN COURS</span>`
              }
            </div>
          </article>`;
        })
        .join('')}</div>`;
    }

    layer.innerHTML = `<div class="bw-modal">
      <div class="bw-modal-head">
        <div>
          <span class="tiny-overline">${ARCHETYPE_LABELS[headerArchetype]} · BLACKOWL</span>
          <h2>${escape(buildingName)}</h2>
        </div>
        <div class="bw-modal-right">
          <span class="bw-modal-wallet">${credits.toLocaleString('fr-FR')} <em>BW</em></span>
          <button type="button" class="secondary-button" id="bw-overlay-close">${ui.mobile ? 'RETOUR' : 'RETOURNER [ÉCHAP]'}</button>
        </div>
      </div>
      ${tabsHtml}
      <div class="bw-modal-body">${bodyHtml}</div>
    </div>`;

    ui.app.appendChild(layer);
    registerOverlayDisposer(() => closeBwOverlay(ui, false));
    const bodyEl = layer.querySelector<HTMLElement>('.bw-modal-body');
    if (preserveScroll && bodyEl && savedScroll > 0) {
      bodyEl.scrollTop = savedScroll;
    }

    layer.addEventListener('click', (ev) => {
      if (ev.target === layer) closeBwOverlay(ui, true);
    });
    layer.querySelector('#bw-overlay-close')?.addEventListener('click', () => closeBwOverlay(ui, true));

    layer.querySelectorAll<HTMLButtonElement>('[data-inline-filter]').forEach((btn) => {
      btn.onclick = () => {
        activeFilter = btn.dataset.inlineFilter!;
        void renderModal(false);
      };
    });

    layer.querySelectorAll<HTMLButtonElement>('[data-inline-buy]').forEach((b) => {
      b.onclick = () => {
        const itemId = b.dataset.inlineBuy!;
        const price = shopPriceFor(itemId, ui.profile.blackworld?.difficulty);
        const res = purchase(ui.profile, itemId, price);
        if (res.ok) {
          ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
          equipItem(ui.profile, itemId);
          equipLoadoutWeapon(ui.profile, ui.profile.weapon);
          ui.config.weapon = ui.profile.weapon;
          ui.game?.blackworld?.syncGarageFromProfile(ui.profile);
          const itemObj = SHOP_ITEMS.find((s) => s.id === itemId);
          if (itemObj) ui.game?.blackworld?.recordBankEntry(`Achat · ${itemObj.name}`, -(price ?? itemObj.price), ui.profile);
          evaluateAchievements(ui.profile);
          saveProfile(ui.profile);
          ui.game!.bwBalance = wallet(ui.profile);
          ui.game!.syncEquipment(ui.profile);
        }
        ui.notice(res.message);
        void renderModal(true);
      };
    });

    layer.querySelectorAll<HTMLButtonElement>('[data-inline-equip]').forEach((b) => {
      b.onclick = () => {
        ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
        if (equipItem(ui.profile, b.dataset.inlineEquip!)) {
          equipLoadoutWeapon(ui.profile, ui.profile.weapon);
          ui.config.weapon = ui.profile.weapon;
          ui.game?.blackworld?.syncGarageFromProfile(ui.profile);
          saveProfile(ui.profile);
          ui.game!.syncEquipment(ui.profile);
          ui.notice('Équipement appliqué en direct dans Blackowl !');
          void renderModal(true);
        }
      };
    });

    layer.querySelectorAll<HTMLSelectElement>('[data-garage-slot]').forEach((sel) => {
      sel.onchange = () => {
        const idx = Number(sel.dataset.garageSlot) as 0 | 1;
        const target = sel.value || null;
        if (assignGarageSlot(ui.profile, idx, target)) {
          ui.game?.blackworld?.syncGarageFromProfile(ui.profile);
          saveProfile(ui.profile);
          ui.notice(target ? `Place ${idx + 1} du garage mise à jour.` : `Place ${idx + 1} du garage libérée.`);
          void renderModal(true);
        }
      };
    });

    layer.querySelectorAll<HTMLButtonElement>('[data-set-personal]').forEach((btn) => {
      btn.onclick = () => {
        if (setPersonalVehicleChoice(ui.profile, btn.dataset.setPersonal!)) {
          ui.game?.blackworld?.syncGarageFromProfile(ui.profile);
          saveProfile(ui.profile);
          ui.notice('Véhicule personnel actif mis à jour !');
          void renderModal(true);
        }
      };
    });

    layer.querySelectorAll<HTMLButtonElement>('[data-veh-paint]').forEach((btn) => {
      btn.onclick = () => {
        const [id, colStr] = btn.dataset.vehPaint!.split(':');
        const colVal = Number(colStr);
        if (id && Number.isFinite(colVal) && ui.profile.blackworld) {
          ui.profile.blackworld.vehicleColors = { ...(ui.profile.blackworld.vehicleColors ?? {}), [id]: colVal };
          ui.game?.blackworld?.syncGarageFromProfile(ui.profile);
          saveProfile(ui.profile);
          ui.notice('Peinture du véhicule appliquée dans le garage !');
          void renderModal(true);
        }
      };
    });

    layer.querySelectorAll<HTMLButtonElement>('[data-inline-claim]').forEach((b) => {
      b.onclick = async () => {
        const catalog = await loadQuestCatalog();
        const res = reclamerQuete(catalog, ui.profile, b.dataset.inlineClaim!);
        if (res.ok) {
          evaluateAchievements(ui.profile);
          saveProfile(ui.profile);
          ui.game!.bwBalance = wallet(ui.profile);
          ui.notice(`Quête réclamée : +${res.bw} BW · +${res.xp} XP !`);
          void renderModal(true);
        }
      };
    });
  };

  await renderModal(false);
}

type MissionsTab = 'campaign' | 'side' | 'contracts' | 'quests';

/** Journal interactif (Campagne 12 chapitres, missions de quartier, contrats, quêtes) ouvert par la touche « missions » (J par défaut). */
export function toggleMissionsOverlay(ui: UI, initialTab: MissionsTab = 'campaign'): void {
  const existing = ui.app.querySelector('#bw-overlay-layer');
  if (existing) {
    closeBwOverlay(ui, true);
    return;
  }
  const bw = ui.game?.blackworld;
  if (!ui.game || ui.game.config.mode !== 'blackworld' || !bw) return;
  ui.game.pause(true, true);
  ui.app.querySelector('#pause-layer')?.remove();

  const layer = document.createElement('div');
  layer.id = 'bw-overlay-layer';
  layer.className = 'bw-overlay-layer';
  ui.app.appendChild(layer);
  registerOverlayDisposer(() => closeBwOverlay(ui, false));
  layer.addEventListener('click', (ev) => {
    if (ev.target === layer) closeBwOverlay(ui, true);
  });

  let activeTab: MissionsTab = initialTab;

  const gradeBadge = (g?: 'bronze' | 'silver' | 'gold') =>
    g === 'gold' ? ' · ★ OR' : g === 'silver' ? ' · ◆ ARGENT' : g === 'bronze' ? ' · ● BRONZE' : '';
  const diffBadge = (d: 'standard' | 'veteran' | 'elite') =>
    d === 'elite' ? 'ÉLITE' : d === 'veteran' ? 'VÉTÉRAN' : 'STANDARD';

  const render = () => {
    const mm = bw.missions;
    const active = mm.active;
    const closeLabel = ui.mobile ? 'FERMER' : `FERMER [${escape(keyLabel(ui.settings.bindings?.missions?.[0] ?? 'KeyJ'))} / ÉCHAP]`;

    const chaptersDone = CAMPAIGN_CHAPTERS.filter((chapter) => mm.chapterCompleted(chapter.id)).length;
    const campaignHtml = `<div class="bw-missions-section">
      <div class="bw-missions-sec-head">
        <span>★ CAMPAGNE PRINCIPALE DE BLACKOWL (${chaptersDone}/${CAMPAIGN_CHAPTERS.length} CHAPITRES · ${mm.completedCampaignIds.size}/${mm.campaign.length} OPÉRATIONS)</span>
        <small>Déverrouillage séquentiel · prime de chapitre versée une seule fois</small>
      </div>
      <div class="bw-chapter-list">
        ${CAMPAIGN_CHAPTERS.map((chapter) => {
          const chapterMissions = mm.chapterMissions(chapter.id);
          const doneCount = mm.chapterProgress(chapter.id);
          const completed = doneCount === chapterMissions.length;
          const chapterActive = chapterMissions.some((mission) => active?.def.id === mission.id);
          const aggregateGrade = mm.chapterGrade(chapter.id);
          const claimed = mm.claimedChapters.has(chapter.id);
          const initialState = completed ? '' : 'open';
          return `<details class="bw-campaign-chapter ${completed ? 'complete' : ''} ${chapterActive ? 'active' : ''}" ${initialState}>
            <summary class="bw-chapter-summary">
              <div>
                <span class="bw-chapter-eyebrow">CHAPITRE ${['I', 'II', 'III', 'IV'][chapter.number - 1] ?? chapter.number} · ${doneCount}/${chapterMissions.length} OPÉRATIONS</span>
                <strong>${escape(chapter.title)}</strong>
              </div>
              <div class="bw-chapter-meta">
                <b>${completed ? (aggregateGrade ? `GRADE ${aggregateGrade === 'gold' ? 'OR' : aggregateGrade === 'silver' ? 'ARGENT' : 'BRONZE'}` : 'TERMINÉ') : 'EN COURS'}</b>
                <small>${claimed ? 'PRIME VERSÉE' : `PRIME +${mm.chapterRewardBwOf(chapter)} BW · +${mm.chapterRewardXpOf(chapter)} XP`}</small>
              </div>
            </summary>
            <div class="bw-chapter-body">
              <p class="bw-chapter-briefing">${escape(chapter.briefing)}</p>
              <div class="bw-missions-grid">
                ${chapterMissions.map((m) => {
                  const done = mm.completedCampaignIds.has(m.id);
                  const isActive = active?.def.id === m.id;
                  const unlocked = done || mm.isCampaignMissionUnlocked(m.id);
                  const dName = DISTRICTS[m.district].short;
                  const gTxt = gradeBadge(mm.missionGrades[m.id]);
                  return `<article class="bw-mission-item ${done ? 'done' : ''} ${isActive ? 'active' : ''} ${unlocked ? '' : 'locked'}">
                    <div class="bw-mi-head">
                      <span>OPÉRATION ${m.operation} · ${escape(dName)} · ${diffBadge(m.difficulty)}${gTxt}</span>
                      <b>+${mm.rewardBwOf(m)} BW</b>
                    </div>
                    <h3>${escape(m.title)}</h3>
                    <p>${escape(m.briefing)}</p>
                    ${m.bonusObjective ? `<small>◇ ${escape(m.bonusObjective.label)}</small>` : ''}
                    ${done && m.debrief ? `<small class="bw-mi-debrief">✓ ${escape(m.debrief)}</small>` : ''}
                    <div class="bw-mi-foot">
                      ${
                        isActive
                          ? `<span class="bw-mi-pill active">EN COURS</span><button type="button" class="secondary-button" id="bw-abandon-mission">ABANDONNER</button>`
                          : done
                            ? `<button type="button" class="secondary-button" data-start-campaign="${m.id}">REJOUER ✓</button>`
                            : unlocked
                              ? `<button type="button" class="primary-button" data-start-campaign="${m.id}">ACTIVER</button>`
                              : `<span class="bw-mi-pill locked">VERROUILLÉE · OPÉRATION PRÉCÉDENTE</span>`
                      }
                    </div>
                  </article>`;
                }).join('')}
              </div>
              ${completed ? `<div class="bw-chapter-debrief"><span>DÉBRIEF DE CHAPITRE</span><p>${escape(chapter.debrief)}</p></div>` : ''}
            </div>
          </details>`;
        }).join('')}
      </div>
    </div>`;

    const sideHtml = `<div class="bw-missions-section">
      <div class="bw-missions-sec-head">
        <span>◈ MISSIONS SECONDAIRES DE QUARTIER (${mm.completedSideIds.size}/${mm.sideMissions.length})</span>
        <small>Exploration, fontaines, allées végétales, escorte &amp; sabotage</small>
      </div>
      <div class="bw-missions-grid">
        ${mm.sideMissions
          .map((m) => {
            const done = mm.completedSideIds.has(m.id);
            const isActive = active?.def.id === m.id;
            const dName = DISTRICTS[m.district].short;
            const gTxt = gradeBadge(mm.missionGrades[m.id]);
            return `<article class="bw-mission-item ${done ? 'done' : ''} ${isActive ? 'active' : ''}">
              <div class="bw-mi-head">
                <span>${escape(dName)} · ${diffBadge(m.difficulty)}${gTxt}</span>
                <b>+${mm.rewardBwOf(m)} BW · +${mm.rewardXpOf(m)} XP</b>
              </div>
              <h3>${escape(m.title)}</h3>
              <p>${escape(m.briefing)}</p>
              ${m.bonusObjective ? `<small>◇ ${escape(m.bonusObjective.label)}</small>` : ''}
              <div class="bw-mi-foot">
                ${
                  isActive
                    ? `<span class="bw-mi-pill active">EN COURS</span><button type="button" class="secondary-button" id="bw-abandon-mission">ABANDONNER</button>`
                    : done
                      ? `<button type="button" class="secondary-button" data-start-side="${m.id}">REJOUER ✓</button>`
                      : `<button type="button" class="primary-button" data-start-side="${m.id}">LANCER</button>`
                }
              </div>
            </article>`;
          })
          .join('')}
      </div>
    </div>`;

    const contractsHtml = `<div class="bw-missions-section">
      <div class="bw-missions-sec-head">
        <span>⚡ CONTRATS REJOUABLES (${escape(DISTRICTS[bw.currentDistrict].short)})</span>
        <button type="button" class="secondary-button" id="bw-refresh-contracts">NOUVEAUX CONTRATS</button>
      </div>
      <div class="bw-missions-grid">
        ${mm.availableContracts
          .map((c) => {
            const isActive = active?.def.id === c.id;
            return `<article class="bw-mission-item contract ${isActive ? 'active' : ''}">
              <div class="bw-mi-head">
                <span>${diffBadge(c.difficulty)} · ${c.timeLimitSec ? `${mm.timeLimitOf(c)} S` : 'LIBRE'}</span>
                <b>+${mm.rewardBwOf(c)} BW · +${mm.rewardXpOf(c)} XP</b>
              </div>
              <h3>${escape(c.title)}</h3>
              <p>${escape(c.briefing)}</p>
              ${c.bonusObjective ? `<small>◇ ${escape(c.bonusObjective.label)}</small>` : ''}
              <div class="bw-mi-foot">
                ${
                  isActive
                    ? `<span class="bw-mi-pill active">CONTRAT ACTIF</span><button type="button" class="secondary-button" id="bw-abandon-mission">ABANDONNER</button>`
                    : `<button type="button" class="primary-button" data-start-contract="${c.id}">ACCEPTER</button>`
                }
              </div>
            </article>`;
          })
          .join('')}
      </div>
    </div>`;

    const questCatalog = getQuestCatalogSync();
    const { daily, weekly, jour, semaine } = quetesActives(questCatalog, ui.profile);
    const claimable = compterQuetesReclamables(questCatalog, ui.profile);
    const questCard = (q: QueteActiveBW) => {
      const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.objectif)) * 100));
      return `<article class="bw-mission-item ${q.completed ? 'done' : ''}">
 <div class="bw-mi-head">
   <span>${q.portee === 'daily' ? 'QUOTIDIENNE' : 'HEBDOMADAIRE'}</span>
   <b>+${q.recompenseBw} BW · +${q.recompenseXp} XP</b>
        </div>
 <h3>${escape(q.titre)}</h3>
        <p>${escape(q.description)}</p>
        <div class="bw-quest-bar"><i><b style="width:${pct}%"></b></i><span>${q.progress} / ${q.objectif}</span></div>
 <div class="bw-mi-foot">
   ${
     q.claimed
       ? `<span class="bw-mi-pill active">RÉCLAMÉE ✓</span>`
       : q.completed
         ? `<button type="button" class="primary-button" data-claim-journal-quest="${escape(q.cle)}">RÉCLAMER +${q.recompenseBw} BW</button>`
  : `<span class="bw-mi-pill">EN COURS · ${pct} %</span>`
   }
        </div>
      </article>`;
    };
    const questsHtml = `<div class="bw-missions-section">
      <div class="bw-missions-sec-head">
        <span>✦ QUÊTES QUOTIDIENNES (JOUR ${escape(jour)})</span>
        <small>Renouvelées chaque jour à 00:00 (Paris)</small>
      </div>
      <div class="bw-missions-grid">${daily.map(questCard).join('')}</div>
    </div>
    <div class="bw-missions-section">
      <div class="bw-missions-sec-head">
        <span>✦ QUÊTES HEBDOMADAIRES (SEMAINE ${escape(semaine)})</span>
 <small>Renouvelées chaque lundi</small>
      </div>
      <div class="bw-missions-grid">${weekly.map(questCard).join('')}</div>
    </div>`;

    layer.innerHTML = `<div class="bw-modal bw-missions-modal">
      <div class="bw-modal-head">
        <div>
          <span class="tiny-overline">BLACKWORLD · JOURNAL DES OPÉRATIONS (${mm.completedCampaignIds.size}/${mm.campaign.length} CHAP. · ${mm.completedSideIds.size}/${mm.sideMissions.length} QUARTIERS · ${mm.contractsCompleted} CONTRATS)</span>
          <h2>MISSIONS, CONTRATS &amp; QUÊTES</h2>
        </div>
        <button type="button" class="secondary-button" id="bw-overlay-close">${closeLabel}</button>
      </div>
      <div class="bw-inline-tabs">
        <button type="button" class="${activeTab === 'campaign' ? 'active' : ''}" data-mission-tab="campaign">★ CAMPAGNE (${CAMPAIGN_CHAPTERS.length} CHAP. · ${mm.campaign.length})</button>
        <button type="button" class="${activeTab === 'side' ? 'active' : ''}" data-mission-tab="side">◈ QUARTIERS (${mm.sideMissions.length})</button>
        <button type="button" class="${activeTab === 'contracts' ? 'active' : ''}" data-mission-tab="contracts">⚡ CONTRATS (${mm.availableContracts.length})</button>
        <button type="button" class="${activeTab === 'quests' ? 'active' : ''}" data-mission-tab="quests">✦ QUÊTES${claimable > 0 ? ` · ${claimable} À RÉCLAMER` : ''}</button>
      </div>
      <div class="bw-missions-body">
        ${activeTab === 'campaign' ? campaignHtml : activeTab === 'side' ? sideHtml : activeTab === 'quests' ? questsHtml : contractsHtml}
      </div>
    </div>`;

    layer.querySelector('#bw-overlay-close')?.addEventListener('click', () => closeBwOverlay(ui, true));
    layer.querySelectorAll<HTMLButtonElement>('[data-mission-tab]').forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.missionTab as typeof activeTab;
        render();
      };
    });
    layer.querySelector('#bw-abandon-mission')?.addEventListener('click', () => {
      mm.abandonActive();
      bw.syncMissionBeacon();
      ui.notice('Mission active abandonnée.');
      render();
    });
    layer.querySelector('#bw-refresh-contracts')?.addEventListener('click', () => {
      mm.refreshContracts(bw.currentDistrict);
      render();
    });
    layer.querySelectorAll<HTMLButtonElement>('[data-claim-journal-quest]').forEach((btn) => {
      btn.onclick = () => {
 const res = reclamerQuete(getQuestCatalogSync(), ui.profile, btn.dataset.claimJournalQuest!);
        if (!res.ok) return;
 evaluateAchievements(ui.profile);
        saveProfile(ui.profile);
 ui.game!.bwBalance = wallet(ui.profile);
        ui.notice(`Quête réclamée : +${res.bw} BW · +${res.xp} XP !`);
        render();
      };
    });
    layer.querySelectorAll<HTMLButtonElement>('[data-start-campaign]').forEach((btn) => {
      btn.onclick = () => {
        const started = mm.selectCampaignMission(btn.dataset.startCampaign!);
        if (started) {
          bw.syncMissionBeacon();
          ui.notice(`Mission activée : ${started.title}`);
          closeBwOverlay(ui, true);
        }
      };
    });
    layer.querySelectorAll<HTMLButtonElement>('[data-start-side]').forEach((btn) => {
      btn.onclick = () => {
        const started = mm.selectSideMission(btn.dataset.startSide!);
        if (started) {
          bw.syncMissionBeacon();
          ui.notice(`Mission de quartier lancée : ${started.title}`);
          closeBwOverlay(ui, true);
        }
      };
    });
    layer.querySelectorAll<HTMLButtonElement>('[data-start-contract]').forEach((btn) => {
      btn.onclick = () => {
        const started = mm.acceptContract(btn.dataset.startContract!);
        if (started) {
          bw.syncMissionBeacon();
          ui.notice(`Contrat accepté : ${started.title}`);
          closeBwOverlay(ui, true);
        }
      };
    });
  };

  render();
}
