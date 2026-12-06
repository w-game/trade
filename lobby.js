'use strict';
/* =====================================================================
   lobby.js — 2D 像素小廣場大廳
   世界是 400×264 的像素畫布，放大成整數倍貼滿螢幕（image-rendering: pixelated）。
   角色、地板、石牆、交易桌全部是程式畫的像素圖（pixel.js），不載圖檔。
   連線用的座標沿用舊版單位：x −11.5~11.5、z −5.6~7.6。
   只能比表情，沒有打字聊天。
   ===================================================================== */
const EMOTES = [
  {id: 'wave',  label: '揮手', say: '嗨！',    ms: 1500},
  {id: 'thumb', label: '讚',   say: '讚啦',    ms: 1300},
  {id: 'dance', label: '跳舞', say: '♪ ♪ ♪',  ms: 2400},
  {id: 'jump',  label: '跳',   say: '挖呼！',  ms: 1150},
  {id: 'yes',   label: '點頭', say: '對對對',  ms: 1300},
  {id: 'no',    label: '搖頭', say: '不不不',  ms: 1300},
  {id: 'punch', label: '出拳', say: '衝啊',    ms: 1250},
  {id: 'down',  label: '倒地', say: '哇～',    ms: 2300}
];
const LOBBY = {
  ok: false, failed: false, loading: null, running: false, raf: 0, last: 0,
  W: 400, H: 264, PADX: 220, PADY: 160, cv: null, x: null, bg: null, rainbow: null, camX: 0, camY: 0, fit: null,
  me: null, peers: new Map(), boardN: 1, candles: [], candleT: 0,
  BOUND: {x0: -11.5, x1: 11.5, z0: -5.6, z1: 7.6},
  DESKS: [[5.2, -4.6], [7.6, -4.6], [10, -4.6], [5.2, -2.2], [7.6, -2.2], [10, -2.2]],
  FONT: '"Cubic 11", "Microsoft JhengHei", sans-serif',
  wx: x => 200 + x * 16,
  wy: z => 160 + z * 12,

  load(){
    if (LOBBY.loading) return LOBBY.loading;
    LOBBY.loading = (async () => {
      const cv = document.getElementById('lobbyCv'), x = cv.getContext('2d');
      if (!x) throw new Error('這台裝置畫不出大廳');
      try { if (document.fonts && document.fonts.load) await Promise.race([document.fonts.load('12px "Cubic 11"'), new Promise(r => setTimeout(r, 1500))]); } catch (_) {}
      LOBBY.cv = cv; LOBBY.x = x;
      /* 背景先用 1 倍畫，再用 Scale2x 放大成兩倍細；招牌字和鳳梨雕像直接畫在兩倍圖上 */
      const bg = LOBBY.bg = PX.scale2x(LOBBY.paintBg()), bx = bg.getContext('2d'), P2 = v => v * 2;
      bx.imageSmoothingEnabled = false;
      bx.font = '24px ' + LOBBY.FONT; bx.textBaseline = 'top'; bx.fillStyle = '#f0b429'; bx.fillText('交易區', P2(304 + LOBBY.PADX), P2(13 + LOBBY.PADY));
      bx.drawImage(PX.pine, P2(250 - 11 + LOBBY.PADX), P2(84 - 40 + LOBBY.PADY), 44, 60);
      LOBBY.rainbow = PX.scale2x(LOBBY.paintRainbow());
      let p = 150; for (let i = 0; i < 44; i++) LOBBY.candles.push(p = LOBBY.nextCandle(p));
      const me = LOBBY.me = LOBBY.makeAvatar('me');
      me.x = me.tx = clamp(+PROF.x || 0, LOBBY.BOUND.x0, LOBBY.BOUND.x1); me.z = me.tz = clamp(+PROF.z || 3, LOBBY.BOUND.z0, LOBBY.BOUND.z1);
      cv.addEventListener('pointerdown', LOBBY.tap);
      LOBBY.ok = true;
    })().catch(err => { LOBBY.failed = true; throw err; });
    return LOBBY.loading;
  },

  /* ---------------- 背景（只畫一次） ---------------- */
  paintBg(){
    /* 四周多畫一圈（牆和地板延伸出去、壓暗），寬螢幕和直式手機才不會看到一片黑 */
    const PX0 = LOBBY.PADX, PY0 = LOBBY.PADY;
    const cv = document.createElement('canvas'); cv.width = LOBBY.W + PX0 * 2; cv.height = LOBBY.H + PY0 * 2;
    const x = cv.getContext('2d'), W = LOBBY.W, H = LOBBY.H;
    x.translate(PX0, PY0);
    let seed = 20261206; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
    /* 石牆 */
    R(-PX0, -PY0, W + PX0 * 2, 66 + PY0, '#2d271d');
    const bricks = ['#4a4134', '#443b2f', '#4f4538', '#463d31'];
    for (let r = -Math.ceil(PY0 / 8); r * 8 < 66; r++) for (let c = -Math.ceil(PX0 / 16) - 1; c * 16 < W + PX0; c++){
      const bx = c * 16 + (r % 2 ? 8 : 0), by = r * 8;
      R(bx + 1, by + 1, 15, 7, bricks[Math.floor(rnd() * bricks.length)]);
      R(bx + 1, by + 1, 15, 1, '#5a5043'); R(bx + 1, by + 7, 15, 1, '#3a3228');
    }
    R(-PX0, 64, W + PX0 * 2, 2, '#8a6a20'); R(-PX0, 66, W + PX0 * 2, 6, '#2a2216'); R(-PX0, 71, W + PX0 * 2, 1, '#1b1712');
    /* 木地板 */
    const planks = ['#6b4a2a', '#734f2d', '#65452a', '#6f4c2b'];
    for (let y = 72; y < H + PY0; y += 6){
      let px = -PX0 - Math.floor(rnd() * 30);
      while (px < W + PX0){
        const len = 22 + Math.floor(rnd() * 26), col = planks[Math.floor(rnd() * planks.length)];
        R(px, y, len, 6, col); R(px, y, len, 1, '#7d5834'); R(px, y + 5, len, 1, '#553a20'); R(px + len - 1, y, 1, 6, '#3e2a17');
        for (let k = 0; k < 2; k++){ const gx = px + 3 + Math.floor(rnd() * (len - 8)), gy = y + 2 + Math.floor(rnd() * 2); R(gx, gy, 2 + Math.floor(rnd() * 3), 1, '#5b3f23'); }
        px += len;
      }
    }
    /* 牆角陰影 */
    R(-PX0, 72, W + PX0 * 2, 2, 'rgba(0,0,0,.25)');
    /* 走不到的地方壓暗 */
    x.fillStyle = 'rgba(8,6,3,.62)';
    x.fillRect(-PX0, -PY0, W + PX0 * 2, PY0); x.fillRect(-PX0, H, W + PX0 * 2, PY0); x.fillRect(-PX0, 0, PX0, H); x.fillRect(W, 0, PX0, H);
    x.fillStyle = 'rgba(8,6,3,.35)'; x.fillRect(-PX0, -PY0, W + PX0 * 2, PY0 - 40); x.fillRect(-PX0, H + 40, W + PX0 * 2, PY0 - 40);
    /* 交易區地毯 */
    const tx0 = 256, ty0 = 86, tx1 = 394, ty1 = 150;
    R(tx0, ty0, tx1 - tx0, ty1 - ty0, '#39404f'); R(tx0 + 2, ty0 + 2, tx1 - tx0 - 4, ty1 - ty0 - 4, '#262b36');
    for (let y = ty0 + 4; y < ty1 - 4; y += 4) for (let xx = tx0 + 4 + (y % 8 ? 2 : 0); xx < tx1 - 4; xx += 4) R(xx, y, 1, 1, '#2e3442');
    /* 圓地毯（集合點） */
    const cx = LOBBY.wx(-2), cy = LOBBY.wy(2.2), rx = 50, ry = 22;
    for (let y = -ry; y <= ry; y++) for (let xx = -rx; xx <= rx; xx++){
      const d = (xx * xx) / (rx * rx) + (y * y) / (ry * ry); if (d > 1) continue;
      const col = d > .86 ? '#c9962a' : d > .76 ? '#5a1d18' : ((Math.abs(xx) >> 2) + (Math.abs(y) >> 1)) % 4 === 0 ? '#a8402f' : '#8a2c22';
      R(cx + xx, cy + y, 1, 1, col);
    }
    /* 大螢幕的框（內容每幀畫） */
    R(48, 3, 176, 48, '#1f1a12'); R(50, 5, 172, 44, '#3a3124'); R(52, 7, 168, 40, '#0b0a07');
    R(48, 52, 176, 13, '#1f1a12'); R(50, 53, 172, 11, '#0b0a07');
    /* 交易區招牌 */
    R(294, 8, 56, 22, '#1f1a12'); R(296, 10, 52, 18, '#0b0a07');
    /* 盆栽 */
    const plant = (px, py) => {
      R(px - 6, py - 8, 12, 8, '#8a4f2a'); R(px - 5, py - 8, 10, 2, '#a8653a'); R(px - 7, py - 9, 14, 2, '#6b3a1e');
      [[0, -16, 5], [-5, -13, 4], [5, -13, 4], [-2, -20, 3], [3, -19, 3], [0, -24, 2]].forEach(l => {
        for (let yy = -l[2]; yy <= l[2]; yy++) for (let xx = -l[2]; xx <= l[2]; xx++) if (xx * xx + yy * yy <= l[2] * l[2]) R(px + l[0] + xx, py + l[1] + yy, 1, 1, (xx + yy) % 3 ? '#3f9a5e' : '#2f7a4a');
      });
      R(px - 1, py - 15, 1, 1, '#7fd39a'); R(px + 4, py - 14, 1, 1, '#7fd39a');
    };
    plant(14, 84); plant(386, 84);
    /* 金鳳梨雕像 */
    const sx = 250, sy = 84;
    R(sx - 11, sy - 10, 22, 10, '#5b5246'); R(sx - 11, sy - 10, 22, 2, '#7a6f60'); R(sx - 12, sy - 1, 24, 2, '#3a3228');
    return cv;
  },
  /* 旺來之神頭上的彩虹光環 */
  paintRainbow(){
    const cv = document.createElement('canvas'); cv.width = 34; cv.height = 18; const x = cv.getContext('2d');
    const cols = ['#ec5148', '#f0b429', '#ffd978', '#4cc38a', '#5aa9e6', '#a77bf3'];
    for (let y = 0; y < 18; y++) for (let xx = 0; xx < 34; xx++){
      const d = Math.hypot(xx - 16.5, y - 17.5), b = Math.floor(d - 10);
      if (b >= 0 && b < cols.length){ x.fillStyle = cols[b]; x.fillRect(xx, y, 1, 1); }
    }
    return cv;
  },
  nextCandle(p){ const o = p; p = Math.max(12, Math.min(34, p + (Math.random() - .47) * 5)); return {o, c: p, h: Math.max(o, p) + Math.random() * 2, l: Math.min(o, p) - Math.random() * 2}; },

  /* ---------------- 角色 ---------------- */
  makeAvatar(key){
    const tags = document.getElementById('lobbyTags'), tag = document.createElement('div'), bub = document.createElement('div');
    tag.className = 'ltag' + (key === 'me' ? ' me' : ''); bub.className = 'lbub'; tag.dataset.key = key;
    tag.appendChild(document.createElement('b')); tag.appendChild(document.createElement('span'));
    tags.appendChild(tag); tags.appendChild(bub);
    if (key !== 'me') tag.addEventListener('click', () => LOBBY.card(key));
    let s = 0; for (let i = 0; i < key.length; i++) s = (s * 31 + key.charCodeAt(i)) >>> 0;
    const av = {key, tag, bub, x: 0, z: 0, tx: 0, tz: 0, h: 1, back: false, moving: false, run: false, walkT: 0,
                em: -1, emT0: 0, emUntil: 0, bubUntil: 0, st: 'l', es: -1, d: PX.dress(0, false), sig: '', seed: s % 5000, petX: null, petY: 0};
    return av;
  },
  dropAvatar(av){ av.tag.remove(); av.bub.remove(); },
  setLook(av, look){ if (av.sig === look.sig) return; av.sig = look.sig; av.d = PX.dress(look.stage, look.gold); },

  doEmote(av, id){
    const e = EMOTES[id]; if (!e || !av) return;
    const now = performance.now();
    av.em = id; av.emT0 = now; av.emUntil = now + e.ms;
    av.bub.textContent = e.say; av.bub.classList.add('on'); av.bubUntil = now + 2400;
  },
  emote(id){
    if (!LOBBY.me) return;
    LOBBY.me.tx = LOBBY.me.x; LOBBY.me.tz = LOBBY.me.z;
    LOBBY.doEmote(LOBBY.me, id); NET.emote = id; NET.es++;
    PROF.emotes = (PROF.emotes || 0) + 1; if (PROF.emotes >= 10) META.unlock('emote'); saveProf();
    try { SFX.beep(false); } catch (_) {}
  },

  /* 螢幕座標 → 世界像素 */
  toWorld(ev){
    const r = LOBBY.cv.getBoundingClientRect();
    return {x: LOBBY.camX + (ev.clientX - r.left) / r.width * LOBBY.fit.vw, y: LOBBY.camY + (ev.clientY - r.top) / r.height * LOBBY.fit.vh};
  },
  tap(ev){
    if (!LOBBY.running) return;
    const p = LOBBY.toWorld(ev);
    let hit = null, hy = -1;
    LOBBY.peers.forEach(av => {
      const ax = LOBBY.wx(av.x), ay = LOBBY.wy(av.z);
      if (p.x >= ax - 9 && p.x <= ax + 9 && p.y >= ay - 30 && p.y <= ay + 3 && ay > hy){ hit = av; hy = ay; }
    });
    if (hit){ LOBBY.card(hit.key); return; }
    const B = LOBBY.BOUND, m = LOBBY.me;
    m.tx = clamp((p.x - 200) / 16, B.x0, B.x1); m.tz = clamp((p.y - 160) / 12, B.z0, B.z1); m.em = -1;
    document.getElementById('peerCard').hidden = true;
  },

  cardKey: '',
  card(key){
    const p = NET.peers.get(key), el = document.getElementById('peerCard'); if (!p) return;
    LOBBY.cardKey = key;
    const L = lookOf(p.lv || 1, p.bank || 0), box = document.getElementById('pcAv');
    box.textContent = ''; box.appendChild(PX.portrait(p.lv || 1, p.bank || 0, 2));
    document.getElementById('pcName').textContent = p.n || '玩家';
    document.getElementById('pcInfo').textContent = 'Lv ' + (p.lv || 1) + '　' + L.title + '　身價 ' + money(p.bank || 0);
    const st = document.getElementById('pcState'), b = document.getElementById('pcWatch');
    st.textContent = p.st === 't' ? '正在打' + (p.m === 'i' ? '當沖場' : '波段場') + '，這場 ' + sgn(p.roi || 0) + '%' : p.st === 's' ? '正在看別人的盤' : '在大廳閒晃';
    b.hidden = p.st !== 't'; b.onclick = () => { el.hidden = true; WATCH.open(key); };
    el.hidden = false;
  },
  slotOf(key, taken){
    let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    for (let k = 0; k < LOBBY.DESKS.length; k++){ const s = (h + k) % LOBBY.DESKS.length; if (!taken[s]){ taken[s] = 1; return LOBBY.DESKS[s]; } }
    const d = LOBBY.DESKS[h % LOBBY.DESKS.length]; return [d[0] + ((h >> 3) % 5 - 2) * .3, d[1] + 1.1];
  },

  /* 連線資料更新後，把在場的人同步到畫面 */
  sync(){
    const lobbyEl = document.getElementById('lobby'); if (!lobbyEl || lobbyEl.hidden) return;
    LOBBY.hud();
    if (LOBBY.failed){ LOBBY.list(); return; }
    if (!LOBBY.ok) return;
    const taken = {}, keys = Array.from(NET.peers.keys()).slice(0, 30);
    LOBBY.peers.forEach((av, k) => { if (keys.indexOf(k) < 0){ LOBBY.dropAvatar(av); LOBBY.peers.delete(k); } });
    keys.forEach(k => {
      const p = NET.peers.get(k); let av = LOBBY.peers.get(k);
      if (!av){ av = LOBBY.makeAvatar(k); LOBBY.peers.set(k, av); av.x = av.tx = +p.x || 0; av.z = av.tz = +p.z || 0; av.es = p.es; }
      av.st = p.st; LOBBY.setLook(av, lookOf(p.lv || 1, p.bank || 0));
      if (p.st === 't'){ const d = LOBBY.slotOf(k, taken); av.tx = d[0]; av.tz = d[1]; }
      else { av.tx = clamp(+p.x || 0, LOBBY.BOUND.x0, LOBBY.BOUND.x1); av.tz = clamp(+p.z || 0, LOBBY.BOUND.z0, LOBBY.BOUND.z1); }
      if (Math.hypot(av.tx - av.x, av.tz - av.z) > 9){ av.x = av.tx; av.z = av.tz; }
      if (p.e != null && p.es !== av.es && av.es !== -1) LOBBY.doEmote(av, p.e);
      av.es = p.es;
      av.tag.firstChild.textContent = p.n || '玩家';
      av.tag.lastChild.textContent = p.st === 't' ? '交易中 ' + sgn(p.roi || 0, 1) + '%' : p.st === 's' ? '看盤中' : 'Lv ' + (p.lv || 1);
      av.tag.classList.toggle('trade', p.st === 't');
    });
    LOBBY.boardN = NET.online ? NET.count : 1;
    /* 打開的名片跟著更新（他可能剛開始交易） */
    const pc = document.getElementById('peerCard');
    if (!pc.hidden && LOBBY.cardKey){ if (NET.peers.has(LOBBY.cardKey)) LOBBY.card(LOBBY.cardKey); else pc.hidden = true; }
  },
  hud(){
    const p = LV.prog(PROF.xp), L = lookOf(p.lv, PROF.bank);
    document.getElementById('lhName').textContent = store.get('nick', '') || '無名氏';
    document.getElementById('lhLv').textContent = 'Lv ' + p.lv + '　' + L.title;
    document.getElementById('lhBar').style.width = (p.cur / p.span * 100).toFixed(1) + '%';
    document.getElementById('lhBank').textContent = money(PROF.bank);
    document.getElementById('lhOnline').textContent = NET.online ? '線上 ' + NET.count + ' 人' : NET.tried ? '沒連上，只看得到自己' : '連線中…';
    if (LOBBY.me){
      LOBBY.setLook(LOBBY.me, L);
      LOBBY.me.tag.firstChild.textContent = store.get('nick', '') || '無名氏'; LOBBY.me.tag.lastChild.textContent = 'Lv ' + p.lv + '（你）';
    }
  },
  /* 畫不出大廳的裝置：退回名單 */
  list(){
    const el = document.getElementById('lobbyList'); el.hidden = false; el.textContent = '';
    const head = document.createElement('p'); head.textContent = '這台裝置畫不出大廳，改用名單顯示。'; el.appendChild(head);
    if (!NET.peers.size){ const e = document.createElement('p'); e.textContent = '現在大廳沒有其他人。'; el.appendChild(e); }
    NET.peers.forEach((p, k) => {
      const row = document.createElement('button'); row.type = 'button';
      row.textContent = (p.n || '玩家') + '　Lv ' + (p.lv || 1) + '　' + (p.st === 't' ? '交易中 ' + sgn(p.roi || 0, 1) + '%（點我看盤）' : p.st === 's' ? '看盤中' : '在大廳');
      row.onclick = () => LOBBY.card(k); el.appendChild(row);
    });
  },

  /* ---------------- 每一幀 ---------------- */
  pose(av, now){
    const p = {}; let dy = 0, rot = 0, flip = av.h < 0;
    if (av.em >= 0 && now < av.emUntil){
      const t = now - av.emT0, ph = Math.floor(t / 200) % 2;
      switch (EMOTES[av.em].id){
        case 'wave':  p.arm = ph ? 'wave1' : 'wave0'; p.face = 'happy'; break;
        case 'thumb': p.arm = 'thumb'; p.face = 'happy'; break;
        case 'dance': p.arm = ph ? 'dance1' : 'dance0'; p.f = ph ? 1 : 3; flip = Math.floor(t / 400) % 2 === 1; dy = -(Math.floor(t / 100) % 2); p.face = 'happy'; break;
        case 'jump':  p.arm = 'up'; p.face = 'happy'; dy = -Math.round(Math.abs(Math.sin(t / 575 * Math.PI)) * 14); break;
        case 'yes':   p.hy = Math.floor(t / 180) % 2; p.face = 'happy'; break;
        case 'no':    p.hx = Math.floor(t / 150) % 2 ? 1 : -1; break;
        case 'punch': p.arm = Math.floor(t / 280) % 2 ? 'n' : 'punch'; p.face = 'angry'; break;
        case 'down':  p.face = t < 320 ? 'sad' : 'x'; rot = t < 320 ? 0 : 1; break;
      }
    } else if (av.moving){
      p.f = Math.floor(av.walkT * (av.run ? 14 : 9)) % 4; dy = p.f % 2 ? -1 : 0; p.back = av.back;
    } else {
      p.back = av.st === 't';
      if ((now + av.seed * 7) % 3400 < 130) p.face = 'blink';
    }
    if (av.d.wings) p.wing = Math.floor((now + av.seed) / (av.moving ? 140 : 420)) % 2;
    return {p, dy, rot, flip};
  },
  drawAvatar(av, now){
    const X = LOBBY.x, d = av.d, fx = LOBBY.wx(av.x), fy = LOBBY.wy(av.z);
    const h2 = v => Math.round(v * 2) / 2, px = h2(fx - LOBBY.camX), py = h2(fy - LOBBY.camY);
    const {p, dy, rot, flip} = LOBBY.pose(av, now), spr = PX.avatar(d, p);
    /* 影子 */
    X.fillStyle = 'rgba(0,0,0,.32)'; X.fillRect(px - 5, py - 1, 10, 3); X.fillRect(px - 7, py, 14, 1);
    /* 彩虹光環、金幣（後半圈）畫在角色後面 */
    if (d.rainbow && !rot){ X.globalAlpha = .75 + .25 * Math.sin(now / 300); X.drawImage(LOBBY.rainbow, px - 17, py - 40 + dy, 34, 18); X.globalAlpha = 1; }
    const coins = [];
    if (d.coins){ for (let i = 0; i < d.coins; i++){ const a = now / 650 + i * Math.PI * 2 / d.coins; coins.push({a, x: px + Math.cos(a) * 14, y: py - 13 + Math.sin(a) * 4, fr: Math.floor(now / 90 + i * 2) % 8}); } }
    const coin = c => { const F = PX.coin, idx = [0, 1, 2, 3, 4, 3, 2, 1][c.fr]; X.drawImage(F[idx], h2(c.x - 4.5), h2(c.y - 4.5), 9, 9); };
    coins.filter(c => Math.sin(c.a) < 0).forEach(coin);
    if (rot){
      X.save(); X.translate(px + 10, py - 3); X.rotate(flip ? Math.PI / 2 : -Math.PI / 2); X.drawImage(spr, -20, -37, 40, 40); X.restore();
    } else if (flip){
      X.save(); X.translate(px, 0); X.scale(-1, 1); X.drawImage(spr, -20, py - 37 + dy, 40, 40); X.restore();
    } else X.drawImage(spr, px - 20, py - 37 + dy, 40, 40);
    coins.filter(c => Math.sin(c.a) >= 0).forEach(coin);
    /* 身邊的星光 */
    for (let i = 0; i < d.stars; i++){
      const a = now / 900 + i * Math.PI * 2 / d.stars, tw = (Math.floor(now / 160) + i) % 6;
      if (tw === 5) continue;
      X.drawImage(PX.star[tw % 3 === 0 ? 1 : 0], h2(px + Math.cos(a) * 15 - 3.5), h2(py - 20 + Math.sin(a * 1.3) * 9 - 3.5 + dy), 7, 7);
    }
    /* 鳳梨小跟班 */
    if (d.pet){
      const tx = fx - av.h * 14, ty = fy - 2;
      if (av.petX == null){ av.petX = tx; av.petY = ty; }
      av.petX += (tx - av.petX) * .08; av.petY += (ty - av.petY) * .08;
      const bx = h2(av.petX - LOBBY.camX), by = h2(av.petY - LOBBY.camY - 6 + Math.sin(now / 260 + av.seed) * 2);
      X.fillStyle = 'rgba(0,0,0,.25)'; X.fillRect(h2(av.petX - LOBBY.camX) - 4, h2(av.petY - LOBBY.camY), 8, 2);
      X.drawImage(PX.pineFace, bx - 5.5, by - 15, 11, 15);
    }
    const top = {none: 14, cap: 12, headset: 5, tophat: 6, crown: 8, bigcrown: 1}[d.hat] || 10;
    return {sx: px, sy: py - 37 + dy + top - (d.rainbow ? 4 : 0)};
  },
  drawDesk(i, d, now){
    const X = LOBBY.x, cx = Math.round(LOBBY.wx(d[0]) - LOBBY.camX), fy = Math.round(LOBBY.wy(d[1] - 1.05) - LOBBY.camY) + 4;
    const R = (a, b, w, h, c) => { X.fillStyle = c; X.fillRect(a, b, w, h); };
    R(cx - 15, fy - 9, 30, 1, '#1b1712'); R(cx - 15, fy - 8, 30, 5, '#8a5a32'); R(cx - 15, fy - 8, 30, 1, '#a8723f');
    R(cx - 15, fy - 3, 30, 7, '#5e3d22'); R(cx - 15, fy + 3, 30, 1, '#3e2a17'); R(cx - 16, fy - 9, 1, 13, '#1b1712'); R(cx + 15, fy - 9, 1, 13, '#1b1712');
    R(cx - 13, fy + 4, 2, 3, '#3e2a17'); R(cx + 11, fy + 4, 2, 3, '#3e2a17');
    R(cx - 2, fy - 10, 4, 2, '#2b2f36');
    R(cx - 9, fy - 23, 18, 13, '#1b1712'); R(cx - 8, fy - 22, 16, 11, '#2b3240'); R(cx - 7, fy - 21, 14, 9, '#0d1a24');
    for (let k = 0; k < 4; k++){
      const v = Math.sin(now / 700 + i * 1.7 + k * 1.3), up = Math.sin(now / 500 + i + k * 2.1) > 0, h = 2 + Math.round((v + 1) * 2);
      R(cx - 6 + k * 3, fy - 13 - h, 2, h, up ? '#ec5148' : '#2aa66d');
    }
    return fy;
  },
  drawScreen(now){
    const X = LOBBY.x, ox = -LOBBY.camX, oy = -LOBBY.camY;
    if (now - LOBBY.candleT > 450){ LOBBY.candleT = now; LOBBY.candles.shift(); LOBBY.candles.push(LOBBY.nextCandle(LOBBY.candles[LOBBY.candles.length - 1].c)); }
    X.save(); X.beginPath(); X.rect(52 + ox, 7 + oy, 168, 40); X.clip();
    X.globalAlpha = .45;
    LOBBY.candles.forEach((c, i) => {
      const x0 = 54 + i * 4 + ox, up = c.c >= c.o, col = up ? '#ec5148' : '#2aa66d';
      X.fillStyle = col; X.fillRect(x0 + 1, Math.round(46 - c.h) + oy, 1, Math.max(1, Math.round(c.h - c.l)));
      X.fillRect(x0, Math.round(46 - Math.max(c.o, c.c)) + oy, 3, Math.max(1, Math.round(Math.abs(c.c - c.o))));
    });
    X.globalAlpha = 1;
    X.font = '24px ' + LOBBY.FONT; X.textBaseline = 'top';
    X.fillStyle = '#1b1712'; X.fillText('旺來交易所', 77 + ox, 11 + oy);
    X.fillStyle = '#f4ecd9'; X.fillText('旺來交易所', 76 + ox, 10 + oy);
    X.font = '12px ' + LOBBY.FONT; X.fillStyle = '#f0b429'; X.fillText('線上 ' + LOBBY.boardN + ' 人', 78 + ox, 34 + oy);
    X.restore();
    /* 跑馬燈 */
    X.save(); X.beginPath(); X.rect(50 + ox, 53 + oy, 172, 11); X.clip();
    const msg = '旺來交易所　遮住股名看K線　一千萬起跑　資金帶著走　滾到十億換金裝　', w = 12 * msg.length, s = Math.floor(now / 45) % w;
    X.fillStyle = '#ffd978'; X.font = '12px ' + LOBBY.FONT; X.textBaseline = 'top';
    X.fillText(msg + msg, 50 - s + ox, 52 + oy);
    X.restore();
    /* 招牌的 LIVE 燈 */
    if (Math.floor(now / 600) % 2){ X.fillStyle = '#ec5148'; X.fillRect(342 + ox, 12 + oy, 3, 3); }
  },
  /* 依螢幕大小算放大倍數、可視範圍 */
  layout(){
    const cv = LOBBY.cv, r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!r.width || !r.height) return false;
    const top = (document.querySelector('.lh') || {}).offsetHeight || 60, bot = (document.querySelector('.lf') || {}).offsetHeight || 140;
    const dw = r.width * dpr, dh = r.height * dpr, avail = Math.max(200, (r.height - top - bot) * dpr);
    /* z：一格世界像素要佔幾個裝置像素。畫布本身是世界的兩倍細，所以一格畫布像素佔 k＝z/2 個裝置像素 */
    const z = Math.min(avail / 200, dw / 220), k = Math.max(1, Math.round(z / 2));
    const cw = Math.ceil(dw / k), ch = Math.ceil(dh / k), vw = cw / 2, vh = ch / 2;
    if (cv.width !== cw || cv.height !== ch){ cv.width = cw; cv.height = ch; }
    LOBBY.fit = {k, vw, vh, topW: top * dpr / k / 2, botW: bot * dpr / k / 2, css: r.width / vw, r};
    return true;
  },
  frame(now){
    if (!LOBBY.running) return;
    LOBBY.raf = requestAnimationFrame(LOBBY.frame);
    if (!LOBBY.layout()) return;
    const X = LOBBY.x, F = LOBBY.fit, dt = Math.min(.05, (now - (LOBBY.last || now)) / 1000); LOBBY.last = now;
    X.setTransform(2, 0, 0, 2, 0, 0); X.imageSmoothingEnabled = false;
    const all = [LOBBY.me].concat(Array.from(LOBBY.peers.values()));
    all.forEach(av => {
      const dx = av.tx - av.x, dz = av.tz - av.z, dist = Math.hypot(dx, dz);
      if (dist > .06){
        const sp = dist > 5 ? 6.5 : 3.4, st = Math.min(dist, sp * dt);
        av.x += dx / dist * st; av.z += dz / dist * st; av.walkT += dt; av.moving = true; av.run = dist > 5;
        if (Math.abs(dx) > .05) av.h = dx > 0 ? 1 : -1;
        av.back = dz < -Math.abs(dx) * .7;
        av.em = -1;
      } else av.moving = false;
      if (av.bubUntil && now > av.bubUntil){ av.bub.classList.remove('on'); av.bubUntil = 0; }
    });
    /* 鏡頭：放得下就置中，放不下就跟著自己 */
    const me = LOBBY.me, band = F.vh - F.topW - F.botW, mid = F.topW + band / 2;
    let cx = F.vw >= LOBBY.W ? (LOBBY.W - F.vw) / 2 : clamp(LOBBY.wx(me.x) - F.vw / 2, 0, LOBBY.W - F.vw);
    let cy = band >= LOBBY.H ? LOBBY.H / 2 - mid : clamp(LOBBY.wy(me.z) - 20 - mid, -F.topW, LOBBY.H + F.botW - F.vh);
    if (F.vw < LOBBY.W && Math.abs(cx - LOBBY.camX) < 120) cx = LOBBY.camX + (cx - LOBBY.camX) * Math.min(1, dt * 5);
    LOBBY.camX = cx; LOBBY.camY = cy;
    const ox = Math.round(cx), oy = Math.round(cy);
    X.fillStyle = '#0d0b07'; X.fillRect(0, 0, F.vw, F.vh);
    X.drawImage(LOBBY.bg, -ox - LOBBY.PADX, -oy - LOBBY.PADY, LOBBY.bg.width / 2, LOBBY.bg.height / 2);
    const cxr = LOBBY.camX; LOBBY.camX = ox; LOBBY.camY = oy;
    LOBBY.drawScreen(now);
    /* 桌子和角色照前後順序畫 */
    const items = LOBBY.DESKS.map((d, i) => ({y: LOBBY.wy(d[1] - 1.05) + 4, draw: () => LOBBY.drawDesk(i, d, now)}));
    all.forEach(av => items.push({y: LOBBY.wy(av.z), av}));
    items.sort((a, b) => a.y - b.y);
    items.forEach(it => {
      if (!it.av){ it.draw(); return; }
      const av = it.av, s = LOBBY.drawAvatar(av, now), css = F.css;
      const tx = (s.sx) * css, ty = (s.sy) * css, vis = s.sx > -40 && s.sx < F.vw + 40;
      av.tag.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) translate(-50%,-100%)'; av.tag.style.display = vis ? '' : 'none';
      av.bub.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + (ty - 28).toFixed(1) + 'px) translate(-50%,-100%)';
    });
    LOBBY.camX = cxr;
  },
  resume(){
    if (!LOBBY.ok || LOBBY.running) return;
    LOBBY.running = true; LOBBY.last = 0; LOBBY.hud(); LOBBY.sync(); LOBBY.raf = requestAnimationFrame(LOBBY.frame);
  },
  pause(){
    LOBBY.running = false; cancelAnimationFrame(LOBBY.raf);
    if (LOBBY.me){ PROF.x = Math.round(LOBBY.me.x * 10) / 10; PROF.z = Math.round(LOBBY.me.z * 10) / 10; saveProf(); }
  }
};
