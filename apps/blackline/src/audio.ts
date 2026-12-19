import { clamp } from './math.ts';

export type RadioStationId = 'off' | 'synthwave' | 'lofi' | 'nightbass';

const RADIO_PATTERNS: Readonly<
  Record<Exclude<RadioStationId, 'off'>, { stepSec: number; wave: OscillatorType; bassWave: OscillatorType; cutoff: number; notes: readonly number[]; bass: readonly number[] }>
> = {
  synthwave: {
    stepSec: 0.24,
    wave: 'sawtooth',
    bassWave: 'triangle',
    cutoff: 1350,
    notes: [220, 261.6, 329.6, 440, 392, 329.6, 261.6, 293.7],
    bass: [110, 110, 87.3, 87.3, 98, 98, 82.4, 82.4],
  },
  lofi: {
    stepSec: 0.42,
    wave: 'sine',
    bassWave: 'sine',
    cutoff: 880,
    notes: [261.6, 329.6, 392, 493.9, 293.7, 349.2, 440, 392],
    bass: [130.8, 130.8, 110, 110, 146.8, 146.8, 98, 98],
  },
  nightbass: {
    stepSec: 0.22,
    wave: 'triangle',
    bassWave: 'sawtooth',
    cutoff: 950,
    notes: [196, 233.1, 293.7, 311.1, 293.7, 233.1, 174.6, 196],
    bass: [65.4, 65.4, 65.4, 77.8, 87.3, 87.3, 73.4, 65.4],
  },
};

export class GameAudio {
  context:AudioContext|null=null; master:GainNode|null=null; noise:AudioBuffer|null=null;volume=.6;
  private windSrc:AudioBufferSourceNode|null=null;private windGain:GainNode|null=null;private windFilter:BiquadFilterNode|null=null;
  private waterSrc:AudioBufferSourceNode|null=null;private waterGain:GainNode|null=null;private waterFilter:BiquadFilterNode|null=null;
  private chimeCooldown=0;
  private engOsc:OscillatorNode|null=null;private engSub:OscillatorNode|null=null;private engFilter:BiquadFilterNode|null=null;private engGain:GainNode|null=null;private skidSrc:AudioBufferSourceNode|null=null;private skidGain:GainNode|null=null;
  private smokeSrc:AudioBufferSourceNode|null=null;private smokeGain:GainNode|null=null;private smokeFilter:BiquadFilterNode|null=null;
  private radioNextBeat=0;private radioStep=0;private radioMaster:GainNode|null=null;
  private tramInvOsc:OscillatorNode|null=null;private tramInvHarm:OscillatorNode|null=null;private tramInvGain:GainNode|null=null;
  private tramRollSrc:AudioBufferSourceNode|null=null;private tramRollFilter:BiquadFilterNode|null=null;private tramRollGain:GainNode|null=null;
  private tramSquealOsc:OscillatorNode|null=null;private tramSquealGain:GainNode|null=null;
  private busEngOsc:OscillatorNode|null=null;private busEngSub:OscillatorNode|null=null;private busEngFilter:BiquadFilterNode|null=null;private busEngGain:GainNode|null=null;
  private busRollSrc:AudioBufferSourceNode|null=null;private busRollGain:GainNode|null=null;
  private sledSrc:AudioBufferSourceNode|null=null;private sledFilter:BiquadFilterNode|null=null;private sledGain:GainNode|null=null;
  private birdCooldown=0;
  private truckEngOsc:OscillatorNode|null=null;private truckEngSub:OscillatorNode|null=null;private truckEngFilter:BiquadFilterNode|null=null;private truckEngGain:GainNode|null=null;
  private truckReverseNextBeep=0;
  private economyMuted=false;
  private windZeroSince=Infinity;private waterZeroSince=Infinity;private sledZeroSince=Infinity;private smokeZeroSince=Infinity;
  private tramZeroSince=Infinity;private busZeroSince=Infinity;private truckZeroSince=Infinity;private vehicleZeroSince=Infinity;
  private burstPool:{filter:BiquadFilterNode;gain:GainNode;panner:StereoPannerNode|null;busyUntil:number}[]=[];
  /** Timers de séquences différées (bips, scans) : annulés au démontage. */
  private timers=new Set<ReturnType<typeof setTimeout>>();
  /** Active ou coupe les boucles audio ambiantes/transports lorsque le mode économie est actif. */
  setEconomyMode(muted:boolean){
    if(this.economyMuted===muted)return;
    this.economyMuted=muted;
    if(muted){
      this.stopWind();this.stopWater();this.stopSled();this.stopSmoke();
      this.stopTram();this.stopBus();this.stopTruck();this.stopVehicle();
    }
  }
  private stopNode(n:{stop?:()=>void;disconnect?:()=>void}|null|undefined){
    if(!n)return;
    try{n.stop?.();}catch{}
    try{n.disconnect?.();}catch{}
  }
  private stopWind(){this.stopNode(this.windSrc);this.stopNode(this.windFilter);this.stopNode(this.windGain);this.windSrc=null;this.windFilter=null;this.windGain=null;this.windZeroSince=Infinity;}
  private stopWater(){this.stopNode(this.waterSrc);this.stopNode(this.waterFilter);this.stopNode(this.waterGain);this.waterSrc=null;this.waterFilter=null;this.waterGain=null;this.waterZeroSince=Infinity;}
  private stopSled(){this.stopNode(this.sledSrc);this.stopNode(this.sledFilter);this.stopNode(this.sledGain);this.sledSrc=null;this.sledFilter=null;this.sledGain=null;this.sledZeroSince=Infinity;}
  private stopSmoke(){this.stopNode(this.smokeSrc);this.stopNode(this.smokeFilter);this.stopNode(this.smokeGain);this.smokeSrc=null;this.smokeFilter=null;this.smokeGain=null;this.smokeZeroSince=Infinity;}
  private stopTram(){this.stopNode(this.tramInvOsc);this.stopNode(this.tramInvHarm);this.stopNode(this.tramInvGain);this.stopNode(this.tramRollSrc);this.stopNode(this.tramRollFilter);this.stopNode(this.tramRollGain);this.stopNode(this.tramSquealOsc);this.stopNode(this.tramSquealGain);this.tramInvOsc=null;this.tramInvHarm=null;this.tramInvGain=null;this.tramRollSrc=null;this.tramRollFilter=null;this.tramRollGain=null;this.tramSquealOsc=null;this.tramSquealGain=null;this.tramZeroSince=Infinity;}
  private stopBus(){this.stopNode(this.busEngOsc);this.stopNode(this.busEngSub);this.stopNode(this.busEngFilter);this.stopNode(this.busEngGain);this.stopNode(this.busRollSrc);this.stopNode(this.busRollGain);this.busEngOsc=null;this.busEngSub=null;this.busEngFilter=null;this.busEngGain=null;this.busRollSrc=null;this.busRollGain=null;this.busZeroSince=Infinity;}
  private stopTruck(){this.stopNode(this.truckEngOsc);this.stopNode(this.truckEngSub);this.stopNode(this.truckEngFilter);this.stopNode(this.truckEngGain);this.truckEngOsc=null;this.truckEngSub=null;this.truckEngFilter=null;this.truckEngGain=null;this.truckZeroSince=Infinity;}
  private stopVehicle(){this.stopNode(this.engOsc);this.stopNode(this.engSub);this.stopNode(this.engFilter);this.stopNode(this.engGain);this.stopNode(this.skidSrc);this.stopNode(this.skidGain);this.engOsc=null;this.engSub=null;this.engFilter=null;this.engGain=null;this.skidSrc=null;this.skidGain=null;this.vehicleZeroSince=Infinity;}
  /** Suspend le contexte audio (pause, menu, arrière-plan) sans le fermer. */
  suspend(){if(this.context&&this.context.state==='running')void this.context.suspend();}
  /** Reprend le contexte audio après une suspension. */
  resume(){if(this.context&&this.context.state==='suspended')void this.context.resume();}
  /** Programmes un effet différé dont l'identifiant est suivi pour annulation. */
  private later(fn:()=>void,ms:number){const id=setTimeout(()=>{this.timers.delete(id);fn();},ms);this.timers.add(id);}
  init(){if(!this.context){this.context=new AudioContext();this.master=this.context.createGain();this.master.gain.value=this.volume;this.master.connect(this.context.destination);const n=this.context.createBuffer(1,this.context.sampleRate,this.context.sampleRate),d=n.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;this.noise=n;const hasPanner=typeof this.context.createStereoPanner==='function';for(let i=0;i<12;i++){const filter=this.context.createBiquadFilter(),gain=this.context.createGain(),panner=hasPanner?this.context.createStereoPanner():null;filter.type='lowpass';gain.gain.value=0;filter.connect(gain);if(panner){gain.connect(panner);panner.connect(this.master);}else gain.connect(this.master);this.burstPool.push({filter,gain,panner,busyUntil:0});}}if(this.context.state==='suspended')void this.context.resume();}
  setVolume(v:number){this.volume=v;if(this.master)this.master.gain.setTargetAtTime(v,this.context!.currentTime,.05);}
  // BL-46 : plafond de voix simultanées (oscillateurs + burst débordants) et culling distance tirs.
  private activeToneVoices=0;
  private readonly maxToneVoices=24;
  private readonly maxShotDistance=120;
  tone(freq:number,duration=.1,type:OscillatorType='sine',gain=.15){
    if(!this.context||!this.master||this.activeToneVoices>=this.maxToneVoices)return;
    const c=this.context,t=c.currentTime,o=c.createOscillator(),g=c.createGain();
    this.activeToneVoices++;
    o.type=type;o.frequency.value=freq;g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);
    o.connect(g);g.connect(this.master);
    o.onended=()=>{this.activeToneVoices=Math.max(0,this.activeToneVoices-1);};
    o.start(t);o.stop(t+duration);
  }
  burst(duration:number,lowpass:number,gain:number,pan=0){if(!this.context||!this.master||!this.noise)return;const c=this.context,t=c.currentTime,s=c.createBufferSource();s.buffer=this.noise;let slot:typeof this.burstPool[number]|null=null;let oldest=this.burstPool[0];for(let i=0;i<this.burstPool.length;i++){const cur=this.burstPool[i];if(cur.busyUntil<=t){slot=cur;break;}if(oldest&&cur.busyUntil<oldest.busyUntil)oldest=cur;}// BL-46 : en cas de saturation du pool, vole la voix la plus ancienne au lieu d'allouer sans borne.
if(!slot)slot=oldest??null;if(slot){slot.busyUntil=t+duration+.02;slot.filter.frequency.cancelScheduledValues(t);slot.filter.frequency.setValueAtTime(lowpass,t);slot.filter.frequency.exponentialRampToValueAtTime(100,t+duration);slot.gain.gain.cancelScheduledValues(t);slot.gain.gain.setValueAtTime(gain,t);slot.gain.gain.exponentialRampToValueAtTime(.0001,t+duration);if(slot.panner)slot.panner.pan.value=clamp(pan,-1,1);s.connect(slot.filter);s.start(t);s.stop(t+duration);}}
  shot(id='ar',distance=0,pan=0,indoor=false){
    // BL-46 : culling distance des tirs lointains (aucune voix créée).
    if(distance>this.maxShotDistance)return;
    const atten=1/(1+distance*.07);
    if(id==='knife'){this.burst(.09,3200,.14,pan);this.tone(420,.055,'triangle',.03);return;}
    const heavy=id==='dmr'||id==='marksman'||id==='revolver'||id==='launcher'||id==='shotgun';
    const rapid=id==='smg'||id==='pdw';
    const tailDur=indoor?.19:(heavy?.36:.24);
    const cutoff=indoor?2800:(heavy?2500:rapid?1850:2200);
    // Couche 1 : claquement supersonique initial
    this.burst(.045,Math.min(4800,cutoff*1.45),(heavy?.42:.3)*atten,pan);
    // Couche 2 : détonation et traîne acoustique (intérieure sèche vs extérieure longue)
    this.burst(tailDur,cutoff,(heavy?.55:.36)*atten,pan);
    // Couche 3 : corps basse fréquence selon le calibre
    const punchFreq=id==='launcher'?54:id==='revolver'?62:id==='marksman'||id==='dmr'?72:rapid?128:88;
    this.tone(punchFreq,heavy?.16:.11,'triangle',(heavy?.28:.18)*atten);
    // Écho urbain discret en extérieur pour tirs puissants à proximité
    if(!indoor&&distance<28&&this.context&&this.master&&heavy){
      const t=this.context.currentTime+.085,o=this.context.createOscillator(),g=this.context.createGain();
      o.type='sine';o.frequency.value=65;g.gain.setValueAtTime(.04*atten,t);g.gain.exponentialRampToValueAtTime(.0001,t+.2);o.connect(g);g.connect(this.master);o.start(t);o.stop(t+.2);
    }
  }
  footstep(sprint=false,surface:'stone'|'snow'|'metal'|'wood'|'water'='stone'){
    const g=sprint?.115:.058;
    if(surface==='snow'){this.burst(.075,1800,g*.95);this.tone(360,.035,'triangle',g*.22);return;}
    if(surface==='metal'){this.burst(.045,900,g*.85);this.tone(285,.065,'square',g*.35);return;}
    if(surface==='wood'){this.burst(.05,520,g*.9);this.tone(135,.06,'sine',g*.45);return;}
    if(surface==='water'){this.burst(.11,2600,g*.95);this.tone(210,.07,'sine',g*.25);return;}
    this.burst(.055,450,g);this.tone(95,.04,'sine',g*.35);
  }
  shellClink(){if(!this.context||!this.master)return;this.tone(2450,.038,'sine',.022);}
  smokeHiss(){this.burst(.45,3800,.14);}
  /** Goupille retirée : claquement métallique sec, avant le geste. */
  grenadePin(){this.burst(.035,5200,.12);this.tone(2200,.08,'sine',.055);}
  /** Froissement du bras et relâchement du projectile. */
  grenadeThrow(){this.burst(.16,1400,.1);this.tone(120,.12,'triangle',.05);}
  /** Souffle continu du fumigène, dosé par la densité au niveau du joueur. */
  updateSmoke(density:number){
    if(!this.context||!this.master||!this.noise||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    if(this.economyMuted||density<=.005){
      if(this.smokeSrc){
        this.smokeGain?.gain.setTargetAtTime(0,t,.12);
        if(this.smokeZeroSince===Infinity)this.smokeZeroSince=t;
        if(this.economyMuted||t-this.smokeZeroSince>=.28)this.stopSmoke();
      }
      return;
    }
    this.smokeZeroSince=Infinity;
    if(!this.smokeSrc){
      const src=c.createBufferSource(),filter=c.createBiquadFilter(),gain=c.createGain();src.buffer=this.noise;src.loop=true;filter.type='bandpass';filter.frequency.value=1650;filter.Q.value=.8;gain.gain.value=0;src.connect(filter);filter.connect(gain);gain.connect(this.master);src.start();this.smokeSrc=src;this.smokeFilter=filter;this.smokeGain=gain;
    }
    this.smokeGain?.gain.setTargetAtTime(clamp(density,0,1)*.07,t,.2);
    this.smokeFilter?.frequency.setTargetAtTime(1500+density*900,t,.25);
  }
  grenadeBounce(distance=0,impact=3){const gain=Math.min(.2,.05+impact*.01)/(1+distance*.09);this.burst(.04,1500,gain);this.tone(180+Math.min(160,impact*14),.05,'triangle',gain*.5);}
  flashbang(){this.burst(.28,4400,.42);this.tone(2950,.85,'sine',.14);}
  armorPlate(){this.tone(185,.08,'triangle',.16);this.tone(960,.045,'square',.06);}
  heartbeat(){this.tone(54,.11,'sine',.15);if(this.context&&this.master){const t=this.context.currentTime+.14,o=this.context.createOscillator(),g=this.context.createGain();o.type='sine';o.frequency.value=48;g.gain.setValueAtTime(.11,t);g.gain.exponentialRampToValueAtTime(.0001,t+.12);o.connect(g);g.connect(this.master);o.start(t);o.stop(t+.12);}}
  reload(){this.burst(.12,3500,.12);this.tone(380,.07,'square',.025);}
  reloadStep(stage:number){if(stage===1){this.burst(.09,1900,.075);this.tone(230,.06,'triangle',.025);}else if(stage===2){this.burst(.12,2600,.1);this.tone(520,.045,'square',.018);}else {this.burst(.075,4800,.085);this.tone(740,.03,'triangle',.03);}}
  hit(head=false){this.tone(head?1300:820,.075,'sine',.2);this.tone(head?2000:1100,.05,'triangle',.08);}
  kill(){this.tone(550,.14,'sine',.12);this.tone(880,.2,'sine',.08);}
  explosion(distance=0,indoor=false){
    const atten=1/(1+distance*.06);
    // Claquement supersonique, détonation, corps basse fréquence et débris.
    this.burst(.055,5200,.55*atten);
    this.burst(indoor?.4:.9,indoor?1700:1150,.7*atten);
    this.tone(42,.8,'sine',.42*atten);
    this.burst(.3,680,.22*atten);
    if(!indoor)this.tone(58,.34,'sine',.1*atten);
  }
  horn(distance=0,heavy=false){const g=clamp(.12/(1+distance*.08),.01,.13);if(heavy){this.tone(185,.28,'sawtooth',g);this.tone(245,.28,'sawtooth',g*.7);}else{this.tone(392,.18,'sawtooth',g);this.tone(494,.18,'sawtooth',g*.7);}}
  /** Bris cristallin de vitre, pare-brise ou bouteille en verre. */
  shatterGlass(distance=0){
    const att=clamp(1/(1+distance*.07),0.04,1);
    this.burst(.11,5600,.34*att);
    this.tone(2850,.09,'triangle',.12*att);
    if(this.context&&this.master){
      const c=this.context,t=c.currentTime;
      for(let i=0;i<3;i++){
        const at=t+.025+i*.032,o=c.createOscillator(),g=c.createGain();
        o.type='sine';o.frequency.value=3200+i*620;
        g.gain.setValueAtTime(.075*att,at);g.gain.exponentialRampToValueAtTime(.0001,at+.095);
        o.connect(g);g.connect(this.master);o.start(at);o.stop(at+.1);
      }
    }
  }
  /** Éclatement sec de céramique, assiette, tasse ou pot en terre cuite. */
  shatterCeramic(distance=0){
    const att=clamp(1/(1+distance*.07),0.04,1);
    this.burst(.085,4200,.32*att);
    this.tone(1620,.075,'triangle',.14*att);
    this.tone(2480,.06,'sine',.09*att);
  }
  /** Claquement électrique d'un phare, feu arrière ou ampoule de lampadaire brisé. */
  glassSpark(distance=0){
    const att=clamp(1/(1+distance*.07),0.04,1);
    this.burst(.06,5200,.24*att);
    this.tone(2150,.065,'sine',.095*att);
    this.tone(155,.11,'sawtooth',.065*att);
  }
  /** Éclat sec de caisse ou mobilier en bois. */
  woodSplinter(distance=0){
    const att=clamp(1/(1+distance*.07),0.04,1);
    this.burst(.12,2400,.3*att);
    this.tone(195,.09,'triangle',.15*att);
  }
  /** Jaillissement d'eau sous pression (borne incendie). */
  waterBurst(distance=0){
    const att=clamp(1/(1+distance*.06),0.04,1);
    this.burst(.28,3600,.26*att);
    this.tone(290,.16,'sine',.07*att);
  }
  /** Gong de tramway authentique (« ding-ding » métallique bitonal). */
  tramBell(distance=0){
    if(!this.context||!this.master)return;
    const atten=clamp(1/(1+distance*.045),0.04,1),c=this.context,t=c.currentTime;
    for(const offset of [0,.19]){
      for(const [freq,amp,dur]of [[1180,.13,.52],[2360,.055,.32],[3540,.025,.2]] as const){
        const o=c.createOscillator(),g=c.createGain();
        o.type='sine';o.frequency.setValueAtTime(freq,t+offset);
        g.gain.setValueAtTime(amp*atten,t+offset);
        g.gain.exponentialRampToValueAtTime(.0001,t+offset+dur);
        o.connect(g);g.connect(this.master);o.start(t+offset);o.stop(t+offset+dur+.02);
      }
    }
  }
  /** Klaxon pneumatique grave de tramway (avertisseur d'urgence). */
  tramHorn(distance=0){
    if(!this.context||!this.master)return;
    const atten=clamp(1/(1+distance*.04),0.04,1),c=this.context,t=c.currentTime;
    for(const [freq,amp]of [[212,.14],[267,.11],[424,.045]] as const){
      const o=c.createOscillator(),f=c.createBiquadFilter(),g=c.createGain();
      o.type='sawtooth';o.frequency.setValueAtTime(freq,t);
      f.type='lowpass';f.frequency.setValueAtTime(920,t);
      g.gain.setValueAtTime(amp*atten,t);
      g.gain.setValueAtTime(amp*atten,t+.36);
      g.gain.exponentialRampToValueAtTime(.0001,t+.52);
      o.connect(f);f.connect(g);g.connect(this.master);o.start(t);o.stop(t+.54);
    }
  }
  /** Ouverture / fermeture pneumatique des portes + triple bip d'avertissement à la fermeture. */
  tramDoor(opening:boolean,distance=0){
    if(!this.context||!this.master)return;
    const atten=clamp(1/(1+distance*.06),0.05,1),c=this.context,t=c.currentTime;
    this.burst(.38,opening?2600:1900,.095*atten);
    if(!opening){
      for(let i=0;i<3;i++){
        const at=t+i*.22,o=c.createOscillator(),g=c.createGain();
        o.type='sine';o.frequency.setValueAtTime(1480,at);
        g.gain.setValueAtTime(.075*atten,at);g.gain.exponentialRampToValueAtTime(.0001,at+.14);
        o.connect(g);g.connect(this.master);o.start(at);o.stop(at+.15);
      }
    }else{
      this.tone(740,.14,'sine',.05*atten);
    }
  }
  /** Jingle d'annonce voyageurs à l'approche d'une station. */
  tramStationChime(){
    if(!this.context||!this.master)return;
    const notes=[523.25,659.25,783.99],c=this.context,t=c.currentTime;
    for(let i=0;i<notes.length;i++){
      const o=c.createOscillator(),g=c.createGain(),at=t+i*.14;
      o.type='sine';o.frequency.setValueAtTime(notes[i],at);
      g.gain.setValueAtTime(.07,at);g.gain.exponentialRampToValueAtTime(.0001,at+.42);
      o.connect(g);g.connect(this.master);o.start(at);o.stop(at+.45);
    }
  }
  /** Sonnerie de croisement routier (feux R24 actifs). */
  tramCrossingBell(distance=0){
    if(!this.context||!this.master)return;
    const atten=clamp(1/(1+distance*.07),0.02,0.8);
    this.tone(1320,.12,'triangle',.045*atten);
  }
  /** Audio continu réaliste du tramway : onduleur électrique VVVF, roulement acier, joints de rail et crissement en courbe. */
  updateTram(opts:{active:boolean;speed:number;throttle:number;braking:boolean;emergency:boolean;curveIntensity:number;distance:number;interior:boolean;railJointHit:boolean}){
    if(!this.context||!this.master||!this.noise||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    const atten=opts.interior?1:clamp(1/(1+opts.distance*.045),0,1);
    if(this.economyMuted||!opts.active||atten<.02){
      if(this.tramInvOsc||this.tramRollSrc||this.tramSquealOsc){
        this.tramInvGain?.gain.setTargetAtTime(0,t,.14);
        this.tramRollGain?.gain.setTargetAtTime(0,t,.14);
        this.tramSquealGain?.gain.setTargetAtTime(0,t,.1);
        if(this.tramZeroSince===Infinity)this.tramZeroSince=t;
        if(this.economyMuted||t-this.tramZeroSince>=.32)this.stopTram();
      }
      return;
    }
    this.tramZeroSince=Infinity;
    if(!this.tramInvOsc){
      const o1=c.createOscillator(),o2=c.createOscillator(),g=c.createGain();
      o1.type='sine';o2.type='triangle';g.gain.value=0;
      o1.connect(g);o2.connect(g);g.connect(this.master);o1.start();o2.start();
      this.tramInvOsc=o1;this.tramInvHarm=o2;this.tramInvGain=g;
    }
    if(!this.tramRollSrc){
      const s=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
      s.buffer=this.noise;s.loop=true;f.type='bandpass';f.frequency.value=180;f.Q.value=1.1;g.gain.value=0;
      s.connect(f);f.connect(g);g.connect(this.master);s.start();
      this.tramRollSrc=s;this.tramRollFilter=f;this.tramRollGain=g;
    }
    if(!this.tramSquealOsc){
      const sq=c.createOscillator(),sg=c.createGain();
      sq.type='sine';sq.frequency.value=2650;sg.gain.value=0;
      sq.connect(sg);sg.connect(this.master);sq.start();
      this.tramSquealOsc=sq;this.tramSquealGain=sg;
    }
    const spd=Math.abs(opts.speed);
    const ratio=clamp(spd/16,0,1);
    const effort=Math.max(Math.abs(opts.throttle),opts.braking?.55:0);
    // Onduleur IGBT / VVVF : glissement harmonique caractéristique des tramways électriques modernes
    const invFreq=135+ratio*580+(opts.braking?-45:0);
    this.tramInvOsc.frequency.setTargetAtTime(invFreq,t,.06);
    this.tramInvHarm!.frequency.setTargetAtTime(invFreq*1.5,t,.06);
    this.tramInvGain!.gain.setTargetAtTime((spd>.15?(.012+effort*.028):0)*atten*(opts.interior?.85:.65),t,.08);
    // Roulement acier sur acier
    this.tramRollFilter!.frequency.setTargetAtTime(140+ratio*420+(opts.emergency?380:0),t,.08);
    this.tramRollGain!.gain.setTargetAtTime((ratio*.065+(opts.emergency&&spd>.4?.09:0))*atten*(opts.interior?.72:1),t,.08);
    // Crissement des boudins de roue dans les virages serrés (R = 14 m)
    const squeal=(opts.curveIntensity>.022&&spd>1.8?clamp((opts.curveIntensity-.02)*14,0,1)*ratio*.028:0)*atten;
    this.tramSquealOsc.frequency.setTargetAtTime(2480+Math.sin(t*7)*90,t,.08);
    this.tramSquealGain!.gain.setTargetAtTime(squeal,t,.07);
    // Claquement rythmique des joints de rail (« tac-tac »)
    if(opts.railJointHit&&spd>1.8){
      const g=.055*atten*clamp(ratio+.25,0,1);
      this.burst(.045,520,g);
      this.tone(86,.045,'triangle',g*.55);
    }
  }
  /** Klaxon grave pneumatique de bus urbain. */
  busHorn(distance=0){
    const att=1/(1+distance*.045);
    this.tone(245,.34,'sawtooth',.085*att);
    this.tone(310,.34,'triangle',.065*att);
  }
  /** Ouverture / fermeture pneumatique des doubles portes de bus + bip de sécurité. */
  busDoor(opening:boolean,distance=0){
    const att=1/(1+distance*.055);
    if(att<.05)return;
    this.burst(.28,opening?1350:1050,.055*att);
    if(!opening){
      this.tone(1120,.09,'sine',.055*att);
      this.later(()=>this.tone(1120,.09,'sine',.055*att),130);
    }
  }
  /** Souffle pneumatique de la suspension à air lors de l'agenouillement PMR. */
  busKneel(down:boolean){
    this.burst(.42,down?780:980,.065);
    this.tone(down?140:185,.28,'sine',.032);
  }
  /** Timbre caractéristique « Arrêt demandé » à bord du bus. */
  busStopRequest(){
    this.tone(880,.13,'sine',.065);
    this.later(()=>this.tone(660,.18,'sine',.055),140);
  }
  /** Tic-tac discret du relais de clignotant en cabine. */
  busIndicatorTick(on:boolean){
    this.tone(on?1450:1120,.018,'square',.018);
  }
  /** Moteur hybride urbain & roulement pneus du bus 12 m. */
  updateBus(opts:{active:boolean;speed:number;throttle:number;braking:boolean;distance:number;interior:boolean}){
    if(!this.context||!this.master||!this.noise||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    const atten=opts.active?1/(1+Math.max(0,opts.distance)*.055):0;
    if(this.economyMuted||!opts.active||atten<.03){
      if(this.busEngOsc||this.busRollSrc){
        this.busEngGain?.gain.setTargetAtTime(0,t,.14);
        this.busRollGain?.gain.setTargetAtTime(0,t,.12);
        if(this.busZeroSince===Infinity)this.busZeroSince=t;
        if(this.economyMuted||t-this.busZeroSince>=.32)this.stopBus();
      }
      return;
    }
    this.busZeroSince=Infinity;
    if(!this.busEngOsc){
      const o=c.createOscillator(),s=c.createOscillator(),f=c.createBiquadFilter(),g=c.createGain();
      o.type='sawtooth';s.type='triangle';f.type='lowpass';f.Q.value=1.8;g.gain.value=0;
      o.connect(f);s.connect(f);f.connect(g);g.connect(this.master);o.start();s.start();
      this.busEngOsc=o;this.busEngSub=s;this.busEngFilter=f;this.busEngGain=g;
    }
    if(!this.busRollSrc){
      const r=c.createBufferSource(),rf=c.createBiquadFilter(),rg=c.createGain();
      r.buffer=this.noise;r.loop=true;rf.type='lowpass';rf.frequency.value=320;rg.gain.value=0;
      r.connect(rf);rf.connect(rg);rg.connect(this.master);r.start();
      this.busRollSrc=r;this.busRollGain=rg;
    }
    const spd=Math.abs(opts.speed);
    const ratio=clamp(spd/15,0,1);
    const load=clamp(opts.throttle,0,1);
    const baseFreq=44+ratio*64+load*28;
    this.busEngOsc.frequency.setTargetAtTime(baseFreq,t,.07);
    this.busEngSub!.frequency.setTargetAtTime(baseFreq*0.5,t,.07);
    this.busEngFilter!.frequency.setTargetAtTime(220+ratio*580+load*340,t,.08);
    this.busEngGain!.gain.setTargetAtTime((.024+load*.034+ratio*.016)*atten*(opts.interior?.72:.95),t,.09);
    this.busRollGain!.gain.setTargetAtTime((ratio*.048+(opts.braking&&spd>.5?.025:0))*atten*(opts.interior?.65:1),t,.09);
  }
  vehicleImpact(distance=0){const att=1/(1+distance*.08);this.burst(.18,480,.38*att);this.tone(72,.22,'triangle',.28*att);}
  ui(){this.tone(920,.05,'sine',.045);}
  /** Moteur procédural (dent de scie + sous-octave filtrées) et crissement de pneus, mis à jour à chaque image de conduite. */
  /** Bruit hydraulique de vérification & vérin du hayon arrière d'un camion. */
  truckTailgate(open:boolean){
    if(!this.context||!this.master)return;
    this.burst(.22,open?620:480,.065);
    this.tone(open?165:210,.26,'triangle',.045);
  }
  /** Bip scanner logistique lors d'un chargement ou d'un dépôt de colis. */
  parcelDeliver(){
    if(!this.context||!this.master)return;
    this.tone(1046.5,.09,'sine',.08);
    this.later(()=>this.tone(1318.5,.14,'sine',.09),95);
  }
  /** Moteur diesel porteur 7,5 t et bip de recul intermittent. */
  updateTruck(o:{active:boolean;speed:number;throttle:number;braking:boolean;reverse:boolean;cargoMoving:boolean;interior:boolean}){
    if(!this.context||!this.master||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    if(this.economyMuted||!o.active){
      if(this.truckEngOsc){
        this.truckEngGain?.gain.setTargetAtTime(0,t,.14);
        if(this.truckZeroSince===Infinity)this.truckZeroSince=t;
        if(this.economyMuted||t-this.truckZeroSince>=.3)this.stopTruck();
      }
      return;
    }
    this.truckZeroSince=Infinity;
    if(!this.truckEngOsc){
      const osc=c.createOscillator(),sub=c.createOscillator(),f=c.createBiquadFilter(),g=c.createGain();
      osc.type='sawtooth';sub.type='triangle';f.type='lowpass';f.Q.value=2.0;g.gain.value=0;
      osc.connect(f);sub.connect(f);f.connect(g);g.connect(this.master);osc.start();sub.start();
      this.truckEngOsc=osc;this.truckEngSub=sub;this.truckEngFilter=f;this.truckEngGain=g;
    }
    const spdNorm=clamp(Math.abs(o.speed)/15.6,0,1);
    const freq=36+spdNorm*88+o.throttle*12;
    this.truckEngOsc.frequency.setTargetAtTime(freq,t,.06);
    this.truckEngSub!.frequency.setTargetAtTime(freq*.5,t,.06);
    this.truckEngFilter!.frequency.setTargetAtTime((o.interior?240:420)+spdNorm*680+o.throttle*240,t,.08);
    this.truckEngGain!.gain.setTargetAtTime((o.interior?.022:.044)+o.throttle*.026+spdNorm*.018,t,.08);
    if(o.reverse&&t>=this.truckReverseNextBeep){
      this.truckReverseNextBeep=t+.68;
      this.tone(940,.22,'sine',o.interior?.04:.075);
    }
  }
  updateVehicle(o:{active:boolean;rpm:number;load:number;motorcycle:boolean;skid:number}){if(!this.context||!this.master||this.context.state!=='running')return;const c=this.context,t=c.currentTime;if(this.economyMuted||!o.active){if(this.engOsc||this.skidSrc){this.engGain?.gain.setTargetAtTime(0,t,.12);this.skidGain?.gain.setTargetAtTime(0,t,.08);if(this.vehicleZeroSince===Infinity)this.vehicleZeroSince=t;if(this.economyMuted||t-this.vehicleZeroSince>=.28)this.stopVehicle();}return;}this.vehicleZeroSince=Infinity;if(!this.engOsc){const osc=c.createOscillator(),sub=c.createOscillator(),f=c.createBiquadFilter(),g=c.createGain();osc.type='sawtooth';sub.type='square';f.type='lowpass';f.Q.value=2.2;g.gain.value=0;osc.connect(f);sub.connect(f);f.connect(g);g.connect(this.master);osc.start();sub.start();this.engOsc=osc;this.engSub=sub;this.engFilter=f;this.engGain=g;}if(!this.skidSrc&&this.noise){const src=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();src.buffer=this.noise;src.loop=true;f.type='bandpass';f.frequency.value=1750;f.Q.value=4;g.gain.value=0;src.connect(f);f.connect(g);g.connect(this.master);src.start();this.skidSrc=src;this.skidGain=g;}const rpm=clamp(o.rpm,0,1),load=clamp(o.load,0,1),freq=(o.motorcycle?58:34)+rpm*(o.motorcycle?175:118);this.engOsc.frequency.setTargetAtTime(freq,t,.05);this.engSub!.frequency.setTargetAtTime(freq/2,t,.05);this.engFilter!.frequency.setTargetAtTime(360+rpm*1500+load*650,t,.06);this.engGain!.gain.setTargetAtTime(.03+load*.045+rpm*.015,t,.08);this.skidGain?.gain.setTargetAtTime(clamp(o.skid,0,1)*.055,t,.05);}
  /** Joue un tintement pentatonique cristallin pour les carillons éoliens. */
  windChime(intensity=.5){
    if(!this.context||!this.master)return;
    const notes=[1046.5,1174.7,1318.5,1568,1760,2093];
    const base=notes[Math.floor(Math.random()*notes.length)];
    const g=clamp(.018*intensity,.004,.032);
    this.tone(base,.95,'sine',g);
    this.tone(base*1.5,.65,'sine',g*.45);
  }
  /** Frottement de glisse sur neige et carving des luges alpines. */
  updateSled(speed:number,carving:boolean){
    if(!this.context||!this.master||!this.noise||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    if(this.economyMuted||speed<=0.4){
      if(this.sledSrc){
        this.sledGain?.gain.setTargetAtTime(0,t,.1);
        if(this.sledZeroSince===Infinity)this.sledZeroSince=t;
        if(this.economyMuted||t-this.sledZeroSince>=.26)this.stopSled();
      }
      return;
    }
    this.sledZeroSince=Infinity;
    if(!this.sledSrc){
      const src=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();
      src.buffer=this.noise;src.loop=true;f.type='bandpass';f.frequency.value=1200;f.Q.value=1.2;g.gain.value=0;
      src.connect(f);f.connect(g);g.connect(this.master);src.start();
      this.sledSrc=src;this.sledFilter=f;this.sledGain=g;
    }
    const norm=clamp(speed/28,0,1);
    this.sledFilter!.frequency.setTargetAtTime(750+norm*1650+(carving?520:0),t,.08);
    this.sledGain!.gain.setTargetAtTime((0.015+norm*0.055)*(carving?1.35:1),t,.08);
  }
  /** Chant d'oiseau discret pour la forêt et la grande volière. */
  natureChirp(pitchMul=1){
    if(!this.context||!this.master)return;
    const f1=1650*pitchMul+Math.random()*550;
    const f2=f1*1.28;
    const c=this.context,t=c.currentTime,o=c.createOscillator(),g=c.createGain();
    o.type='sine';o.frequency.setValueAtTime(f1,t);o.frequency.exponentialRampToValueAtTime(f2,t+.08);o.frequency.exponentialRampToValueAtTime(f1*.95,t+.18);
    g.gain.setValueAtTime(0.0001,t);g.gain.linearRampToValueAtTime(.018,t+.03);g.gain.exponentialRampToValueAtTime(.0001,t+.2);
    o.connect(g);g.connect(this.master);o.start(t);o.stop(t+.21);
  }
  /** Met à jour l'ambiance procédurale spatialisée de BlackWorld (vent léger, fontaines/bassins, carillons, nature). */
  updateBlackworldAmbience(opts:{windStrength:number;fountainProximity:number;chimeProximity:number;natureProximity?:number;indoor:boolean;dt:number}){
    if(!this.context||!this.master||!this.noise||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    const indoorMul=opts.indoor?.18:1;
    const targetWind=this.economyMuted?0:clamp((opts.windStrength-.15)*.024,0,.032)*indoorMul;
    const targetWater=this.economyMuted?0:clamp(opts.fountainProximity*.052,0,.06)*(opts.indoor?.25:1);
    if(targetWind<.0005){
      if(this.windSrc){
        this.windGain?.gain.setTargetAtTime(0,t,.2);
        if(this.windZeroSince===Infinity)this.windZeroSince=t;
        if(this.economyMuted||t-this.windZeroSince>=.45)this.stopWind();
      }
    }else{
      this.windZeroSince=Infinity;
      if(!this.windSrc){
        const ws=c.createBufferSource(),wf=c.createBiquadFilter(),wg=c.createGain();
        ws.buffer=this.noise;ws.loop=true;wf.type='bandpass';wf.frequency.value=340;wf.Q.value=1.6;wg.gain.value=0;
        ws.connect(wf);wf.connect(wg);wg.connect(this.master);ws.start();
        this.windSrc=ws;this.windFilter=wf;this.windGain=wg;
      }
      this.windGain?.gain.setTargetAtTime(targetWind,t,.25);
      this.windFilter?.frequency.setTargetAtTime(260+opts.windStrength*260,t,.25);
    }
    if(targetWater<.0005){
      if(this.waterSrc){
        this.waterGain?.gain.setTargetAtTime(0,t,.18);
        if(this.waterZeroSince===Infinity)this.waterZeroSince=t;
        if(this.economyMuted||t-this.waterZeroSince>=.42)this.stopWater();
      }
    }else{
      this.waterZeroSince=Infinity;
      if(!this.waterSrc){
        const bs=c.createBufferSource(),bf=c.createBiquadFilter(),bg=c.createGain();
        bs.buffer=this.noise;bs.loop=true;bf.type='bandpass';bf.frequency.value=1150;bf.Q.value=0.95;bg.gain.value=0;
        bs.connect(bf);bf.connect(bg);bg.connect(this.master);bs.start();
        this.waterSrc=bs;this.waterFilter=bf;this.waterGain=bg;
      }
      this.waterGain?.gain.setTargetAtTime(targetWater,t,.2);
      this.waterFilter?.frequency.setTargetAtTime(980+Math.sin(t*2.1)*180+opts.fountainProximity*260,t,.2);
    }
    this.chimeCooldown=Math.max(0,this.chimeCooldown-opts.dt);
    if(opts.chimeProximity>.12&&opts.windStrength>.45&&this.chimeCooldown<=0){
      this.windChime(opts.chimeProximity*opts.windStrength);
      this.chimeCooldown=2.4+Math.random()*3.2;
    }
    this.birdCooldown=Math.max(0,this.birdCooldown-opts.dt);
    if((opts.natureProximity??0)>.25&&!opts.indoor&&this.birdCooldown<=0){
      this.natureChirp(0.85+Math.random()*0.4);
      this.birdCooldown=2.8+Math.random()*4.2;
    }
  }
  /** Joue un effet sonore cristallin de téléportation vers la villa. */
  teleportWarp(){
    if(!this.context||!this.master)return;
    const notes=[392,523.25,659.25,783.99,1046.5];
    const c=this.context,t=c.currentTime;
    for(let i=0;i<notes.length;i++){
      const o=c.createOscillator(),g=c.createGain(),at=t+i*.055;
      o.type=i===0?'triangle':'sine';o.frequency.setValueAtTime(notes[i],at);
      g.gain.setValueAtTime(.075,at);g.gain.exponentialRampToValueAtTime(.0001,at+.38);
      o.connect(g);g.connect(this.master);o.start(at);o.stop(at+.38);
    }
    this.burst(.32,1400,.065);
  }
  /** Séquenceur musical procédural WebAudio pour Radio Blackowl FM & Hi-Fi du salon. */
  updateRadio(opts?:{station:RadioStationId;volume:number}){
    if(!this.context||!this.master||this.context.state!=='running')return;
    const c=this.context,t=c.currentTime;
    const station=opts?.station??'off';
    const vol=clamp(opts?.volume??.45,0,1);
    if(!this.radioMaster){
      const g=c.createGain();g.gain.value=0;g.connect(this.master);this.radioMaster=g;
    }
    if(station==='off'||vol<=.01){
      this.radioMaster.gain.setTargetAtTime(0,t,.08);
      return;
    }
    this.radioMaster.gain.setTargetAtTime(vol*.16,t,.08);
    const pat=RADIO_PATTERNS[station];
    if(t<this.radioNextBeat)return;
    if(t-this.radioNextBeat>pat.stepSec*2)this.radioNextBeat=t;
    const idx=this.radioStep++%pat.notes.length;
    const osc=c.createOscillator(),filt=c.createBiquadFilter(),env=c.createGain();
    osc.type=pat.wave;osc.frequency.value=pat.notes[idx];
    filt.type='lowpass';filt.frequency.value=pat.cutoff;
    env.gain.setValueAtTime(.22,t);env.gain.exponentialRampToValueAtTime(.0001,t+pat.stepSec*.92);
    osc.connect(filt);filt.connect(env);env.connect(this.radioMaster);
    osc.start(t);osc.stop(t+pat.stepSec*.95);
    if(idx%2===0){
      const bo=c.createOscillator(),bg=c.createGain();
      bo.type=pat.bassWave;bo.frequency.value=pat.bass[idx];
      bg.gain.setValueAtTime(.26,t);bg.gain.exponentialRampToValueAtTime(.0001,t+pat.stepSec*1.7);
      bo.connect(filt);bo.connect(bg);bg.connect(this.radioMaster);
      bo.start(t);bo.stop(t+pat.stepSec*1.75);
    }
    this.radioNextBeat=t+pat.stepSec;
  }
  /**
   * Ferme le contexte audio.
   *
   * Un `AudioContext` ouvert garde un fil d'exécution et son buffer : sans
   * fermeture, il survit au démontage du jeu. Le contexte est mis à null
   * pour qu'un `init()` ultérieur le rouvre proprement.
   */
  dispose(){
    for(const id of this.timers)clearTimeout(id);this.timers.clear();
    try{this.windSrc?.stop();this.waterSrc?.stop();this.sledSrc?.stop();this.engOsc?.stop();this.engSub?.stop();this.skidSrc?.stop();this.smokeSrc?.stop();this.tramInvOsc?.stop();this.tramInvHarm?.stop();this.tramRollSrc?.stop();this.tramSquealOsc?.stop();this.busEngOsc?.stop();this.busEngSub?.stop();this.busRollSrc?.stop();this.truckEngOsc?.stop();this.truckEngSub?.stop();}catch{/* déjà arrêté */}
    this.sledSrc=null;this.sledFilter=null;this.sledGain=null;
    this.tramInvOsc=null;this.tramInvHarm=null;this.tramInvGain=null;this.tramRollSrc=null;this.tramRollFilter=null;this.tramRollGain=null;this.tramSquealOsc=null;this.tramSquealGain=null;
    this.busEngOsc=null;this.busEngSub=null;this.busEngFilter=null;this.busEngGain=null;this.busRollSrc=null;this.busRollGain=null;
    this.truckEngOsc=null;this.truckEngSub=null;this.truckEngFilter=null;this.truckEngGain=null;
    this.engOsc=null;this.engSub=null;this.engFilter=null;this.engGain=null;this.skidSrc=null;this.skidGain=null;this.smokeSrc=null;this.smokeGain=null;this.smokeFilter=null;
    this.windSrc=null;this.windGain=null;this.windFilter=null;
    this.waterSrc=null;this.waterGain=null;this.waterFilter=null;
    for(const slot of this.burstPool){try{slot.filter.disconnect();slot.gain.disconnect();slot.panner?.disconnect();}catch{}}
    this.burstPool.length=0;
    try{this.radioMaster?.disconnect();}catch{/* déjà déconnecté */}
    this.radioMaster=null;this.radioNextBeat=0;
    if(!this.context)return;const context=this.context;this.context=null;this.master=null;this.noise=null;try{void context.close();}catch{/* un contexte déjà fermé ne doit pas faire échouer le démontage */}
  }
}
