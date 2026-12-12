import '../styles/phone.css';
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
import { equipLoadoutWeapon, normalizeCareer, OUTFITS } from '../../lib/game/career.js';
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
} from '../../lib/game/shop-catalog.js';
import { WEAPON_IDS, weaponLevel } from '../../lib/game/weapon-progress.js';
import type { RadioStationId } from '../audio.ts';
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
} from '../blackworld/blackworld-pass.ts';
import {
  BLACKWORLD_DIFFICULTIES,
  BLACKWORLD_DIFFICULTY_PROFILES,
  scaleShopPrice,
} from '../blackworld/difficulty.ts';
import { DISTRICT_IDS, DISTRICTS } from '../blackworld/districts.ts';
import { CAMPAIGN_CHAPTERS } from '../blackworld/missions.ts';
import {
  FUTURE_CHAPTERS,
  PHONE_CONTACTS,
  PLAYER_MAILBOX_ENTRIES,
  RADIO_STATIONS,
} from '../blackworld/player-house-interactions.ts';
import {
  type HomeTeleportTarget,
  HOUSE_ROOMS,
  type HouseRoomId,
  PLAYER_HOUSE_LOT,
  PLAYER_HOUSE_NAME,
} from '../blackworld/player-house-layout.ts';
import {
  DEFAULT_PERSONAL_VEHICLE,
  normalizeGarageSlots,
  PERSONAL_VEHICLES,
  type PersonalVehicleModelId,
  personalVehicleById,
  VEHICLE_COLOR_PALETTE,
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
import type { loadQuestCatalog } from '../quests/quest-catalog.ts';
import { quetesActives, reclamerQuete } from '../quests/quest-types.ts';
import { SKINS } from '../skin-catalog.ts';
import { normalizeBlackWorldSave, normalizeSettings, saveProfile, saveSettings } from '../storage.ts';
import { type QualitySetting, rankFor, type Settings, WEAPONS } from '../types.ts';
import type { UI } from '../ui.ts';
import { applyBlackWorldDifficulty, shopPriceFor } from './difficulty-picker.ts';
import { BLACKLINE_GUIDE_STEPS, BLACKWORLD_GUIDE_STEPS } from './pages/guide.ts';
import { type PhoneIconName, phoneIcon } from './phone-icons.ts';
import { resolveVehicleColorHex, vehicleSvg } from './vehicle-card.ts';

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

function emitHostSettingsUpdate(settings: Settings): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('blackline:settings-updated', {
      detail: { settings: { ...settings } },
    })
  );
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
    addTimedBoost(
      ui.profile,
      { id: 'shop-chassis', kind: 'vehicle_durability', label: 'Châssis renforcé +25 %', value: 25 },
      30
    );
    g?.blackworld?.serviceGarageVehicles();
  }
}

/** Icône SVG issue de @mdevs/icons, calibrée en noir sur le thème clair OWL-OS. */
function PhoneIcon({ name, size = 20, className }: { name: PhoneIconName; size?: number; className?: string }) {
  return (
    <span
      className={className ? `bw-pi-wrap ${className}` : 'bw-pi-wrap'}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: phoneIcon(name, size) }}
    />
  );
}

function VehiclePreview({ modelId, colorHexOverride }: { modelId: string; colorHexOverride?: string }) {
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

function GarageSection({ ui, onRefresh }: { ui: UI; onRefresh: () => void }) {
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

export function PhoneAppShell({
  ui,
  apps,
  outfitLabels,
  activeApp,
  setActiveApp,
  questCatalog,
  initialShopFilter,
  onClose,
}: {
  ui: UI;
  apps: readonly PhoneAppDef[];
  outfitLabels: Readonly<Record<string, string>>;
  activeApp: PhoneAppId;
  setActiveApp: (app: PhoneAppId) => void;
  questCatalog: Awaited<ReturnType<typeof loadQuestCatalog>> | null;
  initialShopFilter: string;
  onClose: (resume: boolean) => void;
}) {
  const [shopFilter, setShopFilter] = useState(initialShopFilter || 'all');
  const [shopQuery, setShopQuery] = useState('');
  const [homeQuery, setHomeQuery] = useState('');
  const [settingsTab, setSettingsTab] = useState<'audio' | 'visual' | 'controls'>('audio');
  const [guideTab, setGuideTab] = useState<'house' | 'blackworld' | 'blackline'>('house');
  const [now, setNow] = useState(() => new Date());
  const [claimingTier, setClaimingTier] = useState<number | null>(null);
  const [, setVersion] = useState(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const refresh = () => setVersion((v) => v + 1);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const navigateApp = (next: PhoneAppId) => {
    ui.game?.audio.ui();
    setActiveApp(next);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  const bw = ui.game?.blackworld;
  const credits = wallet(ui.profile);
  const rank = rankFor(ui.profile.xp);
  const clk = formatRealWorldClock(now);
  const phase = worldPhaseLabel(now);
  const theme = ui.settings.phoneTheme === 'dark' ? 'dark' : 'light';
  const monthKey = currentPassMonthKey();
  const monthLabel = formatPassMonthLabel(monthKey);
  const passClaimed = claimedTiersForMonth(ui.profile, monthKey);
  const activeBoosts = getActiveBoosts(ui.profile);

  const applySettingsPatch = (patch: Partial<Settings>) => {
    const merged = normalizeSettings({ ...ui.settings, ...patch }, ui.mobile);
    Object.assign(ui.settings, merged);
    saveSettings(ui.settings);
    ui.game?.applySettings(ui.settings);
    emitHostSettingsUpdate(ui.settings);
    refresh();
  };

  const triggerHomeTp = (dest: HomeTeleportTarget = 'entree') => {
    onClose(true);
    if (bw?.requestTeleportHome(dest)) {
      ui.notice(
        dest === 'garage'
          ? 'Téléportation vers le Garage de votre Villa.'
          : 'Téléportation vers le Hall de votre Villa.'
      );
    }
  };

  const headerTitle =
    activeApp === 'home'
      ? 'OWL-OS'
      : activeApp === 'pass'
        ? `PASS · ${monthLabel.toUpperCase()}`
        : (apps.find((a) => a.id === activeApp)?.label.toUpperCase() ?? 'TÉLÉPHONE');

  const renderAppContent = () => {
    if (activeApp === 'home') {
      const unreadMail = bw ? PLAYER_MAILBOX_ENTRIES.filter((m) => !bw.mailboxClaimed.has(m.id)).length : 0;
      const personal = personalVehicleById(bw?.personalVehicle ?? ui.profile.blackworld?.personalVehicle);
      const roomLabel = bw?.currentHouseRoom?.label ?? (bw ? DISTRICTS[bw.currentDistrict].name : 'Quartier Owl');
      const rad = bw?.radioStation ?? 'off';
      const radSpec = RADIO_STATIONS.find((s) => s.id === rad);
      const normalizedQ = homeQuery.trim().toLowerCase();
      const visibleApps = normalizedQ
        ? apps.filter((a) => a.label.toLowerCase().includes(normalizedQ) || a.id.includes(normalizedQ))
        : apps;

      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card bw-phone-hero">
            <div className="bw-phone-clock-widget">
              <strong id="bw-phone-hero-time">{clk.shortTime}</strong>
              <span id="bw-phone-hero-date">{clk.dateLabel}</span>
            </div>
            <div className="bw-phone-summary-pills">
              <Badge tone="neutral">
                <PhoneIcon name="mapPin" size={12} /> <b>{roomLabel}</b>
              </Badge>
              <Badge tone="neutral">
                <PhoneIcon name="car" size={12} /> <b>{personal.name}</b>
              </Badge>
              <Badge tone={bw?.garageDoorOpen === false ? 'warning' : 'success'}>
                <PhoneIcon name="home" size={12} /> Garage <b>{bw?.garageDoorOpen === false ? 'Fermé' : 'Ouvert'}</b>
              </Badge>
              <Badge tone="accent">
                <PhoneIcon name="pass" size={12} /> Pass <b>{passClaimed.length}/{PASS_TOTAL_TIERS}</b>
              </Badge>
              {rad !== 'off' && radSpec && (
                <Badge tone="neutral">
                  <PhoneIcon name="radio" size={12} /> <b>{radSpec.freq}</b>
                </Badge>
              )}
            </div>
            <div className="bw-phone-tp-quick">
              <Button variant="solid" size="sm" data-phone-tp-home="entree" onClick={() => triggerHomeTp('entree')}>
                <PhoneIcon name="home" size={13} /> Villa · Hall
              </Button>
              <Button variant="outline" size="sm" data-phone-tp-home="garage" onClick={() => triggerHomeTp('garage')}>
                <PhoneIcon name="car" size={13} /> Villa · Garage
              </Button>
            </div>
            {activeBoosts.length > 0 && (
              <div className="bw-phone-boost-bar">
                {activeBoosts.slice(0, 3).map((b) => {
                  const mins = Math.max(1, Math.ceil((b.expiresAt - Date.now()) / 60_000));
                  return (
                    <Badge key={b.id} tone="warning">
                      <PhoneIcon name="zap" size={12} /> {b.label} · {mins}m
                    </Badge>
                  );
                })}
              </div>
            )}
          </GlassCard>

          <SearchInput
            value={homeQuery}
            onValueChange={setHomeQuery}
            placeholder="Filtrer les applications..."
            label="Filtrer les applications du smartphone"
          />

          <div className="bw-phone-grid">
            {visibleApps.map((a) => {
              const logisticsPending =
                a.id === 'logistics' && bw?.logistics.activeContract && !bw.logistics.activeContract.completed
                  ? bw.logistics.activeContract.parcels.filter((p) => p.status !== 'delivered').length
                  : 0;
              return (
                <button
                  key={a.id}
                  type="button"
                  className="bw-phone-app-tile"
                  data-phone-app={a.id}
                  onClick={() => navigateApp(a.id)}
                >
                  <span className="bw-app-icon">
                    <PhoneIcon name={a.iconName} size={22} />
                    {a.id === 'messages' && unreadMail > 0 && <em className="bw-app-badge">{unreadMail}</em>}
                    {a.id === 'bank' && <em className="bw-app-mini">{credits}</em>}
                    {a.id === 'pass' && (
                      <em className="bw-app-mini bw-app-pass-mini">
                        {passClaimed.length}/{PASS_TOTAL_TIERS}
                      </em>
                    )}
                    {a.id === 'radio' && rad !== 'off' && <em className="bw-app-mini">FM</em>}
                    {logisticsPending > 0 && <em className="bw-app-mini">{logisticsPending}</em>}
                  </span>
                  <small>{a.label}</small>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (activeApp === 'valet') {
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

      return (
        <div className="bw-phone-stack">
          <GlassCard
            className="bw-phone-mdevs-card"
            title="Livraison Express à Proximité"
            description="Appelez n'importe quel véhicule de votre garage sur la route dégagée la plus proche."
          >
            <div className="bw-phone-btn-row">
              <Button
                id="phone-valet-repair"
                variant="outline"
                size="sm"
                onClick={() => {
                  bw?.serviceGarageVehicles(ui.profile);
                  saveProfile(ui.profile);
                  ui.notice('Voiturier : véhicules réparés à 100 % et blindage renforcé (+15 %).');
                  refresh();
                }}
              >
                <PhoneIcon name="wrench" size={13} /> Réparer la flotte
              </Button>
              <Button variant="outline" size="sm" data-phone-tp-home="garage" onClick={() => triggerHomeTp('garage')}>
                <PhoneIcon name="home" size={13} /> Aller au Garage
              </Button>
            </div>
          </GlassCard>

          {([0, 1] as const).map((idx) => {
            const mid = slots[idx] as PersonalVehicleModelId | null;
            if (!mid) {
              return (
                <GlassCard key={idx} className="bw-phone-mdevs-card">
                  <div className="bw-phone-row-item">
                    <div>
                      <strong>Emplacement {idx + 1} · Libre</strong>
                      <small>Assignez un véhicule ci-dessous ou dans l’app Ma Maison.</small>
                    </div>
                    <Badge tone="neutral">VIDE</Badge>
                  </div>
                </GlassCard>
              );
            }
            const cat = personalVehicleById(mid);
            const live = summary.find((s) => s.slotIndex === idx);
            const dist = live ? Math.round(Math.hypot(live.x - px, live.z - pz)) : 0;
            const hpLabel = live ? `${live.hp}/${live.maxHp} PV` : 'Prêt';
            return (
              <GlassCard key={idx} className="bw-phone-mdevs-card">
                <div className="bw-phone-row-item">
                  <div>
                    <strong>Slot {idx + 1} · {cat.name}</strong>
                    <small>
                      {cat.subtitle} · {hpLabel}
                      {live ? ` · à ${dist} m` : ''}
                    </small>
                  </div>
                  <Button
                    variant="solid"
                    size="sm"
                    data-valet-slot={String(idx)}
                    onClick={() => {
                      const res = bw?.callValetService(idx);
                      if (res) {
                        ui.notice(res.message);
                        if (res.ok) onClose(true);
                      }
                    }}
                  >
                    LIVRER ICI
                  </Button>
                </div>
                <VehiclePreview modelId={cat.id} colorHexOverride={resolveVehicleColorHex(ui.profile, cat.id)} />
              </GlassCard>
            );
          })}

          <GlassCard className="bw-phone-mdevs-card" title={`Autres véhicules possédés (${ownedOthers.length})`}>
            <div className="bw-phone-list">
              {ownedOthers.map((v) => {
                const inSlot = slots.includes(v.id);
                return (
                  <div key={v.id} className="bw-phone-row-item">
                    <div>
                      <strong>{v.name}</strong>
                      <small>{v.subtitle}</small>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      data-valet-model={v.id}
                      onClick={() => {
                        const res = bw?.callValetService(v.id);
                        if (res) {
                          if (res.ok && setPersonalVehicleChoice(ui.profile, v.id)) {
                            assignGarageSlot(ui.profile, 0, v.id);
                            saveProfile(ui.profile);
                          }
                          ui.notice(res.message);
                          if (res.ok) onClose(true);
                        }
                      }}
                    >
                      {inSlot ? 'APPELER' : 'SLOT 1 & LIVRER'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'radio') {
      const rad = bw?.radioState ?? { station: 'off' as RadioStationId, volume: 0.55 };
      const curSpec = RADIO_STATIONS.find((s) => s.id === rad.station) ?? RADIO_STATIONS[3];
      const playing = rad.station !== 'off';
      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card bw-radio-hero">
            <div className="bw-phone-row-item">
              <div>
                <span className="tiny-overline">
                  <PhoneIcon name="radio" size={12} /> RADIO BLACKOWL FM · HI-FI VILLA SYNCHRO
                </span>
                <h4>{curSpec.freq} · {curSpec.name}</h4>
                <small>{curSpec.genre}</small>
              </div>
              <StatusBadge status={playing ? 'online' : 'offline'} labels={{ online: 'En direct', offline: 'Arrêtée' }} />
            </div>
            <div className="bw-phone-btn-row">
              <Button
                id="phone-radio-toggle"
                variant="solid"
                size="sm"
                onClick={() => {
                  const cur = bw?.radioStation ?? 'off';
                  bw?.setRadio(cur === 'off' ? 'synthwave' : 'off');
                  refresh();
                }}
              >
                {playing ? 'METTRE EN PAUSE' : 'LANCER LA RADIO'}
              </Button>
            </div>
            <RangeSlider
              id="phone-radio-volume"
              label={`Volume Radio (${Math.round(rad.volume * 100)} %)`}
              min={0}
              max={1}
              step={0.05}
              value={rad.volume}
              onChange={(e) => {
                const val = Number(e.target.value);
                bw?.setRadio(bw?.radioStation ?? 'off', val);
                refresh();
              }}
            />
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title="Stations disponibles">
            <div className="bw-phone-list">
              {RADIO_STATIONS.map((st) => {
                const active = rad.station === st.id;
                return (
                  <div key={st.id} className="bw-phone-row-item">
                    <div>
                      <strong>{st.freq} · {st.name}</strong>
                      <small>{st.genre}</small>
                    </div>
                    <Button
                      variant={active ? 'solid' : 'outline'}
                      size="sm"
                      disabled={active}
                      data-radio-station={st.id}
                      onClick={() => {
                        bw?.setRadio(st.id);
                        ui.notice(
                          st.id === 'off'
                            ? 'Radio Blackowl FM coupée.'
                            : `Radio Blackowl FM · ${st.freq} ${st.name}`
                        );
                        refresh();
                      }}
                    >
                      {active ? 'ACTIF' : 'ÉCOUTER'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'arsenal') {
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

      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card" title="Équipement actif">
            <p>
              Arme : <b>{WEAPONS.find((w) => w.id === activeWep)?.name ?? activeWep.toUpperCase()}</b> · Skin :{' '}
              <b>{SKINS.find((s) => s.id === activeSkin)?.name ?? activeSkin}</b> · Tenue :{' '}
              <b>
                {outfitLabels[curOutfit] ??
                  SHOP_ITEMS.find((s) => s.kind === 'outfit' && s.target === curOutfit)?.name ??
                  curOutfit}
              </b>
            </p>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title={`Armes possédées (${ownedWeapons.length})`}>
            <div className="bw-phone-list">
              {ownedWeapons.map((wid) => {
                const spec = WEAPONS.find((w) => w.id === wid);
                const shop = SHOP_ITEMS.find((s) => s.kind === 'weapon' && s.target === wid);
                const label = spec?.name ?? shop?.name ?? wid.toUpperCase();
                const isAct = activeWep === wid;
                return (
                  <div key={wid} className="bw-phone-row-item">
                    <div>
                      <strong>{label}</strong>
                      <small>{shop?.subtitle ?? 'Dotation Blackline'}</small>
                    </div>
                    <Button
                      variant={isAct ? 'solid' : 'outline'}
                      size="sm"
                      disabled={isAct}
                      data-arsenal-weapon={wid}
                      onClick={() => {
                        if (equipLoadoutWeapon(ui.profile, wid)) {
                          ui.config.weapon = ui.profile.weapon;
                          saveProfile(ui.profile);
                          ui.game?.syncEquipment(ui.profile);
                          ui.notice(`Arme équipée : ${WEAPONS.find((w) => w.id === wid)?.name ?? wid.toUpperCase()}`);
                          refresh();
                        }
                      }}
                    >
                      {isAct ? 'ÉQUIPÉE' : 'ÉQUIPER'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title={`Skins (${ownedSkins.length})`}>
            <div className="bw-phone-list">
              {ownedSkins.map((sk) => {
                const isAct = activeSkin === sk.id;
                return (
                  <div key={sk.id} className="bw-phone-row-item">
                    <div>
                      <strong>{sk.name}</strong>
                      <small>{sk.pattern}</small>
                    </div>
                    <Button
                      variant={isAct ? 'solid' : 'outline'}
                      size="sm"
                      disabled={isAct}
                      data-arsenal-skin={sk.id}
                      onClick={() => {
                        const wp = ui.profile.weaponProgress?.[activeWep];
                        const lvl = weaponLevel(wp?.xp ?? 0);
                        const latest = normalizeCollection(
                          ui.profile.collection,
                          ui.profile.xp,
                          ui.profile.bwBonus ?? 0,
                          ui.profile.blackworld?.passSpent ?? 0
                        );
                        if (ownsSkin(latest, sk.id, lvl)) {
                          if (wp) wp.skin = sk.id as NonNullable<typeof wp>['skin'];
                          ui.profile.collection = latest;
                          saveProfile(ui.profile);
                          ui.game?.syncEquipment(ui.profile);
                          ui.notice(`Skin appliqué : ${sk.name}`);
                          refresh();
                        }
                      }}
                    >
                      {isAct ? 'APPLIQUÉ' : 'APPLIQUER'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title={`Tenues d’opérateur (${ownedOutfits.length})`}>
            <div className="bw-phone-list">
              {ownedOutfits.map((oid) => {
                const shop = SHOP_ITEMS.find((s) => s.kind === 'outfit' && s.target === oid);
                const label = outfitLabels[oid] ?? shop?.name ?? oid.toUpperCase();
                const isAct = curOutfit === oid;
                return (
                  <div key={oid} className="bw-phone-row-item">
                    <div>
                      <strong>{label}</strong>
                      <small>{shop?.subtitle ?? 'Tenue réglementaire'}</small>
                    </div>
                    <Button
                      variant={isAct ? 'solid' : 'outline'}
                      size="sm"
                      disabled={isAct}
                      data-arsenal-outfit={oid}
                      onClick={() => {
                        const latest = normalizeCollection(
                          ui.profile.collection,
                          ui.profile.xp,
                          ui.profile.bwBonus ?? 0,
                          ui.profile.blackworld?.passSpent ?? 0
                        );
                        if (ownsOutfit(latest, oid)) {
                          ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
                          ui.profile.career.appearance.self = oid;
                          saveProfile(ui.profile);
                          ui.game?.syncEquipment(ui.profile);
                          ui.notice(`Tenue équipée : ${label}`);
                          refresh();
                        }
                      }}
                    >
                      {isAct ? 'PORTÉE' : 'PORTER'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'factions') {
      const reps =
        bw?.reputation ??
        ui.profile.blackworld?.reputation ??
        ({} as Partial<Record<(typeof DISTRICT_IDS)[number], number>>);
      const achMap = ui.profile.achievements ?? {};
      const unlockedCount = Object.keys(achMap).length;
      const kills = (bw?.sessionKills ?? 0) + (ui.profile.kills ?? 0);
      const distKm = ((bw?.sessionDistance ?? 0) / 1000).toFixed(2);
      const discoveredCount = bw?.discoveredDistricts.size ?? ui.profile.blackworld?.discoveredDistricts.length ?? 1;

      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card" title="Réseau, Factions & Statistiques">
            <div className="bw-phone-summary-pills">
              <Badge>Éliminations : <b>{kills}</b></Badge>
              <Badge>Distance : <b>{distKm} km</b></Badge>
              <Badge>Secteurs : <b>{discoveredCount}/{DISTRICT_IDS.length}</b></Badge>
              <Badge tone="success">Succès : <b>{unlockedCount}/{ACHIEVEMENTS.length}</b></Badge>
            </div>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title="Réputation par quartier">
            <div className="bw-phone-list">
              {DISTRICT_IDS.map((id) => {
                const d = DISTRICTS[id];
                const val = reps[id] ?? 0;
                const pct = Math.max(0, Math.min(100, Math.round(((val + 100) / 200) * 100)));
                const status = val >= 30 ? 'Allié' : val <= -25 ? 'Hostile' : 'Neutre';
                const tone = d.dangerLevel === 1 ? 'success' : d.dangerLevel === 2 ? 'warning' : 'danger';
                return (
                  <div key={id} className="bw-phone-rep-item">
                    <div className="bw-phone-row-item">
                      <div>
                        <strong>{d.name}</strong>
                        <small>{status} · {val >= 0 ? `+${val}` : val}</small>
                      </div>
                      <Badge tone={tone}>
                        {d.dangerLevel === 1 ? 'CALME' : d.dangerLevel === 2 ? 'TENDU' : 'CRITIQUE'}
                      </Badge>
                    </div>
                    <Progress value={pct} max={100} label={`Réputation ${d.name}`} />
                  </div>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title={`Contacts Blackowl (${PHONE_CONTACTS.length})`}>
            <div className="bw-phone-list">
              {PHONE_CONTACTS.map((c) => (
                <div key={c.name} className="bw-phone-row-item">
                  <div>
                    <strong>{c.name}</strong>
                    <small>{c.role} — {c.note}</small>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    data-contact-act={c.actionType}
                    onClick={() => {
                      if (c.actionType === 'valet') navigateApp('valet');
                      else if (c.actionType === 'quests') navigateApp('quests');
                      else if (c.actionType === 'shop_armory') {
                        setShopFilter('weapons');
                        navigateApp('shop');
                      } else if (c.actionType === 'gps_villa') {
                        bw?.setGpsTarget({
                          x: PLAYER_HOUSE_LOT.drivewayDelivery.x,
                          z: PLAYER_HOUSE_LOT.drivewayDelivery.z,
                        });
                        ui.notice('GPS réglé sur la Villa N° 1 Owl.');
                      }
                    }}
                  >
                    {c.actionLabel}
                  </Button>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard
            className="bw-phone-mdevs-card"
            title={`Succès récents (${unlockedCount}/${ACHIEVEMENTS.length})`}
          >
            <div className="bw-phone-list">
              {ACHIEVEMENTS.slice(0, 12).map((a) => {
                const ok = Boolean(achMap[a.id]);
                return (
                  <div key={a.id} className="bw-phone-row-item">
                    <div>
                      <strong>{a.titre}</strong>
                      <small>{a.description}</small>
                    </div>
                    <Badge tone={ok ? 'success' : 'neutral'}>{ok ? 'DÉBLOQUÉ ✓' : `+${a.recompenseBw} BW`}</Badge>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'pass') {
      const tiers = buildLocalMonthlyPassTiers(monthKey);
      const nextTier = nextPassTier(passClaimed);
      return (
        <div className="bw-phone-stack">
          <GlassCard
            className="bw-phone-mdevs-card"
            title={monthLabel}
            description={`50 étapes mensuelles exclusives à BlackWorld · ${PASS_TIER_COST_BW} BW par étape`}
            actions={<Badge tone="accent">{passClaimed.length}/{PASS_TOTAL_TIERS}</Badge>}
          >
            <Progress value={passClaimed.length} max={PASS_TOTAL_TIERS} label="Progression BlackWorld Pass" />
            <div className="bw-phone-card-head" style={{ marginTop: 8 }}>
              <small><b>{passClaimed.length} / {PASS_TOTAL_TIERS}</b> paliers débloqués</small>
              <small>
                Prochaine étape : <b>{nextTier <= PASS_TOTAL_TIERS ? `#${nextTier} (${PASS_TIER_COST_BW} BW)` : 'TERMINÉ ✓'}</b>
              </small>
            </div>
          </GlassCard>

          {activeBoosts.length > 0 && (
            <GlassCard className="bw-phone-mdevs-card" title={`Boosts actifs (${activeBoosts.length})`}>
              <div className="bw-phone-list">
                {activeBoosts.map((b) => {
                  const mins = Math.max(1, Math.ceil((b.expiresAt - Date.now()) / 60_000));
                  return (
                    <div key={b.id} className="bw-phone-row-item">
                      <div>
                        <strong>{b.label}</strong>
                        <small>Actif en BlackWorld</small>
                      </div>
                      <Badge tone="warning">{mins} min</Badge>
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          )}

          <div className="bw-pass-list">
            {tiers.map((t) => {
              const unlocked = passClaimed.includes(t.tier);
              const isNext = t.tier === nextTier;
              // Le solde qui fait foi est celui du serveur : le bouton n'est
              // pas bloqué par le portefeuille local, le refus (402) est
              // affiché explicitement après le claim.
              const canBuy = isNext;
              return (
                <GlassCard key={t.tier} className={`bw-pass-tier ${unlocked ? 'claimed' : isNext ? 'next' : 'locked'}`}>
                  <div className="bw-phone-row-item">
                    <div className="bw-pass-tier-info">
                      <strong>#{t.tier} · {t.rewardName}</strong>
                      <small>{t.rewardDescription}</small>
                      <span className="bw-pass-boost-tag">
                        <PhoneIcon name="zap" size={12} /> {t.boostLabel}
                      </span>
                    </div>
                    <div className="bw-pass-tier-action">
                      {unlocked ? (
                        <Badge tone="success">REÇU ✓</Badge>
                      ) : isNext ? (
                        <Button
                          variant="solid"
                          size="sm"
                          disabled={!canBuy || claimingTier !== null}
                          data-pass-unlock={String(t.tier)}
                          onClick={() => {
                            void (async () => {
                              if (claimingTier !== null) return;
                              setClaimingTier(t.tier);
                              try {
                                // Le serveur tranche : séquence, solde, débit atomique.
                                // Aucune écriture locale avant sa réponse.
                                // M-51 : delta borné, jamais un solde absolu.
                                // Le serveur plafonne et crédite au plus une
                                // fois par jour ; c'est lui qui débite.
                                const state = await claimPassTierOnServer(t.tier);
                                const applied = applyPassClaimToProfile(ui.profile, state);
                                if (applied.armorBonus && ui.game) {
                                  ui.game.player.armor = Math.min(100, (ui.game.player.armor ?? 0) + applied.armorBonus);
                                }
                                if (!state.alreadyClaimed) {
                                  bw?.recordBankEntry(`Pass BW #${t.tier} · ${state.tier?.rewardName ?? t.rewardName}`, -(state.costBw ?? t.costBw), ui.profile);
                                  evaluateAchievements(ui.profile);
                                }
                                bw?.syncGarageFromProfile(ui.profile);
                                saveProfile(ui.profile);
                                if (ui.game) {
                                  ui.game.bwBalance = wallet(ui.profile);
                                  ui.game.syncEquipment(ui.profile);
                                }
                                ui.notice(applied.message);
                              } catch (error) {
                                // Solde insuffisant, séquence ou panne réseau :
                                // un message explicite, et aucun débit local.
                                ui.notice(error instanceof Error ? error.message : 'Le déblocage a échoué.');
                              } finally {
                                setClaimingTier(null);
                                refresh();
                              }
                            })();
                          }}
                        >
                          {claimingTier === t.tier ? '…' : `${t.costBw} BW`}
                        </Button>
                      ) : (
                        <Badge tone="neutral">VERROUILLÉ</Badge>
                      )}
                    </div>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        </div>
      );
    }

    if (activeApp === 'map') {
      const discovered = bw?.discoveredDistricts ?? new Set(['owl']);
      const gps = bw?.gpsTarget;
      const showHomeRoute = ui.settings.showHomeRoute !== false;
      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card" title="Navigation & Villa">
            <div className="bw-phone-btn-row">
              <Button id="phone-tp-home" variant="solid" size="sm" onClick={() => triggerHomeTp('entree')}>
                <PhoneIcon name="home" size={14} /> Rentrer à la Villa
              </Button>
              <Button
                id="phone-gps-home"
                variant="outline"
                size="sm"
                onClick={() => {
                  bw?.setGpsTarget({
                    x: PLAYER_HOUSE_LOT.drivewayDelivery.x,
                    z: PLAYER_HOUSE_LOT.drivewayDelivery.z,
                  });
                  ui.notice('GPS réglé sur votre villa.');
                  refresh();
                }}
              >
                <PhoneIcon name="mapPin" size={14} /> GPS : Ma Villa
              </Button>
              <Button
                id="phone-open-fullmap"
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose(false);
                  ui.event('bw-toggle-map', {});
                }}
              >
                <PhoneIcon name="map" size={14} /> Carte HD [M]
              </Button>
            </div>
            <div style={{ marginTop: 10 }}>
              <Switch
                label="Chemin permanent vers ma Villa sur la carte"
                checked={showHomeRoute}
                data-pset-bool="showHomeRoute"
                onCheckedChange={(checked) => applySettingsPatch({ showHomeRoute: Boolean(checked) })}
              />
            </div>
            {gps && (
              <div className="bw-phone-row-item" style={{ marginTop: 8 }}>
                <small className="bw-phone-muted">
                  Balise GPS active en ({Math.round(gps.x)} ; {Math.round(gps.z)})
                </small>
                <Button
                  id="phone-gps-travel"
                  variant="solid"
                  size="sm"
                  onClick={() => {
                    if (bw?.travelToGps()) onClose(true);
                  }}
                >
                  Voyager ici
                </Button>
                <Button
                  id="phone-gps-clear"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    bw?.setGpsTarget(null);
                    refresh();
                  }}
                >
                  Retirer
                </Button>
              </div>
            )}
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title={`Quartiers de Blackowl (${discovered.size}/10)`}>
            <div className="bw-phone-list">
              {DISTRICT_IDS.map((id) => {
                const d = DISTRICTS[id];
                const ok = discovered.has(id);
                const here = bw?.currentDistrict === id;
                return (
                  <div key={id} className="bw-phone-row-item">
                    <div>
                      <strong>{d.name}</strong>
                      <small>{d.tagline}</small>
                    </div>
                    <Button
                      variant={here ? 'solid' : 'outline'}
                      size="sm"
                      disabled={!ok || here}
                      data-phone-ft={id}
                      onClick={() => {
                        if (ui.game?.fastTravel(id)) {
                          onClose(true);
                          ui.notice(`Voyage rapide vers ${d.name}.`);
                        }
                      }}
                    >
                      {here ? 'ICI' : ok ? 'VOYAGER' : 'VERROUILLÉ'}
                    </Button>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'logistics') {
      const ov = bw?.getLogisticsOverview();
      if (!bw || !ov) {
        return (
          <GlassCard className="bw-phone-mdevs-card">
            <p>Lancez BlackWorld pour accéder au Hub BlackFreight de Port-Aigue.</p>
          </GlassCard>
        );
      }
      const active = ov.activeContract;
      const statusLabel: Record<string, string> = {
        rack: 'Étagère (Entrepôt)',
        held: 'En main',
        truck: 'En soute camion',
        ground: 'Posé au sol',
        delivered: 'Livré ✓',
      };
      const kindLabel: Record<string, string> = { standard: 'STANDARD', fragile: 'FRAGILE', urgent: 'EXPRESS' };
      const hasRackParcels = Boolean(active && active.parcels.some((p) => p.status === 'rack'));
      return (
        <div className="bw-phone-stack">
          <GlassCard
            className="bw-phone-mdevs-card"
            title="BlackFreight · Port-Aigue"
            description={`Stock entrepôt : ${ov.rackOccupied}/${ov.rackTotal} colis · Livrés : ${ov.totalDelivered} (${ov.perfectDeliveries} intacts) · Gains : +${ov.totalEarnedBw} BW`}
          >
            <div className="bw-phone-btn-row">
              <Button
                id="phone-log-gps-hub"
                variant="outline"
                size="sm"
                onClick={() => {
                  bw.setGpsTarget({ x: WAREHOUSE_HUB.buildingCenter.x, z: WAREHOUSE_HUB.buildingCenter.z });
                  ui.notice('GPS réglé sur le Hub Logistique BlackFreight (Port-Aigue).');
                  refresh();
                }}
              >
                <PhoneIcon name="mapPin" size={14} /> GPS : Entrepôt
              </Button>
              <Button
                id="phone-log-recall"
                variant="outline"
                size="sm"
                disabled={bw.trucks.isPlayerInTruck}
                onClick={() => {
                  if (bw.trucks.recallPlayerTruck()) {
                    ui.notice('Camion BF-01 ramené sur QUAI 01 à Port-Aigue.');
                    refresh();
                  }
                }}
              >
                <PhoneIcon name="truck" size={14} /> Rappeler BF-01 au Quai
              </Button>
            </div>
          </GlassCard>

          {active && !active.completed && (
            <GlassCard className="bw-phone-mdevs-card" title={`Tournée active · ${active.title}`}>
              <div className="bw-phone-list">
                {active.parcels.map((pkg) => (
                  <div key={pkg.id} className="bw-phone-row-item">
                    <div>
                      <strong>[{kindLabel[pkg.kind] ?? 'COLIS'}] {pkg.label}</strong>
                      <small>
                        {pkg.destinationName} · {DISTRICTS[pkg.district]?.short ?? pkg.district} ·{' '}
                        {statusLabel[pkg.status] ?? pkg.status} ({Math.round(pkg.integrity)}%)
                      </small>
                    </div>
                    {pkg.status !== 'delivered' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        data-log-gps-stop={pkg.id}
                        onClick={() => {
                          const pt = pkg.status === 'rack' || pkg.status === 'ground'
                            ? { x: pkg.worldX, z: pkg.worldZ }
                            : pkg.dropAnchor;
                          bw.setGpsTarget({ x: pt.x, z: pt.z });
                          ui.notice(`GPS réglé vers ${pkg.destinationName}.`);
                        }}
                      >
                        GPS
                      </Button>
                    ) : (
                      <Badge tone="success">OK</Badge>
                    )}
                  </div>
                ))}
              </div>
              <div className="bw-phone-btn-row" style={{ marginTop: 10 }}>
                {hasRackParcels && ov.nearHub && (
                  <Button
                    id="phone-log-preload"
                    variant="solid"
                    size="sm"
                    onClick={() => {
                      bw.preloadWarehouseParcelsToTruck();
                      refresh();
                    }}
                  >
                    <PhoneIcon name="box" size={14} /> Charger quai dans BF-01
                  </Button>
                )}
                <Button
                  id="phone-log-cancel"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    bw.cancelLogisticsContract();
                    refresh();
                  }}
                >
                  Annuler tournée
                </Button>
              </div>
            </GlassCard>
          )}

          <GlassCard className="bw-phone-mdevs-card" title="Contrats d'expédition disponibles">
            <div className="bw-phone-list">
              {ov.availableContracts.map((c) => {
                const destSummary = c.parcels.map((p) => p.destinationName).join(' · ');
                return (
                  <div key={c.id} className="bw-phone-row-item">
                    <div>
                      <strong>{c.title} ({c.tierLabel})</strong>
                      <small>
                        +{c.rewardBw} BW · +{c.rewardXp} XP{c.timeLimitSec ? ` · ${c.timeLimitSec}s` : ''} — {destSummary}
                      </small>
                    </div>
                    <div className="bw-phone-btn-row">
                      <Button
                        variant="solid"
                        size="sm"
                        disabled={Boolean(active && !active.completed)}
                        data-log-quickstart={c.id}
                        onClick={() => {
                          if (bw.quickStartTruckDelivery(c.id)) refresh();
                        }}
                      >
                        Lancer &amp; Charger
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={Boolean(active && !active.completed)}
                        data-log-accept={c.id}
                        onClick={() => {
                          if (bw.acceptLogisticsContract(c.id)) refresh();
                        }}
                      >
                        Manuel
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'missions') {
      const mm = bw?.missions;
      if (!mm) {
        return (
          <GlassCard className="bw-phone-mdevs-card">
            <p>Démarrez BlackWorld pour suivre les missions.</p>
          </GlassCard>
        );
      }
      const active = mm.active;
      return (
        <div className="bw-phone-stack">
          {active && (
            <GlassCard
              className="bw-phone-mdevs-card"
              title={active.def.title}
              description={mm.currentStep()?.label ?? active.def.briefing}
              actions={<Badge tone="warning">MISSION ACTIVE</Badge>}
            >
              <Button
                id="phone-abandon-mission"
                variant="outline"
                size="sm"
                onClick={() => {
                  bw.missions.abandonActive();
                  bw.syncMissionBeacon();
                  ui.notice('Mission active abandonnée.');
                  refresh();
                }}
              >
                Abandonner
              </Button>
            </GlassCard>
          )}

          <GlassCard
            className="bw-phone-mdevs-card"
            title={`Campagne Principale (${mm.completedCampaignIds.size}/${mm.campaign.length} opérations)`}
          >
            <div className="bw-phone-list">
              {CAMPAIGN_CHAPTERS.map((chapter) => {
                const chapterMissions = mm.chapterMissions(chapter.id);
                const doneCount = mm.chapterProgress(chapter.id);
                const grade = mm.chapterGrade(chapter.id);
                return (
                  <div key={chapter.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, paddingTop: 8 }}>
                      <strong style={{ fontSize: 11, letterSpacing: '0.12em' }}>
                        CHAPITRE {chapter.number} · {chapter.title}
                      </strong>
                      <small style={{ fontSize: 9, opacity: 0.75 }}>
                        {doneCount}/{chapterMissions.length}{grade ? ` · ${grade.toUpperCase()}` : ''}
                      </small>
                    </div>
                    {chapterMissions.map((m) => {
                      const done = mm.completedCampaignIds.has(m.id);
                      const isAct = active?.def.id === m.id;
                      const unlocked = done || mm.isCampaignMissionUnlocked(m.id);
                      return (
                        <div key={m.id} className="bw-phone-row-item" style={{ opacity: unlocked ? 1 : 0.55 }}>
                          <div>
                            <strong>Op.{m.operation} · {m.title}</strong>
                            <small>+{mm.rewardBwOf(m)} BW · +{mm.rewardXpOf(m)} XP</small>
                          </div>
                          <Button
                            variant={isAct ? 'outline' : 'solid'}
                            size="sm"
                            disabled={isAct || !unlocked}
                            data-phone-camp={m.id}
                            onClick={() => {
                              const sel = bw.missions.selectCampaignMission(m.id);
                              if (sel) {
                                bw.syncMissionBeacon();
                                ui.notice(`Mission activée : ${sel.title}`);
                                onClose(true);
                              }
                            }}
                          >
                            {isAct ? 'EN COURS' : !unlocked ? 'VERROUILLÉ' : done ? 'REJOUER' : 'LANCER'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'quests') {
      const mm = bw?.missions;
      const activeQuests = questCatalog ? quetesActives(questCatalog, ui.profile) : null;
      const allQ = activeQuests ? [...activeQuests.daily, ...activeQuests.weekly] : [];
      return (
        <div className="bw-phone-stack">
          {allQ.length > 0 && (
            <GlassCard className="bw-phone-mdevs-card" title="Quêtes du Jour & Hebdomadaires">
              <div className="bw-phone-list">
                {allQ.map((q) => (
                  <div key={q.cle} className="bw-phone-rep-item">
                    <div className="bw-phone-row-item">
                      <div>
                        <strong>{q.titre}</strong>
                        <small>{q.progress}/{q.objectif} · +{q.recompenseBw} BW</small>
                      </div>
                      {q.claimed ? (
                        <Badge tone="success">OK</Badge>
                      ) : q.completed ? (
                        <Button
                          variant="solid"
                          size="sm"
                          data-phone-claim={q.cle}
                          onClick={() => {
                            if (!questCatalog) return;
                            const res = reclamerQuete(questCatalog, ui.profile, q.cle);
                            if (res.ok) {
                              bw?.recordBankEntry(`Quête · ${res.titre}`, res.bw, ui.profile);
                              evaluateAchievements(ui.profile);
                              saveProfile(ui.profile);
                              if (ui.game) ui.game.bwBalance = wallet(ui.profile);
                              ui.notice(`Quête réclamée : +${res.bw} BW !`);
                              refresh();
                            }
                          }}
                        >
                          RÉCLAMER
                        </Button>
                      ) : (
                        <Badge tone="neutral">{Math.round((q.progress / Math.max(1, q.objectif)) * 100)}%</Badge>
                      )}
                    </div>
                    <Progress value={q.progress} max={Math.max(1, q.objectif)} label={q.titre} />
                  </div>
                ))}
              </div>
            </GlassCard>
          )}

          {mm && (
            <GlassCard className="bw-phone-mdevs-card" title="Missions Secondaires & Contrats">
              <div className="bw-phone-list">
                {mm.sideMissions.map((m) => {
                  const done = mm.completedSideIds.has(m.id);
                  return (
                    <div key={m.id} className="bw-phone-row-item">
                      <div>
                        <strong>{m.title}</strong>
                        <small>{DISTRICTS[m.district].short} · +{mm.rewardBwOf(m)} BW</small>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        data-phone-side={m.id}
                        onClick={() => {
                          const launched = bw.missions.selectSideMission(m.id);
                          if (launched) {
                            bw.syncMissionBeacon();
                            ui.notice(`Mission lancée : ${launched.title}`);
                            onClose(true);
                          }
                        }}
                      >
                        {done ? 'REJOUER' : 'LANCER'}
                      </Button>
                    </div>
                  );
                })}
                {mm.availableContracts.map((c) => (
                  <div key={c.id} className="bw-phone-row-item">
                    <div>
                      <strong>{c.title}</strong>
                      <small>Contrat · +{mm.rewardBwOf(c)} BW</small>
                    </div>
                    <Button
                      variant="solid"
                      size="sm"
                      data-phone-contract={c.id}
                      onClick={() => {
                        const acc = bw.missions.acceptContract(c.id);
                        if (acc) {
                          bw.syncMissionBeacon();
                          ui.notice(`Contrat accepté : ${acc.title}`);
                          onClose(true);
                        }
                      }}
                    >
                      ACCEPTER
                    </Button>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      );
    }

    if (activeApp === 'chapters') {
      const doneCount = bw?.missions.completedCampaignIds.size ?? 0;
      return (
        <div className="bw-phone-stack">
          <GlassCard
            className="bw-phone-mdevs-card"
            title="Saison 2 · Chapitres Futurs (5–8)"
            description={`Progression actuelle : ${doneCount} / 10 chapitres principaux accomplis.`}
          />
          {FUTURE_CHAPTERS.map((ch) => (
            <GlassPanel key={ch.number} title={`Chapitre ${ch.number} · ${ch.title}`} defaultOpen={true}>
              <div className="bw-phone-card-head" style={{ marginBottom: 6 }}>
                <Badge tone="neutral">{DISTRICTS[ch.district].short}</Badge>
                <Badge tone="accent">{ch.status}</Badge>
              </div>
              <p>{ch.teaser}</p>
              <small className="bw-phone-muted">Prérequis : {ch.prerequisite}</small>
            </GlassPanel>
          ))}
        </div>
      );
    }

    if (activeApp === 'settings') {
      const s = ui.settings;
      return (
        <div className="bw-phone-stack">
          <SegmentedControl
            label="Catégorie de paramètres"
            value={settingsTab}
            onValueChange={(v) => setSettingsTab(v as typeof settingsTab)}
            options={[
              { value: 'audio', label: 'Audio' },
              { value: 'visual', label: 'Visuels' },
              { value: 'controls', label: 'Contrôles' },
            ]}
          />

          <GlassCard className="bw-phone-mdevs-card">
            {settingsTab === 'audio' && (
              <div className="bw-phone-list">
                <RangeSlider
                  label={`Volume principal (${Math.round(s.volume * 100)} %)`}
                  min={0}
                  max={1}
                  step={0.05}
                  value={s.volume}
                  data-pset-num="volume"
                  onChange={(e) => applySettingsPatch({ volume: Number(e.target.value) })}
                />
                <Switch
                  label="Effets sonores d’impact"
                  checked={s.hitmarkerSound !== false}
                  data-pset-bool="hitmarkerSound"
                  onCheckedChange={(v) => applySettingsPatch({ hitmarkerSound: Boolean(v) })}
                />
                <Switch
                  label="Retour haptique (mobile)"
                  checked={s.vibration !== false}
                  data-pset-bool="vibration"
                  onCheckedChange={(v) => applySettingsPatch({ vibration: Boolean(v) })}
                />
              </div>
            )}

            {settingsTab === 'visual' && (
              <div className="bw-phone-list">
                <div className="bw-pset-row">
                  <span>Apparence OWL-OS</span>
                  <Select
                    data-pset-str="phoneTheme"
                    aria-label="Apparence OWL-OS"
                    value={theme}
                    options={[
                      { value: 'light', label: 'Mode Clair (Défaut)' },
                      { value: 'dark', label: 'Mode Sombre' },
                    ]}
                    onChange={(e) => applySettingsPatch({ phoneTheme: e.target.value as 'light' | 'dark' })}
                  />
                </div>
                <Switch
                  label="Chemin permanent vers la Villa"
                  checked={s.showHomeRoute !== false}
                  data-pset-bool="showHomeRoute"
                  onCheckedChange={(v) => applySettingsPatch({ showHomeRoute: Boolean(v) })}
                />
                <div className="bw-pset-row">
                  <span>Qualité graphique</span>
                  <Select
                    data-pset-str="quality"
                    aria-label="Qualité graphique"
                    value={s.quality}
                    options={(['auto', 'performance', 'balanced', 'ultra'] as QualitySetting[]).map((q) => ({
                      value: q,
                      label: q.toUpperCase(),
                    }))}
                    onChange={(e) => applySettingsPatch({ quality: e.target.value as QualitySetting })}
                  />
                </div>
                <div className="bw-pset-row">
                  <span>Résolution de rendu</span>
                  <Select
                    data-pset-str="renderResolution"
                    aria-label="Résolution de rendu"
                    value={s.renderResolution ?? 'auto'}
                    options={(ui.mobile ? (['auto', 'native', '1080p', '1440p'] as const) : (['auto', 'native', '1080p', '1440p', '4k', '8k'] as const)).map((r) => ({
                      value: r,
                      label: r.toUpperCase(),
                    }))}
                    onChange={(e) =>
                      applySettingsPatch({ renderResolution: e.target.value as Settings['renderResolution'] })
                    }
                  />
                </div>
                {!ui.mobile && (
                  <div className="bw-pset-row">
                    <span>Occlusion ambiante (Ultra)</span>
                    <Select
                      data-pset-str="gtaoQuality"
                      aria-label="Occlusion ambiante (Ultra)"
                      value={s.gtaoQuality ?? 'half'}
                      options={[
                        { value: 'half', label: 'Demi-réso (rapide)' },
                        { value: 'full', label: 'Pleine réso' },
                      ]}
                      onChange={(e) =>
                        applySettingsPatch({ gtaoQuality: e.target.value as Settings['gtaoQuality'] })
                      }
                    />
                  </div>
                )}
                <RangeSlider
                  label={`Champ de vision FOV (${s.fov}°)`}
                  min={65}
                  max={110}
                  step={1}
                  value={s.fov}
                  data-pset-num="fov"
                  onChange={(e) => applySettingsPatch({ fov: Number(e.target.value) })}
                />
                <Switch
                  label="Afficher les FPS"
                  checked={Boolean(s.showFPS)}
                  data-pset-bool="showFPS"
                  onCheckedChange={(v) => applySettingsPatch({ showFPS: Boolean(v) })}
                />
                <Switch
                  label="Effets d’écran / Bloom"
                  checked={s.screenEffects !== false}
                  data-pset-bool="screenEffects"
                  onCheckedChange={(v) => applySettingsPatch({ screenEffects: Boolean(v) })}
                />
                <div className="bw-pset-row">
                  <span>Mouvements caméra</span>
                  <Select
                    data-pset-str="motionLevel"
                    aria-label="Mouvements caméra"
                    value={s.motionLevel ?? 'full'}
                    options={[
                      { value: 'full', label: 'Complets' },
                      { value: 'reduced', label: 'Réduits' },
                      { value: 'off', label: 'Désactivés' },
                    ]}
                    onChange={(e) => applySettingsPatch({ motionLevel: e.target.value as Settings['motionLevel'] })}
                  />
                </div>
                <Switch
                  label="Économiseur batterie"
                  checked={Boolean(s.batterySaver)}
                  data-pset-bool="batterySaver"
                  onCheckedChange={(v) => applySettingsPatch({ batterySaver: Boolean(v) })}
                />
              </div>
            )}

            {settingsTab === 'controls' && (
              <div className="bw-phone-list">
                <RangeSlider
                  label={`Sensibilité (${s.sensitivity.toFixed(2)})`}
                  min={0.2}
                  max={3}
                  step={0.05}
                  value={s.sensitivity}
                  data-pset-num="sensitivity"
                  onChange={(e) => applySettingsPatch({ sensitivity: Number(e.target.value) })}
                />
                <RangeSlider
                  label={`Sensibilité visée (${(s.adsSensitivity ?? 1).toFixed(2)})`}
                  min={0.3}
                  max={1.5}
                  step={0.05}
                  value={s.adsSensitivity ?? 1}
                  data-pset-num="adsSensitivity"
                  onChange={(e) => applySettingsPatch({ adsSensitivity: Number(e.target.value) })}
                />
                <Switch
                  label="Inverser axe Y"
                  checked={Boolean(s.invertY)}
                  data-pset-bool="invertY"
                  onCheckedChange={(v) => applySettingsPatch({ invertY: Boolean(v) })}
                />
                <Switch
                  label="Sprint automatique"
                  checked={Boolean(s.autoSprint)}
                  data-pset-bool="autoSprint"
                  onCheckedChange={(v) => applySettingsPatch({ autoSprint: Boolean(v) })}
                />
                <Switch
                  label="Rechargement automatique"
                  checked={s.autoReload !== false}
                  data-pset-bool="autoReload"
                  onCheckedChange={(v) => applySettingsPatch({ autoReload: Boolean(v) })}
                />
                <div className="bw-pset-row">
                  <span>Style de réticule</span>
                  <Select
                    data-pset-str="reticleStyle"
                    aria-label="Style de réticule"
                    value={s.reticleStyle ?? 'dot'}
                    options={[
                      { value: 'dot', label: 'DOT' },
                      { value: 'cross', label: 'CROSS' },
                      { value: 'circle', label: 'CIRCLE' },
                    ]}
                    onChange={(e) => applySettingsPatch({ reticleStyle: e.target.value as Settings['reticleStyle'] })}
                  />
                </div>
              </div>
            )}

            <Separator style={{ margin: '10px 0' }} />
            <small className="bw-phone-muted">Synchronisé en direct avec votre session et votre compte mAI.</small>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'shop') {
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
      const q = shopQuery.trim().toLowerCase();
      const items = SHOP_ITEMS.filter((i) => {
        const matchesTab =
          shopFilter === 'all' ||
          (shopFilter === 'vehicles' && i.kind === 'vehicle') ||
          (shopFilter === 'weapons' && i.kind === 'weapon') ||
          (shopFilter === 'skins' && i.kind === 'skin') ||
          (shopFilter === 'outfits' && i.kind === 'outfit') ||
          (shopFilter === 'boosts' && i.kind === 'boost') ||
          (shopFilter === 'effects' && (i.kind === 'shot' || i.kind === 'kill'));
        if (!matchesTab) return false;
        if (!q) return true;
        return i.name.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q);
      });

      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card">
            <div className="bw-phone-row-item">
              <div>
                <strong>
                  <PhoneIcon name="pass" size={14} /> BlackWorld Pass · {monthLabel}
                </strong>
                <small>
                  {passClaimed.length}/{PASS_TOTAL_TIERS} paliers · {PASS_TIER_COST_BW} BW/étape
                </small>
              </div>
              <Button variant="solid" size="sm" data-phone-app="pass" onClick={() => navigateApp('pass')}>
                OUVRIR
              </Button>
            </div>
          </GlassCard>

          <SearchInput
            value={shopQuery}
            onValueChange={setShopQuery}
            placeholder="Rechercher un article, véhicule ou arme..."
            label="Rechercher dans la boutique"
          />

          <div className="bw-inline-tabs">
            {(
              [
                ['all', 'Tout'],
                ['vehicles', 'Véhicules'],
                ['weapons', 'Armes'],
                ['outfits', 'Tenues'],
                ['skins', 'Skins'],
                ['boosts', 'Boosts'],
                ['effects', 'Effets'],
              ] as const
            ).map(([id, lbl]) => (
              <Button
                key={id}
                size="sm"
                variant={shopFilter === id ? 'solid' : 'outline'}
                data-phone-sfilter={id}
                className={shopFilter === id ? 'active' : ''}
                onClick={() => setShopFilter(id)}
              >
                {lbl}
              </Button>
            ))}
          </div>

          {(shopFilter === 'all' || shopFilter === 'vehicles') && <GarageSection ui={ui} onRefresh={refresh} />}

          {(shopFilter === 'all' || shopFilter === 'vehicles') && (
            <GlassCard className="bw-phone-mdevs-card">
              <div className="bw-phone-row-item">
                <div>
                  <strong>{starter.name}</strong>
                  <small>{starter.subtitle}</small>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={personalId === starter.id}
                  data-phone-personal={starter.id}
                  onClick={() => {
                    if (setPersonalVehicleChoice(ui.profile, starter.id)) {
                      bw?.syncGarageFromProfile(ui.profile);
                      saveProfile(ui.profile);
                      ui.notice('Véhicule personnel sélectionné !');
                      refresh();
                    }
                  }}
                >
                  {personalId === starter.id ? 'ACTIF' : 'CHOISIR'}
                </Button>
              </div>
              <VehiclePreview modelId={starter.id} colorHexOverride={resolveVehicleColorHex(ui.profile, starter.id)} />
            </GlassCard>
          )}

          {items.map((item) => {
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

            const handleAction = () => {
              if (owned) {
                ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
                if (equipItem(ui.profile, item.id)) {
                  equipLoadoutWeapon(ui.profile, ui.profile.weapon);
                  ui.config.weapon = ui.profile.weapon;
                  bw?.syncGarageFromProfile(ui.profile);
                  saveProfile(ui.profile);
                  ui.game?.syncEquipment(ui.profile);
                  ui.notice('Équipement appliqué !');
                  refresh();
                }
                return;
              }
              const computedPrice = shopPriceFor(item.id, ui.profile.blackworld?.difficulty);
              const res = purchase(ui.profile, item.id, computedPrice);
              if (res.ok) {
                ui.profile.career = normalizeCareer(ui.profile.career, ui.profile.collection, ui.profile.weapon);
                if (res.boostTarget) {
                  applyShopBoostEffect(ui, res.boostTarget);
                } else {
                  equipItem(ui.profile, item.id);
                  equipLoadoutWeapon(ui.profile, ui.profile.weapon);
                  ui.config.weapon = ui.profile.weapon;
                }
                bw?.recordBankEntry(`Achat · ${item.name}`, -(computedPrice ?? item.price), ui.profile);
                bw?.syncGarageFromProfile(ui.profile);
                evaluateAchievements(ui.profile);
                saveProfile(ui.profile);
                if (ui.game) {
                  ui.game.bwBalance = wallet(ui.profile);
                  ui.game.syncEquipment(ui.profile);
                }
              }
              ui.notice(res.message);
              refresh();
            };

            return (
              <GlassCard key={item.id} className="bw-phone-mdevs-card">
                <div className="bw-phone-row-item">
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.subtitle}</small>
                  </div>
                  <Button
                    size="sm"
                    variant={owned ? 'outline' : 'solid'}
                    data-phone-equip={owned ? item.id : undefined}
                    data-phone-buy={!owned ? item.id : undefined}
                    disabled={(owned && active) || (!owned && credits < price)}
                    onClick={handleAction}
                  >
                    {owned ? (active ? 'ÉQUIPÉ' : 'ÉQUIPER') : `${price} BW`}
                  </Button>
                </div>
                {item.kind === 'vehicle' ? (
                  <VehiclePreview
                    modelId={item.target}
                    colorHexOverride={resolveVehicleColorHex(ui.profile, item.target)}
                  />
                ) : (
                  <small className="bw-phone-muted">{item.description}</small>
                )}
              </GlassCard>
            );
          })}
        </div>
      );
    }

    if (activeApp === 'bank') {
      const xpBw = Math.floor((ui.profile.xp || 0) / XP_PER_BW);
      const bonusBw = ui.profile.bwBonus ?? 0;
      const history = bw?.bankHistory ?? ui.profile.blackworld?.bankHistory ?? [];
      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card" title={`BANQUE CENTRALE BLACKOWL · ${ui.settings.callsign}`}>
            <div className="bw-bank-balance">
              {credits.toLocaleString('fr-FR')} <em>BW</em>
            </div>
            <div className="bw-phone-summary-pills">
              <Badge>Dotation : <b>{STARTING_BW} BW</b></Badge>
              <Badge>Expérience (1/{XP_PER_BW} XP) : <b>+{xpBw} BW</b></Badge>
              <Badge tone="success">Missions &amp; Pass : <b>+{bonusBw} BW</b></Badge>
            </div>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title="Relevé des opérations récentes">
            {history.length > 0 ? (
              <div className="bw-phone-list">
                {history.slice(0, 15).map((h, i) => (
                  <div key={`${h.at}-${i}`} className="bw-phone-row-item">
                    <div>
                      <strong>{h.label}</strong>
                      <small>
                        {new Date(h.at || Date.now()).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </small>
                    </div>
                    <Badge tone={h.delta >= 0 ? 'success' : 'danger'}>
                      {h.delta >= 0 ? `+${h.delta}` : h.delta} BW
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="bw-phone-muted">
                Aucune transaction enregistrée pour cette session. Achetez un objet ou débloquez une étape du BlackWorld Pass.
              </p>
            )}
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'guides') {
      const entries =
        guideTab === 'house'
          ? [
              {
                title: 'Villa 2 Étages (Quartier Owl)',
                text: 'RDC : Salon (TV & Radio Hi-Fi), Cuisine équipée, Arsenal sécurisé, Hall & Alarme, Garage 2 places. 1er étage : Bureau (PC & Coffre-fort), Chambre, Sport, Salle de bain et Dressing.',
              },
              {
                title: 'Itinéraire permanent sur la carte',
                text: 'Votre Villa est localisée en permanence sur la minimap et la carte [M] avec un itinéraire routier dédié.',
              },
              {
                title: 'Garage 2 Places & Boîte aux lettres',
                text: 'Assignez jusqu’à 2 véhicules (voitures, scooters et motos) dans votre garage, réparez-les et relevez vos courriers.',
              },
            ]
          : guideTab === 'blackworld'
            ? BLACKWORLD_GUIDE_STEPS.map((s) => ({ title: s.title, text: `${s.text} — Astuce : ${s.tip}` }))
            : BLACKLINE_GUIDE_STEPS.map((s) => ({ title: s.title, text: `${s.text} — Astuce : ${s.tip}` }));

      return (
        <div className="bw-phone-stack">
          <SegmentedControl
            label="Guide sélectionné"
            value={guideTab}
            onValueChange={(v) => setGuideTab(v as typeof guideTab)}
            options={[
              { value: 'house', label: 'Ma Villa' },
              { value: 'blackworld', label: 'BlackWorld' },
              { value: 'blackline', label: 'Combat' },
            ]}
          />
          {entries.map((e) => (
            <GlassCard key={e.title} className="bw-phone-mdevs-card" title={e.title}>
              <p>{e.text}</p>
            </GlassCard>
          ))}
        </div>
      );
    }

    if (activeApp === 'difficulty') {
      const cur = ui.game?.bwDifficulty ?? ui.profile.blackworld?.difficulty ?? 'normal';
      const prof = BLACKWORLD_DIFFICULTY_PROFILES[cur];
      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card" title="Niveau de Difficulté BlackWorld">
            <SegmentedControl
              label="Difficulté BlackWorld"
              value={cur}
              onValueChange={(val) => {
                applyBlackWorldDifficulty(ui, val as (typeof BLACKWORLD_DIFFICULTIES)[number]);
                refresh();
              }}
              options={BLACKWORLD_DIFFICULTIES.map((id) => ({
                value: id,
                label: BLACKWORLD_DIFFICULTY_PROFILES[id].label.toUpperCase(),
              }))}
            />
            <p className="bw-phone-muted" style={{ marginTop: 8 }}>{prof.description}</p>
          </GlassCard>

          <GlassCard className="bw-phone-mdevs-card" title={`Impact actif (${prof.label})`}>
            <div className="bw-phone-list">
              <div className="bw-phone-row-item">
                <span>Prix en boutique</span>
                <b>×{prof.shopPriceMult.toFixed(2)}</b>
              </div>
              <div className="bw-phone-row-item">
                <span>Récompenses BW &amp; XP</span>
                <b>×{prof.rewardMult.toFixed(2)}</b>
              </div>
              <div className="bw-phone-row-item">
                <span>Résistance véhicules</span>
                <b>×{prof.vehicleHealthMult.toFixed(2)}</b>
              </div>
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'house') {
      const doorOpen = bw?.garageDoorOpen ?? true;
      const securityOn = bw?.houseSecurityArmed ?? false;
      const stereoOn = bw?.houseStereoOn ?? false;
      const personal = personalVehicleById(bw?.personalVehicle ?? DEFAULT_PERSONAL_VEHICLE);
      const lights = (bw?.houseLights ?? {}) as Partial<Record<HouseRoomId, boolean>>;
      return (
        <div className="bw-phone-stack">
          <GlassCard className="bw-phone-mdevs-card" title={`${PLAYER_HOUSE_NAME} · Domotique & Services`}>
            <div className="bw-phone-btn-row">
              <Button
                id="phone-deliver-car"
                variant="solid"
                size="sm"
                onClick={() => {
                  const id = (bw?.personalVehicle ?? ui.profile.blackworld?.personalVehicle ?? DEFAULT_PERSONAL_VEHICLE) as PersonalVehicleModelId;
                  if (bw?.vehicles.deliverPersonalToDriveway(id, bw.vehicleColors)) {
                    ui.notice(`${personalVehicleById(id).name} livré(e) devant votre allée !`);
                  }
                }}
              >
                <PhoneIcon name="car" size={14} /> Livrer {personal.name}
              </Button>
              <Button
                id="phone-garage-door"
                variant="outline"
                size="sm"
                onClick={() => {
                  const open = bw?.toggleGarageDoor();
                  ui.notice(open ? 'Porte du garage ouverte.' : 'Porte du garage fermée.');
                  refresh();
                }}
              >
                {doorOpen ? 'Fermer porte garage' : 'Ouvrir porte garage'}
              </Button>
              <Button id="phone-tp-home" variant="outline" size="sm" onClick={() => triggerHomeTp('entree')}>
                Rentrer à la Villa
              </Button>
              <Button
                id="phone-reset-props"
                variant="outline"
                size="sm"
                onClick={() => {
                  bw?.resetHouseProps();
                  ui.notice('Villa rangée : vaisselle, objets et vitres réparés !');
                  refresh();
                }}
              >
                Ranger / Réparer la Villa
              </Button>
            </div>
            <div className="bw-phone-btn-row" style={{ marginTop: 8 }}>
              <Button
                id="phone-house-security"
                variant={securityOn ? 'solid' : 'outline'}
                size="sm"
                onClick={() => {
                  const armed = bw?.toggleHouseSecurity();
                  ui.notice(armed ? 'Alarme & sécurité de la Villa activées.' : 'Sécurité de la Villa désactivée.');
                  refresh();
                }}
              >
                <PhoneIcon name="shield" size={14} /> Sécurité : {securityOn ? 'ARMÉE' : 'OFF'}
              </Button>
              <Button
                id="phone-house-stereo"
                variant={stereoOn ? 'solid' : 'outline'}
                size="sm"
                onClick={() => {
                  const on = bw?.toggleHouseStereo();
                  ui.notice(on ? 'Radio Hi-Fi du salon allumée.' : 'Radio Hi-Fi coupée.');
                  refresh();
                }}
              >
                <PhoneIcon name="radio" size={14} /> Hi-Fi : {stereoOn ? 'ON' : 'OFF'}
              </Button>
              <Button
                id="phone-house-safe"
                variant="outline"
                size="sm"
                onClick={() => {
                  const res = bw?.claimDailyHouseSafe(ui.profile);
                  if (res) {
                    if (res.ok) {
                      saveProfile(ui.profile);
                      if (ui.game) ui.game.bwBalance = wallet(ui.profile);
                    }
                    ui.notice(res.message);
                    refresh();
                  }
                }}
              >
                <PhoneIcon name="gift" size={14} /> Coffre-fort
              </Button>
              <Button
                id="phone-house-service"
                variant="outline"
                size="sm"
                onClick={() => {
                  bw?.serviceGarageVehicles(ui.profile);
                  saveProfile(ui.profile);
                  ui.notice('Atelier Villa : véhicules réparés et carrosserie renforcée (+15 % · 15 min).');
                  refresh();
                }}
              >
                <PhoneIcon name="wrench" size={14} /> Entretien garage
              </Button>
            </div>
          </GlassCard>

          <GarageSection ui={ui} onRefresh={refresh} />

          <GlassCard className="bw-phone-mdevs-card" title={`Éclairage des pièces (${HOUSE_ROOMS.length})`}>
            <div className="bw-phone-lights-grid">
              {HOUSE_ROOMS.map((r) => {
                const on = lights[r.id] !== false;
                return (
                  <Button
                    key={r.id}
                    variant={on ? 'solid' : 'outline'}
                    size="sm"
                    className={`bw-light-btn ${on ? 'on' : ''}`}
                    data-phone-light={r.id}
                    onClick={() => {
                      bw?.toggleRoomLight(r.id);
                      refresh();
                    }}
                  >
                    <span>{r.label}</span> <b>{on ? 'ON' : 'OFF'}</b>
                  </Button>
                );
              })}
            </div>
          </GlassCard>
        </div>
      );
    }

    if (activeApp === 'messages') {
      const claimed = bw?.mailboxClaimed ?? new Set<string>();
      const unread = PLAYER_MAILBOX_ENTRIES.filter((m) => !claimed.has(m.id)).length;
      return (
        <div className="bw-phone-stack">
          {unread > 0 && (
            <GlassCard className="bw-phone-mdevs-card">
              <div className="bw-phone-row-item">
                <div>
                  <strong>
                    <PhoneIcon name="mail" size={14} /> {unread} colis en boîte aux lettres
                  </strong>
                  <small>Réclamez vos courriers directement ou devant l’allée.</small>
                </div>
                <Button
                  id="phone-claim-mail"
                  variant="solid"
                  size="sm"
                  onClick={() => {
                    const res = bw?.claimAllMailbox();
                    if (res && res.claimedCount > 0) {
                      saveProfile(ui.profile);
                      ui.notice(`${res.claimedCount} courrier(s) réclamé(s) : +${res.bwTotal} BW !`);
                    }
                    refresh();
                  }}
                >
                  TOUT RELEVER
                </Button>
              </div>
            </GlassCard>
          )}
          {PLAYER_MAILBOX_ENTRIES.map((m) => {
            const isClaimed = claimed.has(m.id);
            return (
              <GlassCard
                key={m.id}
                className="bw-phone-mdevs-card"
                title={m.subject}
                description={`${m.sender} · ${m.dateLabel}`}
              >
                <p>{m.body}</p>
                <Badge tone={isClaimed ? 'success' : 'accent'}>
                  {isClaimed ? 'COLIS REÇU ✓' : `COLIS DISPONIBLE : +${m.rewardBw} BW · +${m.rewardXp} XP`}
                </Badge>
              </GlassCard>
            );
          })}
        </div>
      );
    }

    const pct = Math.round(realTimeDayFactor(now) * 100);
    const sun = solarTimes(now);
    return (
      <div className="bw-phone-stack">
        <GlassCard className="bw-phone-mdevs-card bw-phone-clock-full">
          <span className="tiny-overline">
            <PhoneIcon name="clock" size={12} /> HORLOGE MONDIALE EN DIRECT
          </span>
          <strong id="bw-phone-big-clock">{clk.time}</strong>
          <span id="bw-phone-big-date">{clk.dateLabel}</span>
          <small>
            Luminosité actuelle à Blackowl : <b>{pct} % ({phase})</b>
          </small>
        </GlassCard>
        <GlassCard className="bw-phone-mdevs-card" title="Soleil aujourd’hui">
          <p>
            Aube {formatHours(sun.dawn)} · Lever {formatHours(sun.sunrise)} · Coucher {formatHours(sun.sunset)} · Nuit{' '}
            {formatHours(sun.dusk)}
          </p>
          <small>Le cycle jour / nuit suit votre heure locale et la saison.</small>
        </GlassCard>
      </div>
    );
  };

  return (
    <ThemeProvider
      theme={theme}
      variant="liquid-glass"
      glass
      accent="#09090b"
      className="bw-phone-shell"
      data-phone-theme={theme}
      role="dialog"
      aria-label="Smartphone personnel BlackWorld"
    >
      <div className="bw-phone-notch">
        <span className="bw-phone-speaker" />
        <span className="bw-phone-cam" />
      </div>

      <header className="bw-phone-statusbar">
        <div className="bw-phone-sb-left">
          <span id="bw-phone-sb-time">{clk.time}</span>
          <span id="bw-phone-sb-date">{clk.shortDate}</span>
        </div>
        <div className="bw-phone-sb-right">
          <span className="bw-phone-phase-pill">{phase}</span>
          <span className="bw-phone-sb-icon">
            <PhoneIcon name="signal" size={13} /> 5G
          </span>
          <span className="bw-phone-bat">
            <PhoneIcon name="battery" size={14} /> 94%
          </span>
        </div>
      </header>

      <div className="bw-phone-topbar">
        <div className="bw-phone-topbar-left">
          {activeApp !== 'home' ? (
            <Button
              id="bw-phone-back"
              variant="outline"
              size="sm"
              className="bw-phone-icon-btn bw-phone-back"
              aria-label="Retour à l'accueil"
              onClick={() => navigateApp('home')}
            >
              <PhoneIcon name="chevronLeft" size={16} />
              <span>Accueil</span>
            </Button>
          ) : (
            <span className="bw-phone-brand">OWL-16 · {ui.settings.callsign}</span>
          )}
        </div>
        <div className="bw-phone-topbar-center">
          <strong>{headerTitle}</strong>
          <small className="bw-phone-topbar-meta">
            Niv. {rank.level} · <b>{credits.toLocaleString('fr-FR')} BW</b>
          </small>
        </div>
        <div className="bw-phone-topbar-actions">
          <IconButton
            id="bw-phone-theme-toggle"
            className="bw-phone-icon-btn"
            label={theme === 'light' ? 'Passer en mode sombre' : 'Passer en mode clair'}
            title={theme === 'light' ? 'Passer en mode sombre' : 'Passer en mode clair'}
            onClick={() => {
              applySettingsPatch({ phoneTheme: theme === 'light' ? 'dark' : 'light' });
              ui.game?.audio.ui();
            }}
          >
            <PhoneIcon name={theme === 'light' ? 'moon' : 'sun'} size={16} />
          </IconButton>
          <IconButton
            id="bw-phone-close"
            className="bw-phone-icon-btn bw-phone-close-btn"
            label="Fermer le téléphone"
            title="Fermer [T / Échap]"
            onClick={() => onClose(true)}
          >
            ✕
          </IconButton>
        </div>
      </div>

      <main className="bw-phone-body" ref={bodyRef}>
        {renderAppContent()}
      </main>
    </ThemeProvider>
  );
}

function MountedPhoneRoot(props: Omit<MountPhoneAppOptions, 'onAppChange'> & { externalApp?: PhoneAppId }) {
  const [app, setApp] = useState<PhoneAppId>(props.initialApp);
  useEffect(() => {
    if (props.externalApp) setApp(props.externalApp);
  }, [props.externalApp]);

  return (
    <PhoneAppShell
      ui={props.ui}
      apps={props.apps}
      outfitLabels={props.outfitLabels}
      activeApp={app}
      setActiveApp={setApp}
      questCatalog={props.questCatalog}
      initialShopFilter={props.initialShopFilter}
      onClose={props.onClose}
    />
  );
}

/** Monte l'interface OWL-OS propulsée par `@mdevs/ui` et React dans `#bw-phone-layer`. */
export function mountPhoneApp(layer: HTMLElement, options: MountPhoneAppOptions): PhoneAppHandle {
  const root: Root = createRoot(layer);
  const renderWithApp = (forcedApp?: PhoneAppId) => {
    root.render(
      <MountedPhoneRoot
        ui={options.ui}
        apps={options.apps}
        outfitLabels={options.outfitLabels}
        initialApp={options.initialApp}
        initialShopFilter={options.initialShopFilter}
        questCatalog={options.questCatalog}
        onClose={options.onClose}
        externalApp={forcedApp}
      />
    );
  };
  renderWithApp(options.initialApp);
  return {
    setApp(app: PhoneAppId) {
      renderWithApp(app);
    },
    unmount() {
      root.unmount();
    },
  };
}
