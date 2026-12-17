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

export function renderPhoneSocialTab(ctx: PhoneRenderCtx): React.ReactNode {
  const {
    ui, bw, apps, outfitLabels, activeApp, navigateApp, onClose, refresh,
    credits, rank, clk, phase, theme, now, monthKey, monthLabel,
    passClaimed, activeBoosts, applySettingsPatch, triggerHomeTp,
    shopFilter, setShopFilter, shopQuery, setShopQuery,
    homeQuery, setHomeQuery, settingsTab, setSettingsTab,
    guideTab, setGuideTab, claimingTier, setClaimingTier, questCatalog,
  } = ctx;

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
}
