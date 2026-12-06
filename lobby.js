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
  STATUE: 160, CLOCK: 400, SX: 144,
  W: 560, H: 264, PADX: 220, PADY: 160, cv: null, x: null, bg: null, rainbow: null, camX: 0, camY: 0, fit: null,
  me: null, peers: new Map(), boardN: 1, candles: [], candleT: 0,
  BOUND: {x0: -16.5, x1: 16.5, z0: -5.6, z1: 7.6},
  /* 左右兩間看盤室，各 3×3 個座位 */
  DESKS: [-14.5, -12, -9.5, 9.5, 12, 14.5].reduce((a, x) => a.concat([-4.6, -2.2, 0.2].map(z => [x, z])), []),
  /* 中間大螢幕下面是「神人區」：轉生過的人交易時坐這裡，前排 3 桌、後排 2 桌，仙氣飄飄 */
  GOD: [[-3.5, -4.6], [0, -4.6], [3.5, -4.6], [-1.75, -2.0], [1.75, -2.0]],
  GOD_ZONE: {x0: -5.6, x1: 5.6, z: -0.4},
  /* 豪華看盤區搬到圓地毯下面：身價百億以上的人坐這裡，一排 4 桌 */
  VIP: [[-5.25, 7.4], [-1.75, 7.4], [1.75, 7.4], [5.25, 7.4]],
  VIP_BANK: 10000000000,
  VIP_ZONE: {x0: -6.9, x1: 6.9, z: 4.9},
  /* 左牆小門＝旺來賭場、右牆鐵門＝地下錢莊（門口的位置） */
  DOORS: [[-16.25, -5.6], [16.25, -5.6]],
  /* 人多的時候兩間看盤室往下加排：滿 18 人加一排、滿 24 人再加一排（最多 30 個座位） */
  EXTRA: [2.6, 5.0].map(z => [-14.5, -12, -9.5, 9.5, 12, 14.5].map(x => [x, z])),
  rows: 0, rowsT: 0,
  desks(){ let a = LOBBY.DESKS; for (let r = 0; r < LOBBY.rows; r++) a = a.concat(LOBBY.EXTRA[r]); return a; },
  FONT: '"Cubic 11", "Microsoft JhengHei", sans-serif',
  wx: x => 280 + x * 16,
  wy: z => 160 + z * 12,

  load(){
    if (LOBBY.loading) return LOBBY.loading;
    LOBBY.loading = (async () => {
      const cv = document.getElementById('lobbyCv'), x = cv.getContext('2d');
      if (!x) throw new Error('這台裝置畫不出大廳');
      try { if (document.fonts && document.fonts.load) await Promise.race([document.fonts.load('12px "Cubic 11"'), new Promise(r => setTimeout(r, 1500))]); } catch (_) {}
      LOBBY.cv = cv; LOBBY.x = x;
      /* 背景先用 1 倍畫，再用 Scale2x 放大成兩倍細；招牌字和鳳梨雕像直接畫在兩倍圖上 */
      const bg = LOBBY.bg = LOBBY.paintBg(), bx = bg.getContext('2d'), P2 = v => v * 2;
      bx.setTransform(1, 0, 0, 1, 0, 0); bx.textBaseline = 'top';
      bx.font = '24px ' + LOBBY.FONT;
      [80, 480].forEach(c => { bx.fillStyle = '#000'; bx.fillText('看盤室', P2(c - 18 + LOBBY.PADX) + 2, P2(13.5 + LOBBY.PADY) + 2); bx.fillStyle = '#f0b429'; bx.fillText('看盤室', P2(c - 18 + LOBBY.PADX), P2(13.5 + LOBBY.PADY)); });
      bx.font = '12px ' + LOBBY.FONT; bx.fillStyle = '#ffd978'; bx.fillText('旺來', P2(LOBBY.STATUE - 6 + LOBBY.PADX), P2(71.5 + LOBBY.PADY));
      bx.fillStyle = '#5a7a6a'; bx.fillText('神人區', P2(271 + LOBBY.PADX) + 1, P2(139.5 + LOBBY.PADY) + 1);
      bx.fillStyle = '#fff8dc'; bx.fillText('神人區', P2(271 + LOBBY.PADX), P2(139.5 + LOBBY.PADY));
      bx.fillStyle = '#000'; bx.fillText('豪華看盤區', P2(265 + LOBBY.PADX) + 1, P2(204 + LOBBY.PADY) + 1);
      bx.fillStyle = '#ffd978'; bx.fillText('豪華看盤區', P2(265 + LOBBY.PADX), P2(204 + LOBBY.PADY));
      LOBBY.rainbow = PX.scale2x(LOBBY.paintRainbow());
      let p = 150; for (let i = 0; i < 68; i++) LOBBY.candles.push(p = LOBBY.nextCandle(p));
      const me = LOBBY.me = LOBBY.makeAvatar('me');
      me.x = me.tx = clamp(+PROF.x || 0, LOBBY.BOUND.x0, LOBBY.BOUND.x1); me.z = me.tz = clamp(+PROF.z || 3, LOBBY.BOUND.z0, LOBBY.BOUND.z1);
      me.z = me.tz = LOBBY.gate(me.x, me.z); me.door = '';
      cv.addEventListener('pointerdown', LOBBY.tap);
      LOBBY.ok = true;
    })().catch(err => { LOBBY.failed = true; throw err; });
    return LOBBY.loading;
  },

  /* ---------------- 背景（只畫一次，兩倍細：座標用世界像素，0.5 是最小一格） ---------------- */
  paintBg(){
    const PX0 = LOBBY.PADX, PY0 = LOBBY.PADY, W = LOBBY.W, H = LOBBY.H, T = PX.tone;
    const cv = document.createElement('canvas'); cv.width = (W + PX0 * 2) * 2; cv.height = (H + PY0 * 2) * 2;
    const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
    x.setTransform(2, 0, 0, 2, PX0 * 2, PY0 * 2);
    let seed = 20261206; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const h2 = v => Math.round(v * 2) / 2;
    const R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
    const disc = (cx, cy, rx, ry, c) => { x.fillStyle = c; for (let yy = -ry; yy <= ry; yy += .5){ const w = h2(rx * Math.sqrt(Math.max(0, 1 - yy * yy / (ry * ry)))); if (w > 0) x.fillRect(h2(cx - w), h2(cy + yy), w * 2, .5); } };
    const FW = W + PX0 * 2;

    /* 石牆：磚塊有亮邊、暗邊、斑點，少數有裂縫 */
    R(-PX0, -PY0, FW, 72 + PY0, '#29231a');
    const bricks = ['#4a4134', '#453c30', '#504639', '#473e32', '#4d4336'];
    for (let r = -Math.ceil(PY0 / 8); r * 8 < 56; r++) for (let c = -Math.ceil(PX0 / 16) - 1; c * 16 < W + PX0; c++){
      const bx = c * 16 + (r % 2 ? 8 : 0), by = r * 8, col = bricks[Math.floor(rnd() * bricks.length)];
      R(bx + .5, by + .5, 15, 7, col);
      R(bx + .5, by + .5, 15, .5, T(col, .16)); R(bx + .5, by + .5, .5, 7, T(col, .08));
      R(bx + .5, by + 7, 15, .5, T(col, -.25)); R(bx + 15, by + .5, .5, 7, T(col, -.16));
      for (let k = 0; k < 4; k++) R(bx + 1.5 + Math.floor(rnd() * 26) / 2, by + 1.5 + Math.floor(rnd() * 10) / 2, .5, .5, T(col, rnd() < .5 ? -.14 : .1));
      if (rnd() < .07){ let cx = bx + 3 + Math.floor(rnd() * 18) / 2, cy = by + 1; for (let k = 0; k < 9; k++){ R(cx, cy, .5, .5, T(col, -.32)); cx += rnd() < .5 ? -.5 : .5; cy += .5; } }
    }
    /* 護牆木板、金色飾條、踢腳板 */
    R(-PX0, 56, FW, 8, '#4a3220'); R(-PX0, 56, FW, .5, '#6b4a2e');
    for (let gx = -PX0; gx < W + PX0; gx += 20){ R(gx, 56.5, .5, 7, '#2e1f14'); R(gx + .5, 56.5, .5, 7, '#5e4029'); R(gx + 10, 59.5, .5, .5, '#2e1f14'); }
    R(-PX0, 63.5, FW, .5, '#8a6a20'); R(-PX0, 64, FW, .5, '#e0b04a'); R(-PX0, 64.5, FW, .5, '#8a6a20');
    R(-PX0, 65, FW, 7, '#2a2216'); R(-PX0, 65, FW, .5, '#3d3122'); R(-PX0, 71.5, FW, .5, '#120e08');

    /* 木地板：每塊有亮邊、暗縫、木紋、四顆釘子 */
    const planks = ['#6b4a2a', '#734f2d', '#66462a', '#70502e', '#694829'];
    for (let y = 72; y < H + PY0; y += 6){
      let px = -PX0 - Math.floor(rnd() * 30);
      while (px < W + PX0){
        const len = 24 + Math.floor(rnd() * 24), col = planks[Math.floor(rnd() * planks.length)];
        R(px, y, len, 6, col); R(px, y, len, .5, T(col, .17)); R(px, y + 5.5, len, .5, T(col, -.32));
        R(px + len - .5, y, .5, 6, '#3a2715'); R(px + len - 1, y + .5, .5, 5, T(col, -.12));
        for (let k = 0; k < 3; k++){
          const gx = px + 2 + Math.floor(rnd() * (len - 9) * 2) / 2, gy = y + 1.5 + Math.floor(rnd() * 6) / 2, gl = 3 + Math.floor(rnd() * 10) / 2;
          R(gx, gy, gl, .5, T(col, -.14)); if (rnd() < .5) R(gx + gl, gy + .5, 2, .5, T(col, -.14));
        }
        [[1, 1.5], [1, 4], [len - 2, 1.5], [len - 2, 4]].forEach(n => { R(px + n[0], y + n[1], .5, .5, '#2a1c10'); R(px + n[0] - .5, y + n[1] - .5, .5, .5, T(col, .2)); });
        px += len;
      }
    }
    R(-PX0, 72, FW, 1, 'rgba(0,0,0,.38)'); R(-PX0, 73, FW, 1, 'rgba(0,0,0,.2)'); R(-PX0, 74, FW, 1, 'rgba(0,0,0,.08)');

    /* 走不到的地方壓暗 */
    x.fillStyle = 'rgba(8,6,3,.62)';
    x.fillRect(-PX0, -PY0, FW, PY0); x.fillRect(-PX0, H, FW, PY0); x.fillRect(-PX0, 0, PX0, H); x.fillRect(W, 0, PX0, H);
    x.fillStyle = 'rgba(8,6,3,.35)'; x.fillRect(-PX0, -PY0, FW, PY0 - 40); x.fillRect(-PX0, H + 40, FW, PY0 - 40);

    /* 壁燈＋牆上的光暈 */
    const sconce = (cx, cy) => {
      disc(cx, cy + 2, 26, 20, 'rgba(255,196,110,.035)'); disc(cx, cy + 1, 17, 13, 'rgba(255,196,110,.05)'); disc(cx, cy, 9, 7, 'rgba(255,210,130,.08)');
      R(cx - 1.5, cy + 2, 3, 1, '#8a6a20'); R(cx - .5, cy + 3, 1, 3.5, '#5a4520'); R(cx - 2, cy + 6.5, 4, 1, '#c9962a'); R(cx - 2, cy + 6.5, 4, .5, '#ffd978');
      for (let k = 0; k < 6; k++){ const w = 2 + k * .5; R(cx - w, cy - 4 + k, w * 2, 1, k < 2 ? '#fff1b8' : '#f4d27a'); R(cx + w - .5, cy - 4 + k, .5, 1, '#d9a93a'); }
      R(cx - 4.5, cy + 2, 9, .5, '#c9962a'); R(cx - 1, cy + 2.5, 2, 1, '#fff8dc');
    };
    sconce(24, 18); sconce(536, 18);

    /* 大螢幕外框（畫面內容每幀畫） */
    x.save(); x.translate(LOBBY.SX, 0);
    R(46.5, 1.5, 179, 51, '#100c07'); R(47.5, 2.5, 177, 49, '#3a3124'); R(47.5, 2.5, 177, .5, '#6a5a42'); R(47.5, 2.5, .5, 49, '#55482f');
    R(47.5, 51, 177, .5, '#1f1810'); R(224, 2.5, .5, 49, '#1f1810');
    R(50.5, 5.5, 171, 43, '#100c07'); R(51.5, 6.5, 169, 41, '#06070a');
    [[49, 4], [222.5, 4], [49, 49], [222.5, 49]].forEach(s => { R(s[0], s[1], 1, 1, '#8a7a5a'); R(s[0], s[1], .5, .5, '#c9b88f'); });
    R(46.5, 52, 179, 12.5, '#100c07'); R(47.5, 52.5, 177, 11.5, '#2a2218'); R(49.5, 53, 173, 10.5, '#0b0906');
    x.restore();

    /* 交易區招牌：鐵鍊吊著的木板（字在 load 裡用兩倍細畫） */
    [-242, 158].forEach(dx => { x.save(); x.translate(dx, 0);
    for (let y = 0; y < 9; y += 1.5){ R(299.5, y, 1, 1, '#7a7468'); R(343.5, y, 1, 1, '#7a7468'); R(299.5, y, .5, .5, '#a8a294'); R(343.5, y, .5, .5, '#a8a294'); }
    R(292.5, 8.5, 59, 22, '#100c07'); R(293.5, 9.5, 57, 20, '#6b4527'); R(293.5, 9.5, 57, .5, '#8a5f38'); R(295.5, 11.5, 53, 16, '#2a1c10'); R(296, 12, 52, 15, '#140f09');
    [[294.5, 10.5], [349, 10.5], [294.5, 28], [349, 28]].forEach(s => R(s[0], s[1], 1, 1, '#c9962a'));
    x.restore(); });

    /* 時鐘（指針每幀畫） */
    const CK = LOBBY.CLOCK;
    disc(CK, 18, 10.5, 10.5, '#100c07'); disc(CK, 18, 9.5, 9.5, '#c9962a'); disc(CK, 18, 8.5, 8.5, '#5a4520'); disc(CK, 18, 8, 8, '#f4ecd9');
    for (let k = 0; k < 12; k++){ const a = k / 12 * Math.PI * 2, rr = k % 3 ? 6.5 : 6; R(h2(CK + Math.sin(a) * rr) - .25, h2(18 - Math.cos(a) * rr) - .25, k % 3 ? .5 : 1, k % 3 ? .5 : 1, '#3a3124'); }

    /* 交易區地毯：深藍底、金邊、斜格紋 */
    [[20, 148], [412, 540]].forEach(cp => {
    const tx0 = cp[0], ty0 = 86, tx1 = cp[1], ty1 = 178;
    R(tx0 - .5, ty0 - .5, tx1 - tx0 + 1, ty1 - ty0 + 1, '#12141b'); R(tx0, ty0, tx1 - tx0, ty1 - ty0, '#c9962a'); R(tx0 + .5, ty0 + .5, tx1 - tx0 - 1, ty1 - ty0 - 1, '#7a5a18');
    R(tx0 + 1, ty0 + 1, tx1 - tx0 - 2, ty1 - ty0 - 2, '#2a3040'); R(tx0 + 2, ty0 + 2, tx1 - tx0 - 4, ty1 - ty0 - 4, '#242937');
    for (let yy = ty0 + 2.5; yy < ty1 - 2.5; yy += .5) for (let xx = tx0 + 2.5; xx < tx1 - 2.5; xx += .5){
      const a = Math.round((xx + yy) * 2) % 14, b = Math.round((xx - yy) * 2 + 1400) % 14;
      if (a === 0 || b === 0) R(xx, yy, .5, .5, '#2f3548'); else if (a === 7 && b === 7) R(xx, yy, .5, .5, '#4a5470');
    }
    R(tx0 + 2, ty1 - 3, tx1 - tx0 - 4, 1, 'rgba(0,0,0,.25)');
    });
    /* 神人區：白玉地板、金色紋路、四角白玉金頂柱（雲霧和光點每幀畫） */
    {
      const ax0 = 196, ay0 = 78, ax1 = 364, ay1 = 150;
      R(ax0 - 1, ay0 - 1, ax1 - ax0 + 2, ay1 - ay0 + 2, '#3a3020'); R(ax0 - .5, ay0 - .5, ax1 - ax0 + 1, ay1 - ay0 + 1, '#ffd978');
      R(ax0 + .5, ay0 + .5, ax1 - ax0 - 1, ay1 - ay0 - 1, '#c9962a'); R(ax0 + 1.5, ay0 + 1.5, ax1 - ax0 - 3, ay1 - ay0 - 3, '#eef6f2');
      for (let ty = ay0 + 1.5; ty < ay1 - 1.5; ty += 12) for (let tx = ax0 + 1.5; tx < ax1 - 1.5; tx += 12){
        const w = Math.min(12, ax1 - 1.5 - tx), h = Math.min(12, ay1 - 1.5 - ty), col = ((tx - ax0) / 12 + (ty - ay0) / 12) % 2 < 1 ? '#f4faf7' : '#e4efea';
        R(tx, ty, w, h, col); R(tx, ty, w, .5, '#d2e2da'); R(tx, ty, .5, h, '#d2e2da');
        if (rnd() < .35){ let vx = tx + 2 + Math.floor(rnd() * 8), vy = ty + 1; for (let k = 0; k < 7 && vy < ty + h - 1; k++){ R(vx, vy, .5, .5, '#e0c272'); vx += rnd() < .5 ? .5 : -.5; vy += .5; } }
      }
      /* 中間金色八卦圈 */
      const cxg = 280, cyg = 112;
      disc(cxg, cyg, 30, 13, '#ffd978'); disc(cxg, cyg, 29, 12.5, '#f4faf7'); disc(cxg, cyg, 26, 11, '#e0c272'); disc(cxg, cyg, 25, 10.5, '#eef6f2');
      for (let k = 0; k < 8; k++){ const a = k / 8 * Math.PI * 2; R(h2(cxg + Math.cos(a) * 20) - 1, h2(cyg + Math.sin(a) * 8.5) - .5, 2, 1, '#c9962a'); }
      disc(cxg, cyg, 5, 2.5, '#c9962a'); disc(cxg, cyg, 4, 2, '#fff1b8');
      /* 白玉柱 */
      const pillar = (px, py, hgt) => {
        R(px - 4, py - 1, 8, 2, 'rgba(0,0,0,.25)'); R(px - 3.5, py - 2.5, 7, 2, '#c9962a'); R(px - 3.5, py - 2.5, 7, .5, '#ffd978');
        R(px - 2.5, py - hgt, 5, hgt - 2.5, '#f4faf7'); R(px - 2.5, py - hgt, 1, hgt - 2.5, '#ffffff'); R(px + 1.5, py - hgt, 1, hgt - 2.5, '#c9d9d1');
        R(px - .5, py - hgt, .5, hgt - 2.5, '#dde9e3'); R(px - 4, py - hgt - 2, 8, 2.5, '#c9962a'); R(px - 4, py - hgt - 2, 8, .5, '#fff1b8'); R(px - 1, py - hgt - 4, 2, 2, '#ffd978');
      };
      pillar(199, 150, 24); pillar(361, 150, 24); pillar(199, 104, 18); pillar(361, 104, 18);
      /* 牌子（字在 load 裡畫）：白玉底金框，兩邊雲紋 */
      R(263.5, 137.5, 33, 10, '#8a6a20'); R(264, 138, 32, 9, '#ffd978'); R(265, 139, 30, 7, '#5a7a6a'); R(265, 139, 30, .5, '#7fa08f');
      [[259, 140], [298, 140]].forEach(c => { disc(c[0] + 1.5, c[1] + 2.5, 3, 2, '#ffffff'); disc(c[0] + 1.5, c[1] + 2.5, 2, 1.2, '#e4efea'); });
    }
    /* 圓地毯（集合點）：流蘇、雙層金邊、菱格、中間鳳梨徽章 */
    const cx = LOBBY.wx(0), cy = LOBBY.wy(2.6), rx = 52, ry = 23;
    for (let k = -7; k <= 7; k++){ const yy = cy + k * 1.5, w = rx * Math.sqrt(Math.max(0, 1 - (k * 1.5) * (k * 1.5) / (ry * ry))); R(h2(cx - w - 2), yy, 2, .5, '#e8d6a8'); R(h2(cx + w), yy, 2, .5, '#e8d6a8'); }
    disc(cx, cy + 1.5, rx, ry, 'rgba(0,0,0,.22)');
    for (let yy = -ry; yy <= ry; yy += .5) for (let xx = -rx; xx <= rx; xx += .5){
      const d = (xx * xx) / (rx * rx) + (yy * yy) / (ry * ry); if (d > 1) continue;
      let col;
      if (d > .91) col = (Math.round(Math.atan2(yy / ry, xx / rx) * 30) % 3 === 0) ? '#8a5a12' : '#d4a238';
      else if (d > .86) col = '#5a1d18';
      else if (d > .83) col = '#e0b04a';
      else if (d > .8) col = '#5a1d18';
      else if (d < .09) col = '#5a1d18';
      else if (d < .115) col = '#e0b04a';
      else {
        const m = (Math.abs(Math.round(xx * 2)) + Math.abs(Math.round(yy * 4))) % 16;
        col = m === 0 ? '#c9962a' : m < 2 ? '#b5513c' : (m === 8 ? '#6a2219' : '#8a2c22');
      }
      R(cx + xx, cy + yy, .5, .5, col);
    }
    x.drawImage(PX.pineArt(14, 20, false), cx - 4, cy - 5.5, 8, 11);

    /* 豪華看盤區（圓地毯下面）：酒紅絨布地毯、金邊、紅龍柱圍上緣 */
    {
      const ax0 = 172, ay0 = 218, ax1 = 388, ay1 = 263;
      R(ax0 - .5, ay0 - .5, ax1 - ax0 + 1, ay1 - ay0 + 1, '#120808'); R(ax0, ay0, ax1 - ax0, ay1 - ay0, '#ffd978'); R(ax0 + .5, ay0 + .5, ax1 - ax0 - 1, ay1 - ay0 - 1, '#a87a1e');
      R(ax0 + 1, ay0 + 1, ax1 - ax0 - 2, ay1 - ay0 - 2, '#3a0d12'); R(ax0 + 2, ay0 + 2, ax1 - ax0 - 4, ay1 - ay0 - 4, '#c9962a'); R(ax0 + 2.5, ay0 + 2.5, ax1 - ax0 - 5, ay1 - ay0 - 5, '#5c1219');
      for (let yy = ay0 + 3; yy < ay1 - 3; yy += .5) for (let xx = ax0 + 3; xx < ax1 - 3; xx += .5){
        const a = Math.round((xx + yy) * 2) % 16, b = Math.round((xx - yy) * 2 + 1600) % 16;
        if (a === 0 || b === 0) R(xx, yy, .5, .5, '#6e1a22'); else if (a === 8 && b === 8) R(xx, yy, .5, .5, '#d4a238');
      }
      const post = (px, py) => {
        R(px - 3, py - .5, 6, 1.5, 'rgba(0,0,0,.35)'); R(px - 2.5, py - 1.5, 5, 1.5, '#8a6a20'); R(px - 2.5, py - 1.5, 5, .5, '#ffd978');
        R(px - .5, py - 11, 1.5, 9.5, '#8a6a20'); R(px - .5, py - 11, .5, 9.5, '#ffd978'); R(px - 1.5, py - 13, 3, 2, '#c9962a'); R(px - 1, py - 13, 1, .5, '#fff1b8');
      };
      const rope = (x0, y0, x1, y1) => {
        const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) * 2));
        for (let k = 0; k <= n; k++){ const t = k / n, sag = Math.sin(t * Math.PI) * 2.5; const rx = h2(x0 + (x1 - x0) * t), ry = h2(y0 + (y1 - y0) * t + sag); R(rx, ry, .5, 1, '#8a1626'); R(rx, ry, .5, .5, '#c23a48'); }
      };
      rope(174, 207, 226, 207); rope(226, 207, 262, 207); rope(298, 207, 334, 207); rope(334, 207, 386, 207);
      [174, 226, 334, 386].forEach(px => post(px, 218));
      R(279, 211, 2, 7, '#5a4520'); R(261.5, 202.5, 37, 10, '#100c07'); R(262, 203, 36, 9, '#c9962a'); R(262, 203, 36, .5, '#ffd978'); R(263, 204, 34, 7, '#1f1a12');
    }
    /* 盆栽：陶盆有亮邊、土、七片葉子（中間有葉脈） */
    const plant = (px, py) => {
      R(px - 7, py - .5, 14, 1.5, 'rgba(0,0,0,.3)');
      for (let yy = 0; yy < 10; yy += .5){ const w = h2(5.5 - yy * .12); R(px - w, py - 10 + yy, w * 2, .5, yy % 3 === 0 ? '#8a4f2a' : '#a35d33'); R(px - w, py - 10 + yy, .5, .5, '#c4743f'); R(px + w - .5, py - 10 + yy, .5, .5, '#6b3a1e'); }
      R(px - 7, py - 12, 14, 2, '#b8693a'); R(px - 7, py - 12, 14, .5, '#e09a62'); R(px - 7, py - 10.5, 14, .5, '#6b3a1e');
      R(px - 5.5, py - 12.5, 11, 1, '#3a2615'); R(px - 3, py - 12.5, 1, .5, '#5a4030');
      const leaf = (ang, len, wid, col) => {
        const a = ang * Math.PI / 180, bx = px, by = py - 12;
        for (let t = 0; t <= len; t += .5){
          const ww = wid * Math.sin(Math.PI * Math.min(1, t / len * 1.05)), lx = bx + Math.cos(a) * t, ly = by + Math.sin(a) * t + (t / len) * (t / len) * 3;
          for (let s = -ww; s <= ww; s += .5) R(h2(lx - Math.sin(a) * s), h2(ly + Math.cos(a) * s), .5, .5, s < 0 ? col : T(col, -.16));
          if (t > 1 && t < len - 1) R(h2(lx), h2(ly), .5, .5, T(col, .3));
        }
      };
      [[-150, 12, 2.6, '#2f7a4a'], [-30, 12, 2.6, '#2f7a4a'], [-125, 16, 3.2, '#3f9a5e'], [-55, 16, 3.2, '#3f9a5e'], [-105, 20, 3.4, '#4cb06c'], [-78, 19, 3.2, '#45a565'], [-92, 14, 2.6, '#5fc47e']].forEach(l => leaf(l[0], l[1], l[2], l[3]));
    };
    plant(186, 86); plant(374, 86);
    /* 左牆小門（賭場）：木門、金門把；右牆鐵門（地下錢莊）：鉚釘、鐵窗、生鏽 */
    R(7, 41, 26, 32, '#100c07'); R(8, 42, 24, 30, '#5e3d22');
    for (let k = 0; k < 4; k++){ R(9 + k * 6, 43, 5, 28, k % 2 ? '#6b4728' : '#734f2d'); R(9 + k * 6, 43, 5, .5, '#8a5f38'); }
    R(27, 57, 2, 2, '#ffd978'); R(27, 57, 1, 1, '#fff1b8'); R(8, 72, 24, 1, '#2a1c10');
    R(527, 41, 26, 32, '#050506'); R(528, 42, 24, 30, '#3a3a40'); R(528, 42, 24, .5, '#5a5a62');
    for (let ky = 45; ky < 71; ky += 6){ R(530, ky, 1, 1, '#7a7a82'); R(549, ky, 1, 1, '#7a7a82'); }
    R(534, 47, 12, 8, '#0b0b0d'); for (let k = 0; k < 4; k++) R(535 + k * 3, 47, 1, 8, '#6a6a70');
    R(533, 60, 4, 5, '#6a3a1a'); R(541, 63, 6, 3, '#5a2a14'); R(546, 57, 2, 2, '#9a9aa0'); R(528, 72, 24, 1, '#000');

    /* 金鳳梨雕像：兩層大理石底座、金色飾帶、黑底金框銘牌（字在 load 裡畫），鳳梨用 44×60 原尺寸畫 */
    const sc = LOBBY.STATUE;
    disc(sc, 84.5, 20, 2.5, 'rgba(0,0,0,.35)');
    const marble = (x0, y0, w, h, base) => {
      R(x0, y0, w, h, base); R(x0, y0, w, .5, T(base, .28)); R(x0, y0 + h - .5, w, .5, T(base, -.35)); R(x0, y0, .5, h, T(base, .15)); R(x0 + w - .5, y0, .5, h, T(base, -.25));
    };
    marble(sc - 18, 80, 36, 4.5, '#8f8576');
    marble(sc - 14, 67.5, 28, 12.5, '#a89d8b');
    for (let fx = sc - 11; fx <= sc + 10; fx += 3){ R(fx, 69, .5, 10, '#8a7f6e'); R(fx + .5, 69, .5, 10, '#c4b9a5'); }
    marble(sc - 16, 64.5, 32, 3, '#b8ad9a');
    R(sc - 14, 67.5, 28, .5, '#c9962a'); R(sc - 14, 68, 28, .5, '#ffd978'); R(sc - 14, 79, 28, .5, '#ffd978'); R(sc - 14, 79.5, 28, .5, '#c9962a');
    R(sc - 9, 70, 18, 8, '#100c07'); R(sc - 8.5, 70.5, 17, 7, '#c9962a'); R(sc - 8, 71, 16, 6, '#1f1a12'); R(sc - 8.5, 70.5, 17, .5, '#ffd978');
    disc(sc, 50, 16, 16, 'rgba(255,214,120,.05)'); disc(sc, 50, 11, 12, 'rgba(255,214,120,.06)');
    x.drawImage(PX.pineArt(44, 60, false), sc - 11.5, 33.5, 23, 31);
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
  setLook(av, look){ if (av.sig === look.sig) return; av.sig = look.sig; av.d = PX.dress(look.stage, look.gold, look.av, look.lb); },

  doEmote(av, id){
    const e = EMOTES[id]; if (!e || !av) return;
    const now = performance.now();
    av.em = id; av.emT0 = now; av.emUntil = now + e.ms;
    av.bub.textContent = e.say; av.bub.classList.add('on'); av.bubUntil = now + 2400;
    if (av !== LOBBY.me) try { SFX.emote(id, .35); } catch (_) {}
  },
  emote(id){
    if (!LOBBY.me) return;
    LOBBY.me.tx = LOBBY.me.x; LOBBY.me.tz = LOBBY.me.z;
    LOBBY.doEmote(LOBBY.me, id); NET.emote = id; NET.es++;
    PROF.emotes = (PROF.emotes || 0) + 1; if (PROF.emotes >= 10) META.unlock('emote'); saveProf();
    try { SFX.emote(id, 1); } catch (_) {}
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
    /* 點門：走過去，到了就進門 */
    const door = p.y >= 26 && p.y <= 100 ? (p.x >= 2 && p.x <= 38 ? 0 : p.x >= 522 && p.x <= 558 ? 1 : -1) : -1;
    if (door >= 0){ const d = LOBBY.DOORS[door]; m.tx = d[0]; m.tz = d[1]; m.door = door ? 'loan' : 'casino'; m.em = -1; document.getElementById('peerCard').hidden = true; return; }
    m.door = '';
    const want = clamp((p.y - 160) / 12, B.z0, B.z1);
    m.tx = clamp((p.x - 280) / 16, B.x0, B.x1); m.tz = LOBBY.gate(m.tx, want); m.em = -1;
    if (m.tz !== want) try { toast(m.tz < 0 ? '神人區：轉生過的人才進得去' : '豪華看盤區：身價百億才進得去'); } catch (_) {}
    document.getElementById('peerCard').hidden = true;
  },

  /* 身價不到百億（也沒用密碼全開）的人，目的地落在紅龍裡就停在紅龍外面 */
  canVip(){ return netBank() >= LOBBY.VIP_BANK || PROF.rb > 0 || !!PROF.vip; },
  canGod(){ return PROF.rb > 0 || !!PROF.vip; },
  /* 不夠格的人，目的地落在神人區或豪華區裡面，就停在邊上 */
  gate(x, z, okVip, okGod){
    if (okVip == null) okVip = LOBBY.canVip();
    if (okGod == null) okGod = LOBBY.canGod();
    const G = LOBBY.GOD_ZONE, V = LOBBY.VIP_ZONE;
    if (!okGod && x >= G.x0 && x <= G.x1 && z < G.z) return G.z;
    if (!okVip && x >= V.x0 && x <= V.x1 && z > V.z) return V.z;
    return z;
  },

  /* 名牌：轉過的人前面掛「二轉」色塊 */
  nameTag(av, name, rb){
    const b = av.tag.firstChild, key = name + '|' + rb; if (b._k === key) return; b._k = key; b.textContent = '';
    if (rb > 0){ const i = document.createElement('i'); i.textContent = rbName(rb); b.appendChild(i); }
    b.appendChild(document.createTextNode(name));
    const c = rbCol(rb); av.tag.classList.toggle('rb', rb > 0); av.tag.classList.toggle('rbx', c === 'rainbow');
    av.tag.style.setProperty('--rbc', c === 'rainbow' ? '#ffd978' : c || '');
  },
  /* 轉生之人上線：大字幕＋從天而降的光柱＋音效 */
  announce(av, name, rb, what, sub){
    const box = document.getElementById('lobby'); if (!box || box.hidden) return;
    const c = rb > 0 ? rbCol(rb) : '#ffd978', d = document.createElement('div'); d.className = 'rbann' + (c === 'rainbow' ? ' rainbow' : ''); d.style.setProperty('--rbc', c === 'rainbow' ? '#ffd978' : c);
    const b = document.createElement('b'); b.textContent = what ? name + '　' + what : rbName(rb) + '　' + name + '　降臨'; d.appendChild(b);
    const sp = document.createElement('span'); sp.textContent = sub || '轉生之人上線了'; d.appendChild(sp);
    const old = box.querySelectorAll('.rbann'); old.forEach((o, i) => { o.style.top = (18 + (old.length - i) * 12) + '%'; });
    box.appendChild(d); setTimeout(() => d.remove(), 4300);
    if (av){ av.beamT = performance.now(); av.beamC = c; }
    try { SFX.fanfare(); } catch (_) {}
  },

  cardKey: '',
  card(key){
    const p = NET.peers.get(key), el = document.getElementById('peerCard'); if (!p) return;
    LOBBY.cardKey = key;
    const L = lookOf(p.lv || 1, p.bank || 0, p.a, p.wr), box = document.getElementById('pcAv');
    box.textContent = ''; box.appendChild(PX.portrait(p.lv || 1, p.bank || 0, 2, {a: p.a, wr: p.wr}));
    document.getElementById('pcName').textContent = ((p.rb | 0) > 0 ? rbName(p.rb | 0) + '　' : '') + (p.n || '玩家');
    document.getElementById('pcInfo').textContent = 'Lv ' + (p.lv || 1) + '　' + L.title + '　身價 ' + money(p.bank || 0);
    const st = document.getElementById('pcState'), b = document.getElementById('pcWatch');
    st.textContent = p.st === 't' ? '正在打' + (p.m === 'i' ? '當沖場' : '波段場') + '，這場 ' + sgn(p.roi || 0) + '%' : p.st === 's' ? '正在看別人的盤' : '在大廳閒晃';
    b.hidden = p.st !== 't'; b.onclick = () => { el.hidden = true; WATCH.open(key); };
    el.hidden = false;
  },
  slotOf(key, taken, vip, god){
    let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    if (god) for (let k = 0; k < LOBBY.GOD.length; k++){ const s = 'g' + ((h + k) % LOBBY.GOD.length); if (!taken[s]){ taken[s] = 1; return LOBBY.GOD[+s.slice(1)]; } }
    if (vip || god) for (let k = 0; k < LOBBY.VIP.length; k++){ const s = 'v' + ((h + k) % LOBBY.VIP.length); if (!taken[s]){ taken[s] = 1; return LOBBY.VIP[+s.slice(1)]; } }
    for (let k = 0; k < LOBBY.DESKS.length; k++){ const s = (h + k) % LOBBY.DESKS.length; if (!taken[s]){ taken[s] = 1; return LOBBY.DESKS[s]; } }
    for (let r = 0; r < LOBBY.rows; r++) for (let k = 0; k < 6; k++){ const s = 'x' + r + '_' + ((h + k) % 6); if (!taken[s]){ taken[s] = 1; return LOBBY.EXTRA[r][(h + k) % 6]; } }
    const d = LOBBY.DESKS[h % LOBBY.DESKS.length]; return [d[0] + ((h >> 3) % 5 - 2) * .3, d[1] + 1.1];
  },

  /* 連線資料更新後，把在場的人同步到畫面 */
  sync(){
    const lobbyEl = document.getElementById('lobby'); if (!lobbyEl || lobbyEl.hidden) return;
    LOBBY.hud();
    if (LOBBY.failed){ LOBBY.list(); return; }
    if (!LOBBY.ok) return;
    const taken = {}, keys = Array.from(NET.peers.keys()).slice(0, 30);
    /* 一般看盤室要坐幾個人（百億的先坐豪華區） → 決定要不要加排 */
    let vipN = 0, godN = 0, norm = 0;
    keys.forEach(k => { const p = NET.peers.get(k); if (p.st !== 't') return; const g = (p.rb | 0) > 0, v = g || (+p.bank || 0) >= LOBBY.VIP_BANK;
      if (g && godN < LOBBY.GOD.length) godN++; else if (v && vipN < LOBBY.VIP.length) vipN++; else norm++; });
    const want = norm > 24 ? 2 : norm > 18 ? 1 : 0;
    if (want > LOBBY.rows){ LOBBY.rows = want; LOBBY.rowsT = performance.now(); try { toast('人太多了，看盤室加開一排座位'); } catch (_) {} }
    else if (want < LOBBY.rows) LOBBY.rows = want;
    LOBBY.peers.forEach((av, k) => { if (keys.indexOf(k) < 0){ LOBBY.dropAvatar(av); LOBBY.peers.delete(k); } });
    keys.forEach(k => {
      const p = NET.peers.get(k); let av = LOBBY.peers.get(k);
      if (!av){
        av = LOBBY.makeAvatar(k); LOBBY.peers.set(k, av); av.x = av.tx = +p.x || 0; av.z = av.tz = +p.z || 0; av.es = p.es;
        /* 轉生之人上線：剛進大廳時已經在場的不算，之後才進來的才廣播 */
        if ((p.rb | 0) > 0 && LOBBY.synced) LOBBY.announce(av, p.n || '玩家', p.rb | 0);
      }
      av.rb = Math.max(0, Math.min(99, p.rb | 0));
      av.st = p.st; av.lb = Math.max(0, Math.min(15, p.lb | 0)); LOBBY.setLook(av, lookOf(p.lv || 1, p.bank || 0, p.a, p.wr, av.lb));
      /* 拉霸中大獎：全大廳廣播 */
      if ((p.jp | 0) > (av.jp | 0) && av.jp != null && LOBBY.synced) LOBBY.announce(av, p.n || '玩家', 0, '拉霸中大獎！三個 7', '旺來賭場 ×30');
      av.jp = p.jp | 0;
      const god = av.rb > 0, vip = god || (+p.bank || 0) >= LOBBY.VIP_BANK;
      if (p.st === 't'){ const d = LOBBY.slotOf(k, taken, vip, god); av.tx = d[0]; av.tz = d[1]; }
      else if (p.st === 'c' || p.st === 'k'){ const d = LOBBY.DOORS[p.st === 'c' ? 0 : 1]; av.tx = d[0] + (d[0] < 0 ? .8 : -.8); av.tz = d[1] + .3; }
      else { av.tx = clamp(+p.x || 0, LOBBY.BOUND.x0, LOBBY.BOUND.x1); av.tz = LOBBY.gate(av.tx, clamp(+p.z || 0, LOBBY.BOUND.z0, LOBBY.BOUND.z1), vip, god); }
      if (Math.hypot(av.tx - av.x, av.tz - av.z) > 9){ av.x = av.tx; av.z = av.tz; }
      if (p.e != null && p.es !== av.es && av.es !== -1) LOBBY.doEmote(av, p.e);
      av.es = p.es;
      LOBBY.nameTag(av, p.n || '玩家', av.rb);
      av.tag.lastChild.textContent = p.st === 't' ? '交易中 ' + sgn(p.roi || 0, 1) + '%' : p.st === 's' ? '看盤中' : p.st === 'c' ? '在賭場' : p.st === 'k' ? '在地下錢莊' : 'Lv ' + (p.lv || 1);
      av.tag.classList.toggle('trade', p.st === 't');
    });
    LOBBY.boardN = NET.online ? NET.count : 1;
    if (NET.online) LOBBY.synced = true;
    /* 打開的名片跟著更新（他可能剛開始交易） */
    const pc = document.getElementById('peerCard');
    if (!pc.hidden && LOBBY.cardKey){ if (NET.peers.has(LOBBY.cardKey)) LOBBY.card(LOBBY.cardKey); else pc.hidden = true; }
  },
  hud(){
    const p = LV.prog(PROF.xp), L = lookOf(p.lv, netBank(), PROF.av, myWear(), myLb());
    document.getElementById('lhName').textContent = store.get('nick', '') || '無名氏';
    document.getElementById('lhLv').textContent = 'Lv ' + p.lv + '　' + L.title;
    document.getElementById('lhBar').style.width = (p.cur / p.span * 100).toFixed(1) + '%';
    document.getElementById('lhBank').textContent = money(PROF.bank) + (debt() > 0 ? '（欠 ' + money(debt()) + '）' : '');
    const nb = document.getElementById('lbNews'); if (nb) nb.hidden = !(typeof ADM !== 'undefined' && ADM.on());
    document.getElementById('lhOnline').textContent = NET.online ? '線上 ' + NET.count + ' 人' : NET.tried ? '沒連上，只看得到自己' : '連線中…';
    if (LOBBY.me){
      LOBBY.setLook(LOBBY.me, L);
      LOBBY.me.rb = PROF.rb | 0;
      LOBBY.nameTag(LOBBY.me, store.get('nick', '') || '無名氏', LOBBY.me.rb); LOBBY.me.tag.lastChild.textContent = 'Lv ' + p.lv + '（你）';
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
    /* 轉生之人：腳下轉動的魔法陣；剛上線那幾秒有一道從天而降的光柱 */
    if (av.rb > 0 && !rot){
      const c = rbCol(av.rb), RBC = PX.RB, n = 16, sp = now / 900;
      for (let k = 0; k < n; k++){
        const a = sp + k / n * Math.PI * 2, rx = 14, ry = 4.5, cx = h2(px + Math.cos(a) * rx), cy = h2(py + Math.sin(a) * ry);
        X.fillStyle = c === 'rainbow' ? RBC[k % 10] : c; X.globalAlpha = k % 2 ? .55 : .95; X.fillRect(cx - .5, cy - .5, k % 4 === 0 ? 1.5 : 1, 1);
      }
      X.globalAlpha = .3; X.fillStyle = c === 'rainbow' ? '#ffd978' : c; X.fillRect(px - 9, py - .5, 18, 1); X.globalAlpha = 1;
    }
    if (av.beamT && now - av.beamT < 3200 && !rot){
      const t = (now - av.beamT) / 3200, w = 14 * (1 - t) + 4, c = av.beamC === 'rainbow' ? '#fff1b8' : (av.beamC || '#ffd978');
      X.globalAlpha = .55 * (1 - t); X.fillStyle = c; X.fillRect(h2(px - w / 2), py - 400, w, 400);
      X.globalAlpha = .8 * (1 - t); X.fillStyle = '#ffffff'; X.fillRect(h2(px - w / 6), py - 400, Math.max(1, w / 3), 400);
      for (let k = 0; k < 10; k++){ const a = k / 10 * Math.PI * 2 + now / 300, r = 6 + t * 30; X.fillRect(h2(px + Math.cos(a) * r), h2(py - 10 + Math.sin(a) * r * .4), 1, 1); }
      X.globalAlpha = 1;
    }
    /* 千億：腳下金色光圈＋往上冒的金光柱 */
    if (d.aura && !rot){
      const pu = .5 + .5 * Math.sin(now / 420 + av.seed);
      X.fillStyle = 'rgba(255,217,120,' + (.10 + .08 * pu).toFixed(3) + ')'; X.fillRect(px - 8, py - 62, 16, 62); X.fillRect(px - 5, py - 70, 10, 70);
      X.fillStyle = 'rgba(255,241,184,' + (.10 + .1 * pu).toFixed(3) + ')'; X.fillRect(px - 2.5, py - 76, 5, 76);
      X.fillStyle = 'rgba(255,217,120,.45)'; X.fillRect(px - 11, py - 1.5, 22, 1); X.fillRect(px - 9, py - 2.5, 18, 1); X.fillRect(px - 11, py + 1, 22, 1);
      for (let i = 0; i < 6; i++){ const t = (now / 1500 + i / 6 + av.seed * .01) % 1, sx = h2(px + Math.sin(i * 2.4 + av.seed) * 8); X.globalAlpha = 1 - t; X.fillStyle = i % 2 ? '#fff1b8' : '#ffd978'; X.fillRect(sx, h2(py - 4 - t * 60), .5, 1); X.fillRect(sx - .5, h2(py - 3.5 - t * 60), 1.5, .5); }
      X.globalAlpha = 1;
    }
    /* 百億：腳下冰藍光圈 */
    if (d.gems && !d.aura && !rot){ X.fillStyle = 'rgba(127,224,255,' + (.3 + .15 * Math.sin(now / 380 + av.seed)).toFixed(3) + ')'; X.fillRect(px - 10, py - 1.5, 20, 1); X.fillRect(px - 10, py + 1, 20, 1); X.fillRect(px - 12, py - .5, 1, 1.5); X.fillRect(px + 11, py - .5, 1, 1.5); }
    /* 影子 */
    X.fillStyle = 'rgba(0,0,0,.32)'; X.fillRect(px - 5, py - 1, 10, 3); X.fillRect(px - 7, py, 14, 1);
    /* 彩虹光環、金幣（後半圈）畫在角色後面 */
    if (d.rainbow && !rot){ X.globalAlpha = .75 + .25 * Math.sin(now / 300); X.drawImage(LOBBY.rainbow, px - 17, py - 40 + dy, 34, 18); X.globalAlpha = 1; }
    const coins = [];
    if (d.coins){ for (let i = 0; i < d.coins; i++){ const a = now / 650 + i * Math.PI * 2 / d.coins; coins.push({a, x: px + Math.cos(a) * 14, y: py - 13 + Math.sin(a) * 4, fr: Math.floor(now / 90 + i * 2) % 8}); } }
    const coin = c => { const F = PX.coin, idx = [0, 1, 2, 3, 4, 3, 2, 1][c.fr]; X.drawImage(F[idx], h2(c.x - 4.5), h2(c.y - 4.5), 9, 9); };
    /* 繞身的鑽石（冰藍、粉紅、白、紫輪流），也分前後半圈 */
    const gems = [], GEM = ['#7fe0ff', '#ff8adf', '#e8f8ff', '#b99bff', '#7fffd0'];
    if (d.gems){ for (let i = 0; i < d.gems; i++){ const a = -now / 900 + i * Math.PI * 2 / d.gems + .4; gems.push({a, x: px + Math.cos(a) * 17, y: py - 22 + Math.sin(a) * 5 + Math.sin(now / 300 + i) * 1.5, c: GEM[i % GEM.length], tw: (Math.floor(now / 140) + i * 3) % 9 === 0}); } }
    const gem = g => {
      const gx = h2(g.x), gy = h2(g.y);
      X.fillStyle = '#1b1712'; X.fillRect(gx - 2, gy - 2, 4, 1); X.fillRect(gx - 2.5, gy - 1, 5, 1.5); X.fillRect(gx - 1.5, gy + .5, 3, 1); X.fillRect(gx - .5, gy + 1.5, 1, 1);
      X.fillStyle = g.c; X.fillRect(gx - 1.5, gy - 1.5, 3, .5); X.fillRect(gx - 2, gy - 1, 4, 1); X.fillRect(gx - 1, gy, 2, 1); X.fillRect(gx - .5, gy + 1, 1, .5);
      X.fillStyle = '#ffffff'; X.fillRect(gx - 1, gy - 1.5, .5, .5); X.fillRect(gx - 1.5, gy - 1, .5, .5);
      if (g.tw){ X.fillRect(gx - .25, gy - 5, .5, 2.5); X.fillRect(gx - 1.5, gy - 4, 3, .5); }
    };
    gems.filter(g => Math.sin(g.a) < 0).forEach(gem);
    coins.filter(c => Math.sin(c.a) < 0).forEach(coin);
    if (rot){
      X.save(); X.translate(px + 10, py - 3); X.rotate(flip ? Math.PI / 2 : -Math.PI / 2); X.drawImage(spr, -20, -37, 40, 40); X.restore();
    } else if (flip){
      X.save(); X.translate(px, 0); X.scale(-1, 1); X.drawImage(spr, -20, py - 37 + dy, 40, 40); X.restore();
    } else X.drawImage(spr, px - 20, py - 37 + dy, 40, 40);
    coins.filter(c => Math.sin(c.a) >= 0).forEach(coin);
    gems.filter(g => Math.sin(g.a) >= 0).forEach(gem);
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
      if (d.petGold){
        /* 千億的跟班戴小金冠、身上閃金光 */
        X.fillStyle = '#c98a12'; X.fillRect(bx - 3, by - 17, 6, 1.5); X.fillStyle = '#ffd978'; X.fillRect(bx - 3, by - 17.5, 6, .5); X.fillRect(bx - 3, by - 19, .5, 1.5); X.fillRect(bx - .25, by - 19.5, .5, 2); X.fillRect(bx + 2.5, by - 19, .5, 1.5);
        X.fillStyle = '#ec5148'; X.fillRect(bx - .25, by - 16.5, .5, .5);
        if (Math.floor(now / 200 + av.seed) % 5 === 0){ X.fillStyle = '#fff1b8'; X.fillRect(bx + 4, by - 12, .5, 2); X.fillRect(bx + 3.25, by - 11.25, 2, .5); }
      }
    }
    const top = {none: 14, cap: 12, headset: 5, tophat: 6, crown: 8, bigcrown: 1, diamond: 1, pinecrown: -2}[d.hat] || 10;
    return {sx: px, sy: py - 37 + dy + top - (d.rainbow ? 4 : 0)};
  },
  drawDesk(i, d, now){
    const X = LOBBY.x, cx = Math.round(LOBBY.wx(d[0]) - LOBBY.camX), fy = Math.round(LOBBY.wy(d[1] - 1.05) - LOBBY.camY) + 4;
    const R = (a, b, w, h, c) => { X.fillStyle = c; X.fillRect(a, b, w, h); };
    R(cx - 16, fy + 4, 32, 2, 'rgba(0,0,0,.3)');
    R(cx - 14.5, fy + 1, 2, 5, '#1b1712'); R(cx - 14, fy + 1, 1, 4.5, '#4a3220'); R(cx + 12.5, fy + 1, 2, 5, '#1b1712'); R(cx + 13, fy + 1, 1, 4.5, '#4a3220');
    R(cx - 15.5, fy - 3.5, 31, 6, '#1b1712'); R(cx - 15, fy - 3, 30, 5, '#5e3d22');
    [-14, 2].forEach(ox => { R(cx + ox, fy - 2.5, 12, 4, '#6b4728'); R(cx + ox, fy - 2.5, 12, .5, '#8a5f38'); R(cx + ox, fy + 1, 12, .5, '#4a3018'); R(cx + ox + 5.5, fy - 1, 1, 1, '#f0b429'); R(cx + ox + 5.5, fy - 1, .5, .5, '#fff1b8'); });
    R(cx - 16, fy - 9.5, 32, 6.5, '#1b1712'); R(cx - 15.5, fy - 9, 31, 5.5, '#8a5a32'); R(cx - 15.5, fy - 9, 31, .5, '#b07a45'); R(cx - 15.5, fy - 4, 31, .5, '#5e3d22');
    R(cx - 13, fy - 7.5, 6, .5, '#7d5230'); R(cx + 4, fy - 5.5, 7, .5, '#7d5230'); R(cx - 4, fy - 4.5, 4, .5, '#7d5230');
    R(cx - 6.5, fy - 7, 13, 3, '#1b1712'); R(cx - 6, fy - 6.5, 12, 2, '#3a3f48');
    for (let k = 0; k < 11; k++){ R(cx - 5.5 + k, fy - 6.5, .5, .5, '#9aa0a8'); R(cx - 5 + k, fy - 5.5, .5, .5, '#9aa0a8'); }
    R(cx + 8.5, fy - 9, 3.5, 4, '#1b1712'); R(cx + 9, fy - 8.5, 2.5, 3, '#f4ecd9'); R(cx + 11.5, fy - 8, 1, 2, '#1b1712'); R(cx + 11.5, fy - 7.5, .5, 1, '#f4ecd9');
    R(cx + 9, fy - 8.5, 2.5, .5, '#5a3a20'); R(cx + 9, fy - 7, 2.5, .5, '#ec5148');
    for (let k = 0; k < 3; k++){ const t = (now / 900 + k / 3 + i * .13) % 1; X.globalAlpha = .5 * (1 - t); R(cx + 9.5 + Math.round(Math.sin(t * 6 + k) * 1) / 2, Math.round((fy - 10 - t * 6) * 2) / 2, .5, .5, '#ffffff'); }
    X.globalAlpha = 1;
    R(cx - 1.5, fy - 11.5, 3, 3, '#1b1712'); R(cx - 1, fy - 11, 2, 2, '#4a505a'); R(cx - 3.5, fy - 9.5, 7, 1, '#1b1712'); R(cx - 3, fy - 9.5, 6, .5, '#5b616c');
    R(cx - 10.5, fy - 25, 21, 14.5, '#141009'); R(cx - 10, fy - 24.5, 20, 13.5, '#3a404c'); R(cx - 10, fy - 24.5, 20, .5, '#5a6272'); R(cx - 10, fy - 24.5, .5, 13.5, '#4a5262');
    R(cx - 9, fy - 23.5, 18, 11, '#06121c');
    for (let gx = 0; gx < 18; gx += 3) R(cx - 9 + gx, fy - 18, 1.5, .5, '#0e2232');
    for (let k = 0; k < 11; k++){
      const v = Math.sin(now / 650 + i * 1.7 + k * .9) + Math.sin(now / 1300 + k * 2.3 + i), up = Math.sin(now / 480 + i + k * 2.1) > 0;
      const h = 1.5 + Math.round((v + 2) * 1.5) / 2, mid = fy - 18 - Math.round(Math.sin(k * .7 + now / 2000 + i) * 4) / 2;
      R(cx - 8 + k * 1.5 + .25, mid - h / 2 - 1, .5, h + 2, up ? '#ec5148' : '#2aa66d'); R(cx - 8 + k * 1.5, mid - h / 2, 1, h, up ? '#ec5148' : '#2aa66d');
    }
    R(cx - 8.5, fy - 23, .5, 3, 'rgba(255,255,255,.14)'); R(cx - 8, fy - 23, 2, .5, 'rgba(255,255,255,.1)');
    R(cx + 8.5, fy - 12, .5, .5, Math.floor(now / 700 + i) % 2 ? '#4cc38a' : '#2a6a48');
    return fy;
  },
  /* 豪華看盤桌：黑漆金邊、三螢幕、金鳳梨獎盃、香檳 */
  drawLux(i, d, now){
    const X = LOBBY.x, cx = Math.round(LOBBY.wx(d[0]) - LOBBY.camX), fy = Math.round(LOBBY.wy(d[1] - 1.05) - LOBBY.camY) + 4;
    const R = (a, b, w, h, c) => { X.fillStyle = c; X.fillRect(a, b, w, h); };
    const chart = (x0, y0, w, h, seed) => {
      R(x0, y0, w, h, '#06121c');
      for (let gx = 0; gx < w; gx += 3) R(x0 + gx, y0 + h / 2, 1.5, .5, '#0e2232');
      const n = Math.floor((w - 2) / 1.5);
      for (let k = 0; k < n; k++){
        const v = Math.sin(now / 650 + seed * 1.7 + k * .9) + Math.sin(now / 1300 + k * 2.3 + seed), up = Math.sin(now / 480 + seed + k * 2.1) > 0;
        const hh = Math.min(h - 3, 1.5 + Math.round((v + 2) * h / 10) / 2), mid = y0 + h / 2 - Math.round(Math.sin(k * .7 + now / 2000 + seed) * h / 4) / 2;
        R(x0 + 1 + k * 1.5, Math.max(y0 + .5, mid - hh / 2), 1, hh, up ? '#ec5148' : '#2aa66d');
      }
      R(x0 + .5, y0 + .5, .5, 3, 'rgba(255,255,255,.16)');
    };
    const frame = (x0, y0, w, h, seed) => {
      R(x0 - 1, y0 - 1, w + 2, h + 2, '#100c07'); R(x0 - .5, y0 - .5, w + 1, h + 1, '#c9962a'); R(x0 - .5, y0 - .5, w + 1, .5, '#ffd978');
      chart(x0, y0, w, h, seed);
    };
    /* 影子、金色獸腳 */
    R(cx - 24, fy + 4, 48, 2.5, 'rgba(0,0,0,.38)');
    [-22, 19.5].forEach(o => { R(cx + o, fy + 1, 2.5, 5, '#100c07'); R(cx + o + .5, fy + 1, 1.5, 4.5, '#c9962a'); R(cx + o + .5, fy + 1, .5, 4.5, '#ffd978'); R(cx + o, fy + 5, 2.5, .5, '#8a6a20'); });
    /* 正面：黑漆木板、金邊、三個抽屜 */
    R(cx - 23.5, fy - 4, 47, 6.5, '#100c07'); R(cx - 23, fy - 3.5, 46, 5.5, '#2a1414');
    R(cx - 23, fy - 3.5, 46, .5, '#ffd978'); R(cx - 23, fy + 1.5, 46, .5, '#8a6a20');
    [-21, -6.5, 8].forEach(o => { R(cx + o, fy - 2.5, 13, 3.5, '#3a1a1a'); R(cx + o, fy - 2.5, 13, .5, '#5a2a26'); R(cx + o + 6, fy - 1, 1, 1, '#ffd978'); R(cx + o + 6, fy - 1, .5, .5, '#fff1b8'); });
    /* 桌面：酒紅皮革墊 */
    R(cx - 24, fy - 10.5, 48, 7, '#100c07'); R(cx - 23.5, fy - 10, 47, 6, '#3d1f1c'); R(cx - 23.5, fy - 10, 47, .5, '#6a3530'); R(cx - 23.5, fy - 4.5, 47, .5, '#c9962a');
    R(cx - 12, fy - 9, 24, 4, '#5c1219'); R(cx - 12, fy - 9, 24, .5, '#8a2c34'); R(cx - 12, fy - 5.5, 24, .5, '#3a0d12');
    /* 鍵盤 */
    R(cx - 6.5, fy - 8.5, 13, 3, '#100c07'); R(cx - 6, fy - 8, 12, 2, '#2a2620');
    for (let k = 0; k < 11; k++){ R(cx - 5.5 + k, fy - 8, .5, .5, '#c9b88f'); R(cx - 5 + k, fy - 7, .5, .5, '#c9b88f'); }
    /* 左邊金鳳梨獎盃 */
    R(cx - 21, fy - 6.5, 5, 1.5, '#8a6a20'); R(cx - 21, fy - 6.5, 5, .5, '#ffd978'); R(cx - 19, fy - 8, 1, 1.5, '#c9962a');
    X.drawImage(PX.pineArt(14, 20, false), cx - 21.5, fy - 16.5, 6, 8.5);
    /* 右邊香檳杯，氣泡往上冒 */
    R(cx + 17, fy - 6, 3, .5, '#c9b88f'); R(cx + 18, fy - 8.5, 1, 2.5, '#c9b88f');
    R(cx + 16.5, fy - 13, 4, 4.5, '#100c07'); R(cx + 17, fy - 12.5, 3, 3.5, '#f4d27a'); R(cx + 17, fy - 12.5, 3, .5, '#fff1b8'); R(cx + 17, fy - 12.5, .5, 3.5, '#fff8dc');
    for (let k = 0; k < 3; k++){ const t = (now / 1100 + k / 3 + i * .2) % 1; X.globalAlpha = .7 * (1 - t); R(cx + 17.5 + k, Math.round((fy - 12 - t * 5) * 2) / 2, .5, .5, '#fff8dc'); }
    X.globalAlpha = 1;
    /* 三個螢幕：中間大、兩邊小 */
    R(cx - .5, fy - 12.5, 1.5, 3, '#100c07'); R(cx - 3.5, fy - 10.5, 7.5, 1, '#c9962a'); R(cx - 3.5, fy - 10.5, 7.5, .5, '#ffd978');
    [-17, 17].forEach(o => { R(cx + o - .5, fy - 13, 1.5, 3.5, '#100c07'); });
    frame(cx - 23, fy - 25, 11, 11, i * 3 + 1);
    frame(cx + 12, fy - 25, 11, 11, i * 3 + 2);
    frame(cx - 10, fy - 30, 20, 16, i * 3);
    R(cx + 8, fy - 13, .5, .5, Math.floor(now / 700 + i) % 2 ? '#ffd978' : '#8a6a20');
    return fy;
  },
  /* 神人區的桌子：白玉金邊桌、三面浮空的光幕、香爐冒煙、蓮花燈 */
  drawGod(i, d, now){
    const X = LOBBY.x, cx = Math.round(LOBBY.wx(d[0]) - LOBBY.camX), fy = Math.round(LOBBY.wy(d[1] - 1.05) - LOBBY.camY) + 4;
    const R = (a, b, w, h, c) => { X.fillStyle = c; X.fillRect(a, b, w, h); };
    R(cx - 24, fy + 4, 48, 2.5, 'rgba(60,90,80,.25)');
    /* 雲腳 */
    [-20, 17].forEach(o => { R(cx + o, fy + 1, 3, 4.5, '#ffffff'); R(cx + o - 1, fy + 4, 5, 1.5, '#e4efea'); R(cx + o, fy + 1, 3, .5, '#ffd978'); });
    R(cx - 23.5, fy - 4, 47, 6.5, '#8a6a20'); R(cx - 23, fy - 3.5, 46, 5.5, '#f4faf7'); R(cx - 23, fy - 3.5, 46, .5, '#ffd978'); R(cx - 23, fy + 1.5, 46, .5, '#c9d9d1');
    for (let k = 0; k < 5; k++){ R(cx - 18 + k * 9, fy - 2, 5, 2, '#e0c272'); R(cx - 17 + k * 9, fy - 1.5, 3, 1, '#fff1b8'); }
    R(cx - 24, fy - 10.5, 48, 7, '#8a6a20'); R(cx - 23.5, fy - 10, 47, 6, '#ffffff'); R(cx - 23.5, fy - 10, 47, .5, '#ffd978'); R(cx - 23.5, fy - 4.5, 47, .5, '#c9962a');
    R(cx - 10, fy - 8.5, 20, 3, '#d8eae2'); for (let k = 0; k < 9; k++) R(cx - 9 + k * 2, fy - 8, 1, .5, '#9fc7b5');
    /* 香爐＋煙 */
    R(cx - 21, fy - 8, 6, 3, '#c9962a'); R(cx - 20, fy - 9, 4, 1, '#ffd978'); R(cx - 18.5, fy - 10, 1, 1, '#8a6a20');
    for (let k = 0; k < 6; k++){ const t = (now / 1400 + k / 6 + i * .2) % 1; X.globalAlpha = .55 * (1 - t); R(Math.round((cx - 18 + Math.sin(t * 7 + k) * 2) * 2) / 2, Math.round((fy - 11 - t * 16) * 2) / 2, 1, 1, '#ffffff'); }
    X.globalAlpha = 1;
    /* 蓮花燈 */
    R(cx + 16, fy - 7, 6, 2, '#e07ba8'); R(cx + 15, fy - 8, 2, 2, '#f4a6c8'); R(cx + 21, fy - 8, 2, 2, '#f4a6c8'); R(cx + 18, fy - 9.5, 2, 2.5, '#ffd1e3');
    if (Math.floor(now / 400 + i) % 2){ R(cx + 18.5, fy - 11, 1, 1.5, '#fff1b8'); }
    /* 浮空光幕：上下輕輕飄 */
    const bob = Math.round(Math.sin(now / 700 + i) * 2) / 2;
    const holo = (x0, y0, w, h, seed) => {
      X.globalAlpha = .18; R(x0 - 2, y0 - 2, w + 4, h + 4, '#7fe0ff'); X.globalAlpha = .82;
      R(x0, y0, w, h, '#0c2a33'); R(x0, y0, w, .5, '#bff4ff'); R(x0, y0 + h - .5, w, .5, '#7fe0ff');
      const n = Math.floor((w - 2) / 1.5);
      for (let k = 0; k < n; k++){
        const v = Math.sin(now / 650 + seed * 1.7 + k * .9) + Math.sin(now / 1300 + k * 2.3 + seed), up = Math.sin(now / 480 + seed + k * 2.1) > 0;
        const hh = Math.min(h - 3, 1.5 + Math.round((v + 2) * h / 10) / 2), mid = y0 + h / 2 - Math.round(Math.sin(k * .7 + now / 2000 + seed) * h / 4) / 2;
        R(x0 + 1 + k * 1.5, Math.max(y0 + .5, mid - hh / 2), 1, hh, up ? '#ff8a8a' : '#7fffd0');
      }
      X.globalAlpha = 1;
    };
    holo(cx - 23, fy - 26 + bob, 11, 10, i * 3 + 1);
    holo(cx + 12, fy - 26 - bob, 11, 10, i * 3 + 2);
    holo(cx - 10, fy - 32 + bob, 20, 15, i * 3);
    R(cx - .5, fy - 15, 1, 4, 'rgba(127,224,255,.5)');
    return fy;
  },
  /* 神人區的仙氣：前緣和柱子邊的雲霧慢慢飄、金色光點往上升；門口的霓虹招牌 */
  drawHeaven(now){
    const X = LOBBY.x, ox = -LOBBY.camX, oy = -LOBBY.camY;
    const puff = (cx, cy, r, a) => { X.globalAlpha = a; X.fillStyle = '#ffffff';
      for (let yy = -r; yy <= r; yy += 1){ const w = Math.round(r * 1.8 * Math.sqrt(Math.max(0, 1 - yy * yy / (r * r)))); X.fillRect(Math.round(cx - w + ox), Math.round(cy + yy * .5 + oy), w * 2, 1); } };
    for (let k = 0; k < 12; k++){
      const t = now / 9000 + k * .37, cx = 196 + ((k * 31 + now / 120) % 176) - 4, cy = 147 + Math.sin(t * 3 + k) * 2;
      puff(cx, cy, 4 + (k % 3), .28 + .12 * Math.sin(t * 5 + k));
    }
    [[199, 128], [361, 128], [199, 88], [361, 88]].forEach((c, k) => puff(c[0] + Math.sin(now / 1500 + k) * 3, c[1] + 18, 5, .22));
    for (let k = 0; k < 14; k++){
      const t = (now / 3200 + k / 14) % 1, x0 = 200 + ((k * 47) % 160), y0 = 148 - t * 70;
      X.globalAlpha = .8 * Math.sin(t * Math.PI); X.fillStyle = k % 3 ? '#ffd978' : '#ffffff'; X.fillRect(Math.round((x0 + Math.sin(t * 6 + k) * 3 + ox) * 2) / 2, Math.round((y0 + oy) * 2) / 2, 1, 1);
    }
    /* 白光從大螢幕往下灑 */
    X.globalAlpha = .06 + .03 * Math.sin(now / 900); X.fillStyle = '#fff8dc'; X.fillRect(200 + ox, 66 + oy, 160, 84);
    X.globalAlpha = 1;
    /* 門口招牌 */
    X.font = '12px ' + LOBBY.FONT; X.textBaseline = 'top';
    const pink = Math.floor(now / 450) % 4 !== 0;
    X.fillStyle = '#000'; X.fillText('賭場', 9 + ox, 29 + oy); X.fillStyle = pink ? '#ff6b9e' : '#6a1a3a'; X.fillText('賭場', 8 + ox, 28 + oy);
    const red = Math.random() > .08;
    X.fillStyle = '#000'; X.fillText('錢莊', 529 + ox, 29 + oy); X.fillStyle = red ? '#b3202e' : '#3a0a10'; X.fillText('錢莊', 528 + ox, 28 + oy);
    if (red){ X.globalAlpha = .12; X.fillStyle = '#ff2a2a'; X.fillRect(522 + ox, 26 + oy, 36, 48); X.globalAlpha = 1; }
    if (pink){ X.globalAlpha = .1; X.fillStyle = '#ff6b9e'; X.fillRect(2 + ox, 26 + oy, 36, 48); X.globalAlpha = 1; }
  },
  /* 加排時，看盤室的地毯跟著往下延伸 */
  drawRug(now){
    const X = LOBBY.x, ox = -LOBBY.camX, oy = -LOBBY.camY, y0 = 178, y1 = 178 + LOBBY.rows * 29;
    const grow = Math.min(1, (now - LOBBY.rowsT) / 500), yy1 = y0 + (y1 - y0) * grow;
    [[20, 148], [412, 540]].forEach(cp => {
      X.fillStyle = '#12141b'; X.fillRect(cp[0] - .5 + ox, y0 - 1 + oy, cp[1] - cp[0] + 1, yy1 - y0 + 1.5);
      X.fillStyle = '#c9962a'; X.fillRect(cp[0] + ox, y0 - 1 + oy, cp[1] - cp[0], yy1 - y0 + 1);
      X.fillStyle = '#242937'; X.fillRect(cp[0] + 2 + ox, y0 - 3 + oy, cp[1] - cp[0] - 4, yy1 - y0 + 1);
      X.fillStyle = '#2f3548'; for (let y = y0; y < yy1 - 2; y += 7) for (let x = cp[0] + 6; x < cp[1] - 4; x += 7) X.fillRect(x + ox, y + oy, .5, .5);
    });
  },
  drawScreen(now){
    const X = LOBBY.x, ox0 = -LOBBY.camX, oy = -LOBBY.camY;
    let ox = ox0 + LOBBY.SX;
    const R = (a, b, w, h, c) => { X.fillStyle = c; X.fillRect(a + ox, b + oy, w, h); };
    if (now - LOBBY.candleT > 450){ LOBBY.candleT = now; LOBBY.candles.shift(); LOBBY.candles.push(LOBBY.nextCandle(LOBBY.candles[LOBBY.candles.length - 1].c)); }
    X.save(); X.beginPath(); X.rect(51.5 + ox, 6.5 + oy, 169, 41); X.clip();
    for (let gy = 12; gy < 48; gy += 6) for (let gx = 52; gx < 221; gx += 2) R(gx, gy, .5, .5, '#141a22');
    X.globalAlpha = .5;
    const n = LOBBY.candles.length;
    LOBBY.candles.forEach((c, i) => {
      const x0 = 220 - (n - i) * 2.5, col = c.c >= c.o ? '#ec5148' : '#2aa66d';
      R(x0 + .5, Math.round((47 - c.h) * 2) / 2, .5, Math.max(.5, Math.round((c.h - c.l) * 2) / 2), col);
      R(x0, Math.round((47 - Math.max(c.o, c.c)) * 2) / 2, 1.5, Math.max(.5, Math.round(Math.abs(c.c - c.o) * 2) / 2), col);
    });
    X.globalAlpha = 1;
    X.font = '24px ' + LOBBY.FONT; X.textBaseline = 'top';
    X.fillStyle = '#000'; X.fillText('旺來交易所', 77 + ox, 11 + oy);
    X.fillStyle = '#f4ecd9'; X.fillText('旺來交易所', 76 + ox, 10 + oy);
    X.font = '12px ' + LOBBY.FONT; X.fillStyle = '#f0b429'; X.fillText('線上 ' + LOBBY.boardN + ' 人', 78 + ox, 34 + oy);
    for (let y = 6.5; y < 47.5; y += 1) R(51.5, y, 169, .5, 'rgba(0,0,0,.18)');
    X.restore();
    X.save(); X.beginPath(); X.rect(49.5 + ox, 53 + oy, 173, 10.5); X.clip();
    const msg = '旺來交易所　遮住股名看K線　一千萬起跑　資金帶著走　滾到十億換金裝　身價百億坐豪華看盤區　', w = 12 * msg.length, s = (Math.floor(now / 22) / 2) % w;
    X.fillStyle = '#ffd978'; X.font = '12px ' + LOBBY.FONT; X.textBaseline = 'top';
    X.fillText(msg + msg, 50 - s + ox, 52 + oy);
    X.restore();
    ox = ox0;
    if (Math.floor(now / 600) % 2) [100.5, 500.5].forEach(lx => { R(lx, 13, 2, 2, '#ec5148'); R(lx, 13, 1, .5, '#ff9a8a'); });
    /* 時鐘指針（台北時間） */
    const t = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000), cx = LOBBY.CLOCK, cy = 18;
    const hand = (a, len, col, w) => { for (let k = 0; k <= len; k += .5) R(Math.round((cx + Math.sin(a) * k) * 2) / 2 - (w - .5) / 2, Math.round((cy - Math.cos(a) * k) * 2) / 2 - (w - .5) / 2, w, w, col); };
    const hh = (t.getHours() % 12 + t.getMinutes() / 60) / 12 * Math.PI * 2, mm = (t.getMinutes() + t.getSeconds() / 60) / 60 * Math.PI * 2, ss = t.getSeconds() / 60 * Math.PI * 2;
    hand(hh, 4, '#1b1712', 1); hand(mm, 6, '#3a3124', .5); hand(ss, 6.5, '#ec5148', .5); R(cx - .5, cy - .5, 1, 1, '#c9962a');
  },
  /* 依螢幕大小算放大倍數、可視範圍 */
  layout(){
    const cv = LOBBY.cv, r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!r.width || !r.height) return false;
    const top = (document.querySelector('.lh') || {}).offsetHeight || 60, bot = (document.querySelector('.lf') || {}).offsetHeight || 140;
    const dw = r.width * dpr, dh = r.height * dpr, avail = Math.max(200, (r.height - top - bot) * dpr);
    /* z：一格世界像素要佔幾個裝置像素。畫布本身是世界的兩倍細，所以一格畫布像素佔 k＝z/2 個裝置像素 */
    const z = Math.min(avail / 200, dw / 220), k = Math.max(1, Math.floor(z / 2));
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
        const sp = (dist > 5 ? 6.5 : 3.4) * legMul(av === LOBBY.me ? myLb() : (av.lb | 0)), st = Math.min(dist, sp * dt);
        av.x += dx / dist * st; av.z += dz / dist * st; av.walkT += dt; av.moving = true; av.run = dist > 5;
        if (Math.abs(dx) > .05) av.h = dx > 0 ? 1 : -1;
        av.back = dz < -Math.abs(dx) * .7;
        av.em = -1;
      } else av.moving = false;
      if (av.bubUntil && now > av.bubUntil){ av.bub.classList.remove('on'); av.bubUntil = 0; }
    });
    /* 走到門口就進門 */
    const m0 = LOBBY.me;
    if (m0.door && Math.hypot(m0.tx - m0.x, m0.tz - m0.z) < .08){ const d = m0.door; m0.door = ''; try { SCENE.open(d); } catch (_) {} return; }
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
    if (LOBBY.rows) LOBBY.drawRug(now);
    LOBBY.drawHeaven(now, false);
    /* 桌子和角色照前後順序畫 */
    const items = LOBBY.DESKS.map((d, i) => ({y: LOBBY.wy(d[1] - 1.05) + 4, draw: () => LOBBY.drawDesk(i, d, now)}));
    LOBBY.VIP.forEach((d, i) => items.push({y: LOBBY.wy(d[1] - 1.05) + 4, draw: () => LOBBY.drawLux(i, d, now)}));
    LOBBY.GOD.forEach((d, i) => items.push({y: LOBBY.wy(d[1] - 1.05) + 4, draw: () => LOBBY.drawGod(i, d, now)}));
    for (let r = 0; r < LOBBY.rows; r++) LOBBY.EXTRA[r].forEach((d, i) => items.push({y: LOBBY.wy(d[1] - 1.05) + 4, draw: () => LOBBY.drawDesk(20 + r * 6 + i, d, now)}));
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
