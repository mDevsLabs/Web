// Pure VSync RAF pacing: avoids setTimeout phase drift on 120/144 Hz screens
// while maintaining exact sub-refresh targets (menu 15 FPS, pause 8 FPS, economy 30 FPS).
export class FramePacer {
  deadline=0;limit=0;
  reset(){this.deadline=0;this.limit=0;}
  due(now:number,fps:number){if(this.limit!==fps){this.limit=fps;this.deadline=now;}return now+.75>=this.deadline;}
  rendered(now:number){const interval=1000/this.limit;this.deadline+=interval;if(this.deadline<now-interval)this.deadline=now+interval;}
  delay(_now:number){return 0;}
}
