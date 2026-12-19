// Pure VSync RAF pacing: avoids setTimeout phase drift on 120/144 Hz screens
// while maintaining exact sub-refresh targets (menu 15 FPS, pause 8 FPS, economy 30 FPS).
export class FramePacer {
  deadline=0;limit=0;
  reset(){this.deadline=0;this.limit=0;}
  due(now:number,fps:number){if(this.limit!==fps){this.limit=fps;this.deadline=now;}return now+.75>=this.deadline;}
  rendered(now:number){const interval=1000/this.limit;this.deadline+=interval;if(this.deadline<now-interval)this.deadline=now+interval;}
  /** BL-47 : en cadence basse (menu/batterie), laisse dormir le thread jusqu'à ~24 ms avant l'échéance. */
  delay(now:number){if(this.limit<=0||this.limit>32)return 0;const remain=this.deadline-now;return remain>24?Math.min(60,Math.floor(remain-12)):0;}
}
