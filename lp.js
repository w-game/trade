/* =====================================================================
   拯救龍婆（全服共同任務）
   故事：1990 年大盤從 12682 跌到 2485，龍婆拿出畢生積蓄借給身邊的人，結果全沒了，
         被她救的人紛紛棄她而去，她就卡在那一年，像被石化了一樣。幾十年後一群勇者回來，一起把指數推回 12682。
   開關在後端（trade_room.py 的 _LP_OPEN）：伺服器說 open 才會對玩家出現。
   還沒開放時只有管理者看得到，而且是「試看」：數字只存在這台裝置，不送伺服器、不扣錢。
   規則（數字都由伺服器決定，這裡只是照著顯示）：
     一點＝20 億；每人每天第一次還，數字多跳 1 點
     每天最多還身價的 10%，不超過 2000 億；還到當天上限的一半，那天就算「有還」
   獎勵：還過錢→稱號「龍婆的恩人」＋表情「．．．」；有還滿 5 天→龍紋光環；貢獻榜前十名→燈泡表情；
         推過終點的人→稱號「最後一棒」；數字每過 4000/6000/8000/10000/12000 全服每人一個時光沙漏；
         回到 12682→所有人拿到預知能力（每天一次，偷看後面 5 根，3 秒）
   ===================================================================== */
const LP$ = id => document.getElementById(id);

const RESCUE = {
  BASE: 2485, GOAL: 12682, MS: [4000, 6000, 8000, 10000, 12000], DAYS: 5,
  st: null, me: null, seq: -1, busy: false, getting: false, fails: 0, pollT: 0, atHer: false,
  bumpT: -9e9, coinT: -9e9, wantStory: false, wantDone: false, _sim: null,

  adm(){ try { return ADM.on(); } catch (_) { return false; } },
  live(){ return !!(RESCUE.st && RESCUE.st.open); },              /* 對所有玩家開放了沒 */
  demo(){ return !RESCUE.live() && RESCUE.adm(); },               /* 管理者試看 */
  on(){ return RESCUE.live() || RESCUE.adm(); },
  key(){ try { return LB.dev().slice(0, 8); } catch (_) { return ''; } },
  day(){ return Math.floor((Date.now() + 8 * 3600e3 - 12 * 3600e3) / 86400e3); },   /* 一個晚上算一天：台北中午到隔天中午 */

  /* ---------- 試看用的假資料（只有管理者、只存在這台） ---------- */
  sim(){
    if (!RESCUE._sim){
      const d = {open: false, pt: 635, heads: 35, money: 600 * 2e9, n: 35, done: null, point: 2e9, daymax: 2e11, pct: .1, min: 1e4, f: 0, ms: 0, doneSeen: 0,
                 top: [{k: 'demo0001', n: '示範大戶', amt: 4.2e11, d: 3}, {k: 'demo0002', n: '示範二號', amt: 2.6e11, d: 2}, {k: 'demo0003', n: '示範三號', amt: 9e10, d: 4}, {k: 'demo0004', n: '示範新手', amt: 3e5, d: 5}],
                 me: {total: 0, heads: 0, days: 0, today: 0, ok: 0, rank: 0, day: 0}};
      let s = null; try { s = store.get('lp_sim', null); } catch (_) {}
      RESCUE._sim = Object.assign(d, s && typeof s === 'object' ? s : {});
    }
    return RESCUE._sim;
  },
  simSave(){ try { store.set('lp_sim', RESCUE._sim); } catch (_) {} },
  simSet(v){
    const s = RESCUE.sim(), span = RESCUE.GOAL - RESCUE.BASE, pv = RESCUE.val(), wd = !!s.done;
    if (v == null){ RESCUE._sim = null; try { store.set('lp_sim', null); } catch (_) {} toast('試看的數字歸零了'); RESCUE.after(null, null); return; }
    s.pt = Math.max(0, Math.min(span, v - RESCUE.BASE)); s.money = Math.max(0, s.pt - s.heads) * s.point;
    if (s.pt >= span && !s.done) s.done = {k: RESCUE.key(), n: store.get('nick', '') || '旺來', at: Math.floor(Date.now() / 1000)};
    RESCUE.simSave(); RESCUE.after(pv, wd);
  },

  S(){ return RESCUE.live() ? RESCUE.st : RESCUE.demo() ? RESCUE.sim() : null; },
  M(){ const z = {total: 0, heads: 0, days: 0, today: 0, ok: 0, rank: 0};
    if (RESCUE.live()) return RESCUE.me || z;
    if (!RESCUE.demo()) return z;
    const m = RESCUE.sim().me; if (m.day !== RESCUE.day()){ m.day = RESCUE.day(); m.today = 0; m.ok = 0; } return m; },
  val(){ const s = RESCUE.S(); return s ? Math.min(RESCUE.GOAL, RESCUE.BASE + (+s.pt || 0)) : RESCUE.BASE; },
  frac(){ return Math.max(0, Math.min(1, (RESCUE.val() - RESCUE.BASE) / (RESCUE.GOAL - RESCUE.BASE))); },
  done(){ const s = RESCUE.S(); return !!(s && s.done); },
  msCount(){ const v = RESCUE.val(); return RESCUE.MS.filter(x => v >= x).length; },
  /* 我拿到的標記：1 還過錢、2 光環、4 前十名、8 最後一棒 */
  flags(){ try { return RESCUE.live() ? (PROF.lpF | 0) : RESCUE.demo() ? (RESCUE.sim().f | 0) : 0; } catch (_) { return 0; } },
  /* 大廳畫龍婆用：沒開放回 null */
  view(){
    if (!RESCUE.on()) return null;
    return {v: RESCUE.val(), k: RESCUE.frac(), ms: RESCUE.msCount(), done: RESCUE.done(), bumpT: RESCUE.bumpT, coinT: RESCUE.coinT};
  },

  /* ---------- 跟伺服器拿現在的數字 ---------- */
  async poll(me){
    if (RESCUE.getting) return; RESCUE.getting = true;
    try {
      if (!API_BASE || (!API_TEST && !/^https?:$/.test(location.protocol))) throw 0;
      const q = '?since=' + Math.max(0, RESCUE.seq) + (me ? '&me=1&id=' + encodeURIComponent(LB.dev()) : '');
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000);
      let j = null;
      try { const r = await fetch(API_BASE + '/lp' + q, {cache: 'no-store', signal: ac.signal}); if (r.ok) j = await r.json(); } finally { clearTimeout(t); }
      if (j && j.ok){ RESCUE.fails = 0; RESCUE.take(j); } else RESCUE.fails++;
    } catch (_) { RESCUE.fails++; }
    RESCUE.getting = false;
  },
  loop(){
    clearTimeout(RESCUE.pollT);
    const gap = RESCUE.live() ? (RESCUE.done() ? 120000 : 20000) : RESCUE.st ? 300000 : 30000;
    RESCUE.pollT = setTimeout(async () => { try { if (!document.hidden && !RESCUE.inGame()) await RESCUE.poll(false); } catch (_) {} RESCUE.loop(); }, gap);
  },
  inGame(){ try { return !!G && !LP$('game').hidden; } catch (_) { return false; } },
  take(j){
    const first = RESCUE.seq < 0, was = RESCUE.live(), pv = was ? RESCUE.val() : null, wd = was ? RESCUE.done() : null;
    if (!j.open){ RESCUE.st = {open: false}; RESCUE.paint(); return; }
    RESCUE.st = j; if (j.me) RESCUE.me = j.me;
    /* 別人剛還的：跳一行。第一次進來不補播以前的 */
    if (!first && !RESCUE.inGame()){ const k = RESCUE.key(), f = (j.feed || []).filter(x => x.i > RESCUE.seq && x.k !== k).pop(); if (f) try { toast((f.n || '有人') + ' 還了 ' + money(f.amt)); } catch (_) {} }
    RESCUE.seq = j.seq | 0;
    RESCUE.after(pv, wd);
  },
  /* 數字變了之後：標記、里程碑、完成、畫面 */
  after(pv, wd){
    const s = RESCUE.S(); if (!s){ RESCUE.paint(); return; }
    const live = RESCUE.live(), v = RESCUE.val(), m = RESCUE.M(), k = RESCUE.key();
    if (pv != null && v > pv + 1e-6) RESCUE.bumpT = performance.now();
    /* 標記 */
    let f = 0;
    if (live && !RESCUE.me) f |= (PROF.lpF | 0) & 3; else { if (m.total > 0) f |= 1; if (m.days >= RESCUE.DAYS) f |= 2; }
    if ((f & 1) && (s.top || []).some(t => t.k === k)) f |= 4;
    if (s.done && s.done.k === k) f |= 8;
    if (live){ if ((PROF.lpF | 0) !== f){ const got = f & ~(PROF.lpF | 0); PROF.lpF = f; saveProf(); RESCUE.got(got); } }
    else { const got = f & ~(s.f | 0); s.f = f; RESCUE.simSave(); RESCUE.got(got); }
    /* 里程碑：全服每人一個時光沙漏（交易中先不吵，下次再發） */
    if (!RESCUE.inGame()){
      const n = RESCUE.msCount(), had = live ? (PROF.lpMs | 0) : (s.ms | 0);
      if (n > had){
        const add = n - had;
        if (live){ PROF.items.glass = Math.min(99, (PROF.items.glass | 0) + add); PROF.lpMs = n; saveProf(); } else { s.ms = n; RESCUE.simSave(); }
        setTimeout(() => { try { toast('龍婆的數字過 ' + RESCUE.MS[n - 1] + ' 了，全服每人' + (add > 1 ? ' ' + add + ' 個' : '一個') + '時光沙漏' + (live ? '' : '（試看，沒有真的發）')); SFX.unlock(); } catch (_) {} }, 900);
      } else if (n < had && !live){ s.ms = n; RESCUE.simSave(); }
    }
    /* 完成：每個人看一次結尾 */
    if (RESCUE.done()){
      if (!RESCUE.doneShown && (live ? !(PROF.lpDone | 0) : !(s.doneSeen | 0))) RESCUE.wantDone = true;
    } else if (!live){ s.doneSeen = 0; RESCUE.doneShown = false; }
    if (live && !RESCUE.done() && !RESCUE.storyShown && !store.get('lp_story', 0)) RESCUE.wantStory = true;
    RESCUE.paint(); RESCUE.tryStory();
  },
  got(bits){
    if (!bits) return;
    const L = [];
    if (bits & 1) L.push('稱號「龍婆的恩人」、新表情「．．．」');
    if (bits & 2) L.push('龍紋光環');
    if (bits & 4) L.push('燈泡表情（貢獻榜前十名）');
    if (bits & 8) L.push('稱號「最後一棒」');
    if (L.length) setTimeout(() => { try { toast('拿到了：' + L.join('、')); SFX.unlock(); } catch (_) {} }, 1800);
  },
  /* 現在適不適合跳動畫：不在交易、沒有其他整頁的東西蓋著 */
  idle(){
    try {
      if (RESCUE.inGame() || !LP$('lpStoryOv').hidden) return false;
      if (!store.get('intro_seen', 0)) return false;
      return ['closed', 's3', 'swan', 'hotfix', 'intro', 's3Pop', 'arena', 'lpOv'].every(id => { const e = LP$(id); return !e || e.hidden; });
    } catch (_) { return false; }
  },
  tryStory(){
    if (!RESCUE.wantStory && !RESCUE.wantDone) return;
    if (!RESCUE.idle()){ clearTimeout(RESCUE.storyT); RESCUE.storyT = setTimeout(RESCUE.tryStory, 2500); return; }
    if (RESCUE.wantDone){ RESCUE.wantDone = false; RESCUE.wantStory = false; RESCUE.doneShown = true; LPSTORY.play('done'); }
    else { RESCUE.wantStory = false; RESCUE.storyShown = true; try { store.set('lp_story', 1); } catch (_) {} LPSTORY.play('intro'); }
  },

  /* ---------- 還錢 ---------- */
  limits(){
    const s = RESCUE.S() || {}, m = RESCUE.M(), bank = Math.floor(netBank()), today = Math.max(0, +m.today || 0);   /* 金額不能用 | 0，超過 21 億會壞掉 */
    const cap = Math.min(Math.floor((bank + today) * (s.pct || .1)), s.daymax || 2e11), left = Math.max(0, Math.min(cap - today, bank));
    return {bank, today, cap, left, half: Math.max(0, Math.ceil(cap / 2) - today), min: s.min || 1e4, ok: !!m.ok};
  },
  async give(amt){
    if (RESCUE.busy || RESCUE.inGame() || RESCUE.done()) return;
    const L = RESCUE.limits(); amt = Math.floor(Math.min(amt, L.left));
    if (!(amt >= L.min)){ toast(L.today > 0 ? '今天還滿了，明天再來' : '身價要十萬以上才能還'); return; }
    if (RESCUE.demo()) return RESCUE.simGive(amt, L);
    if (RESCUE.adm()){ toast('管理者帳號不算在裡面'); return; }
    RESCUE.busy = true; RESCUE.paintPanel();
    try {
      const j = await LB.call('/lp', {id: LB.dev(), n: store.get('nick', '') || '無名氏', amt, bank: L.bank, tk: CLOSED.tok()});
      if (j && j.closed){ RESCUE.busy = false; CLOSED.kick(); return; }
      if (j && j.ok){
        PROF.bank -= j.amt; PROF.lpKeep = Math.max(0, +PROF.lpKeep || 0) + j.amt; PROF.lpAll = Math.max(0, +PROF.lpAll || 0) + j.amt; saveProf();
        try { LB.push(); paintMine(); } catch (_) {}
        const pv = RESCUE.val(), wd = RESCUE.done(); RESCUE.st = Object.assign({open: true}, j); if (j.me) RESCUE.me = j.me; RESCUE.seq = Math.max(RESCUE.seq, j.seq | 0);
        RESCUE.thanks(j.amt, RESCUE.val() - pv, j.last); RESCUE.after(pv, wd);
      } else {
        const why = j && j.why;
        if (j && j.pt != null){ const pv = RESCUE.val(), wd = RESCUE.done(); RESCUE.st = Object.assign({}, RESCUE.st, j, {ok: true}); RESCUE.after(pv, wd); }
        toast(why === 'cap' ? '今天還滿了，明天再來' : why === 'norow' ? '先打完一場，再來還' : why === 'done' ? '數字已經回到 12682，不用再還了' : why === 'off' ? '現在還不能還' : '沒還成功，等一下再試');
      }
    } catch (_) { toast('連不上，等一下再試'); }
    RESCUE.busy = false; RESCUE.paintPanel();
  },
  simGive(amt, L){
    const s = RESCUE.sim(), m = RESCUE.M(), span = RESCUE.GOAL - RESCUE.BASE, pv = RESCUE.val(), wd = !!s.done, head = m.today > 0 ? 0 : 1;
    m.today += amt; m.total += amt; m.heads += head; if (!m.ok && m.today * 2 >= L.cap){ m.ok = 1; m.days++; }
    s.money += amt; s.heads += head; if (!m.total || m.total === amt) s.n++;
    const before = s.pt; s.pt = Math.min(span, s.pt + amt / s.point + head);
    const k = RESCUE.key(); s.top = s.top.filter(t => t.k !== k).concat([{k, n: store.get('nick', '') || '旺來', amt: m.total, d: m.days}]).sort((a, b) => b.amt - a.amt).slice(0, 10);
    m.rank = s.top.findIndex(t => t.k === k) + 1;
    const last = before < span && s.pt >= span; if (last) s.done = {k, n: store.get('nick', '') || '旺來', at: Math.floor(Date.now() / 1000)};
    RESCUE.simSave(); RESCUE.thanks(amt, RESCUE.val() - pv, last, true); RESCUE.after(pv, wd);
  },
  thanks(amt, dv, last, demo){
    RESCUE.coinT = performance.now();
    try { SFX.tone(660, 0, .07, 'square', .04, 990); SFX.tone(990, .08, .12, 'square', .04, 1320); } catch (_) {}
    const d = dv >= 10 ? Math.round(dv) : dv >= 1 ? Math.round(dv * 10) / 10 : Math.round(dv * 1000) / 1000;
    toast(last ? '最後一棒！數字回到 12682 了' : '還了 ' + money(amt) + '，數字 +' + d + (demo ? '（試看，不扣錢）' : ''));
  },

  /* ---------- 預知能力：數字回到 12682 之後所有人都有。每天一次，偷看後面 5 根，3 秒 ---------- */
  seeOk(){ try { return RESCUE.done() && !!G && !G.duel && !G.cup; } catch (_) { return false; } },
  seeLeft(){ return store.get('lp_see', 0) === RESCUE.day() ? 0 : 1; },
  seeUsable(){ try { return RESCUE.seeOk() && RESCUE.seeLeft() > 0 && !G.busy && !!G.ep && G.i < G.ep.n - 1 && !(G.peekEnd > G.i); } catch (_) { return false; } },
  see(){
    if (!RESCUE.seeOk()) return;
    if (!RESCUE.seeLeft()){ toast('預知今天用過了，明天再來'); return; }
    if (!RESCUE.seeUsable()) return;
    store.set('lp_see', RESCUE.day());
    try { setPlaying(false); } catch (_) {}
    const g = G, end = Math.min(g.ep.n - 1, g.i + 5), at = g.i, rd = g.round; g.peekEnd = end; g.lpSee = end;
    toast('預知：後面 ' + (end - at) + ' 根給你看 3 秒'); try { SFX.unlock(); } catch (_) {}
    try { render(); } catch (_) {}
    setTimeout(() => { try { if (G === g && g.round === rd && g.peekEnd === end){ g.peekEnd = 0; g.lpSee = 0; render(); } } catch (_) {} }, 3000);
  },
  /* 交易畫面的道具列多一顆「預知」 */
  bagBtn(box){
    if (!RESCUE.seeOk()) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'bagSee'; b.title = '預知：每天一次，偷看後面 5 根，3 秒';
    const i = document.createElement('i'); i.className = 'lp-eye'; b.appendChild(i); b.appendChild(document.createTextNode('預知'));
    const n = document.createElement('b'); b.appendChild(n); b.onclick = () => RESCUE.see(); box.appendChild(b);
  },
  bagPaint(){ const b = LP$('bagSee'); if (!b) return; b.lastChild.textContent = '×' + RESCUE.seeLeft(); b.disabled = !RESCUE.seeUsable(); },

  /* ---------- 畫面 ---------- */
  open(atHer){
    if (!RESCUE.on()) return;
    RESCUE.atHer = !!atHer; LP$('lpOv').hidden = false; LP$('lpOv').scrollTop = 0; RESCUE.paintPanel();
    if (RESCUE.live()) RESCUE.poll(true);
  },
  close(){ LP$('lpOv').hidden = true; },
  paint(){
    const c = LP$('lpCard'); if (!c) return;
    const on = RESCUE.on(); c.hidden = !on; if (!on){ LP$('lpOv').hidden = true; return; }
    const s = RESCUE.S() || {}, done = RESCUE.done();
    LP$('lpCv').textContent = Math.floor(RESCUE.val()); LP$('lpCb').style.width = (RESCUE.frac() * 100).toFixed(1) + '%';
    LP$('lpCs').textContent = done ? '數字回到 12682，龍婆回來了' : (s.n | 0) + ' 個人回來還錢了，目標 12682';
    if (!LP$('lpOv').hidden) RESCUE.paintPanel();
  },
  paintPanel(){
    const s = RESCUE.S(); if (!s) return;
    const v = RESCUE.val(), done = RESCUE.done(), m = RESCUE.M(), k = RESCUE.key(), demo = RESCUE.demo();
    LP$('lpV').textContent = Math.floor(v); LP$('lpBar').style.width = (RESCUE.frac() * 100).toFixed(1) + '%';
    LP$('lpSt').textContent = done ? '數字回到 12682 了。' + (s.done && s.done.n ? '最後一棒：' + s.done.n : '') : '還差 ' + Math.ceil(RESCUE.GOAL - v) + ' 點。全服 ' + (s.n | 0) + ' 個人回來，一共還了 ' + money(s.money || 0);
    LP$('lpMe').textContent = m.total > 0 ? '你還了 ' + money(m.total) + (m.rank ? '，排第 ' + m.rank + ' 名' : '') + '。有還的天數 ' + Math.min(m.days, 99) + ' / ' + RESCUE.DAYS + (m.days >= RESCUE.DAYS ? '（光環拿到了）' : '') : '你還沒還過。';
    /* 還錢的按鈕：要走到她面前才有 */
    const g = LP$('lpGive'), tip = LP$('lpTip'), b1 = LP$('lpG1'), b2 = LP$('lpG2');
    g.hidden = done || !RESCUE.atHer; LP$('lpFar').hidden = done || RESCUE.atHer;
    if (!g.hidden){
      const L = RESCUE.limits(), can = L.left >= L.min && !RESCUE.busy, a1 = Math.max(L.half, L.min);
      b1.hidden = L.ok || !(L.half > 0) || a1 >= L.left; b1.disabled = !can; b2.disabled = !can;
      b1.textContent = '還 ' + money(a1); b1.onclick = () => RESCUE.give(a1);
      b2.textContent = can ? '還到今天上限　' + money(L.left) : RESCUE.busy ? '還錢中…' : L.today > 0 ? '今天還滿了，明天再來' : '身價要十萬以上才能還'; b2.onclick = () => RESCUE.give(L.left);
      tip.textContent = (b1.hidden ? '' : '上面那顆還完，今天就算有還。') + '今天最多 ' + money(L.cap) + (L.today > 0 ? '，已經還了 ' + money(L.today) : '') + '。' + (demo ? '（試看：不會真的扣錢）' : '');
    }
    const ol = LP$('lpTop'); ol.textContent = '';
    (s.top || []).forEach((t, i) => { const li = document.createElement('li'), a = document.createElement('i'), b = document.createElement('b'), c = document.createElement('span');
      a.textContent = i + 1; b.textContent = t.n || '無名氏'; c.textContent = money(t.amt); if (t.k === k) li.className = 'me'; li.appendChild(a); li.appendChild(b); li.appendChild(c); ol.appendChild(li); });
    LP$('lpNo').hidden = !!(s.top || []).length;
    LP$('lpAdm').hidden = !demo; LP$('lpRead').hidden = !RESCUE.adm() || done;
  },

  init(){
    if (RESCUE.inited) return; RESCUE.inited = true;
    const st = document.createElement('style'); st.textContent = RESCUE.CSS; document.head.appendChild(st);
    /* 首頁的卡片：放在雲端備份下面 */
    const card = document.createElement('button'); card.type = 'button'; card.className = 'lpcard'; card.id = 'lpCard'; card.hidden = true;
    card.innerHTML = '<span class="lp-ic" aria-hidden="true"><i></i><i></i></span><span class="lp-tx"><b>拯救龍婆</b><small id="lpCs"></small><span class="lp-bar"><i id="lpCb"></i></span></span><span class="lp-cv"><b id="lpCv">2485</b><small>/ 12682</small></span>';
    const bk = LP$('bkBtn'); if (bk && bk.parentNode) bk.parentNode.insertBefore(card, bk.nextSibling);
    card.onclick = () => RESCUE.open(false);
    /* 任務視窗 */
    const ov = document.createElement('div'); ov.id = 'lpOv'; ov.hidden = true;
    ov.innerHTML = '<div class="lp-card" role="dialog" aria-label="拯救龍婆"><h3>拯救龍婆</h3><p class="lp-sub">需要各位交易大神們，讓龍婆走出陰霾</p>'
      + '<div class="lp-num"><b id="lpV">2485</b><span>/ 12682</span></div><div class="lp-bar big"><i id="lpBar"></i><em style="left:14.9%"></em><em style="left:34.5%"></em><em style="left:54.1%"></em><em style="left:73.7%"></em><em style="left:93.3%"></em></div>'
      + '<p class="lp-st" id="lpSt"></p><p class="lp-me" id="lpMe"></p>'
      + '<div class="lp-give" id="lpGive"><button type="button" class="btn-g" id="lpG1"></button><button type="button" class="btn-g" id="lpG2"></button><small id="lpTip"></small></div>'
      + '<p class="lp-far" id="lpFar">要還錢，走到大廳名人堂的龍婆面前點她（賭場門旁邊）。</p>'
      + '<h4>貢獻榜</h4><ol id="lpTop"></ol><p class="lp-no" id="lpNo">還沒有人回來。</p>'
      + '<h4>會拿到什麼</h4><ul class="lp-rw"><li><b>數字回到 12682</b>所有人拿到預知能力：每天一次，偷看後面 5 根</li><li><b>還過錢</b>稱號「龍婆的恩人」、表情「．．．」</li><li><b>有還滿 5 天</b>龍紋光環，新手也拿得到</li><li><b>貢獻榜前十名</b>燈泡表情</li><li><b>推過終點的人</b>稱號「最後一棒」</li><li><b>每過 4000、6000、8000、10000、12000</b>全服每人一個時光沙漏</li></ul>'
      + '<p class="lp-rule">一點是 20 億。每天最多還身價的 10%，不超過 2000 億；還到當天上限的一半，那天就算有還。每天第一次還，數字多跳 1 點。還掉的錢不影響你身上的裝扮。</p>'
      + '<div class="lp-adm" id="lpAdm" hidden><small>管理者試看（只有你看得到，數字不會送出去）</small><button type="button" data-v="7990">推到 7990</button><button type="button" data-v="12681.5">差一點到終點</button><button type="button" data-v="">歸零</button></div>'
      + '<div class="lp-row"><button type="button" class="btn-o" id="lpStoryBtn">看她的故事</button><button type="button" class="btn-o" id="lpRead" hidden>看命盤</button><button type="button" class="btn-o" id="lpClose">關閉</button></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov) RESCUE.close(); });
    LP$('lpClose').onclick = RESCUE.close;
    LP$('lpStoryBtn').onclick = () => { RESCUE.close(); LPSTORY.play(RESCUE.done() ? 'done' : 'intro'); };
    LP$('lpRead').onclick = () => { RESCUE.close(); try { LONGPO.tap(); } catch (_) {} };
    LP$('lpAdm').querySelectorAll('button').forEach(b => { b.onclick = () => RESCUE.simSet(b.dataset.v === '' ? null : +b.dataset.v); });
    /* 故事動畫 */
    const so = document.createElement('div'); so.id = 'lpStoryOv'; so.hidden = true;
    so.innerHTML = '<div class="lps-in"><canvas id="lpSc" width="540" height="600"></canvas><p id="lpCap"></p><div class="lps-row"><button type="button" class="btn-g" id="lpSOk" hidden>知道了</button><button type="button" class="btn-o" id="lpSkip">跳過</button></div></div>';
    document.body.appendChild(so);
    LP$('lpSc').addEventListener('click', () => LPSTORY.next());
    LP$('lpSkip').onclick = () => LPSTORY.skip(); LP$('lpSOk').onclick = () => LPSTORY.stop(true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && RESCUE.live() && !RESCUE.inGame()) RESCUE.poll(false); });
    RESCUE.paint();
    RESCUE.poll((PROF.lpAll || 0) > 0).then(() => { RESCUE.paint(); if (RESCUE.demo()) RESCUE.after(null, null); RESCUE.loop(); });
  },

  CSS: `
.lpcard{display:flex;align-items:center;gap:12px;width:100%;margin:0 0 14px;padding:12px;text-align:left;color:var(--text);background:linear-gradient(#1c1530,#120d1e);box-shadow:0 -3px 0 0 #8f7fe0,0 3px 0 0 #8f7fe0,-3px 0 0 0 #8f7fe0,3px 0 0 0 #8f7fe0;border:0}
.lpcard:active{transform:translateY(2px)}
.lpcard .lp-ic{flex:none;position:relative;width:30px;height:38px;background:#050406;box-shadow:inset 0 0 0 2px #2a2140}
.lpcard .lp-ic i{position:absolute;top:13px;width:5px;height:3px;background:#d8c2ff;box-shadow:0 0 6px 2px #8f7fe0;animation:lpblink 2.4s steps(2) infinite}
.lpcard .lp-ic i:first-child{left:7px}.lpcard .lp-ic i:last-child{right:7px}
@keyframes lpblink{0%,88%{opacity:1}94%{opacity:.25}}
.lpcard .lp-tx{flex:1;min-width:0}
.lpcard .lp-tx b{display:block;font-family:var(--f-title);font-size:18px;color:#d8c2ff;line-height:1.2}
.lpcard .lp-tx small{display:block;margin:3px 0 6px;font-size:12px;color:var(--dim);line-height:1.4}
.lpcard .lp-cv{flex:none;text-align:right}
.lpcard .lp-cv b{display:block;font-size:22px;color:#ec5148;line-height:1}
.lpcard .lp-cv small{display:block;margin-top:3px;font-size:11px;color:var(--dim)}
.lp-bar{position:relative;display:block;height:8px;background:#0b0a07;box-shadow:inset 0 0 0 2px #3a3020}
.lp-bar i{position:absolute;left:2px;top:2px;bottom:2px;max-width:calc(100% - 4px);background:linear-gradient(90deg,#8f7fe0,#f0b429)}
.lp-bar.big{height:16px;margin:8px 0 10px}
.lp-bar em{position:absolute;top:0;bottom:0;width:2px;background:#5a4d8a}
#lpOv{position:fixed;inset:0;z-index:46;display:grid;place-items:safe center;padding:14px;overflow-y:auto;background:rgba(6,4,10,.86)}
#lpOv[hidden],#lpStoryOv[hidden]{display:none}
#lpOv .lp-card{width:min(420px,100%);padding:16px 14px 14px;text-align:center;color:var(--text);background:#151022;box-shadow:0 -3px 0 0 #8f7fe0,0 3px 0 0 #8f7fe0,-3px 0 0 0 #8f7fe0,3px 0 0 0 #8f7fe0}
#lpOv h3{margin:0;font-family:var(--f-title);font-size:24px;color:#d8c2ff}
#lpOv .lp-sub{margin:4px 0 12px;font-size:13px;color:var(--dim)}
#lpOv .lp-num b{font-size:44px;line-height:1;color:#ec5148}
#lpOv .lp-num span{margin-left:8px;font-size:15px;color:var(--dim)}
#lpOv .lp-st,#lpOv .lp-me{margin:0 0 6px;font-size:13px;line-height:1.5;color:var(--text)}
#lpOv .lp-me{color:#d8c2ff}
#lpOv .lp-give{display:grid;gap:8px;margin:10px 0 4px}
#lpOv .lp-give[hidden],#lpOv .lp-adm[hidden]{display:none}
#lpOv .lp-give button{min-height:46px;padding:8px 10px;font-size:16px}
#lpOv .lp-give button:disabled{opacity:.45}
#lpOv .lp-give small,#lpOv .lp-far,#lpOv .lp-rule,#lpOv .lp-no{font-size:12px;line-height:1.5;color:var(--dim)}
#lpOv .lp-far{margin:10px 0 4px;padding:8px;background:#0e0a18;color:#d8c2ff}
#lpOv h4{margin:16px 0 6px;font-size:15px;color:var(--gold2);text-align:left}
#lpOv ol,#lpOv ul{margin:0;padding:0;list-style:none;text-align:left}
#lpOv ol li{display:flex;align-items:center;gap:8px;padding:6px 8px;font-size:14px;background:#0e0a18;margin-bottom:3px}
#lpOv ol li i{flex:none;width:22px;font-style:normal;text-align:center;color:var(--gold2)}
#lpOv ol li b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
#lpOv ol li span{flex:none;color:var(--gold2)}
#lpOv ol li.me{box-shadow:inset 0 0 0 2px #8f7fe0}
#lpOv ol li:nth-child(1) i{color:#1a1405;background:#f0b429}
#lpOv ul li{padding:5px 0;font-size:13px;line-height:1.5;color:var(--text);border-bottom:1px solid #2a2140}
#lpOv ul li b{display:block;font-weight:400;color:#d8c2ff}
#lpOv .lp-rule{margin:10px 0 0;text-align:left}
#lpOv .lp-adm{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;padding:8px;background:#2a1414;text-align:left}
#lpOv .lp-adm small{width:100%;font-size:12px;color:#ffb4a8}
#lpOv .lp-adm button{padding:6px 10px;font-size:13px;color:#fff;background:#7a1a14;border:0}
#lpOv .lp-row{display:flex;gap:8px;margin-top:14px}
#lpOv .lp-row button{flex:1;min-height:42px;font-size:15px}
#lpOv .lp-row button[hidden]{display:none}
#lpStoryOv{position:fixed;inset:0;z-index:48;display:grid;place-items:center;padding:10px;background:#040308}
#lpStoryOv .lps-in{width:min(430px,100%);text-align:center}
#lpSc{display:block;width:100%;height:auto;image-rendering:pixelated;background:#0b0a07;box-shadow:0 -3px 0 0 #2a2140,0 3px 0 0 #2a2140,-3px 0 0 0 #2a2140,3px 0 0 0 #2a2140}
#lpCap{min-height:6.6em;margin:14px 4px 10px;font-size:17px;line-height:1.55;color:#f4ecd9;white-space:pre-line}
#lpCap.big{font-size:18px;color:#d8c2ff}
#lpStoryOv .lps-row{display:flex;gap:8px;justify-content:center}
#lpStoryOv .lps-row button{min-width:120px;min-height:44px;padding:8px 14px;font-size:16px}
#lpStoryOv .lps-row button[hidden]{display:none}
#peerCard .pc-tags span.lp{color:#fff;background:#6a55c8}
.items button .lp-eye{display:inline-block;width:12px;height:8px;background:#d8c2ff;box-shadow:inset 0 0 0 2px #151022,inset 0 0 0 4px #8f7fe0}
@media (prefers-reduced-motion:reduce){.lpcard .lp-ic i{animation:none}}
`
};

/* =====================================================================
   故事動畫。intro＝任務開始前看的（八段）；done＝數字回到 12682 之後看的（三段）
   畫面是 180×200 的像素畫，放大三倍；字幕用網頁的字，放在畫面下面
   點畫面跳下一段；「跳過」直接到最後一段
   ===================================================================== */
const LPSTORY = {
  W: 180, H: 200, raf: 0, kind: 'intro', k: 0, t0: 0, crowd: null, tint: {},
  INTRO(){ return [
    [5200, '1990 年，大盤 12682。\n所有人都非常開心，\n因為股市創了不可思議的新高！！'],
    [6600, '然後就崩了。\n漲過頭、資金一收緊，\n又碰上波斯灣打仗，\n八個月跌掉八成。'],
    [6600, '龍婆看著親人一個一個崩潰，\n拿出畢生積蓄幫身邊的人，\n借出去非常多錢。'],
    [5400, '結果盤沒停，一路跌到 2485。\n她借出去的錢全沒了。'],
    [4800, '被她救的人，紛紛棄她而去。'],
    [5400, '她就卡在那一年，\n像是被石化了一樣。'],
    [5800, '她肩膀上那隻龍，\n當年大家都笑牠最爛、沒人要。\n只有她沒丟。'],
    [7000, LPSTORY.yearsN() + ' 年後，一群勇者回來了。\n龍婆有機會解放她的預知能力嗎？\n據說，她能看透所有人。'],
    [0, '共同任務：拯救龍婆\n幫助龍婆，讓指數回到 12682。\n她在大廳的名人堂，賭場門旁邊。']
  ]; },
  yearsN(){ return Math.max(30, Math.min(99, new Date(Date.now() + 8 * 3600e3).getUTCFullYear() - 1990)); },
  years(){ const n = LPSTORY.yearsN(), C = '零一二三四五六七八九'; return C[Math.floor(n / 10)] + '十' + (n % 10 ? C[n % 10] : '') + '年'; },
  DONE(){ let nm = ''; try { const s = RESCUE.S(); nm = s && s.done && s.done.n ? s.done.n : ''; } catch (_) {}
    return [
      [4800, '全服一起還，\n數字回到 12682 了。' + (nm ? '\n最後一棒：' + nm : '')],
      [6200, '「' + LPSTORY.years() + '了，總算有人回來。」'],
      [0, '龍婆回來了。\n所有人獲得預知能力：\n每天一次，偷看後面 5 根，看 3 秒。\n現在可以找她看命盤。']
    ]; },
  list(){ return LPSTORY.kind === 'done' ? (LPSTORY._d || (LPSTORY._d = LPSTORY.DONE())) : (LPSTORY._i || (LPSTORY._i = LPSTORY.INTRO())); },
  play(kind){
    LPSTORY.kind = kind === 'done' ? 'done' : 'intro'; LPSTORY._d = null; LPSTORY._i = null; LPSTORY.k = -1;
    LP$('lpStoryOv').hidden = false; LP$('lpSOk').textContent = kind === 'done' ? '太好了' : '知道了';
    try { LONGPO.art(); } catch (_) {}
    LPSTORY.go(0); cancelAnimationFrame(LPSTORY.raf); LPSTORY.raf = requestAnimationFrame(LPSTORY.frame);
  },
  go(k){
    const L = LPSTORY.list(); k = Math.max(0, Math.min(L.length - 1, k)); if (k === LPSTORY.k) return;
    LPSTORY.k = k; LPSTORY.t0 = performance.now();
    const last = k === L.length - 1, cap = LP$('lpCap'); cap.textContent = L[k][1]; cap.classList.toggle('big', last);
    LP$('lpSOk').hidden = !last; LP$('lpSkip').hidden = last;
    try { if (last) SFX.unlock(); else SFX.tone(k === 1 || k === 3 ? 196 : 392, 0, .09, 'square', .03); } catch (_) {}
  },
  next(){ const L = LPSTORY.list(); if (LPSTORY.k < L.length - 1) LPSTORY.go(LPSTORY.k + 1); },
  skip(){ LPSTORY.go(LPSTORY.list().length - 1); },
  stop(seen){
    cancelAnimationFrame(LPSTORY.raf); LP$('lpStoryOv').hidden = true;
    try {
      if (LPSTORY.kind === 'intro'){ if (seen && RESCUE.on() && !RESCUE.done()) toast('她在大廳的名人堂，賭場門旁邊'); }
      else if (RESCUE.live()){ PROF.lpDone = 1; saveProf(); } else if (RESCUE.demo()){ RESCUE.sim().doneSeen = 1; RESCUE.simSave(); }
    } catch (_) {}
  },
  frame(now){
    if (LP$('lpStoryOv').hidden) return;
    const L = LPSTORY.list(), d = L[LPSTORY.k][0], t = now - LPSTORY.t0;
    if (d && t >= d){ LPSTORY.go(LPSTORY.k + 1); }
    try { LPSTORY.draw(now, LPSTORY.k, Math.max(0, now - LPSTORY.t0), L[LPSTORY.k][0] || 6000); } catch (e) { console.error(e); }
    LPSTORY.raf = requestAnimationFrame(LPSTORY.frame);
  },
  /* 龍婆的剪影，塗成指定的顏色 */
  shade(col){
    const A = (() => { try { return LONGPO.art(); } catch (_) { return null; } })(); if (!A) return null;
    if (!LPSTORY.tint[col]){ const c = document.createElement('canvas'); c.width = A.w; c.height = A.h; const g = c.getContext('2d'); g.drawImage(A.img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, A.w, A.h); LPSTORY.tint[col] = c; }
    return LPSTORY.tint[col];
  },
  /* 龍婆圖裡那隻龍的形狀（原圖偏綠的格子），塗成暗綠色、外面一圈亮一點的綠。只給故事裡用，看得出是隻小龍、看不到細節 */
  dragon(){
    if (LPSTORY._dg !== undefined) return LPSTORY._dg;
    const A = (() => { try { return LONGPO.art(); } catch (_) { return null; } })(); if (!A) return null;
    try {
      const c = document.createElement('canvas'); c.width = A.w; c.height = A.h; const g = c.getContext('2d'); g.drawImage(A.img, 0, 0);
      const D = g.getImageData(0, 0, A.w, A.h), d = D.data, M = new Uint8Array(A.w * A.h);
      for (let y = 0; y < A.h; y++) for (let x = Math.floor(A.w * .55); x < A.w; x++){ const i = (y * A.w + x) * 4; if (d[i + 3] > 40 && d[i + 1] > d[i] + 25 && d[i + 1] > d[i + 2] + 15) M[y * A.w + x] = 1; }
      for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++){ const i = (y * A.w + x) * 4, m = M[y * A.w + x], nb = !m && ((x > 0 && M[y * A.w + x - 1]) || (x < A.w - 1 && M[y * A.w + x + 1]) || (y > 0 && M[(y - 1) * A.w + x]) || (y < A.h - 1 && M[(y + 1) * A.w + x]));
        if (m){ d[i] = 22; d[i + 1] = 64; d[i + 2] = 40; d[i + 3] = 255; } else if (nb){ d[i] = 70; d[i + 1] = 160; d[i + 2] = 104; d[i + 3] = 255; } else d[i + 3] = 0; }
      g.putImageData(D, 0, 0); LPSTORY._dg = c;
    } catch (_) { LPSTORY._dg = null; }
    return LPSTORY._dg;
  },
  heroes(){
    if (LPSTORY._h) return LPSTORY._h;
    const P = [[92, 170, 5, 1, 3], [112, 180, 6, 0, 8], [130, 168, 7, 1, 12], [148, 182, 6, 2, 5], [164, 170, 5, 0, 15]];
    try { LPSTORY._h = P.map(q => ({x: q[0], y: q[1], d: PX.dress(Math.min(q[2], PX.STAGES.length - 1), q[3], q[4], 0, 0)})); PX.avatar(LPSTORY._h[0].d, {}); }
    catch (_) { LPSTORY._h = LPSTORY.people().slice(0, 5); }
    return LPSTORY._h;
  },
  people(){
    if (LPSTORY.crowd) return LPSTORY.crowd;
    const P = [[86, 168, 2, 0], [106, 176, 4, 5], [124, 166, 3, 9], [142, 178, 5, 2], [158, 168, 2, 14], [96, 184, 6, 7], [134, 186, 3, 17], [166, 184, 4, 11]];
    LPSTORY.crowd = P.map((q, i) => ({x: q[0], y: q[1], d: PX.dress(q[2], 0, q[3], 0, 0), s: i * 1.7}));
    return LPSTORY.crowd;
  },
  draw(now, k, t, dur){
    const cv = LP$('lpSc'), X = cv.getContext('2d'), W = LPSTORY.W, H = LPSTORY.H, u = Math.min(1, t / dur), done = LPSTORY.kind === 'done';
    X.setTransform(3, 0, 0, 3, 0, 0); X.imageSmoothingEnabled = false; X.globalAlpha = 1;
    const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const T = (s, x, y, c, px, al) => { X.font = (px || 8) + 'px "Cubic 11", "Microsoft JhengHei", sans-serif'; X.textBaseline = 'top'; X.textAlign = al || 'center'; X.fillStyle = c; X.fillText(s, Math.round(x), Math.round(y)); };
    const ease = v => 1 - Math.pow(1 - v, 2), hs = i => { let h = (i * 374761393 + Math.floor(now / 140) * 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h >>> 8) / 16777216; };
    /* 這一段的數字、亮不亮、漲還是跌 */
    let num = 12682, up = true, dark = 0, shadow = false, color = false;
    if (!done){
      if (k === 1){ num = 12682 - 4900 * ease(u); up = false; }
      else if (k === 2){ num = 7782 - 2500 * u; up = false; }
      else if (k === 3){ num = Math.max(2485, 5282 - 2797 * Math.min(1, u * 1.25)); up = false; }
      else if (k === 4){ num = 2485; up = false; }
      else if (k >= 5){ const cyc = (now % 5200) / 5200, kk = Math.min(1, cyc / .72); num = cyc < .72 ? Math.max(2485, 12682 - 10197 * kk * kk) : 2485; up = false; dark = k === 5 ? Math.min(.72, u * 2.4) : .72; shadow = true; }
    } else {
      if (k === 0){ num = Math.min(12682, 12290 + 392 * ease(Math.min(1, u * 1.4))); up = true; dark = .72; shadow = true; }
      else { num = 12682; up = true; dark = k === 1 ? Math.max(0, .72 - u * 3) : 0; shadow = k === 1 && u < .22; color = !shadow; }
    }
    /* 號子：牆、地板、報價板 */
    R(0, 0, W, H, '#5a4832'); R(0, 0, W, 6, '#2a2016'); R(0, 100, W, 46, '#4c3c2a'); R(0, 99, W, 1, '#6e5a3e'); R(0, 146, W, H - 146, '#7a5f40');
    for (let y = 152; y < H; y += 10) R(0, y, W, 1, '#6a5136'); for (let x = 12; x < W; x += 26) R(x, 146, 1, H - 146, '#6a5136');
    R(0, 144, W, 3, '#33271b');
    /* 天花板的燈 */
    [28, 90, 152].forEach(lx => { R(lx - 7, 6, 14, 3, '#2a2016'); R(lx - 5, 9, 10, 2, '#fff1b8'); X.globalAlpha = .07; for (let i = 0; i < 9; i++) R(lx - 8 - i * 3, 11 + i * 15, 16 + i * 6, 15, '#fff1b8'); X.globalAlpha = 1; });
    [[6, 22], [154, 22]].forEach((q, j) => { R(q[0] - 1, q[1] - 1, 22, 42, '#2a2016'); R(q[0], q[1], 20, 40, '#0b0a07'); for (let i = 0; i < 6; i++) R(q[0] + 2, q[1] + 4 + i * 6, 6 + Math.floor(hs(i + j * 9) * 10), 3, up && !shadow ? '#a3352e' : hs(i + j * 9 + 30) > .25 ? '#1f6e4b' : '#a3352e'); });
    R(29, 11, 122, 52, '#1c150e'); R(30, 12, 120, 50, '#8a6a3a'); R(32, 14, 116, 46, '#0b0a07');
    T('加權指數', 90, 18, '#8a7a55', 7);
    { const s = String(Math.round(num)), blink = !done && k === 3 && u > .8 && Math.floor(now / 220) % 2; if (!blink){ T(s, 91, 30, up ? '#5a1612' : '#0c2a1d', 24); T(s, 90, 29, up ? '#ec5148' : '#2aa66d', 24); } }
    if (!done && k === 0){ R(4, 70, 30, 12, '#1c150e'); R(5, 71, 28, 10, '#f4ecd9'); T('1990', 19, 72.5, '#1a1405', 7); }
    /* 櫃台 */
    R(73, 131, 102, 15, '#1c150e'); R(74, 132, 100, 14, '#8a6540'); R(74, 132, 100, 2, '#b08a58'); for (let x = 80; x < 170; x += 22) R(x, 136, 14, 6, '#6a4c2e');
    /* 人群：前面五段才有人；第五段走光 */
    const showCrowd = !done && k <= 4;
    const drawP = (p, pose, dx, dy, al) => { const spr = PX.avatar(p.d, pose); X.globalAlpha = al == null ? 1 : al; X.drawImage(spr, Math.round(p.x + dx - 18), Math.round(p.y + dy - 34), 36, 36); X.globalAlpha = 1; };
    const hx = 40, hy = 186, hh = 84;     /* 龍婆站的位置（腳底）、身高 */
    const drawHer = () => {
      const A = (() => { try { return LONGPO.art(); } catch (_) { return null; } })(); if (!A){ R(hx - 14, hy - 60, 28, 60, shadow ? '#050406' : '#241a12'); return; }
      const ww = Math.round(hh * A.w / A.h), x0 = hx - ww / 2, y0 = hy - hh;
      X.globalAlpha = .35; R(hx - 20, hy - 2, 40, 4, '#000'); X.globalAlpha = 1;
      if (color){
        const k2 = done && LPSTORY.k === 1 ? Math.min(1, Math.max(0, (u - .22) * 4)) : 1;
        if (k2 < 1){ X.drawImage(LPSTORY.shade('#ffffff'), x0, y0, ww, hh); X.globalAlpha = k2; }
        X.drawImage(A.img, x0, y0, ww, hh); X.globalAlpha = 1;
        for (let i = 0; i < 10; i++){ const a = now / 700 + i * .63, r = 30 + (i % 3) * 8; X.globalAlpha = .5 + .5 * Math.sin(now / 200 + i); R(hx + Math.cos(a) * r, hy - 44 + Math.sin(a) * r * .9, 2, 2, i % 2 ? '#ffd978' : '#d8c2ff'); } X.globalAlpha = 1;
        return;
      }
      if (shadow){
        X.drawImage(A.dark, x0, y0, ww, hh);
        const pu = .75 + .25 * Math.sin(now / 600);
        [.345, .542].forEach(f => { const ex = x0 + ww * f - 1.5, ey = y0 + hh * .297; X.globalAlpha = .18 * pu; R(ex - 4, ey - 3, 13, 9, '#8f7fe0'); X.globalAlpha = .35 * pu; R(ex - 2, ey - 2, 9, 6, '#8f7fe0'); X.globalAlpha = pu; R(ex, ey, 5, 2, '#d8c2ff'); R(ex + 2, ey, 1, 2, '#fff'); });
        X.globalAlpha = 1;
      } else {
        /* 還沒變成影子：暖色的剪影，看得出是個人，但看不到長相 */
        const rim = LPSTORY.shade('#e8c47a'), body = LPSTORY.shade('#241a12');
        [[-1, 0], [1, 0], [0, -1]].forEach(o => X.drawImage(rim, x0 + o[0], y0 + o[1], ww, hh)); X.drawImage(body, x0, y0, ww, hh);
      }
    };
    if (showCrowd){
      LPSTORY.people().forEach((p, i) => {
        const ph = Math.floor((now + i * 90) / 200) % 2;
        if (k === 0) drawP(p, {arm: ph ? 'up' : 'thumb', face: 'happy'}, 0, -Math.round(Math.abs(Math.sin(now / 260 + p.s)) * 5));
        else if (k === 1) drawP(p, {face: 'sad', hx: Math.floor((now + i * 60) / 130) % 2 ? 1 : -1, hy: 1}, 0, 0);
        else if (k === 2) drawP(p, u > .25 + i * .06 ? {arm: 'thumb', face: 'happy'} : {face: 'sad', hy: 1}, 0, 0);
        else if (k === 3) drawP(p, {face: u > .5 ? 'x' : 'sad', hy: 1}, 0, 0);
        else { const go = Math.max(0, u * 1.5 - i * .07), dx = go * 150; if (p.x + dx < W + 20) drawP(p, {back: true, f: Math.floor((now + i * 50) / 140) % 4}, dx, -go * 8, Math.max(0, 1 - go * .9)); }
      });
      /* 講話的小框 */
      const say = (s, x, y, c) => { X.font = '7px "Cubic 11", sans-serif'; const w = Math.ceil(X.measureText(s).width) + 6; R(x - w / 2 - 1, y - 1, w + 2, 12, '#100c07'); R(x - w / 2, y, w, 10, c || '#f4ecd9'); T(s, x, y + 1.5, '#1a1405', 7); };
      if (k === 0 && Math.floor(t / 1500) % 2 === 0) say('賺翻了', 124, 118);
      if (k === 1){ if (Math.floor(t / 1300) % 2 === 0) say('完了', 106, 120); else say('補不出來', 142, 124); }
      if (k === 2 && u > .45) say('謝謝龍婆', 126, 118, '#ffe9a6');
      if (k === 3 && u > .55) say('怎麼還在跌', 130, 120);
    }
    /* 第三段：錢從她手上飛到每個人身上。第四段：錢掉到地上不見 */
    if (!done && k === 2){
      LPSTORY.people().forEach((p, i) => { for (let j = 0; j < 3; j++){ const q = ((t / 1100) + i * .21 + j * .33) % 1, x = hx + 10 + (p.x - hx - 10) * q, y = (hy - 44) + (p.y - 26 - (hy - 44)) * q - Math.sin(q * Math.PI) * 26; R(x, y, 3, 3, '#a8741a'); R(x, y, 2, 2, '#ffd978'); } });
    }
    if (!done && k === 3){
      for (let i = 0; i < 16; i++){ const q = Math.min(1, u * 1.6 + (i % 5) * .05), x = 80 + i * 6.2, y = 150 + q * q * 60; X.globalAlpha = Math.max(0, 1 - q); R(x, y, 3, 3, '#a8741a'); R(x, y, 2, 2, '#ffd978'); } X.globalAlpha = 1;
    }
    /* 暗下來 */
    if (dark > 0){ X.globalAlpha = dark; R(0, 0, W, H, '#040308'); X.globalAlpha = 1;
      const s = String(Math.round(num)); X.globalAlpha = .9; T(s, 90, 29, up ? '#ec5148' : '#2aa66d', 24); X.globalAlpha = 1;
      if (done || k === 5) [[118, 84], [150, 110], [100, 122], [160, 70], [132, 150]].forEach((q, i) => { X.globalAlpha = .2 + hs(i + 3) * .3; T(String(2485 + Math.floor(hs(i + 40) * 10197)), q[0], q[1] - ((now / 60 + i * 13) % 20), hs(i + 20) > .5 ? '#c8463c' : '#2f9a68', 7); }); X.globalAlpha = 1; }
    drawHer();
    /* 第八段：幾十年後，一群勇者從右邊走進來，身上帶著光 */
    if (!done && k === 7){
      LPSTORY.heroes().forEach((p, i) => { const go = Math.min(1, Math.max(0, u * 2.2 - i * .12)), x = W + 24 - (W + 24 - p.x) * ease(go), walking = go < 1;
        X.globalAlpha = .16; R(x - 12, p.y - 2, 24, 4, '#ffd978'); X.globalAlpha = .07; R(x - 16, p.y - 30, 32, 32, '#ffd978'); X.globalAlpha = 1;
        const spr = PX.avatar(p.d, walking ? {f: Math.floor((now + i * 50) / 140) % 4} : {arm: Math.floor((now + i * 130) / 420) % 3 === 0 ? 'up' : 'n', face: 'happy'});
        X.save(); X.translate(Math.round(x), 0); X.scale(-1, 1); X.drawImage(spr, -18, Math.round(p.y - 34), 36, 36); X.restore(); });
    }
    /* 第七段：肩膀上那隻龍。只看得到輪廓和眼睛；旁邊是當年笑牠的話，慢慢飄走 */
    if (!done && k === 6){
      const A = (() => { try { return LONGPO.art(); } catch (_) { return null; } })();
      if (A){ const ww = Math.round(hh * A.w / A.h), x0 = hx - ww / 2, y0 = hy - hh, g = LPSTORY.dragon(), a = Math.min(1, u * 3);
        if (g){ X.globalAlpha = a * (.8 + .2 * Math.sin(now / 500)); X.drawImage(g, x0, y0, ww, hh); X.globalAlpha = 1; }
        const bl = Math.floor(now / 160) % 22 === 0; if (!bl) [.735, .85].forEach(f => { const ex = x0 + ww * f - 1, ey = y0 + hh * .29; X.globalAlpha = .3 * a; R(ex - 2, ey - 2, 7, 6, '#ffd978'); X.globalAlpha = a; R(ex, ey, 3, 2, '#ffd978'); R(ex + 1, ey, 1, 2, '#1a1405'); }); X.globalAlpha = 1; }
      [['哈哈', 112, 96], ['最爛', 144, 78], ['沒人要', 128, 126], ['丟掉啦', 156, 108]].forEach((q, i) => { const a = Math.max(0, 1 - u * 1.5 - i * .05); if (a > 0){ X.globalAlpha = a * .7; T(q[0], q[1] + u * 26, q[2] - u * 14, '#8a8272', 8); } }); X.globalAlpha = 1;
    }
    /* 最後一段：進度條 */
    if (!done && k === 8){
      const v = (() => { try { return RESCUE.val(); } catch (_) { return 2485; } })(), kf = Math.max(0, Math.min(1, (v - 2485) / 10197));
      R(64, 96, 108, 34, '#0b0a07'); R(64, 96, 108, 1, '#8f7fe0'); R(64, 129, 108, 1, '#8f7fe0'); R(64, 96, 1, 34, '#8f7fe0'); R(171, 96, 1, 34, '#8f7fe0');
      T('拯救龍婆', 118, 100, '#d8c2ff', 9); R(72, 114, 92, 7, '#1c1711'); R(73, 115, Math.max(1, 90 * kf), 5, '#f0b429'); R(73 + Math.max(1, 90 * kf) - 1, 113, 1, 9, '#fff');
      T('2485', 72, 122.5, '#2aa66d', 6, 'left'); T('12682', 164, 122.5, '#ec5148', 6, 'right');
    }
    if (done && k === 1 && u > .2 && u < .4){ X.globalAlpha = (1 - (u - .2) / .2) * .9; R(0, 0, W, H, '#fff'); X.globalAlpha = 1; }
    if (done && k >= 1) T('全知的龍婆', hx, hy - hh - 12, '#d8c2ff', 8);
  }
};
