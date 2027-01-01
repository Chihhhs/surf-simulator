// 手機方向鍵：推住 = 按住鍵盤方向鍵，斜的 = 兩個一起按。同樣的時間做同樣的動作，結果必須和鍵盤完全一樣。node touch.test.js
const { run, press, WV, BD } = require('./smooth.test.js'), fs = require('fs'), vm = require('vm'), bad = [];
const check = (ok, t) => { console.log(ok ? 'ok ' : 'XX ', t); if (!ok) bad.push(t); };
// ---- 手勢 → 方向：直接問 controls.js ----
const els = {}, el = id => els[id] ??= { hidden: id === 'pause', style: {}, classList: { toggle() {} }, setPointerCapture() {}, textContent: '', getBoundingClientRect: () => id === 'stick' ? { left: 36, top: 624, width: 112, height: 112 } : { left: 0, top: 0, width: 0, height: 0 } };
const box = { document: { getElementById: el, body: { dataset: {} } }, matchMedia: () => ({ matches: true }), addEventListener() {}, Math, innerWidth: 390, innerHeight: 780 };
vm.runInNewContext(fs.readFileSync(__dirname + '/physics.js', 'utf8') + fs.readFileSync(__dirname + '/controls.js', 'utf8') + ';globalThis.C = Controls;', box); const C = box.C;
const pe = (n, x, y) => el('zoneL')['onpointer' + n]({ type: 'pointer' + n, pointerId: 1, pointerType: 'touch', clientX: x, clientY: y });
const path = (pts, end = true) => { C.clear(); const o = []; pts.forEach(([x, y], i) => { pe(i ? 'move' : 'down', x, y); o.push(C.touch()); }); if (end) { pe('up', ...pts[pts.length - 1]); o.push(C.touch()); } return o; };
const at = (deg, n = 40) => [200 + Math.cos(deg / 57.3) * n, 300 + Math.sin(deg / 57.3) * n];   // 0 右、90 下
const one = (deg, n) => path([[200, 300], at(deg, n)])[1];
check([0, 45, 90, 135, 180, 225, 270, 315].map(a => one(a)).join() === 'r,dr,d,dl,l,ul,u,ur', `八個方向：${[0, 45, 90, 135, 180, 225, 270, 315].map(a => one(a)).join(' ')}`);
check([[0, 1], [90, -1], [180, 1], [270, -1]].every(([a, k]) => one(a + 18 * k) === one(a) && one(a - 28 * k) === one(a)), '拇指歪掉仍是原本的方向：往 ↘ ↖ 那側 18°，另一側 28°');
check([45, 225].every(a => [-22, 22].every(k => one(a + k) === one(a))), '↘ 和 ↖ 歪 22° 仍然按得到');
{ const need = (a, s) => { for (let n = 0; n < 60; n++) { const p = path([[200, 300], at(a), [at(a)[0] + s * n, at(a)[1]]]); if (p[2].length === 2) return n; } return 99; }, d = need(90, 1), u = need(270, -1); check(d <= 20 && u <= 20, `按著 ↓ 再加 → 要移 ${d} px，按著 ↑ 再加 ← 要移 ${u} px`); }
check([15, 25, 50, 120].every(n => one(90, n) === 'd') && one(90, 8) === '', '推 15 到 120 px 都一樣是 ↓；8 px 以內不算');
check(path([[200, 300], at(90), at(69), at(67), at(69), at(67)]).slice(1, 6).join() === 'd,d,d,d,d', '在 ↓ 和 ↘ 的邊界抖動不會閃');
check(path([[200, 300], [200, 400], [200, 330]]).join() === ',d,u,', `往下推 100 px 後不抬手，往回 70 px 就變 ↑：${path([[200, 300], [200, 400], [200, 330]]).join()}`);
check([[92, 642], [92, 718], [54, 680], [130, 680]].map(p => path([p])[0]).join() === 'u,d,l,r', '直接按箭頭圖：↑ ↓ ← →');
check(path([[200, 300], at(45)]).pop() === '', '放手 = 全部放開');
// ---- 和鍵盤逐格比對 ----
const A = { U: -90, D: 90, L: 180, R: 0, DR: 45, UL: 225, UR: 315, DL: 135 };
const touch = (t, k, d) => [[t, p => { p.pe('zoneL', 'down', 200, 400); p.pe('zoneL', 'move', 200 + Math.cos(A[k] / 57.3) * 40, 400 + Math.sin(A[k] / 57.3) * 40); }], [t + d, p => p.pe('zoneL', 'up', 200, 400)]];
const PLAN = { 'top turn': [[0, 'D', 0.9], [0.9, 'U', 1], [1.9, 'D', 0.4]], snap: [[0, 'D', 1], [1, 'U', 0.9], [1.9, 'DR', 0.6]], cutback: [[0, 'L', 1], [1, 'DR', 1.1], [2.1, 'U', 0.7]], 其他斜向: [[0, 'UL', 0.6], [0.8, 'DL', 0.6], [1.6, 'UR', 0.5]] };
for (const n in PLAN) { let diff = 0, c = 0; for (const w of WV) for (const b of BD) { const go = f => run(w, b, PLAN[n].flatMap(q => f(...q)), 4, { touch: f === touch }), K = go(press), F = go(touch); c++; if (K.length !== F.length || K.some((f, i) => f.a !== F[i].a || f.H !== F[i].H || f.V !== F[i].V)) diff++; } check(!diff, `${n}：手機和鍵盤逐格相同（${c - diff}/${c} 種浪和板）`); }
console.log(bad.length ? '未通過 ' + bad.length : '通過'); process.exitCode = bad.length ? 1 : 0;
