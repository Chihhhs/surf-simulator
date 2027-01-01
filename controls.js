/* 操作：鍵盤與觸控共用同一套語意。「按住蓄力，放開出力」：
 *   趴板時按住 = 划水，浪推得動板子時放開 = 起乘；站立時按住 = 蹲低，放開 = 伸腿（加速、起跳）。 */
const Controls = (() => {
  const { clamp, lerp } = Surf, $ = id => document.getElementById(id), keys = {}, held = { U: 0, D: 0 };
  const st = { act: false, step: 0, id: null, rid: null, ry: 0, swiped: false };
  let device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'key', wasAct = false, arm = true, on = [], pop = false;
  const setDevice = d => { if (d !== device) { device = d; document.body.dataset.device = d; on.forEach(f => f(d)); } };
  document.body.dataset.device = device;
  const GAME = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const playing = () => !$('hud').hidden && $('pause').hidden;
  addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (playing() && GAME.includes(e.code)) e.preventDefault(); if (!e.repeat && playing()) { keys[e.code] = true; setDevice('key'); } });
  addEventListener('keyup', e => { keys[e.code] = false; });
  const clear = () => { for (const k in keys) keys[k] = false; Object.assign(st, { act: false, step: 0, id: null, rid: null }); dir = ''; wasAct = false; ring(); };
  addEventListener('blur', clear);

  // ---- 觸控：左半邊是 8 方向搖桿；右半邊整片都是動作鍵 ----
  /* 和鍵盤完全同一套：推住 = 按住那個方向鍵，斜的 = 兩個一起按，放手 = 放開。物理只看到方向，不知道是手指還是鍵盤。
   * 按在搖桿圖上，就直接往那個方向推；按在別的地方，搖桿會移到手指下，往外推就有。搖桿頭跟著手指，亮的箭頭是實際送出的方向。
   * DEAD：離中心多遠才算；REACH：手指離中心超過這麼多，中心會跟過來，所以不用抬手就能換方向 */
  const DEAD = 13, REACH = 46, stick = $('stick'), act = $('act'), ARROW = { u: $('kU'), d: $('kD'), l: $('kL'), r: $('kR') }, knob = $('knob');
  // [中心角, 半寬, 方向]。搖桿只有 8 個方向，上下左右為主：各 52°，斜的各 38°。已經推著的那一格再寬 4°，邊界上不會閃
  const SEC = [[0, 26, 'r'], [45, 19, 'dr'], [90, 26, 'd'], [135, 19, 'dl'], [180, 26, 'l'], [225, 19, 'ul'], [270, 26, 'u'], [315, 19, 'ur']];
  const zl = $('zoneL'), zr = $('zoneR'); let ox = 0, oy = 0, dir = '';
  const has = c => dir.includes(c) ? 1 : 0;
  function ring() { stick.classList.toggle('sw', st.id !== null); act.classList.toggle('down', st.act); for (const c in ARROW) ARROW[c].classList.toggle('on', !!has(c)); if (st.id === null) stick.style.left = stick.style.top = knob.style.transform = ''; }
  const place = () => { const W = globalThis.innerWidth || 0, Hh = globalThis.innerHeight || 0; stick.style.left = Math.max(ox, 58) + 'px'; stick.style.top = Math.max(Hh ? Math.min(oy, Hh - 58) : oy, Hh > W ? Hh - 120 : 46) + 'px'; };   // 圖跟著手指，但不超出畫面；直式時不往上蓋到提示文字
  const aim = e => {
    const dx = e.clientX - ox, dy = e.clientY - oy, d = Math.hypot(dx, dy), p = Math.atan2(dy, dx) * 57.3 + 360, off = a => Math.abs((p - a + 540) % 360 - 180);
    if (d < DEAD) dir = ''; else { const was = SEC.find(q => q[2] === dir); if (!was || off(was[0]) > was[1] + 4) dir = SEC.reduce((a, b) => off(b[0]) - b[1] < off(a[0]) - a[1] ? b : a)[2]; }
    if (d > REACH) { ox += dx / d * (d - REACH); oy += dy / d * (d - REACH); if (stick.style.left) place(); }
    const k = Math.min(1, REACH / (d || 1)) * 0.38; knob.style.transform = `translate(${(dx * k).toFixed(1)}px,${(dy * k).toFixed(1)}px)`; ring();
  };
  zl.onpointerdown = e => { if (st.id !== null) return; setDevice(e.pointerType === 'mouse' ? 'key' : 'touch'); st.id = e.pointerId; try { zl.setPointerCapture(e.pointerId); } catch {}
    const b = stick.getBoundingClientRect?.(), cx = b ? b.left + b.width / 2 : 0, cy = b ? b.top + b.height / 2 : 0; dir = '';
    if (b && b.width && Math.hypot(e.clientX - cx, e.clientY - cy) < b.width * 0.62) { ox = cx; oy = cy; } else { ox = e.clientX; oy = e.clientY; place(); } aim(e); };
  zl.onpointermove = e => { if (e.pointerId === st.id) aim(e); };
  zl.onpointerup = zl.onpointercancel = zl.onlostpointercapture = e => { if (e.pointerId !== st.id) return; st.id = null; dir = ''; ring(); };
  zr.onpointerdown = e => { if (st.rid !== null) return; setDevice(e.pointerType === 'mouse' ? 'key' : 'touch'); st.rid = e.pointerId; zr.setPointerCapture(e.pointerId); st.act = true; st.ry = e.clientY; st.swiped = false; ring(); };
  zr.onpointermove = e => { if (e.pointerId !== st.rid || st.swiped || !canStep) return; const d = e.clientY - st.ry; if (Math.abs(d) > 42) { st.swiped = true; st.act = false; st.step = d < 0 ? 1 : -1; ring(); } };
  zr.onpointerup = zr.onpointercancel = zr.onlostpointercapture = e => { if (e.pointerId !== st.rid) return; st.rid = null; st.act = false; ring(); };
  let canStep = false;
  for (const z of [zl, zr]) z.addEventListener?.('touchstart', e => e.preventDefault(), { passive: false });   // iPhone Safari：擋掉從螢幕左緣滑出的「上一頁」、長按選字和連點放大；pointer 事件照常

  // 浪推得動板子了嗎（可以起乘的時機）
  const ready = s => s.ready; let let0 = 9;   // let0：放開 Space 之後過了多久
  // 鍵盤只有開和關：輕點給六成角度，按住約 0.3 秒才給滿
  const ramp = (k, down, dt) => { held[k] = down ? Math.min(1, held[k] + dt / 0.3) : 0; return down ? lerp(0.6, 1, held[k]) : 0; };

  function read(s, dt = 1 / 60) {
    const k = (...a) => a.some(c => keys[c]), prone = s.state === 'prone', stand = s.state === 'stand';
    const up = k('KeyW', 'ArrowUp') || !!has('u'), dn = k('KeyS', 'ArrowDown') || !!has('d');
    const x = (k('KeyD', 'ArrowRight') || has('r') ? 1 : 0) - (k('KeyA', 'ArrowLeft') || has('l') ? 1 : 0), y = ramp('U', up, dt) - ramp('D', dn, dt);
    const a = !!keys.Space || st.act; pop = false;
    if (prone) {
      if (a && !wasAct && up) pop = true;                              // W 划水時點一下 Space
      let0 = a ? 9 : wasAct ? 0 : let0 + dt;
      if (let0 < 0.4 && ready(s)) { pop = true; let0 = 9; }            // 放開 = 起乘；早放 0.4 秒內也算
      if (a && !wasAct && s.early && ready(s)) pop = true;             // 放太早的人，變紅後補按一下就起乘
      if (!a && wasAct && !ready(s) && s.swam > 0.5) s.early = true;
      arm = false;
    } else if (!a) arm = true;                                         // 起乘後要重新按才算蹲低
    wasAct = a; canStep = stand && s.b.steps.length > 1;
    const step = k('KeyE') ? 1 : k('KeyQ') ? -1 : st.step; if (st.step) st.step = 0;
    const crouch = !prone && a && arm, d = stand ? Surf.steer(s, x, y, crouch, dt) : { lean: 0, weight: 0, hand: false };
    return { ...d, paddle: prone && (up || a), pop, crouch, step, hand: d.hand || k('KeyF') };
  }
  // 依狀態更新右手按鈕
  function label(s) {
    const r = ready(s), t = s.state === 'prone' ? (r ? (wasAct ? '放開起乘' : '按一下起乘') : '按住划水') : s.contact ? '按住蹲低' : '';
    if (act.textContent !== t) act.textContent = t; act.classList.toggle('hot', r);
  }
  // 同一段說明，依裝置換成對應的操作名稱。方向兩邊都是箭頭，只有動作鍵和走板不同
  const T = [[/\(Space\)/g, ''], [/按住再放開 Space/g, '按住再放開右半邊'], [/按住 Space/g, '按住右半邊'], [/放開 Space/g, '放開右手'], [/按(一下)? Space/g, '按一下右半邊'], [/按 Q/g, '右半邊下滑'], [/用 Q/g, '右半邊下滑'], [/用 E/g, '右半邊上滑'], [/\bE\b/g, '右半邊上滑'], [/\bQ\b/g, '右半邊下滑'], [/\bSpace\b/g, '右手'], [/↓ \+ →/g, '↘'], [/([\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, '$1']];
  const say = t => device === 'touch' ? T.reduce((x, [a, b]) => x.replace(a, b), t || '') : t || '';
  return { read, label, get held() { return wasAct; }, ready, say, clear, keys, touch: () => dir, onDevice: f => on.push(f), get device() { return device; } };
})();
