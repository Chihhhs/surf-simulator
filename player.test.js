// 用玩家真正的方向輸入（畫面方向：x 右、y 上）加上反應延遲來玩。node player.test.js [rides1 | rides2 | long | mid | short | fish]，不加參數就全部跑
const S = require('./physics.js'), { clamp } = S, H = m => m.u * m.w.kf;
function play(wk, bk, ctl, o = {}) {
  const m = new S.Sim(S.WAVES[wk], S.BOARDS[bk], { seed: o.seed || 1, events: !!o.events, level: o.level || 'easy' }); let mx = 0; const seen = [];
  while (!m.end && m.t < 60) {
    let i = { lean: 0, weight: 0, paddle: true, pop: m.state === 'prone' && m.readyT > 0.3 };
    if (m.state === 'stand') { const t = m.stats.time; seen.push({ t, s: m.p[2], h: H(m), win: m.win && { id: m.win.id, phase: m.win.phase } }); while (seen.length > 1 && t - seen[1].t > 0.3) seen.shift();   // 只看得到 0.3 秒前的畫面
      const [x = 0, y = 0, crouch = false] = ctl(m, t, seen[0]) || []; i = { ...S.steer(m, x, y, crouch), crouch }; }
    if (i.weight != null && o.act) Object.assign(i, m._o); m.step(1 / 60, i); mx = Math.max(mx, m.p[2]); }
  return [m, mx];
}
// 用玩家按得到的鍵做每個動作（m._o：走板與其他鍵）
const cyc = (m, t, a) => { let k = 0, p = t % a.reduce((x, y) => x + y[0], 0); for (const q of a) { if (p < q[0]) return q[1]; p -= q[0]; } return []; };
const nose = n => (m, t, o) => { const f = m.step_; m._o = { step: 0 }; if (o.s > 5 && !f) return [1, 0]; const tap = t % 0.6 < 0.1; if (o.s < 1.3 && f) { if (tap) m._o.step = -1; return []; } if (o.s > 7 && f) { if (tap) m._o.step = -1; return []; } if (f < n && tap) m._o.step = 1; return []; };
const MV = {
  trim: () => [], bottom: (m, t) => cyc(m, t, [[1, [0, -1]], [1, [0, 1]]]), carve: (m, t) => cyc(m, t, [[0.8, [0, -1]], [0.8, [0, 1]]]),
  cutback: (m, t, o) => { if (m._c == null && o.s > 9 && t > 2) m._c = t; const d = t - m._c; if (d > 6) m._c = null; return d < 1.1 ? [1, -1] : d < 1.8 ? [0, 1] : [m._c == null ? -1 : 0, 0]; },
  roundhouse: (m, t, o) => { if (m._c == null && o.s > 9 && t > 2) { m._c = 1; } if (m._c === 1) { if (o.s < 5.5) m._c = 2, m._t = t; return [1, -1]; } if (m._c === 2) { if (t - m._t > 1.2) m._c = null; return [0, 1]; } return [-1, 0]; },
  top: (m, t) => cyc(m, t, [[0.9, [0, -1]], [1, [0, 1]], [m.b.L > 2.5 ? 0.6 : 0.32, [m.b.moves.includes('snap') ? 0 : 1, -1]], [0.8, []]]),
  snap: (m, t) => cyc(m, t, [[1, [0, -1]], [0.9, [0, 1]], [0.6, [1, -1]]]), dropknee: (m, t, o) => o.s > 6 && t % 5 > 3.8 ? [1, -1, true] : o.s < 7 ? [-1, 0] : [],
  cross: (m, t) => { m._o = { step: t > 2 && t % 1 < 0.1 && m.step_ < 2 ? 1 : 0 }; return []; }, hang5: nose(3), hang10: nose(4),
  floater: (m, t, o) => o.s > 2.5 ? [1, 0] : [0, 1], barrel: (m, t, o) => { if (m.stats.tubeNow > 1) m._x = 1; if (o.s > 3) m._x = 0; return m._x ? [-1, 0, true] : o.s > 4 ? [1, 0] : o.s > -1 ? [1, 0, true] : [0, 0, true]; },
  air: (m, t, o) => { m._p ??= 0; if (m._p === 0 && o.s < 6) m._p = t; const d = m._p ? t - m._p : -1; if (d > 4) m._p = 0; return d < 0 ? [1, 0] : d < 0.9 ? [0, -1] : d < 1.9 ? [0, 1, o.h > 0.5] : []; },
  reverse: (m, t, o) => m.contact ? MV.air(m, t, o) : [-1, 0] };
const at = (a, d, x, y) => (m, t) => t > a && t < a + d ? [x, y] : [];
const zig = (up, dn) => (m, t) => t < 1.5 ? [] : (t - 1.5) % (up + dn) < dn ? [0, -1] : [0, 1];
const react = (m, t, o) => { const w = o.win; if (w && w.id === 'closeout') return [-1, 0]; if (w && w.id === 'pitch' && m.w.hollow0 > 0.15) return [-1, 0, true]; if (o.s < 3) return [-1, 0]; if (o.s > 19) return [1, 0]; return zig(0.8, 0.8)(m, t); };
const T = {
  '不按': [() => []], '↑ 0.3s': [at(1.5, 0.3, 0, 1)], '↑ 0.8s': [at(1.5, 0.8, 0, 1)], '一直 ↑': [(m, t) => t > 1.5 ? [0, 1] : []], '↓ 0.3s': [at(1.5, 0.3, 0, -1)], '↓ 1s': [at(1.5, 1, 0, -1)], '一直 ↓': [(m, t) => t > 1.5 ? [0, -1] : []],
  '一直 ←': [(m, t) => t > 1.5 ? [-1, 0] : []], '一直 →': [(m, t) => t > 1.5 ? [1, 0] : []], '↓→ 1s': [at(3, 1, 1, -1)], '上下各 0.8s': [zig(0.8, 0.8)], '上下各 0.5s': [zig(0.5, 0.5)], '上下各 1.2s': [zig(1.2, 1.2)],
  '不按＋事件': [() => [], { events: true }], '不按＋事件(一般)': [() => [], { events: true, level: 'normal' }], '新手＋事件(充裕)': [react, { events: true }], '新手＋事件(一般)': [react, { events: true, level: 'normal' }], '新手＋事件(很短)': [react, { events: true, level: 'hard' }] };
const only = process.argv[2], out = {};
for (const [n, [c, o]] of Object.entries(T).filter((_, i) => !only || only === 'rides' + (i % 2 + 1))) { const row = []; let sum = 0, k = 0, sc = 0; for (const w in S.WAVES) for (const b in S.BOARDS) { const L = [1, 2, 3].map(seed => play(w, b, c, { ...o, seed })); const md = L.map(([m]) => m.stats.time).sort((a, b) => a - b)[1]; for (const [m] of L) { sum += m.stats.time; sc += m.score(); k++; } row.push(`${w[0]}/${b[0]} ${md.toFixed(0)}${L.map(([m]) => m.end.kind[0]).join('')}`); } out[n] = sum / k; console.log(n.padEnd(14), `平均 ${(sum / k).toFixed(0)}s 分數 ${(sc / k).toFixed(1)}｜`, row.join('  ')); }
if (process.env.WHY) for (const w in S.WAVES) for (const b in S.BOARDS) { const [m] = play(w, b, T[process.env.WHY][0], T[process.env.WHY][1]); console.log(w, b, m.stats.time.toFixed(1), m.end.why, JSON.stringify(m.moves), JSON.stringify(m.winLog.map(l => l.id + ':' + l.text))); }
console.log('\n動作：每格是「做成的場數 / 6」');
const bad = [];
for (const [b, B] of Object.entries(S.BOARDS)) if (!only || only === b) for (const id of B.moves) { let any = 0; const row = Object.keys(S.WAVES).map(w => { let n = 0; for (let s = 1; s <= 6; s++) n += play(w, b, MV[id], { seed: s * 1.7, act: 1 })[0].moves[id] ? 1 : 0; any += n; return w + ' ' + n; }); if (!any) bad.push(b + '/' + id); console.log(any ? 'ok ' : 'XX ', b.padEnd(6), id.padEnd(11), row.join('  ')); }
const need = { '新手＋事件(充裕)': 30, '新手＋事件(一般)': 20, '上下各 0.8s': 30, '上下各 1.2s': 25, '↑ 0.8s': 35, '↓ 1s': 35 }; for (const k in out) if (out[k] < need[k]) bad.push(k);
const ok = !bad.length; console.log(ok ? '通過' : '未通過 ' + bad); process.exitCode = ok ? 0 : 1;
module.exports = { out };
