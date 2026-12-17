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

export function renderPhoneCombatTab(ctx: PhoneRenderCtx): React.ReactNode {
  const {
    ui, bw, apps, outfitLabels, activeApp, navigateApp, onClose, refresh,
    credits, rank, clk, phase, theme, now, monthKey, monthLabel,
    passClaimed, activeBoosts, applySettingsPatch, triggerHomeTp,
    shopFilter, setShopFilter, shopQuery, setShopQuery,
    homeQuery, setHomeQuery, settingsTab, setSettingsTab,
    guideTab, setGuideTab, claimingTier, setClaimingTier, questCatalog,
  } = ctx;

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

  return null;
}
