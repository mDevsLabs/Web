import type React from "react";
import {
  Badge,
  Button,
  GlassCard,
  GlassPanel,
  IconButton,
  Progress,
  RangeSlider,
  SearchInput,
  SegmentedControl,
  Select,
  Separator,
  StatusBadge,
  Switch,
  ThemeProvider,
} from '@mdevs/ui/primitives';
import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { equipLoadoutWeapon, normalizeCareer, OUTFITS } from '../../../lib/game/career.js';
import {
  assignGarageSlot,
  equipItem,
  normalizeCollection,
  ownedVehicles,
  ownsOutfit,
  ownsSkin,
  ownsVehicle,
  ownsWeapon,
  purchase,
  SHOP_ITEMS,
  STARTING_BW,
  setPersonalVehicleChoice,
  wallet,
  XP_PER_BW,
} from '../../../lib/game/shop-catalog.js';
import { WEAPON_IDS, weaponLevel } from '../../../lib/game/weapon-progress.js';
import type { RadioStationId } from '../../audio.ts';
import {
  addTimedBoost,
  buildLocalMonthlyPassTiers,
  claimedTiersForMonth,
  currentPassMonthKey,
  formatPassMonthLabel,
  applyPassClaimToProfile,
  claimPassTierOnServer,
  getActiveBoosts,
  nextPassTier,
  PASS_TIER_COST_BW,
  PASS_TOTAL_TIERS,
} from '../../blackworld/blackworld-pass.ts';
import {
  BLACKWORLD_DIFFICULTIES,
  BLACKWORLD_DIFFICULTY_PROFILES,
  scaleShopPrice,
} from '../../blackworld/difficulty.ts';
import { DISTRICT_IDS, DISTRICTS } from '../../blackworld/districts.ts';
import { CAMPAIGN_CHAPTERS } from '../../blackworld/missions.ts';
import {
  FUTURE_CHAPTERS,
  PHONE_CONTACTS,
  PLAYER_MAILBOX_ENTRIES,
  RADIO_STATIONS,
} from '../../blackworld/player-house-interactions.ts';
import {
  type HomeTeleportTarget,
  HOUSE_ROOMS,
  type HouseRoomId,
  PLAYER_HOUSE_LOT,
  PLAYER_HOUSE_NAME,
} from '../../blackworld/player-house-layout.ts';
import {
  DEFAULT_PERSONAL_VEHICLE,
  normalizeGarageSlots,
  PERSONAL_VEHICLES,
  type PersonalVehicleModelId,
  personalVehicleById,
  VEHICLE_COLOR_PALETTE,
} from '../../blackworld/vehicle-catalog.ts';
import { WAREHOUSE_HUB } from '../../blackworld/truck-layout.ts';
import {
  formatHours,
  formatRealWorldClock,
  realTimeDayFactor,
  solarTimes,
  worldPhaseLabel,
} from '../../blackworld/world-time.ts';
import { ACHIEVEMENTS, evaluateAchievements } from '../../quests/achievements.ts';
import type { loadQuestCatalog } from '../../quests/quest-catalog.ts';
import { quetesActives, reclamerQuete } from '../../quests/quest-types.ts';
import { SKINS } from '../../skin-catalog.ts';
import { normalizeBlackWorldSave, normalizeSettings, saveProfile, saveSettings } from '../../storage.ts';
import { type QualitySetting, rankFor, type Settings, WEAPONS } from '../../types.ts';
import type { UI } from '../../ui.ts';
import { applyBlackWorldDifficulty, shopPriceFor } from '../difficulty-picker.ts';
import { BLACKLINE_GUIDE_STEPS, BLACKWORLD_GUIDE_STEPS } from '../pages/guide.ts';
import { type PhoneIconName, phoneIcon } from '../phone-icons.ts';
import { resolveVehicleColorHex, vehicleSvg } from '../vehicle-card.ts';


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

export interface PhoneAppDef {
  id: PhoneAppId;
  label: string;
  accent: string;
  iconName: PhoneIconName;
}

export interface MountPhoneAppOptions {
  ui: UI;
  apps: readonly PhoneAppDef[];
  outfitLabels: Readonly<Record<string, string>>;
  initialApp: PhoneAppId;
  initialShopFilter: string;
  questCatalog: Awaited<ReturnType<typeof loadQuestCatalog>> | null;
  onClose: (resume: boolean) => void;
  onAppChange?: (app: PhoneAppId) => void;
}

export interface PhoneAppHandle {
  setApp: (app: PhoneAppId) => void;
  unmount: () => void;
}

export function emitHostSettingsUpdate(settings: Settings): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('blackline:settings-updated', {
      detail: { settings: { ...settings } },
    })
  );
}

export function applyShopBoostEffect(ui: UI, target: string): void {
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
    addTimedBoost(
      ui.profile,
      { id: 'shop-chassis', kind: 'vehicle_durability', label: 'Châssis renforcé +25 %', value: 25 },
      30
    );
    g?.blackworld?.serviceGarageVehicles();
  }
}

/** Icône SVG issue de @mdevs/icons, calibrée en noir sur le thème clair OWL-OS. */
export function PhoneIcon({ name, size = 20, className }: { name: PhoneIconName; size?: number; className?: string }) {
  return (
    <span
      className={className ? `bw-pi-wrap ${className}` : 'bw-pi-wrap'}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: phoneIcon(name, size) }}
    />
  );
}

export function VehiclePreview({ modelId, colorHexOverride }: { modelId: string; colorHexOverride?: string }) {
  const spec = personalVehicleById(modelId);
  const colorHex = colorHexOverride ?? spec.defaultColorHex;
  return (
    <div className="veh-preview" style={{ '--veh-color': colorHex } as React.CSSProperties}>
      <span
        className="bw-veh-svg-wrap"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: vehicleSvg(spec.category, colorHex) }}
      />
      <div className="veh-preview-stats">
        <span>{spec.category === 'motorcycle' ? 'MOTO' : 'VOITURE'}</span>
        <b>{spec.topSpeedKmh} KM/H</b>
      </div>
    </div>
  );
}

export function GarageSection({ ui, onRefresh }: { ui: UI; onRefresh: () => void }) {
  const bw = ui.game?.blackworld;
  const owned = ownedVehicles(ui.profile.collection);
  const personal = ownsVehicle(ui.profile.collection, ui.profile.blackworld?.personalVehicle)
    ? ui.profile.blackworld!.personalVehicle!
    : DEFAULT_PERSONAL_VEHICLE;
  const slots = normalizeGarageSlots(ui.profile.blackworld?.garageSlots, owned, personal);
  const personalSpec = personalVehicleById(personal);
  const personalColor = resolveVehicleColorHex(ui.profile, personal);

  const handleSlotChange = (idx: 0 | 1, val: string) => {
    const target = val || null;
    if (assignGarageSlot(ui.profile, idx, target)) {
      bw?.syncGarageFromProfile(ui.profile);
      saveProfile(ui.profile);
      ui.notice(target ? `Place ${idx + 1} du garage mise à jour !` : `Place ${idx + 1} du garage libérée.`);
      onRefresh();
    }
  };

  const handlePaint = (colorVal: number) => {
    ui.profile.blackworld = normalizeBlackWorldSave(ui.profile.blackworld, ui.profile.collection);
    ui.profile.blackworld.vehicleColors = { ...(ui.profile.blackworld.vehicleColors ?? {}), [personal]: colorVal };
    bw?.syncGarageFromProfile(ui.profile);
    saveProfile(ui.profile);
    ui.notice('Couleur du véhicule mise à jour dans le garage.');
    onRefresh();
  };

  const handleSelectPersonal = (id: string) => {
    if (setPersonalVehicleChoice(ui.profile, id)) {
      bw?.syncGarageFromProfile(ui.profile);
      saveProfile(ui.profile);
      ui.notice('Véhicule personnel sélectionné !');
      onRefresh();
    }
  };

  const vehicleOptions = owned.map((id) => {
    const vs = personalVehicleById(id);
    return { value: vs.id, label: `${vs.name} (${vs.category === 'motorcycle' ? 'Moto' : 'Voiture'})` };
  });

  return (
    <GlassCard
      className="bw-garage-panel bw-phone-mdevs-card"
      title="VÉHICULE PERSONNEL & GARAGE PRIVÉ"
      description={`Garage Villa · ${owned.length}/${PERSONAL_VEHICLES.length} véhicules possédés`}
      actions={<Badge tone="accent">{personalSpec.name}</Badge>}
    >
      <div className="bw-garage-grid">
        {([0, 1] as const).map((idx) => {
          const chosenId = slots[idx];
          const spec = chosenId ? personalVehicleById(chosenId) : null;
          const colorHex = spec ? resolveVehicleColorHex(ui.profile, spec.id) : '#515b61';
          return (
            <div key={idx} className="bw-garage-bay">
              <div className="bw-bay-head">
                <span>PLACE {idx + 1}</span>
                <b>{spec ? spec.name : 'EMPLACEMENT VIDE'}</b>
              </div>
              {spec ? (
                <VehiclePreview modelId={spec.id} colorHexOverride={colorHex} />
              ) : (
                <div className="veh-preview empty">
                  <span>Aucun véhicule garé ici</span>
                </div>
              )}
              <label className="bw-bay-select-label">
                <span>Véhicule stocké :</span>
                <Select
                  phone-data-garage-slot={String(idx)}
                  aria-label={`Place ${idx + 1}`}
                  value={chosenId ?? ''}
                  placeholder="— Emplacement vide —"
                  options={vehicleOptions}
                  onChange={(e) => handleSlotChange(idx, e.target.value)}
                />
              </label>
            </div>
          );
        })}
      </div>

      <div className="bw-garage-palette">
        <span>Peinture de votre {personalSpec.name} :</span>
        <div className="bw-color-dots">
          {VEHICLE_COLOR_PALETTE.map((c) => (
            <button
              key={c.color}
              type="button"
              className={`bw-color-dot ${personalColor.toLowerCase() === c.hex.toLowerCase() ? 'active' : ''}`}
              phone-data-veh-paint={`${personal}:${c.color}`}
              style={{ background: c.hex }}
              title={c.label}
              aria-label={c.label}
              onClick={() => handlePaint(c.color)}
            />
          ))}
        </div>
        <div className="bw-personal-row">
          <span>Véhicule personnel favori :</span>
          <div className="bw-personal-chips">
            {owned.map((id) => {
              const vs = personalVehicleById(id);
              const isAct = personal === id;
              return (
                <Button
                  key={id}
                  size="sm"
                  variant={isAct ? 'solid' : 'outline'}
                  data-phone-personal={vs.id}
                  onClick={() => handleSelectPersonal(vs.id)}
                >
                  {vs.name}
                  {isAct ? ' ✓' : ''}
                </Button>
              );
            })}
          </div>
        </div>
      </div>
    </GlassCard>
  );
}
export interface PhoneRenderCtx {
  ui: UI;
  bw: NonNullable<UI["game"]>["blackworld"] | undefined;
  apps: readonly PhoneAppDef[];
  outfitLabels: Readonly<Record<string, string>>;
  activeApp: PhoneAppId;
  navigateApp: (next: PhoneAppId) => void;
  onClose: (resume: boolean) => void;
  refresh: () => void;
  credits: number;
  rank: ReturnType<typeof rankFor>;
  clk: ReturnType<typeof formatRealWorldClock>;
  phase: string;
  theme: "light" | "dark";
  now: Date;
  monthKey: string;
  monthLabel: string;
  passClaimed: number[];
  activeBoosts: ReturnType<typeof getActiveBoosts>;
  applySettingsPatch: (patch: Partial<Settings>) => void;
  triggerHomeTp: (dest?: HomeTeleportTarget) => void;
  shopFilter: string;
  setShopFilter: (v: string) => void;
  shopQuery: string;
  setShopQuery: (v: string) => void;
  homeQuery: string;
  setHomeQuery: (v: string) => void;
  settingsTab: "audio" | "visual" | "controls";
  setSettingsTab: (t: "audio" | "visual" | "controls") => void;
  guideTab: "house" | "blackworld" | "blackline";
  setGuideTab: (t: "house" | "blackworld" | "blackline") => void;
  claimingTier: number | null;
  setClaimingTier: (t: number | null) => void;
  questCatalog: Awaited<ReturnType<typeof loadQuestCatalog>> | null;
}
