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

import { GarageSection, PhoneIcon, VehiclePreview, applyShopBoostEffect, type PhoneRenderCtx } from "./phone-types.tsx";

export function renderPhoneWorldTab(ctx: PhoneRenderCtx): React.ReactNode {
  const {
    ui, bw, apps, outfitLabels, activeApp, navigateApp, onClose, refresh,
    credits, rank, clk, phase, theme, now, monthKey, monthLabel,
    passClaimed, activeBoosts, applySettingsPatch, triggerHomeTp,
    shopFilter, setShopFilter, shopQuery, setShopQuery,
    homeQuery, setHomeQuery, settingsTab, setSettingsTab,
    guideTab, setGuideTab, claimingTier, setClaimingTier, questCatalog,
  } = ctx;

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

  return null;
}
