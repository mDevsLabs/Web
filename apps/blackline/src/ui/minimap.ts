import type { HUDData } from '../game.ts';
import { PIER_XS, ZOO_ENCLOSURES } from '../blackworld/biome-layouts.ts';
import { getBlackowlCity } from '../blackworld/city-generator.ts';
import { BLACKOWL_HALF, CITY_HALF, CITY_SIZE } from '../blackworld/districts.ts';
import { ALPINE_POND_CENTER, forestStreamCenterX, SLED_TRACKS } from '../blackworld/terrain.ts';
import { distance,visible } from '../math.ts';
import { buildingLadder } from '../traversal.ts';
import type { UI } from '../ui.ts';

function visibleForRadar(a:HUDData['actors'][number],p:HUDData['player'],d:HUDData){return visible({x:p.x,y:p.y+1.6,z:p.z},{x:a.x,y:a.y+1.6,z:a.z},d.map.props);}

export function drawMinimap(this:UI,data:HUDData):void{
  if(!this.minimap)return;
  const ctx=this.minimap.getContext('2d')!,w=280,h=230;
  ctx.fillStyle='#101b19e8';
  ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#75917e1e';
  ctx.lineWidth=1;
  for(let i=0;i<w;i+=24){ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i,h);ctx.stroke();}
  for(let i=0;i<h;i+=24){ctx.beginPath();ctx.moveTo(0,i);ctx.lineTo(w,i);ctx.stroke();}

  // Mode monde ouvert Blackowl : radar dynamique centré sur le joueur (fenêtre ~170 m)
  if(data.blackworld){
    const bw=data.blackworld;
    const scale=1.45;
    const px=(x:number)=>w/2+(x-data.player.x)*scale;
    const pz=(z:number)=>h/2+(z-data.player.z)*scale;
    const city=getBlackowlCity();

    // 4 grands biomes périphériques en arrière-plan du radar
    // Lac Nord (z ∈ [-850, -500], pleine largeur)
    ctx.fillStyle='#1c5f85cc';
    ctx.fillRect(px(-BLACKOWL_HALF),pz(-BLACKOWL_HALF),BLACKOWL_HALF*2*scale,(BLACKOWL_HALF-CITY_HALF)*scale);
    // Îles & 5 pontons du Lac Nord
    ctx.fillStyle='#457a49cc';
    for(const [ix,iz] of [[-210,-705],[215,-690]] as const){
      ctx.beginPath();ctx.arc(px(ix),pz(iz),34*scale,0,Math.PI*2);ctx.fill();
    }
    ctx.fillStyle='#b8844c';
    for(const pierX of PIER_XS){
      ctx.fillRect(px(pierX-2.7),pz(-562),5.4*scale,46*scale);
    }
    // Forêt Est (x ∈ [+500, +850])
    ctx.fillStyle='#244b28aa';
    ctx.fillRect(px(CITY_HALF),pz(-CITY_HALF),(BLACKOWL_HALF-CITY_HALF)*scale,CITY_SIZE*scale);
    ctx.strokeStyle='#2f84a8bb';ctx.lineWidth=Math.max(3,8*scale);
    ctx.beginPath();
    for(let sz=-480;sz<=480;sz+=40){
      const sx=forestStreamCenterX(sz);
      if(sz===-480)ctx.moveTo(px(sx),pz(sz));else ctx.lineTo(px(sx),pz(sz));
    }
    ctx.stroke();
    // Montagnes Ouest (x ∈ [-850, -500])
    ctx.fillStyle='#8db2c966';
    ctx.fillRect(px(-BLACKOWL_HALF),pz(-CITY_HALF),(BLACKOWL_HALF-CITY_HALF)*scale,CITY_SIZE*scale);
    ctx.fillStyle='#8ee3ff99';
    ctx.beginPath();ctx.arc(px(ALPINE_POND_CENTER.x),pz(ALPINE_POND_CENTER.z),ALPINE_POND_CENTER.r*scale,0,Math.PI*2);ctx.fill();
    for(const tr of SLED_TRACKS){
      ctx.strokeStyle=tr.id==='lynx'?'#38cfffbb':'#ff773bbb';
      ctx.lineWidth=Math.max(2,4.5*scale);
      ctx.beginPath();
      tr.points.forEach((pt,idx)=>idx===0?ctx.moveTo(px(pt.x),pz(pt.z)):ctx.lineTo(px(pt.x),pz(pt.z)));
      ctx.stroke();
    }
    // Bio-Zoo Sud (z ∈ [+500, +850], pleine largeur)
    ctx.fillStyle='#45543e99';
    ctx.fillRect(px(-BLACKOWL_HALF),pz(CITY_HALF),BLACKOWL_HALF*2*scale,(BLACKOWL_HALF-CITY_HALF)*scale);
    for(const enc of ZOO_ENCLOSURES){
      ctx.fillStyle=enc.fenceStyle==='glass'?'#aee6f744':enc.fenceStyle==='aquarium'?'#38b5d466':enc.fenceStyle==='aviary'?'#4e854655':'#917a5455';
      ctx.fillRect(px(enc.minX),pz(enc.minZ),(enc.maxX-enc.minX)*scale,(enc.maxZ-enc.minZ)*scale);
      ctx.strokeStyle='#d6c59f99';ctx.lineWidth=1;
      ctx.strokeRect(px(enc.minX),pz(enc.minZ),(enc.maxX-enc.minX)*scale,(enc.maxZ-enc.minZ)*scale);
    }

    // Réseau routier orthogonal + 5 ronds-points majeurs
    ctx.fillStyle='#72877e38';
    for(const r of city.roads){
      const rx=px(r.x-r.w/2),rz=pz(r.z-r.d/2),rw=r.w*scale,rd=r.d*scale;
      if(rx+rw<0||rx>w||rz+rd<0||rz>h)continue;
      ctx.fillRect(rx,rz,rw,rd);
    }
    for(const rb of city.roundabouts){
      const rx=px(rb.x),rz=pz(rb.z),or=rb.outerRadius*scale,ir=rb.islandRadius*scale;
      if(rx+or<0||rx-or>w||rz+or<0||rz-or>h)continue;
      ctx.fillStyle='#7c948a48';
      ctx.beginPath();ctx.arc(rx,rz,or,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#4f8f54aa';
      ctx.beginPath();ctx.arc(rx,rz,ir,0,Math.PI*2);ctx.fill();
      if(rb.hasFountain){
        ctx.fillStyle='#58d6f0cc';
        ctx.beginPath();ctx.arc(rx,rz,Math.max(2,ir*0.48),0,Math.PI*2);ctx.fill();
      }
    }

    // Places & complexes sportifs / parcs
    ctx.fillStyle='#8ea39633';
    for(const pl of city.plazas){
      const plx=px(pl.x-pl.w/2),plz=pz(pl.z-pl.d/2),plw=pl.w*scale,pld=pl.d*scale;
      if(plx+plw<0||plx>w||plz+pld<0||plz>h)continue;
      ctx.fillRect(plx,plz,plw,pld);
    }
    for(const rz of city.recreationZones){
      const rx=px(rz.x-rz.w/2),rzp=pz(rz.z-rz.d/2),rw=rz.w*scale,rd=rz.d*scale;
      if(rx+rw<0||rx>w||rzp+rd<0||rzp>h)continue;
      ctx.fillStyle=rz.kind==='football_stadium'?'#3ca64a88':rz.kind==='basketball_court'?'#d9763c77':rz.kind==='handball_court'?'#3d88c977':rz.kind==='playground'?'#e6b84c66':'#468f4a44';
      ctx.fillRect(rx,rzp,rw,rd);
    }

    // Bâtiments proches (visitable vs skyline)
    for(const b of data.map.props){
      if(b.kind!=='building')continue;
      if(Math.abs(b.x-data.player.x)>120||Math.abs(b.z-data.player.z)>100)continue;
      const rw=b.w*scale,rd=b.d*scale,rx=px(b.x-b.w/2),rz=pz(b.z-b.d/2);
      if(!b.enterable){
        ctx.fillStyle='#5c706b55';
      }else if(b.archetype==='shop'||b.archetype==='armory'||b.archetype==='fashion_shop'||b.archetype==='tech_store'||b.archetype==='hq_tower'||b.archetype==='bank_bw'){
        ctx.fillStyle='#e6c15cbb';
      }else if(b.archetype==='metro_station'){
        ctx.fillStyle='#52e6ffbb';
      }else if(b.archetype==='cinema'||b.archetype==='arcade_club'){
        ctx.fillStyle='#ff6b9bbb';
      }else if(b.archetype==='clinic'||b.archetype==='pharmacy'){
        ctx.fillStyle='#63f0a4bb';
      }else if(b.archetype==='restaurant'||b.archetype==='bakery_cafe'||b.archetype==='hotel'||b.archetype==='construction'){
        ctx.fillStyle='#ffb95cbb';
      }else if(b.archetype==='police_hq'||b.archetype==='fire_station'){
        ctx.fillStyle='#f57653bb';
      }else if(b.archetype==='player_house'){
        ctx.fillStyle='#52e6c8cc';
      }else{
        ctx.fillStyle='#79c8e8aa';
      }
      ctx.fillRect(rx,rz,rw,rd);
      ctx.strokeStyle='#a8bfae66';
      ctx.strokeRect(rx,rz,rw,rd);
    }

    // Tracés Tramway Ligne T1 (Rouge) & Ligne T2 Express (Ambre), 20 arrêts et rames en direct
    const tramNet=city.tramNetwork;
    if(tramNet){
      for(const line of Object.values(tramNet.lines)){
        if(line.mapPolyline.length<2)continue;
        ctx.save();
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.beginPath();
        for(let i=0;i<line.mapPolyline.length;i++){
          const pt=line.mapPolyline[i];
          if(i===0)ctx.moveTo(px(pt.x),pz(pt.z));
          else ctx.lineTo(px(pt.x),pz(pt.z));
        }
        ctx.strokeStyle='#ffffff66';
        ctx.lineWidth=4.2;
        ctx.stroke();
        ctx.strokeStyle=line.meta.colorHex;
        ctx.lineWidth=2.3;
        ctx.stroke();
        ctx.restore();
      }

      for(const st of tramNet.allStops){
        const sx=px(st.x),sz=pz(st.z);
        if(sx<-12||sx>w+12||sz<-12||sz>h+12)continue;
        const col=tramNet.lines[st.lineId].meta.colorHex;
        if(st.isTerminus){
          ctx.fillStyle=col;
          ctx.fillRect(sx-4.5,sz-4.5,9,9);
          ctx.strokeStyle='#ffffff';
          ctx.lineWidth=1.5;
          ctx.strokeRect(sx-4.5,sz-4.5,9,9);
        }else{
          ctx.fillStyle='#ffffff';
          ctx.beginPath();
          ctx.arc(sx,sz,3.1,0,Math.PI*2);
          ctx.fill();
          ctx.strokeStyle=col;
          ctx.lineWidth=1.6;
          ctx.stroke();
        }
      }
    }
    if(bw.trams?.length){
      for(const tr of bw.trams){
        const tx=px(tr.x),tz=pz(tr.z);
        if(tx<-14||tx>w+14||tz<-14||tz>h+14)continue;
        ctx.save();
        ctx.translate(tx,tz);
        ctx.rotate(-tr.yaw);
        ctx.fillStyle=tr.isPlayer?'#46f0d2':tr.isDepotParked?'#9eb4c2':tr.lineId==='T2'?'#fbbf24':tr.lineId==='T3'?'#06b6d4':'#ff4d5a';
        ctx.strokeStyle=tr.isPlayer?'#0b1817':'#ffffff';
        ctx.lineWidth=1.2;
        ctx.fillRect(-2.4,-6.5,4.8,13);
        ctx.strokeRect(-2.4,-6.5,4.8,13);
        ctx.restore();
      }
    }

    // Réseau Bus Lignes B1 (Bleu), B2 (Vert) & B3 (Violet 4 Biomes), 30 arrêts/gares et bus en direct
    const busNet=city.busNetwork;
    if(busNet){
      for(const [lineId,color] of [['B1','#1d7afc'],['B2','#1db978'],['B3','#9333ea']] as const){
        const poly=busNet.mapPolylines[lineId];
        if(!poly||poly.length<2)continue;
        ctx.save();
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.beginPath();
        for(let i=0;i<poly.length;i++){
          const pt=poly[i];
          if(i===0)ctx.moveTo(px(pt.x),pz(pt.z));
          else ctx.lineTo(px(pt.x),pz(pt.z));
        }
        ctx.strokeStyle='#ffffff44';
        ctx.lineWidth=3.4;
        ctx.stroke();
        ctx.strokeStyle=color;
        ctx.lineWidth=1.9;
        ctx.stroke();
        ctx.restore();
      }
      for(const st of busNet.stops){
        const sx=px(st.x),sz=pz(st.z);
        if(sx<-12||sx>w+12||sz<-12||sz>h+12)continue;
        const col=st.lineId==='B1'?'#1d7afc':st.lineId==='B2'?'#1db978':'#9333ea';
        if(st.isStation){
          ctx.fillStyle=col;
          ctx.fillRect(sx-4.2,sz-4.2,8.4,8.4);
          ctx.strokeStyle='#ffffff';
          ctx.lineWidth=1.4;
          ctx.strokeRect(sx-4.2,sz-4.2,8.4,8.4);
        }else{
          ctx.fillStyle='#ffffff';
          ctx.beginPath();
          ctx.arc(sx,sz,2.6,0,Math.PI*2);
          ctx.fill();
          ctx.strokeStyle=col;
          ctx.lineWidth=1.5;
          ctx.stroke();
        }
      }
    }
    if(bw.buses?.length){
      for(const b of bw.buses){
        const bx=px(b.x),bz=pz(b.z);
        if(bx<-14||bx>w+14||bz<-14||bz>h+14)continue;
        ctx.save();
        ctx.translate(bx,bz);
        ctx.rotate(-b.yaw);
        ctx.fillStyle=b.isPlayer?'#46f0d2':b.isStationParked?'#9eb4c2':b.lineId==='B1'?'#3b8eff':b.lineId==='B2'?'#26d18a':'#a855f7';
        ctx.strokeStyle=b.isPlayer?'#0b1817':'#ffffff';
        ctx.lineWidth=1.1;
        ctx.fillRect(-2.1,-4.8,4.2,9.6);
        ctx.strokeRect(-2.1,-4.8,4.2,9.6);
        ctx.restore();
      }
    }

    // Réseau Métro Lignes M1 (Magenta), M2 (Or) & M3 (Émeraude), stations & rames temps réel
    const metroNet=city.metroNetwork;
    if(metroNet){
      for(const line of Object.values(metroNet.lines)){
        if(line.mapPolyline.length<2)continue;
        ctx.save();
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.setLineDash([5,3]);
        ctx.beginPath();
        for(let i=0;i<line.mapPolyline.length;i++){
          const pt=line.mapPolyline[i];
          if(i===0)ctx.moveTo(px(pt.x),pz(pt.z));
          else ctx.lineTo(px(pt.x),pz(pt.z));
        }
        ctx.strokeStyle='#0a0f14aa';
        ctx.lineWidth=4.4;
        ctx.stroke();
        ctx.strokeStyle=line.meta.colorHex;
        ctx.lineWidth=2.5;
        ctx.stroke();
        ctx.restore();
      }
      for(const st of metroNet.allStations){
        const sx=px(st.portalX),sz=pz(st.portalZ);
        if(sx<-14||sx>w+14||sz<-14||sz>h+14)continue;
        const col=metroNet.lines[st.lineId].meta.colorHex;
        ctx.fillStyle=st.isHub?'#ffffff':col;
        ctx.beginPath();
        ctx.arc(sx,sz,st.isHub?4.4:3.2,0,Math.PI*2);
        ctx.fill();
        ctx.strokeStyle=st.isHub?'#0b1116':'#ffffff';
        ctx.lineWidth=1.6;
        ctx.stroke();
      }
    }
    if(bw.metros?.length){
      for(const m of bw.metros){
        const mx=px(m.x),mz=pz(m.z);
        if(mx<-14||mx>w+14||mz<-14||mz>h+14)continue;
        ctx.save();
        ctx.translate(mx,mz);
        ctx.rotate(-m.yaw);
        ctx.fillStyle=m.isPlayer?'#46f0d2':m.lineId==='M1'?'#ec4899':m.lineId==='M2'?'#eab308':'#10b981';
        ctx.strokeStyle='#ffffff';
        ctx.lineWidth=1.1;
        ctx.fillRect(-2.5,-7.2,5.0,14.4);
        ctx.strokeRect(-2.5,-7.2,5.0,14.4);
        ctx.restore();
      }
    }

    // Réseau logistique : itinéraire GPS livraison, Hub Port-Aigue, cibles colis & camions
    if(bw.logisticsRoute?.length>=2){
      ctx.save();
      ctx.strokeStyle='#f59e0bdd';
      ctx.lineWidth=2.6;
      ctx.setLineDash([5,4]);
      ctx.beginPath();
      for(let i=0;i<bw.logisticsRoute.length;i++){
        const pt=bw.logisticsRoute[i];
        if(i===0)ctx.moveTo(px(pt.x),pz(pt.z));
        else ctx.lineTo(px(pt.x),pz(pt.z));
      }
      ctx.stroke();
      ctx.restore();
    }
    if(bw.warehouseHub){
      const wx=px(bw.warehouseHub.x),wz=pz(bw.warehouseHub.z);
      if(wx>-18&&wx<w+18&&wz>-18&&wz<h+18){
        ctx.save();
        ctx.fillStyle='#0ea5e9';
        ctx.strokeStyle='#ffffff';
        ctx.lineWidth=1.4;
        ctx.fillRect(wx-4.5,wz-4.5,9,9);
        ctx.strokeRect(wx-4.5,wz-4.5,9,9);
        ctx.restore();
      }
    }
    if(bw.logisticsStops?.length){
      for(const st of bw.logisticsStops){
        const sx=px(st.x),sz=pz(st.z);
        if(sx<-14||sx>w+14||sz<-14||sz>h+14)continue;
        ctx.save();
        ctx.fillStyle=st.kind==='urgent'?'#22d3ee':st.kind==='fragile'?'#f59e0b':'#fde047';
        ctx.strokeStyle='#0f172a';
        ctx.lineWidth=1.2;
        ctx.beginPath();
        ctx.arc(sx,sz,4.2,0,Math.PI*2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    if(bw.trucks?.length){
      for(const tr of bw.trucks){
        const tx=px(tr.x),tz=pz(tr.z);
        if(tx<-14||tx>w+14||tz<-14||tz>h+14)continue;
        ctx.save();
        ctx.translate(tx,tz);
        ctx.rotate(-tr.yaw);
        ctx.fillStyle=tr.isPlayer?'#46f0d2':tr.isParkedAtDock?'#94a3b8':tr.isNpc?'#f59e0b':'#38bdf8';
        ctx.strokeStyle=tr.isPlayer?'#0b1817':'#ffffff';
        ctx.lineWidth=1.1;
        ctx.fillRect(-1.8,-3.9,3.6,7.8);
        ctx.strokeRect(-1.8,-3.9,3.6,7.8);
        ctx.restore();
      }
    }

    // Chemin routier permanent & marqueur dédié vers la Villa du joueur
    if(bw.homePos){
      if(bw.showHomeRoute&&bw.homeRoute?.length){
        ctx.save();
        ctx.strokeStyle='#38e8c6d8';
        ctx.lineWidth=2.4;
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.beginPath();
        ctx.moveTo(w/2,h/2);
        for(const pt of bw.homeRoute){
          ctx.lineTo(px(pt.x),pz(pt.z));
        }
        ctx.stroke();
        ctx.restore();
      }
      const rawHx=px(bw.homePos.x),rawHz=pz(bw.homePos.z);
      const hxClamped=Math.max(14,Math.min(w-14,rawHx));
      const hzClamped=Math.max(14,Math.min(h-14,rawHz));
      const distHome=Math.round(Math.hypot(bw.homePos.x-data.player.x,bw.homePos.z-data.player.z));
      ctx.save();
      ctx.translate(hxClamped,hzClamped);
      ctx.fillStyle='#0c1a18ee';
      ctx.strokeStyle='#38e8c6';
      ctx.lineWidth=1.8;
      ctx.beginPath();
      ctx.arc(0,0,8.5,0,Math.PI*2);
      ctx.fill();
      ctx.stroke();
      // Silhouette de maison (toit + façade)
      ctx.fillStyle='#38e8c6';
      ctx.beginPath();
      ctx.moveTo(0,-5.2);
      ctx.lineTo(5,-0.8);
      ctx.lineTo(3.4,-0.8);
      ctx.lineTo(3.4,4.2);
      ctx.lineTo(-3.4,4.2);
      ctx.lineTo(-3.4,-0.8);
      ctx.lineTo(-5,-0.8);
      ctx.closePath();
      ctx.fill();
      if(distHome>15){
        ctx.font='bold 8px monospace';
        ctx.textAlign='center';
        ctx.fillStyle='#c8fff3';
        ctx.fillText(`${distHome}m`,0,16);
      }
      ctx.restore();
    }

    // Balise dorée de mission active
    if(bw.mission?.targetPos){
      const mx=Math.max(12,Math.min(w-12,px(bw.mission.targetPos.x)));
      const mz=Math.max(12,Math.min(h-12,pz(bw.mission.targetPos.z)));
      ctx.save();
      ctx.setLineDash([4,4]);
      ctx.strokeStyle='#f2c95499';
      ctx.lineWidth=1.5;
      ctx.beginPath();
      ctx.moveTo(w/2,h/2);
      ctx.lineTo(mx,mz);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle='#f2c954';
      ctx.lineWidth=2;
      ctx.beginPath();
      ctx.arc(mx,mz,6.5,0,Math.PI*2);
      ctx.stroke();
      ctx.fillStyle='#f2c954';
      ctx.beginPath();
      ctx.arc(mx,mz,2.6,0,Math.PI*2);
      ctx.fill();
    }

    // Balise GPS placée sur la carte [M]
    if(bw.gpsTarget){
      const gx=Math.max(12,Math.min(w-12,px(bw.gpsTarget.x)));
      const gz=Math.max(12,Math.min(h-12,pz(bw.gpsTarget.z)));
      ctx.save();
      ctx.setLineDash([4,4]);
      ctx.strokeStyle='#46e8c888';
      ctx.lineWidth=1.4;
      ctx.beginPath();
      ctx.moveTo(w/2,h/2);
      ctx.lineTo(gx,gz);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle='#46e8c8';
      ctx.lineWidth=2;
      ctx.beginPath();
      ctx.arc(gx,gz,6.5,0,Math.PI*2);
      ctx.stroke();
      ctx.fillStyle='#46e8c8';
      ctx.beginPath();
      ctx.arc(gx,gz,2.4,0,Math.PI*2);
      ctx.fill();
    }

    // PNJ par rôle : citoyens discrets (cercles ivoire), sécurité cyan, alliés verts, ennemis/hostiles en losange contrasté
    for(const n of bw.npcs){
      if(!n.alive)continue;
      const nx=px(n.x),nz=pz(n.z);
      if(nx<4||nx>w-4||nz<4||nz>h-4)continue;
      if(n.role==='enemy'||n.posture==='hostile'){
        const r=n.posture==='hostile'?4.2:3.6;
        ctx.fillStyle=n.posture==='hostile'?'#ff4430':'#f5a63d';
        ctx.strokeStyle='#0c1016';
        ctx.lineWidth=1.35;
        ctx.beginPath();
        ctx.moveTo(nx,nz-r);
        ctx.lineTo(nx+r,nz);
        ctx.lineTo(nx,nz+r);
        ctx.lineTo(nx-r,nz);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        continue;
      }
      ctx.fillStyle=n.role==='citizen'?'rgba(218,224,218,0.78)':n.role==='defender'?'#4fd9ff':'#6ae8b0';
      ctx.beginPath();
      ctx.arc(nx,nz,n.role==='citizen'?2.0:2.6,0,Math.PI*2);
      ctx.fill();
    }

    // Flèche joueur au centre
    ctx.save();
    ctx.translate(w/2,h/2);
    ctx.rotate(-data.player.yaw);
    ctx.fillStyle='#d2e9a2';
    ctx.beginPath();
    ctx.moveTo(0,-6.5);
    ctx.lineTo(-4.5,4.5);
    ctx.lineTo(0,2);
    ctx.lineTo(4.5,4.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle='#d2e9a218';
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.arc(0,0,34,-Math.PI*.67,-Math.PI*.33);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  // Mode arène classique (comportement historique inchangé)
  const s=Math.min((w-20)/data.map.width,(h-20)/data.map.depth);
  const px=(x:number)=>w/2+x*s,pz=(z:number)=>h/2+z*s;
  ctx.strokeStyle='#8b9b8260';ctx.strokeRect(px(-data.map.width/2),pz(-data.map.depth/2),data.map.width*s,data.map.depth*s);
  for(const b of data.map.props){if(b.y!==undefined)continue;ctx.fillStyle=b.kind==='building'?'#6885787c':'#6b8b7855';ctx.fillRect(px(b.x-b.w/2),pz(b.z-b.d/2),b.w*s,b.d*s);ctx.strokeStyle='#8ca18a77';ctx.strokeRect(px(b.x-b.w/2),pz(b.z-b.d/2),b.w*s,b.d*s);}
  for(const b of data.map.props){if(b.kind!=='building')continue;const l=buildingLadder(b);ctx.fillStyle='#d2e8a8';ctx.fillRect(px(l.x)-2,pz(l.z)-3,4,6);}
  if(this.config.mode==='domination'||this.config.mode==='hardpoint')for(const [i,o]of data.objectives.entries()){if(this.config.mode==='hardpoint'&&i!==data.pointIndex)continue;ctx.fillStyle=o.owner===0?'#c5dd95':o.owner===1?'#e89172':'#bfd0ca';ctx.font='bold 10px monospace';ctx.textAlign='center';ctx.fillText(o.id,px(o.x),pz(o.z)+3);ctx.strokeStyle=ctx.fillStyle;ctx.beginPath();ctx.arc(px(o.x),pz(o.z),9,0,7);ctx.stroke();}
  for(const s of data.supplies){if(s.readyAt>data.elapsed)continue;ctx.fillStyle=s.kind==='medical'?'#e7b6a2':'#b4cf8b';ctx.fillRect(px(s.x)-2,pz(s.z)-2,4,4);}
  for(const a of data.actors){if(!a.alive||a.player)continue;if(a.team===1&&!data.uavActive&&(distance(a,data.player)>26||!visibleForRadar(a,data.player,data)))continue;ctx.fillStyle=a.team===0?'#9eb6ae':'#e78968';ctx.beginPath();ctx.arc(px(a.x),pz(a.z),a.team===0?2:data.uavActive?3:2.5,0,7);ctx.fill();}
  ctx.save();ctx.translate(px(data.player.x),pz(data.player.z));ctx.rotate(-data.player.yaw);ctx.fillStyle='#d2e9a2';ctx.beginPath();ctx.moveTo(0,-6);ctx.lineTo(-4,4);ctx.lineTo(0,2);ctx.lineTo(4,4);ctx.closePath();ctx.fill();ctx.fillStyle='#d2e9a214';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,30,-Math.PI*.67,-Math.PI*.33);ctx.closePath();ctx.fill();ctx.restore();
}
