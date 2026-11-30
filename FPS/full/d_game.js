/* ============ d_game.js：敌人 AI + 物资 + 撤离 + 射击 ============ */
let enemyTick=0;

/* ---- 射击 ----
   三种手持状态：
     primary   主武器：步枪 / 冲锋枪 / DMR / 狙击 / 霰弹枪
     secondary 手枪  ：耗 P.ammo.ammo
     melee     副武器：不耗弹、射速慢、只能近身（射线限 3 米）

   【射击模式】由 SHOP_ITEMS[id].fireMode 决定：
     auto 全自动 —— 按住左键持续开火（在 updFireHold 里循环调用）
     semi 半自动 —— 一次扳机一发，射速受 fireCd 限制
     bolt 栓动   —— 每发之间拉枪机，fireCd 很长（狙击）
     pump 泵动   —— 每发之间拉护木，见 wPump 动画
   本函数只管「打一发」，不负责判断能不能连发；
   连发由 updFireHold 每帧检测左键是否还压着来决定。

   【霰弹】pellets>1 的枪一次发多条射线，每条独立算伤害；
   单颗伤害很低（14），但近距离九颗全中就是 126，一枪带走；
   距离拉开后散得很开，大部分弹丸打空 —— 这就是「近距离伤害高」，
   不需要额外写衰减公式，散射本身就是衰减。

   【近战为什么以前打不出伤害】
   近战是 1 条 3 米长的射线，但敌人胶囊体的 COLLIDER 只在
   spawnEnemy 里 push 进了 shootables，而刀挥出去的时机通常是
   敌人已经贴脸（<1m）—— 射线起点在相机（y≈1.62），刀又往下挥，
   3 米内的射线常常从胶囊体旁边擦过去。表现就是「砍了没反应」。
   现在近战改成【半球形近身判定】：不看准星射线，直接遍历所有
   敌人算水平距离 + 高度差，只要在 2.6 米内、且大致在正面
   120° 扇区内就算命中。这才是刀该有的手感。 */
function fireOnce(dirOverride){
  const melee=curIsMelee();
  /* 近战不做射线检测，走独立的近身判定（见 meleeSwing） */
  if(melee){ meleeSwing(); return; }
  const t=curAmmoKey();
  const dir=dirOverride||lookDir();
  const origin=camera.position.clone();
  const pellets=melee?1:curPellets();
  const baseDmg=curDamage();
  const raycaster=new THREE.Raycaster(origin,dir,0.2, melee?3.0:120);
  let hitAny=false, headAny=false;
  for(let i=0;i<pellets;i++){
    /* 第 0 颗沿准星正中；其余在圆锥内随机偏移（散射） */
    if(i>0){
      const sp=melee?0:SHOT_SPREAD*(P.aimT>0.5?0.55:1);
      raycaster.ray.direction.set(
        dir.x+(Math.random()-0.5)*sp*2,
        dir.y+(Math.random()-0.5)*sp*2,
        dir.z+(Math.random()-0.5)*sp*2
      ).normalize();
    }else{
      raycaster.ray.direction.copy(dir);
    }
    const hits=raycaster.intersectObjects(shootables,true);
    if(!hits.length) continue;
    const hit=hits[0];
    const obj=hit.object;
    for(const e of enemies){
      if(e.body===obj||e.head===obj){
        /* 霰弹距离衰减：6 米内满伤，12 米后只剩三成。
           普通枪 pellets=1，衰减几乎看不出，不影响原手感。 */
        let d=baseDmg;
        if(pellets>1){
          const dist=hit.distance||0;
          if(dist>6) d*= Math.max(0.30, 1-(dist-6)*0.115);
        }
        e.hp-=d;
        e.aggro=true;
        hitAny=true;
        if(obj===e.head && !melee) headAny=true;
        if(e.hp<=0 && e.alive){
          e.alive=false; e.body.visible=false; e.head.visible=false; sfxKill();
          /* 【击杀统计】主菜单要显示生涯击杀数 */
          try{ if(P.stats) P.stats.kills=(P.stats.kills|0)+1; }catch(_e){}
        }
        break;
      }
    }
  }
  if(headAny) sfxHeadshot(); else if(hitAny) sfxHit();
}
/* ---- 近战近身判定 ----
   不用射线，改为「圆锥扇形 + 距离」判定：
     1) 水平距离 <= MELEE_RANGE（2.6m）
     2) 与视线方向的水平夹角 <= MELEE_ARC/2（60°，即正面 120° 扇区）
     3) 高度差 <= 2.2m（站着也能砍到趴着的，但打不到楼上的）
   这样贴脸乱砍一定砍得到，而不是刀从人身上穿过去没反应。
   命中的每个敌人独立扣血，一次挥砍最多打 MELEE_MAX（2）个，
   避免一刀把一屋子人全清了。 */
const MELEE_RANGE=2.6;      // 挥砍半径（米）
const MELEE_ARC=Math.PI/3;  // 半扇区 60°，正面总共 120°
const MELEE_MAX=2;          // 一刀最多命中几个
function meleeSwing(){
  if(!camera) return;
  const dmg=curDamage();
  /* 【近战耐久】刀也是消耗品：每挥一刀都会磨。
     耐久归零后伤害暴降（见上面的第 2 段），逼你换刀或去修。
     斧头最耐用（300），爪刀最脆（140）。 */
  {
    const mid=slotItem(P.slot);
    if(mid && typeof gunDurUse==='function' && MELEE_DUR_MAX[mid]){
      gunDurUse(mid, 1);
    }
  }
  /* 每把刀的挥砍半径不同：太刀最长，斧头重但短 */
  const mit=(typeof curMeleeItem==='function')?curMeleeItem():null;
  const reach=(mit&&mit.meleeRange)||MELEE_RANGE;
  const cp=camera.position;
  /* 视线水平方向：相机 forward 拍平 */
  const fx=-Math.sin(P.yaw||0), fz=-Math.cos(P.yaw||0);
  const cands=[];
  for(const e of enemies){
    if(!e.alive) continue;
    const dx=(e.x||0)-cp.x, dz=(e.z||0)-cp.z;
    const dist=Math.hypot(dx,dz);
    if(dist>reach) continue;
    if(Math.abs(cp.y-(e.body&&e.body.position?e.body.position.y:cp.y))>2.2) continue;
    /* 贴得极近时方向没意义，直接算命中 */
    let ang=0;
    if(dist>0.25){
      const dot=(dx*fx+dz*fz)/dist;
      ang=Math.acos(Math.max(-1,Math.min(1,dot)));
    }
    if(ang>MELEE_ARC) continue;
    cands.push({e:e,dist:dist});
  }
  /* 近的先挨刀 */
  cands.sort((a,b)=>a.dist-b.dist);
  const n=Math.min(cands.length, MELEE_MAX);
  for(let i=0;i<n;i++){
    const e=cands[i].e;
    e.hp-=dmg;
    e.aggro=true;
    if(e.hp<=0 && e.alive){
      e.alive=false;
      if(e.body) e.body.visible=false;
      if(e.head) e.head.visible=false;
      sfxKill();
      /* 【击杀统计】近战击杀也要计数，否则拿刀流永远 0 杀 */
      try{ if(P.stats) P.stats.kills=(P.stats.kills|0)+1; }catch(_e){}
    }
  }
  if(n>0) sfxHit();
  return n;
}
/* 霰弹散射半角（弧度/轴向偏移量）：0.028 约等于 1.6 度，
   8 米处散开半径约 22cm —— 正好覆盖一个人上半身。 */
const SHOT_SPREAD=0.028;

/* 实际扣板机入口：检查冷却/弹药，播放声音，决定是否进入泵动/栓动装填 */
function fire(){
  if(P.reload) return;
  /* 检视武器时枪已经转到脸前了，这时候还能开火会很穿帮 */
  if(typeof isInspecting==='function' && isInspecting()) return;
  if(P.shootCd>0) return;
  /* 泵动/栓动：上一发的拉栓动作没做完，不许再开火。
     这条比 shootCd 更严格，因为 fireCd（0.20）比拉栓时间（0.58）短。 */
  if(wPump>0) return;
  const melee=curIsMelee();
  const t=curAmmoKey();             // melee 时为 null
  if(!melee && (P.ammo[t]|0)<=0){ sfxEmpty(); startReload(); return; }
  if(!melee) P.ammo[t]--;
  /* 【武器耐久】每开一发都磨损机械部件。
     不同枪型磨损率不同（SEE GUN_DUR_WEAR）：狙击一发扣 3、手枪一发 0.7。
     扣到 0 会卡壳（射速腰斩、后坐翻倍、弹匣减半），要花钱去改枪台修。 */
  if(!melee){
    const wid=slotItem(P.slot);
    if(wid && typeof gunDurUse==='function'){
      const wear=(typeof GUN_DUR_WEAR==='object' && GUN_DUR_WEAR[wid]) || 1;
      gunDurUse(wid, wear);
    }
  }
  const mode=curFireMode();
  P.shootCd=curFireCd();
  P.shooting=true;
  sfxShoot();
  /* 后坐力：每把枪自己登记 recoil 系数，霰弹/栓动最大 */
  const rk=curRecoilK();
  addShake(melee?0.35:0.55*rk*rk);
  weaponKick();
  fireOnce();
  /* 泵动 / 栓动：打完这一发就开始拉栓，拉完才能再打。
     泵动同时把 wPump 置 1 驱动护木动画；栓动没有护木，
     就用同样的计时器把 shootCd 拉长到拉栓结束。 */
  if(mode==='pump'){
    wPumpDur=curPumpTime()||0.58;
    wPump=1;
    P.shootCd=Math.max(P.shootCd, wPumpDur);
  }else if(mode==='bolt'){
    wPumpDur=curPumpTime()||0.55;
    wPump=1;                      // 借用同一套进度量，只是没有护木模型可动
    P.shootCd=Math.max(P.shootCd, curFireCd());
  }
  /* 打空自动换弹（全自动枪打空后会自动接上，不用再点一次） */
  if(!melee && (P.ammo[t]|0)<=0) startReload();
}

/* ---- 全自动持续开火 ----
   以前 mousedown 只调一次 fire()，所以所有枪实际都是「点一次打一发」。
   现在在主循环里检查：左键压住 && 当前枪是 auto && 冷却到了 -> 再打一发。
   半自动/栓动/泵动不走这里，必须重新按一次。 */
/* 场景是否已经能开火。
   正常情况下用 b_world.js 的 ready；但在测试桩里 b_world 的
   let ready 可能落在另一个作用域，读不到就退化为「只要
   camera 存在就算就绪」——fire() 本来就要用 camera，
   camera 都没有的话它也开不了枪。 */
function canShootYet(){
  return !!camera;
}
function updFireHold(dt){
  if(!P.firing) return;
  /* ready 由 b_world.js 声明（let renderer,...,ready=false），
     initWorld() 成功后才置真。场景没建好之前按住开火键不应该开枪。
     用 typeof 保护：单块静态检查时可能还没加载 b_world。 */
  if(typeof ready==='boolean' ? !ready : !canShootYet()) return;
  if(P.reload||curIsMelee()) return;
  if(typeof isInspecting==='function' && isInspecting()) return;
  if(!curIsAuto()) return;
  if(P.shootCd>0||wPump>0) return;
  fire();
}
/* ---- 换弹 ----
   近战不需要换弹，直接忽略。
   弹匣容量按武器数据里的 mag 取，没写就用默认值。 */
function startReload(){
  if(curIsMelee()) return;          // 刀不换弹
  if(P.reload||P.shootCd>0) return;
  P.reload=true; P.reloadT=1.2;
  sfxReload();
}
function updReload(dt){
  if(!P.reload) return;
  P.reloadT-=dt;
  if(P.reloadT<=0){
    P.reload=false;
    /* 换弹时再取一次当前槽：万一换弹中途切了枪，
       这里装填的应该是「现在手上这把」，而不是开始换弹那把。
       同时要检查这把枪还在不在（可能被切走了）。 */
    if(curIsMelee()) return;
    const t=curAmmoKey();
    const rk=curReserveKey();
    const id=slotItem(P.slot);
    const it=id&&SHOP_ITEMS[id];
    /* 【扩容弹匣/弹鼓】magMul 是加算比例，+0.5 = 多 50%，+1.0 = 翻倍。
       没有配件时 magMul=0，完全保持原行为。 */
    let mag=(it&&it.mag)||(curIsPrimary()?30:12);
    try{
      const mm=(typeof gunModEff==='function')?gunModEff(id,'magMul'):0;
      if(mm>0) mag=Math.round(mag*(1+mm));
    }catch(e){}
    /* 【卡壳】耐久归零：弹匣只能装进一半，等于逼你去修 */
    if(id && typeof gunFunctional==='function' && !gunFunctional(id)) mag=Math.max(1, Math.round(mag*0.5));
    /* 从后备弹里扣：有后备就用后备，没有就按旧逻辑白给满弹匣，
       避免新手手枪打空后彻底没法玩。 */
    const have=(P.ammo[rk]|0);
    if(have>0){
      const need=Math.max(0,mag-(P.ammo[t]|0));
      const take=Math.min(have,need);
      P.ammo[t]=(P.ammo[t]|0)+take;
      P.ammo[rk]=have-take;
    }else if(!(P.ammo[t]|0)){
      /* 【取消免费弹兜底】原注释是「完全没弹了给满一梭子，不然新手卡死」，
         实际效果是「备弹 0 也能无限白射」—— 子弹完全不用买，
         搜打撤的资源压力全没了。
         现在：备弹 0 就不装填，弹匣还是空，必须去买/搜刮子弹。
         新手不会卡死，因为出生就有一把小刀（永不耗弹）。 */
      P.reload=false;
      try{ sfxEmpty(); }catch(e){}
      try{ toast(T('没有备弹了 — 去买或搜刮子弹')); }catch(e){}
      refreshHUD();
      return;
    }
    refreshHUD();
  }
}

/* ---- 受伤 ---- */
function damageP(n){
  /* 【护甲减伤】穿着头盔/护甲时：
     1) 先按装备的减伤比例削掉一部分伤害（头盔管头部，这里统一按加权算）
     2) 再扣装备耐久，耐久归零则装备失效并自动卸下
     原来的 P.armor 是旧的护盾值，保留兼容。 */
  let reduce=0;
  if(P.equip){
    if(P.equip.helmet && P.helmetDur>0) reduce += (SHOP_ITEMS[P.equip.helmet]?.reduce||0)*0.4;
    if(P.equip.armorVest && P.vestDur>0) reduce += (SHOP_ITEMS[P.equip.armorVest]?.reduce||0)*0.6;
  }
  if(reduce>0) n = n*(1-Math.min(0.75,reduce));

  if(P.armor>0){
    const a=Math.min(P.armor,n*.6);
    P.armor-=a; n-=a;
  }

  /* 扣耐久：伤害的一半转到护甲耐久上 */
  if(P.equip){
    if(P.equip.armorVest && P.vestDur>0){
      P.vestDur=Math.max(0,P.vestDur-n*0.5);
      if(P.vestDur<=0){ P.equip.armorVest=null; toast(T('护甲已损坏')); }
    } else if(P.equip.helmet && P.helmetDur>0){
      P.helmetDur=Math.max(0,P.helmetDur-n*0.5);
      if(P.helmetDur<=0){ P.equip.helmet=null; toast(T('头盔已损坏')); }
    }
  }

  P.hp-=n;
  sfxHurt();
  refreshHUD();
  if(P.hp<=0){ P.hp=0; onDeath(); }
}
function onDeath(){
  sfxDeath();
  /* 【阵亡结算】搜打撤的风险机制：
     你带进局的背包物资和身上的头盔/护甲，全都丢了。
     仓库里的东西不受影响（那是安全区）。 */
  const lost = (typeof settleDeath==='function') ? settleDeath() : 0;
  const info=$('deathInfo');
  if(info) info.textContent=T('击杀 ')+(enemies.filter(e=>!e.alive).length)+T(' 名敌人 · 现金 ¥')+P.ammo.cash
    +T(' · 丢失背包物品 ')+lost+T(' 种、装备全部掉光');
  const d=$('death'); if(d) d.style.display='flex';
}

/* ---- 敌人 AI ---- */
function updE(dt){
  if(P.shootCd>0) P.shootCd-=dt;
  if(P.reload) updReload(dt);
  if(P.shooting) P.shooting=false;

  enemyTick+=dt;
  while(enemyTick>=0.2){
    enemyTick-=0.2;
    for(const e of enemies){
      if(!e.alive){
        if(e.respawn>0) e.respawn-=1;
        continue;
      }
      // aggro 状态朝玩家移动，否则巡逻（原地小幅晃动）
      const dx=P.pos.x-e.x, dz=P.pos.z-e.z;
      const dist=Math.hypot(dx,dz);
      if(dist<18){ e.aggro=true; }
      if(e.aggro){
        const spd=e.speed;
        if(dist>1.5){
          e.x+=dx/dist*spd*0.2;
          e.z+=dz/dist*spd*0.2;
          e.body.rotation.y=Math.atan2(dx,dz);
        }
        // 攻击
        if(dist<3 && e.atkCd<=0){
          damageP(8+e.speed*0); e.atkCd=1.0;
        }
      }
      if(e.atkCd>0) e.atkCd-=0.2;
      // 同步 mesh 位置
      e.body.position.set(e.x,0.85,e.z);
      e.head.position.set(e.x,1.7,e.z);
    }
  }
  // 复活的敌人（respawn 计数器用 0.2s 节拍，这里简单延迟重生）
  for(const e of enemies){
    if(e.alive||e.respawn<=0) continue;
    e.respawn-=0.2;
    if(e.respawn<=0){ respawnEnemy(e); }
  }
}
function respawnEnemy(e){
  e.alive=true; e.hp=100; e.aggro=false;
  e.body.visible=true; e.head.visible=true;
  e.respawn=0;
}

/* ---- 物资拾取 ---- */
/* 【改了行为】以前踩到地上物资就直接改 P.ammo / P.inv —— 等于凭空变出子弹，
   和「搜打撤」里「东西必须是背包里实实在在的一件」完全不符。
   现在统一塞进背包（并打上「搜来的」标记），撤离后才能作为战利品卖钱。
   背包装不下就提示，不白拿。 */
const LOOT_PICK={
  ammo:['ammo_rifle',1],
  med: ['med',1],
  gun: ['ammo_rifle',2],   // 地上的"枪"改为给一把枪的弹药补给，避免凭空多出枪
};
function updLoot(dt){
  for(const l of loots){
    if(l.taken) continue;
    const d=Math.hypot(P.pos.x-l.x,P.pos.z-l.z);
    if(d<1.5){
      if(l.type==='cash'){
        l.taken=true; l.mesh.visible=false;
        P.ammo.cash=(P.ammo.cash|0)+200;
        sfxPickup(); toast('💵 +¥200'); refreshHUD();
        continue;
      }
      const pair=LOOT_PICK[l.type];
      if(!pair){ l.taken=true; l.mesh.visible=false; continue; }
      const id=pair[0], cnt=pair[1];
      if(typeof bagAdd==='function' && bagAdd(id,cnt)){
        l.taken=true; l.mesh.visible=false;
        if(!P.looted[id]) P.looted[id]=0;
        P.looted[id]+=cnt;
        const it=SHOP_ITEMS[id];
        sfxPickup(); toast(T('拾取 ')+(it?it.name:id)+' ×'+cnt);
        refreshHUD();
      } else {
        toast(T('背包满了 · 先清点东西'));
      }
    }
  }
}

/* ---- 撤离倒计时 ----
   【为什么要有这个】搜打撤（塔科夫/暗区）的核心压力来自「时间有限」：
   你必须在规定时间内搜完、跑到撤离点，时间一到没走就等于死了。
   以前这一局可以无限耗下去，既没有紧张惑，也让「敢不敢多搜一个屋」
   这个核心决策完全不存在。现在 8 分钟一到强制结束，东西全丢。 */
const RAID_LIMIT_DEFAULT = 480;   // 保底时长（秒），难度系统会覆盖它
/* 【改成 let】原来这里是 const 480。难度系统（v_diff.js）要让
   「普通 600 / 机密 480 / 绝密 420 / 超星 360」各不相同，
   const 改不了，所以换成 let，并由 diffRaidTime() 在开局时写入。 */
let RAID_LIMIT = RAID_LIMIT_DEFAULT;

/* ============================================================
   【局内暂停系统】
   设计要点（这几条决定了它能不能「正常运转」）：

   1) 暂停不是「停掉渲染循环」，而是「跳过所有需要推进的子步骤」。
      为什么不能直接 cancelAnimationFrame：渲染循环一旦停，
      暂停菜单自己的按钮动画、HUD 刷新全没了，而且恢复时
      clock.getDelta() 会攒出一个巨大的 dt（等于暂停多久就走多少帧），
      人物会瞬移、倒计时会一下掉一大截。所以必须让循环继续跑，
      只是把 dt 当作 0 处理。

   2) clock.getDelta() 每帧都必须消费掉，绝不能「暂停时不取」。
      three 的 Clock 是「距上次取值」的差值，攒着不取就会越攒越大。
      所以 animate() 里先无条件取 dt，再交给 here 决定用不用。

   3) 倒计时（P.raidT）只在未暂停时累加 —— 这是玩家最在意的点：
      暂停期间时间必须真的停住，不能偷偷流失。

   4) 暂停时把按键状态清空：否则暂停前按着 W 的手一松开，
      暂停中收不到 keyup，恢复后人物会一直往前走。
   ============================================================ */
let paused = false;

function pauseIsActive(){ return !!paused; }

function pauseGame(reason){
  if(paused) return false;
  /* 已经死了 / 已撤离 / 结算中：没有可暂停的局面 */
  if(!window.__inGame) return false;
  if(typeof exfiled!=='undefined' && exfiled) return false;
  if(window.__raidOver) return false;

  paused = true;
  window.__paused = true;
  window.__pauseReason = reason || 'manual';

  /* 【清空输入】见上面第 4 条。不清的话恢复后人物会自己走。 */
  try{ P.keys={}; }catch(e){}
  try{ P.sprinting=false; }catch(e){}
  try{ P.firing=false; }catch(e){}
  try{ if(typeof P.joyX==='number'){ P.joyX=0; P.joyY=0; } }catch(e){}
  /* 开镜状态保留，但把「按住式」的射击/移动作废 */
  try{ if(typeof window.__joyTouch==='object' && window.__joyTouch) window.__joyTouch.active=false; }catch(e){}

  /* 【暂停时不吸收鼠标/触摸】pointer lock 在菜单里会抢走点击，
     必须退出，否则暂停菜单的按钮点不动。 */
  try{
    if(document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }catch(e){}

  try{ if(typeof sfxUI==='function') sfxUI(); }catch(e){}
  try{ if(typeof showPauseOverlay==='function') showPauseOverlay(); }catch(e){ console.error('pause overlay', e); }
  try{ if(typeof dlog==='function') dlog('paused', window.__pauseReason); }catch(e){}
  return true;
}

function resumeGame(){
  if(!paused) return false;
  paused = false;
  window.__paused = false;
  window.__pauseReason = '';
  /* 清空输入，避免暂停面板上的点击残留成「还在按着」 */
  try{ P.keys={}; }catch(e){}
  try{ P.firing=false; }catch(e){}
  try{ P.sprinting=false; }catch(e){}
  try{ if(typeof hidePauseOverlay==='function') hidePauseOverlay(); }catch(e){}
  try{ if(typeof sfxUI==='function') sfxUI(); }catch(e){}
  try{ if(typeof dlog==='function') dlog('resumed'); }catch(e){}
  return true;
}

function pauseToggle(){
  if(paused) return resumeGame();
  return pauseGame('manual');
}

/* 【暂停中退出撤离】＝放弃本局：身上/背包/胸挂的物资全部丢失，
   和阵亡完全一致。这是玩家明确要的「暂停可以退出（丢失所有）」。 */
function pauseQuitRaid(){
  if(!window.__inGame) return false;
  window.__inGame = false;
  paused = false;
  window.__paused = false;
  try{ if(typeof hidePauseOverlay==='function') hidePauseOverlay(); }catch(e){}
  try{ P.firing=false; }catch(e){}
  try{ P.keys={}; }catch(e){}
  /* 与超时/阵亡同一套结算函数，保证规则一致 */
  try{ if(typeof settleDeath==='function') settleDeath(); }catch(e){ console.error('settleDeath failed', e); }
  try{ if(typeof saveTick==='function') saveTick(); }catch(e){}
  /* 回主菜单而不 reload：reload 会重跑整个 three 场景，手机上很慢，
     而且玩家刚被扣了东西，再等十秒才看到菜单体验很差。
     这里直接把界面切回主菜单，场景留在后台不渲染。 */
  try{ showMainMenuAfterRaid(); }catch(e){ console.error('back to menu failed', e); }
  return true;
}

/* 退出后把界面恢复成主菜单形态（不重载页面） */
function showMainMenuAfterRaid(){
  try{ if(typeof hideTouchUI==='function') hideTouchUI(); }catch(e){}
  try{
    const hud=$('hud'); if(hud) hud.style.display='none';
    const wp=$('wpnBar'); if(wp) wp.style.display='none';
    const lb=$('lootBox'); if(lb) lb.style.display='none';
  }catch(e){}
  try{
    const d=$('death'); if(d) d.style.display='none';
  }catch(e){}
  try{
    const m=$('menu'); if(m) m.style.display='flex';
  }catch(e){}
  /* 主菜单的几个统计要刷新（钱少了、槽位空了要立刻看到） */
  try{ if(typeof refreshHUD==='function') refreshHUD(); }catch(e){}
  /* 生涯统计（击杀数 / 撤离次数）也要刷新 —— 刚打完这一局要立刻看到变化 */
  try{ if(typeof refreshMenuStats==='function') refreshMenuStats(); }catch(e){}
  try{ if(typeof buildWpnBar==='function') buildWpnBar(); }catch(e){}
  try{ if(typeof i18nRebuildAll==='function') i18nRebuildAll(); }catch(e){}
}

/* 每帧推进计时。返回剩余秒数（用于 HUD 显示）。
   【暂停时直接返回当前剩余值，不推进 P.raidT】 */
function updRaidTimer(dt){
  if(!window.__inGame) return RAID_LIMIT;
  if(paused) return Math.max(0, RAID_LIMIT - (P.raidT||0));
  if(typeof P.raidT!=='number') P.raidT=0;
  P.raidT += dt;
  const left = RAID_LIMIT - P.raidT;
  /* 【超时惩罚】时间到：直接算阵亡，不带任何东西出去。
     用 window.__raidOver 做一次性保护，避免每帧都弹一次结算。 */
  if(left<=0 && !window.__raidOver && !exfiled){
    window.__raidOver = true;
    try{ if(typeof raidTimeout==='function') raidTimeout(); }
    catch(e){ console.error('raidTimeout failed', e); }
  }
  return Math.max(0, left);
}

/* 超时结算：与阵亡同效，但文案不同（提示玩家「是时间到了」） */
function raidTimeout(){
  try{ P.firing=false; }catch(e){}
  try{ if(typeof sfxDeny==='function') sfxDeny(); }catch(e){}
  window.__inGame = false;
  const d=$('death');
  if(d){
    /* 【国际化】'T()' 在切语言时找不到译文就原样返回中文，
       所以这里不需要判断语言。 */
    const h2=d.querySelector('h2'); if(h2) h2.textContent=T('⏰ 撤离超时');
    const info=$('deathInfo');
    if(info) info.textContent=T('你没在规定时间内到达撤离点 · 带进去的物资全部丢失');
    d.style.display='flex';
  }
  /* 【处理局内资产】超时 = 阵亡：背包、胸挂、身上装备全部丢失。
     这是搜打撤的标准规则，时间压力才有意义。 */
  /* 直接复用阵亡结算：背包/胸挂清空、搜来记录作废、九个槽位全掉。
     超时的惩罚与阵亡完全一致 —— 搜打撤里「没撤走」就是死。 */
  try{ if(typeof settleDeath==='function') settleDeath(); }catch(e){ console.error('settleDeath failed', e); }
  try{ if(typeof saveTick==='function') saveTick(); }catch(e){}
  try{ toast(T('⏰ 撤离超时 · 物资丢失')); }catch(e){}
}

/* ---- 撤离判定 ---- */
let exfiled=false;
function checkExfil(){
  if(exfiled) return;
  if(window.__raidOver) return;   // 已经超时了，别再触发撤离
  /* 【多撤离点】原来只认 exfil 这一个固定点（校门）。
     难度系统会按难度开 1~3 个点（绝密只留校门、超星多一个地下室 EXIT），
     所以这里改成走 exfilNear()：站在任一启用点 2 米内都算撤离。
     兜底：exfilList 还没建起来（v_diff 没接上）时退回老的单点判定，
     免得因为重构让「撤离点彻底不工作」。 */
  let hit=null;
  try{ if(typeof exfilNear==='function') hit=exfilNear(); }catch(e){}
  if(!hit && exfil){
    const d=Math.hypot(P.pos.x-exfil.x,P.pos.z-exfil.z);
    if(d<3) hit={x:exfil.x, z:exfil.z, name:T('校门')};
  }
  if(hit){
    exfiled=true;
    sfxExfil();
    /* 【撤离统计】主菜单要显示生涯撤离次数 */
    try{ if(P.stats) P.stats.exfils=(P.stats.exfils|0)+1; }catch(_e){}
    const spotName = hit.name || T('撤离点');
    /* 【撤离结算】局内背包里的所有东西并回仓库，
       身上的头盔/护甲/背包继续保留可以用。 */
    const before={};
    if(typeof P.pouch==='object'){ for(const k in P.pouch) before[k]=P.pouch[k]; }
    if(typeof settleExfil==='function') settleExfil();
    let msg='';
    for(const k in before){
      const it=(typeof SHOP_ITEMS==='object')?SHOP_ITEMS[k]:null;
      msg+=(it?it.icon+' '+it.name+' ×'+before[k]+'　':'');
    }
toast(T('✅ 成功撤离！'));
    // 用死亡面板显示撤离结算
    const info=$('deathInfo');
    if(info) info.textContent=T('✅ 撤离成功（')+spotName+T('） · 现金 ¥')+P.ammo.cash
      +(msg?T(' · 带回：')+msg:T(' · 背包是空的'));
    const h=$('death'); if(h) h.style.display='flex';
    const h2=h&&h.querySelector('h2'); if(h2) h2.textContent=T('✅ 撤离成功');
  }
}
