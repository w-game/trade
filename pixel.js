'use strict';
/* =====================================================================
   pixel.js — 像素美術：角色（等級越高越華麗）、金幣、鳳梨、星星
   全部用程式一格一格畫出來，不載任何圖檔，所以沒有授權問題。
   角色畫布 40×40：身體 16×22 放在中間，上面留空間給帽子、王冠，兩邊留給翅膀。
   腳底中心在 (20, 37)。
   ===================================================================== */
const PX = (() => {
  const OUT = '#1b1712';
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  /* k < 0 變暗，k > 0 變亮 */
  const tone = (h, k) => '#' + hex(h).map(v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)).map(v => v.toString(16).padStart(2, '0')).join('');

  class Grid {
    constructor(w, h){ this.w = w; this.h = h; this.c = new Array(w * h).fill(null); this.no = new Uint8Array(w * h); }
    p(x, y, col, glow){ x = Math.round(x); y = Math.round(y); if (!col || x < 0 || y < 0 || x >= this.w || y >= this.h) return; this.c[y * this.w + x] = col; this.no[y * this.w + x] = glow ? 1 : 0; }
    r(x, y, w, h, col, glow){ for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.p(x + i, y + j, col, glow); }
    outline(col){
      const {w, h, c, no} = this, add = [];
      const f = (i, j) => i >= 0 && j >= 0 && i < w && j < h && c[j * w + i] && !no[j * w + i];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!c[y * w + x] && (f(x - 1, y) || f(x + 1, y) || f(x, y - 1) || f(x, y + 1))) add.push(y * w + x);
      add.forEach(k => { c[k] = col; });
    }
    canvas(){
      const cv = document.createElement('canvas'); cv.width = this.w; cv.height = this.h;
      const x = cv.getContext('2d'), id = x.createImageData(this.w, this.h);
      this.c.forEach((col, k) => { if (col){ const v = hex(col); id.data[k * 4] = v[0]; id.data[k * 4 + 1] = v[1]; id.data[k * 4 + 2] = v[2]; id.data[k * 4 + 3] = 255; } });
      x.putImageData(id, 0, 0); return cv;
    }
  }

  /* ---------------- 外觀階段：每一階多一樣東西 ---------------- */
  const STAGES = [
    {lv: 1,  add: '灰T恤、牛仔褲'},
    {lv: 3,  add: '紅色球鞋'},
    {lv: 5,  add: '藍色帽T＋棒球帽'},
    {lv: 7,  add: '墨鏡'},
    {lv: 10, add: '綠夾克＋天線耳機'},
    {lv: 12, add: '金扣皮帶'},
    {lv: 15, add: '紫西裝＋高帽'},
    {lv: 17, add: '紫色短披風'},
    {lv: 20, add: '紅西裝＋金邊高帽＋長披風'},
    {lv: 22, add: '金項鍊＋身邊星光'},
    {lv: 25, add: '黑金禮服＋王冠'},
    {lv: 30, add: '白色翅膀'},
    {lv: 35, add: '鳳梨小跟班'},
    {lv: 40, add: '金翅膀＋彩虹光環'}
  ];
  const stageOf = lv => { let s = 0; STAGES.forEach((t, i) => { if (lv >= t.lv) s = i; }); return s; };
  /* 身價外觀：0 一般、1 十億金裝、2 百億白金鑽石裝、3 千億旺來帝王裝 */
  const goldOf = bank => bank >= 1e11 ? 3 : bank >= 1e10 ? 2 : bank >= 1e9 ? 1 : 0;
  const GOLDS = [null, {bank: 1e9, name: '十億', add: '十億金裝'}, {bank: 1e10, name: '百億', add: '百億白金鑽石裝'}, {bank: 1e11, name: '千億', add: '千億旺來帝王裝'}];
  const RB = ['#ec5148', '#f08a3a', '#f0b429', '#ffd978', '#4cc38a', '#3fb6c9', '#5aa9e6', '#7b7ff0', '#a77bf3', '#e07be0', '#ec5148'];

  /* 基本造型（首頁選）：a = 性別 + 2×髮色 + 8×膚色，0~23 */
  const HAIRS = [['#4a3020', '棕'], ['#211a16', '黑'], ['#d9a93a', '金'], ['#9a3c24', '紅棕']];
  const SKINS = [['#f6d2a8', '白'], ['#e8b384', '小麥'], ['#b9825a', '古銅']];
  const avCode = (fem, hair, skin) => (fem ? 1 : 0) + 2 * hair + 8 * skin;
  const avParts = a => { a = Math.max(0, Math.min(23, a | 0)); return {fem: a % 2 === 1, hair: (a >> 1) % 4, skin: Math.floor(a / 8) % 3}; };

  /* lb：押給地下錢莊的部位（位元）：1 畫面左邊的手、2 右邊的手、4 左邊的腳、8 右邊的腳 */
  function dress(s, gold, a, lb){
    gold = gold === true ? 1 : Math.max(0, Math.min(3, gold | 0));
    const ap = avParts(a || 0);
    const d = {s, gold, fem: ap.fem, skin: SKINS[ap.skin][0], hair: HAIRS[ap.hair][0], shirt: '#c9ced6', inner: null, pants: '#4a5a78', shoes: '#7a7468',
               hat: 'none', hatC: '#1f6fb5', band: '#a77bf3', hood: false, glasses: false, belt: false, tie: null, buttons: null,
               trim: null, cape: null, chain: false, wings: null, pet: false, stars: 0, rainbow: false, coins: 0};
    if (s >= 1) d.shoes = '#ec5148';
    if (s >= 2){ d.shirt = '#5aa9e6'; d.hat = 'cap'; d.hood = true; }
    if (s >= 3) d.glasses = true;
    if (s >= 4){ d.shirt = '#3fae7a'; d.inner = '#f4ecd9'; d.hat = 'headset'; d.hood = false; d.pants = '#3a4256'; }
    if (s >= 5) d.belt = true;
    if (s >= 6){ d.shirt = '#8e63d8'; d.tie = '#ec5148'; d.hat = 'tophat'; d.band = '#c9a8ff'; d.glasses = false; d.pants = '#2e2440'; d.shoes = '#3a2f26'; }
    if (s >= 7) d.cape = {c: '#6a45b0', trim: null, long: false};
    if (s >= 8){ d.shirt = '#d8433b'; d.buttons = '#f0b429'; d.band = '#f0b429'; d.cape = {c: '#a8231d', trim: '#f0b429', long: true}; d.pants = '#3a1f1c'; }
    if (s >= 9){ d.chain = true; d.stars = 2; }
    if (s >= 10){ d.shirt = '#3a332b'; d.trim = '#f0b429'; d.tie = '#f0b429'; d.buttons = null; d.hat = 'crown'; d.cape = {c: '#5a2a8a', trim: '#f0b429', long: true}; d.stars = 4; d.pants = '#2a241c'; }
    if (s >= 11) d.wings = 'white';
    if (s >= 12) d.pet = true;
    if (s >= 13){ d.wings = 'gold'; d.rainbow = true; d.stars = 6; }
    if (gold){
      d.shirt = '#f0b429'; d.trim = '#fff1b8'; d.inner = '#fff1b8'; d.pants = '#b5800f'; d.shoes = '#ffd978'; d.hat = 'bigcrown'; d.tie = '#ec5148';
      d.cape = {c: '#ffd978', trim: '#ec5148', long: true}; d.chain = true; d.coins = 6; d.stars = Math.max(d.stars, 4); d.hood = false; d.glasses = false; d.belt = false;
      if (d.wings) d.wings = 'gold';
    }
    if (gold >= 2){
      /* 百億：白金西裝、冰藍鑽邊、寶藍長披風、白金鑽石王冠、水晶翅膀、身邊繞著鑽石 */
      d.shirt = '#e8eef5'; d.trim = '#7fe0ff'; d.inner = '#ffffff'; d.pants = '#5a6a8a'; d.shoes = '#bfefff'; d.hat = 'diamond'; d.tie = '#3a8ee6';
      d.cape = {c: '#2a5ec0', trim: '#bfefff', long: true, sparkle: '#ffffff'}; d.chainC = '#bfefff';
      d.wings = 'crystal'; d.gems = 5; d.coins = 0; d.stars = 6; d.rainbow = false;
    }
    if (gold >= 3){
      /* 千億：黑金帝王袍、酒紅白貂披風、金鳳梨皇冠、彩虹翅膀、金光柱、金鳳梨跟班，鑽石和金幣一起繞 */
      d.shirt = '#1f1628'; d.trim = '#ffd978'; d.inner = '#ec5148'; d.pants = '#2a1a10'; d.shoes = '#ffd978'; d.hat = 'pinecrown'; d.tie = '#ec5148'; d.buttons = '#ffd978';
      d.cape = {c: '#8a1428', trim: '#ffd978', long: true, sparkle: '#ffd978', royal: true}; d.chainC = null;
      d.wings = 'rainbow'; d.gems = 4; d.coins = 6; d.stars = 8; d.rainbow = true; d.aura = true; d.pet = true; d.petGold = true;
    }
    d.lb = Math.max(0, Math.min(15, lb | 0));
    d.sig = (gold ? 'g' + gold : 's') + s + 'a' + avCode(ap.fem, ap.hair, ap.skin) + (d.lb ? 'l' + d.lb : '');
    return d;
  }

  /* ---------------- 畫一個角色 ----------------
     pose: f 走路格(0~3)、arm 手勢、hx/hy 頭的位移、back 背面、face 表情、wing 翅膀拍動 */
  function drawAvatar(d, pose){
    const g = new Grid(40, 40), O = 12, T = 16; // 身體左上角
    const P = (x, y, c, glow) => g.p(O + x, T + y, c, glow), R = (x, y, w, h, c, glow) => g.r(O + x, T + y, w, h, c, glow);
    const back = !!pose.back, f = pose.f || 0, arm = pose.arm || 'n', hx = pose.hx || 0, hy = pose.hy || 0;
    const sh = d.shirt, shD = tone(sh, -.28), shL = tone(sh, .25), skin = d.skin, skinD = tone(skin, -.18);

    /* 翅膀（最後面） */
    if (d.wings){
      const WC = {gold: ['#ffd978', '#d9a21f'], crystal: ['#dff7ff', '#5fb8e0'], white: ['#f4f1ea', '#c3bcab']}[d.wings] || ['#f4f1ea', '#c3bcab'];
      let wc = WC[0], wd = WC[1];
      const up = pose.wing ? -1 : 0, sp = pose.wing ? 1 : 0;
      const rows = [[7, -3, 0], [8, -5, 1], [9, -6, 1], [10, -7, 1], [11, -7, 1], [12, -7, 1], [13, -6, 1], [14, -6, 1], [15, -5, 1], [16, -4, 0], [17, -3, 0]];
      rows.forEach((r, ri) => {
        const y = r[0] + up, x0 = r[1] - sp;
        if (d.wings === 'rainbow'){ wc = RB[ri]; wd = tone(RB[ri], -.3); }
        for (let x = x0; x <= r[2]; x++){
          const c = (x <= x0 + 1 && y % 2 === 0) || x === r[2] ? wd : wc;
          P(x, y, c); P(15 - x, y, c);
        }
      });
    }
    /* 披風：正面時在身體後面 */
    const cape = d.cape;
    const drawCape = (x0, x1) => {
      const end = cape.long ? 20 : 16;
      for (let y = 10; y <= end; y++) for (let x = x0; x <= x1; x++){
        const edge = cape.trim && (y === end || x === x0 || x === x1);
        if (cape.royal && y === 10){ P(x, y, x % 3 === 0 ? '#1b1712' : '#f4f1ea'); continue; }
        P(x, y, edge ? cape.trim : cape.sparkle && (x * 3 + y * 5) % 11 === 0 ? cape.sparkle : (x + y) % 5 === 0 ? tone(cape.c, -.2) : cape.c);
      }
    };
    if (cape && !back) drawCape(1, 14);

    /* 腿、褲子、鞋 */
    const pants = d.pants, pantsD = tone(pants, -.25), shoe = d.shoes;
    R(4, 16, 8, 1, pants);
    const legGone = x => d.lb & (x < 8 ? 4 : 8);
    /* 押掉的腳：整條腿不見，褲管打結＋拐杖；兩條都押掉就坐在小木板車上 */
    const both = (d.lb & 12) === 12;
    const peg = x => {
      R(x, 17, 2, 1, pants); P(x + (x < 8 ? 0 : 1), 18, tone(pants, -.25));
      if (both){
        if (x < 8){ R(1, 18, 14, 1, '#a0703c'); R(1, 19, 14, 1, '#6a4424'); R(1, 18, 14, 1, '#a0703c'); P(2, 20, '#1b1712'); P(3, 20, '#3a3a3a'); P(12, 20, '#3a3a3a'); P(13, 20, '#1b1712'); P(0, 17, '#c98a4a'); }
        return;
      }
      const cx = x < 8 ? 0 : 15; R(cx, 11, 1, 10, '#a0703c'); R(cx - (x < 8 ? 0 : 1), 11, 2, 1, '#c98a4a'); P(cx, 20, '#5e3d22');
    };
    const leg = (x, lift) => {
      if (legGone(x)) return peg(x);
      R(x, 17, 2, lift ? 2 : 3, pants); P(x + 1, 17, pantsD);
      const sy = lift ? 19 : 20;
      R(x - (x < 8 ? 1 : 0), sy, 3, 2, shoe); P(x - (x < 8 ? 1 : 0), sy, tone(shoe, .3));
    };
    leg(5, f === 1); leg(9, f === 3);

    /* 身體 */
    R(4, 10, 8, 6, sh);
    for (let y = 10; y <= 15; y++){ P(11, y, shD); P(4, y, shL); }
    if (d.hood && !back){ R(4, 10, 8, 1, shD); P(6, 11, '#f4ecd9'); P(9, 11, '#f4ecd9'); P(6, 12, '#f4ecd9'); P(9, 12, '#f4ecd9'); }
    if (d.inner && !back){ R(6, 10, 4, 1, d.inner); R(7, 11, 2, 1, d.inner); }
    if (d.tie && !back){ R(7, 11, 2, 3, d.tie); P(7, 14, d.tie); P(8, 11, tone(d.tie, .3)); }
    if (d.buttons && !back){ P(5, 12, d.buttons); P(10, 12, d.buttons); P(5, 14, d.buttons); P(10, 14, d.buttons); }
    if (d.trim){ for (let y = 10; y <= 15; y++){ P(4, y, d.trim); P(11, y, d.trim); } R(4, 15, 8, 1, d.trim); }
    if (d.belt){ R(4, 15, 8, 1, '#3a2a1a'); R(7, 15, 2, 1, '#f0b429'); }
    if (d.chain && !back){ const ca = d.chainC || '#ffd978', cb = d.chainC ? tone(d.chainC, -.15) : '#f0b429'; P(5, 10, ca); P(6, 11, cb); P(7, 12, cb); P(8, 12, cb); P(9, 11, cb); P(10, 10, ca); R(7, 13, 2, 1, ca); if (d.chainC) P(7, 13, '#ffffff'); }
    if (cape && back) drawCape(3, 12);

    /* 手 */
    const sleeve = back ? shD : tone(sh, -.12);
    const armGone = x => d.lb & (x < 8 ? 1 : 2);
    /* 押掉的手：短袖口纏繃帶，沒有手掌 */
    /* 押掉的手：整隻手不見，只剩肩膀上一圈繃帶（滲一點紅） */
    const stub = x => { R(x, 10, 2, 1, '#f4f1ea'); P(x + (x < 8 ? 1 : 0), 10, '#d8433b'); P(x + (x < 8 ? 0 : 1), 11, '#c9c3b5'); };
    const armDown = (x, swing) => { if (armGone(x)) return stub(x); R(x, 10, 2, 5 + swing, sleeve); R(x, 15 + swing, 2, 1, skin); };
    const armUp = (x, tilt) => { if (armGone(x)) return stub(x); R(x + tilt, 5, 2, 5, sleeve); R(x + tilt * 2, 3, 2, 2, skin); };
    const sw = f === 1 ? -1 : f === 3 ? 1 : 0;
    if (arm === 'up'){ armUp(2, -1); armUp(12, 1); }
    else if (arm === 'wave0'){ armDown(2, 0); armUp(12, 0); }
    else if (arm === 'wave1'){ armDown(2, 0); armUp(12, 1); }
    else if (arm === 'dance0'){ armUp(2, -1); armDown(12, 0); }
    else if (arm === 'dance1'){ armDown(2, 0); armUp(12, 1); }
    else if (arm === 'thumb' && armGone(12)){ armDown(2, 0); stub(12); }
    else if (arm === 'punch' && armGone(12)){ armDown(2, 0); stub(12); }
    else if (arm === 'thumb'){ armDown(2, 0); R(12, 10, 2, 2, sleeve); R(12, 12, 3, 2, skin); P(14, 11, skin); P(14, 10, skin); P(13, 12, skinD); }
    else if (arm === 'punch'){ armDown(2, 0); R(12, 11, 5, 2, sleeve); R(17, 10, 2, 4, skin); P(18, 10, skinD); }
    else { armDown(2, sw); armDown(12, -sw); }

    /* 頭 */
    const H = (x, y, w, h, c, glow) => R(x + hx, y + hy, w, h, c, glow), Hp = (x, y, c, glow) => P(x + hx, y + hy, c, glow);
    const head = [[5, 10], [4, 11], [3, 12], [3, 12], [3, 12], [3, 12], [3, 12], [3, 12], [4, 11], [5, 10]];
    head.forEach((r, y) => H(r[0], y, r[1] - r[0] + 1, 1, skin));
    const hair = d.hair;
    const hairL = tone(hair, .22), hairD = tone(hair, -.22);
    if (back){
      head.forEach((r, y) => { if (y <= 8) H(r[0], y, r[1] - r[0] + 1, 1, y % 3 === 1 ? tone(hair, .15) : hair); });
      if (d.fem){ H(3, 9, 10, 3, hair); H(4, 12, 8, 1, hair); H(2, 3, 1, 8, hair); H(13, 3, 1, 8, hair); for (let y = 2; y <= 11; y += 3) H(7, y, 2, 1, hairD); }
    } else {
      for (let y = 0; y <= 2; y++) H(head[y][0], y, head[y][1] - head[y][0] + 1, 1, hair);
      if (d.fem){
        /* 長髮：瀏海、兩側垂到肩膀，頭頂一條光澤 */
        H(3, 3, 10, 1, hair); Hp(7, 3, skin); Hp(8, 3, skin); Hp(4, 4, hair); Hp(11, 4, hair);
        H(2, 3, 2, 7, hair); H(12, 3, 2, 7, hair); Hp(2, 10, hair); Hp(13, 10, hair); Hp(3, 3, hairD); Hp(12, 3, hairD);
        Hp(4, 1, hairL); Hp(5, 1, hairL); Hp(6, 0, hairL); Hp(2, 6, hairD); Hp(13, 6, hairD);
      } else {
        H(3, 3, 4, 1, hair); H(10, 3, 3, 1, hair); Hp(3, 4, hair); Hp(12, 4, hair); Hp(3, 5, hair); Hp(12, 5, hair);
        Hp(5, 1, hairL); Hp(6, 1, hairL);
      }
      /* 表情 */
      const face = pose.face || 'n', ey = '#2a1d14';
      if (face === 'x'){ [[4, 5], [6, 5], [5, 6], [4, 7], [6, 7], [9, 5], [11, 5], [10, 6], [9, 7], [11, 7]].forEach(p => Hp(p[0], p[1], ey)); }
      else if (face === 'happy'){ [[4, 6], [5, 5], [6, 6], [9, 6], [10, 5], [11, 6]].forEach(p => Hp(p[0], p[1], ey)); H(7, 8, 2, 1, '#b5584a'); }
      else if (face === 'blink'){ H(5, 6, 1, 1, ey); H(10, 6, 1, 1, ey); }
      else { H(5, 5, 1, 2, ey); H(10, 5, 1, 2, ey); if (d.fem){ Hp(4, 5, ey); Hp(11, 5, ey); } }
      if (face === 'angry'){ Hp(4, 4, ey); Hp(5, 4, ey); Hp(10, 4, ey); Hp(11, 4, ey); H(7, 8, 2, 1, '#b5584a'); }
      if (face === 'sad'){ Hp(11, 7, '#8fb8ff'); Hp(11, 8, '#8fb8ff'); H(7, 8, 2, 1, '#b5584a'); }
      if (face !== 'x'){ Hp(4, 7, '#f2a08f'); Hp(11, 7, '#f2a08f'); if (d.fem && face === 'n') Hp(8, 8, '#d4746a'); }
      if (d.glasses && face !== 'x'){ H(4, 5, 3, 2, OUT); H(9, 5, 3, 2, OUT); H(7, 5, 2, 1, OUT); Hp(4, 5, '#8fb8ff'); Hp(9, 5, '#8fb8ff'); }
    }

    /* 帽子 */
    const k = d.hat;
    if (k === 'cap'){
      const c = d.hatC, cl = tone(c, .25);
      H(5, -2, 6, 1, c); H(4, -1, 8, 3, c); Hp(5, -1, cl); Hp(6, -2, cl);
      if (!back){ H(3, 2, 12, 1, tone(c, -.25)); Hp(7, 0, '#f0b429'); Hp(8, 0, '#f0b429'); }
      else H(3, 2, 10, 1, tone(c, -.25));
    } else if (k === 'headset'){
      H(4, -1, 8, 1, '#6b7078'); Hp(3, 0, '#6b7078'); Hp(12, 0, '#6b7078');
      H(2, 3, 2, 4, '#2b2f36'); H(12, 3, 2, 4, '#2b2f36'); Hp(2, 3, '#4a505a'); Hp(12, 3, '#4a505a');
      H(12, -5, 1, 4, '#9aa0a8'); H(11, -7, 3, 2, '#ffd978'); Hp(12, -8, '#fff1b8');
      if (!back){ Hp(3, 7, '#2b2f36'); Hp(4, 8, '#2b2f36'); }
    } else if (k === 'tophat'){
      const b = '#2b241c', bl = '#3d342a';
      H(1, 0, 14, 1, '#1f1a14'); H(4, -8, 8, 8, b); H(5, -8, 1, 6, bl); H(4, -2, 8, 1, d.band);
      if (d.band === '#f0b429') H(4, -8, 8, 1, '#f0b429');
    } else if (k === 'crown' || k === 'bigcrown'){
      const G = '#f0b429', GD = '#c98a12', GL = '#fff1b8';
      if (k === 'crown'){
        H(3, -2, 10, 3, G); H(3, 0, 10, 1, GD);
        [[3, -5], [5, -4], [7, -6], [8, -6], [10, -4], [12, -5]].forEach(p => { for (let y = p[1]; y <= -3; y++) Hp(p[0], y, G); Hp(p[0], p[1], GL); });
        Hp(7, -1, '#ec5148'); Hp(8, -1, '#ec5148'); Hp(4, -1, '#5aa9e6'); Hp(11, -1, '#4cc38a');
      } else {
        H(2, -3, 12, 4, G); H(2, 0, 12, 1, '#f4f1ea'); [3, 6, 9, 12].forEach(x => Hp(x, 0, OUT));
        [[2, -7], [5, -8], [10, -8], [13, -7]].forEach(p => { for (let y = p[1]; y <= -4; y++) Hp(p[0], y, G); Hp(p[0], p[1], GL); });
        H(7, -10, 2, 7, G); H(6, -12, 4, 1, G); H(7, -13, 2, 3, G); Hp(7, -13, GL);
        Hp(4, -2, '#5aa9e6'); Hp(7, -2, '#ec5148'); Hp(8, -2, '#ec5148'); Hp(11, -2, '#4cc38a'); Hp(7, -6, '#ec5148'); Hp(5, -5, '#c79bff'); Hp(10, -5, '#c79bff');
        H(3, -1, 10, 1, GD);
      }
    } else if (k === 'diamond'){
      /* 白金王冠：冰藍寶石一圈，頂上一顆大鑽石 */
      const W = '#e8eef5', WD = '#9aa8bc', WL = '#ffffff', C = '#7fe0ff', CD = '#3a8ee6';
      H(2, -3, 12, 4, W); H(2, 0, 12, 1, WD); H(2, -3, 12, 1, WL);
      [[2, -7], [5, -8], [10, -8], [13, -7]].forEach(p => { for (let y = p[1]; y <= -4; y++) Hp(p[0], y, W); Hp(p[0], p[1], C); });
      [3, 6, 9, 12].forEach(x => Hp(x, -1, CD)); Hp(4, -2, C); Hp(11, -2, C); Hp(7, -2, '#ec5148'); Hp(8, -2, '#ec5148');
      /* 大鑽石 */
      H(6, -12, 4, 1, C); H(5, -11, 6, 1, C); H(6, -10, 4, 1, CD); H(7, -9, 2, 1, CD); Hp(7, -8, CD); Hp(8, -8, CD);
      Hp(6, -12, WL, true); Hp(7, -11, WL, true); Hp(5, -11, '#bfefff'); H(7, -7, 2, 4, W);
    } else if (k === 'pinecrown'){
      /* 金鳳梨皇冠：金冠底座上坐一顆金鳳梨，頭頂一叢綠葉 */
      const G = '#f0b429', GD = '#c98a12', GL = '#fff1b8';
      H(2, -3, 12, 4, G); H(2, 0, 12, 1, '#f4f1ea'); [3, 6, 9, 12].forEach(x => Hp(x, 0, OUT)); H(2, -3, 12, 1, GL);
      [[2, -6], [13, -6]].forEach(p => { for (let y = p[1]; y <= -4; y++) Hp(p[0], y, G); Hp(p[0], p[1], GL); });
      Hp(4, -2, '#5aa9e6'); Hp(11, -2, '#4cc38a'); Hp(7, -2, '#ec5148'); Hp(8, -2, '#ec5148'); Hp(5, -1, '#7fe0ff'); Hp(10, -1, '#7fe0ff');
      /* 鳳梨身體：網格紋 */
      for (let y = -10; y <= -4; y++){ const w = y === -10 || y === -4 ? 2 : 3; for (let x = 8 - w; x < 8 + w; x++) Hp(x, y, (x + y) % 2 === 0 ? '#ffd978' : (x - y) % 4 === 0 ? GD : G); }
      Hp(6, -8, GL); Hp(6, -7, GL);
      /* 葉子 */
      [[7, -11], [8, -11], [7, -12], [8, -12], [6, -12], [9, -12], [5, -13], [10, -13], [7, -13], [8, -14], [7, -15], [4, -14], [11, -14]].forEach((p, i) => Hp(p[0], p[1], i % 3 === 0 ? '#2f7a4a' : i % 3 === 1 ? '#4cb06c' : '#7fd88f'));
    }
    g.outline(OUT);
    /* 天線燈泡、王冠尖端加一點發光 */
    if (k === 'headset') g.p(O + 12 + hx, T - 9 + hy, '#fff1b8', true);
    if (k === 'diamond') g.p(O + 6 + hx, T - 12 + hy, '#ffffff', true);
    return g.canvas();
  }

  /* Scale2x（EPX）：把像素圖放大兩倍，斜邊自動補圓，看起來細一倍又保有像素感 */
  function scale2x(src){
    const w = src.width, h = src.height, sx = src.getContext('2d').getImageData(0, 0, w, h), a = new Uint32Array(sx.data.buffer);
    const out = document.createElement('canvas'); out.width = w * 2; out.height = h * 2;
    const ox = out.getContext('2d'), od = ox.createImageData(w * 2, h * 2), o = new Uint32Array(od.data.buffer), W2 = w * 2;
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : a[y * w + x];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
      const P = a[y * w + x], A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
      let p1 = P, p2 = P, p3 = P, p4 = P;
      if (C === A && C !== D && A !== B) p1 = A;
      if (A === B && A !== C && B !== D) p2 = B;
      if (D === C && D !== B && C !== A) p3 = C;
      if (B === D && B !== A && D !== C) p4 = D;
      const k = y * 2 * W2 + x * 2; o[k] = p1; o[k + 1] = p2; o[k + W2] = p3; o[k + W2 + 1] = p4;
    }
    ox.putImageData(od, 0, 0); return out;
  }

  const cache = new Map();
  function avatar(d, pose){
    pose = pose || {};
    const key = d.sig + '|' + (pose.f || 0) + (pose.arm || 'n') + (pose.hx || 0) + (pose.hy || 0) + (pose.back ? 'b' : '') + (pose.face || 'n') + (pose.wing ? 'w' : '');
    let cv = cache.get(key);
    if (!cv){ cv = scale2x(drawAvatar(d, pose)); if (cache.size > 900) cache.clear(); cache.set(key, cv); }
    return cv;
  }

  /* ---------------- 小物件 ---------------- */
  function coinFrames(){
    const out = [];
    [9, 7, 5, 3, 1].forEach(w => {
      const g = new Grid(9, 9), x0 = (9 - w) >> 1;
      for (let y = 0; y < 9; y++){
        const half = y === 0 || y === 8 ? Math.max(0, (w >> 1) - 2) : y === 1 || y === 7 ? Math.max(0, (w >> 1) - 1) : w >> 1;
        for (let x = 4 - half; x <= 4 + half; x++) g.p(x, y, x === 4 + half || y >= 7 ? '#c98a12' : '#f0b429');
      }
      if (w >= 5){ g.p(3, 2, '#fff1b8'); g.p(3, 3, '#fff1b8'); g.p(4, 2, '#ffd978'); }
      if (w >= 7){ g.r(4, 3, 1, 3, '#c98a12'); }
      void x0; out.push(g.canvas());
    });
    return out;
  }
  /* 鳳梨：依尺寸直接畫（不是放大），菱格紋每格有亮點，左亮右暗；葉冠七片，中間有亮脈。
     w×h 建議 22×30（寵物、特效）、44×60（雕像）、16×22（地毯徽章） */
  function pineArt(w, h, face){
    const g = new Grid(w + 2, h + 2), cx = (w + 2) / 2, k = w / 22;
    const crownH = Math.round(h * .36), bt = crownH - Math.round(1.5 * k), bh = h + 1 - bt, cy = bt + bh / 2, rx = w * .37, ry = bh / 2;
    /* 葉冠：從底部中心往上、往外長，越外面越短越暗 */
    const leaves = [[-90, 1.05, '#4cc38a'], [-108, .9, '#3fae7a'], [-72, .9, '#3fae7a'], [-128, .72, '#2f8a5c'], [-52, .72, '#2f8a5c'], [-150, .52, '#277a50'], [-30, .52, '#277a50']];
    leaves.slice().reverse().forEach(L => {
      const a = L[0] * Math.PI / 180, len = (crownH + 2) * L[1], bw = 1.7 * k, bx = cx, by = bt + 2.5 * k;
      for (let t = 0; t <= len; t += .5){
        const ww = bw * (1 - t / len), lx = bx + Math.cos(a) * t, ly = by + Math.sin(a) * t;
        for (let sd = -ww; sd <= ww; sd += .5) g.p(Math.floor(lx - Math.sin(a) * sd), Math.floor(ly + Math.cos(a) * sd), sd > ww * .3 ? tone(L[2], -.18) : L[2]);
        if (t < len * .8 && L[1] > .5) g.p(Math.floor(lx), Math.floor(ly), tone(L[2], .35));
      }
    });
    /* 果身 */
    const sp = Math.max(4, Math.round(5 * k)), sl = .9;
    for (let y = 0; y < h + 2; y++) for (let x = 0; x < w + 2; x++){
      const dx = (x + .5 - cx) / rx, dy = (y + .5 - cy) / ry; if (dx * dx + dy * dy > 1) continue;
      const u = ((x - cx) + (y - cy) * sl + 400) % sp, v = ((x - cx) - (y - cy) * sl + 400) % sp;
      let col;
      const side = dx < -.3 ? 1 : dx > .38 ? -1 : 0;
      if (u < 1 || v < 1) col = side < 0 ? '#9a6410' : '#c27f12';
      else {
        col = side > 0 ? '#ffcf4a' : side < 0 ? '#d9961e' : '#f0b429';
        if (k >= 1.5 && u > sp * .3 && u < sp * .6 && v > sp * .3 && v < sp * .6) col = side < 0 ? '#f0b429' : '#ffe9a6';
      }
      if (dy > .78) col = tone(col, -.18);
      g.p(x, y, col);
    }
    /* 左上角一小塊反光 */
    const hx = Math.round(cx - rx * .55), hy = Math.round(cy - ry * .5), hs = Math.max(1, Math.round(k));
    g.r(hx, hy, hs, hs * 3, '#fff8dc'); g.r(hx + hs, hy - hs, hs, hs, '#fff8dc');
    if (face){
      const ey = Math.round(cy + ry * .05), ex = Math.max(2, Math.round(3 * k)), es = Math.max(1, Math.round(k));
      g.r(Math.round(cx - ex - es), ey, es, es + 1, OUT); g.r(Math.round(cx + ex), ey, es, es + 1, OUT);
      g.r(Math.round(cx - ex - es * 2), ey + es + 1, es + 1, es, '#f2a08f'); g.r(Math.round(cx + ex + es - 1), ey + es + 1, es + 1, es, '#f2a08f');
      g.r(Math.round(cx - es), ey + es + 1, es * 2, es, '#b5584a');
    }
    g.outline(OUT); return g.canvas();
  }
  function pineapple(face){ return pineArt(20, 28, face); }
  function star(big){
    const g = new Grid(7, 7), c = 3;
    if (big){ g.r(c, 0, 1, 7, '#ffd978', true); g.r(0, c, 7, 1, '#ffd978', true); g.r(2, 2, 3, 3, '#fff1b8', true); }
    else { g.r(c, 1, 1, 5, '#ffd978', true); g.r(1, c, 5, 1, '#ffd978', true); }
    g.p(c, c, '#ffffff', true); return g.canvas();
  }
  /* 反應小圖示（10×10，外框自動描） */
  const ICON_ART = {
    thumb: ['...ss.....', '...ss.....', '..sss.....', '..sss.....', 'bbssssssd.', 'bbsssssss.', 'bbssssssd.', 'bbsssssss.', 'bbsssssd..', '..........'],
    fire:  ['....r.....', '...rr..r..', '...rrr.rr.', '..rroorrr.', '.rrrooorr.', '.rrooyoorr', 'rrooyyyoor', 'rrooyyyoor', '.rroyyyor.', '..rrrrrr..'],
    shield:['bbbbbbbbbb', 'bwbbbbbbdb', 'bwbbwwbbdb', 'bbbbwwbbdb', 'bwwwwwwwdb', '.bbbwwbbd.', '.bbbwwbbd.', '..bbbbbd..', '...bbbd...', '....bd....'],
    drop:  ['....c.....', '....c.....', '...ccc....', '...ccc....', '..cwccc...', '.cwccccc..', '.cwccccc..', '.ccccccd..', '..ccccd...', '...ddd....'],
    laugh: ['..yyyyyy..', '.yyyyyyyy.', 'yyyyyyyyyy', 'ykkyyyykky', 'tyyyyyyyyt', 'tymmmmmmyt', 'yymwwwwmyy', 'yyymmmmyyo', '.yyyyyyyo.', '..oooooo..'],
    star:  ['....g.....', '....g.....', '...ggg....', 'gggghgggg.', '.ggghggg..', '..ggggg...', '..ggogg...', '.ggo.ogg..', '.go...og..', '.o.....o..'],
    qq:    ['..yyyyyy..', '.yyyyyyyy.', 'yyyyyyyyyy', 'ykkyyyykky', 'ytyyyyyyty', 'ytyyyyyyty', 'ytyymmyyty', 'ytymyymyto', '.tyyyyyyt.', '..oooooo..']
  };
  const ICON_PAL = {s: '#f6d2a8', d: '#d9a77a', b: '#5aa9e6', w: '#f4f1ea', r: '#ec5148', o: '#f0b429', y: '#ffd978', c: '#8fb8ff', k: '#2a1d14', m: '#b5584a', t: '#8fb8ff', g: '#ffd978', h: '#fff1b8'};
  ICON_PAL.icon_shield_d = '#1f6fb5';
  const iconCache = {};
  function icon(name){
    if (iconCache[name]) return iconCache[name];
    if (name === 'pine'){ ensure(); return (iconCache[name] = PINEF); }
    const art = ICON_ART[name] || ICON_ART.star, g = new Grid(12, 12);
    art.forEach((row, y) => row.split('').forEach((ch, x) => {
      if (ch === '.') return;
      let col = ICON_PAL[ch];
      if (name === 'shield' && ch === 'd') col = '#1f6fb5';
      if (name === 'drop' && ch === 'd') col = '#5a7fc0';
      if (name === 'star' && ch === 'o') col = '#c98a12';
      if ((name === 'laugh' || name === 'qq') && ch === 'o') col = '#d9a21f';
      g.p(x + 1, y + 1, col);
    }));
    g.outline(OUT); return (iconCache[name] = scale2x(g.canvas()));
  }
  let COIN = null, PINE = null, PINEF = null, STAR = null;
  const ensure = () => { if (!COIN){ COIN = coinFrames().map(scale2x); PINE = pineapple(false); PINEF = pineapple(true); STAR = [scale2x(star(false)), scale2x(star(true))]; } };

  return {
    STAGES, stageOf, goldOf, GOLDS, RB, dress, avatar, tone, scale2x, HAIRS, SKINS, avCode, avParts, icon, pineArt,
    /* 下面這些圖都已經是兩倍細的版本：avatar 80×80、coin 18×18、pine 22×30、star 14×14 */
    get coin(){ ensure(); return COIN; }, get pine(){ ensure(); return PINE; }, get pineFace(){ ensure(); return PINEF; }, get star(){ ensure(); return STAR; },
    /* 給畫面用的角色頭像：放大 k 倍的 canvas 元素 */
    portrait(lv, bank, k, opt){
      opt = opt || {};
      const wr = opt.wr != null && opt.wr >= 0 ? opt.wr : -1;
      const d = wr >= 0 ? dress(Math.min(wr, 13), wr >= 14 ? wr - 13 : 0, opt.a, opt.lb) : dress(stageOf(lv), goldOf(bank), opt.a, opt.lb), src = avatar(d, {face: opt.face || 'n'});
      /* 畫布用兩倍細的解析度，CSS 尺寸還是 40k */
      const cv = document.createElement('canvas'); cv.className = 'pxa'; cv.style.width = cv.style.height = 40 * k + 'px';
      k *= 2; cv.width = 40 * k; cv.height = 40 * k;
      const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; k /= 2; x.scale(2, 2);
      if (opt.lock){
        const t = document.createElement('canvas'); t.width = 80; t.height = 80; const tx = t.getContext('2d');
        tx.drawImage(src, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = '#3a3326'; tx.fillRect(0, 0, 80, 80);
        x.drawImage(t, 0, 0, 40 * k, 40 * k);
      } else {
        if (d.aura){ const gr = x.createRadialGradient(20 * k, 22 * k, 2 * k, 20 * k, 22 * k, 20 * k); gr.addColorStop(0, 'rgba(255,217,120,.55)'); gr.addColorStop(1, 'rgba(255,217,120,0)'); x.fillStyle = gr; x.fillRect(0, 0, 40 * k, 40 * k); }
        else if (d.gems){ const gr = x.createRadialGradient(20 * k, 22 * k, 2 * k, 20 * k, 22 * k, 19 * k); gr.addColorStop(0, 'rgba(127,224,255,.45)'); gr.addColorStop(1, 'rgba(127,224,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 40 * k, 40 * k); }
        if (d.stars || d.coins){ ensure(); x.drawImage(STAR[1], 4 * k, 12 * k, 7 * k, 7 * k); x.drawImage(STAR[0], 30 * k, 18 * k, 7 * k, 7 * k); }
        x.drawImage(src, 0, 0, 40 * k, 40 * k);
        if (d.pet){ ensure(); x.drawImage(PINEF, 29 * k, 24 * k, 11 * k, 15 * k); }
      }
      return cv;
    }
  };
})();
