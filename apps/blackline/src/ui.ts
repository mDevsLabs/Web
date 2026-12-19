import { normalizeCareer } from '../lib/game/career.js';
import { normalizeCollection,wallet } from '../lib/game/shop-catalog.js';
import type { Game,GameState,HUDData } from './game.ts';
import type { PerformanceStats } from './game/perf-telemetry.ts';
import { visible } from './math.ts';
import { normalizeProgress } from './progression.ts';
import { TouchControls } from './touch-controls.ts';
import type { MatchConfig,MatchResult,Profile,Settings } from './types.ts';
import * as menu_bindings from './ui/menu-bindings.ts';
import { pageMarkup } from './ui/page-loader.ts';

import * as feedback from './ui/feedback.ts';
import * as hud_controller from './ui/hud-controller.ts';
import * as menu_controller from './ui/menu-controller.ts';
import { disposeActiveOverlay, disposeActivePhone } from './ui/phone-lifecycle.ts';
import { weaponGraphic } from './ui/weapon-graphic.ts';

export { icon } from './ui/icons.ts';

export class UI {
  game:Game|null=null;screen='play';config:MatchConfig;state:GameState='menu';lastResult:MatchResult|null=null;
  shopFilter='all';guideTab:'blackworld'|'blackline'='blackworld';guideSteps:{blackworld:number;blackline:number}={blackworld:0,blackline:0};engineReady=true;loadProgress=0;killRows:{html:string;time:number}[]=[];toastTimer=0;noticeTimer=0;hudRefs:Record<string,HTMLElement>={};minimap:HTMLCanvasElement|null=null;lastMini=0;fps=0;resolution='';perfStats:PerformanceStats|undefined;
  touchControls:TouchControls|null=null;
  damageTimer=0;bannerTimer=0;bindingCapture:AbortController|null=null;arsenalRotation?:{yaw:number;pitch:number;zoomFactor:number;};
  constructor(readonly app:HTMLElement,readonly settings:Settings,readonly profile:Profile,readonly mobile=false){this.config={mode:'tdm',map:'harbor',difficulty:'regular',bots:7,allies:3,enemies:4,weapon:profile.weapon,duration:300};this.guideSteps={blackworld:Math.max(0,Math.min(3,profile.guideStep??0)),blackline:0};this.menu();}
  setGame(game:Game){this.game=game;game.profileRef=this.profile;this.profile.collection=normalizeCollection(this.profile.collection,this.profile.xp,this.profile.bwBonus??0,this.profile.blackworld?.passSpent??0);this.profile.weaponProgress=normalizeProgress(this.profile.weaponProgress,this.profile.collection);game.progress=this.profile.weaponProgress;game.collection=this.profile.collection;game.career=normalizeCareer(this.profile.career,game.collection);game.bwBalance=wallet(this.profile);this.bindMenu();}
  profileMarkup(...args:Parameters<typeof menu_controller.profileMarkup>):ReturnType<typeof menu_controller.profileMarkup>{return menu_controller.profileMarkup.apply(this,args);}
  menu(...args:Parameters<typeof menu_controller.menu>):ReturnType<typeof menu_controller.menu>{return menu_controller.menu.apply(this,args);}
  content(...args:Parameters<typeof menu_controller.content>):ReturnType<typeof menu_controller.content>{return menu_controller.content.apply(this,args);}
  playPage(...args:Parameters<typeof menu_controller.playPage>):ReturnType<typeof menu_controller.playPage>{return menu_controller.playPage.apply(this,args);}
  arsenal(){return pageMarkup(this,'arsenal');}
  weaponGraphic(id:string){return weaponGraphic(id);}
  intel(...args:Parameters<typeof menu_controller.intel>):ReturnType<typeof menu_controller.intel>{return menu_controller.intel.apply(this,args);}
  bindMenu(...args:Parameters<typeof menu_bindings.bindMenu>):ReturnType<typeof menu_bindings.bindMenu>{return menu_bindings.bindMenu.apply(this,args);}
  stateChanged(...args:Parameters<typeof hud_controller.stateChanged>):ReturnType<typeof hud_controller.stateChanged>{return hud_controller.stateChanged.apply(this,args);}
  buildHUD(...args:Parameters<typeof hud_controller.buildHUD>):ReturnType<typeof hud_controller.buildHUD>{return hud_controller.buildHUD.apply(this,args);}
  touchMarkup(...args:Parameters<typeof hud_controller.touchMarkup>):ReturnType<typeof hud_controller.touchMarkup>{return hud_controller.touchMarkup.apply(this,args);}
  hud(...args:Parameters<typeof hud_controller.hud>):ReturnType<typeof hud_controller.hud>{return hud_controller.hud.apply(this,args);}
  drawMinimap(...args:Parameters<typeof hud_controller.drawMinimap>):ReturnType<typeof hud_controller.drawMinimap>{return hud_controller.drawMinimap.apply(this,args);}
  showPause(...args:Parameters<typeof feedback.showPause>):ReturnType<typeof feedback.showPause>{return feedback.showPause.apply(this,args);}
  event(...args:Parameters<typeof feedback.event>):ReturnType<typeof feedback.event>{return feedback.event.apply(this,args);}
  banner(...args:Parameters<typeof feedback.banner>):ReturnType<typeof feedback.banner>{return feedback.banner.apply(this,args);}
  notice(...args:Parameters<typeof feedback.notice>):ReturnType<typeof feedback.notice>{return feedback.notice.apply(this,args);}
  end(...args:Parameters<typeof feedback.end>):ReturnType<typeof feedback.end>{return feedback.end.apply(this,args);}
  performance(...args:Parameters<typeof feedback.performance>):ReturnType<typeof feedback.performance>{return feedback.performance.apply(this,args);}
  /**
   * Nettoie les minuteries différées de l'interface (bannières, notices, toasts,
   * indicateur de dégâts) et abandonne toute capture de touche en cours. Appelé
   * au démontage : sans cela, un timer résiduel (jusqu'à 6,5 s) peut se
   * déclencher sur un DOM détaché.
   */
  dispose():void{
    window.clearTimeout(this.toastTimer);this.toastTimer=0;
    window.clearTimeout(this.noticeTimer);this.noticeTimer=0;
    window.clearTimeout(this.bannerTimer);this.bannerTimer=0;
    window.clearTimeout(this.damageTimer);this.damageTimer=0;
    this.bindingCapture?.abort();this.bindingCapture=null;
    this.touchControls?.dispose();this.touchControls=null;
    // BL-17 : libère la racine React du téléphone, son intervalle 1 s, le listener
    // clavier capture et les overlays restants avant que le DOM ne soit détaché.
    disposeActivePhone();
    disposeActiveOverlay();
    this.app?.querySelector('#bw-phone-layer')?.remove();
    this.app?.querySelector('#bw-overlay-layer')?.remove();
    this.app?.querySelector('#pause-layer')?.remove();
  }
}
function visibleForRadar(a:{x:number;y?:number;z:number},player:{x:number;y?:number;z:number},data:HUDData){return visible({x:player.x,y:(player.y??0)+1.6,z:player.z},{x:a.x,y:(a.y??0)+1.6,z:a.z},data.map.props);}
