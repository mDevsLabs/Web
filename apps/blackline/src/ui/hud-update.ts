import {ARENAS} from '../maps/catalog.ts';
import { magnification } from '../aim-optics.ts';
import { reloadPose,reloadProgress } from '../combat-motion.ts';
import type { HUDData } from '../game/contracts.ts';
import { formatPerfSummary } from '../game/perf-telemetry.ts';
import { clamp,distance,visible } from '../math.ts';
import { hardpointMarkup,squadMarkup } from '../tactical-hud.ts';
import { setRootProperty } from '../root.ts';
import { weaponById } from '../types.ts';
import type { UI } from '../ui.ts';
import { escape,timeFormat } from './format.ts';
import { scopeClassFor,scopeOpticSize,scopeReticleSvg } from './scope-reticles.ts';

function visibleForRadar(a:HUDData['actors'][number],p:HUDData['player'],d:HUDData){return visible({x:p.x,y:p.y+1.6,z:p.z},{x:a.x,y:a.y+1.6,z:a.z},d.map.props);}

export function hud(this:UI,data:HUDData):void{
  if(!this.hudRefs['hud'])return;
  const isBW=!!data.blackworld;
  const hasDialogue=isBW&&!!data.blackworld?.dialogue&&data.state==='playing';
  this.hudRefs['hud'].classList.toggle('bw-active',isBW);
  this.hudRefs['hud'].classList.toggle('classic-active',!isBW);
  this.hudRefs['hud'].classList.toggle('bw-dialogue-open',hasDialogue);
  const bwMissionsBtn=this.app.querySelector<HTMLButtonElement>('[data-touch="bw-missions"]');
  if(bwMissionsBtn)bwMissionsBtn.hidden=!isBW;
  const bwPhoneBtn=this.app.querySelector<HTMLButtonElement>('[data-touch="bw-phone"]');
  if(bwPhoneBtn)bwPhoneBtn.hidden=!isBW;
  const bwMapBtn=this.app.querySelector<HTMLButtonElement>('[data-touch="bw-map"]');
  if(bwMapBtn)bwMapBtn.hidden=!isBW;
  const scoreBtn=this.app.querySelector<HTMLButtonElement>('[data-touch="score"]');
  if(scoreBtn)scoreBtn.hidden=isBW;
  this.hudRefs['hud'].classList.toggle('seated-active',!!data.blackworld?.seated&&data.state==='playing');
  this.app.querySelector('.touch-interact')?.classList.toggle('available',data.state==='playing'&&!!data.traversalHint&&!hasDialogue);
  this.touchControls?.reflect(data.weaponId,data.aiming,data.player.crouch,Math.hypot(data.player.vx,data.player.vz)>5,data.scoreboard);
  const r=this.hudRefs,set=(id:string,value:string)=>{if(r[id]&&r[id].textContent!==value)r[id].textContent=value;};
  const html=(id:string,value:string)=>{const e=r[id];if(e&&e.dataset.fragment!==value){e.dataset.fragment=value;e.innerHTML=value;}};

  set('health-value',Math.ceil(data.hp).toString());
  r['health-fill'].style.width=data.hp+'%';
  r['health-fill'].style.background=data.hp<30?'#f08b72':'var(--lime)';
  const armorVal=Math.ceil(data.armor??0);
  r['armor-row']?.classList.toggle('visible',armorVal>0);
  if(r['armor-fill'])r['armor-fill'].style.width=Math.min(100,armorVal)+'%';
  set('armor-value',armorVal.toString());
  r['stamina-fill'].style.width=data.stamina+'%';
  r['stamina-fill'].classList.toggle('sprinting',!!data.sprinting);
  r['stamina-fill'].classList.toggle('exhausted',!!data.sprintExhausted);
  set('stamina-label',data.sprinting?'SPRINT ⚡':data.sprintExhausted?'ESSOUFFLÉ':'ENDURANCE');
  const vehicle=data.blackworld?.vehicle??null;
  const tram=data.blackworld?.tram??null;
  const bus=data.blackworld?.bus??null;
  const truck=data.blackworld?.truck??null;
  const heldParcel=data.blackworld?.heldParcel??null;
  this.hudRefs['hud'].classList.toggle('vehicle-active',!!vehicle&&data.state==='playing');
  this.hudRefs['hud'].classList.toggle('tram-active',(!!tram||!!bus||!!truck)&&data.state==='playing');
  this.hudRefs['hud'].classList.toggle('tram-only-active',!!tram&&data.state==='playing');
  this.hudRefs['hud'].classList.toggle('tram-driver-active',(tram?.mode==='driver'||bus?.mode==='driver'||!!truck)&&data.state==='playing');
  this.hudRefs['hud'].classList.toggle('bus-active',!!bus&&data.state==='playing');
  this.hudRefs['hud'].classList.toggle('truck-active',!!truck&&data.state==='playing');
  const tramEl=r['bw-tram-console'];
  if(tramEl){
    if(tram&&data.state==='playing'){
      tramEl.hidden=false;
      const sigMap={proceed:{label:'VOIE LIBRE',cls:'ok'},caution:{label:'PRUDENCE',cls:'warn'},stop:{label:'ARRÊT R17',cls:'stop'}} as const;
      const sig=sigMap[tram.signalAspect];
      const dirLabel=tram.movingDir==='forward'?'AVANT':tram.movingDir==='reverse'?'RECUL':'ARRÊT';
      const camLabel=tram.cameraMode==='cab'?'CABINE':tram.cameraMode==='exterior'?'EXTÉR.':'SALON';
      if(tram.mode==='driver'){
        const warnPill=tram.emergencyBrake
          ? '<span class="bw-tc-alert danger">FREIN D’URGENCE ACTIF</span>'
          : tram.atpIntervening
            ? '<span class="bw-tc-alert warn">PRIORITÉ VOIE · PATIENTEZ</span>'
            : (tram.doorsLeft||tram.doorsRight||tram.doorsMoving)
              ? '<span class="bw-tc-alert info">PORTES OUVERTES · TRACTION VERROUILLÉE</span>'
              : tram.onDepotSiding
                ? `<span class="bw-tc-alert ok">VOIE GARAGE · AVANCEZ POUR REJOINDRE LA LIGNE ${tram.lineId}</span>`
                : '';
        const stopBadge=tram.alignedAtStop
          ? `<span class="bw-tc-stop aligned">À QUAI · ${escape(tram.alignedAtStop)}</span>`
          : `<span class="bw-tc-stop">PROCHAIN : <b>${escape(tram.nextStopName)}</b> · ${tram.distToNextStop} m</span>`;
        const sw=tram.upcomingSwitch;
        const switchPill=sw
          ? `<span class="bw-tc-alert ${sw.locked||sw.sharedSectionBusy||sw.yieldingToMain?'danger':sw.position!==tram.lineId?'warn':'ok'}">AIG. ${sw.dist} m · ${sw.sharedSectionBusy?'SECTION OCCUPÉE':sw.yieldingToMain?'CÉDER VOIE PRINC.':sw.locked?'VERROUILLÉ':`→ ${sw.position}`}</span>`
          : '';
        const frag=`<div class="bw-tc-driver" style="--tram-accent:${tram.lineColor}">
          <div class="bw-tc-head">
            <span class="bw-tc-line" style="background:${tram.lineColor}">${tram.lineId}</span>
            <strong class="bw-tc-unit">${escape(tram.unitCode)} → ${escape(tram.destination)}</strong>
            ${stopBadge}
            <span class="bw-tc-pax">${tram.passengersOnboard} PASS.</span>
            <span class="bw-tc-sig ${sig.cls}">${sig.label}</span>
          </div>
          <div class="bw-tc-body">
            <div class="bw-tc-speed-group">
              <div class="bw-tc-speed"><b>${tram.speedKmh}</b><span>KM/H</span></div>
            </div>
            <div class="bw-tc-subrow"><span class="bw-tc-rev">MARCHE : <b>${dirLabel}</b> · Z AVANCER / S RECULER</span>${switchPill}${warnPill}</div>
          </div>
          <div class="bw-tc-actions bw-tc-actions-tram">
            <div class="bw-tc-primary-controls">
              <button type="button" class="bw-tc-btn bw-tc-drive-btn fwd" data-tram-hold="forward">▲ AVANCER <kbd>Z</kbd></button>
              <button type="button" class="bw-tc-btn bw-tc-drive-btn rev" data-tram-hold="reverse">▼ RECULER <kbd>S</kbd></button>
              <button type="button" class="bw-tc-btn danger${tram.emergencyBrake?' on':''}" data-tram-action="emergency">FU <kbd>ESP</kbd></button>
              <button type="button" class="bw-tc-btn${(tram.doorsLeft||tram.doorsRight)?' on':''}" data-tram-action="doors_auto">PORTES <kbd>O</kbd></button>
              <button type="button" class="bw-tc-btn${tram.headlights?' on':''}" data-tram-action="headlights">PHARES <kbd>F</kbd></button>
              <button type="button" class="bw-tc-btn exit" data-tram-action="exit">QUITTER <kbd>E</kbd></button>
            </div>
            <div class="bw-tc-secondary-controls">
              <button type="button" class="bw-tc-btn${tram.doorsLeft?' on':''}" data-tram-action="doors_left">P.G <kbd>K</kbd></button>
              <button type="button" class="bw-tc-btn${tram.doorsRight?' on':''}" data-tram-action="doors_right">P.D <kbd>L</kbd></button>
              <button type="button" class="bw-tc-btn${sw?.canToggle?' on':''}" data-tram-action="toggle_switch">AIG. ${sw?sw.position:''} <kbd>X</kbd></button>
              <button type="button" class="bw-tc-btn" data-tram-action="bell">GONG <kbd>G</kbd></button>
              <button type="button" class="bw-tc-btn" data-tram-action="horn">KLAXON <kbd>H</kbd></button>
              <button type="button" class="bw-tc-btn${tram.wipers?' on':''}" data-tram-action="wipers">ESSUIE <kbd>B</kbd></button>
              <button type="button" class="bw-tc-btn" data-tram-action="announce">ANNONCE <kbd>N</kbd></button>
              <button type="button" class="bw-tc-btn" data-tram-action="camera">${camLabel} <kbd>C</kbd></button>
            </div>
          </div>
        </div>`;
        html('bw-tram-console',frag);
      }else{
        const doorStatus=tram.doorsLeft||tram.doorsRight?'PORTES OUVERTES · À QUAI':'EN CIRCULATION';
        const frag=`<div class="bw-tc-passenger" style="border-color:${tram.lineColor}99">
          <span class="bw-tc-line" style="background:${tram.lineColor}">${tram.lineId}</span>
          <strong class="bw-tc-unit">PASSAGER · ${escape(tram.unitCode)} → ${escape(tram.destination)}</strong>
          <span class="bw-tc-pax-spd">${tram.speedKmh} KM/H</span>
          <span class="bw-tc-stop">PROCHAIN : <b>${escape(tram.nextStopName)}</b> · ${tram.distToNextStop} m</span>
          <span class="bw-tc-alert ${tram.doorsLeft||tram.doorsRight?'ok':'info'}">${doorStatus}</span>
          <div class="bw-tc-pax-btns">
            <button type="button" class="bw-tc-btn" data-tram-action="camera">VUE ${camLabel} <kbd>C</kbd></button>
            <button type="button" class="bw-tc-btn exit" data-tram-action="exit">QUITTER <kbd>E</kbd></button>
          </div>
        </div>`;
        html('bw-tram-console',frag);
      }
    }else{
      tramEl.hidden=true;
      html('bw-tram-console','');
    }
  }
  const busEl=r['bw-bus-console'];
  if(busEl){
    if(bus&&data.state==='playing'){
      busEl.hidden=false;
      const camLabel=bus.cameraMode==='cab'?'CABINE':bus.cameraMode==='exterior'?'EXTÉR.':'SALON';
      const lineCls=bus.lineId==='B1'?'b1':'b2';
      if(bus.mode==='driver'){
        const gears=['R','N','D'] as const;
        const gearHtml=gears.map((g)=>`<span class="bw-bc-gear${bus.gear===g?' active':''}">${g}</span>`).join('');
        const warnPill=bus.overspeed
          ? '<span class="bw-tc-alert danger">SURVITESSE</span>'
          : (bus.frontDoor||bus.rearDoor||bus.doorsMoving)
            ? '<span class="bw-tc-alert info">PORTES OUVERTES · ACCÉLÉRATEUR VERROUILLÉ</span>'
            : bus.kneel
              ? '<span class="bw-tc-alert info">AGENOUILLÉ PMR · RAMPE SORTIE</span>'
              : bus.parkingBrake
                ? '<span class="bw-tc-alert warn">FREIN DE PARC ENCLENCHÉ</span>'
                : bus.lineAssist
                  ? '<span class="bw-tc-alert ok">SUIVI DE LIGNE ACTIF · Q/D REPRISE VOLANT</span>'
                  : '';
        const stopBadge=bus.alignedAtStop
          ? `<span class="bw-tc-stop aligned">À L’ARRÊT · ${escape(bus.alignedAtStop)}</span>`
          : `<span class="bw-tc-stop">PROCHAIN : <b>${escape(bus.nextStopName)}</b> · ${bus.distToNextStop} m</span>`;
        const leftOn=bus.blinker<0||bus.hazards;
        const rightOn=bus.blinker>0||bus.hazards;
        const frag=`<div class="bw-tc-driver bw-bc-driver" style="--bus-accent:${bus.lineColor}">
          <div class="bw-tc-head">
            <span class="bw-tc-line ${lineCls}" style="background:${bus.lineColor}">${bus.lineId}</span>
            <strong class="bw-tc-unit">BUS ${escape(bus.unitCode)} → ${escape(bus.destination)}</strong>
            ${stopBadge}
            <span class="bw-tc-pax">${bus.passengersOnboard} PASS.</span>
            <span class="bw-bc-blinkers"><i class="${leftOn?'on':''}">◀</i><i class="${rightOn?'on':''}">▶</i></span>
          </div>
          <div class="bw-tc-body">
            <div class="bw-tc-speed-group">
              <div class="bw-tc-speed${bus.overspeed?' over':''}"><b>${bus.speedKmh}</b><span>KM/H</span></div>
              <div class="bw-tc-tiv${bus.overspeed?' over':''}" title="Limitation de vitesse urbaine">${bus.speedLimitKmh}</div>
              <div class="bw-bc-gears" title="Boîte automatique">${gearHtml}</div>
            </div>
            <div class="bw-tc-subrow">${warnPill}</div>
          </div>
          <div class="bw-tc-actions">
            <button type="button" class="bw-tc-btn${(bus.frontDoor||bus.rearDoor)?' on':''}" data-bus-action="doors_auto">PORTES <kbd>O</kbd></button>
            <button type="button" class="bw-tc-btn${bus.frontDoor?' on':''}" data-bus-action="door_front">P.AV <kbd>K</kbd></button>
            <button type="button" class="bw-tc-btn${bus.rearDoor?' on':''}" data-bus-action="door_rear">P.AR <kbd>L</kbd></button>
            <button type="button" class="bw-tc-btn${bus.kneel?' on':''}" data-bus-action="kneel">PMR <kbd>I</kbd></button>
            <button type="button" class="bw-tc-btn${bus.blinker<0?' on':''}" data-bus-action="blinker_left">◀ CLIG <kbd>G</kbd></button>
            <button type="button" class="bw-tc-btn${bus.blinker>0?' on':''}" data-bus-action="blinker_right">CLIG ▶ <kbd>Y</kbd></button>
            <button type="button" class="bw-tc-btn${bus.hazards?' danger on':''}" data-bus-action="hazards">WARN <kbd>U</kbd></button>
            <button type="button" class="bw-tc-btn" data-bus-action="horn">KLAXON <kbd>H</kbd></button>
            <button type="button" class="bw-tc-btn" data-bus-action="gear">BOÎTE ${bus.gear} <kbd>R</kbd></button>
            <button type="button" class="bw-tc-btn${bus.lineAssist?' assist-on':''}" data-bus-action="line_assist">SUIVI LIGNE <kbd>V</kbd></button>
            <button type="button" class="bw-tc-btn${bus.headlights?' on':''}" data-bus-action="headlights">PHARES <kbd>F</kbd></button>
            <button type="button" class="bw-tc-btn${bus.wipers?' on':''}" data-bus-action="wipers">ESSUIE <kbd>B</kbd></button>
            <button type="button" class="bw-tc-btn" data-bus-action="announce">ANNONCE <kbd>N</kbd></button>
            <button type="button" class="bw-tc-btn" data-bus-action="camera">${camLabel} <kbd>C</kbd></button>
            <button type="button" class="bw-tc-btn danger${bus.parkingBrake?' on':''}" data-bus-action="parking_brake">PARC <kbd>ESP</kbd></button>
            <button type="button" class="bw-tc-btn exit" data-bus-action="exit">QUITTER <kbd>E</kbd></button>
          </div>
        </div>`;
        html('bw-bus-console',frag);
      }else{
        const doorStatus=bus.frontDoor||bus.rearDoor?'PORTES OUVERTES · DESCENTE POSSIBLE':bus.stopRequested?'ARRÊT DEMANDÉ AU PROCHAIN ARRÊT':'EN CIRCULATION';
        const frag=`<div class="bw-tc-passenger" style="border-color:${bus.lineColor}99">
          <span class="bw-tc-line ${lineCls}">${bus.lineId}</span>
          <strong class="bw-tc-unit">PASSAGER · BUS ${escape(bus.unitCode)} → ${escape(bus.destination)}</strong>
          <span class="bw-tc-pax-spd">${bus.speedKmh} KM/H</span>
          <span class="bw-tc-stop">PROCHAIN : <b>${escape(bus.nextStopName)}</b> · ${bus.distToNextStop} m</span>
          <span class="bw-tc-alert ${bus.frontDoor||bus.rearDoor?'ok':'info'}">${doorStatus}</span>
          <div class="bw-tc-pax-btns">
            <button type="button" class="bw-tc-btn" data-bus-action="camera">VUE ${camLabel} <kbd>C</kbd></button>
            <button type="button" class="bw-tc-btn exit" data-bus-action="exit">${bus.frontDoor||bus.rearDoor?'DESCENDRE':'ARRÊT'} <kbd>E</kbd></button>
          </div>
        </div>`;
        html('bw-bus-console',frag);
      }
    }else{
      busEl.hidden=true;
      html('bw-bus-console','');
    }
  }
  const truckEl=r['bw-truck-console'];
  if(truckEl){
    if(truck&&data.state==='playing'){
      truckEl.hidden=false;
      const camLabel=truck.cameraMode==='cab'?'CABINE':truck.cameraMode==='exterior'?'EXTÉR.':'SOUTE';
      const gears=['R','N','D'] as const;
      const gearHtml=gears.map((g)=>`<span class="bw-bc-gear${truck.gear===g?' active':''}">${g}</span>`).join('');
      const warnPill=truck.lockedByCargoDoor
        ? '<span class="bw-tc-alert danger">VERROU · FERMEZ LE HAYON [O]</span>'
        : truck.overspeed
          ? '<span class="bw-tc-alert danger">SURVITESSE POIDS LOURD</span>'
          : (truck.cargoOpen||truck.cargoMoving)
            ? '<span class="bw-tc-alert info">HAYON / PORTES SOUTE OUVERTS</span>'
            : truck.parkingBrake
              ? '<span class="bw-tc-alert warn">FREIN DE PARC [ESPACE]</span>'
              : truck.gpsAssist
                ? `<span class="bw-tc-alert ok">GPS AUTO${truck.gpsSteerOverride?' · REPRISE MANUELLE':''}</span>`
                : '<span class="bw-tc-alert ok">EN TOURNÉE LOGISTIQUE</span>';
      const stopBadge=truck.alignedAtDrop
        ? `<span class="bw-tc-stop aligned">ZONE LIVRAISON : ${escape(truck.alignedAtDrop)} · [E] HAYON & DÉPÔT</span>`
        : truck.alignedAtDock && !truck.quickContracts.length
          ? '<span class="bw-tc-stop aligned">QUAI ENTREPÔT · CHARGEMENT [O]/[E]</span>'
          : truck.nextStopName
            ? `<span class="bw-tc-stop">CIBLE : <b>${escape(truck.nextStopName)}</b> · ${truck.nextStopDist} m</span>`
            : '<span class="bw-tc-stop">CHOISISSEZ UNE LIVRAISON CI-DESSOUS (1 CLIC)</span>';
      const quickPickHtml=truck.quickContracts.length>0
        ? `<div class="bw-tc-quick-pick">
            <span class="bw-tc-qp-label">LIVRAISON RAPIDE (1 CLIC · CHARGEMENT AUTO & GPS)</span>
            <div class="bw-tc-qp-grid">
              ${truck.quickContracts.map((qc)=>`<button type="button" class="bw-tc-qp-card" data-truck-contract-id="${escape(qc.id)}">
                <strong>${escape(qc.title)}</strong>
                <span>${qc.parcelCount} colis · +${qc.rewardBw} BW${qc.timeLimitSec?` · ⏱${qc.timeLimitSec}s`:''}</span>
                <small>1er arrêt : ${escape(qc.firstDestination)}</small>
              </button>`).join('')}
            </div>
          </div>`
        : '';
      const leftOn=truck.blinker==='left'||truck.hazards;
      const rightOn=truck.blinker==='right'||truck.hazards;
      const timerTag=truck.contractTimeLeftSec!==null?`<span class="bw-tc-pax">⏱ ${truck.contractTimeLeftSec}s</span>`:'';
      const frag=`<div class="bw-tc-driver bw-bc-driver bw-tr-driver">
        <div class="bw-tc-head">
          <span class="bw-tc-line bf">BF</span>
          <strong class="bw-tc-unit">${escape(truck.unitCode)} · PORTEUR 7.5T (${truck.hullHp}%)</strong>
          ${stopBadge}
          <span class="bw-tc-pax">${truck.cargoCount}/${truck.maxCargo} COLIS · ${truck.minCargoIntegrity}%</span>
          ${timerTag}
          <span class="bw-bc-blinkers"><i class="${leftOn?'on':''}">◀</i><i class="${rightOn?'on':''}">▶</i></span>
        </div>
        ${quickPickHtml}
        <div class="bw-tc-body">
          <div class="bw-tc-speed-group">
            <div class="bw-tc-speed${truck.overspeed?' over':''}"><b>${truck.speedKmh}</b><span>KM/H</span></div>
            <div class="bw-tc-tiv${truck.overspeed?' over':''}" title="Limitation poids lourd">${truck.speedLimitKmh}</div>
            <div class="bw-bc-gears" title="Boîte automatique">${gearHtml}</div>
          </div>
          <div class="bw-tc-subrow">${warnPill}</div>
        </div>
        <div class="bw-tc-actions">
          <button type="button" class="bw-tc-btn${truck.cargoOpen?' on':''}" data-truck-action="tailgate">HAYON <kbd>O</kbd></button>
          <button type="button" class="bw-tc-btn${truck.blinker==='left'?' on':''}" data-truck-action="blinker_left">◀ CLIG <kbd>G</kbd></button>
          <button type="button" class="bw-tc-btn${truck.blinker==='right'?' on':''}" data-truck-action="blinker_right">CLIG ▶ <kbd>Y</kbd></button>
          <button type="button" class="bw-tc-btn${truck.hazards?' danger on':''}" data-truck-action="hazards">WARN <kbd>U</kbd></button>
          <button type="button" class="bw-tc-btn" data-truck-action="horn">KLAXON <kbd>H</kbd></button>
          <button type="button" class="bw-tc-btn" data-truck-action="gear">BOÎTE ${truck.gear} <kbd>R</kbd></button>
          <button type="button" class="bw-tc-btn${truck.gpsAssist?' assist-on':''}" data-truck-action="gps_assist">GPS AUTO <kbd>V</kbd></button>
          <button type="button" class="bw-tc-btn${truck.headlights?' on':''}" data-truck-action="headlights">PHARES <kbd>F</kbd></button>
          <button type="button" class="bw-tc-btn${truck.wipers?' on':''}" data-truck-action="wipers">ESSUIE <kbd>B</kbd></button>
          <button type="button" class="bw-tc-btn" data-truck-action="camera">${camLabel} <kbd>C</kbd></button>
          <button type="button" class="bw-tc-btn danger${truck.parkingBrake?' on':''}" data-truck-action="parking_brake">PARC <kbd>ESP</kbd></button>
          <button type="button" class="bw-tc-btn exit" data-truck-action="exit">QUITTER <kbd>E</kbd></button>
        </div>
      </div>`;
      html('bw-truck-console',frag);
    }else{
      truckEl.hidden=true;
      html('bw-truck-console','');
    }
  }
  const parcelHudEl=r['bw-parcel-hud'];
  if(parcelHudEl){
    if(heldParcel&&!truck&&data.state==='playing'){
      parcelHudEl.hidden=false;
      const frag=`<span class="bw-ph-badge">${heldParcel.kind==='fragile'?'FRAGILE':heldParcel.kind==='urgent'?'EXPRESS':'COLIS'}</span><strong>${escape(heldParcel.label)}</strong> · ${escape(heldParcel.dropLabel)} · <b>${heldParcel.integrity}%</b> <em>[G] Poser pour combattre</em>`;
      html('bw-parcel-hud',frag);
    }else{
      parcelHudEl.hidden=true;
      html('bw-parcel-hud','');
    }
  }
  if(r['vehicle-panel']){
    r['vehicle-panel'].hidden=!vehicle;
    if(vehicle){
      set('vehicle-label',vehicle.label);set('vehicle-speed',String(vehicle.speedKmh));
      r['vehicle-fill'].style.width=clamp(vehicle.hp/Math.max(1,vehicle.max)*100,0,100)+'%';
      r['vehicle-fill'].dataset.state=vehicle.condition;
      set('vehicle-state',vehicle.fuse!==null?`EN FEU · EXPLOSION DANS ${Math.ceil(vehicle.fuse)} S`:vehicle.condition==='smoking'?'MOTEUR ENDOMMAGÉ':vehicle.boost?'BOOST ⚡':'');
    }
  }
  for(const [action,drive,walk] of [['jump','F. MAIN','SAUT'],['sprint','BOOST','SPRINT']] as const){const label=this.app.querySelector(`[data-touch="${action}"] > span`);const text=vehicle?drive:walk;if(label&&label.textContent!==text)label.textContent=text;}
  if(r['sprint-badge']){
    r['sprint-badge'].textContent=data.sprinting?'ACTIF':data.sprintExhausted?'REPOS 50%':'MAJ';
    r['sprint-badge'].className=`sprint-badge${data.sprinting?' active':data.sprintExhausted?' exhausted':''}`;
  }
  const wSpec=weaponById(data.weaponId);
  set('ammo-current',wSpec.melee?'--':data.ammo.toString().padStart(2,'0'));
  set('ammo-reserve',wSpec.melee?'∞':data.reserve.toString());
  set('hud-weapon',`${data.weapon} · NIV. ${data.weaponLevel??1}`);
  const modeMap={auto:'AUTO',burst:'RAFALE ×3',semi:'SEMI'};
  set('fire-mode-badge',wSpec.melee?'MÊLÉE':modeMap[data.fireMode??'semi']);
  set('hud-kills',`${data.kills} ÉLIM.`);
  set('hud-streak',data.streak>=2?`${data.streak} SÉRIE`:'');
  set('grenades-value',data.grenades.toString());
  const tacParts:string[]=[];
  if((data.smokes??0)>0)tacParts.push(`FUM:${data.smokes}`);
  if((data.flashes??0)>0)tacParts.push(`FL:${data.flashes}`);
  if((data.armorPlates??0)>0)tacParts.push(`PL:${data.armorPlates}`);
  set('tactical-counts',tacParts.length?`· ${tacParts.join(' ')}`:'');
  if(r['flash-overlay'])r['flash-overlay'].style.opacity=String(clamp(data.flashBlind??0,0,.95));
  const grenadeButton=this.app.querySelector<HTMLButtonElement>('[data-touch="grenade"]');
  if(grenadeButton)grenadeButton.disabled=data.grenades<1&&(data.smokes??0)<1&&(data.flashes??0)<1;
  for(const button of this.app.querySelectorAll<HTMLButtonElement>('[data-weapon-id="medkit"]'))button.disabled=(this.game?.medkitCount??0)<1;
  for(const button of this.app.querySelectorAll<HTMLButtonElement>('[data-weapon-id="armor"]'))button.disabled=(data.armorPlates??0)<1;
  r['ammo-current'].classList.toggle('low-ammo',!wSpec.melee&&data.ammo<Math.max(2,Math.ceil(wSpec.mag*.22)));
  r['ammo-fill'].style.width=(wSpec.melee?100:data.ammo/Math.max(1,wSpec.mag)*100)+'%';
  const reloadLabel=data.tacticalReload?'RECH. TACTIQUE':'RECHARGEMENT';
  html('reload-label',data.reload>0?`${reloadLabel} <b>${data.reload.toFixed(1)} s</b>`:wSpec.melee?'<kbd>V</kbd> FRAPPER':this.mobile?'RECHARGER':'<kbd>R</kbd> RECHARGER');
  const progress=reloadProgress(data.reload,wSpec.reload);
  r['reload-progress'].classList.toggle('visible',data.reload>0&&data.state==='playing');
  r['reload-progress'].style.setProperty('--progress',progress*100+'%');
  r['reload-progress'].setAttribute('aria-valuenow',String(Math.round(progress*100)));
  set('reload-stage',reloadPose(progress,!!data.tacticalReload).phase);

  if(isBW&&data.blackworld){
    const bw=data.blackworld;
    set('hud-location',bw.districtName);
    set('hud-bw-wallet',`${(data.bwBalance??0).toLocaleString('fr-FR')} BW`);
    set('hud-mode',bw.biomeActivity?bw.biomeActivity.label:bw.activeBuilding?bw.activeBuilding.archetypeLabel:'MONDE OUVERT');
    set('bw-score-points',`${Math.round(data.playerScore??0).toLocaleString('fr-FR')} PTS`);
    set('bw-score-kills',`${data.kills} ÉLIM.`);
    set('bw-district-name',bw.districtName);
    r['bw-district-bar']?.style.setProperty('--district-accent',bw.districtAccent);
    set('bw-building-name',bw.biomeActivity?`${bw.biomeActivity.label} · ${bw.biomeActivity.detail}`:bw.activeBuilding?`${bw.activeBuilding.name} (${bw.activeBuilding.archetypeLabel})`:bw.districtTagline);
    set('bw-rep-badge',`RÉP. ${bw.reputation>=0?'+':''}${bw.reputation} · ${bw.counts.citizens} CIT. · ${bw.counts.defenders} SÉC. · ${bw.counts.enemies} HOST.`);
    const alertNames=['CALME','VIGILANCE ★','ALERTE ★★','CHASSE ★★★'];
    if(r['bw-alert-badge']){
      r['bw-alert-badge'].textContent=alertNames[bw.alertLevel??0];
      r['bw-alert-badge'].className=`bw-meta-pill alert-lvl-${bw.alertLevel??0}`;
    }
    set('bw-time-badge',bw.timePhaseLabel??'JOUR');
    if(r['bw-gps-badge']){
      if(bw.gpsTarget){
        const dGps=Math.round(Math.hypot(bw.gpsTarget.x-data.player.x,bw.gpsTarget.z-data.player.z));
        r['bw-gps-badge'].textContent=`GPS ${dGps} M`;
        r['bw-gps-badge'].classList.add('active');
      }else{
        r['bw-gps-badge'].textContent='';
        r['bw-gps-badge'].classList.remove('active');
      }
    }

    // Suivi de mission active (campagne, mission de quartier ou contrat)
    const msEl=r['bw-mission-card'];
    if(msEl){
      if(bw.mission){
        const m=bw.mission;
        const pct=Math.min(100,Math.round((m.progress/Math.max(1,m.targetCount))*100));
        const diffTag=m.difficulty==='elite'?' · ÉLITE':m.difficulty==='veteran'?' · VÉTÉRAN':'';
        const tag=m.kind==='campaign'?`CHAPITRE ${m.chapter??1} · OPÉRATION ${m.operation??1}/${m.chapterOperations??3}`:m.kind==='side'?'MISSION QUARTIER':`CONTRAT${diffTag}`;
        const distTxt=m.distanceM!==null?` · ${m.distanceM} M`:'';
        const timerTxt=m.remainingSec!==null?`<b>${m.remainingSec} S</b>`:`<b>+${m.rewardBw} BW</b>`;
        const progressRow=m.targetCount>1?`<div class="bw-ms-bar"><i style="width:${pct}%"></i></div>`:'';
        const bonusRow=m.bonusLabel?`<small class="bw-ms-bonus">${m.bonusStatus==='met'?'✓ ':m.bonusStatus==='failed'?'✕ ':'◇ '}${escape(m.bonusLabel)}</small>`:'';
        msEl.classList.add('visible');
        html('bw-mission-card',`<div class="bw-ms-top"><span>★ ${tag} (${m.stepIndex}/${m.totalSteps})</span>${timerTxt}</div><strong>${escape(m.title)}</strong><p>${escape(m.stepLabel)}${distTxt}</p>${progressRow}${bonusRow}<small>${m.targetCount>1?`${m.progress}/${m.targetCount} · `:''}<kbd>J</kbd> Journal des missions</small>`);
      }else{
        msEl.classList.remove('visible');
        html('bw-mission-card','');
      }
    }

    // Barre de vie d'appareil aérien ciblé
    const airEl=r['bw-air-target'];
    if(airEl){
      if(bw.airTarget){
        const a=bw.airTarget;
        const pct=Math.min(100,Math.max(0,Math.round((a.hp/Math.max(1,a.maxHp))*100)));
        airEl.classList.add('visible');
        airEl.classList.toggle('retaliating',a.retaliating);
        html('bw-air-target',`<div class="bw-air-top"><span>✈ ${escape(a.label)}</span><b>${a.hp}/${a.maxHp} PV</b></div><div class="bw-air-bar"><i style="width:${pct}%"></i></div>${a.retaliating?'<small>⚠ RIPOSTE AÉRIENNE EN COURS !</small>':''}`);
      }else{
        airEl.classList.remove('visible');
        airEl.classList.remove('retaliating');
        html('bw-air-target','');
      }
    }

    // Carte d'évènement temporaire de fusillade ou de défi sportif actif
    const evEl=r['bw-event-card'];
    if(evEl){
      if(bw.event){
        const ev=bw.event;
        const pct=ev.holdTargetSeconds>0&&ev.holdSeconds>0
          ?Math.min(100,Math.round((ev.holdSeconds/ev.holdTargetSeconds)*100))
          :Math.min(100,Math.round((ev.progress/Math.max(1,ev.targetCount))*100));
        const metaLeft=ev.statusDetail??`${ev.progress} / ${ev.targetCount}`;
        evEl.classList.add('visible');
        html('bw-event-card',`<div class="bw-ev-top"><span>⚡ ÉVÈNEMENT TEMPORAIRE</span><b>${Math.ceil(ev.remaining)} S</b></div><strong>${escape(ev.title)}</strong><p>${escape(ev.description)}</p><div class="bw-ev-bar"><i style="width:${pct}%"></i></div><div class="bw-ev-meta"><span>${escape(metaLeft)}</span><b>+${ev.rewardBw} BW</b></div><small class="${ev.bonusDone?'done':''}">${escape(ev.bonusText)}${ev.bonusDone?' ✓':''}</small>`);
      }else if((bw as {minigame?:{title:string;subtitle:string;score:number;attemptsDone:number;attemptsMax:number;remainingSec:number;windowActive:boolean;actionHint:string}|null}).minigame){
        const mg=(bw as {minigame:{title:string;subtitle:string;score:number;attemptsDone:number;attemptsMax:number;remainingSec:number;windowActive:boolean;actionHint:string}}).minigame;
        const pct=mg.attemptsMax>0?Math.min(100,Math.round((mg.attemptsDone/mg.attemptsMax)*100)):Math.min(100,Math.round((mg.remainingSec/45)*100));
        evEl.classList.add('visible');
        html('bw-event-card',`<div class="bw-ev-top"><span>🏆 MINI-JEU EN COURS</span><b>${mg.remainingSec} S</b></div><strong>${escape(mg.title)} · ${escape(mg.subtitle)}</strong><p>${escape(mg.actionHint)}</p><div class="bw-ev-bar"><i style="width:${pct}%"></i></div><div class="bw-ev-meta"><span>${mg.attemptsMax>0?`${mg.attemptsDone} / ${mg.attemptsMax}`:`SCORE ${mg.score}`}</span><b>${mg.score} PTS</b></div><small class="${mg.windowActive?'done':''}">${mg.windowActive?'RENVOYEZ MAINTENANT !':'Éloignez-vous du terrain ou [E] pour jouer'}</small>`);
      }else{
        evEl.classList.remove('visible');
        html('bw-event-card','');
      }
    }

    // Boîte de dialogue citoyen en 5 échanges à double choix [1] / [2]
    const dlgEl=r['bw-dialogue-box'];
    if(dlgEl){
      if(bw.dialogue&&data.state==='playing'){
        const d=bw.dialogue;
        dlgEl.classList.add('visible');
        const line=d.line;
        const reward=(i:0|1)=>line.decision?`<em>+${Math.round(d.script.choices[i].bwReward*d.rewardScale)} BW</em>`:'';
        const head=`<div class="bw-dlg-head"><span>${escape(d.script.speakerTitle)} · ${d.step+1}/5</span><b>${escape(d.npcName)}</b></div><p>« ${escape(line.text)} »</p>`;
        const choice=(i:0|1)=>`<button type="button" data-dlg-choice="${i}">${this.mobile?'':`<kbd>${i+1}</kbd>`}<span>${escape(line.choices[i])}</span>${reward(i)}</button>`;
        const frag=`${head}<div class="bw-dlg-choices">${choice(0)}${choice(1)}</div>`+(this.mobile
          ? '<div class="bw-dlg-foot bw-dlg-foot-mobile"><span>Touchez une réponse</span><button type="button" class="bw-dlg-close-btn" data-dlg-close="1">FERMER</button></div>'
          : '<div class="bw-dlg-foot"><kbd>1</kbd> ou <kbd>2</kbd> pour répondre · <kbd>Échap</kbd> quitter</div>');
        if(dlgEl.dataset.fragment!==frag){
          dlgEl.dataset.fragment=frag;
          dlgEl.innerHTML=frag;
          dlgEl.querySelectorAll<HTMLButtonElement>('[data-dlg-choice]').forEach((btn)=>{
            btn.onclick=()=>this.game?.chooseDialogue(Number(btn.dataset.dlgChoice) as 0|1);
          });
          dlgEl.querySelector<HTMLButtonElement>('[data-dlg-close]')?.addEventListener('click',()=>{
            this.game?.blackworld?.closeDialogue();
          });
        }
      }else{
        dlgEl.classList.remove('visible');
        if(dlgEl.dataset.fragment){dlgEl.dataset.fragment='';dlgEl.innerHTML='';}
      }
    }
  }else{
    set('hud-bw-wallet','TACTICAL / LIVE');
    set('score-ally',data.score[0].toString().padStart(2,'0'));
    set('score-enemy',data.score[1].toString().padStart(2,'0'));
    set('hud-timer',data.mode==='SURVIE'?`VAGUE ${data.wave}`:timeFormat(data.remaining));
    set('hud-target',data.mode==='DOMINATION'?'200 POINTS':data.mode==='SURVIE'?data.nextWave>0?`PROCHAINE VAGUE : ${Math.ceil(data.nextWave)} S`:`${data.actors.filter(a=>a.alive&&a.team===1).length} HOSTILES`:'40 ÉLIMINATIONS');
    set('hud-mode',data.mode);
    set('hud-location',ARENAS[data.map.id].short);
    r['bw-mission-card']?.classList.remove('visible');
    r['bw-air-target']?.classList.remove('visible');
    r['bw-event-card']?.classList.remove('visible');
    r['bw-dialogue-box']?.classList.remove('visible');
    const order=data.classicOrder??'assault';
    html('classic-orders-bar',`<span class="${order==='follow'?'active':''}"><kbd>F1</kbd> SUIVRE</span><span class="${order==='hold'?'active':''}"><kbd>F2</kbd> TENIR</span><span class="${order==='assault'?'active':''}"><kbd>F3</kbd> ASSAUT</span>`);
    html('classic-streak-bar',`<span class="${data.uavActive?'active':''}">3 DRONE</span><span class="${data.streak>=5?'earned':''}">5 LARGAGE</span><span class="${data.overchargeActive?'active':''}">7 SURCHARGE</span>`);
  }

  set('hud-coordinates',`${Math.round(data.player.x).toString().padStart(2,'0')} / ${Math.round(data.player.z).toString().padStart(2,'0')}`);
  set('hud-fps',this.settings.showFPS?formatPerfSummary(data.fps,data.resolution,data.perfStats):'');
  setRootProperty('--crosshair',this.settings.crosshair);
  r['crosshair'].style.opacity=data.aiming||data.state!=='playing'||!!tram||!!bus?'0':'1';
  r['crosshair'].style.setProperty('--gap',`${6+Math.hypot(data.player.vx,data.player.vz)*1.15}px`);
  r['aim-reticle'].style.opacity=data.aiming&&!data.scoped&&data.state==='playing'?'1':'0';
  r['hitmarker'].style.opacity=data.hit>0&&this.settings.hitmarkerEnabled!==false?'1':'0';
  r['hitmarker'].style.color=data.headshot?'#f3c479':'#ffffff';
  r['damage-vignette'].style.opacity=String(Math.min(.8,data.damage));
  r['scope-overlay'].classList.toggle('visible',data.scoped&&data.state==='playing');
  const scopeClass=scopeClassFor(data.weaponId);
  r['scope-overlay'].classList.toggle('sniper',scopeClass==='sniper');
  r['scope-overlay'].classList.toggle('reflex',scopeClass==='reflex');
  r['scope-overlay'].dataset.reticle=this.settings.reticleStyle??'dot';
  r['scope-overlay'].style.setProperty('--optic-size',scopeOpticSize(data.weaponId,data.opticSize)+'vmin');
  r['scope-overlay'].style.left=(data.opticX??50)+'%';
  r['scope-overlay'].style.top=(data.opticY??50)+'%';
  const reticleStyle=this.settings.reticleStyle??'dot',reticleKey=`${data.weaponId}|${reticleStyle}`,reticle=this.hudRefs['scope-reticle'];
  if(reticle&&reticle.dataset.weapon!==reticleKey){reticle.dataset.weapon=reticleKey;reticle.innerHTML=scopeReticleSvg(data.weaponId,reticleStyle);}
  set('scope-calibration',`${data.weapon.split(' ').pop()??data.weapon} / ${scopeClass==='reflex'?'RÉFLEXE':'OPTIQUE'} ${magnification(weaponById(data.weaponId),this.settings.fov,this.settings.adsZoom??1).toFixed(1).replace('.',',')}×${data.holdingBreath?' · SOUFFLE BLOQUÉ':''}`);
  if(r['smoke-veil']){const veil=clamp(data.smokeVeil??0,0,.92);r['smoke-veil'].style.opacity=String(veil);r['smoke-veil'].classList.toggle('visible',veil>.01);}
  this.hudRefs['hud'].classList.toggle('throwing',!!data.throwing);
  r['grenade-warning'].classList.toggle('visible',data.grenadeDanger);
  r['grenade-warning'].textContent='GRENADE PROCHE · '+(data.grenadeFuse??2.5).toFixed(1)+' S';
  if(r['auto-fire-status']){r['auto-fire-status'].textContent=this.settings.mobileAutoFire===false?'TIR MANUEL':data.autoFiring?'AUTO · CIBLE EN VUE':'TIR AUTOMATIQUE';r['auto-fire-status'].classList.toggle('active',!!data.autoFiring);}
  set('traversal-hint',this.mobile?(isBW&&data.blackworld?.prompt?data.blackworld.prompt.label:data.traversalHint.replace(/^(?:E|KeyE)\s*·\s*/,'TOUCHER · ').replace('Z / S','JOYSTICK').replace('ESPACE','SAUT')):data.traversalHint);
  r['traversal-hint'].classList.toggle('visible',!!data.traversalHint&&data.state==='playing'&&!data.blackworld?.dialogue);
  set('elevation-label',data.elevation>.2?`ALT. ${data.elevation.toFixed(1)} M`:'SOL');
  if(r['posture-badge']){
    const p=data.posture??(data.player.crouch?'crouch':'stand');
    r['posture-badge'].textContent=p==='seated'?'ASSIS':p==='air'?'EN L’AIR':p==='slide'?'GLISSADE':p==='crouch'?'ACCROUPI':'DEBOUT';
    r['posture-badge'].className=`posture-badge${p!=='stand'?` ${p}`:''}`;
  }
  if(data.jumpKey)html('hint-jump',`<kbd>${escape(data.jumpKey)}</kbd> SAUTER`);
  if(data.crouchKey)html('hint-crouch',`<kbd>${escape(data.crouchKey)}</kbd> ${data.player.crouch?'SE LEVER':'ACCROUPIR'}`);
  const ladderButton=this.app.querySelector<HTMLElement>('[data-touch="interact"]');
  if(ladderButton){ladderButton.classList.toggle('available',data.state==='playing'&&!!data.traversalHint&&!hasDialogue);const label=ladderButton.querySelector('span');if(label)label.textContent=data.ladderLabel??'INTERAGIR';ladderButton.setAttribute('aria-label',data.ladderLabel??'Interagir');}
  const deg=(((-data.yaw*180/Math.PI)%360)+360)%360;
  set('compass-number',Math.round(deg).toString().padStart(3,'0'));
  r['compass-letters'].style.transform=`translateX(${-deg/360*330}px)`;
  html('squad-panel',isBW?'':squadMarkup(data));
  if(this.config.mode==='hardpoint'){set('hud-target','150 POINTS');html('hud-objectives',hardpointMarkup(data));const o=data.objectives[data.pointIndex];r['objective-progress'].innerHTML=o&&distance(data.player,o)<3.6?`<span>${o.contested?'ZONE CONTESTÉE':o.owner===0?'POINT TENU · +1 / S':'SÉCURISER LE POINT'} / ${o.id}</span>`:'';}
  if(this.config.mode==='domination'){r['hud-objectives'].innerHTML=data.objectives.map(o=>`<span class="obj-${o.owner===0?'ally':o.owner===1?'enemy':'neutral'} ${o.contested?'contested':''}">${o.id}</span>`).join('');const o=data.objectives.find(o=>distance(data.player,o)<3.6);r['objective-progress'].innerHTML=o?`<span>${o.contested?'ZONE CONTESTÉE':o.owner===0?'ZONE SOUS CONTRÔLE':'CAPTURE EN COURS'} / ${o.id}</span><i><b style="width:${Math.round(clamp((o.progress+1)/2,0,1)*100)}%"></b></i>`:'';}
  r['scoreboard'].classList.toggle('open',data.scoreboard&&!isBW);
  if(data.scoreboard&&!isBW)r['scoreboard'].innerHTML=`<h2>TABLEAU DES SCORES</h2><span>${data.map.name} <i>·</i> ${data.mode}</span><table><thead><tr><th>OPÉRATEUR</th><th>ÉLIM.</th><th>MORTS</th><th>ASSIST.</th></tr></thead><tbody>${[...data.actors].sort((a,b)=>a.team-b.team||b.kills-a.kills).map(a=>`<tr class="${a.player?'you':''} ${a.team===0?'ally-row':'enemy-row'}"><td><i></i>${escape(a.name)}${a.player?' <small>VOUS</small>':''}</td><td>${a.kills}</td><td>${a.deaths}</td><td>${a.assists}</td></tr>`).join('')}</tbody></table>`;
  if(data.state==='dead'){const respawn=this.app.querySelector('#respawn-counter');if(respawn)respawn.textContent=this.config.mode==='survival'?'OPÉRATION TERMINÉE':`RETOUR DANS ${Math.max(0,Math.ceil(data.player.respawnTime))} S`;}
  const now=performance.now();
  this.killRows=this.killRows.filter(k=>now-k.time<6500);
  html('kill-feed',this.killRows.map(k=>k.html).join(''));
  if(now-this.lastMini>110){this.drawMinimap(data);this.lastMini=now;}
}
