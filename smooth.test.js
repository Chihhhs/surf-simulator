// 轉向順暢度量測：真的把鍵盤／觸控事件送進 controls.js，再逐幀看板頭怎麼動。node smooth.test.js [目錄]   V=1 印出每個案例
// 每個案例都和「同一道浪、同一刻什麼都不按」的對照組比，差值才是玩家造成的轉向
const fs = require('fs'), vm = require('vm'), path = require('path'), DIR = path.resolve(__dirname, (require.main === module ? process.argv[2] : process.env.SDIR) || '.'), VB = process.env.V;
const src = fs.readFileSync(DIR + '/physics.js', 'utf8') + '\n' + fs.readFileSync(DIR + '/controls.js', 'utf8') + '\nglobalThis.__o = { Surf, Controls };';
const code = new vm.Script(src), DT = 1 / 60, wrap = d => ((d + 540) % 360 + 360) % 360 - 180;
const med = a => { const b = a.filter(x => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; }, pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; }, max = a => a.reduce((x, y) => Math.max(x, y), -Infinity);
function page(touch) {   // 假的 DOM：只有 controls.js 用得到的部分
  const els = {}, win = {}, el = id => els[id] ??= { id, hidden: id === 'pause', style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setPointerCapture() {}, textContent: '' };
  const box = { document: { getElementById: el, body: { dataset: {} } }, matchMedia: () => ({ matches: touch }), addEventListener: (n, f) => { win[n] = f; }, console, Math };
  code.runInNewContext(box);
  const pe = (id, n, x, y) => { const f = el(id)['onpointer' + n]; if (f) f({ pointerId: 1, pointerType: 'touch', clientX: x, clientY: y, preventDefault() {}, timeStamp: 0 }); };
  return { ...box.__o, key: (c, d) => win[d ? 'keydown' : 'keyup']({ code: c, preventDefault() {} }), pe };
}
const K = { U: 'ArrowUp', D: 'ArrowDown', L: 'ArrowLeft', R: 'ArrowRight', S: 'Space' };
const press = (t, k, d) => [...k].flatMap(c => [[t, p => p.key(K[c], 1)], [t + d, p => p.key(K[c], 0)]]);
// 滑動：ang 以畫面為準（0 右、-90 下、90 上），花 dur 秒滑 n px，之後按住 hold 秒；wob = 手指側向抖動的 px
const swipe = (t, n, ang, { dur = 0.12, hold = 0, wob = 0, bend = 0 } = {}) => { const N = Math.max(2, Math.round(dur * 120)), o = [[t, p => p.pe('zoneL', 'down', 200, 400)]]; let x = 200, y = 400;
  for (let i = 1; i <= N; i++) { const a = (ang + bend * (i / N - 0.5)) * Math.PI / 180, w = wob * (Math.sin(i * 2.1) - Math.sin((i - 1) * 2.1)); x += Math.cos(a) * n / N - Math.sin(a) * w; y -= Math.sin(a) * n / N + Math.cos(a) * w; const X = x, Y = y; o.push([t + dur * i / N, p => p.pe('zoneL', 'move', X, Y)]); }
  o.push([t + dur + hold, p => p.pe('zoneL', 'up', x, y)]); return o; };
/* at：'trim' = 站起來後什麼都不按 2.5 秒；'far' = 先按左跑到浪肩；'near' = 先按右等崩潰點靠近；'pop' = 剛站起來那一刻 */
const pages = {}, snaps = {}, copy = m => { const o = {}; for (const k of Object.keys(m)) if (k !== 'w' && k !== 'b') o[k] = structuredClone(m[k]); return o; };
function run(wk, bk, ev, sec, { at = 'trim', seed = 1, touch = false, dt = DT } = {}) {
  const p = pages[touch] ??= page(touch), { Surf: S, Controls: C } = p, F = [], id = [wk, bk, at, seed, dt, touch].join(); let m; const go = () => { const i = C.read(m, dt); m.step(dt, i); return i; };
  C.clear(); if (!snaps[id]) {   // 同一個起點只模擬一次，之後從快照開始
    m = new S.Sim(S.WAVES[wk], S.BOARDS[bk], { seed, events: false, level: 'easy' });
    while (m.state !== 'stand' && !m.end) m.step(DT, { lean: 0, weight: 0, paddle: true, pop: m.state === 'prone' && m.readyT > 0.3 });
    const until = (k, ok, max) => { p.key(K[k], 1); while (!m.end && !ok() && m.stats.time < max) go(); p.key(K[k], 0); };
    if (at === 'far') { until('L', () => m.p[2] >= 13, 12); for (let i = 0; i < 12; i++) go(); } else if (at === 'near') until('R', () => m.p[2] <= 6, 14); else if (at !== 'pop') while (!m.end && m.stats.time < (at === 'late' ? 6 : 2.5)) go();
    snaps[id] = { m, own: copy(m), amp: m.w.amp, pitch: m.w.pitch }; C.clear();
  }
  const Z = snaps[id]; m = Object.assign(Object.create(Object.getPrototypeOf(Z.m)), structuredClone(Z.own), { w: Z.m.w, b: Z.m.b }); m.w.amp = Z.amp; m.w.pitch = Z.pitch;
  const q = ev.map((e, i) => [...e, i]).sort((a, b) => a[0] - b[0] || a[2] - b[2]); let h = m.heading(), un = h, k = 0;
  for (let t = 0; t < sec && !m.end; t += dt) { let ev = 0; while (k < q.length && q[k][0] <= t + 1e-9) q[k++][1](p), ev = 1; const i = go(), g = m.heading(); un += wrap(g - h); h = g; F.push({ t: t + dt, ev, tl: i.lean, lean: m.lean, om: m.om, a: un, H: m.u * m.w.kf, s: m.p[2], V: m.Vr, air: !m.contact, g: m.g }); }
  F.end = m.end && m.end.kind; F.why = m.end && m.end.why; F.m = m; return F;
}
const WV = ['beach', 'point', 'reef'], BD = ['long', 'mid', 'short', 'fish'], each = f => WV.flatMap(w => BD.map(b => f(w, b)));
const cache = {}, twin = (w, b, sec, o = {}) => cache[[w, b, o.at, o.seed, o.dt]] ??= run(w, b, [], 6, o);
const out = {}, rec = (k, v, u = '') => { out[k] = v; console.log('  ' + k.padEnd(34), typeof v === 'number' ? v.toFixed(2) + u : v); };
// 和對照組差 deg 度的時間；dir：+1 朝浪底、-1 朝浪頂
const reach = (F, B, dir, deg, t0 = 0) => { const i0 = F.findIndex(f => f.t > t0); if (i0 < 0) return NaN; const z = F[i0].a - B[i0].a; for (let i = i0; i < Math.min(F.length, B.length); i++) if ((F[i].a - B[i].a - z) * dir > deg) return F[i].t - t0; return NaN; };
const since = (F, t0, ok) => { const f = F.find(f => f.t > t0 && ok(f)); return f ? f.t - t0 : NaN; };
// 抖動：lean 目標在 0.3 秒內來回翻轉的次數（幅度要超過 0.3，不含玩家自己換鍵）；跳動：單幀變化
function rough(F) {
  let flips = 0, last = null, tj = 0, dom = [], jk = [], da = 0, ext = F[0].tl, dirn = 0, tEx = 0;
  for (let i = 1; i < F.length; i++) {
    const f = F[i], p = F[i - 1]; if (f.air || p.air) { dirn = 0; ext = f.tl; continue; }
    tj = Math.max(tj, Math.abs(f.tl - p.tl)); dom.push((f.om - p.om) / DT); da = Math.max(da, Math.abs(f.a - p.a));
    if (dom.length > 1) jk.push(Math.abs(dom[dom.length - 1] - dom[dom.length - 2]) / DT);
    if (f.ev) { dirn = 0; ext = f.tl; last = null; continue; }   // 玩家自己換鍵不算抖動
    if (!dirn) { if (Math.abs(f.tl - ext) > 0.3) dirn = Math.sign(f.tl - ext), ext = f.tl, tEx = f.t; } else if ((f.tl - ext) * dirn > 0) ext = f.tl, tEx = f.t; else if ((ext - f.tl) * dirn > 0.3) { if (last != null && f.t - last < 0.3) flips++; last = f.t; dirn = -dirn; ext = f.tl; tEx = f.t; }
  }
  return { flips, tj, acc: max(dom.map(Math.abs)), jk: pct(jk, 0.99), da };
}
module.exports = { run, twin, press, swipe, reach, since, rough, each, med, WV, BD, wrap };
if (require.main === module) {
  const T0 = Date.now(), tab = (n, r) => VB && console.log('    ' + n.padEnd(14), r.join('  '));
  console.log(`[${DIR}]\nA 反應延遲（秒，四板 × 三浪）`);
  for (const [n, k, d, at] of [['按 ↓', 'D', 1], ['按 ↑', 'U', -1], ['按 ↓→（浪肩）', 'DR', 1, 'far'], ['剛站起來按 ↓', 'D', 1, 'pop'], ['剛站起來按 ↑', 'U', -1, 'pop']]) { const L = each((w, b) => reach(run(w, b, press(0, k, 1.2), 1.2, { at }), twin(w, b, 6, { at }), d, 5)); tab(n, L.map(x => x.toFixed(2))); rec(n + '：轉過 5° 中位', med(L)); rec(n + '：最慢', max(L.map(x => x || 9))); }
  for (const [n, a, b, d] of [['↓ → ↑', 'D', 'U', -1], ['↑ → ↓', 'U', 'D', 1]]) { const L = each((w, bd) => { const F = run(w, bd, [...press(0, a, 0.6), ...press(0.6, b, 1.2)], 1.8); return since(F, 0.6, f => f.om * d < -0.6); }); tab(n, L.map(x => x.toFixed(2))); rec(`換向 ${n} 轉過來 中位`, med(L)); rec(`換向 ${n} 最慢`, max(L.map(x => x || 9))); }
  console.log('B 突跳與抖動（所有情境逐幀）');
  const SC = { '短按 0.05': [...press(0, 'D', 0.05), ...press(1, 'U', 0.05)], '短按 0.15': [...press(0, 'D', 0.15), ...press(1, 'U', 0.15)], '短按 0.3': [...press(0, 'D', 0.3), ...press(1, 'U', 0.3)], '快速換向': [0, 1, 2, 3, 4, 5].flatMap(i => press(i * 0.25, i % 2 ? 'U' : 'D', 0.25)), '長按↓': press(0, 'D', 3), '長按↑': press(0, 'U', 1.5), '長按→': press(0, 'R', 3), '下上': [...press(0, 'D', 0.8), ...press(0.8, 'U', 0.8)], '蹲↑': [...press(0, 'D', 0.8), ...press(0.4, 'S', 1), ...press(0.8, 'U', 0.9)], '不按': [] };
  const CB = { '回切長按': press(0, 'DR', 4), '回切→↑': [...press(0, 'DR', 1.6), ...press(1.6, 'U', 1)], '回切短': press(0, 'DR', 0.6), '回切放開': press(0, 'DR', 1.4) };
  const all = [], byS = {}; for (const [set, at] of [[SC, 'trim'], [CB, 'far']]) for (const n in set) { byS[n] = each((w, b) => { const F = run(w, b, set[n], 4, { at }), r = rough(F); r.id = `${n} ${w}/${b}`; all.push(r); return r; }); tab(n, [`抖動 ${byS[n].reduce((a, r) => a + r.flips, 0)}`, `目標跳 ${max(byS[n].map(r => r.tj)).toFixed(2)}`, `角加速 ${max(byS[n].map(r => r.acc)).toFixed(0)}`, `jerk ${max(byS[n].map(r => r.jk)).toFixed(0)}`, `每幀 ${max(byS[n].map(r => r.da)).toFixed(1)}°`]); }
  rec('抖動總次數', all.reduce((a, r) => a + r.flips, 0)); rec('有抖動的案例數', `${all.filter(r => r.flips).length} / ${all.length}`); rec('lean 目標單幀跳動 中位', med(all.map(r => r.tj))); rec('角加速度尖峰 中位', med(all.map(r => r.acc)), ' rad/s²'); rec('角加速度尖峰 最大', max(all.map(r => r.acc)), ' rad/s²'); rec('jerk p99 中位', med(all.map(r => r.jk)), ' rad/s³'); rec('jerk p99 最大', max(all.map(r => r.jk)), ' rad/s³'); rec('板頭單幀最大轉角', max(all.map(r => r.da)), '°');
  console.log('C 放開後的過頭與震盪');
  for (const [n, ev, t0] of [['↓ 0.6s', press(0, 'D', 0.6), 0.6], ['↑ 0.6s', press(0, 'U', 0.6), 0.6], ['↓ 0.2s', press(0, 'D', 0.2), 0.2], ['↓↑ 各 0.6s', [...press(0, 'D', 0.6), ...press(0.6, 'U', 0.6)], 1.2]]) {
    const L = each((w, b) => { const F = run(w, b, ev, t0 + 4); if (F.length < (t0 + 3.9) * 60) return null; const G = F.filter(f => f.t > t0), end = med(G.slice(-60).map(f => f.a)); let z = 0, e = 0, d = 0, hz = 0, hd = 0, he = G[0].H; for (const f of G) { const x = f.a - end; if (!d && Math.abs(x) > 4) d = Math.sign(x); else if (d && x * d < -4) z++, d = -d; if (!hd) { if (Math.abs(f.H - he) > 0.1) hd = Math.sign(f.H - he), he = f.H; } else if ((f.H - he) * hd > 0) he = f.H; else if ((he - f.H) * hd > 0.1) hz++, hd = -hd, he = f.H; } let i = G.length - 1; while (i > 0 && Math.abs(G[i].a - end) < 6) i--; const sw = x => { const y = G.filter(f => f.t > t0 + x).map(f => f.a); return max(y) + max(y.map(v => -v)); }; return { z, hz, set: G[i].t - t0, w1: sw(0.8), w2: sw(2) }; }).filter(Boolean);
    tab(n, L.map(l => `${l.z}/${l.hz}/${l.set.toFixed(1)}`)); rec(`${n}：放開 0.8 秒後／2 秒後還擺幾度（平均）`, `${(L.reduce((a, l) => a + l.w1, 0) / L.length).toFixed(1)} / ${(L.reduce((a, l) => a + l.w2, 0) / L.length).toFixed(1)}`); rec(`${n}：板頭穩定（±6°）中位`, med(L.map(l => l.set)), ' s'); rec(`${n}：最慢`, max(L.map(l => l.set)), ' s'); rec(`${n}：來回擺（板頭／高度）平均`, `${(L.reduce((a, l) => a + l.z, 0) / L.length).toFixed(2)} / ${(L.reduce((a, l) => a + l.hz, 0) / L.length).toFixed(2)}`);
  }
  console.log('D 滑動長度 → 轉角（度，比對照組多轉的最大值；12 格中位）');
  const LEN = [15, 25, 40, 60, 80, 110, 150], turnOf = (w, b, ev, at, dir, sec = 2) => { const F = run(w, b, ev, sec, { at, touch: true }), B = twin(w, b, 6, { at }); return max(F.slice(0, B.length).map((f, i) => (f.a - B[i].a) * dir)); }; let mono = 0, pairs = 0;
  const T = {}; for (const [n, ang, dir, at] of [['往下', -90, 1], ['往上', 90, -1], ['往右下（浪肩）', -45, 1, 'far']]) { const R = LEN.map(l => each((w, b) => turnOf(w, b, swipe(0, l, ang), at, dir, 2.5))); for (let c = 0; c < 12; c++) for (let i = 1; i < LEN.length; i++) { pairs++; if (R[i][c] < R[i - 1][c] - 1.5) mono++; } T[n] = R; rec(`${n} ${LEN.join('/')}px`, R.map(r => med(r).toFixed(0)).join(' / ')); if (VB) BD.forEach((b, i) => tab(b, R.map(r => med([0, 1, 2].map(k => r[k * 4 + i])).toFixed(0)))); }
  rec('越長反而轉越少的組合', `${mono} / ${pairs}`);
  rec('連滑 40px × 1/2/3（往下）', [1, 2, 3].map(k => med(each((w, b) => turnOf(w, b, Array.from({ length: k }, (_, i) => swipe(i * 0.22, 40, -90, { dur: 0.1 })).flat(), 'trim', 1))).toFixed(0)).join(' / '));
  rec('同樣 60px 花 0.06/0.12/0.25/0.4s', [0.06, 0.12, 0.25, 0.4].map(d => med(each((w, b) => turnOf(w, b, swipe(0, 60, -90, { dur: d }), 'trim', 1))).toFixed(0)).join(' / '));
  rec('同樣 60px，位置 剛站起/2.5s/6s/浪肩', ['pop', 'trim', 'late', 'far'].map(a => med(each((w, b) => turnOf(w, b, swipe(0, 60, -90), a, 1))).toFixed(0)).join(' / '));
  rec('手指抖 0/2/4px（往下偏 20°，80px）', [0, 2, 4].map(k => med(each((w, b) => turnOf(w, b, swipe(0, 80, -70, { wob: k }), 'trim', 1))).toFixed(0)).join(' / '));
  rec('弧形滑 0/40/80°（往下 80px）', [0, 40, 80].map(k => med(each((w, b) => turnOf(w, b, swipe(0, 80, -90, { bend: k }), 'trim', 1))).toFixed(0)).join(' / '));
  console.log('E 滑動方向歪掉（浪肩，80px 後按住 0.8 秒；最大板頭角度，度）');
  const ANG = [-90, -80, -70, -65, -60, -50, -45, -30, -20, -10, 0], E = ANG.map(a => each((w, b) => max(run(w, b, swipe(0, 80, a, { hold: 0.8 }), 2.2, { at: 'far', touch: true }).map(f => f.a)))); rec(ANG.join('/'), E.map(r => med(r).toFixed(0)).join(' / ')); rec('相鄰角度最大落差（每 10°）', max(E.slice(1).map((r, i) => Math.abs(med(r) - med(E[i])) * 10 / (ANG[i + 1] - ANG[i]))), '°');
  console.log('F 特殊時刻');
  const L = each((w, b) => rough(run(w, b, [], 2, { at: 'pop' }))); rec('剛站起來不按：抖動／角加速尖峰', `${L.reduce((a, r) => a + r.flips, 0)} / ${max(L.map(r => r.acc)).toFixed(0)}`);
  const land = ['short', 'fish'].flatMap(b => ['point', 'reef'].flatMap(w => [0, 1].flatMap(sp => [0.3, 0.45, 0.6].map(d => { const F = run(w, b, [...press(0, 'D', 0.9), ...press(0.9, 'S', d), ...press(0.9, 'U', 1), ...(sp ? press(1.9, 'L', 0.5) : [])], 4.5, { at: 'near' }), i = F.findIndex((f, i) => i > 15 && !f.air && F[i - 1].air && F[i - 15].air); if (i < 0) return null; const G = F.slice(i, i + 48); return { fall: F.end === 'wipeout', acc: max(G.slice(1).map((f, j) => Math.abs(f.om - G[j].om) / DT)), flips: rough(G).flips }; })))).filter(Boolean);
  rec('落地：次數／落水／0.8 秒內抖動', `${land.length} / ${land.filter(l => l.fall).length} / ${land.reduce((a, l) => a + l.flips, 0)}`); rec('落地：角加速尖峰 中位', med(land.map(l => l.acc)), ' rad/s²');
  const cb = each((w, b) => { const F = run(w, b, press(0, 'DR', 4), 4, { at: 'far' }); return { mx: max(F.map(f => f.a)), wr: F.some(f => f.a > 200) ? 1 : 0, end: F.end }; }); rec('回切長按：最大角度中位', med(cb.map(c => c.mx)), '°'); rec('繞過 180° 失控的格數', cb.reduce((a, c) => a + c.wr, 0)); rec('4 秒內落水的格數', cb.filter(c => c.end === 'wipeout').length);
  console.log(`共 ${((Date.now() - T0) / 1000).toFixed(0)} 秒`); if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out));
}
