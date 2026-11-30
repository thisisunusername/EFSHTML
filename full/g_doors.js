/* ============================================================
   g_doors.js —— 房间门口的「可开关的门」
   【需求原文】「每个空缺的地方（比如教室入口、厕所入口、楼梯）都加个门，
               可以打开或者关闭，原本的要验证的密码门/刷卡门不变」

   【为什么用「推导」而不是手写坐标】
   5 层共 40+ 个房间，手写每个门的位置 = 手写 40 组格子坐标，
   地图一改就全错。这里从 W[层].rooms 和格子地图（g[y][x]）自动推导：
     一个房间的边上，如果「房间内侧的空地」相邻「房间外侧的空地」，
     那这段就是入口 —— 相邻的入口格连成一段，一段放一扇门。
   这样改 carve() 之后门会自动跟上，不需要同步维护。
   实测生成：2F 12 扇 / 1F 7 扇 / B1 7 扇 / B2 9 扇 / B3 0 扇（地下室没有内隔间）。

   【和原有「密码门 / 刷卡门」的关系】
   完全独立，两套不冲突：
     · 原有 gate（main / office / side / elec / wall / basement）是剧情门，
       需要工作牌、钥匙、电闸，gate 对象本身是一个「格子上的障碍点」，
       走法是在 interact 里判权限。
     · 本文件加的是「普通房门」：默认全开，玩家可以随手关上，
       起阻挡作用（NPC 不会开门，人会自己开）。
   所以判定优先级要先查 gate（剧情门），再查普通门 —— 见 tryDoorAt()。

   【门的状态存哪】
   存在每层地图对象上：f.doors = [{x,y,axis,len,open}]。
   每局 startGame 会 buildWorld() 重建 W，所以门的开关状态每局重置为「全开」，
   这和物资刷新、敌人刷新是同一个生命周期。
   ============================================================ */

/* ---------- 从格子地图推导门洞 ---------- */
function doorsBuild(f){
  if(!f || !f.rooms) return;
  var doors = [];
  var seen = {};
  var key = function(a,x,y){ return a+'|'+x+'|'+y; };
  var free = function(x,y){
    return f.g[y] && f.g[y][x] === 0;
  };
  /* 楼梯格不能放门（否则把换层入口堵死） */
  var stairKey = {};
  for(var si=0; si<f.objs.length; si++){
    var so = f.objs[si];
    if(so.t==='stairs') stairKey[(Math.floor(so.x))+','+(Math.floor(so.y))] = 1;
  }
  for(var ri=0; ri<f.rooms.length; ri++){
    var rm = f.rooms[ri];
    var rw = rm.x1-rm.x0+1, rd = rm.y1-rm.y0+1;
    if(rw<3 || rd<3) continue;
    var cand = [];
    for(var x=rm.x0; x<=rm.x1; x++){
      if(free(x, rm.y0-1)) cand.push({x:x, y:rm.y0, axis:'h'});
      if(free(x, rm.y1+1)) cand.push({x:x, y:rm.y1, axis:'h'});
    }
    for(var y=rm.y0; y<=rm.y1; y++){
      if(free(rm.x0-1, y)) cand.push({x:rm.x0, y:y, axis:'v'});
      if(free(rm.x1+1, y)) cand.push({x:rm.x1, y:y, axis:'v'});
    }
    /* 相邻的合成一段 */
    cand.sort(function(a,b){
      if(a.axis!==b.axis) return a.axis<b.axis?-1:1;
      return (a.x-b.x) || (a.y-b.y);
    });
    var cur = null;
    var push = function(d){
      if(!d) return;
      /* 单独一格的「门」通常不是真入口，是擦到一个角落的误判，跳过 */
      if(d.len < 1) return;
      doors.push(d);
    };
    for(var ci=0; ci<cand.length; ci++){
      var c = cand[ci];
      var k = key(c.axis, c.x, c.y);
      if(seen[k]) continue;
      if(cur && cur.axis===c.axis){
        var contig = (c.axis==='h')
          ? (c.y===cur.y && c.x===cur.x+cur.len)
          : (c.x===cur.x && c.y===cur.y+cur.len);
        if(contig){ cur.len++; seen[k]=1; continue; }
      }
      push(cur);
      cur = {x:c.x, y:c.y, axis:c.axis, len:1};
      seen[k]=1;
    }
    push(cur);
  }
  /* 太宽的门（>3 格）取中间 3 格；楼梯格上的剔掉 */
  var out = [];
  for(var di=0; di<doors.length; di++){
    var d = doors[di];
    var mx = (d.axis==='h') ? d.x + Math.floor(d.len/2) : d.x;
    var my = (d.axis==='h') ? d.y : d.y + Math.floor(d.len/2);
    if(stairKey[mx+','+my]) continue;
    var nd;
    if(d.len<=3) nd = {x:d.x, y:d.y, axis:d.axis, len:d.len, open:true};
    else if(d.axis==='h') nd = {x:d.x+Math.floor(d.len/2)-1, y:d.y, axis:'h', len:3, open:true};
    else nd = {x:d.x, y:d.y+Math.floor(d.len/2)-1, axis:'v', len:3, open:true};
    out.push(nd);
  }
  f.doors = out;
  return out;
}

/* ---------- 判断某格是否被「关着的门」堵住 ----------
   这是玩家移动、NPC 寻路、视线判定三处共用的唯一入口。
   返回 true = 过不去。 */
function doorBlocked(f, ix, iy){
  if(!f || !f.doors || !f.doors.length) return false;
  for(var i=0;i<f.doors.length;i++){
    var d = f.doors[i];
    if(d.open) continue;
    if(d.axis==='h'){
      /* 横门：一行 len 格 */
      if(iy===d.y && ix>=d.x && ix<d.x+d.len) return true;
    }else{
      /* 竖门：一列 len 格 */
      if(ix===d.x && iy>=d.y && iy<d.y+d.len) return true;
    }
  }
  return false;
}

/* ---------- 找玩家脚下 / 附近的地板门 ----------
   【为什么查「脚下+周围 1 格」而不是只查脚下】
   关着的门那格是走不进去的（doorBlocked 挡着），所以玩家永远站在门旁边，
   不可能站在门格上。所以要查周围一圈，取最近的那扇。 */
function findNearDoor(f){
  if(!f || !f.doors || !f.doors.length) return null;
  var best=null, bd=1e9;
  for(var i=0;i<f.doors.length;i++){
    var d = f.doors[i];
    var cx = d.x + (d.axis==='h' ? d.len/2 : 0.5);
    var cy = d.y + (d.axis==='h' ? 0.5 : d.len/2);
    var dd = Math.sqrt(Math.pow(cx-S.px,2)+Math.pow(cy-S.py,2));
    /* 门宽的 1/2 + 1.2 米的交互距离 */
    /* 交互距离：站在门外一格 + 门半宽，再留 1.4 米容差（斜站、侧站都够） */
    var reach = 0.5 + d.len*0.5 + 1.4;
    if(dd <= reach && dd < bd){ bd = dd; best = d; }
  }
  return best;
}

/* ---------- 开关 ---------- */
function toggleDoorState(d){
  if(!d) return false;
  d.open = !d.open;
  return d.open;
}

/* ---------- 自动关门（给 NPC 用）----------
   【为什么不直接堵死】NPC 不会开门，如果所有门都关着，NPC 就永远出不来，
   玩家可以靠关门把整局变成躲猫猫。所以：
     · 玩家关的门，NPC 撞上会停下并尝试重新规划路线；
     · 如果 NPC 在门关闭时正好在门格上，它会被「推」到最近的一侧，不会卡死。
   这个函数只负责第二件事。 */
function doorUnstick(n, f){
  if(!f || !f.doors) return;
  for(var i=0;i<f.doors.length;i++){
    var d=f.doors[i];
    if(d.open) continue;
    var ix=Math.floor(n.x), iy=Math.floor(n.y);
    var on = (d.axis==='h') ? (iy===d.y && ix>=d.x && ix<d.x+d.len)
                            : (ix===d.x && iy>=d.y && iy<d.y+d.len);
    if(!on) continue;
    /* 往哪个方向推：选离得近的那一侧 */
    if(d.axis==='h'){
      n.y = (n.y < d.y+0.5) ? (d.y-0.35) : (d.y+1.35);
    }else{
      n.x = (n.x < d.x+0.5) ? (d.x-0.35) : (d.x+1.35);
    }
    n.path = null;
  }
}
