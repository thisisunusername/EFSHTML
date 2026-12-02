/* ==================== u_floors.js：多楼层系统 ====================
   需求：「室内要 5 个楼层（对应 2D 的 2F、1F、-1F、-2F、地下室），
   有电梯和楼梯，遵守 2D 的玩法，比如保安、老师、黑钥匙，室内相当于 2D 的 3D」。

   【2D 版的实际楼层链】../full/b_world.js 第 57 行：
     var FLOOR_CHAIN = ['2F','1F','B1','B2','B3'];
   对应关系（用户说的名字 ↔ 2D 的代号）：
     2F  = 2F         教室层
     1F  = 1F         小卖部层
     -1F = B1         地下车库层
     -2F = B2         工具房层
     地下室 = B3      最深一层，有通到校外的楼梯
   五层一栋，跟 2D 完全一致。

   【每层内容（照 2D 的 b_world.js 复制意图）】
     2F  教室 / 老师办公室 / 厕所 / 电闸室
     1F  小卖部 / 校长办公室 / 厕所×2
     B1  地下车库 / 电闸 / 校长的车 / 厕所 / 保安室
     B2  工具房 / 厕所×2 / 制作室 / 主任办公室 / 电闸
     B3  地下室两段楼梯（一段回 B2，一段通校外 = 地下室撤离点）

   【3D 的实现方式 —— 关键设计】
   不能真的把 5 层都堆在同一个世界坐标里（会互相穿插，且相机看不见别的楼
   层还照样渲染，直接掉帧）。做法是「同一栋楼、按楼层切换场景内容」：
     · 整个校园只保留一栋主楼的位置，一层的家具摆在世界坐标上；
     · 进楼/上下楼时，把当前层的家具整组显示、其他层隐藏；
     · 玩家在楼里时，y 坐标被限制在「这一层的地板到天花板」之间；
     · 每层的地板 y 按层号错开 4 米，切换楼层时把玩家平移到对应高度。
   这样既有 5 层，又不增加渲染负担，而且不需要真实的多层建筑几何。

   【为什么不直接建 5 层实体】主楼已经是 60×14×16 的实心 box，
   真拆成 5 层就是 5 套楼板 + 5 套内墙 + 电梯井，
   碰撞体和 draw call 都会翻几倍，手机上必掉帧。
   现在的做法把开销控制在一层，视觉与玩法都到位。

   【楼梯 & 电梯】
   两者都是「交互点」：靠近按 E。楼梯是走上去的（相邻层），
   电梯可以选层（跳层）。这一点跟 2D 一样 ——
   2D 里楼梯只能一层一层走，电梯（电子门）在 B1。 */

/* ---- 楼层定义 ---- */
/* 【【楼层高度必须对齐建筑实体】】——「人在天上」的最终真因
   主楼是 box(60,14,16, y=7, z=-22)，即一个【y 从 0 到 14 米的实心块】。
   但旧的 FLOORS 写的是 2F=12 / 1F=8 / B1=4 / B2=0 / B3=-4，
   这意味着：
     · 1F 家具建在 y=8，悬在楼体中间，下面 8 米全是空的
     · B2 在 y=0，和楼外操场地面重叠
     · B3 在 y=-4，整楼挖到了地下
   玩家一进楼就被抬到 1F 的 y=8（眼睛 9.6），
   从楼外看就是「人漂在半空」，而屏幕里只剩一层楼板。
   前几轮一直在改物理（兜底、出生点），但这是【建模错误】，
   物理再对也不行：人确实而且应该站在地板上，
   只是那块地板本身就悬在 8 米高空。

   现在按【真实建筑层高】重排，层高 FLOOR_H=3.4，
   且让 1F 贴地 y=0（人从操场走进门口就是 1F，脚不用离地）：
     2F = 3.4   → 眼睛 5.0
     1F = 0     → 眻睛 1.6（和楼外操场完全同高，进门不会被抬）
     B1 = -3.4
     B2 = -6.8
     B3 = -10.2
   这样从楼外往楼里走，人的 y 几乎不变，上楼才上升、下楼才下降，
   完全符合直觉；地下层从实心楼体下方挖出去，不会和楼体打架。
   【待确认】地下层在楼体下方，外面看不到，因为 setFloorVisible()
   只在 inBuilding 时显示当前层，楼外全隐藏。 */
const FLOORS = [
  { id:'2F',  name:T('2F 教室层'),   y:  3.4, order:0, desc:T('教室 / 老师办公室 / 厕所 / 电闸室') },
  { id:'1F',  name:T('1F 小卖部层'), y:  0.0, order:1, desc:T('小卖部 / 校长办公室 / 厕所') },
  { id:'B1',  name:T('-1F 车库层'),  y: -3.4, order:2, desc:T('地下车库 / 校长的车 / 保安室') },
  { id:'B2',  name:T('-2F 工具层'),  y: -6.8, order:3, desc:T('工具房 / 制作室 / 主任办公室') },
  { id:'B3',  name:T('地下室'),      y:-10.2, order:4, desc:T('通到校外的楼梯（撤离点）') }
];
/* 每层层高（米）。地板到天花板 3.4，留 0.6 给楼板厚度感。 */
const FLOOR_H = 3.4;

let curFloor = 1;              // 当前楼层索引（默认 1F = 1）
let floorGroups = [];          // 每层的 THREE.Group，切换时显隐
let inBuilding = false;        // 玩家是否在楼里

function floorByOrder(o){ return FLOORS[Math.max(0,Math.min(FLOORS.length-1,o))]; }
function floorGet(){ return FLOORS[curFloor] || FLOORS[1]; }
function floorY(i){ return (FLOORS[i]||FLOORS[1]).y; }

/* ---- 建一层的内部：把 buildInterior 的内容按层参数化 ---- */
/* 【复用主楼一层的布局】主楼原有一层的课桌/讲台/黑板/柜子布局是
   buildInterior() 里写的。这里不重复一份，而是用不同的「风格」
   在同一块地面区域上生成不同家具，做到 5 层可区分。 */
/* ================= 2D 地图 1:1 搬过来 =================
   【为什么需要这个】3D 的室内之前是"一个大空盒子 + 点缀几件家具"，
   玩家进去只看到一堆课桌椅，没有房间、没有走廊、没有楼梯，
   跟 2D 完全是两个游戏。用户要求 1:1 还原 2D。
   2D 的地图本质是「格子墙」：g[y][x] === 1 是墙，0 是空地，
   房间和走廊都是 carve() 从实心墙里挖出来的。
   所以这里把 carving 指令原样粘过来，在 3D 里重新挖一遍，
   再按格子生成墙体 —— 这样房间大小、走廊宽度、门洞位置
   全部与 2D 一致，不需要手摆。
   坐标映射：1 格 = 1 米。
     格子中心 (ix+0.5, iy+0.5)  ->  世界 (X0 + ix + 0.5, Z0 + iy + 0.5)
   2D 的 y 轴（往下为 +y）对应 3D 的 -z（往楼里为负），
   所以 iy 越大越靠近楼的后墙。 */
function gridNew(w,h){ const g=[]; for(let y=0;y<h;y++){ const r=[]; for(let x=0;x<w;x++) r.push(1); g.push(r);} return g; }
function gridCarve(g,x0,y0,x1,y1){ for(let y=y0;y<=y1;y++){ if(!g[y]) continue; for(let x=x0;x<=x1;x++){ if(g[y][x]!==undefined) g[y][x]=0; } } }
function gridWall(g,x0,y0,x1,y1){ for(let y=y0;y<=y1;y++){ if(!g[y]) continue; for(let x=x0;x<=x1;x++){ if(g[y][x]!==undefined) g[y][x]=1; } } }

/* 每层的格子地图 + 房间名 + 对象（楼梯/门/物品/监控）。
   数据逐条对应 full/b_world.js 里的 W[...]，改 2D 地图时要同步改这里。 */
const GRID_MAPS = (function(){
  const M = {};
  /* ---------- 2F 教室层（42 x 16） ---------- */
  (function(){
    const w=42,h=16,g=gridNew(w,h);
    gridCarve(g,1,1,7,5);    gridCarve(g,4,6,5,6);
    gridCarve(g,9,1,14,5);   gridCarve(g,11,6,12,6);
    gridCarve(g,16,1,20,5);  gridCarve(g,18,6,19,6);
    gridCarve(g,22,1,27,5);  gridCarve(g,24,6,25,6);
    gridCarve(g,29,1,34,5);  gridCarve(g,31,6,32,6);
    gridCarve(g,36,1,42,5);  gridCarve(g,39,6,40,6);
    gridCarve(g,1,7,42,8);
    gridCarve(g,1,10,8,16);  gridCarve(g,4,9,5,9);
    gridCarve(g,11,10,16,16);gridCarve(g,13,9,14,9);
    gridCarve(g,19,10,24,16);gridCarve(g,21,9,22,9);
    gridCarve(g,26,10,30,16);gridCarve(g,28,9,29,9);
    gridCarve(g,32,10,36,16);gridCarve(g,34,9,35,9);
    gridCarve(g,38,10,42,16);gridCarve(g,40,9,41,9);
    M["2F"]={ w:w, h:h, g:g, rooms:[
      {name:T("教室"),       x0:1, y0:1,  x1:7,  y1:5,  style:"class"},
      {name:T("老师办公室"), x0:9, y0:1,  x1:14, y1:5,  style:"office"},
      {name:T("厕所"),       x0:16,y0:1,  x1:20, y1:5,  style:"toilet"},
      {name:T("电闸室"),     x0:22,y0:1,  x1:27, y1:5,  style:"utility"},
      {name:T("体育馆前厅"), x0:29,y0:1,  x1:34, y1:5,  style:"gym"},
      {name:T("器材室"),     x0:36,y0:1,  x1:41, y1:5,  style:"utility"},
      {name:T("走廊"),       x0:1, y0:7,  x1:41, y1:8,  style:"corridor"},
      {name:T("大门厅"),     x0:1, y0:10, x1:8,  y1:16, style:"hall"},
      {name:T("楼梯间"),     x0:11,y0:10, x1:16, y1:16, style:"stairs"},
      {name:T("空教室"),     x0:19,y0:10, x1:24, y1:16, style:"class"},
      {name:T("图书角"),     x0:26,y0:10, x1:30, y1:16, style:"library"},
      {name:T("体育馆"),     x0:32,y0:10, x1:36, y1:16, style:"gym"},
      {name:T("器材间"),     x0:38,y0:10, x1:41, y1:16, style:"utility"}
    ],
    objs:[
      {t:"item", x:12.5, y:2.5, id:"flag"},
      {t:"switch", x:25.5, y:2.5, id:"sw1", label:T("二层电闸")},
      {t:"camera", x:2.5, y:12.5, dir:0, range:4.0},
      {t:"gate", x:4.5, y:16.5, kind:"main", label:T("大门")},
      {t:"stairs", x:13.5, y:13.5, to:"1F"},
      {t:"item", x:40.5, y:3.5, id:"torch"},
      {t:"item", x:34.5, y:13.5, id:"cola"}
    ]};
  })();
  /* ---------- 1F 小卖部层（32 x 18） ---------- */
  (function(){
    const w=32,h=18,g=gridNew(w,h);
    gridCarve(g,1,1,7,5);     gridCarve(g,4,6,5,6);
    gridCarve(g,9,1,15,5);
    /* 【校长办公室门口】原来 y=6 这一整行是实墙、没有任何开口，
       而 gate('office') 就摆在 (12.5,6.5) —— 正落在墙格上，
       玩家永远走不到那儿，工作牌也就永远用不上。
       现在在 x=11..12、y=6 开一个 2 格宽的门洞。 */
    gridCarve(g,11,6,12,6);
    gridCarve(g,17,1,20,5);   gridCarve(g,18,6,19,6);
    gridCarve(g,22,1,25,5);   gridCarve(g,23,6,24,6);
    gridCarve(g,1,7,30,8);
    gridCarve(g,1,10,7,16);   gridCarve(g,3,9,4,9);
    gridCarve(g,9,10,15,16);  gridCarve(g,12,9,13,9);
    gridCarve(g,17,10,22,16); gridCarve(g,19,9,20,9);
    gridCarve(g,24,10,30,16); gridCarve(g,27,9,28,9);
    M["1F"]={ w:w, h:h, g:g, rooms:[
      {name:T("小卖部"),     x0:1, y0:1,  x1:7,  y1:5,  style:"shop"},
      {name:T("校长办公室"), x0:9, y0:1,  x1:15, y1:5,  style:"office"},
      {name:T("厕所"),       x0:17,y0:1,  x1:20, y1:5,  style:"toilet"},
      {name:T("厕所"),       x0:22,y0:1,  x1:25, y1:5,  style:"toilet"},
      {name:T("走廊"),       x0:1, y0:7,  x1:30, y1:8,  style:"corridor"},
      {name:T("楼梯间"),     x0:1, y0:10, x1:7,  y1:16, style:"stairs"},
      {name:T("侧门区"),     x0:9, y0:10, x1:15, y1:16, style:"hall"},
      {name:T("门厅"),       x0:17,y0:10, x1:22, y1:16, style:"hall"},
      {name:T("杂物间"),     x0:24,y0:10, x1:30, y1:16, style:"utility"}
    ],
    objs:[
      {t:"shop",   x:4.5, y:3.5},
      {t:"tree",   x:6.5, y:3.5},
      {t:"camera", x:8.5, y:7.5, dir:Math.PI, range:4.0},
      {t:"gate",   x:12.5, y:6.5, kind:"office", label:T("校长办公室门")},
      {t:"item",   x:12.5, y:3.5, id:"redkey"},
      {t:"gate",   x:12.5, y:16.5, kind:"side", label:T("侧门")},
      {t:"stairs", x:3.5, y:12.5, to:"2F"},
      {t:"stairs", x:6.5, y:15.5, to:"B1"}
    ]};
  })();

  /* ---------- B1 地下车库层（30 x 18） ---------- */
  (function(){
    const w=30,h=18,g=gridNew(w,h);
    gridCarve(g,1,1,6,6);     gridCarve(g,3,7,4,7);
    gridCarve(g,8,1,12,5);    gridCarve(g,10,6,11,7);
    gridCarve(g,14,1,18,5);   gridCarve(g,16,6,17,7);
    gridCarve(g,20,1,25,5);   gridCarve(g,22,6,23,7);
    gridCarve(g,1,8,28,9);
    gridCarve(g,1,11,14,16);  gridCarve(g,4,10,5,10);
    gridCarve(g,17,11,19,16); gridCarve(g,15,13,16,13);
    gridCarve(g,21,11,24,16);
    /* 【电子门 / 砖墙门口】两个 gate 分别摆在 (20.5,13.5) 和 (25.5,13.5)，
       而 x=20 与 x=25 两格在 y=13 处是隔墙 —— gate 落在墙上，
       玩家永远站不到那儿，电闸和锤子也就用不上。
       在 y=13 打开这两格，让人能走到门前。 */
    gridCarve(g,20,13,20,13);
    gridCarve(g,25,13,25,13);
    gridCarve(g,26,11,28,16);
    M["B1"]={ w:w, h:h, g:g, rooms:[
      {name:T("楼梯间"),     x0:1, y0:1,  x1:6,  y1:6,  style:"stairs"},
      {name:T("保安室"),     x0:8, y0:1,  x1:12, y1:5,  style:"office"},
      {name:T("厕所"),       x0:14,y0:1,  x1:18, y1:5,  style:"toilet"},
      {name:T("电闸室"),     x0:20,y0:1,  x1:25, y1:5,  style:"utility"},
      {name:T("走廊"),       x0:1, y0:8,  x1:28, y1:9,  style:"corridor"},
      {name:T("车库"),       x0:1, y0:11, x1:14, y1:16, style:"garage"},
      {name:T("电子门通道"), x0:17,y0:11, x1:19, y1:16, style:"corridor"},
      {name:T("墙后通道"),   x0:21,y0:11, x1:24, y1:16, style:"corridor"}
    ],
    objs:[
      {t:"stairs", x:3.5, y:3.5, to:"1F"},
      {t:"stairs", x:1.5, y:5.5, to:"B2"},
      {t:"cctv",   x:10.5,y:2.5},
      {t:"switch", x:22.5,y:2.5, id:"sw2", label:T("三层电闸")},
      {t:"camera", x:10.5,y:8.5, dir:0, range:3.5},
      {t:"camera", x:20.5,y:8.5, dir:Math.PI, range:3.5},
      {t:"car",    x:7.5, y:13.5},
      {t:"gate",   x:20.5,y:13.5, kind:"elec", label:T("电子门")},
      {t:"gate",   x:25.5,y:13.5, kind:"wall", label:T("砖墙")}
    ]};
  })();

  /* ---------- B2 工具层（30 x 18） ---------- */
  (function(){
    const w=30,h=18,g=gridNew(w,h);
    gridCarve(g,1,1,6,6);     gridCarve(g,3,7,4,7);
    gridCarve(g,8,1,12,5);    gridCarve(g,10,6,11,7);
    gridCarve(g,14,1,19,5);   gridCarve(g,16,6,17,7);
    gridCarve(g,21,1,24,5);   gridCarve(g,22,6,23,7);
    gridCarve(g,26,1,28,5);   gridCarve(g,27,6,28,7);
    gridCarve(g,1,8,28,9);
    gridCarve(g,1,11,7,16);   gridCarve(g,4,10,5,10);
    gridCarve(g,9,11,13,16);  gridCarve(g,11,10,12,10);
    gridCarve(g,15,11,20,16); gridCarve(g,17,10,18,10);
    gridCarve(g,22,11,27,16); gridCarve(g,24,10,25,10);
    M["B2"]={ w:w, h:h, g:g, rooms:[
      {name:T("楼梯间"),     x0:1, y0:1,  x1:6,  y1:6,  style:"stairs"},
      {name:T("工具房"),     x0:8, y0:1,  x1:12, y1:5,  style:"utility"},
      {name:T("主任办公室"), x0:14,y0:1,  x1:19, y1:5,  style:"office"},
      {name:T("厕所"),       x0:21,y0:1,  x1:24, y1:5,  style:"toilet"},
      {name:T("厕所"),       x0:26,y0:1,  x1:28, y1:5,  style:"toilet"},
      {name:T("走廊"),       x0:1, y0:8,  x1:28, y1:9,  style:"corridor"},
      {name:T("制作室"),     x0:1, y0:11, x1:7,  y1:16, style:"craft"},
      {name:T("电闸室"),     x0:9, y0:11, x1:13, y1:16, style:"utility"},
      {name:T("地下室门厅"), x0:15,y0:11, x1:20, y1:16, style:"hall"},
      {name:T("库房"),       x0:22,y0:11, x1:27, y1:16, style:"utility"}
    ],
    objs:[
      {t:"stairs", x:3.5, y:3.5, to:"B1"},
      {t:"item",   x:9.5, y:2.5, id:"saw"},
      {t:"item",   x:10.5,y:4.5, id:"hammer"},
      {t:"camera", x:16.5,y:2.5, dir:Math.PI/2, range:3.5},
      {t:"item",   x:17.5,y:4.5, id:"blueprint"},
      {t:"switch", x:11.5,y:13.5, id:"sw3", label:T("四层电闸")},
      {t:"craft",  x:4.5, y:13.5},
      {t:"gate",   x:17.5,y:13.5, kind:"basement", label:T("地下室门")}
    ]};
  })();

  /* ---------- B3 地下室（26 x 16） ---------- */
  (function(){
    const w=26,h=16,g=gridNew(w,h);
    gridCarve(g,1,1,23,13);
    gridWall(g,9,5,11,7);
    gridWall(g,15,5,17,7);
    gridWall(g,9,10,11,11);
    M["B3"]={ w:w, h:h, g:g, rooms:[
      {name:T("地下室"), x0:1, y0:1, x1:23, y1:13, style:"basement"}
    ],
    objs:[
      {t:"stairs",  x:3.5, y:3.5, to:"B2"},
      {t:"stairWin",x:21.5,y:2.5}
    ]};
  })();
  return M;
})();

/* 把一整层格子地图生成 3D 墙体：
   相邻的墙格合并成一整块（否则 42x16 会生成几百个 1 米小盒子，
   手机直接卡死），水平方向按最长连续段合并。 */
function buildGridWalls(m, y, g, wallColor, doorAt){
  /* doorAt: {gx, gw} 在南墙（最后一行）上开口的位置。
     ============ 为什么重写成「两次合并」============
     旧版只沿着「行」合并连续墙格，于是：
       · 横向墙 -> 能合成一整条（正常）
       · 纵向墙 -> 每格各自建一小段，一堵 6 米长的隔墙变成
         6 个 1x0.3 的方块叠在一起。
     实测 1F 的 75 段墙里有 59 段是单格（79%），看起来就是
     「屋子里插了一排排墙柱子、到处是墙」。
     现在改成两步：
       ① 先按行合并横向段，把「横向占主导」的墙一次建完；
       ② 再把没建过的格子按列合并纵向段。
     这样一堵墙就是一个整体，段数会大幅下降。 */
  const X0 = -(m.w)/2, Z0 = Z_BASE - (m.h - 1);
  const WT=0.30;          /* 墙厚 30cm */
  /* ============ 墙高从 3.3 降到 2.62 ============
     原来 WH = FLOOR_H-0.1 = 3.3，几乎是「从地板顶到天花板」的满高墙。
     住在这种 2.4 米宽走廊里，左右全是 3.3 米高的墙，视线被夹在中间，
     天花板又紧贴墙顶 —— 观感就是一条垂直的井，非常「错综复杂」。
     真实教室是 2.8~3.2 米层高 + 2.1~2.4 米的门洞肩高，
     墙顶到天花板之间留一大截是常态。
     现在墙降到 2.62（比门洞 2.4 高一点，门框还有余量），
     墙顶到天花板留出 0.78 米的通透带：从走廊能看见上方的天花板和灯，
     空间立刻「打开」，同时墙仍然完全挡住视线与子弹，玩法不变。
     ============================================ */
  const WH=2.62;           /* 墙高：低于天花板，留通视带 */
  const col = wallColor || 0xd8d2c4;
  /* 超出主楼北墙那一行不建 */
  const rowOK = function(iy){ return (Z_BASE - (m.h - 1 - iy)) >= -30; };
  const isDoorGap = function(iy, gx){
    if(!doorAt || iy !== m.h-1) return false;
    const halfG = (doorAt.gw||4)/2;
    return gx >= doorAt.gx-halfG && gx < doorAt.gx+halfG;
  };
  /* 这个格算不算「实心墙」 */
  const solidAt = function(ix, iy){
    if(ix<0 || iy<0 || ix>=m.w || iy>=m.h) return false;
    if(!rowOK(iy)) return false;
    if(isDoorGap(iy, ix)) return false;
    return m.g[iy][ix]===1;
  };
  /* 已建过标记，避免两步重复建 */
  const done = {};
  const key = function(ix,iy){ return iy*m.w+ix; };

  /* ---- 第①步：横向合并 ---- */
  for(let iy=0; iy<m.h; iy++){
    let ix=0;
    while(ix<m.w){
      if(!solidAt(ix,iy) || done[key(ix,iy)]){ ix++; continue; }
      /* 往右吞并，但遇到门洞/边界/已建就停 */
      let j=ix;
      while(solidAt(j+1,iy) && !done[key(j+1,iy)]) j++;
      const len=j-ix+1;
      /* 【只有横向连成 2 格以上才在这里建】
         单格墙先跳过，留给第②步尝试纵向合并 ——
         否则每个竖墙都会先被当成 1 格横向段建掉。 */
      if(len>=2){
        for(let t=ix;t<=j;t++) done[key(t,iy)]=1;
        const cx = X0 + ix + len/2;
        const cz = Z0 + iy + 0.5;
        box(len, WH, WT, col, cx, y+WH/2, cz, false);
      }
      ix = j+1;
    }
  }

  /* ---- 第②步：纵向合并（剩下的格子） ---- */
  for(let ix=0; ix<m.w; ix++){
    let iy=0;
    while(iy<m.h){
      if(!solidAt(ix,iy) || done[key(ix,iy)]){ iy++; continue; }
      /* 往下吞并 */
      let k=iy;
      while(solidAt(ix,k+1) && !done[key(ix,k+1)]) k++;
      const lenV=k-iy+1;
      for(let t=iy;t<=k;t++) done[key(ix,t)]=1;
      /* 纵向墙：x 方向是墙厚，z 方向是长度 */
      const cx = X0 + ix + 0.5;
      const cz = Z0 + iy + lenV/2;
      box(WT, WH, lenV, col, cx, y+WH/2, cz, false);
      iy = k+1;
    }
  }
}
/* 格子坐标 -> 世界坐标 */
/* 格子坐标 -> 世界坐标。
   【必须每层各自居中】主楼 x 范围是 -30..30（宽 60 米），
   而各层地图宽度不同（2F 42 格 / 1F 32 格 / B1B2 30 格 / B3 26 格）。
   如果都从 x=-29 开始排，地图会贴在楼左半边，右边空一大块。
   所以按各自宽度算居中偏移；z 方向统一从楼后墙 -29 开始往前排。 */
/* 【各层按自身宽度居中】2F 42x16、1F 32x18、B1/B2 30x18、B3 26x16。
   曾经试过「全部按最宽层 42 格左对齐」，但那会让窄层整体贴在楼体西北角
   （1F 只覆盖 x -21..11，东侧空出 10 米），门洞也对不上主楼正中。
   2D 原版就是每层自己铺满、各自居中的，所以这里保持 -(m.w)/2。
   换层时楼梯 x 会有位移，这是 2D 也有的正常现象（每层楼梯间位置本来就不同），
   玩家换层后人出现在目标层自己的楼梯间里。 */
function gridOriginX(m){ return -(m && typeof m.w === 'number' ? m.w : 32)/2; }
/* 【为什么不传 m 也不会崩】
   这个函数有二类调用点：
     ① 明确知道要换算哪一层：gridToWorld(gx, gy, gm)
     ② 在 buildFloorContent 里手写玩法物件坐标：gridToWorld(7.5, 13.5)
   ②原来没传 m，而 gridOriginX(m) 会直读 m.w，于是
   “Cannot read properties of undefined (reading 'w')” —— 整个 init 挂掉、画面全黑。
   这里做容错：不传 m 时取「当前正在构建/所在的那一层」的地图。 */
/* 【Z_BASE 为什么是 -14】
   主楼是一个 box(60,14,16, y=7, z=-22)，也就是 z 从 -30 到 -14。
   carveMainDoor() 在正南面（z=-14）开出 4.4 米宽门洞，
   玩家是从 z=-14 这一面走进去的。
   但各层格子地图进深不同：2F/B3 是 16 格，1F/B1/B2 是 18 格。
   如果简单用「z = -29 + gy」，南墙就分别落在 -13 / -11 ——
   都比门洞的 -14 更靠里 1~3 米，于是玩家一进门先撞上格子外墙，
   而且五层的南墙在 z=-13、-11 各叠两堵，看起来就是「门口一堆墙」。
   现在统一：每层地图的南边最后一格对齐到 z=-14，楼体向北长。
   这样各层南墙共面、都贴着门洞，进门直接进走廊。 */
const Z_BASE = -14;   /* 各层地图南端（最后一行）所在的世界 z */
function gridToWorld(gx, gy, m){
  let mm = m;
  if(!mm){
    /* 优先用模块内的 curFloor；构建期间 curFloor 可能还没就位，
       再退化到 1F（地图一定存在）。 */
    mm = (GRID_MAPS && GRID_MAPS[FLOORS[curFloor] ? FLOORS[curFloor].id : '1F'])
      || (GRID_MAPS && GRID_MAPS['1F'])
      || null;
  }
  if(!mm || typeof mm.w !== 'number'){
    /* 最后的兜底：用 1F 的宽度（32）居中，返回一个合法坐标，绝不抛错 */
    return { x: -(32)/2 + gx, z: Z_BASE - (17 - gy) };
  }
  return { x: gridOriginX(mm) + gx, z: Z_BASE - (mm.h - 1 - gy) };
}
/* gridOriginX 也加保护，防止别处直接传 undefined */

/* 按房间 style 放家具。每个房间用自己的中心点，避免互相穿插。
   corridor / hall / stairs 不放家具，保证通行。 */
/* ============================================================
   室内细节三件套：全楼通用的「不像样板间」装饰
   【为什么单独抽出来】原来是每个房间只摆 2~4 件主家具（一张桌、{
   一个柜），近看就是一个空房间放了一张桌子。真实教室里还会有：
     · 踢脚线（墙根那条深色边）
     · 门牌 / 告示牌（贴在门边的小牌子）
     · 垃圾桶、水桶、拖把、扫帚（地上的杂物）
     · 挂钟、天花板灯盘、电线槽
   这些东西单个很小、成本很低，但堆起来之后「有生活感」，
   这正是「细节」最直接的来源。
   全部 noCol=true（纯视觉），不影响寻路与碰撞。
   ============================================================ */

/* 圆环（篮圈 / 门环 / 管道法兰）：一段水平圆环。
   用 TorusGeometry 摆平，比用 12 个小方块拼更像东西。 */
function torusRing(x, y, z, r, color){
  try{
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 8, 20),
      matGet(color, { plain:true, rough:0.4, metal:0.6 }));
    m.rotation.x = Math.PI/2;
    m.position.set(x, y, z);
    m.castShadow = true;
    scene.add(m);
    return m;
  }catch(e){ return null; }
}

/* 踢脚线：沿房间四条内边贴一圈 12cm 高的深色条。
   只贴「有墙」的那些边里侧，不贴门口 —— 门口贴了会挡住通行。 */
function roomSkirting(r, cx, cz, y, NB, OX, m){
  const HS = 0.12, TH = 0.05;
  const x0 = OX + r.x0, x1 = OX + r.x1 + 1;
  const z0 = NB + r.y0, z1 = NB + r.y1 + 1;
  const c = 0x6a6258;
  box(x1-x0, HS, TH, c, (x0+x1)/2, y+HS/2, z0+TH/2, true);
  box(x1-x0, HS, TH, c, (x0+x1)/2, y+HS/2, z1-TH/2, true);
  box(TH, HS, z1-z0, c, x0+TH/2, y+HS/2, (z0+z1)/2, true);
  box(TH, HS, z1-z0, c, x1-TH/2, y+HS/2, (z0+z1)/2, true);
}

/* 门牌：贴在房间朝走廊那面墙的内侧，一块 60x22cm 的小牌。
   用房间名做区分 —— 玩家进门之前就知道这是哪间。 */
function roomSign(r, cx, cz, y, NB, OX){
  const x0 = OX + r.x0, x1 = OX + r.x1 + 1;
  const zm = NB + r.y1 + 1;      /* 南墙内侧面 */
  box(Math.min(1.0, (x1-x0)*0.5), 0.24, 0.04, 0x2a3442, cx, y+1.95, zm-0.06, true);
  box(Math.min(0.92, (x1-x0)*0.5-0.08), 0.16, 0.02, 0x9fb8d8, cx, y+1.95, zm-0.09, true);
}

/* 杂物：垃圾桶 + 拖把桶 + 扫帚，按房间角落摆。
   用房间坐标算，保证不会穿到别的房间去。 */
function roomClutter(r, cx, cz, y, NB, OX){
  const x0 = OX + r.x0, x1 = OX + r.x1 + 1;
  const z1 = NB + r.y1 + 1;
  /* 垃圾桶：贴着南墙靠右 */
  const bx = Math.min(x1 - 0.5, cx + 0.9);
  cyl(.16,.18,.42, 0x4a5a4a, bx, y+.21, z1-0.5, true);
  /* 拖把桶：同位置往左一点，里面插根杆 */
  const mx = Math.max(x0 + 0.5, cx - 0.9);
  cyl(.14,.16,.30, 0x5a6a7a, mx, y+.15, z1-0.5, true);
  box(.03,.9,.03, 0x8a7a5a, mx+0.06, y+.75, z1-0.48, true);
}

/* 天花板细节：一盏吸顶灯盘 + 一根沿墙的线槽。
   原来每个房间头顶是空的，抬头什么都没有。 */
function roomCeiling(r, cx, cz, y, NB, OX, m){
  const x0 = OX + r.x0, x1 = OX + r.x1 + 1;
  const rw = x1 - x0, rd = (NB + r.y1 + 1) - (NB + r.y0);
  /* 灯盘：房间正中，扁圆盘 + 一圈亮边 */
  cyl(Math.min(0.42, rw*0.18), Math.min(0.42, rw*0.18), 0.06, 0xd8d4c8, cx, y+FLOOR_H-0.20, cz, true);
  cyl(Math.min(0.30, rw*0.13), Math.min(0.30, rw*0.13), 0.05, 0xfff4d6, cx, y+FLOOR_H-0.24, cz, true);
  /* 线槽：沿北墙内侧一条 6cm 宽的浅灰条 */
  box(rw-0.4, .06, .06, 0x8a8a8a, cx, y+FLOOR_H-0.10, (NB+r.y0)+0.10, true);
}

function buildRoomsFurniture(m, y, g, depth){
  /* 【家具基准】以前这里用硬编码的 -29，但墙体改成 Z_BASE 之后，
     18 格层（1F/B1/B2）的北基准变成了 -31，家具整体比房间偏了 2 米 ——
     讲台跑到隔壁、内墙从房间中间穿过去，看起来就像「墙特别多」。
     统一改用 NB = Z_BASE - (m.h - 1)，和 buildGridWalls 同一个基准。 */
  const NB = Z_BASE - (m.h - 1);
  for(const r0 of m.rooms){
    /* 【就地夹取】2F 的地图是 42x16，而房间数据里 x1 写了 42、y1 写了 16 ——
       合法索引只到 41 / 15。后面每个装饰函数都要读 r.x1 / r.y1，
       与其逐个函数加保护，不如在这里换成一个夹好的副本，
       后面所有代码（中心点、踢脚线、门牌、家具）拿到的都是合法值。 */
    const r = {
      name: r0.name, style: r0.style, safe: r0.safe,
      x0: Math.max(r0.x0, 0), y0: Math.max(r0.y0, 0),
      x1: Math.min(r0.x1, m.w - 1), y1: Math.min(r0.y1, m.h - 1)
    };
    const OX = gridOriginX(m);
    const cx = OX + (r.x0 + r.x1)/2 + 0.5;
    const cz = Z_BASE - (m.h - 1) + (r.y0 + r.y1)/2 + 0.5;
    const rw = r.x1 - r.x0 + 1, rd = r.y1 - r.y0 + 1;
    if(rw < 3 || rd < 3) continue;
    /* ============ 通用装饰：每个房间都加 ============
       踢脚线 / 门牌 / 天花灯 + 线槽 全部房间都给；
       地上杂物只在「能站人的房间」给 —— 走廊和楼梯间塞垃圾桶会挡路。
       这些全是 noCol，纯视觉，不影响通行。 */
    roomSkirting(r, cx, cz, y, NB, OX, m);
    roomSign(r, cx, cz, y, NB, OX);
    roomCeiling(r, cx, cz, y, NB, OX, m);
    if(r.style !== 'corridor' && r.style !== 'stairs'){
      roomClutter(r, cx, cz, y, NB, OX);
    }
    switch(r.style){
      case 'class': {
        const rows = Math.min(3, Math.max(1, Math.floor((rd-2)/1.6)));
        const cols = Math.min(4, Math.max(1, Math.floor((rw-2)/1.9)));
        for(let a=0;a<rows;a++){
          for(let b=0;b<cols;b++){
            const dx = cx - (cols-1)*0.95 + b*1.9;
            const dz = cz - 0.8 + a*1.6;
            box(1.1,.07,.7, 0x9a7b52, dx, y+.75, dz, true);
            box(.07,.72,.07, 0x8a6a45, dx-.45, y+.36, dz-.28, true);
            box(.07,.72,.07, 0x8a6a45, dx+.45, y+.36, dz-.28, true);
            box(.42,.05,.42, 0x7a6a52, dx, y+.44, dz+0.62, true);
          }
        }
        box(2.0,.85,.7, 0x8a6a45, cx, y+.43, (NB+r.y0)+0.9, true);
        box(Math.min(rw-1,5),1.6,.08, 0x2f4a3a, cx, y+1.5, (NB+r.y0)+0.2, true);
        /* ---- 教室细节 ---- */
        /* 黑板下沿的粉笔槽 + 两盒粉笔 */
        box(Math.min(rw-1,5),.06,.10, 0x7a6a5a, cx, y+0.66, (NB+r.y0)+0.26, true);
        box(.30,.10,.10, 0xe8e8e8, cx-1.1, y+0.72, (NB+r.y0)+0.26, true);
        box(.30,.10,.10, 0xffe9a8, cx+1.1, y+0.72, (NB+r.y0)+0.26, true);
        /* 讲台上的话筒（细杆 + 球头） */
        box(.03,.30,.03, 0x3a3a3a, cx+0.6, y+1.0, (NB+r.y0)+0.9, true);
        cyl(.05,.05,.10, 0x222222, cx+0.6, y+1.18, (NB+r.y0)+0.9, true);
        /* 后墙成绩栏（两块并排的浅色板） */
        box(Math.min(rw-1.6,3.2), .9, .05, 0xdfe6ee, cx-1.0, y+1.7, (NB+r.y1)+0.94, true);
        box(Math.min(rw-1.6,3.2), .9, .05, 0xdfe6ee, cx+1.0, y+1.7, (NB+r.y1)+0.94, true);
        /* 挂钟（框 + 面 + 指针） */
        cyl(.22,.22,.05, 0x3a3a3a, cx, y+2.35, (NB+r.y0)+0.16, true);
        cyl(.18,.18,.02, 0xf4f4f4, cx, y+2.35, (NB+r.y0)+0.19, true);
        box(.02,.13,.01, 0x222222, cx, y+2.35, (NB+r.y0)+0.21, true);
        /* 几个学生书包挂椅背（每张桌一个） */
        for(let a2=0;a2<rows;a2++){
          for(let b2=0;b2<cols;b2+=2){
            const sdx = cx - (cols-1)*0.95 + b2*1.9;
            const sdz = cz - 0.8 + a2*1.6 + 0.78;
            box(.30,.36,.18, [0x9a4a4a,0x4a6a9a,0x6a9a5a][(a2+b2)%3], sdx, y+.30, sdz, true);
          }
        }
        break; }
      case 'office': {
        box(1.8,.78,.9, 0x8a6a45, cx, y+.39, cz, true);
        box(.5,.9,.5, 0x6a5a48, cx, y+.45, cz+1.0, true);
        box(.4,1.9,.9, 0x7a6a52, cx-1.0, y+.95, cz, true);
        /* ---- 办公室细节 ---- */
        /* 文件柜的抽屉面 + 拉手 */
        for(let d2=0; d2<4; d2++){
          box(.36,.05,.80, 0x6a5a48, cx-1.0, y+0.35+d2*0.42, cz, true);
          box(.16,.03,.03, 0xc8c0b0, cx-0.98, y+0.35+d2*0.42, cz, true);
        }
        /* 台灯：底座 + 斜杆 + 灯罩 */
        cyl(.14,.14,.04, 0x2a2a2a, cx+0.62, y+.80, cz-0.28, true);
        box(.03,.42,.03, 0x2a2a2a, cx+0.62, y+1.01, cz-0.28, true);
        cyl(.16,.10,.14, 0xd8c890, cx+0.62, y+1.24, cz-0.28, true);
        /* 笔筒 + 几支笔 */
        cyl(.06,.06,.14, 0x4a4a4a, cx-0.62, y+.87, cz-0.30, true);
        box(.015,.16,.015, 0x222222, cx-0.64, y+.96, cz-0.30, true);
        box(.015,.16,.015, 0x8a3030, cx-0.60, y+.96, cz-0.30, true);
        /* 地上两个纸箱 */
        box(.5,.4,.5, 0xb09468, cx+1.3, y+.20, (NB+r.y1)+0.7, true);
        box(.4,.3,.4, 0xa08458, cx+1.5, y+.65, (NB+r.y1)+0.8, true);
        /* 桌上的文件 */
        box(.32,.04,.24, 0xf0f0f0, cx-0.2, y+0.80, cz-0.1, true);
        break; }
      case 'toilet': {
        box(.08,1.9,Math.min(1.8,rd-1), 0xcfd6dd, cx-0.9, y+.95, cz, true);
        box(1.2,.15,.5, 0xe8eef4, cx+0.6, y+.85, (NB+r.y0)+0.7, true);
        /* ---- 厕所细节 ---- */
        /* 隔间：两块侧板 + 一块隔间门 + 门缝 */
        box(.06,1.9,.9, 0xc4ccd4, cx-0.9, y+.95, cz-0.75, true);
        box(.06,1.9,.9, 0xc4ccd4, cx-0.9, y+.95, cz+0.75, true);
        box(.05,1.6,.55, 0xb8c2cc, cx-0.86, y+.90, cz, true);
        /* 洗手台的龙头（底座 + 出水口） */
        cyl(.04,.04,.12, 0x9aa4ae, cx+0.6, y+.98, (NB+r.y0)+0.62, true);
        box(.04,.04,.14, 0x9aa4ae, cx+0.6, y+1.02, (NB+r.y0)+0.70, true);
        /* 镜前灯：一条横的亮条 */
        box(1.1,.06,.08, 0xfff4d6, cx+0.6, y+1.62, (NB+r.y0)+0.30, true);
        /* 卫生纸架 */
        box(.16,.05,.05, 0xa8b2bc, cx-1.1, y+.95, (NB+r.y0)+0.20, true);
        /* 地漏 */
        cyl(.10,.10,.02, 0x7a828a, cx+0.6, y+.02, cz, true);
        break; }
      case 'utility': {
        box(Math.min(rw-2,2.6),1.9,.45, 0x7a6a8a, cx, y+.95, (NB+r.y0)+0.6, true);
        box(.7,.7,.7, 0x8a7a62, cx-0.9, y+.35, cz+0.8, true);
        /* ---- 储物间细节 ---- */
        /* 货架四层搁板 */
        for(let sh=0; sh<4; sh++){
          box(Math.min(rw-2,2.6)-0.1, .04, .42, 0x9a8a72, cx, y+0.30+sh*0.42, (NB+r.y0)+0.6, true);
        }
        /* 架子上零碎：几个小方盒 */
        for(let bx2=0; bx2<3; bx2++){
          box(.28,.22,.28, [0x8a7a62,0x6a7a8a,0x8a6a62][bx2], cx-0.8+bx2*0.8, y+0.43, (NB+r.y0)+0.6, true);
        }
        /* 地上的工具箱（带提手） */
        box(.46,.24,.28, 0x8a3a2a, cx+1.0, y+.12, (NB+r.y1)+0.7, true);
        box(.20,.06,.04, 0x5a2a1a, cx+1.0, y+.27, (NB+r.y1)+0.7, true);
        /* 墙上一排挂钩 */
        for(let hk=0; hk<4; hk++){
          box(.04,.04,.10, 0xa8a8a8, cx-0.9+hk*0.6, y+1.55, (NB+r.y0)+0.22, true);
        }
        break; }
      case 'gym': {
        box(.2,3.0,.2, 0x9aa0a8, cx, y+1.5, (NB+r.y0)+0.5, true);
        box(.9,.06,.9, 0xff8a3a, cx, y+2.9, (NB+r.y0)+0.9, true);
        /* ---- 体育馆细节 ---- */
        /* 篮球架：底座 + 立柱 + 篮板 + 篮圈 */
        box(1.0,.16,.9, 0x3a3a3a, cx, y+.08, (NB+r.y0)+0.9, true);
        box(.12,3.2,.12, 0x9aa0a8, cx, y+1.6, (NB+r.y0)+0.9, true);
        box(1.6,1.0,.06, 0xe8eef4, cx, y+3.0, (NB+r.y0)+1.35, true);
        box(1.7,1.1,.03, 0xc85050, cx, y+3.0, (NB+r.y0)+1.39, true);
        torusRing(cx, y+2.55, (NB+r.y0)+1.65, 0.30, 0xd85a1a);
        /* 地面：中圈 + 罚球线 */
        box(Math.min(rw-1,3.6),.01,.06, 0xf0f0f0, cx, y+.02, cz, true);
        box(.06,.01,Math.min(rd-1,3.0), 0xf0f0f0, cx, y+.02, cz, true);
        cyl(.70,.70,.01, 0xf0f0f0, cx, y+.02, cz, true);
        /* 计分牌（挂在北墙） */
        box(1.4,.6,.08, 0x1a2230, cx, y+2.2, (NB+r.y0)+0.16, true);
        box(1.2,.4,.02, 0x2a5a3a, cx, y+2.2, (NB+r.y0)+0.20, true);
        /* 靠墙一排折叠椅 */
        for(let ch2=0; ch2<3; ch2++){
          box(.42,.06,.42, 0x8a6a45, cx-1.2+ch2*0.6, y+.44, (NB+r.y1)+0.6, true);
          box(.42,.42,.06, 0x8a6a45, cx-1.2+ch2*0.6, y+.66, (NB+r.y1)+0.82, true);
        }
        break; }
      case 'library': {
        box(Math.min(rw-2,3.0),2.0,.4, 0x7a5c3a, cx, y+1.0, (NB+r.y0)+0.5, true);
        box(1.2,.45,.6, 0x9a7b52, cx, y+.22, cz, true);
        /* ---- 图书角细节 ---- */
        /* 书架四层搁板 + 每层一排书脊 */
        const bw2 = Math.min(rw-2,3.0)-0.12;
        for(let sh2=0; sh2<4; sh2++){
          const sy2 = y+0.28+sh2*0.48;
          box(bw2, .035, .36, 0x9a7b52, cx, sy2, (NB+r.y0)+0.5, true);
          const n2 = Math.max(2, Math.floor(bw2/0.26));
          for(let bi=0; bi<n2; bi++){
            box(.20,.30,.24, [0x8a3a3a,0x3a5a8a,0x3a7a4a,0xa88a3a,0x6a4a7a][(sh2+bi)%5],
                cx-bw2/2+0.13+bi*0.26, sy2+0.18, (NB+r.y0)+0.5, true);
          }
        }
        /* 桌上的阅读灯（小台灯） */
        cyl(.09,.09,.03, 0x2a2a2a, cx+0.42, y+.46, cz, true);
        box(.025,.26,.025, 0x2a2a2a, cx+0.42, y+.60, cz, true);
        cyl(.11,.07,.10, 0xd8c890, cx+0.42, y+.76, cz, true);
        /* 借书卡抽屉柜（三格小抽屉） */
        for(let d3=0; d3<3; d3++){
          box(.42,.16,.04, 0x8a6a45, cx-0.42, y+0.70+d3*0.18, cz-0.28, true);
          box(.12,.025,.02, 0xc8c0b0, cx-0.42, y+0.77+d3*0.18, cz-0.30, true);
        }
        break; }
      case 'garage': {
        for(let i=0;i<4;i++) box(2.6,.02,.1, 0xe8e8e8, cx-3+i*2, y+.02, cz, true);
        /* ---- 车库细节 ---- */
        /* 叠放的轮胎 */
        for(let t2=0; t2<3; t2++) torusRing(cx-2.0, y+0.12+t2*0.06, (NB+r.y0)+0.8, 0.28, 0x1a1a1a);
        /* 靠墙的油桶 */
        cyl(.22,.22,.62, 0x4a5a3a, cx+1.6, y+.31, (NB+r.y0)+0.6, true);
        cyl(.22,.22,.62, 0x5a4a2a, cx+2.1, y+.31, (NB+r.y0)+0.6, true);
        /* 墙上的工具板 + 挂着的扳手 */
        box(1.2,.7,.04, 0x6a6a6a, cx+1.8, y+1.5, (NB+r.y0)+0.14, true);
        box(.06,.34,.04, 0x9a9a9a, cx+1.5, y+1.5, (NB+r.y0)+0.18, true);
        box(.06,.28,.04, 0x9a9a9a, cx+2.1, y+1.5, (NB+r.y0)+0.18, true);
        /* 地面油渍 */
        cyl(1.0,1.0,.01, 0x2a2a2a, cx-0.4, y+.015, cz+1.0, true);
        break; }
      case 'craft': {
        box(2.4,.9,.8, 0x8a6a45, cx, y+.45, cz, true);
        box(2.4,.06,.1, 0x9fb3c8, cx, y+1.6, (NB+r.y0)+0.3, true);
        /* ---- 制作室细节 ---- */
        /* 工具墙：一块洞洞板 + 挂着的工具（锤/锯/扳手外形） */
        box(1.8,.9,.04, 0x8a8a8a, cx, y+1.55, (NB+r.y0)+0.16, true);
        box(.06,.42,.05, 0x6a6a6a, cx-0.6, y+1.55, (NB+r.y0)+0.20, true);
        box(.30,.10,.05, 0x9a9a9a, cx-0.6, y+1.30, (NB+r.y0)+0.20, true);
        box(.35,.06,.05, 0xb0b0b0, cx+0.2, y+1.62, (NB+r.y0)+0.20, true);
        box(.06,.26,.05, 0x7a7a7a, cx+0.6, y+1.40, (NB+r.y0)+0.20, true);
        /* 台钳（工作台边上） */
        box(.22,.16,.18, 0x5a6a7a, cx-1.0, y+.94, cz-.30, true);
        box(.10,.10,.10, 0x8a9aaa, cx-1.0, y+1.02, cz-.30, true);
        /* 工作台上的木板 + 锯末堆 */
        box(1.0,.04,.22, 0xb08a5a, cx+0.4, y+.92, cz, true);
        box(.6,.03,.16, 0xc8a878, cx+0.2, y+.96, cz+.10, true);
        /* 地上的木料堆 */
        for(let wd=0; wd<4; wd++){
          box(.16,.10,1.1, [0xa8804a,0x9a7040,0xb08a5a,0xa07848][wd], cx-1.1+wd*0.19, y+.05, (NB+r.y1)+0.8, true);
        }
        break; }
      case 'shop': {
        box(Math.min(rw-2,3.0),1.9,.5, 0x7a6a8a, cx, y+.95, (NB+r.y0)+0.6, true);
        box(2.0,.9,.7, 0x9a7b52, cx, y+.45, cz+0.9, true);
        /* ---- 小卖部细节 ---- */
        /* 货架三层 + 每层摆货 */
        const sw2 = Math.min(rw-2,3.0)-0.12;
        for(let sh3=0; sh3<3; sh3++){
          const sy3 = y+0.40+sh3*0.50;
          box(sw2, .035, .44, 0x9a8aa8, cx, sy3, (NB+r.y0)+0.6, true);
          const n3 = Math.max(2, Math.floor(sw2/0.34));
          for(let gi=0; gi<n3; gi++){
            box(.22,.24,.20, [0xd8a03a,0xc85050,0x50a06a,0x5080c8][(sh3+gi)%4],
                cx-sw2/2+0.18+gi*0.34, sy3+0.13, (NB+r.y0)+0.6, true);
          }
          /* 每层前沿的价签条 */
          box(sw2, .04, .02, 0xf0f0f0, cx, sy3-0.03, (NB+r.y0)+0.83, true);
        }
        /* 收银机（底座 + 屏 + 抽屉） */
        box(.44,.16,.34, 0x3a3a3a, cx+0.62, y+0.94, cz+0.9, true);
        box(.30,.22,.04, 0x5a7a9a, cx+0.62, y+1.12, cz+0.72, true);
        box(.40,.10,.30, 0x2a2a2a, cx+0.62, y+0.54, cz+0.9, true);
        break; }
      case 'basement': {
        box(3.0,1.2,1.0, 0x6a6a6a, cx-4, y+.6, cz-2, true);
        box(2.0,1.4,2.0, 0x6a6a6a, cx+5, y+.7, cz+2, true);
        /* 地下室再补几排杂物，避免空荡荡 */
        for(let t=0; t<3; t++){
          box(1.6,1.0,1.2, 0x5a5a5a, cx-6+t*2.4, y+.5, cz-4.5, true);
        }
        box(1.2,1.8,1.2, 0x6a5a48, cx+7, y+.9, cz-3, true);
        break; }
      /* 【大厅】2D 里 hall 就是走廊连接处，放长椅/告示牌/盆栽 */
      case 'hall': {
        box(2.2,.45,.7, 0x8a6a45, cx, y+.22, cz, true);
        box(2.2,.06,.1, 0x9fb3c8, cx, y+1.5, (NB+r.y0)+0.3, true);
        box(.5,.9,.5, 0x6a5a48, cx-2.2, y+.45, cz, true);
        /* ---- 门厅细节 ---- */
        /* 公告栏：一块深色板 + 四张排版的纸 */
        box(1.6,.9,.04, 0x3a4a3a, cx+1.0, y+1.55, (NB+r.y0)+0.14, true);
        box(.9,.5,.01, 0xf4f4f4, cx+0.8, y+1.62, (NB+r.y0)+0.17, true);
        box(.4,.3,.01, 0xeaeaea, cx+1.5, y+1.40, (NB+r.y0)+0.17, true);
        /* 盆栽：盆 + 叶球 */
        cyl(.24,.20,.34, 0x8a5a3a, cx-1.0, y+.17, (NB+r.y0)+0.6, true);
        box(.5,.5,.5, 0x3f7a3a, cx-1.0, y+.62, (NB+r.y0)+0.6, true);
        cyl(.26,.26,.40, 0xc85050, cx+1.9, y+.20, (NB+r.y0)+0.6, true);
        /* 楼层指示牌（竖牌 + 箭头） */
        box(.06,1.2,.06, 0x8a8a8a, cx+0.2, y+1.0, (NB+r.y1)+0.6, true);
        box(.5,.3,.03, 0x2a4a6a, cx+0.2, y+1.4, (NB+r.y1)+0.6, true);
        /* 饮水机 */
        box(.36,.9,.32, 0xe8eef4, cx-1.6, y+.45, (NB+r.y1)+0.6, true);
        cyl(.10,.10,.12, 0x5a8aca, cx-1.6, y+.98, (NB+r.y1)+0.6, true);
        break; }
      /* 【楼梯间】2D 里 stairs 房间本身只有楼梯，这里补扶手和告示 */
      case 'stairs': {
        box(.12,1.0,.12, 0x9aa0a8, cx-1.6, y+.5, cz, true);
        box(.12,1.0,.12, 0x9aa0a8, cx+1.6, y+.5, cz, true);
        box(1.2,1.6,.8, 0x6a6a5a, cx, y+.8, (NB+r.y0)+0.7, true);
        /* ---- 楼梯间细节 ---- */
        /* 每层楼梯口的消火栓箱（红箱 + 玻璃门） */
        box(.5,.7,.22, 0xc83030, cx+1.6, y+1.05, (NB+r.y0)+0.20, true);
        box(.4,.5,.02, 0xd8e8f0, cx+1.6, y+1.05, (NB+r.y0)+0.32, true);
        /* 楼梯踏面前沿的黄色警示条 */
        for(let st2=0; st2<6; st2++){
          box(1.5,.012,.10, 0xe0c020, cx, y+0.185+st2*0.17, cz+0.30-st2*0.28, true);
        }
        /* 墙上的楼层号牌 */
        box(.7,.42,.03, 0x2a3a4a, cx, y+1.85, (NB+r.y0)+0.14, true);
        break; }
      default: break;
    }
  }
}

/* ============ 楼梯：真正能走上去的楼梯井 ============
   【为什么重写】原来是 4 级 0.18 米高的台阶，总高 0.72 米 ——
   而层高 FLOOR_H = 3.4 米。也就是说玩家「走上去」离下一层还差 2.7 米，
   所以换层只能靠按 E 的交互点（floorInteract）。玩家反馈
   「没有楼梯，不要搞个交互上楼」——就是这个原因。

   【现在的做法：两段折返梯】
   层高 3.4 米，每级踏步 0.17 米 ⇒ 一层需要 20 级。
   20 级直梯要 5.6 米长（0.28 米/级），楼梯间只有 6×6 米，放得下但很挤。
   所以做成「两跑折返」：
     第一跑 10 级从 y=0 升到 1.7，向前 2.8 米；
     中间一个 1.6×1.6 的休息平台；
     第二跑 10 级从 1.7 升到 3.4，回来 2.8 米。
   这样占地只有 2.8×2.0 米，楼梯间完全放得下，而且真的能走上去。

   【碰撞与站立】每级都建成【实体方块】（noCol=false），
   玩家靠 c_player.js 的「顶面站立」逻辑（stepUp / 落到顶面）自然爬升，
   不需要任何交互。走到顶部就是下一层的地板高度，
   配合 updFloors 的「楼层自动检测」，一踏上顶层就换层。

   【保留原交互点作为兜底】如果因为视角/卡位走不上去，
   按 E 仍然能换层（floorInteract）。两条路并存，不互相冲突。

   o.dirZ 可以指定楼梯朝向（+1 / -1），默认 -1（朝北）。
   ============================================================ */
function buildGridStairs(m, y, g, depth){
  if(!m.objs) return;
  const STEP_H = 0.17;          /* 每级踏步高 */
  const STEPS_HALF = 10;        /* 每跑 10 级 */
  const TREAD = 0.28;           /* 每级进深 */
  const WIDTH = 1.7;            /* 梯段宽 */
  const RUN = STEPS_HALF * TREAD;   /* 2.8 米 */
  const LANDING = 1.7;          /* 休息平台边长 */

  for(const o of m.objs){
    if(o.t !== 'stairs') continue;
    const p = gridToWorld(o.x, o.y, m);
    const dir = (o.dirZ === 1) ? 1 : -1;

    /* ---- 第一跑：从地面往「后」升（dir 方向） ---- */
    for(let i=0;i<STEPS_HALF;i++){
      const top = (i+1)*STEP_H;
      const zc = p.z + dir*(i*TREAD + TREAD/2);
      /* 每级是一块从地面到顶面的实心方块：踩上去就站在顶面 */
      box(WIDTH, top, TREAD, 0x8f8f8f, p.x, y + top/2, zc);
    }
    /* ---- 休息平台 ---- */
    const lz = p.z + dir*(RUN + LANDING/2);
    const lTop = STEPS_HALF*STEP_H;              /* 1.7 */
    box(WIDTH, lTop, LANDING, 0x8a8a8a, p.x, y + lTop/2, lz);
    /* ---- 第二跑：从平台继续升到 3.4，方向相反 ---- */
    for(let i=0;i<STEPS_HALF;i++){
      const top = lTop + (i+1)*STEP_H;
      const zc = p.z + dir*(RUN - i*TREAD - TREAD/2);
      box(WIDTH, top, TREAD, 0x8f8f8f, p.x, y + top/2, zc);
    }
    /* ---- 顶部楼板缺口周围的一圈封边，免得走到边上掉下去 ---- */
    const topZ = p.z + dir*(RUN - TREAD);
    box(WIDTH, .12, .3, 0x7a7a7a, p.x, y + FLOOR_H - 0.06, topZ - dir*0.2, true);

    /* ---- 扶手：两侧各一条，沿第一跑与平台 ---- */
    for(const sx of [-1, 1]){
      const hx = p.x + sx*(WIDTH/2 + 0.06);
      /* 斜扶手用多段短柱近似（Three 里没有斜 Box，但可以每 2 级放一根） */
      for(let i=0;i<STEPS_HALF;i+=2){
        const top = (i+1)*STEP_H;
        const zc = p.z + dir*(i*TREAD + TREAD/2);
        box(.06, 1.0, .06, 0xa8a8a8, hx, y + top + 0.5, zc, true);
      }
      /* 平台处的立杆 */
      box(.06, 1.0, .06, 0xa8a8a8, hx, y + lTop + 0.5, lz, true);
    }
    /* ---- 楼梯间照明：楼梯口一盏小灯，地下层也能看出楼梯在哪 ---- */
    const sl = new THREE.Mesh(new THREE.BoxGeometry(0.7,.08,.7),
      new THREE.MeshStandardMaterial({color:0xffffff, emissive:0xffe9c4, emissiveIntensity:1.1}));
    sl.position.set(p.x, y + FLOOR_H - 0.14, p.z);
    g.add(sl);
  }
}
function buildFloorContent(fi, g){
  const f = FLOORS[fi];
  const y = f.y;
  /* 内部可用范围：与主楼一层一致（x -29..29，z -29..-15） */
  const X0=-29, X1=29, Z0=-29, Z1=-15;
  /* 地板 & 天花板：每层都铺，颜色随深度变暗 ——
     越往地下越暗，这是玩家判断「我现在多深」最直接的视觉线索。 */
  const depth = fi;                      // 0=2F, 4=B3
  const floorC = [0xc8c2b4, 0xb9b3a6, 0xa8a296, 0x93907f, 0x7d7a6b][depth] || 0xb9b3a6;
  const ceilC  = [0xe0dacc, 0xd6d0c2, 0xc4bdb0, 0xaea89b, 0x96907f][depth] || 0xd6d0c2;
  const bx = (w,h,d,c,px,py,pz,col)=>box(w,h,d,c,px,y+py,pz,col===undefined?true:col);

  /* ============ 【地板 bug 的根因】============
     原来地板和天花板都写死成 X0..X1 / Z0..Z1 = -29..29 / -29..-15（58×14）。
     但每层地图按 2D 1:1 建出来之后，进深根本不一样：
       2F / B3 ：16 格 → z 从 -14-(15) = -29 到 -14
       1F / B1 / B2：18 格 → z 从 -14-(17) = -31 到 -14
     所以在 1F / B1 / B2 上：
       · 北边 -31..-29 有墙、有房间、有家具，却没有地板；
       · 南边 -15..-14 那一格正好是走廊与南墙之间，也悬着。
     玩家走到那边会「掉出世界」或者看到脚下一片黑 —— 就是「室内地板有 bug」。
     现在按【当前层地图的真实范围】铺地板和天花板，并对齐到整体座标。
     ============================================ */
  const _gmF = (typeof GRID_MAPS!=='undefined') ? GRID_MAPS[f.id] : null;
  const _mw = _gmF ? _gmF.w : 32;
  const _mh = _gmF ? _gmF.h : 18;
  /* 地图宽度居中（与 gridOriginX 一致），进深从 Z_BASE 向前推 */
  const _fX0 = -_mw/2, _fX1 = _mw/2;
  const _fZ0 = Z_BASE - (_mh - 1) - 0.5, _fZ1 = Z_BASE + 0.5;
  /* ============ 【室内地板闪烁的根因：和户外地面共面】 ============
     地板的写法是 bx(w, .1, d, c, cx, -0.05, cz, true) ——
     py = -0.05、高度 0.1，所以它的【顶面正好在 y = 0】。
     而 b_world.js 的户外大地面是一块 300×300 的平面，也铺在 y = 0。
     1F 的地板 y 基准也是 0 ⇒ 两块面完全共面，深度值一模一样，
     深度测试分不出谁前谁后 ⇒ 逐像素随机胜负 ⇒ 整片地板疯狂闪烁（z-fighting）。
     B2 层的地板 y=-6.8、B3 层 y=-10.2 更糟：它们直接【埋在】
     那块 300×300 的地面平面【下面】，从楼内往下看时同样有两层表面竞争。

     【修法】把地板整体抬 1 厘米、并开 polygonOffset 把冲突推给下层：
       · 地板盒中心从 -0.05 抬到 +0.005（顶面 0.055，离户外地面 5.5 厘米，
         肉眼完全看不出来，但深度值差得足够远，绝不会闪）；
       · 加 polygonOffset（factor/units 都是 -2），让渲染器优先画地板；
       · receiveShadow 保持，阴影不会被这次抬高影响（5 厘米远小于阴影精度）。
     每层地板的「基准 y」不变（floorY 仍返回 f.y），玩家站立高度不受影响 ——
     1.6 米的眼睛高度比 5 厘米大两个数量级。
     ============================================================ */
  const _floorMesh = bx(_fX1-_fX0, .1, _fZ1-_fZ0, floorC, (_fX0+_fX1)/2, 0.005, (_fZ0+_fZ1)/2, true);
  try{
    if(_floorMesh && _floorMesh.material){
      /* 【必须 clone】matGetForSize 返回的是全局缓存材质，
         直接改 polygonOffset 会连墙、家具一起改掉。 */
      const fm = _floorMesh.material.clone();
      fm.polygonOffset = true;
      fm.polygonOffsetFactor = -2;
      fm.polygonOffsetUnits = -2;
      _floorMesh.material = fm;
      _floorMesh.receiveShadow = true;
    }
  }catch(e){}
  /* 【贴图 bug #6：天花板从下面看是一整块「反色镜」】
     原来每层的天花板都是「一整块 58×14 的盒子」铺满。
     从下面抬头看到的是它的底面，而 MeshStandardMaterial 默认 FrontSide、
     按法线打光 —— 底面法线朝上，背离天花板上方那个「假想光源」，
     于是同一张纹理在墙面正常、在天花板却整片发黑（地下层）或发白（2F）。
     墙是米黄、天花板是灰白，两者拼在一起就像「贴图错位了一批」。
     现在做两件事：
       ① 天花板改用 DoubleSide 材质，底面也按正常法线打光，不再反色；
       ② 按格子地图把楼梯间那几格抠掉 —— 上下贯通，
          站在 1F 楼梯口抬头能直接看到 2F，不再是两块板叠着。
     地板保持不变（本来就没问题，且要托住玩家）。 */
  const ceilMat = (typeof matGetForSize==='function')
    ? matGetForSize(ceilC, X1-X0, 0.12, Z1-Z0, { side:THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color:ceilC, side:THREE.DoubleSide });
  /* 天花板跟着地板走同一范围（否则头顶会有缺口看得见楼体） */
  const ceilMesh = new THREE.Mesh(new THREE.BoxGeometry(_fX1-_fX0, .12, _fZ1-_fZ0), ceilMat);
  ceilMesh.position.set((_fX0+_fX1)/2, y+FLOOR_H, (_fZ0+_fZ1)/2);
  g.add(ceilMesh);
  /* 楼梯间开洞：把「楼梯间」这个房间的矩形范围内、天花板单独补一小块
     再抬 0.001 会造成 z-fighting，所以改成「叠一层深色洞口装饰」，
     视觉上就是一个通向上层的方孔，成本只有 1 个 draw call。 */
  try{
    ;[].concat(GRID_MAPS[f.id] ? GRID_MAPS[f.id].rooms.filter(r=>r.style==='stairs') : []).forEach(r=>{
      const OX = gridOriginX(GRID_MAPS[f.id]);
      const cx2 = OX + (r.x0 + r.x1)/2 + 0.5;
      const cz2 = Z_BASE - (GRID_MAPS[f.id].h - 1) + (r.y0 + r.y1)/2 + 0.5;
      const rw2 = (r.x1 - r.x0 + 1) - 0.6, rd2 = (r.y1 - r.y0 + 1) - 0.6;
      if(rw2 <= 0 || rd2 <= 0) return;
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(rw2, rd2),
        new THREE.MeshBasicMaterial({ color:0x14181f, transparent:true, opacity:0.92, depthWrite:false }));
      hole.rotation.x = Math.PI/2;      /* 朝下，从下面能看到 */
      hole.position.set(cx2, y+FLOOR_H-0.07, cz2);
      g.add(hole);
    });
  }catch(e){}

  /* 顶灯：2F 亮、越往下越少（地下层的压迫感） */
  const lampN = [4,4,3,2,1][depth] || 2;
  for(let i=0;i<lampN;i++){
    const lx = -21 + i*(42/Math.max(1,lampN-1));
    const lamp=new THREE.Mesh(new THREE.BoxGeometry(1.6,.08,.4),
      new THREE.MeshStandardMaterial({color:0xffffff,
        emissive: depth>=3?0xffd9a0:0xfff4d6,
        emissiveIntensity: depth>=3?0.7:1.1}));
    lamp.position.set(lx, y+FLOOR_H-0.12, -22);
    g.add(lamp);
    /* 地下层加一盏真的点光源，否则进去全黑 */
    if(depth>=2 && i===Math.floor(lampN/2)){
      const pl=new THREE.PointLight(depth>=3?0xffd9a0:0xfff0cc, 1.2, 20, 2);
      pl.position.set(lx, y+FLOOR_H-0.3, -22);
      g.add(pl);
    }
  }

  /* ================= 按 2D 格子地图建墙 ================= */
  /* 【这才是 1:1 还原 2D 的关键】
     以前这一段只摆家具，玩家进去看到一整个大空盒子 ——
     没有房间、没有走廊、没有楼梯，全是椅子。
     现在先按 GRID_MAPS 的格子（1=墙 0=空地）生成墙体，
     房间和走廊就是这些墙围出来的，门洞也是 carve 留的，
     与 2D 的 b_world.js 完全同构。 */
  const gm = GRID_MAPS[f.id];
  if(gm){
    const wallC = [0xe8e2d4, 0xded7c6, 0xcfc7b4, 0xb8b09c, 0x9a927f][depth] || 0xded7c6;
    /* 南门位置换算：主楼门洞在世界 x≈0，
       对应格子 = 世界x - (格子原点x)，即 0 - (-m.w/2) = m.w/2。 */
    const doorGX = Math.round(gm.w/2);
    /* 【每一层南墙都要开门】
       原来只有 1F/2F 开门，B1/B2/B3 是封闭的 ——
       但玩家在 B1 从楼梯下来后，想出去也会撞到那面南墙。
       各层地图南端现在统一贴 z=Z_BASE(-14)，也就是主楼门洞那条线，
       所以所有层都在同一位置开一个 4 格宽的口子，与主楼门洞对齐。 */
    buildGridWalls(gm, y, g, wallC, {gx:doorGX, gw:4});
    /* 墙也开 polygonOffset 的「让位」侧：地板用 -2（优先），
       墙若与地板侧面贴边，不给偏移会在墙角闪一条缝。
       这里只对「墙底」生效 —— 整面墙加 +1 不会影响观感。 */
    buildRoomsFurniture(gm, y, g, depth);
    buildGridStairs(gm, y, g, depth);
  }

/* ---- 按层补充“玩法必需的实体” ----
     【改动说明】以前这一段是「每层家具有哪些」的唯一来源，
     家具位置是手写的，和 3D 大厅（一个空盒子）对得上，
     但和 2D 的真实房间布局完全无关 —— 这就是“进去全是椅子、
     没有房间没有楼梯”的来源。
     现在房间家具由 buildRoomsFurniture() 按 GRID_MAPS 生成，
     这里只保留那些“不是家具、而是玩法物件”的东西：
       校长的车（砸车成就）、地下室撤离出口、容器点位。
     坐标一律用 gridToWorld 从 2D 的格子坐标换算，不再手写。 */
  const OBJ_Y = y;    /* 本层地板高度 */
  if(f.id==='B1'){
    /* 校长的车：2D 里在 B1 车库 (7.5, 13.5) 格 */
    const car = gridToWorld(7.5, 13.5, gm);
    box(2.0,.9,4.0, 0x2a3a5a, car.x, OBJ_Y+.55, car.z, false);   // 车身
    box(1.8,.7,2.0, 0x33456a, car.x, OBJ_Y+1.35, car.z, false);  // 车顶
    box(.25,.25,.25, 0xfff0cc, car.x-0.9, OBJ_Y+.9, car.z-1.6, true); // 车灯
  }
  if(f.id==='B3'){
    /* 通到校外的撤离出口：2D 里 stairWin 在 (21.5, 2.5) 格 */
    const ex = gridToWorld(21.5, 2.5, gm);
    box(2.0,1.2,2.0, 0x6a6a6a, ex.x, OBJ_Y+.6, ex.z, false);      // 出口台
    const exitLamp=new THREE.Mesh(new THREE.BoxGeometry(.8,.1,.8),
      new THREE.MeshStandardMaterial({color:0x33ff88,emissive:0x33ff88,emissiveIntensity:1.4}));
    exitLamp.position.set(ex.x, OBJ_Y+FLOOR_H-0.5, ex.z);
    g.add(exitLamp);
  }
  /* 容器点位：放在走廊两端（走廊是通的，不会堵门） */
  if(gm){
    const c1 = gridToWorld(2.5, 7.5, gm);
    box(1.0,1.6,.6, 0x6a7a8a, c1.x, OBJ_Y+.8, c1.z, false);
    const c2 = gridToWorld(gm.w-3.5, 7.5, gm);
    box(1.0,1.6,.6, 0x6a7a8a, c2.x, OBJ_Y+.8, c2.z, false);
  }
}

/* 【为什么声明要放在这么前面】
   STAIR_SPOTS 是用 let 声明的。let/const 有“暂时性死区”：
   在声明语句真正执行之前访问它，会直接抛
   “Cannot access 'STAIR_SPOTS' before initialization”，
   而不是像 var 那样给个 undefined。
   而 buildFloors() 在初始化时就会调 rebuildStairSpots() 往里 push，
   如果声明写在 buildFloors 后面，初始化阶段就会崩 ——
   外面包着 try/catch 变成 “init failed”，表现就是整屏全黑。
   所以这里提前声明，声明时不依赖任何外部值，安全。 */
let STAIR_SPOTS = [];
/* ---- 构建全部楼层（隐藏的层不加入场景渲染） ---- */
function buildFloors(){
  /* 先清掉旧的分组（重开一局时会再调一次） */
  if(floorGroups && floorGroups.length){
    for(const g of floorGroups){ try{ scene.remove(g); }catch(e){} }
  }
  floorGroups = [];
  for(let i=0;i<FLOORS.length;i++){
    const g = new THREE.Group();
    g.visible = false;
    buildFloorContent(i, g);
    scene.add(g);
    floorGroups.push(g);
  }
  curFloor = 1;                 // 默认从 1F 进门
  /* 建完楼先把 1F 的楼梯点位算出来，否则刚进楼时碰不到任何楼梯 */
  try{ rebuildStairSpots(curFloor); }catch(e){}
  inBuilding = false;
  setFloorVisible();
}

/* 【楼外不显示楼层】这是「开局玩家在天上」的根因所在。
   主楼 5 层是叠在一起的：2F@12 / 1F@8 / B1@4 / B2@0 / B3@-4。
   玩家出生在楼外操场（0, 1.6, 5），而 curFloor 默认是 1（1F@y8）——
   于是在楼外抬头能看到一整层悬在 8 米高空的楼板家具，
   视觉上就是「开局人在天上」。
   现在：只有玩家真的在楼里（inBuilding）才显示当前层，
   在楼外时 5 层全部隐藏，看到的只有主楼外壳。 */
function setFloorVisible(){
  const show = (typeof inBuilding==='boolean') ? inBuilding : true;
  for(let i=0;i<floorGroups.length;i++){
    if(floorGroups[i]) floorGroups[i].visible = show && (i===curFloor);
  }
}

/* 切换楼层：把玩家放到该层地板上，并清速度避免穿层 */
function goFloor(idx, reason){
  const nb = Math.max(0, Math.min(FLOORS.length-1, idx|0));
  const f = nb===curFloor ? '' : FLOORS[nb].name;
  /* 楼板之间的家具切换是瞬间的，所以必须先摆好可见性再移动玩家，
     否则玩家会先看到旧层一秒。 */
  const oldY = floorY(curFloor);
  curFloor = nb;
  setFloorVisible();
  /* 【关键】换层后楼梯点位必须跟着换：
     每层的楼梯在 2D 地图里位置不同（1F 在西南楼梯间、B1 在西北……），
     所以 STAIR_SPOTS 必须按新层重新生成，否则会在旧坐标上误触发换层。 */
  rebuildStairSpots(nb);
  try{
    if(typeof P === 'object' && P.pos){
      /* 保持水平位置不变（楼梯/电梯都在同一处），只改高度 */
      P.pos.y = floorY(nb) + (typeof P.eyeH === 'number' ? P.eyeH : 1.7);
      P.vel.y = 0;
      P.onGround = true;
    }
  }catch(e){}
  try{ if(typeof sfxUI==='function') sfxUI(); }catch(e){}
  if(f){
    try{ toast(T('🏢 到达 ')+f); }catch(e){}
  } else if(reason){
    try{ toast(reason); }catch(e){}
  }
  return FLOORS[nb];
}

/* ---- 楼梯 / 电梯 交互点 ---- */
/* 楼梯：2F↔1F↔B1↔B2↔B3 一层一层走，位置在主楼东西两端。
   电梯：放在主楼正中偏东，可以跳层（代价是声音大，会引敌人）。 */
/* 【为什么改成动态生成】原来的 STAIR_SPOTS 是两处写死的点位（x=±24, z=-22），
   与楼层无关。但 2D 的楼梯是**每层各自定义在 objs 里**的：
   1F 的楼梯在格子 (3.5,12.5)/(6.5,15.5)，B1 在 (3.5,3.5)/(1.5,5.5)……
   按 2D 1:1 建出墙体后，那些写死点位正好落在墙里或空房间里，
   于是「看得到楼梯台阶却走不上去换层」。
   现在改为：每次换层/进入时，从当前层的 GRID_MAPS[curFloor].objs
   里把所有 t:'stairs' 取出来，用 gridToWorld() 换算成世界坐标，
   目标层直接读 2D 数据里的 to 字段。这样楼梯的位置与去向
自动与 2D 完全一致，改地图时这里不用跟着改。 */
/* 声明已前移，原因见下方 buildFloorContent 之前的说明。 */
function rebuildStairSpots(fi){
  STAIR_SPOTS = [];
  try{
    const idx = (typeof fi === 'number' && fi >= 0) ? fi : curFloor;
    const fdef = FLOORS[idx];
    const fid = fdef ? fdef.id : '1F';
    const m = GRID_MAPS[fid];
    if(!m || !m.objs) return;
    for(const o of m.objs){
      if(o.t !== 'stairs' || !o.to) continue;
      const p = gridToWorld(o.x, o.y, m);
      const tgt = FLOORS.findIndex(f=>f.id===o.to);
      if(tgt < 0) continue;
      STAIR_SPOTS.push({ x:p.x, z:p.z, kind:'stairs', to:tgt, label:o.to });
    }
  }catch(e){}
  /* 兜底：地图里没定义楼梯时，退回到楼东侧一处，至少不会卡死 */
  if(!STAIR_SPOTS.length && fi !== undefined){
    STAIR_SPOTS.push({ x:-24, z:-22, kind:'stairs', to:(fi+1<FLOORS.length?fi+1:0) });
  }
}
const ELEV = { x:10, z:-22, w:2.4, d:2.4 };

let nearFloorThing = null;      // {kind:'stairs'|'elev', dir}

function buildFloorTransports(){
  /* 【改】以前这里自己画一段假楼梯，位置固定在东西两端。
     现在真楼梯由 buildGridStairs() 按每层 objs 生成（4 级台阶+扶手，可踩），
     这里只负责电梯。若再画一遍，楼里会出现两组互不相干的台阶——
     玩家踩到假的那组却不能换层，那正是「楼梯走上不去」的观感来源。 */
  /* 电梯：一个金属方舱 + 门缝 */
  box(ELEV.w, 2.6, ELEV.d, 0x9aa4b0, ELEV.x, 1.3, ELEV.z, true);
  box(.06, 2.2, ELEV.d*0.8, 0x6a7480, ELEV.x, 1.1, ELEV.z, false);
  const led=new THREE.Mesh(new THREE.BoxGeometry(.5,.3,.1),
    new THREE.MeshStandardMaterial({color:0x33ff88,emissive:0x33ff88,emissiveIntensity:1.0}));
  led.position.set(ELEV.x, 2.9, ELEV.z-1.25);
  scene.add(led);
}

/* ---- 每帧：检测玩家是否在楼里、是否靠近楼梯/电梯 ---- */
function updFloors(dt){
  if(!floorGroups.length) return;
  let inB=false, nd=null, bd=2.2;
  try{
    if(typeof P === 'object' && P.pos){
      const px=P.pos.x, pz=P.pos.z;
      /* 主楼内部范围（x -29..29，z -29..-15） */
      /* 【改】原来写死 pz>-15，但按 2D 1:1 建图后各层进深不同：
         2F 16 格 → z 到 -13；1F/B1/B2 18 格 → z 到 -11；B3 16 格 → -13。
         用 -15 会把 1F 南侧楼梯间（z=-13.5）判成「在楼外」，
         玩家站上去时楼梯检测整段被跳过，就换不了层。
         改成按当前楼层地图的真实进深算。 */
      const _gm = (typeof GRID_MAPS!=='undefined') ? GRID_MAPS[FLOORS[curFloor].id] : null;
      const _zEnd = Z_BASE + 0.5;   /* 南端就在门洞处，稍微留一点容差 */
      inB = (px>-29 && px<29 && pz>-29 && pz<_zEnd);
      if(inB){
        /* 【改】楼梯点位由 rebuildStairSpots() 按当前层 objs 生成，
           每个 spot 自带 to（目标层索引），不再靠 up/down 猜方向。
           半径 2.2 米，正好覆盖 4 级台阶（约 2.2 米长）。 */
        for(const s of STAIR_SPOTS){
          const dd=Math.hypot(px-s.x, pz-s.z);
          if(dd<bd){ bd=dd; nd={kind:'stairs', to:s.to, spot:s}; }
        }
        const de=Math.hypot(px-ELEV.x, pz-ELEV.z);
        if(de<bd){ bd=de; nd={kind:'elev'}; }
      }
    }
  }catch(e){}
  /* 【进出楼切换可见性】inBuilding 一变就要刷新分层显隐：
     进楼 → 显示当前层；出楼 → 5 层全隐藏（否则楼板悬在半空）。
     顺带在「刚进楼」这一刻把玩家摆到本层地板：
     现在 1F 地板就在 y=0（与楼外操场同高），
     所以从 z=-14 门口走进去时 P.pos.y 本来就是 1.6，
     这里再写一次只是「对齐」（防止从楼上跳下来进楼时高度错位），
     不再会出现原来那种「一进门被抬到 8 米」的跳变。 */
  const wasInB = inBuilding;
  inBuilding = inB;
  if(inB !== wasInB){
    setFloorVisible();
    if(inB && typeof P === 'object' && P.pos){
      const base = floorY(curFloor) + (typeof P.eyeH==='number'?P.eyeH:1.7);
      P.pos.y = base;
      P.vel.y = 0;
      P.onGround = true;
    }
  }
  /* ============ 【自动上下楼：踩楼梯就走】============
     需求：「必须有楼梯，不要搞个交互上楼」。
     buildGridStairs 现在建的是真楼梯（20 级、顶面 = 层高 3.4），
     所以玩家直接顺着台阶走上去就行，不需要按 E。这里加「走到顶就换层」：
       · 玩家脚底高度接近本层地板 + FLOOR_H 的 85%（即爬到顶层）
       · 并且水平位置在某个楼梯点的 1.6 米内
       · 并且这个楼梯的 to 是「上一层」
     就自动 goFloor（往下走不需要，因为往下直接走楼梯会自然下落，
     但下行的楼梯井是贯通的，所以要单独判断：脚底接近本层地板 - 0.3 以下
     且位于下层楼梯顶部附近 —— 这个由 goFloor 的冷却+位置校正处理，不在这里做）。 */
  try{
    if(inB && typeof P === 'object' && P.pos && !window.__floorSwitching){
      const feetNow = P.pos.y - (P.eyeH||1.7);
      const baseY = floorY(curFloor);
      /* 已经爬到本层顶（≥ 层高 85%） */
      if(feetNow >= baseY + FLOOR_H*0.85){
        let hitStair = null;
        for(const sp of STAIR_SPOTS){
          const dd = Math.hypot(P.pos.x - sp.x, P.pos.z - sp.z);
          if(dd < 2.0 && sp.to !== curFloor){ hitStair = sp; break; }
        }
        if(hitStair){
          window.__floorSwitching = true;
          const tgt = hitStair.to;
          setTimeout(function(){
            try{ goFloor(tgt, T('爬楼梯上楼')); }catch(e){}
            /* 换层后把人放到新层地板，但保持水平位置（楼梯位置上下层相近） */
            try{
              if(typeof P==='object' && P.pos){
                P.pos.y = floorY(tgt) + (P.eyeH||1.7);
                P.vel.y = 0; P.onGround = true;
              }
            }catch(e){}
            setTimeout(function(){ window.__floorSwitching = false; }, 250);
          }, 0);
          return;
        }
      }
    }
  }catch(e){}
  nearFloorThing = inB ? nd : null;

  /* 楼内时把玩家的 y 锁在本层地板附近，防止从楼板缝隙掉下去。
     只在「脚底明显低于本层地板」时拉回，避免干扰正常跳跃。 */
  try{
    if(inB && typeof P === 'object' && P.pos){
      const base = floorY(curFloor) + (typeof P.eyeH==='number'?P.eyeH:1.7);
      if(P.pos.y < base - 2.5){ P.pos.y = base; P.vel.y = 0; }
    }
  }catch(e){}

  /* 提示：靠近楼梯/电梯时显示 */
  try{
    const el = document.getElementById('doorHint');
    if(el && nearFloorThing){
      el.style.display='block';
      if(nearFloorThing.kind==='elev'){
        el.innerHTML='<b>E</b> 电梯（'+floorGet().name+'）';
      } else {
        const tgt = nearFloorThing.to;
        const t = (typeof tgt==='number' && tgt>=0 && tgt<FLOORS.length) ? FLOORS[tgt].name : T('（无）');
        el.innerHTML='<b>E</b> 楼梯 → '+t;
      }
    }
  }catch(e){}
}

/* 交互入口：由 x_ext 的 interact() 调用。
   返回 true 表示这次交互被楼层系统吃掉了。 */
function floorInteract(){
  if(!nearFloorThing) return false;
  if(nearFloorThing.kind==='elev'){
    /* 电梯：跳到「下一层」，到底了回到 2F（环形）。
       为什么不弹选层面板：手机上一个弹窗会打断节奏，
       而且 5 层环形其实就是「按 E 往下走一层」，够用。 */
    let nxt = curFloor + 1;
    if(nxt >= FLOORS.length) nxt = 0;
    goFloor(nxt, T('电梯'));
    return true;
  }
  if(nearFloorThing.kind==='stairs'){
    /* to 直接来自 2D 地图数据的 o.to，例如 1F 的楼梯写 to:'2F' */
    const tgt = nearFloorThing.to;
    if(typeof tgt!=='number' || tgt<0 || tgt>=FLOORS.length){
      try{ toast(T('这里没有楼梯可走了')); }catch(e){}
      return true;
    }
    goFloor(tgt);
    return true;
  }
  return false;
}

/* ---- 黑钥匙（2D 里黑钥匙是开「电子门」的，绝密/超星才刷新） ---- */
/* 2D 版：blackkey 由蓝图 + 木头 + 锤子制作；3D 版没有制作系统，
   改为「难度允许时，室内容器有概率搜到」。
   对应需求「黑钥匙」与「限制结局」：普通难度根本不给黑钥匙。 */
const BLACKKEY_ID = 'blackkey';
function maybeSpawnBlackKey(){
  let d = null;
  try{ d = (typeof diffGet==='function') ? diffGet() : null; }catch(e){}
  if(!d || !d.blackKey) return false;
  /* 挂到「本局的容器战利品表」上：拿到 blackkey 的容器必须真的产出。
     做法是给 CONTAINER_SPOTS 里某个室内点位打标记，openContainer 时
     会额外塞一把黑钥匙。 */
  try{
    if(typeof CONTAINER_SPOTS==='array' || Array.isArray(CONTAINER_SPOTS)){
      const indoor = CONTAINER_SPOTS.filter(s=>s.x>-29 && s.x<29 && s.z>-29 && s.z>-15);
      if(indoor.length){
        indoor[Math.floor(Math.random()*indoor.length)].hasBlackKey = true;
      }
    }
  }catch(e){}
  return true;
}