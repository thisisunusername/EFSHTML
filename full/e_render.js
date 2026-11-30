/* ================= 画布基础 ================= */
var cv = document.getElementById('cv');
var ctx = cv.getContext('2d');
var CW = 360, CH = 640, DPR = 1;

/* 世界坐标约定：格子(ix,iy) 的中心 = (ix+0.5, iy+0.5)，全项目统一 */
function resize(){
  DPR = Math.min(window.devicePixelRatio||1, 2);
  CW = window.innerWidth || 360;
  CH = window.innerHeight || 640;
  cv.width = Math.floor(CW*DPR);
  cv.height = Math.floor(CH*DPR);
  cv.style.width = CW+'px';
  cv.style.height = CH+'px';
  ctx.setTransform(DPR,0,0,DPR,0,0);
  mapCache.key='';
}

/* ================= 静态地图缓存 ================= */
var mapCache = {key:'', cv:null, w:0, h:0};

function buildMapCache(f, px){
  var w = Math.max(1, Math.round(f.w*px));
  var h = Math.max(1, Math.round(f.h*px));
  var c = document.createElement('canvas');
  c.width=w; c.height=h;
  var g = c.getContext('2d');
  var sx = w/f.w, sy = h/f.h;
  var MC = themeMapColors();

for(var y=0;y<f.h;y++){
     for(var x=0;x<f.w;x++){
       if(f.g[y][x]===1) continue;
       g.fillStyle = ((x+y)%2===0) ? MC.floorA : MC.floorB;
       g.fillRect(x*sx, y*sy, sx+0.7, sy+0.7);
     }
   }
   /* 地面格线：把地砖一格一格分清楚（跳过一回合时按格计算才看得懂） */
   g.strokeStyle=MC.grid;
   g.lineWidth=1;
   for(var gy=0;gy<=f.h;gy++){
     g.beginPath(); g.moveTo(0, Math.round(gy*sy)+.5); g.lineTo(w, Math.round(gy*sy)+.5); g.stroke();
   }
   for(var gx=0;gx<=f.w;gx++){
     g.beginPath(); g.moveTo(Math.round(gx*sx)+.5, 0); g.lineTo(Math.round(gx*sx)+.5, h); g.stroke();
   }
  for(var i=0;i<f.rooms.length;i++){
    var r=f.rooms[i];
    g.fillStyle = r.safe==='class' ? MC.roomClass
                 : r.safe==='toilet'? MC.roomToilet
                 : MC.roomOther;
    g.fillRect((r.x0-1)*sx,(r.y0-1)*sy,(r.x1-r.x0+2)*sx,(r.y1-r.y0+2)*sy);
  }
  for(var yy=0;yy<f.h;yy++){
    for(var xx=0;xx<f.w;xx++){
if(f.g[yy][xx]!==1) continue;
       g.fillStyle = ((xx+yy)%2===0) ? MC.wallA : MC.wallB;
       g.fillRect(xx*sx, yy*sy, sx+0.7, sy+0.7);
       g.strokeStyle=MC.wallEdge;
      g.lineWidth=1;
      g.strokeRect(xx*sx+.5, yy*sy+.5, Math.max(1,sx-1), Math.max(1,sy-1));
    }
  }
  g.textAlign='center'; g.textBaseline='middle';
  for(var k=0;k<f.rooms.length;k++){
    var rm=f.rooms[k];
    var mx=(rm.x0+rm.x1)*0.5*sx, my=(rm.y0+rm.y1)*0.5*sy;
    g.font='600 '+Math.max(9,Math.min(13,sx*0.4))+'px -apple-system,"PingFang SC",sans-serif';
    g.fillStyle=MC.roomLabel;
    g.fillText(rm.name, mx, my);
  }
  mapCache.key=f.key+'|'+w+'|'+h;
  mapCache.cv=c;
  return c;
}

/* ================= 视图 ================= */
var scale = 30;
var camX = 0, camY = 0;          /* 视口左上角在世界像素中的位置 */

/* 把坐标对齐到设备像素网格：亚像素圆心会让抗锯齿每帧重算，看起来就是抖动 */
function snapPx(v, dpr){
  var d = dpr || 1;
  return Math.round(v*d)/d;
}
var padTop = 96, padBot = 190;
var viewH = 400;

function computeView(){
  var f=fl(); if(!f) return;
  padTop = 96;
  padBot = (CH>620) ? 190 : 172;
  viewH = Math.max(140, CH-padTop-padBot);

  /* 视口大约显示多少格（tiles 越大 = 格子越小 = 地图看起来越小）。
     【回合制要「地图再小点」】需求：「回合制的地图再小点」。
     原来回合制 tiles=24（一屏 24 格），格子只有十几像素，
     人在屏幕里是一个小点，房间和门的细节全糊在一起。
     现在收到 15：格子变大将近一倍，一屏看到 15 格，
     看得出门、看得出桌椅、看得出老师在哪一格 —— 这才是回合制要的。
     视野变小不影响判断：回合制的巡逻路线本来就靠「已经看过」记在心里，
     不是靠一屏看全图。
     经典模式保持 13（连续移动需要更大的周边视野）。 */
  var tiles = 15;
  if(S.mode2==='classic'){ tiles = 13; }
  scale = Math.min(CW/tiles, viewH/tiles);
  /* 上限从 34 抬到 56：tiles 收到 15 之后需要更大的格子尺寸，
     否则 scale 被 34 卡住，tiles 改了等于没改（这正是「地图看起来没变小」的原因之一）。 */
  scale = Math.max(10, Math.min(scale, 56));
  S._scale = scale;
  return f;
}

function camTarget(){
  var f=fl(); if(!f) return;
  var mapW=f.w*scale, mapH=f.h*scale;
  var tx, ty;
  var cx = S.px*scale, cy = S.py*scale;
  if(mapW<=CW) tx = -(CW-mapW)/2;
  else tx = clamp(cx-CW/2, 0, mapW-CW);
  if(mapH<=viewH) ty = -(viewH-mapH)/2;
  else ty = clamp(cy-viewH/2, 0, mapH-viewH);
  /* 平滑跟随 */
  if(S._noCam){ camX=tx; camY=ty; S._noCam=false; }
  else { camX += (tx-camX)*0.25; camY += (ty-camY)*0.25; }
  /* 对齐到设备像素：避免亚像素采样让角色眼睛/轮廓来回抖 */
  camX = snapPx(camX, DPR);
  camY = snapPx(camY, DPR);
}

function worldToScreen(wx,wy){
  return { x: wx*scale-camX, y: wy*scale-camY+padTop };
}

/* ================= 主绘制 ================= */
function drawAll(){
  ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.clearRect(0,0,CW,CH);
  /* 画布外的底色：柔和的青灰，不再是死黑的洞 */
  var MC=themeMapColors();
  var bg=ctx.createRadialGradient(CW*0.5, CH*0.42, 0, CW*0.5, CH*0.42, Math.max(CW,CH)*0.85);
  bg.addColorStop(0,MC.bg0);
  bg.addColorStop(0.62,MC.bg1);
  bg.addColorStop(1,MC.bg2);
  ctx.fillStyle=bg; ctx.fillRect(0,0,CW,CH);

  var f = computeView(); if(!f) return;
  camTarget();

  var mapW=f.w*scale, mapH=f.h*scale;
  var need=f.key+'|'+Math.round(mapW)+'|'+Math.round(mapH)+'|'+THEME.style+':'+THEME.color;
  if(mapCache.key!==need || !mapCache.cv) buildMapCache(f, scale);

  ctx.save();
  ctx.translate(-camX, padTop-camY);
  if(mapCache.cv) ctx.drawImage(mapCache.cv, 0, 0, mapW, mapH);

  /* 【房门】先画门再画物件：门是地上一块，物件可能压在门上（比如门口的物品） */
  if(f.doors && f.doors.length){
    for(var _di=0;_di<f.doors.length;_di++) drawDoor(f.doors[_di]);
  }
  for(var o=0;o<f.objs.length;o++) drawObj(f.objs[o]);
  for(var n=0;n<S.npcs.length;n++){
    if(S.npcs[n].floor===S.floor) drawNpc(S.npcs[n]);
  }
  drawPlayer();
  ctx.restore();

  /* 地图边界光框 */
  ctx.strokeStyle=MC.border; ctx.lineWidth=1;
  ctx.strokeRect(-camX, padTop-camY, mapW, mapH);

  /* 地下层视野遮罩 */
  if(f.dark){
    var ps=worldToScreen(S.px,S.py);
    if(CHEAT.torchAll || (S.flashFloor===S.floor && S.flashOn)){
      /* 手电筒：这一层地下室的黑暗被整个照亮，只留一点点氛围 */
      var fl2=ctx.createRadialGradient(ps.x,ps.y,scale*6.0,ps.x,ps.y,scale*22.0);
      fl2.addColorStop(0,'rgba(0,0,0,0)');
      fl2.addColorStop(1,'rgba(0,0,0,.18)');
      ctx.fillStyle=fl2;
      ctx.fillRect(0,padTop-2,CW,viewH+4);
    } else {
      var rad=ctx.createRadialGradient(ps.x,ps.y,scale*1.4,ps.x,ps.y,scale*4.8);
      rad.addColorStop(0,'rgba(0,0,0,0)');
      rad.addColorStop(1,'rgba(0,0,0,.82)');
      ctx.fillStyle=rad;
      ctx.fillRect(0,padTop-2,CW,viewH+4);
    }
  } else if(CHEAT.torchAll || (S.flashFloor===S.floor && S.flashOn)){
    /* 在地上层用手电筒：额外提亮一点，不影响玩法 */
    ctx.save();
    ctx.fillStyle='rgba(255,240,200,.05)';
    ctx.fillRect(0,padTop-2,CW,viewH+4);
    ctx.restore();
  }

  drawOverlayHints(f);
}

function roundRect(x,y,w,h,r){
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.lineTo(x+w-r,y); ctx.quadraticCurveTo(x+w,y,x+w,y+r);
  ctx.lineTo(x+w,y+h-r); ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h); ctx.quadraticCurveTo(x,y+h,x,y+h-r);
  ctx.lineTo(x,y+r); ctx.quadraticCurveTo(x,y,x+r,y);
  ctx.closePath();
}

/* ============ 画一扇门 ============
   开着的门：两条细线表示门框（贴在地面上，几乎不挡视线）；
   关着的门：一条实心色块 + 门框，明显挡住那一段。
   【为什么不做成「斜开的门板」】俯视格子图里，斜开的门板会盖住相邻格，
   玩家分不清「门是开着还是那格是墙」。横向/纵向的实心段最清楚。 */
function drawDoor(d){
  if(!d) return;
  var s = scale;
  var x0 = d.x*s, y0 = d.y*s;
  var w  = (d.axis==='h' ? d.len : 1)*s;
  var h  = (d.axis==='h' ? 1 : d.len)*s;
  var MC = themeMapColors();
  ctx.save();
  if(d.open){
    /* 开着：只画一条很淡的门槛线，玩家知道「这里是门」但不挡视野 */
    ctx.strokeStyle = 'rgba(200,190,160,0.45)';
    ctx.lineWidth = Math.max(1, s*0.06);
    ctx.beginPath();
    if(d.axis==='h'){
      ctx.moveTo(x0, y0+h/2); ctx.lineTo(x0+w, y0+h/2);
    }else{
      ctx.moveTo(x0+w/2, y0); ctx.lineTo(x0+w/2, y0+h);
    }
    ctx.stroke();
    /* 两个小门柱 */
    ctx.fillStyle = 'rgba(160,150,130,0.55)';
    if(d.axis==='h'){
      ctx.fillRect(x0, y0+h/2-s*0.08, s*0.14, s*0.16);
      ctx.fillRect(x0+w-s*0.14, y0+h/2-s*0.08, s*0.14, s*0.16);
    }else{
      ctx.fillRect(x0+w/2-s*0.08, y0, s*0.16, s*0.14);
      ctx.fillRect(x0+w/2-s*0.08, y0+h-s*0.14, s*0.16, s*0.14);
    }
  }else{
    /* 关着：实心门板 + 描边，一眼看出过不去 */
    var pad = s*0.16;
    var dx = (d.axis==='h') ? x0 : x0+pad;
    var dy = (d.axis==='h') ? y0+pad : y0;
    var dw = (d.axis==='h') ? w : s-2*pad;
    var dh = (d.axis==='h') ? s-2*pad : h;
    ctx.fillStyle = '#8a6a45';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = '#5a4228';
    ctx.lineWidth = Math.max(1, s*0.05);
    ctx.strokeRect(dx, dy, dw, dh);
    /* 门把手 */
    ctx.fillStyle = '#e8d8a8';
    if(d.axis==='h') ctx.fillRect(dx+dw-s*0.22, dy+dh*0.35, s*0.1, s*0.1);
    else             ctx.fillRect(dx+dw*0.35, dy+dh-s*0.22, s*0.1, s*0.1);
  }
  ctx.restore();
}
function drawObj(o){
  var x=o.x*scale, y=o.y*scale, s=scale;
  ctx.save();
  if(o.t==='item'){
    var it=ITEM[o.id];
    var bob=Math.sin(S.time*3+(o.x+o.y))*s*0.06;
    ctx.shadowColor=it.color; ctx.shadowBlur=14;
    ctx.fillStyle=it.color;
    ctx.beginPath(); ctx.arc(x,y+bob,s*0.30,0,Math.PI*2); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+(s*0.38)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(it.icon, x, y+bob);
  } else if(o.t==='shop'){
    ctx.fillStyle='#f59e0b'; ctx.shadowColor='#f59e0b'; ctx.shadowBlur=12;
    roundRect(x-s*0.36,y-s*0.32,s*0.72,s*0.64,4); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+(s*0.4)+'px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#1a1200'; ctx.fillText('¥', x, y);
  } else if(o.t==='craft'){
    ctx.fillStyle='#38bdf8'; ctx.shadowColor='#38bdf8'; ctx.shadowBlur=12;
    roundRect(x-s*0.34,y-s*0.34,s*0.68,s*0.68,4); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+(s*0.4)+'px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#04222e'; ctx.fillText('⚙', x, y);
  } else if(o.t==='tree'){
    var done=!!(S.inv.wood && S.inv.blueprint);
    ctx.fillStyle=done?'#4b3a28':'#2f7d4f';
    ctx.shadowColor=done?'rgba(0,0,0,0)':'#2f7d4f'; ctx.shadowBlur=done?0:14;
    ctx.beginPath(); ctx.arc(x,y,s*0.34,0,Math.PI*2); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font=(s*0.34)+'px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(done?'🪵':'🌳', x, y);
  } else if(o.t==='switch'){
    var on=!!S.sw[o.id];
    ctx.fillStyle=on?'#22c55e':'#64748b';
    ctx.shadowColor=on?'#22c55e':'rgba(0,0,0,0)'; ctx.shadowBlur=on?16:0;
    roundRect(x-s*0.27,y-s*0.32,s*0.54,s*0.64,3); ctx.fill();
    ctx.shadowBlur=0;
    ctx.strokeStyle='#0b1220'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(x,y-s*0.13); ctx.lineTo(x+(on?0:s*0.11), y+s*0.13); ctx.stroke();
  } else if(o.t==='stairs'){
    ctx.fillStyle='rgba(56,189,248,.20)';
    ctx.strokeStyle='rgba(120,220,255,.8)'; ctx.lineWidth=1.6;
    roundRect(x-s*0.42,y-s*0.42,s*0.84,s*0.84,5); ctx.fill(); ctx.stroke();
    ctx.font='700 '+(s*0.34)+'px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#7ee0ff'; ctx.fillText(o.to==='B1'?'▼':'↕', x, y);
  } else if(o.t==='stairWin'){
    var pul=0.5+0.5*Math.sin(S.time*4);
    ctx.strokeStyle='rgba(255,230,120,'+(0.6+0.4*pul)+')';
    ctx.lineWidth=2.4;
    ctx.shadowColor='#ffe066'; ctx.shadowBlur=18;
    roundRect(x-s*0.45,y-s*0.45,s*0.9,s*0.9,6); ctx.stroke();
    ctx.shadowBlur=0;
    ctx.font='700 '+Math.max(8,s*0.28)+'px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#ffe066'; ctx.fillText('EXIT', x, y);
  } else if(o.t==='gate'){
    var col = o.kind==='main'?'#ef4444':(o.kind==='side'?'#eab308':(o.kind==='iron'?'#a78bfa':'#94a3b8'));
    ctx.fillStyle=col; ctx.shadowColor=col; ctx.shadowBlur=12;
    var gw=(o.kind==='main'||o.kind==='side') ? s*0.94 : s*0.72;
    ctx.fillRect(x-gw/2, y-s*0.13, gw, s*0.26);
    ctx.shadowBlur=0;
    ctx.font='600 '+Math.max(8,s*0.24)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle='rgba(230,240,255,.85)';
    ctx.fillText(o.label, x, y-s*0.2);
  } else if(o.t==='camera'){
    var camOn = !S.camsOff;
    var ccol = camOn ? '#ff4d6d' : '#475569';
    ctx.save();
    if(camOn){
      /* 监控视野锥 */
      /* 【视野锥的半径要跟真实判定一致】
         cameraSees() 判的是 dist>cam.range 就看不见，
         而这里原来画的是 range*scale —— scale 已经是「每格多少像素」，
         两者一致，但 `o.range||5` 在 range 合法为 4 时也是 4，没问题。
         真正不一致的是颜色和粗细：原来 0.10 透明 + 1px 线，
         在红色塑胶跑道/深色地板上几乎看不见范围边界，
         玩家根本不知道「哪块区域不能进」，也就谈不上走位。
         现在把底色调到 0.16、边界描成 2px 半透明实线，
         并且按模式区分：回合制画「固定覆盖区」（边界清晰、可预判），
         经典模式画「正在转的扇形」（略淡，重点是动态感）。 */
      /* 【画哪一圈】turnMode 在这个文件里是「回合制」，
         但两个模式的画法已经对调了（需求：摇杆版要大片固定区、回合制才转），
         所以这里的变量含义也跟着改：
           classicMode=true  → 画「一大片固定扇形」，边界清楚、范围大 40%
           classicMode=false → 画「正在转的锥形」，略细、强调在动 */
      var classicMode = (S.mode2==='classic');
      var turnMode = !classicMode;
      /* 【看得见的范围 = 正在看你的范围】
         window.__camWatching 由 updateSeeHUD 每帧写入（camWatchingList()），
         里面是「当前真的判定看见玩家」的监控。
         命中时整块变亮黄 + 加粗，玩家能立刻知道「我被这只盯着」。 */
      var watched = !!(window.__camWatching && window.__camWatching.indexOf(o)>=0);
      var baseA = watched ? 0.30 : (classicMode ? 0.18 : 0.12);
      ctx.fillStyle = 'rgba(255,70,90,'+baseA.toFixed(2)+')';
      ctx.beginPath();
      ctx.moveTo(x,y);
      var camRad = Math.round((typeof camRange==='function' ? camRange(o) : (o.range||5)) * scale);
      /* 【摇杆模式画整圆】需求：「摇杆模式的监控要一个全圆」。
         判定层（cameraSees）已经不判角度了，画的时候也必须画满 360°，
         否则玩家看到的扇形和实际判定对不上 —— 站在「扇形外」却被抓，
         那是最难理解的 bug。回合制保持锥形。 */
      if(classicMode){
        ctx.arc(x, y, camRad, 0, Math.PI*2);
      }else{
        ctx.arc(x, y, camRad, o.dir-(o.cone||0.5), o.dir+(o.cone||0.5));
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = watched ? 'rgba(255,214,92,.95)'
                              : (classicMode ? 'rgba(255,90,110,.70)' : 'rgba(255,90,110,.36)');
      ctx.lineWidth = watched ? 2.5 : (classicMode ? 2 : 1);
      ctx.stroke();
      /* 回合制额外画出圆心到边界的两条虚线，
         让「锥形两条边」在复杂地砖上看得出角度。 */
      if(!classicMode){
        /* 回合制的锥形：画出两条夹边，让角度边界一眼可见 */
        ctx.save();
        ctx.setLineDash([4,4]);
        ctx.strokeStyle = watched ? 'rgba(255,214,92,.75)' : 'rgba(255,90,110,.4)';
        ctx.lineWidth=1;
        var rr=camRad, ca=o.dir-(o.cone||0.5), cb=o.dir+(o.cone||0.5);
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+Math.cos(ca)*rr, y+Math.sin(ca)*rr);
        ctx.moveTo(x,y); ctx.lineTo(x+Math.cos(cb)*rr, y+Math.sin(cb)*rr);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
    ctx.fillStyle=ccol; ctx.shadowColor=ccol; ctx.shadowBlur=camOn?12:0;
    roundRect(x-s*0.24, y-s*0.18, s*0.48, s*0.36, 3); ctx.fill();
    ctx.shadowBlur=0;
    ctx.fillStyle='#0b1220';
    ctx.beginPath(); ctx.arc(x, y, Math.max(1,s*0.07), 0, Math.PI*2); ctx.fill();
    ctx.font='700 '+Math.max(8,s*0.3)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle= camOn?'rgba(255,140,160,.9)':'rgba(120,140,160,.7)';
    ctx.fillText(camOn?'📹':'📹✕', x, y-s*0.24);
  } else if(o.t==='cctv'){
    var off=!!S.camsOff;
    ctx.fillStyle= off?'#22c55e':'#64748b';
    ctx.shadowColor= off?'#22c55e':'rgba(0,0,0,0)'; ctx.shadowBlur=off?16:0;
    roundRect(x-s*0.3, y-s*0.3, s*0.6, s*0.6, 4); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+Math.max(8,s*0.32)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#0b1220'; ctx.fillText(off?'OFF':'ON', x, y);
  } else if(o.t==='car'){
    var dead=!!S.carBroken;
    ctx.fillStyle= dead?'#3f3a35':'#1f7ae0';
    ctx.shadowColor= dead?'rgba(0,0,0,0)':'#1f7ae0'; ctx.shadowBlur=dead?0:14;
    roundRect(x-s*0.42,y-s*0.26,s*0.84,s*0.52,6); ctx.fill();
    ctx.shadowBlur=0;
    ctx.fillStyle='#0b1220';
    ctx.beginPath(); ctx.arc(x-s*0.24, y+s*0.28, Math.max(1.5,s*0.1), 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(x+s*0.24, y+s*0.28, Math.max(1.5,s*0.1), 0, Math.PI*2); ctx.fill();
    ctx.font='700 '+Math.max(8,s*0.28)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle='rgba(220,235,255,.8)';
    ctx.fillText(dead?'🚗💥':'🚗', x, y-s*0.28);
  } else if(o.t==='enter'){
    ctx.strokeStyle='rgba(120,220,255,.6)'; ctx.lineWidth=2;
    ctx.setLineDash([4,4]);
    roundRect(x-s*0.5,y-s*0.5,s,s,4); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawPlayer(){
  var x=S.px*scale, y=S.py*scale, s=scale;

  /* 走路浮动：先算出目标值，再用指数平滑过渡，避免帧率抖动导致上下跳 */
  var targetBob = S.moving ? Math.sin(S.walkPhase||0)*s*0.05 : 0;
  S.bobCur += (targetBob - S.bobCur)*0.25;
  if(Math.abs(S.bobCur)<0.02) S.bobCur=0;
  var bob = S.bobCur;

  /* 眼睛偏移：按朝向给目标值，同样做平滑插值，切换朝向时不会瞬移跳动 */
  var tex = S.faceDir==='left'?-0.09:(S.faceDir==='right'?0.09:0);
  var tey = S.faceDir==='up'?-0.10:(S.faceDir==='down'?0.06:0);
  S.eyeX += (tex - S.eyeX)*0.30;
  S.eyeY += (tey - S.eyeY)*0.30;
  if(Math.abs(S.eyeX)<0.002) S.eyeX=0;
  if(Math.abs(S.eyeY)<0.002) S.eyeY=0;
  var ex=S.eyeX, ey=S.eyeY;

  /* 关键：把角色整体对齐到设备像素网格（1/DPR），
     否则角色中心与眼睛圆心落在亚像素上，每帧四舍五入会左右上下各差 1px → 看起来就是「眼睛抖」 */
  var bx = snapPx(x, DPR), by = snapPx(y + bob, DPR);
  var glowX = snapPx(x, DPR), glowY = snapPx(y, DPR);

  ctx.save();
  var rad=ctx.createRadialGradient(glowX,glowY,s*0.2,glowX,glowY,s*1.7);
  rad.addColorStop(0,'rgba(120,210,255,.22)');
  rad.addColorStop(1,'rgba(120,210,255,0)');
  ctx.fillStyle=rad;
  ctx.beginPath(); ctx.arc(glowX,glowY,s*1.7,0,Math.PI*2); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor='#4aa8ff'; ctx.shadowBlur=16;
  ctx.fillStyle='#4aa8ff';
  ctx.beginPath(); ctx.arc(bx,by,s*0.31,0,Math.PI*2); ctx.fill();
  ctx.restore();

  ctx.fillStyle='#04101c';
  var er=Math.max(1, Math.round(s*0.05));   /* 眼睛半径取整，避免半径抖动 */
  var eyeGap=0.085;
  /* 眼睛中心同样按设备像素对齐；两眼固定在同一水平线上 */
  var e1x = snapPx(x+(ex-eyeGap)*s, DPR), e2x = snapPx(x+(ex+eyeGap)*s, DPR);
  var eyy = snapPx(by + ey*s, DPR);
  ctx.beginPath(); ctx.arc(e1x, eyy, er,0,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(e2x, eyy, er,0,Math.PI*2); ctx.fill();
}

function drawNpc(n){
  var x=snapPx(n.x*scale, DPR), y=snapPx(n.y*scale, DPR), s=scale;
  var chasing = n.state==='chase';
  var col = n.kind==='teacher' ? '#ff6b6b' : '#8b93ff';

  ctx.save();
  ctx.fillStyle = chasing ? 'rgba(255,70,70,.18)'
                : (n.kind==='teacher'?'rgba(255,120,120,.10)':'rgba(140,150,255,.10)');
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.arc(x,y, Math.round(n.sight*scale), n.dir-n.cone, n.dir+n.cone);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor=col; ctx.shadowBlur=chasing?22:11;
  ctx.fillStyle=col;
  ctx.beginPath(); ctx.arc(x,y,s*0.30,0,Math.PI*2); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(n.dir);
  ctx.fillStyle='rgba(255,255,255,.9)';
  ctx.beginPath();
  ctx.moveTo(s*0.25,0); ctx.lineTo(s*0.06,-s*0.14); ctx.lineTo(s*0.06,s*0.14);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  ctx.font='600 '+Math.max(8,s*0.23)+'px sans-serif';
  ctx.textAlign='center'; ctx.textBaseline='bottom';
  ctx.fillStyle = chasing ? '#ff8a8a' : 'rgba(220,235,255,.62)';
  ctx.fillText(chasing?('! '+n.name):n.name, x, y-s*0.34);
}

function drawOverlayHints(f){
  var r=roomAt(f,S.px,S.py);
  if(!r || !r.safe) return;
  ctx.save();
  ctx.font='600 11px -apple-system,"PingFang SC",sans-serif';
  ctx.textAlign='center'; ctx.textBaseline='middle';
  var txt='安全区 · 按 V 跳过一回合';
  var tw=ctx.measureText(txt).width;
  var bx=CW/2, by=padTop-13;
  if(THEME.style==='material'){
    var sd=themeColorHex(), sh=themeHue(sd), ss=themeSat(sd);
    ctx.fillStyle=themeTone(sh, Math.min(ss,0.20), 22, 1);
    ctx.strokeStyle=themeTone(sh, ss, 60, 1); ctx.lineWidth=1;
    roundRect(bx-tw/2-9, by-10, tw+18, 20, 10);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle=themeTone(sh, Math.min(ss,0.30), 88, 1);
  } else {
    ctx.fillStyle='rgba(16,38,58,.94)';
    ctx.strokeStyle='rgba(90,200,255,.35)'; ctx.lineWidth=1;
    roundRect(bx-tw/2-9, by-10, tw+18, 20, 10);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle='#9fe6ff';
  }
  ctx.fillText(txt, bx, by);
  ctx.restore();
}

/* ================= 主循环 ================= */
var lastT = 0;
function loop(t){
  requestAnimationFrame(loop);
  if(!lastT) lastT=t;
  var dt=(t-lastT)/1000;
  if(!(dt>0)) dt=0;
  if(dt>0.05) dt=0.05;
  lastT=t;

  if(S.mode==='play'){
    S.time+=dt;
    if(S.gogglesT>0) S.gogglesT=Math.max(0,S.gogglesT-dt);
    updateUse(dt);
    tickItemTimers(dt);
    updateCameras(dt);
    movePlayer(dt);
    stairCheck();
    /* 敌人移动：回合制只在玩家走完一格后行动一次；经典模式每帧连续行动 */
    if(S.mode2==='classic'){
      /* 摇杆模式：老师赶来用真实秒倒计时 */
      if(typeof teacherHuntTick==='function') teacherHuntTick(dt);
      updateNpcs(dt);
    } else {
      if(S.needEnemyTurn && S.stepT<=0) runEnemyTurn();
      tickEnemyAnim(dt);          /* 把敌人这一回合的移动演出来 */
    }
    /* 抓捕判定：每帧都要跑，站着不动也会被监控/视野抓到 */
    if(S.mode==='play') checkCatch(dt);
    /* 隐藏结局：地狱模式在地下室出口旁站满 5 秒 → 电话 */
    updatePhoneHidden(dt);
    if(S.msgT>0){
      S.msgT-=dt;
      if(S.msgT<=0){
        var te=document.getElementById('toast');
        if(te) te.classList.remove('show');
      }
    }
    if(Math.floor(S.time*2)!==Math.floor((S.time-dt)*2)) updateHUD();
    updateSeeHUD();          /* 警戒条每帧刷新，倒计时才跟得上 */
  }
  drawAll();
}

/* ================= 启动 ================= */
window.addEventListener('resize',function(){ resize(); });
window.addEventListener('orientationchange',function(){ setTimeout(resize,150); });
resize();
bindInput();
buildWorld();
achLoad();          /* 载入本地保存的成就（localStorage / cookie） */
themeLoad();        /* 载入主题设置 */
themeApply();       /* 应用主题（原版 / Material + 256 色） */
renderAchChip();
refreshEndingList();/* 结局列表：通关过才显示 ⑥ 的真容 */
/* 【国际化】读语言 + 挂切换按钮 + 重绘开始界面。
   放在所有 build/apply 之后：i18n2dRebuild 会去改这些函数
   刚写好的 DOM，顺序反了就会被覆盖回中文。 */
try{ if(typeof i18n2dInit==='function') i18n2dInit(); }catch(e){}
S.mode='menu';
requestAnimationFrame(loop);
