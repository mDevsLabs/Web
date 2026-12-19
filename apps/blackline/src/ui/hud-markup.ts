import type { Settings } from '../types.ts';
import { icon } from './icons.ts';
const escape=(v:string)=>v.replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]!));
export function hudMarkup(settings:Settings,mobile:boolean,touchMarkup:string,isBlackWorld=false){
  const avatarBadge=settings.avatarUrl?`<img src="${escape(settings.avatarUrl)}" alt="" class="hud-avatar-img" decoding="async" referrerpolicy="no-referrer" />`:`<span class="hud-avatar-initial">${escape((settings.callsign||'O').trim().charAt(0).toUpperCase()||'O')}</span>`;
  return `<div id="hud" class="hud ${isBlackWorld?'bw-active':'classic-active'}">
    <div class="hud-vignette" id="damage-vignette"></div>
    <div class="flash-overlay" id="flash-overlay"></div>
    <div class="hud-top">
      <div class="mini-panel" id="mini-panel" title="Cliquez ou appuyez sur M pour la carte complète de Blackowl">
        <div class="mini-top"><span id="hud-location">BLACKOWL</span><span id="hud-bw-wallet">TACTICAL / LIVE</span></div>
        <canvas id="minimap" width="280" height="230" aria-label="Mini-carte tactique"></canvas>
        <div class="mini-bottom"><span id="hud-mode">BLACKWORLD</span><span id="hud-coordinates">00 / 00</span></div>
      </div>
      <div class="match-header">
        <div class="score-ribbon" id="score-ribbon">
          <div class="team-score ally"><span id="score-ally-label">BLACKLINE</span><b id="score-ally">00</b></div>
          <div class="match-clock"><span id="hud-timer">05:00</span><small id="hud-target">40 ÉLIMINATIONS</small></div>
          <div class="team-score enemy"><b id="score-enemy">00</b><span id="score-enemy-label">HOSTILES</span></div>
        </div>
        <div id="bw-district-bar" class="bw-district-bar" aria-live="polite">
          <strong id="bw-district-name">QUARTIER OWL</strong>
          <span id="bw-building-name">EXTÉRIEUR · BLACKOWL</span>
          <div class="bw-bar-pills">
            <em id="bw-rep-badge">RÉP. +20</em>
            <em id="bw-alert-badge" class="bw-meta-pill">CALME</em>
            <em id="bw-time-badge" class="bw-meta-pill">JOUR</em>
            <em id="bw-gps-badge" class="bw-meta-pill"></em>
          </div>
        </div>
        <div id="hud-objectives" class="hud-objectives"></div>
        <div id="classic-ops-hud" class="classic-ops-hud">
          <div id="classic-orders-bar" class="classic-orders-bar"></div>
          <div id="classic-streak-bar" class="classic-streak-bar"></div>
        </div>
        <div class="compass"><div id="compass-letters">N <i>·</i> NE <i>·</i> E <i>·</i> SE <i>·</i> S <i>·</i> SO <i>·</i> O <i>·</i> NO <i>·</i> N</div><b>▼</b><span id="compass-number">000</span></div>
      </div>
      <div class="hud-right-top">
        <div id="bw-personal-score" class="bw-personal-score" aria-label="Score personnel">
          <span class="bw-score-label">SCORE</span>
          <strong id="bw-score-points">0 PTS</strong>
          <small id="bw-score-kills">0 ÉLIM.</small>
        </div>
        <span id="hud-fps"></span>
        <div id="bw-mission-card" class="bw-mission-card" aria-live="polite"></div>
        <div id="bw-air-target" class="bw-air-target" aria-live="polite"></div>
        <div id="bw-event-card" class="bw-event-card" aria-live="polite"></div>
        <div id="kill-feed" class="kill-feed"></div>
      </div>
    </div>
    <div id="scope-overlay" class="scope-overlay"><i></i><b></b><em class="scope-center"></em><svg id="scope-reticle" class="scope-reticle" viewBox="0 0 200 200" aria-hidden="true"></svg></div>
    <div id="smoke-veil" class="smoke-veil" aria-hidden="true"></div>
    <div id="bw-dialogue-box" class="bw-dialogue-box" role="dialog" aria-label="Discussion citoyenne"></div>
    <div id="bw-tram-console" class="bw-tram-console" hidden aria-live="polite" aria-label="Pupitre de conduite Tramway Ligne T1"></div>
    <div id="bw-bus-console" class="bw-tram-console bw-bus-console" hidden aria-live="polite" aria-label="Pupitre de conduite Bus Urbain"></div>
    <div id="bw-truck-console" class="bw-tram-console bw-truck-console" hidden aria-live="polite" aria-label="Pupitre de conduite Camion de Livraison"></div>
    <div id="bw-parcel-hud" class="bw-parcel-hud" hidden aria-live="polite"></div>
    <div id="traversal-hint" class="traversal-hint" role="status"></div>
    <div id="grenade-warning" class="grenade-warning">${icon('bolt')} GRENADE PROCHE</div>
    <div id="crosshair" class="crosshair"><i></i><i></i><i></i><i></i><b></b></div>
    <div id="hitmarker" class="hitmarker">${icon('close')}</div>
    <div id="aim-reticle" class="aim-reticle"><i></i></div>
    <div id="objective-progress" class="objective-progress"></div>
    <div id="combat-toast" class="combat-toast"></div>
    <div id="banner" class="combat-banner" role="status"></div>
    <div class="hud-bottom">
      <div class="player-vitals">
        <span class="hud-callsign">${avatarBadge} ${escape(settings.callsign)}</span>
        <div class="health-row"><b id="health-value">100</b><span>HP</span><div class="health-track"><i id="health-fill"></i></div></div>
        <div class="armor-row" id="armor-row"><b id="armor-value">0</b><span>ARM</span><div class="armor-track"><i id="armor-fill"></i></div></div>
        <div class="stamina-head"><span id="stamina-label">ENDURANCE</span><em id="sprint-badge" class="sprint-badge">MAJ</em></div>
        <div class="stamina-track"><i id="stamina-fill"></i></div>
        <div class="vehicle-panel" id="vehicle-panel" hidden><div class="vehicle-head"><span id="vehicle-label">VÉHICULE</span><span class="vehicle-speed"><b id="vehicle-speed">0</b> KM/H</span></div><div class="vehicle-track"><i id="vehicle-fill"></i></div><span id="vehicle-state" class="vehicle-state"></span></div>
        <div class="vital-meta"><span id="hud-kills">0 ÉLIM.</span><span id="hud-streak"></span><span id="posture-badge" class="posture-badge">DEBOUT</span><span><kbd>ÉCHAP</kbd> PAUSE</span></div>
      </div>
      <div class="movement-hint" id="movement-hint"><span><kbd>ZQSD</kbd> BOUGER</span><span id="hint-jump"><kbd>ESPACE</kbd> SAUTER</span><span id="hint-crouch"><kbd>C / CTRL</kbd> ACCROUPIR</span><span><kbd>MAJ</kbd> SPRINT</span><span><kbd>E</kbd> INTERAGIR</span><span><kbd>T</kbd> TÉLÉPHONE</span><span id="hint-missions" style="cursor:pointer"><kbd>J</kbd> MISSIONS</span><span id="hint-map" style="cursor:pointer"><kbd>M</kbd> CARTE</span><span><kbd>X</kbd> TIR</span><span id="elevation-label">SOL</span></div>
      <div class="weapon-hud">
        <div class="weapon-head-row"><span id="hud-weapon">M4 SENTINEL</span><em id="fire-mode-badge" class="fire-mode-badge">AUTO</em></div>
        <div class="ammo-row"><b id="ammo-current">30</b><span>/ <i id="ammo-reserve">180</i></span>${icon('gun')}</div>
        <div class="ammo-track"><i id="ammo-fill"></i></div>
        <div class="weapon-meta"><span id="reload-label"><kbd>R</kbd> RECHARGER</span><span>${icon('bolt')} <b id="grenades-value">2</b> <kbd>G</kbd> <em id="tactical-counts"></em></span></div>
      </div>
    </div>
    <div id="scoreboard" class="scoreboard" tabindex="-1"></div>
  </div>${mobile?touchMarkup:''}<div id="notice" class="notice" role="status"></div>`;
}
