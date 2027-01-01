// 每個動作都用「玩家按得到的輸入」做，確認在合適的浪況下真的做得出來，在不合適的浪做不出來。
// node moves.test.js [動作 id]   加上 id 會印出細節
const S = require('./physics.js'), base = S.pilot, { clamp } = S;
const H = m => m.u * m.w.kf;
// 板頭在浪面上的角度：0 = 沿浪壁，正 = 朝浪底，負 = 朝浪唇
const ang = m => Math.atan2(S.dot(m.f, m.w.frame(m.u, m.p[2]).Tu), m.f[2]);
const aim = (m, a) => clamp((ang(m) - a) * 1.6 - m.om * 0.12, -1, 1) || 0.001;
const go = (m, h) => m.hold(h / m.w.kf, m.w.frame(m.u, m.p[2]).Tu) || 0.001;
const cruise = (m, h = 1.05) => ({ lean: go(m, h), weight: 0.2 });
// 浪底和浪唇之間來回
const swing = (lo, hi, dn, up, top) => m => {
  m._d ??= 1; const h = H(m); if (h > hi) m._d = -1; if (h < lo) m._d = 1;
  return m._d > 0 ? { lean: aim(m, dn), weight: 0, crouch: h > 1.2, ...top } : { lean: aim(m, up), weight: 0, crouch: h > 1.5 };
};
// 在浪肩回切；bounce 表示切到白浪附近再反彈
const cut = (from, a, wt, bounce) => m => {
  const s = m.p[2]; m._k ??= 0;
  if (m._k === 0) { if (s > from && m.stats.time > 2) m._k = 1; return cruise(m, 0.8); }
  if (m._k === 1) { if (ang(m) > a - 0.15) { m._k = 2; m._t = m.t; } return { lean: -1, weight: wt }; }
  if (m._k === 2) { if (bounce ? s < 5 || m.t - m._t > 1.6 : m.t - m._t > 0.25) m._k = 3; return { lean: aim(m, a), weight: bounce ? -0.3 : 0 }; }
  if (ang(m) < 0.5) m._k = 0; return { lean: aim(m, 0.25), weight: -0.5 };
};
// 減速等崩潰點靠近 → 下到浪底 → 衝向浪唇
// 跑太前面時，板頭壓向岸邊減速，讓崩潰點追上來
const slow = m => ({ lean: H(m) > 1.7 ? aim(m, 0.3) : aim(m, 1.25), weight: -1, hand: true });
const launch = (near, up, after) => m => {
  const s = m.p[2], h = H(m); m._p ??= 0;
  if (m._p === 0) { if (s < near) m._p = 1; return s > near + 4 ? slow(m) : { lean: go(m, 1), weight: -1, hand: true }; }
  if (m._p === 1) { if (h > 1.5) m._p = 2; return { lean: aim(m, 1.4), weight: 0.5 }; }
  if (m._p === 3) return cruise(m, 1.1);
  if (m.airT > 0.2) m._a = 1; if (m._a && m.contact) m._p = 3;
  return after(m, up);
};
const air = rot => (m, up) => m.contact ? { lean: aim(m, up), weight: 0, crouch: H(m) > 0.5 } : { lean: rot && m.airT > 0.12 ? rot : aim(m, 0.9), weight: 0 };
const nose = n => m => {
  const s = m.p[2], f = m.step_, tap = m.stats.time % 0.5 < 0.25;
  if (s > 7 && !f) return slow(m);
  if (s > 4.5 || H(m) > 1.6) return { lean: go(m, 0.95), weight: f ? 0 : -1, hand: true, step: tap && f && s > 6 ? -1 : 0 };
  return { lean: go(m, 0.95), weight: 0, hand: s > 3, step: s < 1.2 && f ? (tap ? -1 : 0) : tap && f < n && s > 1.5 ? 1 : 0 };
};
const P = {
  trim: m => cruise(m, 0.95),
  bottom: swing(0.8, 1.5, 1.4, 0.3, {}), snap: swing(0.7, 1.4, 1.5, 0.15, { weight: -1 }), top: m => { const t = m.stats.time % 3.3; return S.steer(m, 0, t < 0.9 ? -1 : t < 1.9 ? 1 : t < 2.3 ? -1 : 0, false); }   /* 先到浪底、衝上浪頂、甩下來；在浪壁中間晃不算 */, carve: swing(0.95, 1.35, 1.45, -0.1, {}),
  cutback: m => cut(8, 2.3, m.b.L > 2.5 ? 0 : -0.4)(m), dropknee: cut(6, 1.9, -1), roundhouse: cut(8.5, 2.4, -0.5, true),
  cross: m => ({ lean: go(m, 0.95), weight: 0, step: m.stats.time % 1 < 0.5 && m.step_ < 2 ? 1 : 0 }), hang5: nose(3), hang10: nose(4),
  floater: launch(1.5, 0.2, (m, up) => { const h = H(m); if (h < 0.3) m._f = (m._f || 0) + 1; return { lean: m._f > 45 ? aim(m, 1.2) : go(m, 0.12), weight: 0 }; }),
  // 減速讓浪唇蓋過來，管內 1 秒後放手、重心往前衝出去
  barrel: m => { const s = m.p[2]; if (m.stats.tubeNow > 1) m._x = 1; if (s > 3) m._x = 0;
    return m._x ? { lean: go(m, 0.9), weight: 1, crouch: true } : { lean: go(m, 1.3), weight: s > 0 ? -1 : s > -1.2 ? -0.3 : 1, hand: s > -1.2, crouch: s < 5 }; },
  air: launch(5, -0.1, air(0)), reverse: launch(4, -0.2, air(-1)),
};
const only = process.argv[2], N = 6, bad = [], leak = [], table = {};
for (const [bk, b] of Object.entries(S.BOARDS)) for (const id of b.moves) {
  if (only && only !== id) continue;
  let ok = false; const row = [];
  for (const [wk, wc] of Object.entries(S.WAVES)) {
    let hit = 0, vm = 0, gm = 0; const all = {}, ends = {}, hl = S.makeWave(wc).hollow, fit = hl >= S.MOVES[id].hollow[0] && hl <= S.MOVES[id].hollow[1];
    for (let seed = 1; seed <= N; seed++) {
      const m = new S.Sim(wc, b, { seed: seed * 1.7, events: false });
      while (!m.end && m.t < 60) m.step(1 / 60, m.state === 'stand' && m.stats.time > 1.4 ? P[id](m) : base(m));
      hit += m.moves[id] ? 1 : 0; vm = Math.max(vm, m.stats.vmax * 3.6); gm = Math.max(gm, m.stats.gmax);
      for (const k in m.moves) all[k] = (all[k] || 0) + m.moves[k]; const e = m.end.why.slice(0, 8); ends[e] = (ends[e] || 0) + 1;
    }
    if (hit && fit) ok = true; if (id === 'barrel' && !fit && hit) leak.push(`${bk}/${wk}`);
    row.push(`${wk} ${hit}/${N}${fit ? '' : '(不適合)'}`); if (only) console.log(' ', bk, wk, hit, vm.toFixed(0) + 'km/h', gm.toFixed(1) + 'G', JSON.stringify(all), JSON.stringify(ends));
  }
  if (!ok) bad.push(`${bk}/${id}`); console.log(ok ? 'ok ' : 'XX ', bk.padEnd(5), id.padEnd(10), row.join('  '));
}
if (bad.length) console.log('做不出來：', bad.join(', ')); if (leak.length) console.log('不該出現卻出現：', leak.join(', '));
process.exitCode = bad.length || leak.length ? 1 : 0;
