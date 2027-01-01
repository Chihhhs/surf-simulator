// 動作判斷測試：用玩家的方向輸入做動作，看判定成什麼。node recognise.test.js   加 V=1 印出每個弧線
const S = require('./physics.js'), H = m => m.u * m.w.kf, bad = [], check = (ok, t) => { console.log(ok ? 'ok ' : 'XX ', t); if (!ok) bad.push(t); };
const grades = [0, 0, 0], byMove = {}, late = []; let tips = 0, time = 0;
// tag：這一刻玩家想做的動作。弧線開始時的 tag 就是「想做的動作」
const arc0 = S.Sim.prototype.arc; let onArc = null;
S.Sim.prototype.arc = function (T) { const n = this.pend.length; arc0.call(this, T); if (onArc) onArc(this, T, this.pend[n]); };
function play(wk, bk, ctl, seed, tap) {
  const m = new S.Sim(S.WAVES[wk], S.BOARDS[bk], { seed, events: false, level: 'easy' }), seen = [], tags = []; let n = 0; m.tagAt = t => { let g = ''; for (const x of tags) if (x[0] <= t + 0.05) g = x[1]; return g; };
  while (!m.end && m.t < 60) {
    let i = { lean: 0, weight: 0, paddle: true, pop: m.state === 'prone' && m.readyT > 0.3 };
    if (m.state === 'stand') {
      const t = m.stats.time; seen.push({ t, s: m.p[2], h: H(m) }); while (seen.length > 1 && t - seen[1].t > 0.3) seen.shift();   // 反應延遲 0.3 秒
      m._o = {}; const [x = 0, y = 0, crouch = false, tag = ''] = ctl(m, t, seen[0]) || []; i = { ...S.steer(m, x, y, crouch), crouch, ...m._o };
      if (!tags.length || tags[tags.length - 1][1] !== tag) tags.push([m.t, tag]);
    }
    const P = m.pend.slice(), k = m.log.length; m.step(1 / 60, i); if (tap) tap(m);
    for (; n < m.log.length; n++) { const l = m.log[n]; grades[l.grade]++; (byMove[l.id] ??= [0, 0, 0])[l.grade]++; if (n >= k && P.length && P[n - k]) late.push(m.t - P[n - k].at); }
  }
  tips += m.tips.length; time += m.stats.time; return m;
}
const cyc = (t, a) => { let p = t % a.reduce((x, y) => x + y[0], 0); for (const q of a) { if (p < q[0]) return q[1]; p -= q[0]; } return []; };
const far = (m, o, id, dn, until) => (m._c == null && o.s > 9 && m.stats.time > 2 ? m._c = m.stats.time : 0, m._c == null ? [-1, 0] : until(m.stats.time - m._c) ? [1, -1, dn, id] : (m.stats.time - m._c > 6 ? m._c = null : 0, [0, m.stats.time - (m._c ?? -9) < 2.4 ? 1 : 0, false, '收尾']));
const nose = n => (m, t, o) => { const f = m.step_, tap = t % 0.6 < 0.1; if (o.s > 5 && !f) return [1, 0]; if (f && (o.s < 1.3 || o.s > 7)) { if (tap) m._o.step = -1; return []; } if (f < n && tap) m._o.step = 1; return []; };
const air = rot => (m, t, o) => { if (rot && !m.contact) return [-1, 0]; m._p ??= 0; if (!m._p && o.s < 6) m._p = t; const d = m._p ? t - m._p : -1; if (d > 4) m._p = 0; return d < 0 ? [1, 0] : d < 0.9 ? [0, -1] : d < 1.9 ? [0, 1, o.h > 0.5] : []; };
const MV = {
  bottom: (m, t) => cyc(t, [[1, [0, -1]], [1, [0, 1, false, 'bottom']], [2, []]]),
  carve: (m, t, o) => { if (!m._k && o.s < 6.3 && o.s > 3 && o.h > 0.9 && t > 2) m._k = t; const d = t - m._k; if (d > 4) m._k = 0; return !m._k ? [o.s > 6 ? 1 : -1, 0] : d < 0.9 ? [1, -1, false, 'carve'] : d < 1.6 ? [0, 1, false, '收尾'] : []; },
  cutback: (m, t, o) => far(m, o, 'cutback', false, d => d < 1.1), dropknee: (m, t, o) => far(m, o, 'dropknee', true, d => d < 1.1),
  roundhouse: (m, t, o) => { if (!m._c && o.s > 8 && t > 2) m._c = 1; if (m._c === 1) { if (o.s < 5.5) m._c = 2, m._t = t; return [1, -1, false, 'cutback']; } if (m._c === 2) { if (t - m._t > 1.2) m._c = 0; return [0, 1, false, 'roundhouse']; } return [-1, 0]; },
  top: (m, t) => cyc(t, [[0.9, [0, -1]], [1, [0, 1, false, 'bottom']], [m.b.L > 2.5 ? 0.6 : 0.32, [m.b.moves.includes('snap') ? 0 : 1, -1, false, 'top']], [0.8, []]]),
  snap: (m, t) => cyc(t, [[1, [0, -1]], [0.9, [0, 1, false, 'bottom']], [0.6, [1, -1, false, 'snap']]]),
  trim: () => [], cross: (m, t) => { m._o.step = t > 2 && t % 1 < 0.1 && m.step_ < 2 ? 1 : 0; return []; }, hang5: nose(3), hang10: nose(4),
  floater: (m, t, o) => o.s > 2.5 ? [1, 0] : [0, 1], barrel: (m, t, o) => { if (m.stats.tubeNow > 1) m._x = 1; if (o.s > 3) m._x = 0; return m._x ? [-1, 0, true] : o.s > 4 ? [1, 0] : o.s > -1 ? [1, 0, true] : [0, 0, true]; },
  air: air(0), reverse: air(1) };
const fits = (w, id) => { const h = S.makeWave(S.WAVES[w]).hollow, z = S.MOVES[id].hollow; return h >= z[0] && h <= z[1]; };
// ---- 混淆矩陣：轉彎類，每一格是弧線的次數。只看和意圖同方向的弧線（往浪底轉的動作不拿接著往上的收尾弧線來比）----
const TURN = ['bottom', 'top', 'carve', 'cutback', 'roundhouse', 'snap', 'dropknee'], M = {}, long = {};
onArc = (m, T, p) => { if (T.a * 57.3 < 30) return; const g = m.tagAt(T.t0); if ((T.dir > 0) !== (g === 'bottom' || g === 'roundhouse')) return; const r = p ? p.id : '未判定'; if (process.env.V) console.log(g, r, `${(T.a * 57.3).toFixed(0)}° ${T.a0.toFixed(0)}>${T.a1.toFixed(0)} H${T.hi.toFixed(2)}-${T.lo.toFixed(2)} s${T.near.toFixed(1)}-${T.s.toFixed(1)} v${T.v.toFixed(1)}`, p ? p.q.toFixed(2) : ''); if (!M[g] && !TURN.includes(g)) return; const k = (m.b.L > 2.5 ? '長板 ' : '') + g; (M[k] ??= {})[r] = (M[k][r] || 0) + 1; };
for (const g of TURN) M[g] = {};
for (const [b, B] of Object.entries(S.BOARDS)) for (const id of B.moves) {
  const turn = TURN.includes(id), n = Object.keys(S.WAVES).filter(w => fits(w, id)).map(w => { let k = 0; for (const seed of [1.7, 3.4, 5.1]) k += play(w, b, MV[id], seed).moves[id] ? 1 : 0; return `${w} ${k}/3`; });
  if (!turn) (long[id] ??= []).push(`${b}: ${n.join(' ')}`); }
onArc = null;
const cols = [...TURN, '未判定']; console.log('想做 \\ 判定'.padEnd(14), cols.map(c => c.padStart(10)).join('')); const all = {};
for (const g in M) { const tot = Object.values(M[g]).reduce((a, b) => a + b, 0); if (!tot) continue; console.log(g.padEnd(16), cols.map(c => String(M[g][c] || '·').padStart(10)).join(''), ` 命中 ${(100 * (M[g][g.replace('長板 ', '')] || 0) / tot).toFixed(0)}%`); all[g] = M[g]; }
for (const id in long) console.log(id.padEnd(11), long[id].join('  '));
for (const g in all) { const id = g.replace('長板 ', ''), r = all[g], judged = Object.entries(r).filter(([k]) => k !== '未判定').reduce((a, [, v]) => a + v, 0); check(judged > 0 && (r[id] || 0) / judged >= 0.7, `${g}：有判定的弧線中 ${r[id] || 0}/${judged} 正確（門檻 70%）`); }
// ---- 上下滑不洗版 ----
const zig = d => (m, t) => t < 1.5 ? [] : (t - 1.5) % (2 * d) < d ? [0, -1] : [0, 1];
for (const d of [0.3, 0.5, 0.8, 1.2]) { let mx = 0, n = 0, sec = 0, c = 0; for (const b in S.BOARDS) for (const w in S.WAVES) { const m = play(w, b, zig(d), 1), k = m.log.filter(l => TURN.includes(l.id)).length; mx = Math.max(mx, k); n += k; sec += m.stats.time; c += m.moves.carve || 0; } check(n / sec * 60 < 15 && (d > 0.5 || c < 5), `上下各 ${d} 秒：每分鐘 ${(n / sec * 60).toFixed(1)} 次轉彎動作（carve 共 ${c}），一道浪最多 ${mx}`); }
// ---- 在浪壁中間往上再往下，不算動作；先滑到浪底再衝上來甩才算 ----
for (const b of ['short', 'fish']) { const run = c => { let n = 0; for (const w in S.WAVES) for (const sd of [1.7, 3.4]) { const m = play(w, b, (m, t) => t < 1.5 ? [] : cyc(t - 1.5, c), sd); n += m.log.filter(l => l.id !== 'trim' && l.t < 20).length; } return n; };
  const lazy = [[[0.5, [0, 1]], [0.3, [0, -1]], [1, []]], [[0.7, [0, 1]], [0.15, [0, -1]], [1, []]], [[0.7, [0, 1]], [0.5, [0, -1]], [1.2, []]], [[1, [0, 1]], [0.5, [0, -1]], [1.5, []]]].map(run), real = run([[0.9, [0, -1]], [1, [0, 1]], [0.4, [0, -1]], [1, []]]);
  const mx = b === 'short' ? 4 : 10; check(Math.max(...lazy) <= mx && real >= 15, `${b} 隨手往上再往下（6 道浪各 20 秒）：${lazy.join('/')} 個動作（上限 ${mx}）；從浪底衝上來甩：${real} 個`); }
// ---- 做完馬上落水不給分；完全相同的操作、沒落水就給分 ----
for (const [b, id] of [['short', 'snap'], ['short', 'cutback'], ['mid', 'carve'], ['long', 'dropknee'], ['short', 'air']]) {
  let fell = 0, paid = 0, keep = 0, n = 0;
  for (const seed of [1.7, 3.4]) { let at = null; const seenIt = m => { const p = m.pend.find(p => p.id === id); if (at == null && p) at = p.at; };
    const wv = id === 'air' ? 'reef' : 'point', m = play(wv, b, MV[id], seed, m => { seenIt(m); if (at != null && !m.end && m.t - at > 0.25) m.finish('wipeout', '測試：落水'); }); if (at == null) continue; n++; fell += m.end.why === '測試：落水'; paid += m.moves[id] ? 1 : 0; at = null; keep += play(wv, b, MV[id], seed, seenIt).moves[id] ? 1 : 0; }
  check(n && fell === n && !paid && keep, `${b}/${id} 做完 0.25 秒落水：${fell} 次落水、給分 ${paid} 次；沒落水給分 ${keep}/${n}`);
}
late.sort((a, b) => a - b); check(late[late.length * 0.95 | 0] <= 0.5, `動作結束到顯示：中位數 ${late[late.length >> 1].toFixed(2)} 秒、95% ${late[late.length * 0.95 | 0].toFixed(2)} 秒、最久 ${late[late.length - 1].toFixed(2)} 秒`);
check(grades.every(g => g > 0), `品質等級 普通/漂亮/完美：${grades.join('/')}　${Object.entries(byMove).map(([k, v]) => k + ' ' + v.join('/')).join('、')}`);
check(tips / time * 60 < 6, `提示：平均每分鐘 ${(tips / time * 60).toFixed(1)} 則`);
console.log(bad.length ? '未通過：' + bad.join('；') : '通過'); process.exitCode = bad.length ? 1 : 0;
