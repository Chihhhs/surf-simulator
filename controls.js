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
  const clear = () => { for (const k in keys) keys[k] = false; Object.assign(st, { act: false, step: 0, id: null, rid: null }); level(); sw.q.length = 0; sw.at = -9; wasAct = false; ring(); };
  addEventListener('blur', clear);

  // ---- 觸控：左半邊滑動轉向，右半邊整片都是動作鍵 ----
  /* 滑一下，板頭就往那個方向轉一點（滑越長轉越多），然後停在那個角度；手指停著不會繼續轉。
   * T：要求的板頭角度（度，0 沿浪壁 = 畫面左、90 = 朝浪底 = 下、-90 = 朝浪頂 = 上、180 = 指回白浪 = 右）；sp：-1 加速、1 減速，spT 剩幾秒
   * LEASH：參考點被手指拖著走，手指離它超過這麼多才算有動，手抖和停著不算；GAIN：每滑 1 px 轉幾度（往上的角度範圍小，打八折）
   * BOOST：同一筆每多滑這麼多 px，轉速就多一倍 GAIN。短滑可以微調，滑 50 px 就轉得到做動作的角度；手指停過 0.15 秒就從慢的重新算 */
  const LEASH = 8, GAIN = 0.95, BOOST = 28, stick = $('stick'), nub = $('nub'), act = $('act'), dirT = $('dirT');
  const zl = $('zoneL'), zr = $('zoneR'), sw = { T: 0, sp: 0, spT: 0, sec: '', len: 0, run: 0, net: 0, at: -9, dir: 0, q: [], air: false }; let ox = 0, oy = 0, far = false;
  const level = () => Object.assign(sw, { T: 0, sp: 0, spT: 0, sec: '', len: 0, dir: 0 });
  // 圓圈固定在左下角，不跟著手指跑；左半邊哪裡滑都可以，只有箭頭會轉
  function ring() {
    const { T, sp } = sw, go = !!T || !!sp; stick.classList.toggle('sw', go); act.classList.toggle('down', st.act);
    const t = !go ? '' : T > 100 ? '回切' : T < -6 ? '往上' : T > 6 ? '往下' : sp < 0 ? '加速' : sp > 0 ? '減速' : ''; if (dirT.textContent !== t) dirT.textContent = t;
    if (go) nub.style.transform = `rotate(${(T || sp < 0 ? 180 - T : 0).toFixed(0)}deg)`;
  }
  /* 一筆只認一個方向。拇指放開前常常勾一下、滑完會往回收，這些小動作不能改掉方向：
   * 方向認定之後，往旁邊要連續走 SWITCH px 才算換方向，往回拖 (差 110° 以上) 只要 BACK px；走了 8 px 又停著不放 0.2 秒也算。沒走到就放手，那一小段不算。START：一筆剛開始走多遠才認方向 */
  const START = 5, SWITCH = 20, BACK = 9; let cur = '', px = 0, py = 0, cp = 0, wait = 0;   // cp：現在這個方向的角度；wait：那一小段停了多久
  const commit = (sec, p, n) => { if (sec !== cur || n > 4) cp = p; cur = sec; far = true; sw.q.push([p, n, sec]); px = py = wait = 0; };
  const drag = e => { const dx = e.clientX - ox, dy = e.clientY - oy, d = Math.hypot(dx, dy), m = d - LEASH; if (!(m > 0)) return; ox += dx / d * m; oy += dy / d * m;
    px += dx / d * m; py += dy / d * m; const n = Math.hypot(px, py), p = Math.atan2(py, -px) * 57.3, sec = sector(p, cur);
    if (sec !== cur && n < (!cur ? START : Math.abs((p - cp + 540) % 360 - 180) > 110 ? BACK : SWITCH)) return; commit(sec, p, n); };
  zl.onpointerdown = e => { if (st.id !== null) return; setDevice(e.pointerType === 'mouse' ? 'key' : 'touch'); st.id = e.pointerId; try { zl.setPointerCapture(e.pointerId); } catch {} ox = e.clientX; oy = e.clientY; far = false; cur = ''; px = py = wait = 0; sw.q.push(['new']); };
  zl.onpointermove = e => { if (e.pointerId === st.id) drag(e); };
  zl.onpointerup = zl.onpointercancel = zl.onlostpointercapture = e => { if (e.pointerId !== st.id) return; const cut = /cancel|lost/.test(e.type); if (!cut && e.clientX != null) drag(e); st.id = null; if (!far && !cut) sw.q.push(['tap']); ring(); };   // 滑很快時最後一段只出現在放手事件裡；點一下 = 沿浪壁拉平
  // 拇指是繞著手掌畫弧，會歪 10–25°：上、下、左、右各留 ±18° 以上，右下 (回切) 44° 寬，已經在滑的那一類再多 10°
  const SEC = [['左', -35, 35], ['下', 35, 116], ['右下', 116, 160], ['右', 160, 207], ['上', -125, -35]];
  const sector = (p, had) => { const in_ = ([, a, b], k) => [p, p + 360].some(v => v >= a - k && v <= b + k), was = SEC.find(s => s[0] === had); return was && in_(was, 10) ? was[0] : (SEC.find(s => in_(s, 0)) || SEC[4])[0]; };
  function swipe(s, p, d, sec) {   // net：這一筆比起點往右多少。往左滑完推回起點只算減速，不會變成回切
    const turnTo = (goal, k) => {
      const dir = Math.sign(goal - sw.T), g = s.ang || 0, l = clamp(s.lv || 0, -0.2, 0.9), a = clamp((g > 1.57 ? g : (g - l) / (1 + (g < l ? l / 1.22 : -l / 1.57))) * 57.3, -70, 175); if (sec !== sw.sec && dir && s.contact) sw.T = dir > 0 ? Math.min(goal, Math.max(sw.T, a)) : Math.max(goal, Math.min(sw.T, a));   // 新的一筆或換方向：從板頭現在的角度接著轉
      k *= 1 + (sw.run - d / 2) / BOOST; const n = Math.min(d * k, Math.abs(goal - sw.T)); sw.T += dir * n; return d - n / k; };
    if (sec !== sw.sec) sw.len = sw.run = 0; if (s.t - sw.at > 0.15) sw.run = 0; sw.len += d; sw.run += d; sw.net -= Math.cos(p / 57.3) * d; sw.at = s.t; const back = sw.T > 100 ? 2.2 : 1;
    const speed = (v, n) => { sw.dir = 0; sw.sp = v; sw.spT = clamp((sw.spT > 0 ? sw.spT : 0.5) + n * 0.02, 0, 3); };
    if (sec === '上' || sec === '下') { turnTo(sec === '上' ? -70 : clamp(p + 20, 55, 90), sec === '上' ? GAIN * 0.8 * back : GAIN); sw.dir = sec === '上' ? 1 : -1; if (sw.len > 12) sw.sp = sw.spT = 0; }
    else if (sec === '左') { const r = turnTo(0, GAIN * back); if (sw.len > 6 && (r > 0 && Math.abs(sw.T) < 3 || !s.contact || s.t - s.popAt < 0.6)) { if (sw.sp > 0) sw.spT = 0; speed(-1, r); } }
    else if (sec === '右下' || sw.net > 75 || sw.T > 60) { turnTo(170, sec === '右下' ? GAIN * 2 : GAIN * 3); sw.sp = sw.spT = 0; sw.dir = -1; }
    else if (sw.len > 6) { if (sw.sp < 0) sw.spT = 0; speed(1, d); }
    sw.sec = sec;
  }
  // 每一幀：套用這段時間的滑動，再看要不要慢慢回到沿浪壁
  function heading(s, dt) {
    { const n = Math.hypot(px, py); if (st.id !== null && cur && n >= 8) { if ((wait += dt) > 0.2) { const p = Math.atan2(py, -px) * 57.3; commit(sector(p, cur), p, n); } } else wait = 0; }
    for (const [p, d, sec] of sw.q) if (p === 'tap') { level(); s.goH = null; } else if (p === 'new') sw.sec = '', sw.net = 0; else swipe(s, p, d, sec); sw.q.length = 0;
    const idle = s.t - sw.at, was = sw.T, ease = tau => { sw.T *= Math.exp(-dt / tau); };
    if (!s.contact) { if (s.airT > 0.28) sw.air = true; } else if (sw.air) { sw.air = false; sw.T = 0; }
    else if (s.tz > 0.5) ease(0.5); else if (idle > 0.45 && s.clip > 0.25 && !(st.act && idle < 1.5)) ease(0.35);   // 已經到浪頂或浪底附近：拉平，除非又滑了一次
    if (idle > (sw.T > 100 ? 1.6 : 2.2)) sw.T -= Math.sign(sw.T) * Math.min(Math.abs(sw.T), 50 * dt);      // 很久沒滑：慢慢回到沿浪壁
    if (idle > 0.3 && Math.abs(sw.T) < 6) sw.T = 0; if (st.id === null || !far) { sw.spT -= dt; if (sw.spT <= 0) sw.sp = sw.spT = 0; }
    if (was && !sw.T) s.goH = clamp(s.u * s.w.kf, 0.55, 1.45);   // 拉平之後就守在現在的高度
    ring(); const T = sw.T, y = idle < 0.6 && sw.dir ? sw.dir : T < -6 ? 1 : T > 6 ? -1 : 0;
    return T || sw.sp || y ? [sw.sp || clamp((T - 88) / 25, 0, 1), y, T / 57.3] : [0, 0, null];
  }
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
    const up = k('KeyW', 'ArrowUp'), dn = k('KeyS', 'ArrowDown');
    let x = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0), y = ramp('U', up, dt) - ramp('D', dn, dt), T = null;
    if (!stand || x || y) { level(); sw.q.length = 0; } else [x, y, T] = heading(s, dt);   // 有按方向鍵就完全照鍵盤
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
    const crouch = !prone && a && arm, d = stand ? Surf.steer(s, x, y, crouch, dt, T) : { lean: 0, weight: 0, hand: false };
    return { ...d, paddle: prone && (up || a), pop, crouch, step, hand: d.hand || k('KeyF') };
  }
  // 依狀態更新右手按鈕
  function label(s) {
    const r = ready(s), t = s.state === 'prone' ? (r ? (wasAct ? '放開起乘' : '按一下起乘') : '按住划水') : s.contact ? '按住蹲低' : '';
    if (act.textContent !== t) act.textContent = t; act.classList.toggle('hot', r);
  }
  // 同一段說明，依裝置換成對應的操作名稱
  const D = { '↑': '上', '↓': '下', '←': '左', '→': '右' };
  const T = [[/放開就會自己守住高度/g, '滑一下轉一點，點一下拉平'], [/放開 [↑↓←→]/g, '手指放開'], [/([↑↓←→]) 往/g, (_, c) => '往' + D[c] + '滑到'], [/([↑↓←→]) ([加減])/g, (_, c, v) => '往' + D[c] + '滑' + v], [/輕按 ↑ ↓/g, '上下輕滑'], [/↓ \+ →/g, '往右下滑'], [/← 或 →/g, '往左或右滑'], [/↑ 或 ↓/g, '往上或下滑'], [/↓ 和 ↑ 輪流按/g, '上下輪流滑'], [/點一下 ([↑↓←→])/g, (_, c) => '往' + D[c] + '輕滑'], [/\(Space\)/g, ''], [/按住再放開 Space/g, '按住再放開右半邊'], [/按住 Space/g, '按住右半邊'], [/放開 Space/g, '放開右手'], [/按(一下)? Space/g, '按一下右半邊'], [/按 Q/g, '右半邊下滑'], [/用 Q/g, '右半邊下滑'], [/用 E/g, '右半邊上滑'], [/\bE\b/g, '右半邊上滑'], [/\bQ\b/g, '右半邊下滑'], [/\bSpace\b/g, '右半邊'], [/([↑↓←→])/g, (_, c) => '往' + D[c] + '滑'], [/方向鍵/g, '手指']];
  // 左右「按住」= 滑過去後手指不放，寫成「滑住」；上下和右下滑過去就會停在那個方向，要轉多一點就滑長一點
  const say = t => device === 'touch' ? T.reduce((x, [a, b]) => x.replace(a, b), t || '').replace(/(一直按住|按住|按) ?((?:往[上下左右或]+|上下輪流)滑)(?: ?(?:再)?久一點)?/g, (_, a, b) => a === '按' || b[0] === '上' ? b : /往[左右](或[左右])?滑/.test(b) ? b + '住' : a === '按住' ? b + '長一點' : '一直' + b).replace(/([\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, '$1') : t || '';
  return { read, label, get held() { return wasAct; }, ready, say, clear, keys, touch: () => ({ T: sw.T, sp: sw.sp }), onDevice: f => on.push(f), get device() { return device; } };
})();
