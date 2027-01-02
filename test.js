// 物理回歸測試：node test.js
const S = require('./physics.js'), assert = require('assert');
const run = (w, b, o, pilot = S.pilot) => { const m = new S.Sim(w, b, o); while (!m.end && m.t < 60) m.step(1 / 60, pilot(m)); return m; };
let ok = 0, n = 0;
for (const [wk, w] of Object.entries(S.WAVES)) for (const [bk, b] of Object.entries(S.BOARDS)) {
  const o = [];
  for (const seed of [1, 2, 3]) { const m = run(w, b, { seed, events: false }), q = m.stats; n++; if (q.time > 10) ok++;
    assert(Number.isFinite(m.p[0] + m.v[1]) && q.vmax < 20, 'diverged');
    o.push(`${q.time.toFixed(0)}s ${m.end.kind} ${(q.vmax * 3.6).toFixed(0)}km/h ${q.gmax.toFixed(1)}G tube${q.tube.toFixed(1)} turn${q.turns} =${m.score().toFixed(1)}`); }
  console.log(wk, bk, o.join(' | '));
}
console.log(`滑超過 10 秒：${ok}/${n}`); assert(ok / n > 0.75);
// 管內按上、下、左、右不該飛出去：只在浪壁中段微調高度
{ let n = 0, ok = 0; for (const b of ['short', 'fish', 'mid']) for (const [x, y] of [[0, 1], [0, -1], [-1, 0], [1, 0], [-1, 1]]) for (const seed of [1, 2.7, 4.4]) {
  const m = new S.Sim(S.WAVES.reef, S.BOARDS[b], { seed, events: false, level: 'easy' }); let t0 = null, lo = 9;
  while (!m.end && m.t < 40) { let i = { lean: 0, weight: 0, paddle: true, pop: m.state === 'prone' && m.readyT > 0.3 };
    if (m.state === 'stand') { if (t0 === null && m.stats.tubeNow > 0.6) t0 = m.t; const t = t0 === null ? -1 : m.t - t0; if (t > 2.5) break; if (t > 0 && m.inTube) lo = Math.min(lo, m.u * m.w.kf); const a = t < 0 ? [m.p[2] > -1 ? 1 : 0, 0] : t < 1.5 ? [x, y] : [0, 0]; i = { ...S.steer(m, a[0], a[1], true), crouch: true }; }
    m.step(1 / 60, i); }
  assert(t0 !== null, '沒進管'); n++; if (!m.end && m.contact && lo > 0.85) ok++; else console.log('管內失控', b, x, y, seed, lo.toFixed(2), m.end && m.end.why); }
  console.log(`管內按方向 1.5 秒仍穩定：${ok}/${n}`); assert(ok === n); }
// 走到板頭附近：壓不到板尾，只能微調方向
for (const b of ['long', 'mid']) { const spin = st => { const m = new S.Sim(S.WAVES.point, S.BOARDS[b], { seed: 1, events: false, level: 'easy' }); let t0 = null, om = 0;
  while (!m.end && m.t < 30) { let i = { lean: 0, weight: 0, paddle: true, pop: m.state === 'prone' && m.readyT > 0.3 }; if (m.state === 'stand') { const t = m.stats.time; if (t0 === null && t > 4 && m.step_ === st && Math.abs(m.fp - m.b.steps[st]) < 0.03) t0 = m.t; if (t0 !== null && m.t - t0 > 1) break; const a = t0 === null ? [t > 2 && m.p[2] > 4.5 ? 1 : 0, 0] : [1, -1]; if (t0 !== null) om = Math.max(om, Math.abs(m.om)); i = { ...S.steer(m, a[0], a[1], false), step: t0 === null && t > 3 && m.step_ < st && t % 0.6 < 0.1 ? 1 : 0 }; } m.step(1 / 60, i); }
  assert(t0 !== null); return om; }, tail = spin(0), fwd = spin(2); console.log(`${b} 最快轉向：板尾 ${(tail * 57.3).toFixed(0)}°/s，前段 ${(fwd * 57.3).toFixed(0)}°/s`); assert(fwd < tail * 0.45 && fwd < 0.5); }
// 管浪有大有小；別種浪不受影響
{ const wid = []; const m = new S.Sim(S.WAVES.reef, S.BOARDS.short, { seed: 3, events: false, level: 'easy' }); while (!m.end && m.t < 30) { m.step(1 / 60, S.pilot(m)); if (m.state === 'stand') wid.push(m.w.vj * m.w.tFall); }
  const a = Math.min(...wid), b = Math.max(...wid); console.log(`管寬 ${a.toFixed(1)}–${b.toFixed(1)} m`); assert(b > a * 1.6 && b > 3.5); assert(!S.makeWave(S.WAVES.point).tubes); }
// 回切轉出來之後按左：要走高線、離白浪更遠，不能和沒按一樣
{ let gain = 0, up = 0, n = 0; for (const w of ['point', 'beach']) for (const b of ['short', 'fish', 'mid', 'long']) for (const seed of [1, 2.7]) { const go = left => { const m = new S.Sim(S.WAVES[w], S.BOARDS[b], { seed, events: false, level: 'easy' }); let t0 = null, t1 = null;
  while (!m.end && m.t < 40) { let x = 0, y = 0; if (m.state === 'stand') { if (t0 === null && m.stats.time > 2 && m.p[2] > 9) t0 = m.t; if (t0 === null) x = -1; else if (m.t - t0 < 1.3) { x = 1; y = -1; } else if (t1 === null) { if (m.ang < 1.1) t1 = m.t; } else { if (m.t - t1 > 1.5) return { s: m.p[2], H: m.u * m.w.kf }; x = left ? -1 : 0; } }
    m.step(1 / 60, m.state === 'stand' ? S.steer(m, x, y, false) : { lean: 0, weight: 0, paddle: true, pop: m.readyT > 0.3 }); } return null; }; const a = go(true), z = go(false); if (a && z) { n++; gain += a.s - z.s; up += z.H - a.H; } }
  console.log(`回切出來按左：高 ${(up / n).toFixed(2)}、多離白浪 ${(gain / n).toFixed(1)} m（${n} 場）`); assert(n >= 12 && up / n > 0.2 && gain / n > 0.2); }
// 不划水就追不到浪
const idle = run(S.WAVES.point, S.BOARDS.short, { seed: 1, events: false }, () => ({ lean: 0, weight: 0 }));
console.log('不划水：', idle.end.kind); assert.equal(idle.end.kind, 'missed');
// 新手：只划水、起乘，其餘交給輔助
for (const w of Object.keys(S.WAVES)) { const m = run(S.WAVES[w], S.BOARDS.long, { seed: 1, events: false }, m => ({ lean: 0, weight: 0, paddle: true, pop: S.pilot(m).pop })); console.log('新手長板', w, m.stats.time.toFixed(0) + 's', m.end.kind, m.end.why.slice(0, 14)); }
