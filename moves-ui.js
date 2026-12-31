/* 動作手冊與浪面地圖：把 physics.js 的 MOVES 表和 sim.advice() 畫出來。 */
{
const $ = id => document.getElementById(id), G = window.__surf, M = Surf.MOVES;
const S0 = -6, S1 = 20, H0 = -0.45, H1 = 2.5;
// 浪面攤平：橫軸是離崩潰點的距離，縱軸是浪面高度（上=浪唇，下=浪底）
function face(cv, wave, zones, dot) {
  const W = cv.clientWidth, Hh = cv.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!W) return;
  if (cv.width !== Math.round(W * r)) { cv.width = W * r; cv.height = Hh * r; }
  const c = cv.getContext('2d'); c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, W, Hh);
  const X0 = s => (s - S0) / (S1 - S0) * W, X = s => W - X0(s),   // 和遊戲畫面同方向：白浪在右，往左滑
     Y = h => (h - H0) / (H1 - H0) * Hh, fs = W > 400 ? 14 : 13;
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#2aa79b'); g.addColorStop(1, '#0a4a5a'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  const tube = wave.hollow > 0.45 ? Math.max(wave.sTube, S0 + 1) : -0.3;
  c.save(); c.translate(W, 0); c.scale(-1, 1);
  c.fillStyle = '#eef6f4'; c.beginPath(); c.moveTo(0, 0); c.lineTo(X0(tube), 0); for (let i = 0; i <= 8; i++) c.quadraticCurveTo(X0(tube) + 9, Hh * (i + 0.4) / 8, X0(tube) - i * 1.2, Hh * (i + 0.8) / 8); c.lineTo(0, Hh); c.fill();
  if (tube < -1) { c.fillStyle = '#04262f88'; c.fillRect(X0(tube), Y(0.15), X0(0) - X0(tube), Y(1.75) - Y(0.15)); }
  c.restore();
  c.font = `500 ${fs}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`; c.textBaseline = 'middle';
  const used = [];
  for (const z of zones) { const [a, b, t, d] = M[z.id].zone, x = X(Math.min(b, S1)), y = Y(Math.max(t, H0)), w = X(Math.max(a, S0)) - x, h = Y(Math.min(d, H1)) - y;
    if (z.label) {                                    // 手冊：在動作區域的中心放名牌
      const n = M[z.id].name, tw = c.measureText(n).width, cx = x + w / 2, lx = Math.min(W - tw - 10, Math.max(8, cx - tw / 2)); let ly = Math.min(Hh - 14, Math.max(14, y + h / 2)), k = 0; const y0 = ly;
      while (used.some(u => Math.abs(u[1] - ly) < fs + 12 && lx - 8 < u[2] + 8 && lx + tw + 8 > u[0] - 8) && k < 40) { k++; ly = y0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 7; if (ly < 14 || ly > Hh - 14) continue; }
      used.push([lx, ly, lx + tw]); c.fillStyle = z.on ? '#f0563c' : '#04262fcc'; c.beginPath(); c.roundRect ? c.roundRect(lx - 8, ly - 12, tw + 16, 24, 5) : c.rect(lx - 8, ly - 12, tw + 16, 24); c.fill(); c.fillStyle = z.on ? '#1d0602' : '#f4f8f5'; c.fillText(n, lx, ly + 1);
    } else { c.fillStyle = '#f0563c44'; c.strokeStyle = '#ff8a70'; c.lineWidth = 2; c.beginPath(); c.rect(x + 1, y + 1, w - 2, h - 2); c.fill(); c.stroke(); }
  }
  if (dot) { const x = X(Math.min(S1 - 0.4, Math.max(S0 + 0.4, dot[0]))), y = Y(Math.min(H1 - 0.1, Math.max(H0 + 0.1, dot[1]))); c.fillStyle = '#fff'; c.strokeStyle = '#04262f'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); c.stroke(); }
}
const fit = (m, w) => w.hollow < m.hollow[0] ? '這道浪不夠陡，做不出來' : w.hollow > m.hollow[1] + 0.1 ? '這道浪太掏空，很難做' : '';
function book() {
  const b = Surf.BOARDS[G.opt.board], wc = Surf.WAVES[G.opt.wave], w = Surf.makeWave(wc);
  $('bookTitle').textContent = `${b.name} 的動作`; $('bookWave').textContent = `目前選的浪：${wc.name}，${wc.H} m，ξ = ${w.irib.toFixed(2)}${G.opt.rndWave ? '（平均值，隨機浪況開著）' : ''}`;
  $('bookList').innerHTML = b.moves.map(id => { const m = M[id], no = fit(m, w); return `<article${no ? ' class="no"' : ''}><h3>${m.name}</h3>${no ? `<p class="fit">${no}</p>` : ''}<dl><dt>操作</dt><dd>${Controls.say(m.how)}</dd><dt>位置</dt><dd>${m.where}</dd><dt>浪況</dt><dd>${m.wave}</dd><dt>原理</dt><dd>${m.why}</dd></dl></article>`; }).join('');
  $('book').hidden = false; $('book').scrollTop = 0; face($('bookMap'), w, b.moves.map(id => ({ id, label: 1, on: !fit(M[id], w) }))); $('bookClose').focus({ preventScroll: true });
}
$('bookBtn').onclick = book; $('bookClose').onclick = () => { $('book').hidden = true; $('bookBtn').focus(); };
addEventListener('keydown', e => { if (e.code === 'Escape' && !$('book').hidden) { $('bookClose').click(); e.stopImmediatePropagation(); } }, true);
addEventListener('resize', () => { if (!$('book').hidden) book(); });
// ---- 事件窗口 ----
const level = () => { for (const b of $('levels').children) b.setAttribute('aria-pressed', b.dataset.level === (G.opt.level || 'normal')); };
$('levels').onclick = e => { const b = e.target.closest('button'); if (b) { G.opt.level = b.dataset.level; level(); G.start(false); } }; level();
let winId = '', logged = null;
function events(s) {
  const w = !s.end && s.win, el = $('win'); el.hidden = !w; if (!w) { winId = ''; return; }
  if (winId !== w.id) { winId = w.id;  $('winCue').textContent = w.cue || ''; $('winOpt').innerHTML = (w.choices || []).map(c => `<li>${Controls.say(c.text)}${c.keys ? `（${Controls.say(c.keys)}）` : ''}</li>`).join(''); }
  const nm = (w.phase === 'live' ? '現在！' : '準備　') + w.name; if ($('winName').textContent !== nm) $('winName').textContent = nm;
  const live = w.phase === 'live', f = live ? 1 - (w.t - w.lead) / w.dur : 1 - w.t / w.lead; el.classList.toggle('live', live); $('winBar').firstChild.style.transform = `scaleX(${Math.min(1, Math.max(0, f))})`;
}
new MutationObserver(() => { const s = G.sim; if ($('result').hidden || logged === s) return; logged = s; $('rLog').innerHTML = (s.winLog || []).slice(-4).map(l => `<li>${l.good ? '判斷成功' : '沒應對好'}：${l.text}</li>`).join(''); }).observe($('result'), { attributes: true, attributeFilter: ['hidden'] });
let last = 0, shown = '', shownT = 0;   // 動作名稱至少停 0.8 秒，才來得及讀
function tick(t) {
  requestAnimationFrame(tick); if (t - last < 100 || $('hud').hidden) return; last = t;
  events(G.sim); const s = G.sim, on = s.state === 'stand' && !s.end; $('now').hidden = !on; if (!on) return;
  const ok = s.advice().filter(a => a.ok).slice(0, 3); face($('map'), s.w, ok.map(a => ({ id: a.id, on: 1 })), [s.p[2], s.u * s.w.kf]);
  const k = ok.map(a => a.id).join(); if (k !== shown && (!k || t - shownT > 800)) { shown = k; shownT = t; $('ready').innerHTML = ok.map(a => `<li><b>${M[a.id].name}</b>${Controls.say(M[a.id].how)}</li>`).join(''); }
}
requestAnimationFrame(tick);
}
