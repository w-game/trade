'use strict';
/* =====================================================================
   台股倖存者 v7.31：每日同題賽、旺來覆盤、雲端備份
   主程式（index.html 裡那一大段）跑完才載這支，所以 G、$、LB、toast… 這裡都可以直接用。
   後端：/api/site/trade/cup、/api/site/trade/backup（wanglai-backend 的 trade_cup.py）
   ===================================================================== */

/* ---------------- 每日同題賽 ----------------
   每天中午 12 點換一題（跟開盤日一樣是中午到隔天中午），全服打同一檔波段，只比報酬率。
   一晚一次、不動身價、沒有融資和道具、不套旺來放的消息。題目由後端用日期算，前端只拿題號。 */
const CUP = {
  CAP: 10000000,
  info: null, busy: false,
  async load(){
    const j = await LB.call('/cup?id=' + encodeURIComponent(LB.dev()));
    if (!j || !j.day) throw 0;
    CUP.info = j; return j;
  },
  played(day){ const r = store.get('cup_try', null); return !!(r && r.day === day); },
  async paintHome(){
    const top = $('cupTop'), me = $('cupMe'), go = $('cupGo');
    if (!top) return;
    let j = null; try { j = await CUP.load(); } catch (_) {}
    top.textContent = '';
    if (!j){ me.textContent = '連不上排名伺服器，晚點再試'; go.disabled = true; return; }
    go.disabled = false;
    (j.rows || []).slice(0, 3).forEach((r, k) => {
      const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span');
      b.textContent = String(r.n || '').slice(0, 12); s.className = cls(+r.roi || 0); s.textContent = sgn(+r.roi || 0) + '%';
      li.appendChild(document.createTextNode(['🥇', '🥈', '🥉'][k] + ' ')); li.appendChild(b); li.appendChild(s); top.appendChild(li);
    });
    if (!(j.rows || []).length){ const li = document.createElement('li'); li.className = 'none'; li.textContent = '今晚還沒有人交卷'; top.appendChild(li); }
    const tried = CUP.played(j.day);
    if (j.me) me.textContent = '你今晚 ' + sgn(j.me.roi) + '%，第 ' + j.me.rank + ' 名（共 ' + j.n + ' 人）';
    else me.textContent = tried ? '你今晚打過了，成績沒交到（可能是中途斷線）' : '今晚 ' + j.n + ' 人交卷。一晚只有一次機會';
    go.textContent = j.me || tried ? '今晚打過了' : '開打今晚這題';
    go.disabled = !!(j.me || tried);
  },
  async start(){
    if (G || CUP.busy) return;
    if (CLOSED.now()){ CLOSED.check(); return; }
    CUP.busy = true;
    let j = null; try { j = await CUP.load(); } catch (_) {} finally { CUP.busy = false; }
    if (!j || !j.ep){ toast('連不上排名伺服器，同題賽要連得上才能打'); return; }
    if (j.me || CUP.played(j.day)){ CUP.board(); return; }
    const nick = saveNick();
    store.set('cup_try', {day: j.day, ep: j.ep});        /* 一開打就算用掉今晚這次 */
    try { hero.stop(); } catch (_) {} try { LOBBY.pause(); } catch (_) {}
    NET.stop(); NET.st = 'l';
    $('lobby').hidden = true; $('home').hidden = true; $('peerCard').hidden = true; $('fin').hidden = true;
    G = {nick, mode: 'd', hints: $('hints').checked, round: 1, cash: CUP.CAP, s0: CUP.CAP, margin: false, mUsed: false, dbl: false, amp: false, peekEnd: 0, snaps: [], caught: false, bigLot: false, pos: 0, avg: 0, costs: 0, rets: [], wins: 0, rounds: [], marks: [], log: [],
         ep: null, i: 0, playing: false, timer: null, busy: false, speed: store.get('speed', 0), streak: 0, geo: null, openI: 0, openAbove: false,
         cup: {day: j.day, ep: j.ep, roi: 0, sent: false}};
    $('newsBan').hidden = true; $('rxCount').hidden = true; $('items').textContent = '';
    try { STREAK.paint(); FEVER.check(0); paintEye(); } catch (_) {}
    $('speed').textContent = SPEEDS[G.speed][1];
    startRound();
  },
  roi(){ return Math.round((Math.max(0, G.cash) / G.s0 - 1) * 10000) / 100; },
  async submit(){
    if (!G || !G.cup || G.cup.sent) return null;
    const c = G.cup; c.sent = true; c.roi = CUP.roi();
    store.set('cup_res', {day: c.day, roi: c.roi});
    try {
      const j = await LB.call('/cup', {id: LB.dev(), n: store.get('nick', '') || '旺來', day: c.day, ep: c.ep, roi: c.roi, tr: G.rets.length,
                                      av: PROF.av || 0, lv: LV.of(PROF.xp), rb: PROF.rb | 0, sw: PROF.sw | 0, tk: CLOSED.tok()});
      if (j && j.stale) return {msg: '題目已經換成新的一天，這次成績沒算進排名'};
      if (j && j.closed) return {msg: '已經收盤，這次成績沒算進排名'};
      if (j && j.me) return {me: j.me, first: j.first};
    } catch (_) {}
    return {msg: '成績沒送到排名伺服器（連線不穩）'};
  },
  /* settle() 叫的：走完或賠光 */
  async settle(auto){
    G.busy = true; try { FX.clear(); } catch (_) {} G.peekEnd = 0;
    const roi = CUP.roi(), ep = G.ep;
    showReveal(ep, roi, G.cash - G.s0, G.cash, auto);
    $('revT').textContent = '今晚同題賽交卷，這題是';
    $('revNext').textContent = '看今晚排名';
    const ln = $('revLine'); ln.textContent = '報酬率交出去了，排名計算中⋯';
    const r = await CUP.submit();
    if (!r) return;
    ln.textContent = r.me ? '今晚第 ' + r.me.rank + ' 名' + (r.first ? '' : '（今晚已經交過，算第一次那筆）') : r.msg;
  },
  done(){
    $('rev').hidden = true;
    goHub(); CUP.board();
    try { BACKUP.after(); } catch (_) {}
  },
  async quit(){
    setPlaying(false);
    if (G.ep && G.pos && !G.busy) order(-Math.sign(G.pos), Math.abs(G.pos) / 1000, true, true);
    G.busy = true;
    const roi = CUP.roi(), p = CUP.submit();
    goHub();
    const r = await p;
    CUP.paintHome();
    toast('中途交卷：今晚報酬 ' + sgn(roi) + '%' + (r && r.me ? '，第 ' + r.me.rank + ' 名' : r && r.msg ? '。' + r.msg : ''));
  },
  /* 今晚排名 */
  async board(){
    const ov = $('cupOv'), body = $('cupBody'), note = $('cupNote');
    body.textContent = ''; note.textContent = '讀取中⋯'; ov.hidden = false; $('cupPlay').hidden = true;
    let j = null; try { j = await CUP.load(); } catch (_) {}
    if (!j){ note.textContent = '連不上排名伺服器，晚點再試'; return; }
    const mk = LB.dev().slice(0, 8);
    (j.rows || []).forEach((r, k) => {
      const tr = document.createElement('tr'); if (r.k === mk) tr.className = 'me';
      [String(k + 1), String(r.n || '').slice(0, 12), sgn(+r.roi || 0) + '%', String(r.tr | 0)].forEach((v, c) => {
        const td = document.createElement('td'); td.textContent = v; if (c === 2) td.className = 'num ' + cls(+r.roi || 0); tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    $('cupPlay').hidden = !!(j.me || CUP.played(j.day) || G);
    note.textContent = (j.me ? '你第 ' + j.me.rank + ' 名，' + sgn(j.me.roi) + '%。' : '') + '今晚 ' + j.n + ' 人交卷，每天中午 12 點換題。只比報酬率，不動身價。';
    CUP.paintHome();
  }
};

/* ---------------- 旺來覆盤 ----------------
   每關結算時，在圖上標出收盤站回／跌破生命線的那幾根，配兩三句白話。
   只描述圖上發生了什麼，不教你下一步怎麼做。 */
const REVIEW = {
  crosses(ep, a, b){
    const out = [], g = ep.g; if (!g) return out;
    for (let i = Math.max(1, a); i <= b; i++){
      if (g[i] == null || g[i - 1] == null) continue;
      const was = ep.c[i - 1] >= g[i - 1], now = ep.c[i] >= g[i];
      if (was !== now) out.push({i, up: now});
    }
    return out;
  },
  /* 那一根往前看 7 根，幾條均線（含生命線）是往上走的 */
  bends(ep, i){
    let n = 0; const k = 7, lines = ep.ma.map(m => m[0]).concat(ep.g ? [ep.g] : []);
    lines.forEach(arr => { if (i - k >= 0 && arr[i] != null && arr[i - k] != null && arr[i] > arr[i - k]) n++; });
    return n;
  },
  show(ep, marks, end){
    const box = $('revWl'), ul = $('revWlL'), a = $('revWlA');
    ul.textContent = '';
    if (!ep || !ep.g){ box.hidden = true; return null; }
    const life = ep.m === 'i' ? '長均線' : '生命線', s0 = ep.lead - 1, day = i => i - s0;
    const all = REVIEW.crosses(ep, Math.max(1, s0 - 40), end), mine = all.filter(c => c.i > s0);
    const say = t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); };
    const up = mine.filter(c => c.up).length, dn = mine.length - up;
    if (!mine.length){
      const above = ep.c[end] >= ep.g[end];
      say('這關收盤一直在' + life + (above ? '上面' : '下面') + '，沒有穿過去。');
    } else {
      say('這關收盤' + [up ? '站回' + life + ' ' + up + ' 次' : '', dn ? (up ? '、' : '') + '跌破' + (up ? '' : life) + ' ' + dn + ' 次' : ''].join('') + '，圖上黃框標的就是。');
      /* 穿過之後 20 根內，價格往同一個方向最多走了多少 */
      let best = null;
      mine.forEach(c => {
        const p0 = ep.c[c.i], stop = Math.min(end, c.i + 20); let m = 0;
        for (let i = c.i + 1; i <= stop; i++){ const d = (ep.c[i] / p0 - 1) * 100 * (c.up ? 1 : -1); if (d > m) m = d; }
        if (!best || m > best.m) best = {c, m};
      });
      if (best && best.m >= 3){
        let t = '第 ' + day(best.c.i) + ' 根' + (best.c.up ? '站回' : '跌破') + '之後，20 根內最多' + (best.c.up ? '漲了 ' : '跌了 ') + best.m.toFixed(1) + '%';
        if (best.c.up && ep.m !== 'i') t += '；那一根有 ' + REVIEW.bends(ep, best.c.i) + ' 條均線往上彎（含生命線）';
        say(t + '。');
      }
    }
    /* 你的出手和這些位置的距離 */
    const opens = (marks || []).filter(m => m.o && m.i > s0 - 1), closes = (marks || []).filter(m => m.c);
    if (!opens.length && !closes.length) say('這關你沒有出手。');
    else {
      let t = '';
      if (opens.length){
        const f = opens[0], near = all.filter(c => c.i <= f.i).pop();
        t = '你第一次出手在第 ' + day(f.i) + ' 根（' + (f.s > 0 ? '買進' : '放空') + '）';
        if (near) t += '，前一次' + (near.up ? '站回' : '跌破') + '在 ' + (f.i - near.i === 0 ? '同一根' : (f.i - near.i) + ' 根前');
        t += '，當時價格在' + life + (ep.c[f.i] >= ep.g[f.i] ? '上面' : '下面');
      }
      if (closes.length){
        const w = closes.filter(m => (m.r || 0) > 0).length;
        t += (t ? '；' : '') + '平倉 ' + closes.length + ' 筆，' + w + ' 筆賺錢';
      }
      say(t + '。');
    }
    a.href = COURSE_URL; a.textContent = '想多懂' + (ep.m === 'i' ? '均線' : '生命線') + '：台股生命線課程 ›';
    box.hidden = false;
    return all;
  }
};

/* ---------------- 雲端備份 ----------------
   想保留資料的人自己選要不要開。開了才會把這台的存檔（身價、等級、成就、設定…）送到後端，
   用一組 12 碼的備份碼存；換手機時在新的那台輸入備份碼就能拿回來。沒有帳號密碼，備份碼就是鑰匙。 */
const BACKUP = {
  ABC: '23456789ABCDEFGHJKMNPQRSTUVWXYZ',
  SKIP: ['tg_api', 'tg_admin', 'tg_bk_code', 'tg_bk_on', 'tg_bk_asked', 'tg_bk_at'],
  code(){ return store.get('bk_code', ''); },
  on(){ return !!store.get('bk_on', false) && !!BACKUP.code(); },
  fmt(c){ return String(c || '').replace(/(.{4})(?=.)/g, '$1-'); },
  clean(v){ const c = String(v || '').replace(/[\s-]/g, '').toUpperCase(); return /^[2-9A-HJKMNP-Z]{12}$/.test(c) ? c : ''; },
  newCode(){ const b = crypto.getRandomValues(new Uint8Array(12)); return Array.from(b, x => BACKUP.ABC[x % BACKUP.ABC.length]).join(''); },
  pack(){
    const o = {};
    for (let i = 0; i < localStorage.length; i++){
      const k = localStorage.key(i);
      if (k && k.indexOf('tg_') === 0 && BACKUP.SKIP.indexOf(k) < 0) o[k] = localStorage.getItem(k);
    }
    return JSON.stringify({v: 1, at: Date.now(), d: o});
  },
  async put(force){
    if (!BACKUP.on()) return false;
    const last = store.get('bk_at', 0) || 0;
    if (!force && Date.now() - last < 60000) return false;
    try { saveProf(); } catch (_) {}
    const j = await LB.call('/backup', {act: 'put', code: BACKUP.code(), id: LB.dev(), n: store.get('nick', '') || '旺來', data: BACKUP.pack()});
    if (j && j.ok){ store.set('bk_at', Date.now()); BACKUP.paint(); return true; }
    return false;
  },
  /* 打完一場、回首頁或大廳的時候：開了就順手備份；還沒問過就問一次 */
  after(){
    if (BACKUP.on()){ BACKUP.put().catch(() => {}); return; }
    if (store.get('bk_asked', 0) || !(PROF.games > 0)) return;
    store.set('bk_asked', 1);
    setTimeout(() => {
      if (G) return;
      SPOP.open('雲端備份', '想把存檔備份到雲端嗎？\n\n開了之後，身價、等級、成就會存一份在旺來的伺服器，換手機或清掉瀏覽器資料時，用一組備份碼就能拿回來。\n\n不開也能照常玩，存檔只留在這台。之後隨時可以在首頁的「雲端備份」打開或關掉。',
        null, [['先不要', 'btn-o'], ['開啟備份', 'btn-g', () => BACKUP.enable()]]);
      S3$('spP').style.whiteSpace = 'pre-line';
    }, 600);
  },
  async enable(){
    if (!BACKUP.code()) store.set('bk_code', BACKUP.newCode());
    store.set('bk_on', true); store.set('bk_asked', 1);
    let ok = false; try { ok = await BACKUP.put(true); } catch (_) {}
    BACKUP.open(ok ? '備份開好了，第一份已經存上去。' : '備份打開了，但這次沒連上伺服器，下次打完會再試。');
  },
  async disable(){
    const c = BACKUP.code();
    store.set('bk_on', false); store.set('bk_at', 0);
    if (c){ try { await LB.call('/backup', {act: 'del', code: c}); } catch (_) {} }
    store.set('bk_code', '');
    BACKUP.open('備份關掉了，雲端那份也刪了。存檔只留在這台。');
  },
  async restore(){
    const c = BACKUP.clean($('bkIn').value);
    if (!c){ BACKUP.say('備份碼是 12 個英文字母和數字，再對一次'); return; }
    BACKUP.say('讀取中⋯');
    let j = null; try { j = await LB.call('/backup', {act: 'get', code: c}); } catch (_) {}
    if (!j){ BACKUP.say('連不上伺服器，晚點再試'); return; }
    if (!j.ok){ BACKUP.say('找不到這組備份碼的存檔'); return; }
    let o = null; try { o = JSON.parse(j.data); } catch (_) {}
    if (!o || !o.d){ BACKUP.say('這份備份讀不出來'); return; }
    const when = new Date((j.at || 0) * 1000), d = o.d;
    let bank = ''; try { const p = JSON.parse(d.tg_prof || 'null'); if (p && p.bank != null) bank = '，身價 ' + money(p.bank); } catch (_) {}
    SPOP.open('拿回存檔', '找到「' + String(j.n || '').slice(0, 12) + '」的存檔（' + (when.getMonth() + 1) + '/' + when.getDate() + ' ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0') + ' 存的' + bank + '）。\n\n拿回來會蓋掉這台現在的存檔，蓋掉就回不來了。',
      null, [['取消', 'btn-o'], ['蓋掉並拿回', 'btn-g', () => BACKUP.apply(d, c)]]);
    S3$('spP').style.whiteSpace = 'pre-line';
  },
  apply(d, c){
    const keep = {}; BACKUP.SKIP.forEach(k => { const v = localStorage.getItem(k); if (v != null) keep[k] = v; });
    const rm = []; for (let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); if (k && k.indexOf('tg_') === 0) rm.push(k); }
    rm.forEach(k => localStorage.removeItem(k));
    Object.keys(keep).forEach(k => localStorage.setItem(k, keep[k]));
    Object.keys(d).forEach(k => { if (k.indexOf('tg_') === 0 && BACKUP.SKIP.indexOf(k) < 0) localStorage.setItem(k, String(d[k])); });
    /* 拿回來之後這台就接著用同一組備份碼 */
    store.set('bk_code', c); store.set('bk_on', true); store.set('bk_asked', 1); store.set('bk_at', Date.now());
    BACKUP.reloading = true;
    location.reload();
  },
  say(t){ const e = $('bkMsg'); if (e) e.textContent = t; },
  paint(){
    const b = $('bkBtn'), st = $('bkSt'); if (b && st){ const on = BACKUP.on(); b.classList.toggle('on', on); st.textContent = on ? '開' : '關'; b.setAttribute('aria-label', '雲端備份：' + (on ? '開' : '關')); }
  },
  open(msg){
    const on = BACKUP.on();
    $('bkState').textContent = on ? '開著。打完一場或離開時會自動存一份。' : '關著。存檔只留在這台。';
    $('bkCode').hidden = !on; $('bkCodeV').textContent = on ? BACKUP.fmt(BACKUP.code()) : '';
    const at = store.get('bk_at', 0);
    $('bkAt').textContent = on && at ? '上次備份 ' + new Date(at).toLocaleString('zh-TW', {hour12: false}) : '';
    $('bkOn').hidden = on; $('bkOff').hidden = !on; $('bkNow').hidden = !on;
    BACKUP.say(msg || ''); $('bkIn').value = '';
    $('bkOv').hidden = false; BACKUP.paint();
  }
};

/* ---------------- 接線 ---------------- */
$('cupGo').onclick = () => { UI.hub = 'home'; CUP.start(); };
$('cupRank').onclick = () => CUP.board();
$('lbCup').onclick = () => CUP.board();
$('cupPlay').onclick = () => { $('cupOv').hidden = true; if (!$('lobby').hidden) UI.hub = 'lobby'; else UI.hub = 'home'; CUP.start(); };
$('cupX').onclick = () => { $('cupOv').hidden = true; };
$('cupOv').addEventListener('click', e => { if (e.target.id === 'cupOv') $('cupOv').hidden = true; });
$('bkBtn').onclick = () => BACKUP.open();
$('bkX').onclick = () => { $('bkOv').hidden = true; };
$('bkOv').addEventListener('click', e => { if (e.target.id === 'bkOv') $('bkOv').hidden = true; });
$('bkOn').onclick = () => BACKUP.enable();
$('bkOff').onclick = () => SPOP.open('關掉雲端備份', '關掉會把雲端那份刪掉，這台的存檔不受影響。', null, [['取消', 'btn-o'], ['關掉並刪除', 'btn-o', () => BACKUP.disable()]]);
$('bkNow').onclick = async () => { BACKUP.say('備份中⋯'); let ok = false; try { ok = await BACKUP.put(true); } catch (_) {} BACKUP.open(ok ? '剛剛存好了。' : '這次沒存上去，等幾秒再試'); };
$('bkCopy').onclick = () => { const t = BACKUP.fmt(BACKUP.code()); try { navigator.clipboard.writeText(t).then(() => toast('備份碼複製好了'), () => toast(t)); } catch (_) { toast(t); } };
$('bkGet').onclick = () => BACKUP.restore();
BACKUP.paint();
setTimeout(() => CUP.paintHome(), 800);
