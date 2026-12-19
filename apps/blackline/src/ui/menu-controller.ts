import { wallet } from '../../lib/game/shop-catalog.js';
import type { HUDData } from '../game/contracts.ts';
import { formatPerfSummary } from '../game/perf-telemetry.ts';
import { visible } from '../math.ts';
import { rankFor } from '../types.ts';
import { icon } from '../ui/icons.ts';
import { blacklineLogo, blackworldLogo } from './brand-logos.ts';
import { rewardMarkup } from './career.ts';
import { escape } from './format.ts';
import { pageMarkup } from './page-loader.ts';
import { homeMarkup } from './pages/home.ts';

export { icon } from '../ui/icons.ts';

import type { UI } from '../ui.ts';
function visibleForRadar(a:HUDData['actors'][number],p:HUDData['player'],d:HUDData){return visible({x:p.x,y:p.y+1.6,z:p.z},{x:a.x,y:a.y+1.6,z:a.z},d.map.props);}
export function profileMarkup(this:UI):string{const r=rankFor(this.profile.xp),callsign=this.settings.callsign||'OPÉRATEUR',initial=escape(callsign.trim().charAt(0).toUpperCase()||'O'),avatar=this.settings.avatarUrl?`<img src="${escape(this.settings.avatarUrl)}" alt="" class="profile-avatar-img" decoding="async" referrerpolicy="no-referrer" />`:`<span class="profile-avatar-initial">${initial}</span>`;return `<div class="profile-mark">${avatar}</div><div><b>${escape(callsign)}</b><span>${r.name} <i>·</i> NIVEAU ${r.level}</span></div><div class="profile-level">${r.level.toString().padStart(2,'0')}</div>`;}
export function menu(this:UI,preserveScroll=false):void{
  // BL-78 : mémorise l'élément focalisé pour restaurer le focus clavier après mise à jour.
  const activeEl=typeof document!=='undefined'?document.activeElement as HTMLElement|null:null;
  const prevFocusNav=activeEl&&this.app.contains(activeEl)?activeEl.dataset?.nav:undefined;
  const prevFocusId=activeEl&&this.app.contains(activeEl)?activeEl.id:undefined;
  const prevScroller=this.app.querySelector<HTMLElement>('#menu-scroll')??this.app;
  const prevScroll=preserveScroll?prevScroller.scrollTop:0;
  this.bindingCapture?.abort();this.bindingCapture=null;this.touchControls?.dispose();this.touchControls=null;this.hudRefs={};this.state='menu';
  const isClassic=this.screen==='classic';
  this.app.className=`menu-app ${isClassic?'mode-classic':'mode-blackworld'}`;
  const navItems=[
    ['play','play','BLACKWORLD'],
    ['quests','flag','QUÊTES'],
    ['arsenal','gun','ARSENAL'],
    ['shop','bolt','BOUTIQUE'],
    ['classic','target','CLASSIQUE'],
    ['guide','book','GUIDE'],
  ] as const;
  const brandHtml=isClassic
    ?`${blacklineLogo('mark')}<span>BLACKLINE<small class="brand-sub">CLASSIQUE</small></span>`
    :`${blackworldLogo('mark')}<span>BLACKWORLD</span>`;
  const statusHtml=isClassic
    ?`<i></i> ${wallet(this.profile).toLocaleString('fr-FR')} BW <span class="top-separator"></span> ARÈNES TACTIQUES`
    :`<i></i> ${wallet(this.profile).toLocaleString('fr-FR')} BW`;
  const sideLabel=isClassic?'BLACKLINE / OPS':'BLACKWORLD';
  const sideCoords=isClassic?'4 MODES<br>4 ARÈNES':'MONDE OUVERT';
  const footerLine=isClassic?'BLACKLINE':'BLACKWORLD';
  this.app.innerHTML=`
    <div class="scene-shade"></div><div class="screen-texture"></div>
    <header class="topbar"><button class="brand" data-nav="${isClassic?'classic':'play'}" aria-label="${isClassic?'BlackLine Classique':'Accueil BLACKWORLD'}">${brandHtml}</button><div class="top-status">${statusHtml}</div><button type="button" class="profile" data-edit-profile="true" title="Modifier l'avatar et le pseudo" aria-label="Modifier l'avatar et le pseudo">${this.profileMarkup()}</button></header>
    <div class="menu-scroll" id="menu-scroll">
      <aside class="sidebar">${navItems.map(([id,ico,label],i)=>`<button type="button" data-nav="${id}" class="nav-item ${this.screen===id?'active':''}">${icon(ico)}<span>${label}</span><i>0${i+1}</i></button>`).join('')}<div class="sidebar-bottom"><span class="tiny-overline">${sideLabel}</span><div class="side-coordinates">${sideCoords}</div><span class="vertical-line"></span></div></aside>
      <main class="menu-main" id="menu-content">${this.content()}</main>
    </div>
    <footer class="footer"><div><span class="live-dot"></span> ${footerLine}</div><div class="footer-actions"><span id="perf-label" class="perf-label">${this.fps?formatPerfSummary(this.fps,this.resolution,this.perfStats):''}</span><button id="audio-toggle" class="icon-button" aria-label="Activer ou couper le son">${icon(this.settings.volume>0?'audio':'mute')}</button><button id="fullscreen" class="icon-button" aria-label="Plein écran">${icon('expand')}</button></div></footer>
    <div id="notice" class="notice" role="status"></div>`;
  this.bindMenu();
  if(preserveScroll&&prevScroll>0){const nextScroller=this.app.querySelector<HTMLElement>('#menu-scroll')??this.app;nextScroller.scrollTop=prevScroll;}
  if(prevFocusNav){this.app.querySelector<HTMLElement>(`[data-nav="${prevFocusNav}"]`)?.focus({preventScroll:true});}
  else if(prevFocusId){this.app.querySelector<HTMLElement>(`#${prevFocusId}`)?.focus({preventScroll:true});}
}
export function content(this:UI):string{
  if(this.screen==='shop')return pageMarkup(this,'shop');
  if(this.screen==='quests')return pageMarkup(this,'quests');
  if(this.screen==='classic')return pageMarkup(this,'classic');
  if(this.screen==='guide'||this.screen==='intel')return this.intel();
  if(this.screen==='arsenal')return this.arsenal();
  return this.playPage();
}
export function playPage(this:UI):string{return homeMarkup(this)+rewardMarkup(this.profile);}
export function intel(this:UI):string{return pageMarkup(this,this.screen==='intel'?'intel':'guide');}
