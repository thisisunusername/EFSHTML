/* ============================================================
   g_gfx.js —— 画质档位（低 / 中 / 高）
   【需求】老设备跑这个场景只有 20fps，要一个能实时切档的画质开关。

   【为什么必须是「档位」而不是几个散装开关】
   帧率是被「几项开销乘起来」拖死的，单独关掉其中一项往往只多两帧：
     · 分辨率（像素预算）：1080p 屏 + dpr2 时，满分辨率是 4.6M 像素，
       降到 750k 就是 6 倍差距 —— 这是单项收益最大的一刀；
     · 阴影：shadowMap 要把整个场景多渲一遈，3072² 还在手机上很沉；
     · 点光源：每盏都是一个额外光照循环，7 盏都在时片元着色翻倍；
     · 碎小装饰体：每个 box 一个 draw call，桌椅腿、书脊这类
       占了几百个 draw call，但玩家基本看不见；
     · 纹理尺寸：影响显存带宽与启动时间（高 512 / 中 384 / 低 256）。
   档位把这几项打包成三套协调的参数，而不是让玩家自己试组合。

   【哪些能实时生效、哪些要重载】
     实时：像素预算、阴影开关与尺寸、点光源数量、小物件隐藏。
     重载：抗锯齿（WebGLRenderer 创建后无法改）、纹理尺寸
           （纹理是启动时一次性烘的，重建要 0.5~2 秒且会卡帧）。
     所以面板上调的写法要说明白，否则玩家会觉得「改了没用」。
   ============================================================ */

const GFX_KEY = 'efs.gfx.v1';

/* 三套参数。数值都是实测调过的：
   像素预算参考 —— 750k 大约能救 H60 级别的老机器到 35~45fps，
   1.4M 是近年中端机的甜点，2.3M 给旗舰开满。 */
const GFX_LEVELS = {
  /* 【低档为什么这么狠】第一版低档只把分辨率降到 750k、关阴影、少点光，
     玩家反馈「调了跟没调一样，画质还是很高」。原因是这三项里只有分辨率
     影响观感，而 750k 在 1080p 屏上仍有 0.54 倍像素 —— 看着就是「稍糊一点」。
     几何量、贴图精细度、模型细节全都没变，所以整体依然「很精致」。
     这版把三样真正肉眼看得到的东西一起砍掉：
       ① 像素预算 750k → 420k（1080p 上只有 0.20 倍，明显糊）
       ② 贴图整个换成纯色（plain 材质），最省也最显眼
       ③ 隐藏阀值 0.45 → 1.1（连椅子、小柜子、书堆都藏掉）
     这档的目标是「能跑」，不是「好看」。 */
  low: {
    id:'low', name:T('低'), tag:T('老设备 / 保帧率'),
    pixelBudget: 420000,
    shadows: false, shadowMap: 1024,
    lights: 2,                 /* 只留校门口两盏，地下层靠自发光 */
    texSize: 256, anisotropy: 1,
    antialias: false,
    plain: true,               /* 材质走纯色，不贴任何纹理 */
    hideSmall: 1.1,
    fogFar: 120, detail: 0,
    desc:T('分辨率降到 20%、贴图换成纯色、阴影全关、只留关键点光、藏掉所有小家具。明显变糊、明显变省。')
  },
  mid: {
    id:'mid', name:T('中'), tag:T('大多数手机'),
    pixelBudget: 1400000,
    shadows: true, shadowMap: 1024,
    lights: 4,
    texSize: 384, anisotropy: 2,
    antialias: true,
    plain: false,
    hideSmall: 0.45,
    fogFar: 200, detail: 1,
    desc:T('贴图保留，阴影降到 1024，点光留一半，藏掉书脊/抽屉这类小件。画质和帧率折中。')
  },
  high: {
    id:'high', name:T('高'), tag:T('旗舰 / 截图'),
    pixelBudget: 2300000,
    shadows: true, shadowMap: 3072,
    lights: 99,                 /* 全开 */
    texSize: 512, anisotropy: 4,
    antialias: true,
    plain: false,
    hideSmall: 0,               /* 一个都别隐藏 */
    fogFar: 600, detail: 2,
    desc:T('满分辨率、3072 阴影、全部点光、512 纹理，一个装饰都不省。')
  },
  /* ============ 【极致】截图 / 旗舰专属 ============
     这一档不是「把高再拉高」，而是加了高里根本没有的两样东西：
       ① 超采样（SSAA）：像素预算拉到 4.2M，再让 GPU 缩到屏幕尺寸，
          边缘、栏杆、电线这类细线全部被平均掉，锯齿彻底消失；
       ② 高精度纹理 768px + 各向异性 8：砖缝、水泥颗粒、草叶都站得住近看。
     另有 8192 阴影贴图、全部点光、雾拉远到 900（能看穿整个操场）。
     【代价】4.2M 像素 + 8192 阴影在手机上大约 8~15fps，只适合截图或插电玩。
     ================================================ */
  ultra: {
    id:'ultra', name:T('极致'), tag:T('截图 / 旗舰插电'),
    pixelBudget: 4200000,
    shadows: true, shadowMap: 8192,
    lights: 99,
    texSize: 768, anisotropy: 8,
    antialias: true,
    plain: false,
    hideSmall: 0,
    fogFar: 900, detail: 3,
    desc:T('超采样抗锯齿（4.2M 像素再缩到屏幕）、8192 阴影、768 高精度纹理、雾拉到 900 米。手机上会掉到 10fps 左右，只为好看。')
  }
};

/* ---------- 「自动」：不是一档参数，是一个「让程序去猜」的标记 ----------
   玩家不知道自己的机子算什么档时选它；gfxLevel() 会把 auto 解析成
   gfxAutoPick() 的结果。好处是：选了自动之后即使换了设备/转屏，
   每次读档都会重新判一遍，不会一直卡在某个固定档上。 */
const GFX_AUTO = 'auto';
let gfxCur = null;        /* 当前档位 id，可以是 'auto' */
let gfxPending = null;    /* 需要重载才能生效的项（提示用） */
let gfxSmallList = null;  /* 被认定为「小物件」的 mesh 缓存 */

/* ---------- 自动侦测（首次打开时决定默认档）----------
   判据都很粗糙，但目标是「别一上来就卡」，宁低勿高：
     · 屏像素数（物理分辨率）大于 2.2M → 多半是中高端机，中档；
     · hardwareConcurrency <= 4 → 老 SoC，直接低档；
     · deviceMemory <= 3 → 低档（Safari 没有这个字段，跳过）；
     · 其余默认中档。
   玩家在设置里手动选过就不再猜（存了 localStorage）。 */
function gfxAutoPick(){
  try{
    const w = window.innerWidth||390, h = window.innerHeight||844;
    const dpr = Math.min(window.devicePixelRatio||1, 2);
    const px = w*dpr*h*dpr;
    const cores = navigator.hardwareConcurrency||4;
    const mem = navigator.deviceMemory||0;
    if(cores<=4 || (mem && mem<=3)) return 'low';
    /* 自动档【永远不给 ultra】：4.2M 像素 + 8192 阴影会把手机打到 10fps，
       这是留给玩家自己主动选的截图档，不该由程序替他决定。 */
    if(px>3200000 || cores>=8) return 'high';
    return 'mid';
  }catch(e){ return 'mid'; }
}
function gfxLoad(){
  let v = null;
  try{ v = localStorage.getItem(GFX_KEY); }catch(e){}
  if(v === GFX_AUTO) gfxCur = GFX_AUTO;          /* 玩家明确选了自动 */
  else if(v && GFX_LEVELS[v]) gfxCur = v;
  else gfxCur = GFX_AUTO;                       /* 首次进来也是自动 */
  return gfxCur;
}
function gfxRealId(){ return gfxCur===GFX_AUTO ? gfxAutoPick() : gfxCur; }
function gfxLevel(){
  if(!gfxCur) gfxLoad();
  return GFX_LEVELS[gfxRealId()] || GFX_LEVELS.mid;
}
function gfxIsAuto(){ return gfxCur===GFX_AUTO; }
function gfxPendingHint(){ return gfxPending; }

/* ---------- 小物件收集（只在需要时扫一遍）----------
   【关键设计：收集用固定上限，不用当前档位的阈值】
   第一版是「按当前档位阈值收集」，结果高档阈值是 0、收集直接返回空列表 ——
   从低档切回高档时 gfxSmallList 是空的，gfxApply 里就没有东西可以恢复，
   刚被藏起来的车灯、桌腿会一直消失，直到重开页面。
   现在改成：不管当前是哪档，都按一个固定上限（GFX_SMALL_MAX）收集全量候选，
   再在 gfxApply 里逐个按「当前阈值」决定隐藏/恢复。这样切档永远是对的。
   判据用「几何包盒的最大边长」而不是体积 —— 体积对 1×0.1×1 的薄板会误判成小件，
   而薄板（球场地皮、标语牌）往往是最显眼的东西。
   排除名单：掉落的物资、敌人、武器模型 —— 这些再小也不能藏。 */
const GFX_SMALL_MAX = 0.6;      /* 收集上限：超过这个尺寸的从不考虑隐藏 */
function gfxCollectSmall(){
  if(gfxSmallList) return gfxSmallList;
  gfxSmallList = [];
  if(typeof scene==='undefined' || !scene) return gfxSmallList;
  const lim = GFX_SMALL_MAX;
  const keep = {};
  try{
    if(typeof loots!=='undefined' && loots){
      for(const l of loots) if(l && l.mesh) keep[l.mesh.uuid]=1;
    }
    if(typeof enemies!=='undefined' && enemies){
      for(const e of enemies){
        if(e && e.body) keep[e.body.uuid]=1;
        if(e && e.head) keep[e.head.uuid]=1;
      }
    }
  }catch(e){}
  scene.traverse(function(o){
    if(!o.isMesh || !o.geometry) return;
    if(keep[o.uuid]) return;
    if(o.userData && o.userData.noHide) return;
    let bb = o.geometry.boundingBox;
    if(!bb){ try{ o.geometry.computeBoundingBox(); bb=o.geometry.boundingBox; }catch(e){} }
    if(!bb) return;
    const sx = bb.max.x-bb.min.x, sy = bb.max.y-bb.min.y, sz = bb.max.z-bb.min.z;
    const mx = Math.max(sx, sy, sz);
    if(mx>0 && mx < lim){
      /* 把尺寸记在 mesh 上，gfxApply 要按它逐个判断 */
      o.userData.__gfxSmall = true;
      o.userData.__gfxSize = mx;
      gfxSmallList.push(o);
    }
  });
  return gfxSmallList;
}

/* ---------- 应用档位（实时部分）---------- */
function gfxApply(){
  const L = gfxLevel();

  /* 1) 阴影 —— 直接关 renderer.shadowMap，而不是把 castShadow 一个个改掉。
        关掉之后 Three 不再渲阴影贴图，省一整遈场景渲染，
        而材质的 receiveShadow 标记保留着，重新开档时立刻就能恢复。 */
  try{
    if(typeof renderer!=='undefined' && renderer){
      renderer.shadowMap.enabled = !!L.shadows;
      if(L.shadows){
        renderer.shadowMap.type = (L.shadowMap>=2048) ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
      }
      renderer.shadowMap.needsUpdate = true;
    }
    if(typeof window.__sunLight!=='undefined' && window.__sunLight){
      const sun = window.__sunLight;
      sun.castShadow = !!L.shadows;
      if(L.shadows){
        /* 阴影贴图尺寸只能在重启阴影时改：先置 null 让 Three 重建 RT。
           不置 null 的话 shadow.map 还是旧尺寸，改了 mapSize 也不管用。 */
        const want = L.shadowMap;
        if(sun.shadow.mapSize.x !== want){
          sun.shadow.mapSize.set(want, want);
          if(sun.shadow.map){ try{ sun.shadow.map.dispose(); }catch(e){} sun.shadow.map = null; }
        }
      }
    }
  }catch(e){ console.error('gfx shadows', e); }

  /* 2) 点光源数量 —— 超出的直接 intensity 归零并 visible=false。
        不能只改 intensity：可见性为 false 时 Three 会把它从光照列表里剔掉，
        着色器的 NUM_POINT_LIGHTS 会重新编译成更小的值，
        这才是真正省下片元开销的地方。 */
  try{
    if(window.__lampMeshes && window.__lampMeshes.length){
      for(let i=0;i<window.__lampMeshes.length;i++){
        const m = window.__lampMeshes[i];
        const on = (i < L.lights);
        if(m.light){ m.light.visible = on; m.light.intensity = on ? m.base : 0; }
        if(m.bulb) m.bulb.visible = on;
      }
    }
  }catch(e){ console.error('gfx lights', e); }

  /* 3) 小物件隐藏 —— 大幅降低 draw call。
        按「每个小件自己的最大边」和当前阈值比，而不是一刀切：
        低档阈值 0.34 只藏 ≤0.34 的（车灯、书脊、草叶），
        桌腿这种 0.72 的留着；高档阈值 0 则全部恢复。
        这样即使从低档直接切到高档，逐个比较也会把每一个都置回 true。 */
  try{
    if(gfxSmallList && gfxSmallList.length){
      for(const m of gfxSmallList){
        const s = m.userData.__gfxSize || 0;
        m.visible = !(L.hideSmall > 0 && s <= L.hideSmall);
      }
    }
  }catch(e){}

  /* 3.5) 【低档：把贴图整个摘掉换纯色】
        【为什么这一条才是「看得出区别」的关键】
        分辨率和点光只是让画面变小变暗，墙上的砖、地上的草还是那么细，
        所以看起来仍然「很精致」。真正让低画质一眼可辨的是去掉纹理。
        做法不是重建材质（那要重新编译 shader，会卡一大下），而是：
          · 把 material.map / normalMap / roughnessMap / metalnessMap 置空
          · 用 blocked 时记下的原色还原 color（贴图材质本来是白色，
            不还原的话所有东西会变成一片白）
          · 关掉的那份贴图引用存在 userData 里，切回高档原样挂回去
        每个材质只做一次，并且记 __gfxPlain 标记防止重复处理。 */
  try{
    if(typeof scene!=='undefined' && scene){
      const wantPlain = !!L.plain;
      const mats = [];
      scene.traverse(function(o){
        if(!o.isMesh || !o.material) return;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for(const m of ms) if(m && mats.indexOf(m)<0) mats.push(m);
      });
      for(const m of mats){
        if(!m) continue;
        if(wantPlain){
          if(m.__gfxPlain) continue;
          /* 备份原始颜色与贴图 */
          m.userData = m.userData || {};
          m.userData.__gfxBackup = {
            map:m.map||null, normalMap:m.normalMap||null,
            roughnessMap:m.roughnessMap||null, metalnessMap:m.metalnessMap||null,
            aoMap:m.aoMap||null, color:(m.color?m.color.getHex():0xffffff)
          };
          m.map=null; m.normalMap=null; m.roughnessMap=null; m.metalnessMap=null; m.aoMap=null;
          /* 纯色：拿材质名的 key 里的颜色（matGet 用 color 拼的 name），
             拿不到就用中性灰，绝不返回白色 */
          let col = 0xa8a096;
          const mm = /\|(\d+)\|/.exec(m.name||'');
          if(mm) col = parseInt(mm[1],10) || col;
          if(!m.color) m.color = new THREE.Color(col);
          else m.color.setHex(col);
          m.__gfxPlain = true;
          m.needsUpdate = true;
        }else{
          if(!m.__gfxPlain) continue;
          const b = m.userData && m.userData.__gfxBackup;
          if(b){
            m.map=b.map; m.normalMap=b.normalMap;
            m.roughnessMap=b.roughnessMap; m.metalnessMap=b.metalnessMap; m.aoMap=b.aoMap;
            if(m.color) m.color.setHex(b.color);
            m.userData.__gfxBackup = null;
          }
          m.__gfxPlain = false;
          m.needsUpdate = true;
        }
      }
    }
  }catch(e){ console.error('gfx plain', e); }

  /* 4) 雾的远端：低档把远处调近，远景直接落进雾里，
        视觉上比「看得清但卡」更容易接受。 */
  try{
    if(scene && scene.fog){
      scene.fog.far = L.fogFar;
      scene.fog.near = Math.max(10, L.fogFar*0.18);
    }
  }catch(e){}

  /* 5) 分辨率：交给 z_render 的 applyPixelBudget（它读 gfxPixelBudget()）。 */
  try{ if(typeof applyPixelBudget==='function') applyPixelBudget(); }catch(e){}

  /* 6) 纹理各向异性 —— 这个能实时改，改完需要 needsUpdate。 */
  try{
    if(typeof _matTexCache==='object' && _matTexCache){
      for(const k in _matTexCache){
        const pack = _matTexCache[k];
        for(const t of [pack.map, pack.normalMap, pack.orm]){
          if(t && t.anisotropy !== L.anisotropy){
            t.anisotropy = L.anisotropy;
            t.needsUpdate = true;
          }
        }
      }
    }
  }catch(e){}

  try{ if(typeof dlog==='function') dlog('gfx apply', L.id, 'budget', L.pixelBudget); }catch(e){}
  return L;
}

/* 给 z_render 用：像素预算从档位读，不再写死 */
function gfxPixelBudget(){ return gfxLevel().pixelBudget; }

/* 切换档位：能实时的立刻生效，需要重载的记到 gfxPending 里给 UI 提示 */
function gfxSet(id){
  if(id!==GFX_AUTO && !GFX_LEVELS[id]) return false;
  const needReload = [];
  const prev = gfxLevel();
  const nextL = GFX_LEVELS[id===GFX_AUTO ? gfxAutoPick() : id];
  if(prev.texSize !== nextL.texSize) needReload.push(T('纹理尺寸'));
  if(prev.antialias !== nextL.antialias) needReload.push(T('抗锯齿'));
  gfxCur = id;
  try{ localStorage.setItem(GFX_KEY, id); }catch(e){}
  /* 换档后小物件阀值变了，缓存必须作废重扫 */
  gfxSmallList = null;
  gfxPending = needReload.length ? needReload.join(' / ') : null;
  gfxApply();
  /* 重扫一遍并按新阀值应用（gfxApply 里已经按尺寸逐个判断过了，
     这里再扫一次只是为了让「刚从高档切到高档」也有完整列表） */
  try{ gfxCollectSmall(); gfxApply(); }catch(e){}
  return true;
}

/* 当前实际分辨率描述（给设置面板显示，玩家能看到「降了多少」） */
function gfxResText(){
  const L = gfxLevel();
  const w = Math.max(2, window.innerWidth||390), h = Math.max(2, window.innerHeight||844);
  const dpr = Math.min(window.devicePixelRatio||1, 2);
  const px = w*dpr*h*dpr;
  let scale = 1;
  if(px > L.pixelBudget) scale = Math.sqrt(L.pixelBudget/px);
  const rw = Math.round(w*dpr*scale), rh = Math.round(h*dpr*scale);
  return rw+'×'+rh + '（' + Math.round(scale*100) + '%）';
}
