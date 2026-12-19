/**
 * Overlays interactifs en plein jeu BlackWorld :
 *  1. Carte complète de Blackowl (1 700 × 1 700 m · 10 secteurs · Métro & Voyage Rapide)
 *  2. Boutiques physiques synchronisées (Boutique BW, Armurerie, Boutique Mode, Tech-Store,
 *     Station-Service, Banque BW & Tour Owl) avec filtres, aperçus visuels 2D, scroll fluide,
 *     badge ÉQUIPÉ et synchronisation instantanée avec BlackLine Classique !
 */

import './bw-session-style.ts';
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
import { registerOverlayDisposer } from './phone-lifecycle.ts';
import { weaponGraphic } from './weapon-graphic.ts';

export function inlinePreview(item: (typeof SHOP_ITEMS)[number], ui: UI): string {
  if (item.kind === 'weapon') {
    return weaponGraphic(item.target, false, ui.profile.weaponProgress?.[item.target]?.skin ?? 'factory');
  }
  if (item.kind === 'skin') {
    const skin = SKINS.find((s) => s.id === item.target);
    return weaponGraphic(ui.profile.weapon || 'ar', false, skin?.id ?? 'factory');
  }
  if (item.kind === 'outfit') {
    return `<div class="outfit-preview" style="--outfit-accent:${item.color}" aria-label="Aperçu tenue ${escape(item.name)}"><span class="outfit-badge">${escape(item.target.toUpperCase())}</span><div class="outfit-silhouette"><i></i><b></b><em></em></div><span>TENUE BLACKWORLD</span></div>`;
  }
  if (item.kind === 'vehicle') {
    return vehiclePreviewHtml(item.target, resolveVehicleColorHex(ui.profile, item.target));
  }
  return `<div class="effect-preview effect-${escape(item.target)}" aria-label="Aperçu ${escape(item.name)}"><i></i><b></b><em></em><span>${escape(item.name)}</span></div>`;
}

export function mapColorForArchetype(archetype: BuildingArchetype, enterable: boolean): string {
  if (!enterable) return '#64767566';
  switch (archetype) {
    case 'shop':
    case 'armory':
    case 'fashion_shop':
    case 'tech_store':
    case 'hq_tower':
    case 'bank_bw':
      return '#e6c15c';
    case 'cinema':
    case 'arcade_club':
      return '#ff6b9b';
    case 'clinic':
    case 'pharmacy':
      return '#63f0a4';
    case 'restaurant':
    case 'bakery_cafe':
    case 'hotel':
      return '#ffb95c';
    case 'supermarket':
      return '#7ee081';
    case 'library':
    case 'museum_library':
      return '#9ed6f5';
    case 'town_hall':
      return '#f2cb74';
    case 'auto_garage':
      return '#ff8a5c';
    case 'metro_station':
      return '#52e6ff';
    case 'police_hq':
    case 'fire_station':
      return '#f57653';
    case 'construction':
      return '#e8a243';
    case 'player_house':
      return '#52e6c8';
    default:
      return '#7ad4f0';
  }
}

export function closeBwOverlay(ui: UI, resume = true): void {
  registerOverlayDisposer(null);
  const existing = ui.app.querySelector('#bw-overlay-layer');
  if (existing) existing.remove();
  if (ui.game && !ui.app.querySelector('#bw-phone-layer')) {
    ui.game.silentPause = false;
  }
  if (resume && ui.game?.state === 'paused' && !ui.app.querySelector('#bw-phone-layer')) {
    ui.game.resume();
  }
}

