'use strict';
/* =====================================================================
   lobby.js — 3D 小廣場大廳（three.js r128）
   角色：RobotExpressive（CC0，Tomás Laulhé / Don McCurdy，取自 mrdoob/three.js）
   地板、石牆：旺來 CC0 素材庫的 wood_parquet_wicker、stone_blocks
   只能比表情，沒有打字聊天。
   ===================================================================== */
const EMOTES = [
  {anim: 'Wave',     label: '揮手', say: '嗨！'},
  {anim: 'ThumbsUp', label: '讚',   say: '讚啦'},
  {anim: 'Dance',    label: '跳舞', say: '♪ ♪ ♪'},
  {anim: 'Jump',     label: '跳',   say: '挖呼！', face: 'Surprised'},
  {anim: 'Yes',      label: '點頭', say: '對對對'},
  {anim: 'No',       label: '搖頭', say: '不不不'},
  {anim: 'Punch',    label: '出拳', say: '衝啊',   face: 'Angry'},
  {anim: 'Death',    label: '倒地', say: '哇～',   face: 'Sad'}
];
const LOBBY = {
  ok: false, failed: false, loading: null, running: false, raf: 0, hatDy: .6, tall: false, camX: 0,
  scene: null, camera: null, renderer: null, clock: null, gltf: null, base: 1,
  me: null, peers: new Map(), picks: [], floor: null, board: null, boardN: -1,
  BOUND: {x0: -11.5, x1: 11.5, z0: -5.6, z1: 7.6},
  DESKS: [[5.2, -4.6], [7.6, -4.6], [10, -4.6], [5.2, -2.2], [7.6, -2.2], [10, -2.2]],

  load(){
    if (LOBBY.loading) return LOBBY.loading;
    LOBBY.loading = (async () => {
      const cv = document.getElementById('lobbyCv');
      const probe = document.createElement('canvas');
      if (!(probe.getContext('webgl') || probe.getContext('experimental-webgl'))) throw new Error('這台裝置不支援 3D');
      await loadScript('lib/three.min.js'); await loadScript('lib/GLTFLoader.js'); await loadScript('lib/SkeletonUtils.js'); await loadScript('assets/lobby_assets.js');
      const A = window.__LOBBY_ASSETS, raw = atob(A.robot), buf = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
      LOBBY.gltf = await new Promise((res, rej) => new THREE.GLTFLoader().parse(buf.buffer, '', res, rej));
      LOBBY.build(cv, A); LOBBY.ok = true;
    })().catch(err => { LOBBY.failed = true; throw err; });
    return LOBBY.loading;
  },

  build(cv, A){
    const R = LOBBY.renderer = new THREE.WebGLRenderer({canvas: cv, antialias: true});
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); R.outputEncoding = THREE.sRGBEncoding;
    const S = LOBBY.scene = new THREE.Scene(); S.background = new THREE.Color(0x14110b); S.fog = new THREE.Fog(0x14110b, 30, 52);
    const C = LOBBY.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    LOBBY.clock = new THREE.Clock();
    S.add(new THREE.HemisphereLight(0xfff3da, 0x3a2f1c, 1.0));
    const sun = new THREE.DirectionalLight(0xffe4ad, 0.85); sun.position.set(6, 14, 9); S.add(sun);

    const tl = new THREE.TextureLoader();
    const tex = (src, rx, ry) => { const t = tl.load(src); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; };
    const floor = LOBBY.floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 16), new THREE.MeshStandardMaterial({map: tex(A.wood, 9, 5.5), roughness: .82, metalness: 0}));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 1); S.add(floor);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(26, 7.5), new THREE.MeshStandardMaterial({map: tex(A.stone, 5, 1.5), roughness: .95, color: 0xd8d0c0}));
    wall.position.set(0, 3.75, -7); S.add(wall);
    const rug = new THREE.Mesh(new THREE.CircleGeometry(2.9, 48), new THREE.MeshBasicMaterial({color: 0xf0b429, transparent: true, opacity: .13}));
    rug.rotation.x = -Math.PI / 2; rug.position.set(-2, .012, 2.2); S.add(rug);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.9, 3.02, 64), new THREE.MeshBasicMaterial({color: 0xf0b429, transparent: true, opacity: .55}));
    ring.rotation.x = -Math.PI / 2; ring.position.set(-2, .014, 2.2); S.add(ring);

    /* 牆上的大螢幕：招牌＋裝飾用的 K 線 */
    const bc = document.createElement('canvas'); bc.width = 1024; bc.height = 400;
    LOBBY.board = {cv: bc, tex: new THREE.CanvasTexture(bc)}; LOBBY.board.tex.encoding = THREE.sRGBEncoding;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 3.75), new THREE.MeshBasicMaterial({map: LOBBY.board.tex}));
    scr.position.set(-4, 3.9, -6.93); S.add(scr);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(9.9, 4.05, .12), new THREE.MeshStandardMaterial({color: 0x2a2418, roughness: .6}));
    frame.position.set(-4, 3.9, -7.0); S.add(frame);

    /* 交易區：六張桌子，正在交易的人會站在桌前 */
    const zone = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 5.6), new THREE.MeshBasicMaterial({color: 0x000000, transparent: true, opacity: .22}));
    zone.rotation.x = -Math.PI / 2; zone.position.set(7.6, .011, -3.6); S.add(zone);
    const deskM = new THREE.MeshStandardMaterial({color: 0x6b4a2a, roughness: .7}), monM = new THREE.MeshStandardMaterial({color: 0x10151c, emissive: 0x1d5c8f, emissiveIntensity: .9, roughness: .4});
    LOBBY.DESKS.forEach(d => {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(1.7, .85, .8), deskM); desk.position.set(d[0], .425, d[1] - 1.05); S.add(desk);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(1.0, .62, .06), monM); mon.position.set(d[0], 1.25, d[1] - 1.2); S.add(mon);
    });
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 96; const sx = sc.getContext('2d');
    sx.fillStyle = '#f0b429'; sx.font = '900 54px "Noto Sans TC", sans-serif'; sx.textAlign = 'center'; sx.textBaseline = 'middle'; sx.fillText('交易區', 128, 50);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, .98), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(sc), transparent: true}));
    sign.position.set(7.6, 4.6, -6.92); S.add(sign);

    const box = new THREE.Box3().setFromObject(LOBBY.gltf.scene), h = box.max.y - box.min.y || 1;
    LOBBY.base = 2.2 / h;
    LOBBY.me = LOBBY.makeAvatar('me');
    /* 量一下頭骨到頭頂的距離，帽子才戴得準 */
    LOBBY.me.root.updateMatrixWorld(true);
    const hb = new THREE.Box3().setFromObject(LOBBY.me.model), hv = new THREE.Vector3();
    if (LOBBY.me.head){ LOBBY.me.head.getWorldPosition(hv); LOBBY.hatDy = Math.max(0, hb.max.y - hv.y - .04); } else LOBBY.hatDy = .6;
    LOBBY.me.x = LOBBY.me.tx = clamp(+PROF.x || 0, LOBBY.BOUND.x0, LOBBY.BOUND.x1); LOBBY.me.z = LOBBY.me.tz = clamp(+PROF.z || 3, LOBBY.BOUND.z0, LOBBY.BOUND.z1);
    LOBBY.me.root.position.set(LOBBY.me.x, 0, LOBBY.me.z);

    cv.addEventListener('pointerdown', LOBBY.tap);
    LOBBY.drawBoard(0);
  },

  drawBoard(n){
    const b = LOBBY.board; if (!b) return; LOBBY.boardN = n;
    const x = b.cv.getContext('2d'), W = b.cv.width, H = b.cv.height;
    x.fillStyle = '#0d0b07'; x.fillRect(0, 0, W, H);
    let p = 150, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 64; i++){
      const o = p; p += (rnd() - .46) * 26; p = Math.max(70, Math.min(330, p));
      const hi = Math.max(o, p) + rnd() * 12, lo = Math.min(o, p) - rnd() * 12, cx = 22 + i * 15.4, up = p >= o;
      x.strokeStyle = x.fillStyle = up ? '#ec5148' : '#2aa66d'; x.globalAlpha = .55;
      x.beginPath(); x.moveTo(cx, H - hi); x.lineTo(cx, H - lo); x.stroke(); x.fillRect(cx - 4.5, H - Math.max(o, p), 9, Math.max(2, Math.abs(p - o)));
    }
    x.globalAlpha = 1;
    x.fillStyle = '#f4ecd9'; x.font = '900 92px "Noto Serif TC", "Noto Sans TC", serif'; x.textBaseline = 'top'; x.fillText('旺來交易所', 40, 34);
    x.fillStyle = '#f0b429'; x.font = '700 40px "Noto Sans TC", sans-serif'; x.fillText('線上 ' + n + ' 人', 44, 150);
    b.tex.needsUpdate = true;
  },

  makeAvatar(key){
    const root = new THREE.Group(), model = THREE.SkeletonUtils.clone(LOBBY.gltf.scene);
    model.scale.setScalar(LOBBY.base); root.add(model);
    const mats = []; let face = null, head = null;
    model.traverse(o => {
      if (o.isMesh){ o.material = o.material.clone(); o.frustumCulled = false; if (o.material.name === 'Main') mats.push(o.material); if (o.morphTargetDictionary && !face) face = o; }
      if (!head && o.name === 'Head' && (o.isBone || o.type === 'Bone')) head = o;
    });
    if (!head) model.traverse(o => { if (!head && o.name === 'Head') head = o; });
    const mixer = new THREE.AnimationMixer(model), acts = {};
    LOBBY.gltf.animations.forEach(c => { acts[c.name] = mixer.clipAction(c); });
    const sh = new THREE.Mesh(new THREE.CircleGeometry(.72, 24), new THREE.MeshBasicMaterial({color: 0x000000, transparent: true, opacity: .3}));
    sh.rotation.x = -Math.PI / 2; sh.position.y = .02; root.add(sh);
    const pick = new THREE.Mesh(new THREE.CylinderGeometry(.9, .9, 2.7, 8), new THREE.MeshBasicMaterial({visible: false}));
    pick.position.y = 1.35; pick.userData.key = key; root.add(pick); LOBBY.picks.push(pick);
    const hat = new THREE.Group(); root.add(hat);
    const tags = document.getElementById('lobbyTags'), tag = document.createElement('div'), bub = document.createElement('div');
    tag.className = 'ltag' + (key === 'me' ? ' me' : ''); bub.className = 'lbub'; tag.dataset.key = key;
    tag.appendChild(document.createElement('b')); tag.appendChild(document.createElement('span'));
    tags.appendChild(tag); tags.appendChild(bub);
    if (key !== 'me') tag.addEventListener('click', () => LOBBY.card(key));
    LOBBY.scene.add(root);
    const av = {key, root, model, mixer, acts, mats, face, head, hat, pick, tag, bub, x: 0, z: 0, tx: 0, tz: 0, cur: '', emoteUntil: 0, bubUntil: 0, look: '', st: 'l', es: -1, scale: 1, aura: null};
    LOBBY.play(av, 'Idle');
    return av;
  },

  dropAvatar(av){
    LOBBY.scene.remove(av.root); av.tag.remove(); av.bub.remove();
    const i = LOBBY.picks.indexOf(av.pick); if (i >= 0) LOBBY.picks.splice(i, 1);
    av.mixer.stopAllAction();
  },

  /* 依等級、身價換外觀：身體顏色、體型、頭上的配件；十億是金色＋大皇冠＋繞身金幣 */
  setLook(av, look){
    if (av.look === look.sig) return; av.look = look.sig; av.scale = look.scale;
    av.root.scale.setScalar(look.scale);
    av.mats.forEach(m => { m.color.set(look.color).convertSRGBToLinear(); m.metalness = look.gold ? .85 : .15; m.roughness = look.gold ? .28 : .6; if (m.emissive) m.emissive.set(look.gold ? 0x5a3a00 : 0x000000); });
    while (av.hat.children.length) av.hat.remove(av.hat.children[0]);
    if (av.aura){ av.root.remove(av.aura); av.aura = null; }
    const M = (c, o) => new THREE.MeshStandardMaterial(Object.assign({color: new THREE.Color(c).convertSRGBToLinear(), roughness: .5, metalness: .2}, o || {}));
    const gold = M(0xf0b429, {metalness: .9, roughness: .25, emissive: 0x4a3000}), black = M(0x1b1712), add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); av.hat.add(o); return o; };
    const k = look.hat;
    if (k === 'cap'){
      add(new THREE.SphereGeometry(.4, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), M(0x1f6fb5), 0, .0, 0);
      add(new THREE.CylinderGeometry(.3, .3, .04, 18), M(0x1f6fb5), 0, .02, .34);
    } else if (k === 'antenna'){
      add(new THREE.CylinderGeometry(.025, .025, .5, 8), M(0xdddddd), 0, .25, 0);
      add(new THREE.SphereGeometry(.1, 14, 10), M(0xf0b429, {emissive: 0x9a6a00}), 0, .55, 0);
    } else if (k === 'tophat' || k === 'tophat2'){
      add(new THREE.CylinderGeometry(.5, .5, .04, 22), black, 0, .02, 0);
      add(new THREE.CylinderGeometry(.3, .32, .5, 22), black, 0, .28, 0);
      add(new THREE.CylinderGeometry(.325, .325, .09, 22), k === 'tophat2' ? gold : M(0x7a5cc8), 0, .1, 0);
    } else if (k === 'crown' || k === 'bigcrown'){
      const r = k === 'bigcrown' ? .42 : .32, hh = k === 'bigcrown' ? .26 : .18;
      add(new THREE.CylinderGeometry(r, r * .9, hh, 20, 1, true), Object.assign(gold.clone(), {side: THREE.DoubleSide}), 0, hh / 2, 0);
      for (let i = 0; i < 6; i++){ const a = i / 6 * Math.PI * 2; add(new THREE.ConeGeometry(r * .2, hh * 1.1, 8), gold, Math.cos(a) * r * .93, hh * 1.5, Math.sin(a) * r * .93); }
      if (k === 'bigcrown') for (let i = 0; i < 6; i++){ const a = (i + .5) / 6 * Math.PI * 2; add(new THREE.SphereGeometry(.055, 10, 8), M(0xec5148, {emissive: 0x7a1010}), Math.cos(a) * r * .97, hh * .5, Math.sin(a) * r * .97); }
    }
    if (look.gold){
      const g = av.aura = new THREE.Group();
      for (let i = 0; i < 6; i++){ const a = i / 6 * Math.PI * 2, c = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .03, 16), gold); c.rotation.x = Math.PI / 2; c.position.set(Math.cos(a) * 1.05, 1.0 + (i % 2) * .35, Math.sin(a) * 1.05); g.add(c); }
      const pl = new THREE.PointLight(0xffc94a, .9, 6); pl.position.set(0, 1.6, 0); g.add(pl);
      av.root.add(g);
    }
  },

  play(av, name, once){
    const a = av.acts[name]; if (!a) return;
    if (av.cur === name && !once) return;
    const prev = av.acts[av.cur];
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity); a.clampWhenFinished = !!once; a.fadeIn(.18).play();
    if (prev && prev !== a) prev.fadeOut(.18);
    av.cur = name;
  },

  doEmote(av, id){
    const e = EMOTES[id]; if (!e || !av) return;
    const clip = av.acts[e.anim] && av.acts[e.anim].getClip(), now = performance.now();
    av.cur = ''; LOBBY.play(av, e.anim, true);
    av.emoteUntil = now + (clip ? clip.duration * 1000 : 1500) + (e.anim === 'Death' ? 700 : 0);
    av.bub.textContent = e.say; av.bub.classList.add('on'); av.bubUntil = now + 2400;
    if (av.face){ const d = av.face.morphTargetDictionary; av.face.morphTargetInfluences.fill(0); if (e.face && d[e.face] != null) av.face.morphTargetInfluences[d[e.face]] = 1; }
  },

  emote(id){
    if (!LOBBY.me) return;
    LOBBY.me.tx = LOBBY.me.x; LOBBY.me.tz = LOBBY.me.z;
    LOBBY.doEmote(LOBBY.me, id); NET.emote = id; NET.es++;
    PROF.emotes = (PROF.emotes || 0) + 1; if (PROF.emotes >= 10) META.unlock('emote'); saveProf();
    try { SFX.beep(false); } catch (_) {}
  },

  tap(ev){
    if (!LOBBY.running) return;
    const cv = LOBBY.renderer.domElement, r = cv.getBoundingClientRect();
    const v = new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), rc = new THREE.Raycaster();
    rc.setFromCamera(v, LOBBY.camera);
    const hit = rc.intersectObjects(LOBBY.picks, false)[0];
    if (hit && hit.object.userData.key !== 'me'){ LOBBY.card(hit.object.userData.key); return; }
    /* 跟「地板那個平面」求交點，點到地板外面也會走到最靠近的邊 */
    const pt = rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (pt){ const B = LOBBY.BOUND, m = LOBBY.me; m.tx = clamp(pt.x, B.x0, B.x1); m.tz = clamp(pt.z, B.z0, B.z1); m.emoteUntil = 0; document.getElementById('peerCard').hidden = true; }
  },

  card(key){
    const p = NET.peers.get(key), el = document.getElementById('peerCard'); if (!p) return;
    const L = lookOf(p.lv || 1, p.bank || 0);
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

  /* 連線資料更新後，把在場的人同步到場景 */
  sync(){
    const lobbyEl = document.getElementById('lobby'); if (!lobbyEl || lobbyEl.hidden) return;
    LOBBY.hud();
    if (LOBBY.failed){ LOBBY.list(); return; }
    if (!LOBBY.ok) return;
    const taken = {}, keys = Array.from(NET.peers.keys()).slice(0, 30);
    LOBBY.peers.forEach((av, k) => { if (keys.indexOf(k) < 0){ LOBBY.dropAvatar(av); LOBBY.peers.delete(k); } });
    keys.forEach(k => {
      const p = NET.peers.get(k); let av = LOBBY.peers.get(k);
      if (!av){ av = LOBBY.makeAvatar(k); LOBBY.peers.set(k, av); av.x = av.tx = p.x; av.z = av.tz = p.z; av.es = p.es; av.root.position.set(av.x, 0, av.z); }
      av.st = p.st; LOBBY.setLook(av, lookOf(p.lv || 1, p.bank || 0));
      if (p.st === 't'){ const d = LOBBY.slotOf(k, taken); av.tx = d[0]; av.tz = d[1]; }
      else { av.tx = clamp(p.x, LOBBY.BOUND.x0, LOBBY.BOUND.x1); av.tz = clamp(p.z, LOBBY.BOUND.z0, LOBBY.BOUND.z1); }
      if (Math.hypot(av.tx - av.x, av.tz - av.z) > 9){ av.x = av.tx; av.z = av.tz; }
      if (p.e != null && p.es !== av.es && av.es !== -1) LOBBY.doEmote(av, p.e);
      av.es = p.es;
      av.tag.firstChild.textContent = p.n || '玩家';
      av.tag.lastChild.textContent = p.st === 't' ? '交易中 ' + sgn(p.roi || 0, 1) + '%' : p.st === 's' ? '看盤中' : 'Lv ' + (p.lv || 1);
      av.tag.classList.toggle('trade', p.st === 't');
    });
    if (LOBBY.boardN !== NET.count) LOBBY.drawBoard(NET.online ? NET.count : 1);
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

  /* 不支援 3D 的裝置：退回名單 */
  list(){
    const el = document.getElementById('lobbyList'); el.hidden = false; el.textContent = '';
    const head = document.createElement('p'); head.textContent = '這台裝置開不了 3D 大廳，改用名單顯示。'; el.appendChild(head);
    if (!NET.peers.size){ const e = document.createElement('p'); e.textContent = '現在大廳沒有其他人。'; el.appendChild(e); }
    NET.peers.forEach((p, k) => {
      const row = document.createElement('button'); row.type = 'button';
      row.textContent = (p.n || '玩家') + '　Lv ' + (p.lv || 1) + '　' + (p.st === 't' ? '交易中 ' + sgn(p.roi || 0, 1) + '%（點我看盤）' : p.st === 's' ? '看盤中' : '在大廳');
      row.onclick = () => LOBBY.card(k); el.appendChild(row);
    });
  },

  frame(){
    if (!LOBBY.running) return;
    LOBBY.raf = requestAnimationFrame(LOBBY.frame);
    const R = LOBBY.renderer, cv = R.domElement, W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * R.getPixelRatio()) || cv.height !== Math.round(H * R.getPixelRatio())){
      R.setSize(W, H, false); const C = LOBBY.camera; C.aspect = W / H;
      /* 直式螢幕把鏡頭拉遠一點，才看得到左右兩邊 */
      const tall = LOBBY.tall = H > W * 1.05; C.fov = tall ? 56 : 34;
      if (tall){ LOBBY.camX = LOBBY.me.x; C.position.set(LOBBY.camX, 9.6, 21); C.lookAt(LOBBY.camX, 1.7, -1); }
      else { C.position.set(0, 7.4, 19.5); C.lookAt(0, 1.8, -1.2); }
      C.updateProjectionMatrix();
    }
    /* 直式螢幕看不到整間：鏡頭跟著自己左右移動 */
    if (LOBBY.tall){ const C = LOBBY.camera, tx = clamp(LOBBY.me.x, -8.5, 8.5); LOBBY.camX += (tx - LOBBY.camX) * Math.min(1, .05 * 4); C.position.x = LOBBY.camX; C.lookAt(LOBBY.camX, 1.7, -1); }
    const dt = Math.min(.05, LOBBY.clock.getDelta()), now = performance.now(), v = new THREE.Vector3();
    const all = [LOBBY.me].concat(Array.from(LOBBY.peers.values()));
    all.forEach(av => {
      const dx = av.tx - av.x, dz = av.tz - av.z, dist = Math.hypot(dx, dz);
      if (dist > .06){
        const sp = dist > 5 ? 6.5 : 3.4, st = Math.min(dist, sp * dt);
        av.x += dx / dist * st; av.z += dz / dist * st;
        let d = Math.atan2(dx, dz) - av.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); av.root.rotation.y += d * Math.min(1, dt * 10);
        av.emoteUntil = 0; LOBBY.play(av, dist > 5 ? 'Running' : 'Walking');
      } else if (now > av.emoteUntil){
        if (av.st === 't'){ let d = Math.PI - av.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); av.root.rotation.y += d * Math.min(1, dt * 6); }
        if (av.face && av.cur !== 'Idle') av.face.morphTargetInfluences.fill(0);
        LOBBY.play(av, 'Idle');
      }
      av.root.position.set(av.x, 0, av.z);
      av.mixer.update(dt);
      if (av.aura) av.aura.rotation.y += dt * 1.4;
      /* 帽子跟著頭骨走（不直接掛在骨頭上，避開模型內部的縮放） */
      if (av.head && av.hat.children.length){
        av.head.getWorldPosition(v); av.root.worldToLocal(v); av.hat.position.copy(v); av.hat.position.y += LOBBY.hatDy;
      }
      v.set(av.x, 2.6 * av.scale + (av.hat.children.length ? .5 : 0), av.z).project(LOBBY.camera);
      const sx = (v.x * .5 + .5) * W, sy = (-v.y * .5 + .5) * H, vis = v.z < 1 && sx > -80 && sx < W + 80;
      av.tag.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-100%)'; av.tag.style.display = vis ? '' : 'none';
      av.bub.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + (sy - 30).toFixed(1) + 'px) translate(-50%,-100%)';
      if (av.bubUntil && now > av.bubUntil){ av.bub.classList.remove('on'); av.bubUntil = 0; }
    });
    R.render(LOBBY.scene, LOBBY.camera);
  },

  resume(){
    if (!LOBBY.ok || LOBBY.running) return;
    LOBBY.running = true; LOBBY.clock.getDelta(); LOBBY.hud(); LOBBY.sync(); LOBBY.raf = requestAnimationFrame(LOBBY.frame);
  },
  pause(){
    LOBBY.running = false; cancelAnimationFrame(LOBBY.raf);
    if (LOBBY.me){ PROF.x = Math.round(LOBBY.me.x * 10) / 10; PROF.z = Math.round(LOBBY.me.z * 10) / 10; saveProf(); }
  }
};
