// 事件窗口測試：同一個事件，「合理應對」和「什麼都不做」（只靠平衡輔助）各跑一輪。node events.test.js
const S = require('./physics.js'), { clamp } = S;
const H = m => m.u * m.w.kf, ang = m => Math.atan2(S.dot(m.f, m.w.frame(m.u, m.p[2]).Tu), m.f[2]);
const aim = (m, a) => clamp((ang(m) - a) * 1.6 - m.om * 0.12, -1, 1) || 0.001, go = (m, h) => m.hold(h / m.w.kf, m.w.frame(m.u, m.p[2]).Tu) || 0.001;
const none = () => ({ lean: 0, weight: 0 });
const cutback = m => { const w = m.win || m; w._k ??= 0; const s = m.p[2];
  if (w._k === 0) { if (s > 7) w._k = 1; return { lean: go(m, 1), weight: 0 }; }
  if (w._k === 1) { if (ang(m) > 1.9) { w._k = 2; w._t = m.t; } return { lean: -1, weight: -0.4 }; }
  if (w._k === 2) { if (s < 7 || m.t - w._t > 0.8) w._k = 3; return { lean: aim(m, 1.7), weight: 0 }; }
  if (ang(m) < 0.7 && s > 9) w._k = 0; return { lean: ang(m) > 0.7 ? aim(m, 0.4) : go(m, 0.95), weight: 0.6 }; };
const snap = m => { m._d ??= 1; const h = H(m); if (h > 1.4) m._d = -1; if (h < 0.7) m._d = 1; return m._d > 0 ? { lean: aim(m, 1.4), weight: -1, crouch: h > 1 } : { lean: aim(m, 0.15), weight: 0 }; };
const pump = m => { m._d ??= 1; const h = H(m); if (h > 1.4) m._d = -1; if (h < 0.8) m._d = 1; return m._d > 0 ? { lean: aim(m, 1.2), weight: 0, crouch: h > 1 } : { lean: aim(m, 0.3), weight: 0.3 }; };
const R = {
  closeout: { '高線加速': m => ({ lean: go(m, 0.85), weight: 1 }), '翻出浪背': m => ({ lean: aim(m, -0.6), weight: 0 }), 'pump': pump },
  pitch: { '蹲低進管': m => ({ lean: go(m, 1.1), weight: 1, crouch: true }), '加速跑出去': m => ({ lean: go(m, 1.0), weight: 1 }), '急轉': snap, 'pump': pump },
  fat: { 'cutback': cutback, 'pump': pump },
};
// 從某個離崩潰點的距離開始觸發指定事件，觀察到事件結束後 3 秒
function trial(wave, board, id, near, seed, level, pilot) {
  const m = new S.Sim(S.WAVES[wave], S.BOARDS[board], { seed, level }); m.nextWin = 1e9;
  while (!m.end && m.t < 26 && !(m.stats.time > 3 && Math.abs(m.p[2] - near) < 0.6)) { const s = m.p[2]; m.step(1 / 60, m.state === 'stand' && m.stats.time > 1.4 ? { lean: s > near + 3 ? aim(m, H(m) > 1.7 ? 0.3 : 1.2) : go(m, 1.05), weight: s > near ? -1 : 1, hand: s > near } : S.pilot(m)); }
  if (m.end || m.t >= 26) return null;
  const real = m.rand; m.lastWin = null; m.rand = () => ['closeout', 'pitch', 'fat'].indexOf(id) / 3 + 0.01; m.nextWin = m.stats.time; const t0 = m.t; m.step(1 / 60, none()); m.nextWin = 1e9; let logged = 0;
  while (!m.end && m.t - t0 < 9) { const w = m.win; if (!w && !logged) { logged = m.t; m.nextWin = 1e9; } if (logged && m.t - logged > 3) break; m.step(1 / 60, w ? (w.t > Math.min(0.5, w.lead) ? pilot(m) : none()) : id === 'fat' ? pilot(m) : pilot === none ? none() : { lean: go(m, 1), weight: 0.6, crouch: m.p[2] < 0.5 }); }
  const l = m.winLog[0]; return { good: !!(l && l.good) && !(m.end && m.end.kind === 'wipeout'), why: m.end ? m.end.why : l.text };
}
let bad = 0;
for (const id of Object.keys(R)) if (!process.argv[2] || process.argv[2] === id) for (const level of process.argv[3] ? [process.argv[3]] : ['easy', 'normal', 'hard']) {
  const sum = {};
  for (const [name, p] of [['不動作', none], ...Object.entries(R[id])]) { sum[name] = { all: [0, 0] };
    for (const wave of Object.keys(S.WAVES)) { const r = sum[name][wave] = [0, 0];
      for (const board of ['long', 'short']) for (const near of [4, 7, 10]) for (const seed of [1.3, 4.1]) { const o = trial(wave, board, id, near, seed, level, p); if (!o) continue; r[1]++; sum[name].all[1]++; const w = o.why.slice(0, 26); (sum[name].why ??= {})[w] = (sum[name].why[w] || 0) + 1; if (o.good) { r[0]++; sum[name].all[0]++; } } } }
  const rate = a => a[1] ? a[0] / a[1] : 0;
  console.log(`\n${id} (${level})`); for (const k in sum) console.log('  ' + k.padEnd(8), Object.entries(sum[k]).filter(([w]) => w !== 'why').map(([w, a]) => `${w} ${a[0]}/${a[1]}`).join('  '), process.argv[2] ? '\n      ' + JSON.stringify(sum[k].why) : '');
  for (const wave of Object.keys(S.WAVES)) { const best = Math.max(...Object.entries(sum).filter(([k]) => k !== '不動作').map(([, v]) => rate(v[wave]))); if (best < (level === 'hard' ? 0.4 : 0.5)) { bad++; console.log(`  ! ${wave} 幾乎過不了`); } }
  const best = Math.max(...Object.entries(sum).filter(([k]) => k !== '不動作').map(([, v]) => rate(v.all))); if (best < rate(sum['不動作'].all) + 0.2) { bad++; console.log('  ! 應對和不動作差距不足'); }
}
process.exitCode = bad ? 1 : 0;
