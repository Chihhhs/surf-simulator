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
// 不划水就追不到浪
const idle = run(S.WAVES.point, S.BOARDS.short, { seed: 1, events: false }, () => ({ lean: 0, weight: 0 }));
console.log('不划水：', idle.end.kind); assert.equal(idle.end.kind, 'missed');
// 新手：只划水、起乘，其餘交給輔助
for (const w of Object.keys(S.WAVES)) { const m = run(S.WAVES[w], S.BOARDS.long, { seed: 1, events: false }, m => ({ lean: 0, weight: 0, paddle: true, pop: S.pilot(m).pop })); console.log('新手長板', w, m.stats.time.toFixed(0) + 's', m.end.kind, m.end.why.slice(0, 14)); }
