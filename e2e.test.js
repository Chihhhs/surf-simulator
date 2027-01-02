// 瀏覽器端測試：node e2e.test.js （需要 playwright；操作一律走真正的滑鼠與鍵盤事件）
// 軟體算圖很慢，所以用 __surf.pause(true) 停住即時迴圈，再用 __surf.frame(dt) 手動推進時間。
const { chromium } = require('playwright'), path = require('path');
const S = require('./physics.js');
const results = [], errors = []; let page;
const test = async (name, fn) => { try { const note = await fn(); results.push(1); console.log('ok   ' + name + (note ? '  — ' + note : '')); } catch (e) { results.push(0); console.log('FAIL ' + name + '  — ' + String(e.message).split('\n')[0]); } };
const must = (v, msg) => { if (!v) throw new Error(msg); };
const get = fn => page.evaluate(fn);
// 用 http 開：直接開本機檔案時，測試瀏覽器重新整理偶爾會弄丟 localStorage
let srv; const base = () => new Promise(r => { if (srv) return r(`http://127.0.0.1:${srv.address().port}/`); srv = require('http').createServer((q, s) => { const f = path.join(__dirname, path.basename(q.url.split('?')[0]) || 'index.html'); require('fs').readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': f.endsWith('js') ? 'text/javascript' : 'text/html' }); s.end(d); }); }).listen(0, '127.0.0.1', () => { srv.unref(); r(`http://127.0.0.1:${srv.address().port}/`); }); });
const freeze = () => get(() => __surf.pause(true));
// 物理用 1/60 秒步進（輸入照常讀取），最後畫一格；結束後再用 frame 走完落水／結果的計時
const advance = sec => page.evaluate(sec => { __surf.pause(true); let t = 0; for (; t < sec && !__surf.sim.end; t += 1 / 60) __surf.stepOnly(1 / 60); __surf.frame(1 / 60); for (; t < sec; t += 0.25) __surf.frame(0.25); }, sec);
const visible = id => page.locator('#' + id).isVisible();
const state = () => get(() => { const s = __surf.sim; return { t: s.t, state: s.state, lean: s.lean, h: s.h, paddle: s.paddle, end: s.end && s.end.kind, spd: Math.hypot(s.worldV[0], s.worldV[2]) }; });

// 按住 → 等到可以起乘 → 放開
async function takeoff(down, up) {
  await down(); let i = 0;
  for (; i < 160; i++) { await advance(0.05); if (await get(() => __surf.sim.end || Controls.ready(__surf.sim))) break; }
  must(i < 160, '一直沒有出現起乘時機'); await up(); await advance(0.8);
}
// 任兩個可見元素不可重疊，也不可超出畫面
const layout = sels => page.evaluate(sels => {
  const bad = [], R = [];
  for (const s of sels) for (const el of document.querySelectorAll(s)) {
    if (!el.checkVisibility()) continue;
    let r = el.getBoundingClientRect(); const box = r;
    if (el.matches('#hint,#event') && el.textContent) { const g = document.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect(); } // 置中文字以實際字寬為準
    if (r.width < 1 || r.height < 1) continue;
    const n = el.id ? '#' + el.id : s;
    if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || r.bottom > innerHeight + 1 || el.scrollWidth > el.clientWidth + 1 && el.matches('#hint,#event')) bad.push(`${n} 超出畫面`);
    for (const [m, q, o] of R) if (!o.contains(el) && !el.contains(o)) { const x = Math.min(r.right, q.right) - Math.max(r.left, q.left), y = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top); if (x > 1 && y > 1) bad.push(`${m} 與 ${n} 重疊 ${x.toFixed(0)}×${y.toFixed(0)}`); }
    R.push([n, r, el]);
  }
  if (document.documentElement.scrollWidth > innerWidth) bad.push('頁面可橫向捲動');
  return { bad, n: R.length };
}, sels);
// HUD 直接子元素與按鈕，之後新增的 HUD 元件也會自動納入
const HUD = ['#hud > *:not(#top):not(#ctl)', '#top > *', '#ctl > *:not([id^=zone])', '#stick'];
const hudCheck = async () => { await page.evaluate(() => { const h = document.getElementById('hint'), e = document.getElementById('event'); if (!h.textContent) h.textContent = '快翻出浪背了，放開 ↑'; __surf.showMove('Roundhouse cutback　128°　2.4 G'); e.style.animation = 'none'; }); const r = await layout(HUD); must(!r.bad.length, r.bad.join('；')); return `${r.n} 個元素`; };

(async () => {
  const t0 = Date.now();
  // ---- CPU 量測（Node）----
  for (const k of ['short', 'long']) { const m = new S.Sim(S.WAVES.reef, S.BOARDS[k], { seed: 1 }), T = []; while (!m.end && m.t < 20) { const i = S.pilot(m), a = performance.now(); m.step(1 / 60, i); T.push(performance.now() - a); } T.sort((a, b) => a - b); console.log(`量測 sim.step(1/60) ${k}：中位 ${T[T.length >> 1].toFixed(3)} ms，p99 ${T[Math.floor(T.length * 0.99)].toFixed(3)} ms（${T.length} 幀）`); }

  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const open = async o => {
    const ctx = await browser.newContext({ ...o, fresh: undefined }); page = await ctx.newPage(); page.setDefaultTimeout(20000);
    page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300)); }); page.on('pageerror', e => errors.push(String(e.stack).slice(0, 400)));
    await page.route(/^https/, r => r.abort()); if (!o.fresh) await page.addInitScript(() => { try { localStorage.setItem('surf.seen', '1'); localStorage.setItem('surf.ctl', '2'); } catch (e) {} });
    await page.goto(await base(), { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__surf, null, { timeout: 20000 }); await freeze();
  };
  await open({ viewport: { width: 640, height: 400 } });
  await test('選單載入，無 console error', async () => { must(await visible('menu'), '選單沒有顯示'); must(!(await visible('hud')), '選單時 HUD 不該顯示'); must(!(await page.locator('#load').count()), '載入畫面沒移除'); must(!errors.length, errors.join(' | ')); });
  if (!results[0]) { console.log('選單載入失敗，後面不測。'); await browser.close(); process.exit(1); }
  const info = {};
  await test('選浪會更新文字與選取狀態', async () => { for (const k of Object.keys(S.WAVES)) { await page.click(`[data-wave=${k}]`); await freeze(); info[k] = await page.textContent('#waveInfo'); must(await page.getAttribute(`[data-wave=${k}]`, 'aria-pressed') === 'true', k + ' 未標為選取'); must((await get(() => __surf.sim.w.H)) === S.WAVES[k].H, k + ' 沒有換浪'); } must(new Set(Object.values(info)).size === 3, '說明文字沒變'); });
  await test('選板會更新文字與選取狀態', async () => { const t = new Set(); for (const k of Object.keys(S.BOARDS)) { await page.click(`[data-board=${k}]`); await freeze(); t.add(await page.textContent('#boardInfo')); must((await get(() => __surf.sim.b.L)) === S.BOARDS[k].L, k + ' 沒有換板'); } must(t.size === Object.keys(S.BOARDS).length, '說明文字沒變'); });
  await test('選衝浪板花紋：貼圖改變，重新整理後仍保留', async () => {
    const px = () => get(() => { __surf.frame(1 / 60); let c; __surf.scene.traverse(o => { if (o.material?.map?.image?.width === 512 && o.material.map.image.height === 1024) c = o.material.map.image; }); const x = c.getContext('2d'); return [100, 500, 900].map(y => [60, 128, 200, 316, 384, 460].map(u => [...x.getImageData(u, y, 1, 1).data])).join('|'); });
    const ids = await get(() => [...document.querySelectorAll('[data-design]')].map(b => b.dataset.design)), seen = new Set(); must(ids.length >= 6, `只有 ${ids.length} 種`); const mem = [];
    for (const k of ids) { await page.click(`[data-design=${k}]`); seen.add(await px()); must(await page.getAttribute(`[data-design=${k}]`, 'aria-pressed') === 'true', k + ' 未標為選取'); mem.push(await get(() => __surf.renderer.info.memory.textures)); }
    must(seen.size === ids.length, `${ids.length} 種只看到 ${seen.size} 種貼圖`); must(mem.at(-1) <= mem[3] && mem.at(-1) - mem[0] <= 3, '貼圖沒有釋放 ' + mem);
    await page.click('[data-design=checker]'); const a = await px(), pre = await get(() => localStorage['surf.opt']); await page.waitForTimeout(1500); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__surf); await freeze(); must(await page.getAttribute('[data-design=checker]', 'aria-pressed') === 'true' && await get(() => __surf.opt.design) === 'checker', '重新整理後沒記住 ' + pre + ' → ' + await get(() => localStorage['surf.opt'] + ' / ' + [...document.querySelectorAll('[data-design][aria-pressed=true]')].map(b => b.dataset.design))); must(a === await px(), '重新整理後貼圖不同'); return `${ids.length} 種`; });
  await test('隨機浪況：開了每道不同，關掉固定，兩個開關都會記住', async () => {
    const roll = () => get(() => { const H = [], n = []; for (let i = 0; i < 6; i++) { __surf.start(true); __surf.pause(true); __surf.frame(1 / 60); const w = __surf.sim.w; H.push([w.H, w.peel, w.slope].join()); n.push(__surf.renderer.info.memory.geometries); } const e = document.getElementById('event').textContent, ev = __surf.sim.evOn; __surf.start(false); __surf.pause(true); return { k: new Set(H).size, n, e, ev }; });
    await page.click('[data-wave=beach]'); await freeze(); const a = await roll(); await page.click('#rndWave'); await page.click('#evOn'); const b = await roll();
    must(a.k === 1 && a.ev, '關閉時浪不固定'); must(b.k === 6 && !b.ev && /這道浪 .* m/.test(b.e), JSON.stringify(b)); must(b.n[5] <= b.n[1], '舊的浪沒有釋放 ' + b.n); must(!(await visible('lvBox')), '反應時間沒收起來');
    await page.waitForTimeout(1500); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__surf); await freeze(); must(await get(() => document.getElementById('rndWave').checked && !document.getElementById('evOn').checked), '沒記住');
    await page.click('#rndWave'); await page.click('#evOn'); must((await roll()).k === 1, '關不掉'); return b.e; });
  await page.click('[data-wave=point]'); await freeze(); await page.click('[data-board=mid]'); await freeze();
  await test('按「下水」開始', async () => { await page.click('#go'); await freeze(); must(await visible('hud') && !(await visible('menu')), 'HUD 或選單狀態不對'); must((await state()).state === 'prone', '不是趴板狀態'); });
  await test('按住 Space 會划水加速', async () => { const a = await state(); await page.keyboard.down('Space'); await advance(1.5); const b = await state(); must(b.paddle > a.paddle + 2 && b.spd > 0.7, `paddle ${b.paddle.toFixed(1)}，速度 ${b.spd.toFixed(2)} m/s`); return `${b.spd.toFixed(1)} m/s`; });
  await test('太早放開 Space 不會起乘', async () => { await page.keyboard.up('Space'); await advance(0.1); must((await state()).state === 'prone', (await state()).state); });
  await test('W + 點 Space 直接起乘', async () => { await page.keyboard.press('KeyR'); await freeze(); await page.keyboard.down('KeyW'); await advance(1); await page.keyboard.down('Space'); await advance(0.05); const s = await state(); await page.keyboard.up('Space'); await page.keyboard.up('KeyW'); must(s.state === 'popup', s.state); });
  await test('時機到時放開 Space 起乘後站立', async () => { await page.keyboard.press('KeyR'); await freeze(); await takeoff(() => page.keyboard.down('Space'), () => page.keyboard.up('Space')); const s = await state(); must(s.state === 'stand' && !s.end, `狀態 ${s.state}，結束 ${s.end}`); return `${(s.spd * 3.6).toFixed(0)} km/h`; });
  await test('↑ / ↓ 往浪頂、浪底，按住不會轉過頭', async () => { const g = () => get(() => { const s = __surf.sim; return { u: s.u, a: Math.atan2(Surf.dot(s.f, s.w.frame(s.u, s.p[2]).Tu), s.f[2]), end: s.end }; }); const a = await g(); await page.keyboard.down('ArrowUp'); await advance(1.1); const b = await g(); await page.keyboard.up('ArrowUp'); await page.keyboard.down('ArrowDown'); await advance(1); const c = await g(); await page.keyboard.up('ArrowDown'); const kf = await get(() => __surf.sim.w.kf); must(b.u * kf < 0.8 && c.u > b.u && c.a > 0 && c.a < 1.6 && !c.end, JSON.stringify([a, b, c])); });
  await test('站立時 Space 蹲低，放開站起', async () => { const h0 = (await state()).h; await page.keyboard.down('Space'); await advance(0.5); const h1 = (await state()).h; await page.keyboard.up('Space'); await advance(0.5); const e = await state(); must(h1 > h0 + 0.2, `h ${h0.toFixed(2)} → ${h1.toFixed(2)}，結束 ${e.end}`); must(e.end || e.h < 0.1, '沒有站回來'); });
  await test('E / Q 走板', async () => { const g = () => get(() => __surf.sim.step_); await page.keyboard.down('KeyE'); await advance(0.05); await page.keyboard.up('KeyE'); const a = await g(); await advance(0.05); await page.keyboard.down('KeyQ'); await advance(0.05); await page.keyboard.up('KeyQ'); const b = await g(); must(a === 1 && b === 0, `E 後第 ${a} 步，Q 後第 ${b} 步`); });
  await test('→ 減速會拖手', async () => { await page.keyboard.down('ArrowRight'); await advance(0.4); const h = await get(() => __surf.sim.hand); await page.keyboard.up('ArrowRight'); must(h > 0.3, `hand ${h.toFixed(2)}，結束 ${(await state()).end}`); });
  await test('R 重來', async () => { await page.keyboard.press('KeyR'); await freeze(); const s = await state(); must(s.t < 1 && s.state === 'prone' && !s.end, JSON.stringify(s)); });
  await test('暫停時時間停住，「繼續」後前進', async () => { await get(() => __surf.pause(false)); await page.click('#pauseBtn'); must(await visible('pause'), '暫停面板沒出現'); const a = (await state()).t; await page.waitForTimeout(400); must((await state()).t === a, '暫停中時間仍在走'); await page.click('#resume'); must(!(await visible('pause')), '面板沒關'); await page.waitForFunction(t => __surf.sim.t > t, a); });
  await test('Esc 暫停、再按 Esc 繼續', async () => { await page.keyboard.press('Escape'); must(await visible('pause'), '沒有暫停'); await page.keyboard.press('Escape'); must(!(await visible('pause')), '沒有繼續'); });
  await test('C / V / M 快捷鍵', async () => { await freeze(); const g = () => get(() => [__surf.opt.force, __surf.opt.mute]); const a = await g(); for (const k of ['KeyC', 'KeyV', 'KeyM']) await page.keyboard.press(k); const b = await g(); must(a[0] !== b[0] && a[1] !== b[1], 'V 或 M 沒切換'); must(await visible('legend') === b[0], '圖例沒跟著受力開關'); await advance(0.1); await page.keyboard.press('KeyV'); await page.keyboard.press('KeyM'); });
  await test('不划水會沒追到浪，出現結果面板', async () => { await page.keyboard.press('KeyR'); await advance(10); must(await visible('result'), `面板沒出現 ${JSON.stringify(await state())}`); must(await page.textContent('#rTitle') === '沒追到浪', await page.textContent('#rTitle')); must((await page.textContent('#rWhy')).length > 10, '沒有說明原因'); const n = await page.locator('#rStats div').count(); must(n >= 6, `統計只有 ${n} 項`); });
  await test('「再來一道」重新開始', async () => { await page.click('#again'); await freeze(); const s = await state(); must(s.state === 'prone' && !s.end && !(await visible('result')) && await visible('hud'), JSON.stringify(s)); });
  await test('結果面板開著時按 Esc 回選單', async () => { await get(() => __surf.start(true)); await advance(10); must(await visible('result'), '結果面板沒出現'); await page.keyboard.press('Escape'); await freeze(); must(await visible('menu') && !(await visible('result')), '沒有回到選單'); });
  await test('結果面板開著時按 R 重來', async () => { await get(() => __surf.start(true)); await advance(10); must(await visible('result'), '結果面板沒出現'); await page.keyboard.press('KeyR'); await freeze(); must(!(await visible('result')) && (await state()).t < 1, '沒有重來'); });
  await test('落水時按著 Space 不會跳過結果，再按一下就重來', async () => { await get(() => { __surf.start(true); __surf.pause(true); __surf.sim.finish('wipeout', '測試'); }); await page.keyboard.down('Space'); await get(() => { for (let i = 0; i < 90; i++) __surf.frame(1 / 60); }); await page.keyboard.down('Space'); await page.keyboard.up('Space'); must(await visible('result'), '結果頁被跳過'); await page.waitForTimeout(450); await page.keyboard.press('Space'); await freeze(); must(!(await visible('result')) && !(await state()).end, '沒有重來'); });
  await test('暫停面板「換浪或換板」回選單', async () => { await get(() => { __surf.start(true); __surf.pause(false); }); await page.keyboard.press('Escape'); must(await visible('pause'), '沒有暫停'); await page.click('#quit'); await freeze(); must(await visible('menu') && !(await visible('pause')), '沒有回到選單'); });
  // ---- 效能 ----
  { const ms = await get(() => { const o = []; for (const w of ['beach', 'point', 'reef']) { __surf.opt.wave = w; const a = performance.now(); __surf.start(true); o.push(`${w} ${(performance.now() - a).toFixed(0)} ms`); } __surf.pause(true); return o; }); console.log('量測 start(true)（主要是 buildWave）：' + ms.join('，')); }
  // ---- 版面 ----
  const stand = () => get(() => { __surf.opt.wave = 'point'; __surf.opt.board = 'long'; __surf.start(true); __surf.pause(true); const m = __surf.sim; for (let i = 0; i < 600 && m.state !== 'stand'; i++) m.step(1 / 60, Surf.pilot(m)); __surf.opt.force = true; document.getElementById('force').checked = true; document.getElementById('force').dispatchEvent(new Event('change')); for (let i = 0; i < 3; i++) __surf.frame(0.05); });
  for (const [width, height] of [[900, 560], [1440, 900]]) { await test(`HUD 不重疊 ${width}×${height}`, async () => { await page.setViewportSize({ width, height }); await stand(); return hudCheck(); }); }
  await page.context().close();
  await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await test('手機選單 390×780 不橫向溢出', async () => { const r = await page.evaluate(() => { const m = document.getElementById('menu'); return [document.documentElement.scrollWidth, m.scrollWidth - m.clientWidth, [...m.querySelectorAll('button')].filter(b => b.checkVisibility() && b.getBoundingClientRect().height < 43).length]; }); must(r[0] <= 390 && r[1] <= 0, `scrollWidth ${r}`); must(!r[2], `${r[2]} 個按鈕小於 44px`); });
  const cdp = await page.context().newCDPSession(page), T = (type, x, y, id = 1) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y, id }] });
  await test('手機趴板 HUD 不溢出、不重疊', async () => { await page.tap('#go'); await advance(0.1); must(await page.locator('#act').isVisible(), '動作鍵沒顯示'); return hudCheck(); });
  await test('手機：按住右半划水，放開起乘', async () => { await get(() => { __surf.opt.board = 'long'; __surf.opt.wave = 'point'; __surf.start(true); }); await takeoff(() => T('touchStart', 320, 600), () => T('touchEnd')); const s = await state(); must(s.state === 'stand' && !s.end, `狀態 ${s.state}，結束 ${s.end}`); });
  await test('手機：滑一下轉到一個角度就停住，手指停著不會繼續轉；往回推會轉回來，點一下拉平', async () => { await get(() => __surf.pause(true)); const look = async () => { await advance(0.05); return Math.round((await get(() => Controls.touch())).T); }; await T('touchStart', 100, 500); for (const y of [515, 530, 545]) await T('touchMove', 100, y); const a = await look(); await advance(0.5); await T('touchMove', 102, 543); const b = await look(); for (const y of [530, 515, 500]) await T('touchMove', 101, y); const c = await look(); await T('touchEnd'); await T('touchStart', 100, 500); await T('touchEnd'); const z = await look(); must(a > 20 && b <= a + 3 && c < b - 10 && z === 0, JSON.stringify([a, b, c, z])); return JSON.stringify([a, b, c, z]); });
  await test('手機：左半滑動轉彎、右半上滑走板、按住蹲低', async () => {
    await advance(1.5); const at = () => get(() => { const r = document.getElementById('stick').getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join(); }), p0 = await at(); await T('touchStart', 100, 500); await T('touchMove', 100, 560); await advance(0.05); const p1 = await at(); await T('touchEnd'); await advance(0.25); must(p0 === p1, `圓圈不能跟著手指跑：${p0} → ${p1}`); const l = -(await state()).lean, went = await get(() => Controls.touch()); await advance(0.6); must(went.T > 20, `放手後應該停在那個方向：${JSON.stringify(went)}`);
    await T('touchStart', 320, 600); await advance(0.4); const h = (await state()).h; await T('touchEnd');
    await T('touchStart', 320, 600); await T('touchMove', 320, 540); await advance(0.05); const k = await get(() => __surf.sim.step_); await T('touchEnd');
    must(l > 0.15 && h > 0.2 && k === 1, `lean ${l.toFixed(2)}，h ${h.toFixed(2)}，第 ${k} 步，結束 ${(await state()).end}`); });
  await test('手機站立 HUD 不溢出、按鈕不重疊', async () => { await stand(); return hudCheck(); });
  await test('手機橫向 844×390：站立與事件面板不重疊', async () => { await page.setViewportSize({ width: 844, height: 390 }); await stand(); const a = await hudCheck();
    await get(() => { const m = __surf.sim; __surf.opt.force = false; m.win = { id: 'closeout', name: '前方整段要崩', cue: '崩潰點要加速追上來', t: 0.1, lead: 1, dur: 3, phase: 'warn', wave: {}, at0: {}, tube0: 0, choices: [{ text: '走高線加速衝過去', keys: '按住 ← 加速，太低就點一下 ↑', moves: [] }, { text: 'Floater 滑過浪唇', keys: '高速按 ↑ 上浪頂，再按 ↓ 下來', moves: [] }, { text: '翻出浪背離開', keys: '一直按住 ↑', moves: [] }] }; document.getElementById('legend').hidden = true; }); await page.waitForSelector('#win', { state: 'visible', timeout: 5000 }).catch(() => {});
    must(await visible('win'), '事件面板沒出現'); const b = await hudCheck(); if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/land.png' }); await page.setViewportSize({ width: 390, height: 780 }); return a + '；' + b; });
  await test('手機結果面板在畫面內', async () => { await get(() => __surf.start(true)); await advance(10); must(await visible('result'), '結果面板沒出現'); const r = await layout(['#result', '#result button']); must(!r.bad.length, r.bad.join('；')); });
  // ---- 順暢度 ----
  await test('起乘到回切：鏡頭不突跳，人留在直向畫面內', async () => { const r = await get(() => { const S = __surf, R = S.renderer, real = R.render, K = Controls.keys, out = { a: 0, x: 0, n: 0, end: null }; let C; Object.assign(S.opt, { wave: 'point', board: 'mid', events: false }); S.start(true); S.pause(true); const m = S.sim; R.render = (_, c) => { C = c; c.updateMatrixWorld(); };
      let p0, v0, t = 0, cut = 0; for (let i = 0; i < 1500 && t < 14 && !m.end; i++) { K.Space = m.state === 'prone' && !(m.readyT > 0.3); if (m.state === 'stand') { t += 1 / 60; if (!cut && t > 2 && m.p[2] > 9) cut = t; const d = cut ? t - cut : -1; K.ArrowLeft = !cut; K.ArrowRight = K.ArrowDown = d >= 0 && d < 1.2; K.ArrowUp = d >= 1.2 && d < 2; }
        S.frame(1 / 60); if (m.state !== 'prone') { out.x = Math.max(out.x, Math.abs(new THREE.Vector3(m.p[0], m.p[1] + 0.8, m.p[2]).project(C).x)); if (cut) out.n++; } const p = C.position.clone(), v = p0 && p.clone().sub(p0).multiplyScalar(60); if (v0 && v) out.a = Math.max(out.a, v.distanceTo(v0) * 60); p0 = p; v0 = v; }
      Controls.clear(); R.render = real; out.end = m.end && m.end.kind; return out; }); must(r.n > 60 && r.x < 0.85 && r.a < 100, JSON.stringify(r)); return `離畫面中心最遠 ${(r.x * 100).toFixed(0)}%，鏡頭加速度最大 ${r.a.toFixed(0)} m/s²`; });
  await test('掉幀時物理步長不變', async () => { const n = await get(() => { __surf.start(true); __surf.pause(true); const m = __surf.sim, st = m.step, L = []; m.step = function (dt, i) { L.push(dt); return st.call(this, dt, i); }; const o = [1 / 60, 1 / 30, 1 / 20].map(d => { L.length = 0; __surf.frame(d); return [L.length, Math.max(...L)]; }); return o; }); must(n[0][0] === 1 && n[1][0] === 2 && n[2][0] === 3 && n.every(a => a[1] < 0.0168), JSON.stringify(n)); });
  await test('重來不重建浪面、不累積幾何', async () => { const r = await get(() => { const M = __surf.renderer.info.memory; __surf.start(true); __surf.pause(true); __surf.frame(1 / 60); const a = M.geometries; for (let i = 0; i < 5; i++) { __surf.start(true); __surf.pause(true); __surf.frame(1 / 60); } return [a, M.geometries]; }); must(r[1] <= r[0], r.join(' → ')); });
  await test('手機橫向：結果頁不用捲動就按得到「再來一道」', async () => { await page.setViewportSize({ width: 844, height: 390 }); await get(() => __surf.start(true)); await advance(10); const b = await page.locator('#again').boundingBox(); await page.setViewportSize({ width: 390, height: 780 }); must(b && b.y + b.height <= 390, JSON.stringify(b)); });
  await test('暫停時轉手機，畫面會重畫', async () => { const n = await get(async () => { __surf.start(true); __surf.pause(true); const R = __surf.renderer, real = R.render; let n = 0; R.render = (...a) => { n++; return real.apply(R, a); }; dispatchEvent(new Event('resize')); R.render = real; return n; }); must(n === 1, `重畫 ${n} 次`); });
  // ---- 說明頁 ----
  for (const [name, o] of [['電腦 1280×720', { viewport: { width: 1280, height: 720 } }], ['手機 390×780', { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }]]) {
    await page.context().close(); await open({ ...o, fresh: true });
    await test(`第一次下水先看說明，關閉後開始（${name}）`, async () => {
      if (o.hasTouch) {   // 手機直接開始，畫面上的提示帶著做；說明頁從「怎麼玩」打開
        await page.click('#go'); await freeze(); await advance(0.3); await get(() => __surf.frame(0.1)); must(await visible('hud') && !(await visible('help')), '手機沒有直接開始'); must((await page.textContent('#hint')).length > 3, '沒有操作提示');
        await get(() => __surf.start(false)); await page.click('#helpBtn'); } else await page.click('#go');
      must(await visible('help') && !(await visible('hud')), '說明沒出現');
      const r = await get(() => { const h = document.getElementById('help'); return { over: h.scrollWidth - h.clientWidth, kk: [...h.querySelectorAll('.kk')].filter(e => e.checkVisibility()).length, tk: [...h.querySelectorAll('.tk')].filter(e => e.checkVisibility()).length }; });
      must(r.over <= 0, `橫向溢出 ${r.over}`); must(o.hasTouch ? r.tk && !r.kk : r.kk && !r.tk, `裝置說明不對 ${JSON.stringify(r)}`); await page.screenshot({ path: process.env.SHOT ? `${process.env.SHOT}/help-${o.hasTouch ? 'm' : 'd'}.png` : undefined });
      await page.click('#helpClose'); if (o.hasTouch) await page.click('#go'); await freeze(); must(await visible('hud') && !(await visible('help')), '沒有開始'); });
    if (o.hasTouch) await test('手機選單：第一頁放得下；更多設定可展開收起、不橫向溢出', async () => { await get(() => __surf.start(false)); const o = []; for (const [w, h] of [[390, 780], [320, 568], [667, 375], [844, 390]]) { await page.setViewportSize({ width: w, height: h }); const m = () => get(() => { const e = document.getElementById('menu'); return [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth, [...e.querySelectorAll('#boards b,#waves b')].filter(b => b.scrollWidth > b.parentNode.clientWidth).length]; }); const a = await m(); await page.click('#moreBtn'); must(await page.locator('#quality').isVisible(), '設定沒展開'); const b = await m(); await page.click('#moreBtn'); must(!(await page.locator('#quality').isVisible()), '設定沒收起'); o.push([w, a, b]); } await page.setViewportSize({ width: 390, height: 780 }); await page.click('#go'); await freeze(); must(o.every(([, a, b]) => a[0] <= 0 && a[1] <= 0 && !a[2] && b[1] <= 0), JSON.stringify(o)); return JSON.stringify(o); });
    await test(`暫停時看說明，Esc 關閉後仍在暫停；第二次下水不再出現（${name}）`, async () => {
      await get(() => __surf.pause(false)); await page.click('#pauseBtn'); await page.click('#helpBtn2'); must(await visible('help'), '沒打開'); await page.keyboard.press('Escape'); must(!(await visible('help')) && await visible('pause'), 'Esc 行為不對');
      await page.click('#quit'); await page.click('#go'); await freeze(); must(!(await visible('help')) && await visible('hud'), '又跳出說明'); });
  }
  await page.context().close(); await open({ viewport: { width: 960, height: 540 } });
  await test('三種畫質的海面都畫得出來', async () => { const o = []; for (const q of ['low', 'mid', 'high']) { o.push(await page.evaluate(q => { document.querySelector(`[data-q=${q}]`).click(); __surf.start(true); __surf.pause(true); __surf.frame(1 / 60); __surf.frame(1 / 60);
      const R = __surf.renderer, g = R.getContext(), w = g.drawingBufferWidth, h = g.drawingBufferHeight, px = new Uint8Array(4); __surf.frame(1 / 60); const C = []; for (let i = 0; i < 25; i++) { g.readPixels(w * (0.3 + 0.1 * (i % 5)) | 0, h * (0.06 + 0.05 * (i / 5 | 0)) | 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); C.push([...px.slice(0, 3)]); } C.sort((a, b) => a[0] - b[0]); return [q, ...C[12]];   /* 取中位數：單一點可能剛好落在泡沫上 */ }, q)); }
    must(o.every(c => c[3] > c[1] + 15), '不是海水的顏色 ' + JSON.stringify(o)); await get(() => document.querySelector('[data-q=mid]').click()); return JSON.stringify(o); });
  await test('畫質：降了沒變快就還原並改 30 fps；有變快才降，且有下限；順了會升回來', async () => { const r = await get(() => { const S = __surf, o = {}; const go = () => { document.querySelector('[data-q=high]').click(); S.start(true); S.pause(true); const m = S.sim; while (m.t < 2) m.step(1 / 60, Surf.pilot(m)); };
      const run = (sec, f) => { for (let e = t + sec; t < e;) { const w = S.pr[3] > 1 ? 1 / 30 : 1 / 60, d = Math.max(w, f(S.pr[0] / S.pr[2])); t += d; S.adapt(d, w, t); } return S.pr; }; let t = 0;
      go(); o.lock = run(25, () => 1 / 30);                     // 省電模式：不管解析度多少都是 30 fps
      go(); o.gpu = run(25, k => 0.03 * k * k); go(); o.awful = run(60, k => 0.09 * k * k); o.back = run(300, () => 0.005); document.querySelector('[data-q=mid]').click(); return o; });
    must(Math.abs(r.lock[0] - r.lock[2]) < 0.01 && r.lock[3] === 2, '鎖 30 fps 時不該掉畫質 ' + r.lock); must(r.gpu[0] < r.gpu[2] && r.gpu[0] >= r.gpu[1] - 0.001, '顯示卡跟不上時沒降 ' + r.gpu); must(r.awful[0] >= r.awful[1] - 0.001 && r.awful[3] === 2, '下限不對 ' + r.awful); must(Math.abs(r.back[0] - r.back[2]) < 0.01 && !r.back[3], '沒有升回來 ' + r.back); return JSON.stringify(r); });
  await test('Pump：從 pocket 起步 ↑ ↓ 輪流按 4 秒，短板、fish、mid 都比只按 ← 快', async () => { const r = await get(() => { const S = __surf, K = S.keys, R = S.renderer.render, o = {}; S.renderer.render = () => {}; S.opt.events = false; S.opt.wave = 'beach';
      for (const b of ['short', 'fish', 'mid']) for (const pump of [0, 1]) { S.opt.board = b; S.start(true); S.pause(true); const m = S.sim; let t = 0, v = 0, up = 0, near = false; for (let i = 0; i < 3000 && !m.end && t < 4; i++) { K.Space = m.state === 'prone' && !(m.readyT > 0.3); if (m.state === 'stand') { near ||= m.p[2] <= 7; if (near) t += 1 / 60; const p = near; K.ArrowRight = !near; K.ArrowLeft = p && !pump; K.ArrowUp = p && !!pump && t % 1.1 < 0.55; K.ArrowDown = p && !!pump && t % 1.1 >= 0.55; if (near) v = Math.max(v, m.Vr * 3.6); } S.frame(1 / 60); if (document.getElementById('spd').classList.contains('up')) up++; } for (const k in K) K[k] = false; (o[b] ??= []).push(+v.toFixed(0), up); }
      S.renderer.render = R; return o; }); must(Object.values(r).every(a => a[2] > a[0] + 2 && a[3] > 5 && !a[1]), JSON.stringify(r)); return JSON.stringify(r); });
  await test('浪頂提示與水扇：衝上浪頂先提示，甩尾有水花，一直按 ↑ 會警告', async () => { const r = await get(() => { const S = __surf; S.opt.events = false; S.opt.wave = 'point'; S.opt.board = 'short'; S.start(true); S.pause(true); const m = S.sim, o = { x: 0, y: 0, fan: 0 }, R = S.renderer.render; S.renderer.render = () => {}; let T = 0; const st = m.step;
      while (!m.end && T < 11) { const c = T < 1 ? 0 : T < 1.9 ? -1 : T < 3 ? 1 : T < 3.6 ? 2 : T < 5 ? 0 : 1; if (m.state === 'stand') { m.step = st; for (const [k, v] of [['ArrowUp', c === 1], ['ArrowDown', c === -1 || c === 2], ['ArrowRight', c === 2]]) S.keys[k] = v; } else m.step = function (dt) { return st.call(m, dt, Surf.pilot(m)); }; S.frame(1 / 60); if (m.state !== 'stand') continue; T += 1 / 60; if (c === 1 && T < 3) o.x = Math.max(o.x, m.cue.x); if (c === 2) o.fan = Math.max(o.fan, S.fan); if (T > 5) o.y = Math.max(o.y, m.cue.y); } for (const k of ['ArrowUp', 'ArrowDown', 'ArrowRight']) S.keys[k] = false; S.renderer.render = R; o.log = m.log.map(l => l.id).join(); return o; });
    must(r.x > 0.6 && r.fan > 0.5 && r.y > 0.55 && /top|snap|cutback/.test(r.log), JSON.stringify(r)); return JSON.stringify(r); });
  await test('提示開關：選單、暫停頁、H 鍵同步並記住', async () => { const S = () => get(() => { __surf.opt.events = false; __surf.start(true); __surf.pause(true); const m = __surf.sim; while (m.t < 40 && !m.end && m.stats.time < 1) m.step(1 / 60, m.state === 'stand' ? Surf.steer(m, 0, 0, false) : Surf.pilot(m)); for (let i = 0; i < 4; i++) __surf.frame(1 / 60); }).then(() => page.waitForTimeout(1500)).then(() => get(() => { for (let i = 0; i < 8; i++) __surf.frame(1 / 60); return [document.getElementById('now').checkVisibility(), !!document.getElementById('hint').textContent.trim()]; }));
    const a = await S(); await page.keyboard.press('h'); await get(() => { const e = document.getElementById('tip2'); e.checked = false; e.dispatchEvent(new Event('change')); }); const b = await S(), c = await get(() => [moveTip.checked, moveTip2.checked, tip.checked, JSON.parse(localStorage.getItem('surf.opt')).moveTip]);
    must(a[0] && a[1], '預設應顯示 ' + a); must(!b[0] && !b[1], '關掉後仍顯示 ' + b); must(c.every(v => v === false), '沒有同步 ' + c); });
  // 回歸：dt 為負時水花的 rate() 迴圈曾經停不下來，整頁卡死
  await test('負的 dt 不會讓頁面卡死', async () => { let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('8 秒內沒有回應')), 8000); }); try { await Promise.race([get(() => { __surf.start(true); __surf.pause(true); __surf.frame(-0.01); __surf.frame(1 / 60); return 1; }), late]); must(Number.isFinite((await state()).t), '時間變成 NaN'); } finally { clearTimeout(timer); } });
  await test('走板標示：往前、停、快退三種都跟判斷一致', async () => {
    const r = await get(() => { const S = __surf, { wave, board, events, tip } = S.opt; Object.assign(S.opt, { wave: 'point', board: 'long', events: false, tip: true }); S.start(true); S.pause(true); const R = S.renderer.render; S.renderer.render = () => {};
      const m = S.sim; m.seed = 1.7; const real = m.step, M = S.parts.walkM, o = M.material.uniforms.on.value, seen = {}, bad = []; let last = -9, since = 0, pc = '', offs = 0;
      while (!m.end && m.t < 40) { let i; if (m.state !== 'stand') i = Surf.pilot(m); else { const q = m.walkCue, greedy = m.stats.time > 20; let step = 0; if (m.t - last > 0.5) step = greedy ? 1 : m.t - since < 0.9 ? 0 : q.cue === 'fwd' && m.p[2] < 6 ? 1 : q.cue === 'back' ? -1 : 0; if (step) last = m.t; i = { ...Surf.steer(m, m.p[2] > (m.step_ ? 4.2 : 5) ? 1 : 0, 0, false), crouch: false, step }; }
        m.step = () => real.call(m, 1 / 60, i); S.frame(1 / 60); delete m.step; const c = m.walkCue; if (c.cue !== pc) { pc = c.cue; since = m.t; }
        if (m.end || !pc || m.t - since < 0.6) continue; seen[pc] = 1; const t = document.getElementById('hint').textContent;
        if (pc === 'back' ? !(o.z > 0.9 && o.x < 0.1 && o.y < 0.1) : o.z > 0.1 || pc === 'fwd' && o.y > 0.1 || pc === 'hold' && o.x > 0.1) bad.push(pc + ' 標示 ' + o.toArray().map(v => v.toFixed(2)));
        if (pc !== 'back' && /^快退/.test(t) || pc !== 'fwd' && /^站得住/.test(t) || pc !== 'hold' && /^先別/.test(t)) bad.push(pc + ' 文字 ' + t); }
      const why = m.end && m.end.why; S.start(true); S.pause(true); const n = S.sim; S.opt.tip = false; while (n.state !== 'stand' || n.stats.time < 3) n.step(1 / 60, Surf.pilot(n)); for (let k = 0; k < 40; k++) { const st = n.step; n.step = () => {}; S.frame(1 / 60); delete n.step; } offs = M.visible; 
      Object.assign(S.opt, { wave, board, events, tip }); S.start(true); S.pause(true); S.frame(1 / 60); S.renderer.render = R; return { seen: Object.keys(seen).sort().join(), bad: [...new Set(bad)].slice(0, 3), offs, why }; });
    must(r.seen === 'back,fwd,hold', '沒看到三種狀態：' + r.seen); must(!r.bad.length, r.bad.join('；')); must(!r.offs, '關掉操作提示後還看得到'); return '關掉操作提示就不顯示'; });
  // 照著畫面上的提示做 air reverse：看到提示約 0.25 秒後才動作，只送真正的按鍵或觸控
  const airByHint = async act => {
    await get(() => { const S = __surf; Object.assign(S.opt, { wave: 'reef', board: 'short', events: false, tip: true }); S.start(true); S.pause(true); S.sim.seed = 3; });
    await act('划水'); for (let i = 0; i < 200 && !(await get(() => __surf.sim.end || Controls.ready(__surf.sim))); i++) await advance(0.05); await act('放開'); await advance(0.8);
    const seen = [], KEY = { far: /^Air reverse/, ready: /^Air 1/, climb: /^Air 2/, go: /^現在放開/, spin: /^轉起來/, ride: /^落水了/ }; let q = [], did = '';
    for (let i = 0; i < 900; i++) {
      await advance(0.05); const r = await get(() => ({ h: document.getElementById('hint').textContent, end: __surf.sim.end && __surf.sim.end.why, n: __surf.sim.moves.reverse || 0, rev: !!__surf.sim.rev }));
      if (r.n && !r.rev) { await act('放手'); return seen; } must(!r.end, `還沒做成就結束：${r.end}；提示 ${seen}`);
      const k = Object.keys(KEY).find(k => KEY[k].test(r.h)); if (k && seen[seen.length - 1] !== k) seen.push(k);
      q.push(k); if (q.length > 5) q.shift(); if (q[0] && q[0] !== did) { did = q[0]; await act(did); }
    }
    must(0, '45 秒內沒做成；提示 ' + seen);
  };
  const order = s => { const i = ['ready', 'climb', 'go', 'spin', 'ride'].map(k => s.lastIndexOf(k)); must(i.every((v, j) => v >= 0 && (!j || v > i[j - 1])), '提示順序不對：' + s); return s.join('→'); };
  await open({ viewport: { width: 640, height: 400 } });
  await test('照提示用鍵盤做出 air reverse，提示依序出現', async () => {
    let on = new Set(); const hold = async (...k) => { for (const c of on) if (!k.includes(c)) await page.keyboard.up(c); for (const c of k) if (!on.has(c)) await page.keyboard.down(c); on = new Set(k); };
    const M = { 划水: ['Space'], 放開: [], far: ['ArrowRight'], ready: ['Space', 'ArrowDown'], climb: ['Space', 'ArrowUp'], go: ['ArrowLeft'], spin: [], ride: [], 放手: [] };
    return order(await airByHint(k => hold(...M[k])));
  });
  await test('air reverse 動畫：腿長正常、腳貼板、關節每幀平順，落地後板頭轉回前方', async () => {
    const r = await get(() => {
      const S = __surf, K = S.keys, R = S.renderer.render; Object.assign(S.opt, { wave: 'reef', board: 'short', events: false, tip: true }); S.start(true); S.pause(true); const m = S.sim; m.seed = 3; m.dbgPose = {}; S.renderer.render = () => {}; let ph = 0, prev = null, spun = 0; const o = { jump: 0, at: '', leg: 0, sole: 0, om: 0, air: 0 }, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      for (let i = 0; i < 3600 && !m.end && ph < 5; i++) {
        for (const k in K) K[k] = false; const H = m.u * m.w.kf; if (m.state === 'prone') K.Space = !(m.readyT > 0.3);
        if (m.state === 'stand') { if (ph === 0) { K.ArrowRight = m.p[2] > 5; if (m.p[2] < 5.5 && m.stats.time > 2) ph = 1; } if (ph === 1) { K.ArrowDown = K.Space = true; if (H > 1.35) ph = 2; } if (ph === 2) { K.ArrowUp = true; K.Space = H > 0.5; K.ArrowLeft = H < 0.5; if (!m.contact) ph = 3; } if (ph === 3) { o.air = Math.max(o.air, m.airT); if (m.contact && !m.rev) ph = 4; } if (ph === 4 && ++spun > 45) ph = 5; }
        const om = m.om; S.frame(1 / 60); const P = m.dbgPose; if (ph < 2 || !P.m) continue;
        const J = { hip: P.m.hip, ch: P.m.ch, head: P.m.head, hF: P.m.hF, hB: P.m.hB, fF: P.m.fF, fB: P.m.fB, kF: P.kF, kB: P.kB }; if (prev) for (const k in J) { const x = d(J[k], prev[k]); if (x > o.jump) o.jump = x, o.at = `${k} ph${ph} ${m.airT.toFixed(2)}`; }
        prev = structuredClone(J); o.leg = Math.max(o.leg, d(P.hf, P.m.fF), d(P.hb, P.m.fB)); o.sole = Math.max(o.sole, d(P.fF, P.m.fF), d(P.fB, P.m.fB)); if (ph === 3) o.om = Math.max(o.om, Math.abs(m.om - om));
      }
      for (const k in K) K[k] = false; S.renderer.render = R; return { ...o, head: m.heading(), n: m.moves.reverse || 0, end: m.end && m.end.why };
    });
    must(r.n && !r.end, `沒做成 ${r.end}`); must(r.leg < 0.86, `腿長 ${r.leg.toFixed(2)} m`); must(r.sole < 0.001, '腳離開板子'); must(r.jump < 0.12, `關節一幀移動 ${r.jump.toFixed(3)} m（${r.at}）`); must(r.om < 1.3, `轉速一幀跳 ${r.om.toFixed(2)}`); must(Math.abs(r.head) < 80, `板頭 ${r.head.toFixed(0)}°`);
    return `滯空 ${r.air.toFixed(2)} 秒，關節最多一幀 ${(r.jump * 100).toFixed(1)} cm（${r.at}），腿最長 ${r.leg.toFixed(2)} m，轉速每幀最多變 ${r.om.toFixed(2)} rad/s`;
  });
  await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await test('手機：照提示用滑動做出 air reverse，提示不超出畫面', async () => {
    const cdp = await page.context().newCDPSession(page), pt = {}; const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(pt).map(([id, [x, y]]) => ({ x, y, id: +id })) });
    const right = async on => { if (!!pt[2] === on) return; if (on) { pt[2] = [320, 650]; await send('touchStart'); } else { delete pt[2]; await send('touchEnd'); } };
    const lift = async () => { if (pt[1]) { delete pt[1]; await send('touchEnd'); } }, swipe = async (x, y) => { await lift(); pt[1] = [90, 620]; await send('touchStart'); for (let i = 0; i < 6; i++) { pt[1] = [pt[1][0] + x * 10, pt[1][1] + y * 16]; await send('touchMove'); } };
    const A = { 划水: () => right(true), 放開: () => right(false), far: () => swipe(1, 0), ready: async () => { await right(true); await swipe(0, 1); }, climb: () => swipe(0, -1), go: async () => { await right(false); await swipe(-1, 0); }, spin: lift, ride: lift, 放手: lift }; let bad = '';
    const s = await airByHint(async k => { if (process.env.SHOT && /^[a-z]/.test(k)) await page.screenshot({ path: `${process.env.SHOT}/air-${k}.png` }); const l = await layout(['#hint', '#stick', '#act', '#top > *']); if (l.bad.length) bad = l.bad.join('；'); await A[k](); }); must(!bad, bad); return order(s);
  });
  await test('進出管浪時鏡頭平順，人留在畫面裡', async () => { const r = await get(() => { const S = __surf, o = { ...S.opt }, R = S.renderer.render; let cam = null, tube = 0, yaw = 0, off = 0; S.renderer.render = (s, c) => { cam = c; }; S.opt.events = false; S.opt.wave = 'reef'; S.opt.board = 'short'; S.start(true); S.pause(true); const m = S.sim, K = S.keys; try {
    for (let i = 0; i < 60 * 22 && !m.end && tube < 300; i++) { const s = m.p[2], on = m.state === 'stand'; if (m.stats.tubeNow > 1) m._x = 1; if (s > 3.5) m._x = 0; for (const k in K) K[k] = false; Object.assign(K, on ? m._x ? { ArrowLeft: true, Space: true } : { ArrowRight: s > -1, Space: s <= 4 } : { Space: m.state === 'prone' && !(m.readyT > 0.3) }); S.frame(1 / 60); if (m.inTube) tube++; if (!cam || !on || m.stats.time < 1) continue;
      cam.updateMatrixWorld(); const e = cam.matrixWorld.elements; yaw = Math.max(yaw, Math.abs(Math.atan2(-e[8], -e[10]) * 180 / Math.PI)); off = Math.max(off, Math.abs(cam.position.clone().set(m.p[0], m.p[1] + 0.7, m.p[2]).project(cam).x)); } } finally { for (const k in K) K[k] = false; S.renderer.render = R; Object.assign(S.opt, o); S.start(true); S.pause(true); } return [+(tube / 60).toFixed(1), Math.round(yaw), +off.toFixed(2)]; }); must(r[0] > 1 && r[1] < 158 && r[2] < 0.7, JSON.stringify(r)); return `管內 ${r[0]} 秒，朝向最多 ${r[1]}°，偏離中心 ${r[2]}`; });
  await test('全程沒有 console error', async () => must(!errors.length, [...new Set(errors)].join(' | ')));
  await browser.close();
  const bad = results.filter(x => !x).length; console.log(`${results.length - bad}/${results.length} 通過，${((Date.now() - t0) / 1000).toFixed(0)} 秒`); process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
