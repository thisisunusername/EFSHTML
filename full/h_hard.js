/* ============================================================
   h_hard.js —— 「最困难」模式（子页面 hard.html）

   独立地图玩法：不走 b_world.js 的学校大楼，自己在子页面里
   生成一套又长又狠的四层地图（一楼 / 二楼 / -1 / 底下）。

   设计上刻意「不改已有逻辑」：
     · 只读 c_logic / d_actions / e_render 已有的通用函数
       （toast / updateHUD / showPanel / ending / roomAt / canStand …）；
     · 自己在 window 上挂钩子，让通用函数在「最困难」下走不同分支；
     · 不改任何已有函数签名 —— 学校模式四个难度一个字节都不动。
   ============================================================ */

/* ================= 道具表（只补「最困难」要用的） ================= */
var HITEM = {
  h_keycore : {name:T('钥匙核心'),   icon:'\uf01f', color:'#ffd166'},
  h_bigknife: {name:T('大刀'),       icon:'\u2694', color:'#e2e8f0'},
  h_money   : {name:T('钱'),         icon:'\ud83d\udcb5', color:'#4ade80'},
  h_pill    : {name:T('安眠药'),     icon:'\ud83d\udc8a', color:'#a78bfa'},
  h_syringe : {name:T('针管'),       icon:'\ud83d\udc89', color:'#c084fc'},
  h_crowbar : {name:T('撬棍'),       icon:'\ud83e\ude9a', color:'#94a3b8'},
  h_drawing : {name:T('钥匙图纸'),   icon:'\ud83d\udcd0', color:'#f472b6'},
  h_hkey    : {name:T('钥匙'),       icon:'\ud83d\udddd', color:'#facc15'},
  h_wkey    : {name:T('工作台钥匙'), icon:'\ud83d\udd10', color:'#22d3ee'}
};
function hitem(id){ return HITEM[id] || ITEM[id] || {name:id, icon:'?', color:'#94a3b8'}; }
var HINV_ORDER = ['h_keycore','h_syringe','h_pill','h_crowbar','h_drawing',
                  'h_hkey','h_wkey','h_bigknife','redkey','blackkey',
                  'knife','wood','saw','hammer','blueprint','flag',
                  'yellowkey','stealth','cola','torch'];

/* ================= 全局状态 ================= */
var HARD = {
  on:false,
  seed:0,
  money:0,
  gates:0,
  randEach:true,
  theftT:0, theftBy:null,
  theftDone:{},
  done:{},
  sleep:{}
};
function hIsHard(){ return !!(HARD.on && S.mode==='play'); }

/* ================= 小工具 ================= */
function hCarve(g,x0,y0,x1,y1){
  for(var y=y0;y<=y1;y++){
    if(!g[y]) continue;
    for(var x=x0;x<=x1;x++){ if(g[y][x]!==undefined) g[y][x]=0; }
  }
}
function hFill(g,x0,y0,x1,y1){
  for(var y=y0;y<=y1;y++){
    if(!g[y]) continue;
    for(var x=x0;x<=x1;x++){ if(g[y][x]!==undefined) g[y][x]=1; }
  }
}
function hRng(seed){
  var x = seed||1;
  return function(){ x^=x<<13; x^=x>>>17; x^=x<<5; x>>>=0; return x/4294967296; };
}
function hPick(arr, R){ return arr[Math.floor(R()*arr.length)]; }
function hShuffle(arr, R){
  for(var i=arr.length-1;i>0;i--){
    var j=Math.floor(R()*(i+1));
    var t=arr[i]; arr[i]=arr[j]; arr[j]=t;
  }
  return arr;
}

/* ================= 距离换算 =================
   需求里全是「米」：10 米到门、20 米到保安、30 米到疯子。
   一格 = 0.9 米（按玩家身高 1.7 米占两格估算），
   所以 1 米 ≈ 3.1 格。取 HU=3 且 10 米=31 格，手感接近。
   四层加起来 1000+ 格外长，就是需求说的「地图非常长」。 */
var HU = 1;              /* 需求：1 米 = 1 格 */
function hMeters(m){ return Math.round(m*HU); }

/* ================= 地图生成 ================= */
function hardBuildWorld(seed){
  var R0 = hRng(seed||12345);
  W = {};

  /* ---------- 1F：教室 → 10m 门口 → 10m 一号闸 → 老师 + 东南西北 4 眼线 → 办公室 → 二号闸 → 上下楼梯 ---------- */
  (function(){
    var w=170, h=26, g=gnew(w,h);
    var dDoor=hMeters(10);       /* 教室到门的 10 米 */
    var dGate=hMeters(10);       /* 门口到一号闸的 10 米 */
    /* 教室（开局） */
    hCarve(g,2,9,12,16);
    /* 教室 → 门：走廊直接和教室连通。
       原来在这里 hFill 了一列当“门墙”，可从教室出来正好撞上去，
       看起来就像“教室门口的走廊有堵墙”。现在不砌墙了，
       门只是一个标记物（open 默认 true，不阻路）。 */
    hCarve(g,13,11,dDoor+13,14);
    var doorX = dDoor+13;        /* 门的位置（只做标记，不再当墙） */
    /* 门口 → 一号闸 */
    hCarve(g,doorX+1,11,doorX+dGate+6,14);
    var gate1X = doorX+dGate+1;
    /* 一号闸不再 wallr 封死 —— 闸本身是一格护栏，绕开就行 */
    /* 一号闸之后 → 教师大厅 */
    hCarve(g,gate1X,10,gate1X+6,15);
    hCarve(g,gate1X+7,6,gate1X+30,19);   /* 一直通到二号闸位置 */
    /* 老师办公室：从大厅往南接一间，内有钥匙核心 */
    var offX0 = gate1X+12, offY0 = 21, offX1 = offX0+11, offY1 = 24;
    hCarve(g,offX0,offY0,offX1,offY1);
    hCarve(g,offX0+5,19,offX0+6,20);
    /* 二号闸 */
    var gate2X = gate1X+34;
    /* 二号闸同样不砌满墙：闸本体只占一格，左右绕开就能过。
       原来 hFill 把 12/13 两格全封了，等于一堵横墙封死走廊。 */
    hCarve(g,gate1X+31,10,gate2X-1,15);
    /* 二号闸之后：向上楼梯 + 向下楼梯 */
    hCarve(g,gate2X,10,gate2X,15);
    hCarve(g,gate2X+1,10,gate2X+14,15);
    hCarve(g,gate2X+3,4,gate2X+6,11);
    hCarve(g,gate2X+9,14,gate2X+12,22);

    var eR=hRng(seed+11), rooms=[
      {name:T('教室'),       x0:2, y0:9,  x1:12, y1:16, safe:'class'},
      {name:T('走廊'),       x0:13,y0:12, x1:dDoor+12, y1:13},
      {name:T('一号闸走廊'), x0:doorX+1, y0:12, x1:doorX+dGate, y1:13},
      {name:T('教师大厅'),   x0:gate1X+7, y0:6, x1:gate1X+34, y1:19},
      {name:T('老师办公室'), x0:offX0, y0:offY0, x1:offX1, y1:offY1},
      {name:T('二号闸走廊'), x0:gate1X+51, y0:12, x1:gate2X+14, y1:13}
    ];
    /* 岔路房间：名字固定、位置随机（需求：东西打乱，不随机核心） */
    var side=['杂物间','厕所','空教室','储物间'];
    for(var i=0;i<2;i++){
      var rx = gate1X+8+Math.floor(eR()*20);
      var up = (i%2===0);
      var ry = up ? 1 : 20;
      var rw = 3+Math.floor(eR()*3), rh = 2+Math.floor(eR()*2);
      hCarve(g,rx,ry,rx+rw,ry+rh);
      hCarve(g,rx+1, up?(ry+rh+1):19, rx+1, up?19:(ry-1));
      rooms.push({name:T(side[i]), x0:rx, y0:ry, x1:rx+rw, y1:ry+rh});
    }

    W['1F']={
      key:'1F', name:T('一楼'), w:w, h:h, g:g, dark:false, rooms:rooms, patrol:[],
      objs:[
        {t:'hgate',  x:doorX+0.5,  y:13.0, tag:'door',  label:T('教室门'),  kind:'door', open:true},
        {t:'hlever', x:gate1X+1.5, y:12.5, tag:'gate1', label:T('一号闸')},
        {t:'hlever', x:gate2X+0.5, y:12.5, tag:'gate2', label:T('二号闸')},
        {t:'item',   x:offX0+2.5,  y:offY0+1.5, id:'h_keycore'},
        {t:'hstairs',x:gate2X+4.5, y:12.5, to:'2F', tx:4.5, ty:12.5, label:T('上楼')},
        {t:'hstairs',x:gate2X+10.5,y:12.5, to:'B1', tx:4.5, ty:12.5, label:T('下楼')}
      ],
      npcs:[
        {kind:'h_teacher', name:T('老师'),   x:gate1X+18.5, y:12.5, sight:5.4, cone:1.30, pocket:75, dir:Math.PI},
        {kind:'h_eye', name:T('眼线·北'), x:gate1X+18.5, y:6.5,  sight:3.6, cone:Math.PI/2, dir:Math.PI/2},
        {kind:'h_eye', name:T('眼线·南'), x:gate1X+18.5, y:18.5, sight:3.6, cone:Math.PI/2, dir:-Math.PI/2},
        {kind:'h_eye', name:T('眼线·西'), x:gate1X+9.5,  y:12.5, sight:3.6, cone:Math.PI/2, dir:0},
        {kind:'h_eye', name:T('眼线·东'), x:gate1X+26.5, y:12.5, sight:3.6, cone:Math.PI/2, dir:Math.PI}
      ]
    };
  })();

  /* ---------- 2F：一进门就是小卖部（有监控）→ 非常非常长的走廊（老保安）→ 尽头三号闸 → 主任 → 梯子 ---------- */
  (function(){
    var w=200, h=22, g=gnew(w,h);
    /* 楼梯口 */
    hCarve(g,2,10,7,15);
    /* 小卖部：进门就在旁边，直通楼梯厅 */
    hCarve(g,8,9,22,16);
    /* 超长走廊（120 格，≈ 39 米） */
    var corrX0=23, corrX1=corrX0+46;
    hCarve(g,corrX0,10,corrX1,13);
    /* 走廊尽头 → 三号闸 */
    var gate3X = corrX1+8;
    hCarve(g,corrX1+1,10,gate3X-1,13);
    /* 三号闸只是拉杆触发，不是墙；这里直接打通 */
    hCarve(g,gate3X,9,gate3X,14);
    /* 主任区 */
    hCarve(g,gate3X+1,8,gate3X+18,17);
    /* 梯子坑（主任区旁边，下去） */
    hCarve(g,gate3X+12,18,gate3X+16,19);

    var eR=hRng(seed+22), rooms=[
      {name:T('楼梯厅'),   x0:2, y0:10, x1:7, y1:15},
      {name:T('小卖部'),   x0:8, y0:9,  x1:22, y1:16},
      {name:T('超长走廊'), x0:corrX0, y0:11, x1:corrX1, y1:12},
      {name:T('走廊尽头'), x0:corrX1+1, y0:10, x1:gate3X-1, y1:13},
      {name:T('主任区'),   x0:gate3X+1, y0:8, x1:gate3X+18, y1:17}
    ];
    /* 走廊上开几个侧边小房（位置随机，名字固定） */
    var s2=['储物室','厕所','工具室','休息室','仓库'];
    for(var i=0;i<2;i++){
      var rx=corrX0+8+i*16+Math.floor(eR()*4);
      var up=(i%2===0), ry=up?4:15;
      hCarve(g,rx,ry,rx+4,ry+3);
      hCarve(g,rx+2, up?ry+4:14, rx+2, up?10:15);
      rooms.push({name:T(s2[i]), x0:rx, y0:ry, x1:rx+4, y1:ry+3});
    }

    W['2F']={
      key:'2F', name:T('二楼'), w:w, h:h, g:g, dark:false, rooms:rooms, patrol:[],
      objs:[
        {t:'hshop',  x:15.5, y:13.5},
        /* 小卖部监控：对着小卖部门口 */
        {t:'camera', x:9.5, y:16.5, dir:-Math.PI/2, cone:0.70, range:5.2},
        {t:'hlever', x:gate3X+0.5, y:11.5, tag:'gate3', label:T('三号闸')},
        /* 主任身上是钥匙图纸 → 地图上也放一份（主任站着不动，直接取） */
        {t:'item',   x:gate3X+3.5, y:9.5,  id:'h_drawing'},
        /* 老保安身上是小刀（小的） */
        {t:'item',   x:corrX0+30.5,y:13.5, id:'knife'},
        {t:'hladder',x:gate3X+14.5,y:18.5, to:'B1', tx:4.5, ty:12.5, label:T('梯子（下一层）')},
        {t:'hstairs',x:4.5, y:11.5, to:'1F', tx:0, ty:0, label:T('下楼')}
      ],
      npcs:[
        /* 老保安：视野很大，但要几秒才反应过来 */
        {kind:'h_guard', name:T('老保安'), x:corrX0+60.5, y:11.5, sight:9.0, cone:0.95, react:2.8, dir:0},
        /* 主任：范围大一点，身上有钥匙图纸 */
        {kind:'h_director', name:T('主任'), x:gate3X+9.5, y:12.5, sight:10.2, cone:1.15, dir:Math.PI, pocket:120}
      ]
    };
  })();

  /* ---------- B1（-1 楼）：入口 20m 有保安 + 2 眼线 → 眼线范围内有工作台 → 工作台 10m 后三扇门 → 另侧 30m 疯子 → 15m 工具房 ---------- */
  (function(){
    var w=210, h=28, g=gnew(w,h);
    /* 入口 */
    hCarve(g,2,12,8,17);
    /* 入口 → 保安：20 米 */
    var d1=hMeters(20), bx=hMeters(20);
    hCarve(g,9,13,d1+8,16);
    /* 保安厅（开阔，装 2 个眼线） */
    var hallX0=d1+9, hallX1=hallX0+14;
    hCarve(g,hallX0,9,hallX1,20);
    /* 工作台厅：在眼线范围内 */
    var craftX0=hallX1+5, craftX1=craftX0+14;
    hCarve(g,craftX0,11,craftX1,18);
    /* 工作台 → 10 米 → 三个门 */
    var d2=hMeters(10), d3=d2+hMeters(4);
    var doorX=craftX1+d3+4;
    hCarve(g,craftX1+1,14,craftX1+d3,15);
    /* 三扇门所在的列：先砌墙，再把「门格」挖成地板，
       这样门关着时由 hardDoorAt 挡、门开了就能过。
       原来整列 hFill 成墙，导致门开了也是墙，永远过不去。 */
    hFill(g,doorX,13,doorX,16);
    hCarve(g,doorX,13,doorX,13);   /* 上：撬棍门 */
    hCarve(g,doorX,14,doorX,14);   /* 中：闸门 */
    /* (doorX,15) 保留墙，避免无门直通 */
    hCarve(g,doorX,16,doorX,16);   /* 下：钥匙门 */
    /* 三扇门后面：一条竖厅（杂物 / 铁门 / 钥匙门） */
    var byx0=doorX+1, byx1=doorX+10;
    hCarve(g,byx0,11,byx1,18);
    hCarve(g,byx0+3,19,byx0+7,24);

    /* 另侧：从入口往下绕一条长路，30 米处是疯子，再 15 米是工具房 */
    hCarve(g,2,18,8,20);        /* 入口下方 */
    var mx0=9, mx1=mx0+hMeters(30);
    hCarve(g,mx0,20,mx1,21);
    var madX=mx1+1;
    /* 疯子厅 */
    hCarve(g,madX,19,madX+10,26);
    var tox0=madX+hMeters(15), tox1=tox0+9;
    hCarve(g,madX+11,22,tox0,23);
    hCarve(g,tox0,20,tox1,26);

    var eR=hRng(seed+33), rooms=[
      {name:T('梯子落点'), x0:2, y0:12, x1:8, y1:17},
      {name:T('地下通道'), x0:9, y0:14, x1:d1+8, y1:15},
      {name:T('保安厅'),   x0:hallX0, y0:9, x1:hallX1, y1:20},
      {name:T('工作台厅'), x0:craftX0, y0:11, x1:craftX1, y1:18},
      {name:T('三门前走廊'), x0:craftX1+1, y0:14, x1:craftX1+d3, y1:15},
      {name:T('三扇门后'),  x0:byx0, y0:11, x1:byx1, y1:18},
      {name:T('下行厅'),    x0:byx0+3, y0:19, x1:byx0+7, y1:24},
      {name:T('疯子厅'),    x0:madX, y0:19, x1:madX+10, y1:26},
      {name:T('工具房'),    x0:tox0, y0:20, x1:tox1, y1:26}
    ];
    var s3=['配电室','储藏室','小隔间'];
    for(var i=0;i<1;i++){
      var rx=hallX0+2+i*4, ry=24;
      hCarve(g,rx,ry,rx+3,ry+2);
      hCarve(g,rx+1,21,rx+1,23);
      rooms.push({name:T(s3[i]), x0:rx, y0:ry, x1:rx+3, y1:ry+2});
    }

    W['B1']={
      key:'B1', name:T('-1楼'), w:w, h:h, g:g, dark:true, rooms:rooms, patrol:[],
      objs:[
        {t:'hladder', x:4.5, y:13.5, to:'2F', tx:0, ty:0, label:T('梯子（上一层）')},
        /* 工作台（Minecraft 图标） */
        {t:'hcraft',  x:craftX0+6.5, y:13.5},
        /* 三扇门 */
        {t:'hgate', x:doorX+0.5, y:13.5, tag:'gd1', label:T('杂物间门'), kind:'crowbar'},
        {t:'hgate', x:doorX+0.5, y:14.9, tag:'gd2', label:T('铁门'),     kind:'gates'},
        {t:'hgate', x:doorX+0.5, y:16.3, tag:'gd3', label:T('钥匙门'),   kind:'key'},
        /* 下去 */
        {t:'hstairs',x:byx0+5.5, y:23.5, to:'B2', tx:5.5, ty:12.5, label:T('下去')},
        /* 疯子 */
        {t:'hmadman',x:madX+5.5, y:22.5, tag:'madman'},
        /* 工具房里的撬棍、大刀、木头 */
        {t:'item',   x:tox0+2.5, y:21.5, id:'h_crowbar'},
        {t:'item',   x:tox0+6.5, y:21.5, id:'h_bigknife'},
        {t:'item',   x:tox0+2.5, y:25.5, id:'wood'}
      ],
      npcs:[
        /* 入口 20 米处的保安 */
        {kind:'h_guard', name:T('地下保安'), x:hallX0+2.5, y:14.5, sight:7.2, cone:0.90, dir:Math.PI},
        /* 两个眼线 */
        {kind:'h_eye', name:T('眼线·上'), x:hallX0+6.5, y:10.5, sight:3.8, cone:Math.PI/2, dir:Math.PI/2},
        {kind:'h_eye', name:T('眼线·下'), x:hallX0+6.5, y:19.5, sight:3.8, cone:Math.PI/2, dir:-Math.PI/2},
        /* 疯子（不站岗，只在疯子厅里扑） */
        {kind:'h_madman', name:T('疯子'), x:madX+5.5, y:22.5, sight:5.6, cone:0.70, dir:Math.PI}
      ]
    };
  })();

  /* ---------- B2（底下）：可以上去 → 下水管道（50% 会死）+ 电话机 ---------- */
  (function(){
    var w=90, h=22, g=gnew(w,h);
    hCarve(g,2,10,9,16);            /* 楼梯落点 */
    hCarve(g,10,12,58,14);          /* 底下长通道 */
    hCarve(g,59,7,74,18);           /* 底下机房（两个东西都在这里） */

    W['B2']={
      key:'B2', name:T('底下'), w:w, h:h, g:g, dark:true,
      rooms:[
        {name:T('楼梯落点'), x0:2, y0:10, x1:9, y1:16},
        {name:T('底下通道'), x0:10, y0:12, x1:58, y1:14},
        {name:T('机房'),     x0:59, y0:7, x1:74, y1:18}
      ],
      patrol:[],
      objs:[
        {t:'hstairs', x:6.5, y:11.5, to:'B1', tx:0, ty:0, label:T('上去')},
        {t:'hpipe',   x:63.5, y:10.5, tag:'pipe', label:T('下水管道')},
        {t:'hphone',  x:69.5, y:15.5, tag:'phone', label:T('电话机')}
      ],
      npcs:[]
    };
  })();

  /* ============ 收尾：补齐 NPC 字段 + 把楼梯的落点互相指好 ============ */
  hardWireStairs();
  for(var fk in W){
    var F=W[fk];
    F.key=fk; F.patrol=F.patrol||[]; F.npcs=F.npcs||[];
    for(var i2=0;i2<F.npcs.length;i2++){
      var n=F.npcs[i2];
      n.floor=fk;
      n.home={x:n.x, y:n.y};
      if(typeof n.dir!=='number') n.dir=Math.PI/2;
      if(typeof n.cone!=='number') n.cone=0.8;
      if(typeof n.sight!=='number') n.sight=5;
      n.state='patrol'; n.ri=0; n.path=null; n.pathT=0;
      n.flash=0; n.alertT=0; n.stuckT=0;
      n.plan=fk; n.planT=99999;
      n.turnSpeed=0; n.realSpeed=0; n.budget=0; n.fixed=true;
    }
  }
  hardDressRooms(seed);
}

/* ---------- 把楼梯的 tx/ty 指到对方的入口 ---------- */
function hardWireStairs(){
  var map={};
  for(var fk in W){
    var F=W[fk];
    for(var i=0;i<F.objs.length;i++){
      var o=F.objs[i];
      if(o.t!=='hstairs') continue;
      map[fk+'>'+o.to]=o;
    }
  }
  for(var fk2 in W){
    var F2=W[fk2];
    for(var j=0;j<F2.objs.length;j++){
      var o2=F2.objs[j];
      if(o2.t!=='hstairs') continue;
      var back=map[o2.to+'>'+fk2];
      if(back){ o2.tx=back.x; o2.ty=back.y; }
    }
  }
}

/* ---------- 每层铺一点「打乱位置」的家具 ----------
   需求：「每楼的东西不要随机，就是东西打乱就行」。
   这里铺的只是装饰（t:'clutter'），只影响长相，不影响任何判定。 */
function hardDressRooms(seed){
  var kinds=['桌','椅','柜','箱','桶','架','灯','纸','盆','柜子'];
  for(var fk in W){
    var F=W[fk]; if(!F) continue;
    var R=hRng((seed||7)+fk.length*977+fk.charCodeAt(0));
    for(var i=0;i<F.rooms.length;i++){
      var r=F.rooms[i];
      var area=(r.x1-r.x0+1)*(r.y1-r.y0+1);
      var n=Math.min(10, Math.max(1, Math.floor(area/18)));
      for(var k=0;k<n;k++){
        var x=r.x0+Math.floor(R()*(r.x1-r.x0+1));
        var y=r.y0+Math.floor(R()*(r.y1-r.y0+1));
        if(!F.g[y] || F.g[y][x]===1) continue;
        var _lb=hPick(kinds,R);
        /* 柜/箱/架/桶 是实体障碍（会挡人）；桌椅纸盆只是装饰 */
        var _solid=('柜箱架桶').indexOf(_lb)>=0;
        F.objs.push({t:'clutter', x:x+0.5, y:y+0.5, label:_lb, solid:_solid});
      }
    }
  }
}

/* ================= 开局 ================= */
function hardStart(diff){
  var seed = HARD.randEach ? (Math.floor(Math.random()*2000000000)+1) : (HARD.seed||12345);
  hardBuildWorld(seed);
  HARD.on=true;
  HARD.spawn = { "1F":{x:6.5,y:12.5}, "2F":{x:4.5,y:11.5}, "B1":{x:4.5,y:13.5}, "B2":{x:5.5,y:12.5} };
  HARD.seed=seed;
  HARD.money=0;
  HARD.gates=0;
  HARD.theftT=0; HARD.theftBy=null;
  HARD.theftDone={};
  HARD.done={};
  HARD.sleep={};

  var d0=DIFF[diff]||DIFF.hard;
  S.diff=diff||'hardest';
  S.mode='play';
  S.mode2='classic';               /* 最困难用摇杆 / 连续移动，不用回合制 */
  S.floor='1F';
  S.px=6.5; S.py=12.5;             /* 教室中央 */
  S.faceDir='down'; S.walkPhase=0;
  S.inv={}; S.catches=0; S.sw={};
  S.msgT=0; S.time=0; S.stairLock=0; S.tookFlag=false; S.gogglesT=0;
  S.shopPick='';
  S.seeLimit=99;                   /* 最困难靠贴身，不靠倒计时 */
  S.speedMul=1;
  S.lives=(d0.lives||1);
  S.everSpotted=false; S.knifeKills=0;
  S.useT=0; S.useItem=''; S.colaT=0; S.stealthT=0;
  S.stepT=0; S.stepDur=0.14;
  S.stepLocked=false; S.stepKey='';
  S.needEnemyTurn=false; S.turnDone=false;
  S.turnBusy=false; S.enemyAnimT=0; S.enemyFrom=null;
  S.teacherHunt=false; S.teacherHuntT=0; S.teacherHuntSteps=0;
  S.flashLike=false; S.flashFloor=''; S.flashOn=false; S.usedFlashPick=false;
  S.camsOff=false; S.carBroken=false; S.elecOpen=false; S.wallBroken=false;
  S.moving=false; S.bobCur=0; S.eyeX=0; S.eyeY=0;
  S.seeT=0; S.seenBy=''; S.safeT=0;
  CHEAT.noClip=false; CHEAT.god=false; CHEAT.fast=false; CHEAT.torchAll=false;
  CHEAT.on=false; CHEAT.banned=false;
  if(typeof updateCheatTag==='function') updateCheatTag();
  try{
    for(var fk in W){ if(W[fk] && typeof doorsBuild==='function') doorsBuild(W[fk]); }
  }catch(e){}
  S.npcs=hardSpawnNpcs();
  S._noCam=true;
  for(var k in input) input[k]=false;
  var ss=document.getElementById('startScr'); if(ss) ss.classList.add('hidden');
  var es=document.getElementById('endScr');   if(es) es.classList.add('hidden');
  if(typeof hardHudInit==='function') hardHudInit();
  if(typeof hidePanel==='function') hidePanel();
  if(typeof refreshPadMode==='function') refreshPadMode();
  if(typeof resetAchPopup==='function') resetAchPopup();
  updateHUD();
  toast(T('最困难：先去教室门口（约 10 米）'));
}

/* 把每层的固定 NPC 汇成一个数组（通用抓捕/绘制逻辑遍历它） */
function hardSpawnNpcs(){
  var out=[];
  for(var fk in W){
    var F=W[fk]; if(!F || !F.npcs) continue;
    for(var i=0;i<F.npcs.length;i++) out.push(F.npcs[i]);
  }
  return out;
}

/* ================= 钩子：门 / 通道 =================
   c_logic 的 isWall() 里会调 window.__hBlocked，
   g_doors 的房门判定也会让位（子页面不用那套门）。 */
function hardSolidAt(f, ix, iy){
  if(!f || !f.objs) return false;
  for(var i=0;i<f.objs.length;i++){
    var o=f.objs[i];
    if(o.t!=='clutter') continue; if(!o.solid && ('柜箱架桶').indexOf(o.label||'')<0) continue;
    if(Math.floor(o.x)===ix && Math.floor(o.y)===iy) return true;
  }
  return false;
}

function hardDoorAt(f, ix, iy){
  if(!f || !f.objs) return null;
  for(var i=0;i<f.objs.length;i++){
    var o=f.objs[i];
    if(o.t!=='hgate') continue;
    /* 门占 1 格，四舍五入到格子 */
    if(Math.round(o.x-0.5)===ix && Math.round(o.y-0.5)===iy) return o;
  }
  return null;
}
/* 返回 true = 这格走不了 */
function hardBlocked(f, ix, iy){
  var d=hardDoorAt(f, ix, iy);
  if(d && !d.open) return true;
  return false;
}

/* ================= 拉闸 ================= */
function hardPullLever(o){
  if(o.pulled){ toast(T('这个闸已经拉过了')); return; }
  o.pulled=true;
  HARD.gates++;
  hardRefreshHud();
  toast(T('拉下 '+o.label+'（共 '+HARD.gates+'/3）'));
  if(HARD.gates>=3){
    toast(T('三个闸全部拉下，铁门通电了'));
  }
}

/* ================= 开门 ================= */
function hardTryDoor(o){
  if(o.open){ toast(T('门已经开了')); return; }
  if(o.kind==='door'){
    if(S.inv.h_wkey){ o.open=true; toast(T('用工作台钥匙拧开了教室门')); }
    else toast(T('教室门锁着 —— 先去 -1 楼的工作台做一把钥匙'));
    return;
  }
  if(o.kind==='crowbar'){
    if(S.inv.h_crowbar){ o.open=true; toast(T('撬棍撬开了杂物间门')); }
    else toast(T('这扇门要撬棍（-1 楼另侧的工具房里有）'));
    return;
  }
  if(o.kind==='gates'){
    if(HARD.gates>=3){ o.open=true; toast(T('三个闸都拉下了，铁门自己弹开了')); }
    else toast(T('铁门要拉完 3 个闸（现在 '+HARD.gates+'/3）'));
    return;
  }
  if(o.kind==='key'){
    if(S.inv.h_hkey){ o.open=true; toast(T('钥匙门开了')); }
    else toast(T('钥匙门锁着 —— 工作台能做一把钥匙'));
    return;
  }
}

/* ================= 偷东西（老师 75 / 主任 120） =================
   需求：「老师身上可以偷取 75 元」—— 所以不能是掉在地上的东西，
   必须贴着人站着，而且不能被他看见。 */
function hardTheftTarget(rad){
  var best=null, bd=rad;
  for(var i=0;i<S.npcs.length;i++){
    var n=S.npcs[i];
    if(n.floor!==S.floor) continue;
    if(!n.pocket) continue;
    if(HARD.theftDone[n.name]) continue;
    var d=Math.hypot(n.x-S.px, n.y-S.py);
    if(d<bd){ bd=d; best=n; }
  }
  return best;
}
function hardDoTheft(n){
  HARD.money += (n.pocket||0);
  HARD.theftDone[n.name]=true;
  var got=n.pocket||0;
  n.pocket=0;
  hardRefreshHud();
  toast(T('从'+n.name+'身上偷到 '+got+' 元'));
}
/* 每帧检查：能不能偷 / 正在偷 */
function hardTickTheft(dt){
  if(!hIsHard()) return;
  var t=hardTheftTarget(1.6);
  if(!t){ HARD.theftT=0; HARD.theftBy=null; return; }
  /* 被看着就不能偷 */
  if(typeof npcSees==='function' && npcSees(t)){
    HARD.theftT=0; HARD.theftBy=null; return;
  }
  if(HARD.theftBy!==t){ HARD.theftBy=t; HARD.theftT=0; }
  HARD.theftT += dt;
  if(HARD.theftT>=2.5){ HARD.theftT=0; hardDoTheft(t); HARD.theftBy=null; }
}

/* ================= 用针管给 NPC 打安眠药 =================
   需求：「安眠药，0 元，是针管，可注射进 npc 的视野范围，30 秒内睡觉」
   → 站在 NPC 视野锥里（或贴身）就能扎，扎完他 30 秒不干活。 */
function hardInject(n){
  if(!S.inv.h_syringe){ toast(T('没有针管')); return false; }
  if(!S.inv.h_pill){ toast(T('针管里没有安眠药（小卖部有，0 元）')); return false; }
  S.inv.h_syringe=false;
  S.inv.h_pill=false;
  HARD.sleep[n.name]=(HARD.sleep[n.name]||0)+30;
  hardRefreshHud();
  toast(T('一针扎进'+n.name+'的胳膊，30 秒内他会睡着'));
  return true;
}
/* 离玩家最近、且还醒着的 NPC */
function hardNearNpc(rad){
  var best=null, bd=rad;
  for(var i=0;i<S.npcs.length;i++){
    var n=S.npcs[i];
    if(n.floor!==S.floor) continue;
    if((HARD.sleep[n.name]||0)>0) continue;
    var d=Math.hypot(n.x-S.px, n.y-S.py);
    if(d<bd){ bd=d; best=n; }
  }
  return best;
}
/* 30 秒倒计时 */
function hardTickSleep(dt){
  for(var k in HARD.sleep){
    if(HARD.sleep[k]<=0) continue;
    HARD.sleep[k]-=dt;
    if(HARD.sleep[k]<=0){ HARD.sleep[k]=0; toast(T(k+'醒了')); }
  }
}

/* ================= 工作台（Minecraft 图标） =================
   需求：钥匙 = 小刀 + 大刀 + 木头 + 钥匙核心 + 钥匙图纸
   可选的「打乱」开关关掉时，这里就是唯一稳定的合成配方。 */
function hardRecipe(){
  return {
    smallKnife: !!S.inv.knife,
    bigKnife:   !!S.inv.h_bigknife,
    wood:       !!S.inv.wood,
    core:       !!S.inv.h_keycore,
    drawing:    !!S.inv.h_drawing
  };
}
function hardCanCraft(){
  var r=hardRecipe();
  return r.smallKnife && r.bigKnife && r.wood && r.core && r.drawing;
}
function hardOpenCraft(){
  var r=hardRecipe();
  function row(ok, txt){ return '<span style="color:'+(ok?'#4ade80':'#f87171')+'">'+(ok?'✅':'❌')+' '+txt+'</span>'; }
  var html='<div class="pitem"><div><b>'+T('做一把钥匙')+'</b><br>'+ 
    '<span style="font-size:10.5px;color:#8ea6c2">'+T('小刀 + 大刀 + 木头 + 钥匙核心 + 钥匙图纸')+'</span>'+ 
    '</div><button id="hDoCraft" '+(hardCanCraft()?'':'disabled')+'>'+T('制作')+'</button></div>';
  html+='<div style="font-size:11.5px;line-height:1.9;margin-top:6px">'+
    row(r.smallKnife, T('小刀（老保安身上）'))+'<br>'+
    row(r.bigKnife,   T('大刀（小卖部 100 元 / -1 工具房）'))+'<br>'+
    row(r.wood,       T('木头（小卖部 50 元 / -1 工具房）'))+'<br>'+
    row(r.core,       T('钥匙核心（一楼老师办公室）'))+'<br>'+
    row(r.drawing,    T('钥匙图纸（二楼主任）'))+'</div>';
  html+='<div style="font-size:11px;color:#8ea6c2;margin-top:6px">'+
    T('钱：')+HARD.money+' 元</div>';
  showPanel(T('工作台'), html);
  var b=document.getElementById('hDoCraft');
  if(b) b.onclick=function(){
    if(!hardCanCraft()) return;
    S.inv.knife=false; S.inv.h_bigknife=false; S.inv.wood=false;
    S.inv.h_keycore=false; S.inv.h_drawing=false;
    S.inv.h_hkey=true; S.inv.h_wkey=true;
    hidePanel();
    hardRefreshHud();
    updateHUD();
    toast(T('钥匙做好了 —— 顺带能做开教室门的钥匙'));
  };
}

/* ================= 下水管道：50% 会死 ================= */
function hardTryPipe(o){
  if(HARD.done.pipe){ toast(T('管道里已经没东西了')); return; }
  if(Math.random()<0.5){
    HARD.done.pipe=true;
    toast(T('你钻进了下水管道……然后卡住了'));
    setTimeout(function(){ hardDeath(T('下水管道太窄，你没能爬出来')); }, 900);
  }else{
    HARD.done.pipe=true;
    toast(T('你从下水管道爬了出去 —— 活着'));
    S.mode='end';
    setTimeout(function(){ hardWin(T('下水管道逃脱'), T('你赌赢了那 50%，从下水管道爬出了学校。')); }, 700);
  }
}

/* ================= 电话机：0-9 / # / * =================
   需求：拨一个 # 就行，然后出对话（对话里能点 github）。
   所以这里是「按键盘 → 显示已拨号码 → 按 # 提交」。 */
var HPHONE = {entered:'', ringing:false};
function hardOpenPhone(){
  if(HARD.done.phone){ toast(T('电话早就挂断了')); return; }
  HPHONE.entered='';
  hardPhoneRender();
}
function hardPhoneRender(){
  var keys=['1','2','3','4','5','6','7','8','9','*','0','#'];
  var html='<div style="text-align:center;font-size:13px;color:#8ea6c2;margin-bottom:6px">'+T('已拨号码')+'</div>';
  html+='<div id="hpNum" style="text-align:center;font-size:22px;letter-spacing:3px;font-weight:700;color:#9fe6ff;min-height:30px;margin-bottom:10px">'+(HPHONE.entered||'—')+'</div>';
  html+='<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">';
  for(var i=0;i<keys.length;i++){
    html+='<button class="hpKey" data-k="'+keys[i]+'" style="padding:10px 0;font-size:16px;font-weight:700;border-radius:9px;border:1px solid rgba(120,200,255,.45);background:rgba(36,60,92,.92);color:#dff0ff">'+keys[i]+'</button>';
  }
  html+='</div>';
  html+='<div style="font-size:11px;color:#8ea6c2;margin-top:9px;line-height:1.7;text-align:center">'+T('提示：只需要一个 #')+'</div>';
  showPanel(T('电话机'), html);
  var bs=document.querySelectorAll('#panelBody .hpKey');
  for(var j=0;j<bs.length;j++){
    (function(b){
      b.onclick=function(){
        var k=b.getAttribute('data-k');
        if(k==='#'){ hardPhoneDial(); return; }
        if(k==='*'){ HPHONE.entered=''; }
        else if(HPHONE.entered.length<10){ HPHONE.entered+=k; }
        var n=document.getElementById('hpNum');
        if(n) n.textContent = HPHONE.entered||'—';
      };
    })(bs[j]);
  }
}
function hardPhoneDial(){
  if(HPHONE.entered!==''){
    toast(T('号码不对…好像只需要一个 #'));
    HPHONE.entered='';
    var n=document.getElementById('hpNum');
    if(n) n.textContent='—';
    return;
  }
  HARD.done.phone=true;
  hardPhoneTalk();
}
/* 那段对话：玩家拨了 #，电话那頭是 ZYN */
function hardPhoneTalk(){
  var lines=[
    {who:'ZYN', txt:T('你拨打了我的电话？看来你知道了')},
    {who:T('玩家'), txt:T('为什么要一个 #？')},
    {who:'ZYN', txt:T('因为 # 是 Root。我一直想拿 root，但是拿不到。对了，打个广告，这是我的 Root 漏洞项目')},
    {who:T('玩家'), txt:'....'},
    {who:'ZYN', txt:T('算了，给你通关了')}
  ];
  var html='';
  for(var i=0;i<lines.length;i++){
    var l=lines[i];
    var me = (l.who!== 'ZYN');
    html+='<div style="display:flex;justify-content:'+(me?'flex-end':'flex-start')+';margin:5px 0">'+
      '<div style="max-width:82%;padding:8px 11px;border-radius:12px;font-size:12.5px;line-height:1.65;'+
      (me?'background:rgba(50,110,190,.92);color:#fff;border-bottom-right-radius:4px'
         :'background:rgba(34,52,74,.95);color:#dbe9f8;border:1px solid rgba(120,170,235,.3);border-bottom-left-radius:4px')+'">'+
      '<b style="font-size:10.5px;opacity:.75">'+l.who+'</b><br>'+l.txt+
      (l.who==='ZYN' && i===2 ? ' <a href="https://github.com/thisisunusername/OpenExploit" target="_blank" rel="noopener" style="color:#7ee0ff;text-decoration:underline;font-weight:700">thisisunusername/OpenExploit</a>' : '')+
      '</div></div>';
  }
  html+='<div style="display:flex;gap:8px;margin-top:12px">'+
    '<button id="hpEnd" style="flex:1;padding:10px;border-radius:10px;border:1px solid rgba(120,220,255,.55);background:rgba(40,130,190,.95);color:#fff;font-size:13px;font-weight:700">'+T('挂断 → 通关')+'</button></div>';
  showPanel(T('电话那头'), html);
  var b=document.getElementById('hpEnd');
  if(b) b.onclick=function(){ hidePanel(); hardWin(T('隐藏结局 · 打通了 Root 专线'), T('你拨了一个 #，电话那头是 ZYN 本人。他说「算了，给你通关了」。')); };
}

/* ================= 疯子：200 元，25% 会死 ================= */
function hardTryMadman(o){
  if(HARD.done.madman){ toast(T('疯子已经被你掏空了')); return; }
  HARD.done.madman=true;
  if(Math.random()<0.25){
    toast(T('疯子突然回头咬了你一口…'));
    setTimeout(function(){ hardDeath(T('你没能从疯子身上拿走那 200 元')); }, 900);
  }else{
    HARD.money+=200;
    hardRefreshHud();
    toast(T('你从疯子身上摸到了 200 元'));
  }
}

/* ================= 死亡 / 通关 ================= */
/* ================= 被 NPC 抓到（hard 专属） =================
   原版 caughtBy() 会 buildWorld() 重建【学校大楼】再把玩家送回 2F 教室，
   在子页面里就会「突然变成 2D 原版」。所以在 hard 下整个拦掉，
   改成：扣一条命 + 清空道具 + 送回本层起点。 */
function hardCheckCatch(dt){
  if(S.mode!=='play' || !HARD.on) return;
  dt = dt||0;
  if(S.safeT>0) S.safeT = Math.max(0, S.safeT-dt);
  var turnMode = (S.mode2!=='classic');
  var contactR = turnMode ? 0.95 : 0.62;
  if(S.stealthT>0) contactR = Math.min(contactR, 0.42);
  for(var i=0;i<S.npcs.length;i++){
    var n=S.npcs[i];
    if(n.floor!==S.floor) continue;
    var d=Math.sqrt(Math.pow(n.x-S.px,2)+Math.pow(n.y-S.py,2));
    if(d<contactR){ if(S.safeT>0) continue; hardCaughtBy(n); return; }
  }
  if(S.safeT>0){ S.seeT=0; return; }
  var watcher=null, watchers=0;
  for(var j=0;j<S.npcs.length;j++){
    var m=S.npcs[j];
    if(m.floor!==S.floor) continue;
    if(npcSees(m)){ watchers++; if(!watcher) watcher=m; }
  }
  if(watchers>0){
    S.seenBy = watcher?watcher.name:'';
    S.seeT += dt;
    var lim=(typeof S.seeLimit==='number'? S.seeLimit : 3);
    if(S.seeT>=lim){ hardCaughtBy(watcher || {name:T('x')}); return; }
  } else {
    S.seeT = Math.max(0, S.seeT - dt*2.0);
    if(S.seeT<=0) S.seenBy='';
  }
}
function hardCaughtBy(n){
  if(!hIsHard()) return;
  S.safeT = 0;
  S.lives = (S.lives||1) - 1;
  var nm = (n && n.name) ? n.name : T('人');
  if(S.lives<=0){ hardDeath(T('被 ')+nm+T(' 抓住了')); return; }
  /* 丢东西，但地图不重建（重建会把 hard 地图冲掉） */
  S.inv = {};
  HARD.money = 0;
  HARD.gates = 0;
  HARD.theftT = 0; HARD.theftBy = null;
  HARD.sleep = {};
  /* 闸 / 门 也复位 */
  try{
    for(var fk in W){
      var F=W[fk]; if(!F||!F.objs) continue;
      for(var i=0;i<F.objs.length;i++){
        var o=F.objs[i];
        if(o.t==='hgate' && o.kind!=='door') o.open=false;
        if(o.t==='hlever') o.pulled=false;
      }
    }
  }catch(e){}
  /* 回到本层起点 */
  var back = HARD.spawn || {};
  var fk2 = back[S.floor] ;
  if(!fk2) S.px=6.5, S.py=12.5;
  else { S.px=fk2.x; S.py=fk2.y; }
  S.px = Math.floor(S.px)+0.5; S.py = Math.floor(S.py)+0.5;
  S.safeT = 2.5;                 /* 保护期 */
  S.stairLock = 0.6;
  S._noCam = true;
  S.seeT = 0; S.seenBy = '';
  S.moving=false;
  hardRefreshHud(); updateHUD();
  toast(T('被 ')+nm+T(' 抓住了！丢了所有东西，剩下 ')+S.lives+T(' 条命'));
}
function hardDeath(why){
  if(S.mode!=='play') return;
  S.mode='end';
  Object.keys(input).forEach(function(k){ input[k]=false; });
  hidePanel();
  var el=document.getElementById('endScr');
  var t=document.getElementById('endTitle');
  t.textContent = T('死在了最困难里');
  t.style.color='#ef4444';
  t.style.textShadow='0 0 22px #ef444488';
  document.getElementById('endDesc').innerHTML =
    (why||T('你没能活着出去。'))+
    '<br><br><span style="color:#8ea6c2;font-size:12px">'+T('难度：')+T('最困难')+
    ' · '+T('地图种子 ')+HARD.seed+' · '+T('钱 ')+HARD.money+'</span>';
  if(el) el.classList.remove('hidden');
}
function hardWin(title, desc){
  if(S.mode==='end' && HARD._won) return;
  HARD._won=true;
  S.mode='end';
  Object.keys(input).forEach(function(k){ input[k]=false; });
  hidePanel();
  var el=document.getElementById('endScr');
  var t=document.getElementById('endTitle');
  t.textContent = title;
  t.style.color='#22c55e';
  t.style.textShadow='0 0 22px #22c55e88';
  document.getElementById('endDesc').innerHTML =
    desc+
    '<br><br><span style="color:#8ea6c2;font-size:12px">'+T('难度：')+T('最困难')+
    ' · '+T('用时 ')+S.time.toFixed(1)+'s · '+T('地图种子 ')+HARD.seed+'</span>';
  if(el) el.classList.remove('hidden');
}

/* ================= HUD：钱 / 闸 / 睡着的人 / 偷窃进度 ================= */
function hardHudInit(){
  var bar=document.getElementById('hardBar');
  if(bar) bar.style.display='flex';
  hardRefreshHud();
}
function hardRefreshHud(){
  var m=document.getElementById('hardMoney');
  if(m) m.textContent=HARD.money;
  var g=document.getElementById('hardGates');
  if(g) g.textContent=HARD.gates+'/3';
  var sf=document.getElementById('hardSleep');
  if(sf){
    var n=0; for(var k in HARD.sleep) if(HARD.sleep[k]>0) n++;
    sf.textContent=n;
    sf.parentNode.style.display = n>0 ? '' : 'none';
  }
  /* 偷窃进度条 */
  var tw=document.getElementById('hardTheftWrap');
  if(tw){
    if(HARD.theftT>0.02 && HARD.theftBy){
      tw.classList.add('on');
      var tb=document.getElementById('hardTheftBar');
      if(tb) tb.style.width = Math.round(Math.min(1,HARD.theftT/2.5)*100)+'%';
      var tt=document.getElementById('hardTheftTxt');
      if(tt) tt.textContent = T('正在偷 ')+HARD.theftBy.name+T('…别动')+' '+(2.5-HARD.theftT).toFixed(1)+'s';
    } else tw.classList.remove('on');
  }
}

/* ================= 每帧 tick ================= */
function hardTick(dt){
  if(!hIsHard()) return;
  hardTickSleep(dt);
  hardTickTheft(dt);
  if(HARD.theftT>0 || HARD.theftBy) hardRefreshHud();
}
/* 爬梯子走到格子就会自动触发（不用按 E，梯子是个洞） */
function hardStairCheck(){
  if(!hIsHard()) return;
  if(S.stairLock>0) return;
  var f=fl(); if(!f) return;
  for(var i=0;i<f.objs.length;i++){
    var o=f.objs[i];
    if(o.t!=='hladder') continue;
    var dx=Math.abs(o.x-S.px), dy=Math.abs(o.y-S.py);
    if(dx<0.7 && dy<0.7){
      goFloor(o.to, o.tx, o.ty);
      return;
    }
  }
}

/* ================= 互动总入口（覆写 interact） ================= */
function hardNearObj(rad){
  var f=fl(); if(!f) return null;
  var prio={hgate:0, hlever:0, hcraft:0, hphone:0, hpipe:0, hmadman:0, hshop:0, hstairs:0};
  var best=null, bKey=1e9;
  for(var i=0;i<f.objs.length;i++){
    var o=f.objs[i];
    var d=Math.sqrt(Math.pow(o.x-S.px,2)+Math.pow(o.y-S.py,2));
    if(d>rad) continue;
    var pr=(prio[o.t]!==undefined)?prio[o.t]:5;
    var key=pr*100+d;
    if(key<bKey){ bKey=key; best=o; }
  }
  return best;
}
function hardInteract(){
  if(!hIsHard()) return;
  var f=fl(); if(!f) return;
  var o=hardNearObj(1.6);

  /* ---------- 1) 针管优先：身边有人且手里有药，开面板选 ---------- */
  var victim = hardNearNpc(3.4);
  if(o && (o.t==='hgate'||o.t==='hlever'||o.t==='hcraft'||o.t==='hphone'||o.t==='hpipe'||o.t==='hmadman'||o.t==='hshop'||o.t==='hstairs')){
    victim=null;      /* 眼前就是物件，先搞物件 */
  }
  if(victim && S.inv.h_syringe && S.inv.h_pill){
    hardInject(victim);
    return;
  }

  if(!o){ toast(T('这里没有可以互动的东西')); return; }

  /* ---------- 2) 闸 ---------- */
  if(o.t==='hlever'){ hardPullLever(o); return; }
  /* ---------- 3) 子页面的门 ---------- */
  if(o.t==='hgate'){ hardTryDoor(o); return; }
  /* ---------- 4) 工作台 ---------- */
  if(o.t==='hcraft'){ hardOpenCraft(); return; }
  /* ---------- 5) 电话 ---------- */
  if(o.t==='hphone'){ hardOpenPhone(); return; }
  /* ---------- 6) 下水管道 ---------- */
  if(o.t==='hpipe'){ hardTryPipe(o); return; }
  /* ---------- 7) 疯子 ---------- */
  if(o.t==='hmadman'){ hardTryMadman(o); return; }
  /* ---------- 8) 小卖部 ---------- */
  if(o.t==='hshop'){ hardOpenShop(); return; }
  /* ---------- 9) 楼梯 ---------- */
  if(o.t==='hstairs'){ goFloor(o.to, o.tx, o.ty); return; }
  /* ---------- 10) 地上物品 ---------- */
  if(o.t==='item'){
    if(S.inv[o.id]){ toast(T('已经拿过了')); return; }
    S.inv[o.id]=true;
    removeObj(o);
    hardRefreshHud(); updateHUD();
    toast(T('获得 ')+hitem(o.id).name);
    return;
  }
  toast(T('这个暂时用不了'));
}

/* ================= 小卖部（最困难版：要钱） =================
   需求：刀（大的）100 元 / 木头 50 元 / 安眠药 0 元（是针管） */
function hardOpenShop(){
  var list=[
    {id:'h_bigknife', price:100, desc:T('大刀：做钥匙要用它，也能护身')},
    {id:'wood',       price:50,  desc:T('木头：做钥匙要用')},
    {id:'h_pill',     price:0,   desc:T('安眠药（针管）：30 秒内让一个 NPC 睡着')}
  ];
  var html='<div style="font-size:12px;color:#8ea6c2;margin-bottom:6px">'+T('现有 ')+HARD.money+' '+T('元')+'</div>';
  for(var i=0;i<list.length;i++){
    var it=list[i];
    var owned = !!S.inv[it.id] || (it.id==='h_pill' && !!S.inv.h_syringe);
    var afford = HARD.money>=it.price;
    var lbl = owned ? T('已拥有') : (it.price===0 ? T('免费') : (it.price+' '+T('元')));
    html+='<div class="pitem"><div><b>'+hitem(it.id).name+'</b><br>'+
      '<span style="font-size:10.5px;color:#8ea6c2">'+it.desc+'</span></div>'+
      '<button data-buy="'+it.id+'" '+(owned||!afford?'disabled':'')+'>'+lbl+'</button></div>';
  }
  html+='<div style="font-size:11px;color:#8ea6c2;margin-top:6px;line-height:1.7">'+
    T('钱不够？老师身上有 75 元，主任有 120 元，-1 楼的疯子有 200 元（25% 会死）')+'</div>';
  showPanel(T('小卖部'), html);
  var bs=document.querySelectorAll('#panelBody button[data-buy]');
  for(var j=0;j<bs.length;j++){
    (function(b){
      b.onclick=function(){
        var id=b.getAttribute('data-buy');
        var it2=null;
        for(var q=0;q<list.length;q++) if(list[q].id===id) it2=list[q];
        if(!it2) return;
        if(HARD.money<it2.price){ toast(T('钱不够')); return; }
        HARD.money-=it2.price;
        if(id==='h_pill'){ S.inv.h_pill=true; S.inv.h_syringe=true; }
        else S.inv[id]=true;
        hardRefreshHud(); updateHUD();
        toast(T('买到 ')+hitem(id).name);
        hardOpenShop();
      };
    })(bs[j]);
  }
}

/* ================= 渲染钩子：drawObj 里新增的物件类型 =================
   e_render.js 的 drawObj 末尾会调 window.__hDrawObj(o)，
   返回 true 表示「我已经画完了」，原函数就不再往下走。 */
function hardDrawObj(o){
  var x=o.x*scale, y=o.y*scale, s=scale;
  ctx.save();
  /* 【关键】道具必须在这里画完。
     原版 drawObj 里 item 分支写的是 ITEM[o.id].color ——
     我们的 h_keycore / h_crowbar 这些不在 ITEM 里，进去就是
     读 undefined 的 color 直接抛 TypeError，然后整帧渲染断掉，
     玩家看到的是一片空白（“看不到”的真因）。
     所以 h_ 开头的道具一律在这里接走，不再下发。 */
  if(o.t==='item'){
    var it=hitem(o.id);
    var bob=Math.sin(S.time*3+(o.x+o.y))*s*0.06;
    ctx.shadowColor=it.color; ctx.shadowBlur=14;
    ctx.fillStyle=it.color;
    ctx.beginPath(); ctx.arc(x,y+bob,s*0.30,0,Math.PI*2); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+(s*0.38)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#0b1220';
    ctx.fillText(it.icon, x, y+bob);
    ctx.restore();
    return true;
  }
  if(o.t==='hlever'){
    var on=!!o.pulled;
    ctx.fillStyle= on?'#22c55e':'#64748b';
    ctx.shadowColor= on?'#22c55e':'rgba(0,0,0,0)'; ctx.shadowBlur=on?16:0;
    roundRect(x-s*0.28,y-s*0.34,s*0.56,s*0.68,3); ctx.fill();
    ctx.shadowBlur=0;
    ctx.strokeStyle='#0b1220'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(x,y-s*0.14); ctx.lineTo(x+(on?0:s*0.12), y+s*0.14); ctx.stroke();
    ctx.font='600 '+Math.max(8,s*0.22)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle='rgba(220,235,255,.85)'; ctx.fillText(o.label||T('闸'), x, y-s*0.24);
  } else if(o.t==='hgate'){
    var col = o.open ? '#22c55e' : (o.kind==='door'?'#ef4444':(o.kind==='gates'?'#a78bfa':(o.kind==='key'?'#facc15':'#94a3b8')));
    ctx.fillStyle=col; ctx.shadowColor=col; ctx.shadowBlur=o.open?4:12;
    ctx.fillRect(x-s*0.13, y-s*0.52, s*0.26, s*1.04);
    ctx.shadowBlur=0;
    ctx.font='600 '+Math.max(8,s*0.22)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle='rgba(230,240,255,.88)';
    ctx.fillText((o.open?'🔓':'🔒')+(o.label||''), x, y-s*0.5);
  } else if(o.t==='hcraft'){
    /* 【Minecraft 工作台】需求：「工作台图标用 Minecraft 的」
       画法：正方形木棕色底 + 上三分之一的浅色台面 +
       顶部一整排深色格子 + 中间 2x2 的网格孔位。 */
    var gx=x-s*0.40, gy=y-s*0.34, gw=s*0.80, gh=s*0.68;
    ctx.shadowColor='#b98b5a'; ctx.shadowBlur=14;
    /* 木底座 */
    ctx.fillStyle='#8a5a3b';
    roundRect(gx, gy+gh*0.34, gw, gh*0.66, 3); ctx.fill();
    /* 台面 */
    ctx.fillStyle='#c08a5a';
    roundRect(gx, gy, gw, gh*0.40, 3); ctx.fill();
    ctx.shadowBlur=0;
    /* 台面上的网格 */
    ctx.strokeStyle='#6b4227'; ctx.lineWidth=Math.max(1,s*0.035);
    var k1=gx+gw*0.12, k2=gx+gw*0.88, r1=gy+gh*0.08, r2=gy+gh*0.34;
    ctx.strokeRect(k1, r1, k2-k1, r2-r1);
    ctx.beginPath();
    ctx.moveTo(k1+(k2-k1)/2, r1); ctx.lineTo(k1+(k2-k1)/2, r2);
    ctx.moveTo(k1, r1+(r2-r1)/2); ctx.lineTo(k2, r1+(r2-r1)/2);
    ctx.stroke();
    /* 下摆的工具线 */
    ctx.fillStyle='#5c3a22';
    ctx.fillRect(gx+gw*0.16, gy+gh*0.56, gw*0.66, Math.max(1,s*0.05));
    ctx.fillRect(gx+gw*0.16, gy+gh*0.76, gw*0.48, Math.max(1,s*0.05));
  } else if(o.t==='hphone'){
    var pulse=(HARD.done.phone?0:0.5+0.5*Math.sin(S.time*4));
    ctx.fillStyle='#334155';
    ctx.shadowColor='#38bdf8'; ctx.shadowBlur=6+pulse*10;
    roundRect(x-s*0.28,y-s*0.30,s*0.56,s*0.60,4); ctx.fill();
    ctx.shadowBlur=0;
    /* 听筒 */
    ctx.fillStyle='#0f172a';
    roundRect(x-s*0.24,y-s*0.26,s*0.48,s*0.14,3); ctx.fill();
    /* 按键 */
    ctx.fillStyle='rgba(140,200,255,.85)';
    for(var a=0;a<3;a++) for(var b=0;b<3;b++){
      ctx.beginPath();
      ctx.arc(x-s*0.12+a*s*0.12, y+s*0.02+b*s*0.11, Math.max(1,s*0.028), 0, Math.PI*2);
      ctx.fill();
    }
    ctx.font='700 '+Math.max(8,s*0.24)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle='#7ee0ff'; ctx.fillText('☎', x, y-s*0.34);
  } else if(o.t==='hpipe'){
    ctx.strokeStyle='#64748b'; ctx.lineWidth=Math.max(2,s*0.10);
    ctx.beginPath();
    ctx.arc(x, y, s*0.30, 0, Math.PI*2);
    ctx.stroke();
    ctx.fillStyle='#0b1220';
    ctx.beginPath(); ctx.arc(x, y, s*0.20, 0, Math.PI*2); ctx.fill();
    ctx.font='600 '+Math.max(8,s*0.22)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle= HARD.done.pipe ? 'rgba(140,160,180,.7)' : '#94a3b8';
    ctx.fillText((HARD.done.pipe?'✓ ':'')+(o.label||T('下水管道')), x, y-s*0.32);
  } else if(o.t==='hmadman'){
    var used=!!HARD.done.madman;
    ctx.fillStyle= used ? '#475569' : '#dc2626';
    ctx.shadowColor= used?'rgba(0,0,0,0)':'#dc2626'; ctx.shadowBlur=used?0:16;
    roundRect(x-s*0.30,y-s*0.30,s*0.60,s*0.60,6); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+Math.max(9,s*0.34)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#fff'; ctx.fillText(used?'💀':'🤪', x, y);
    ctx.font='600 '+Math.max(8,s*0.20)+'px sans-serif';
    ctx.textBaseline='bottom';
    ctx.fillStyle= used?'rgba(150,170,190,.7)':'#fca5a5';
    ctx.fillText((o.label||T('疯子'))+(used?'':' · 200'), x, y-s*0.34);
  } else if(o.t==='hshop'){
    ctx.fillStyle='#f59e0b'; ctx.shadowColor='#f59e0b'; ctx.shadowBlur=12;
    roundRect(x-s*0.38,y-s*0.34,s*0.76,s*0.68,5); ctx.fill();
    ctx.shadowBlur=0;
    ctx.font='700 '+Math.max(9,s*0.40)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#1a1200'; ctx.fillText('¥', x, y);
  } else if(o.t==='hladder'){
    /* 梯子：两根竖杆 + 横撑 */
    ctx.strokeStyle='#c08a5a'; ctx.lineWidth=Math.max(2,s*0.07);
    ctx.beginPath();
    ctx.moveTo(x-s*0.22, y-s*0.42); ctx.lineTo(x-s*0.22, y+s*0.42);
    ctx.moveTo(x+s*0.22, y-s*0.42); ctx.lineTo(x+s*0.22, y+s*0.42);
    for(var ry=-0.3; ry<0.42; ry+=0.24){
      ctx.moveTo(x-s*0.22, y+ry*s); ctx.lineTo(x+s*0.22, y+ry*s);
    }
    ctx.stroke();
    ctx.font='600 '+Math.max(8,s*0.20)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='bottom';
    ctx.fillStyle='rgba(220,200,170,.9)';
    ctx.fillText(o.label||T('梯子'), x, y-s*0.46);
  } else if(o.t==='hstairs'){
    ctx.fillStyle='rgba(56,189,248,.20)';
    ctx.strokeStyle='rgba(120,220,255,.8)'; ctx.lineWidth=1.6;
    roundRect(x-s*0.42,y-s*0.42,s*0.84,s*0.84,5); ctx.fill(); ctx.stroke();
    ctx.font='700 '+Math.max(8,s*0.30)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#7ee0ff'; ctx.fillText('↕', x, y);
    ctx.font='600 '+Math.max(8,s*0.20)+'px sans-serif';
    ctx.textBaseline='bottom';
    ctx.fillText(o.label||'', x, y-s*0.48);
  } else if(o.t==='clutter'){
    /* 装饰物：就一个小方块 + 一个字，不影响任何判定 */
    ctx.globalAlpha=0.55;
    ctx.fillStyle='rgba(120,140,170,.55)';
    roundRect(x-s*0.16, y-s*0.16, s*0.32, s*0.32, 2); ctx.fill();
    ctx.globalAlpha=0.75;
    ctx.font=Math.max(7,s*0.20)+'px sans-serif';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='rgba(200,220,245,.8)';
    ctx.fillText(o.label||'', x, y);
  } else {
    ctx.restore();
    return false;      /* 不是我的 —— 交给原 drawObj */
  }
  ctx.restore();
  return true;
}

/* ================= NPC 绘制：站岗的人不能画视野锥吗？ =================
   能画 —— 但需求说老师「不会动，但是有 4 个东南西北的眼线」，
   玩家需要看得见危险在哪。所以视野锥照画，只是颜色区分：
     老师/主任 红、眼线 橙、睡着的人灰。 */
function hardNpcColor(n){
  if((HARD.sleep[n.name]||0)>0) return '#475569';
  if(n.kind==='h_eye') return '#fb923c';
  if(n.kind==='h_madman') return '#dc2626';
  if(n.kind==='h_director') return '#f43f5e';
  if(n.kind==='h_guard') return '#8b93ff';
  return '#ff6b6b';
}
/* 在 e_render 的 drawNpc 末尾调：画「睡」标记 + 口袋剩余钱 */
function hardNpcTag(n, x, y, s){
  ctx.save();
  ctx.font='700 '+Math.max(8,s*0.26)+'px sans-serif';
  ctx.textAlign='center'; ctx.textBaseline='bottom';
  if((HARD.sleep[n.name]||0)>0){
    ctx.fillStyle='#a5b4fc';
    ctx.fillText('💤 '+Math.ceil(HARD.sleep[n.name])+'s', x, y-s*0.46);
  } else if(n.pocket && !HARD.theftDone[n.name]){
    ctx.fillStyle='rgba(250,204,21,.85)';
    ctx.fillText('💰'+n.pocket, x, y-s*0.46);
  }
  ctx.restore();
}

/* ================= 子页面菜单 ================= */
function hardMenuInit(){
  var btn=document.getElementById('hStartBtn');
  if(btn) btn.onclick=function(){
    HARD._won=false;
    hardStart('hardest');
  };
  var rnd=document.getElementById('hRandChk');
  if(rnd){
    rnd.checked=HARD.randEach;
    rnd.onchange=function(){ HARD.randEach=!!rnd.checked; };
  }
  var back=document.getElementById('hBackBtn');
  if(back) back.onclick=function(){ location.href='../index.html'; };   /* HARD/index.html -> ../index.html */
}

/* ================= 启动：挂钩子 + 初始化 ================= */
function hardBoot(){
  /* 1) 门：isWall / tileBlocked / canStand 都最终落到 isWall，
        所以只要在 isWall 里插一层就行。不重写整个函数 ——
        把它包起来，先问子页面，再问原来的墙。 */
  try{
    if(typeof isWall==='function' && !isWall.__hardWrapped){
      var _isWall = isWall;
      var _wrapped = function(f,x,y){
        if(HARD.on && f){
          var ix=Math.floor(x), iy=Math.floor(y);
          if(hardDoorAt(f, ix, iy)){
            var d=hardDoorAt(f, ix, iy);
            if(!d.open) return true;   /* 关着的门 = 墙 */
            if(hardSolidAt(f, ix, iy)) return true;
          }
        }
        return _isWall(f,x,y);
      };
      _wrapped.__hardWrapped=true;
      isWall=_wrapped;
    }
  }catch(e){}

  /* 1b) 物件绘制：drawObj 是唯一入口，原版里没有调用钩子，
         所以这里必须把 drawObj 本体包起来，而不是挂 window。
         顺序很重要：hardDrawObj 认领了就返回 true，不再下发。 */
  try{
    if(typeof drawObj==='function' && !drawObj.__hardWrapped){
      var _drawObj=drawObj;
      var _dob=function(o){
        if(HARD.on){
          var claimed=false;
          try{ claimed = hardDrawObj(o); }catch(e){ console.error('hardDrawObj', e); }
          if(claimed) return;
        }
        return _drawObj(o);
      };
      _dob.__hardWrapped=true;
      drawObj=_dob;
    }
  }catch(e){}
  /* 1c) 视野缩放：hard 地图「不要那么小」——格子放大、一屏少看几格。
          computeView 和本文件在同一个 IIFE 里，直接重赋值即可（不改原版
          e_render.js），而且只在 HARD.on 时生效，学校模式完全不受影响。 */
  try{
    if(typeof computeView==='function' && !computeView.__hardZoom){
      var _cv=computeView;
      var _cvw=function(){
        var f=_cv();
        if(HARD.on && f){
          var tiles=(S.mode2==='classic')?10:12;  /* 原版 13/15，这里收小 = 格子更大 */
          var sc=Math.min(CW/tiles, viewH/tiles);
          sc=Math.max(10, Math.min(sc,72));         /* 上限放宽，真正放大 */
          scale=sc; S._scale=sc;
        }
        return f;
      };
      _cvw.__hardZoom=true;
      computeView=_cvw;
    }
  }catch(e){}
  /* 1d) checkCatch -> hardCheckCatch: 原版 caughtBy 会 buildWorld 重建学校，子页面里会变回 2D 原版 */
  try{
    if(typeof checkCatch==="function" && !checkCatch.__hardCatch){
      var _cc=checkCatch;
      var _ccw=function(dt){
        if(hIsHard()){ hardCheckCatch(dt); return; }
        return _cc.apply(null, arguments);
      };
      _ccw.__hardCatch=true;
      checkCatch=_ccw;
    }
  }catch(e){}
  /* 2) 互动：按键 E → hardInteract（不碰学校模式） */
  try{
    if(typeof interact==='function' && !interact.__hardWrapped){
      var _interact=interact;
      var _iact=function(){
        if(hIsHard()){ hardInteract(); return; }
        return _interact.apply(null, arguments);
      };
      _iact.__hardWrapped=true;
      interact=_iact;
    }
  }catch(e){}

  /* 3) 换层自动触发梯子 + 每帧 tick
        挂到 loop 里最省事的方式是包一层 drawAll（每帧必调）。 */
  try{
    if(typeof drawAll==='function' && !drawAll.__hardWrapped){
      var _drawAll=drawAll;
      var _da=function(){
        if(HARD.on && S.mode==='play'){
          hardStairCheck();
        }
        return _drawAll.apply(null, arguments);
      };
      _da.__hardWrapped=true;
      drawAll=_da;
    }
  }catch(e){}

  /* 4) 绘制：drawObj 末尾的钩子 */
  window.__hDrawObj = function(o){ return HARD.on ? hardDrawObj(o) : false; };
  window.__hNpcColor = function(n){ return HARD.on ? hardNpcColor(n) : null; };
  window.__hNpcTag   = function(n,x,y,s){ if(HARD.on) hardNpcTag(n,x,y,s); };

  /* 5) 菜单 */
  hardMenuInit();
}

/* 每帧 tick 从 loop 里调
   —— 直接把 drawAll 包了一层做 stairCheck，
   tick 需要 dt，所以再包 requestAnimationFrame 太重，
   改成在 drawAll 里用 S.time 自己算帧间隔。 */
var _hLastT=0;
function hardTickByTime(){
  if(!HARD.on || S.mode!=='play') return;
  var now=S.time;
  var dt=(_hLastT>0) ? Math.min(0.05, now-_hLastT) : 0;
  _hLastT=now;
  if(dt>0) hardTick(dt);
}
/* 把 tick 也挂进 drawAll 包装 */
(function(){
  if(typeof drawAll==='function' && !drawAll.__hardTick){
    var _d2=drawAll;
    var _w=function(){
      if(HARD.on) hardTickByTime();
      return _d2.apply(null, arguments);
    };
    _w.__hardWrapped=true;
    _w.__hardTick=true;
    drawAll=_w;
  }
})();

/* ================= 子页面启动引导 ================= */
/* 这段只在 hard.html 子页面里生效：主页面 index.html 不含本文件，
   所以不用担心它会去改学校模式的启动流程。 */
(function(){
  /* 1) 先把钩子挂好：之后 buildWorld / 输入 / 渲染都会走到包装版 */
  try{ hardBoot(); }catch(e){ console.error('hardBoot failed', e); }
  /* 2) 基础初始化。注意不再调 startGame()，地图由 hardStart 负责 */
  try{ resize(); }catch(e){ console.error('resize', e); }
  try{ buildWorld(); }catch(e){ console.error('buildWorld', e); }
  try{ if(typeof achLoad==='function') achLoad(); }catch(e){}
  try{ if(typeof themeLoad==='function') themeLoad(); if(typeof themeApply==='function') themeApply(); }catch(e){}
  try{ if(typeof renderAchChip==='function') renderAchChip(); }catch(e){}
  try{ if(typeof bindInput==='function') bindInput(); }catch(e){ console.error('bindInput', e); }
  /* 3) 结束界面按钮 */
  var ab=document.getElementById('againBtn');
  if(ab) ab.onclick=function(){ try{ HARD._won=false; hardStart('hardest'); }catch(e){ console.error(e); alert('重开失败：'+e); } };
  var bm=document.getElementById('backMenuBtn');
  if(bm) bm.onclick=function(){
    S.mode='menu';
    var e1=document.getElementById('endScr'); if(e1) e1.classList.add('hidden');
    var s1=document.getElementById('startScr'); if(s1) s1.classList.remove('hidden');
  };
  var pc=document.getElementById('panelClose');
  if(pc) pc.onclick=function(){ if(typeof hidePanel==='function') hidePanel(); };
  /* 4) 面板 / 手机等浮层也要能关 */
  S.mode='menu';
})();
