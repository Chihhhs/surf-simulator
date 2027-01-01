/* 操作：鍵盤與觸控共用同一套語意。「按住蓄力，放開出力」：
 *   趴板時按住 = 划水，浪推得動板子時放開 = 起乘；站立時按住 = 蹲低，放開 = 伸腿（加速、起跳）。 */
const Controls = (() => {
  const { clamp, lerp } = Surf, $ = id => document.getElementById(id), keys = {}, held = { U: 0, D: 0 };
  const st = { x: 0, y: 0, act: false, step: 0, id: null, rid: null, ry: 0, swiped: false, left: 0, hold: false };   // left：這次滑動還要轉多久（秒）
  let device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'key', wasAct = false, arm = true, on = [], pop = false;
  const setDevice = d => { if (d !== device) { device = d; document.body.dataset.device = d; on.forEach(f => f(d)); } };
  document.body.dataset.device = device;
  const GAME = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const playing = () => !$('hud').hidden && $('pause').hidden;
  addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (playing() && GAME.includes(e.code)) e.preventDefault(); if (!e.repeat && playing()) { keys[e.code] = true; setDevice('key'); } });
  addEventListener('keyup', e => { keys[e.code] = false; });
  const clear = () => { for (const k in keys) keys[k] = false; Object.assign(st, { x: 0, y: 0, left: 0, act: false, step: 0, id: null, rid: null }); wasAct = false; ring(); };
  addEventListener('blur', clear);

  // ---- 觸控：左半邊滑動轉向，右半邊整片都是動作鍵 ----
  // 滑一下轉一點，滑越長轉越多；滑完手指不放 = 一直轉。方向 = 從起點指向手指：手指推回起點 = 停，推過起點才換反方向
  // STEP 起算距離、BACK 往回幾 px 就停、REACH 起點最遠離手指幾 px（再遠就被拖著走，換方向才不用滑很長）、PER 每 px 轉幾秒
  const STEP = 10, BACK = 12, REACH = 46, PER = 0.0085, MAX = 0.9, stick = $('stick'), nub = $('nub'), act = $('act'), dirT = $('dirT');
  const NAME = (x, y) => y > 0.3 && x > 0.3 ? '回切' : y < -0.3 ? '往上' : y > 0.3 ? '往下' : x < 0 ? '加速' : '減速';
  function ring() {
    const go = st.x || st.y; stick.classList.toggle('sw', !!go); act.classList.toggle('down', st.act); dirT.textContent = go ? NAME(st.x, st.y) : '';
    if (go) nub.style.transform = `rotate(${Math.atan2(st.y, st.x)}rad)`;
  }
  // 拇指是繞著手掌畫弧，很難滑得筆直：離正上下左右 20° 內都算單一方向，離 45° 約 5° 內算斜向全開，中間平滑過渡
  const axis = v => Math.sign(v) * clamp((Math.abs(v) - 0.34) / 0.3, 0, 1);
  const zl = $('zoneL'), zr = $('zoneR'); let ox = 0, oy = 0, far = 0, moved = false, hx = 0, hy = 0, away = 0, n = 0, at = 0;   // o：起點；far：這一筆離起點最遠多少；h：這一筆真正開始的地方；away：停下後離 h 多遠（0 = 沒在往回推）；n：短時間內連滑幾筆
  const place = () => { const W = globalThis.innerWidth || 0, Hh = globalThis.innerHeight || 0; stick.style.left = ox + 'px'; stick.style.top = Math.max(oy, Hh > W ? Hh - 138 : 0) + 'px'; };   // 圓圈跟著手指；直式時不往上蓋到提示文字
  const halt = () => { st.x = st.y = st.left = 0; st.hold = false; ring(); };
  zl.onpointerdown = e => { if (st.id !== null) return; setDevice(e.pointerType === 'mouse' ? 'key' : 'touch'); st.id = e.pointerId; zl.setPointerCapture(e.pointerId); ox = e.clientX; oy = e.clientY; hx = ox; hy = oy; far = away = 0; moved = st.hold = false; place(); };
  zl.onpointermove = e => { if (e.pointerId !== st.id) return; const dx = e.clientX - ox, dy = e.clientY - oy, d = Math.hypot(dx, dy);
    if (far && d < far - BACK) { halt(); far = 0; away = n > 2 ? 0 : Math.hypot(e.clientX - hx, e.clientY - hy); ox = e.clientX; oy = e.clientY; return; }   // 往回推：先停
    if (away) { const h = Math.hypot(e.clientX - hx, e.clientY - hy); if (h < away) { away = Math.max(0.1, h); ox = e.clientX; oy = e.clientY; } if (h - away < 14) return; away = 0; }   // 還在推回起點的路上，或停在起點附近抖：不算新的一筆
    if (d < (far || STEP)) return;
    if (!far) { hx = ox; hy = oy; n = e.timeStamp - at < 900 ? n + 1 : 1; } at = e.timeStamp;   // 快速來回連滑（pump）：第三筆起一換方向就算，不必先過起點
    const ux = dx / d, uy = dy / d, p = Math.hypot(st.x, st.y); if (p && (st.x * ux + st.y * uy) / p < 0.5) st.left = 0;   // 和上一筆差超過 60°：重新算
    Object.assign(st, { x: axis(ux), y: axis(uy), hold: true, left: Math.min(MAX, st.left + (d - far) * PER) }); moved = true; far = Math.min(d, REACH);
    if (d > REACH) { ox = e.clientX - ux * REACH; oy = e.clientY - uy * REACH; place(); } ring(); };
  zl.onpointerup = zl.onpointercancel = e => { if (e.pointerId !== st.id) return; st.id = null; st.hold = false; if (!moved) halt(); stick.style.left = stick.style.top = ''; };   // 點一下 = 停
  const drain = dt => { if (!st.x && !st.y) return; st.left = Math.max(0, st.left - dt); if (!st.left && !st.hold) { st.x = st.y = 0; ring(); } };
  zr.onpointerdown = e => { if (st.rid !== null) return; setDevice(e.pointerType === 'mouse' ? 'key' : 'touch'); st.rid = e.pointerId; zr.setPointerCapture(e.pointerId); st.act = true; st.ry = e.clientY; st.swiped = false; ring(); };
  zr.onpointermove = e => { if (e.pointerId !== st.rid || st.swiped || !canStep) return; const d = e.clientY - st.ry; if (Math.abs(d) > 42) { st.swiped = true; st.act = false; st.step = d < 0 ? 1 : -1; ring(); } };
  zr.onpointerup = zr.onpointercancel = e => { if (e.pointerId !== st.rid) return; st.rid = null; st.act = false; ring(); };
  let canStep = false;

  // 浪推得動板子了嗎（可以起乘的時機）
  const ready = s => s.ready; let let0 = 9;   // let0：放開 Space 之後過了多久
  // 鍵盤只有開和關：輕點給六成角度，按住約 0.3 秒才給滿
  const ramp = (k, down, dt) => { held[k] = down ? Math.min(1, held[k] + dt / 0.3) : 0; return down ? lerp(0.6, 1, held[k]) : 0; };

  function read(s, dt = 1 / 60) {
    const k = (...a) => a.some(c => keys[c]), prone = s.state === 'prone', stand = s.state === 'stand';
    const up = k('KeyW', 'ArrowUp'), dn = k('KeyS', 'ArrowDown');
    const x = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) || st.x, y = ramp('U', up, dt) - ramp('D', dn, dt) || -st.y; drain(dt);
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
  // 同一段說明，依裝置換成對應的操作名稱
  const D = { '↑': '上', '↓': '下', '←': '左', '→': '右' };
  const T = [[/放開 [↑↓←→]/g, '手指放開'], [/([↑↓←→]) 往/g, (_, c) => '往' + D[c] + '滑到'], [/([↑↓←→]) ([加減])/g, (_, c, v) => '往' + D[c] + '滑' + v], [/輕按 ↑ ↓/g, '上下輕滑'], [/↓ \+ →/g, '往右下滑'], [/← 或 →/g, '往左或右滑'], [/↑ 或 ↓/g, '往上或下滑'], [/↓ 和 ↑ 輪流按/g, '上下輪流滑'], [/點一下 ([↑↓←→])/g, (_, c) => '往' + D[c] + '輕滑'], [/\(Space\)/g, ''], [/按住再放開 Space/g, '按住再放開右半邊'], [/按住 Space/g, '按住右半邊'], [/放開 Space/g, '放開右手'], [/按(一下)? Space/g, '按一下右半邊'], [/按 Q/g, '右半邊下滑'], [/用 Q/g, '右半邊下滑'], [/用 E/g, '右半邊上滑'], [/\bE\b/g, '右半邊上滑'], [/\bQ\b/g, '右半邊下滑'], [/\bSpace\b/g, '右半邊'], [/([↑↓←→])/g, (_, c) => '往' + D[c] + '滑'], [/方向鍵/g, '手指']];
  // 「按住」某方向 = 滑過去後手指不放，寫成「滑住」
  const say = t => device === 'touch' ? T.reduce((x, [a, b]) => x.replace(a, b), t || '').replace(/(一直按住|按住|按) ?((?:往[上下左右或]+|上下輪流)滑)/g, (_, a, b) => b + (a === '按' ? '' : '住')).replace(/([\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, '$1') : t || '';
  return { read, label, get held() { return wasAct; }, ready, say, clear, keys, touch: () => [st.x, st.y, st.left], onDevice: f => on.push(f), get device() { return device; } };
})();
