import "../styles/phone.css";
import { Button, IconButton, ThemeProvider } from "@mdevs/ui/primitives";
import { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { wallet } from "../../lib/game/shop-catalog.js";
import { claimedTiersForMonth, currentPassMonthKey, formatPassMonthLabel, getActiveBoosts } from "../blackworld/blackworld-pass.ts";
import type { HomeTeleportTarget } from "../blackworld/player-house-layout.ts";
import { formatRealWorldClock, worldPhaseLabel } from "../blackworld/world-time.ts";
import type { loadQuestCatalog } from "../quests/quest-catalog.ts";
import { normalizeSettings, saveSettings } from "../storage.ts";
import { rankFor, type Settings } from "../types.ts";
import type { UI } from "../ui.ts";
import { renderPhoneCombatTab } from "./phone/phone-tabs-combat.tsx";
import { renderPhoneSocialTab } from "./phone/phone-tabs-social.tsx";
import { renderPhoneWorldTab } from "./phone/phone-tabs-world.tsx";
import {
  type MountPhoneAppOptions,
  type PhoneAppDef,
  type PhoneAppHandle,
  type PhoneAppId,
  type PhoneRenderCtx,
  PhoneIcon,
  emitHostSettingsUpdate,
} from "./phone/phone-types.tsx";
export type { MountPhoneAppOptions, PhoneAppDef, PhoneAppHandle, PhoneAppId };

/** BL-68 : horloge isolée dans un composant feuille pour ne plus re-rendre tout le téléphone chaque seconde. */
function PhoneClock() {
  const [tickNow, setTickNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setTickNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const clk = formatRealWorldClock(tickNow);
  const phase = worldPhaseLabel(tickNow);
  return (
    <>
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
    </>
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
  const [now] = useState(() => new Date());
  const [claimingTier, setClaimingTier] = useState<number | null>(null);
  const [, setVersion] = useState(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const refresh = () => setVersion((v) => v + 1);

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
    // BL-06 : `saveSettings` émet déjà `blackline:settings-updated` (point unique).
    saveSettings(ui.settings);
    ui.game?.applySettings(ui.settings);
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
    const ctx: PhoneRenderCtx = {
      ui, bw, apps, outfitLabels, activeApp, navigateApp, onClose, refresh,
      credits, rank, clk, phase, theme, now, monthKey, monthLabel,
      passClaimed, activeBoosts, applySettingsPatch, triggerHomeTp,
      shopFilter, setShopFilter, shopQuery, setShopQuery,
      homeQuery, setHomeQuery, settingsTab, setSettingsTab,
      guideTab, setGuideTab, claimingTier, setClaimingTier, questCatalog,
    };
    return renderPhoneWorldTab(ctx) ?? renderPhoneCombatTab(ctx) ?? renderPhoneSocialTab(ctx);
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
        <PhoneClock />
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
