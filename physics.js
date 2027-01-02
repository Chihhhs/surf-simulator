/* 衝浪物理核心（與畫面無關，可在 Node 單獨測試）
 *
 * 座標：x 朝岸、y 朝上、z 沿浪壁（人往 +z 滑，是 right-hander）。
 * 參考系：跟著「崩潰點」移動，速度 (c, 0, Vp)。在這個 frame 裡浪形是靜止的，
 *         水則沿著浪面往上流，所以「衝浪」就是在一面逆流的靜止斜坡上滑行。
 * 浪面：參數曲面 S(u,s)。u 是橫切面參數（0=浪頂，正=浪壁/浪底），s 是離崩潰點的距離。
 */
const Surf = (() => {
  const G = 9.81, RHO = 1025;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => mul(a, 1 / (len(a) || 1));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  const WAVES = {
    beach: { name: '沙灘浪', H: 1.3, T: 9, slope: 1 / 45, peel: 58 },
    point: { name: '岬角浪', H: 1.9, T: 13, slope: 1 / 22, peel: 52 },
    reef: { name: '礁岩管浪', H: 3.3, T: 15, slope: 1 / 9, peel: 51 },
  };
  // R：壓邊時的最小轉彎半徑；fin：三片鰭的總面積
  const BOARDS = {
    long: { name: 'Longboard', size: '9′2″', L: 2.79, W: 0.58, vol: 70, m: 6.0, R: 5.4, fin: 0.034, rocker: 0.13, fins: 'single + 2 side bites', steps: [0, 0.3, 0.6, 0.85, 1], moves: ['trim', 'cross', 'hang5', 'hang10', 'dropknee', 'bottom', 'top', 'cutback'] },
    mid: { name: 'Mid-length', size: '7′2″', L: 2.18, W: 0.54, vol: 46, m: 4.0, R: 3.5, fin: 0.033, rocker: 0.13, fins: '2+1', steps: [0, 0.3, 0.55], moves: ['trim', 'bottom', 'top', 'carve', 'cutback', 'roundhouse', 'barrel'] },
    short: { name: 'Shortboard', size: '6′0″', L: 1.83, W: 0.475, vol: 29, m: 2.8, R: 2.4, fin: 0.030, rocker: 0.14, fins: 'thruster', steps: [0], moves: ['bottom', 'top', 'snap', 'cutback', 'roundhouse', 'floater', 'barrel', 'air', 'reverse'] },
    fish: { name: 'Fish', size: '5′8″', L: 1.73, W: 0.54, vol: 34, m: 3.0, R: 2.9, fin: 0.032, rocker: 0.10, fins: 'twin', steps: [0], moves: ['trim', 'bottom', 'top', 'carve', 'cutback', 'floater'] },
  };

  /* 動作表。zone = 浪面位置 [s 起, s 迄, h 起, h 迄]：s 是離崩潰點的公尺數，h = u·kf（0 浪唇、1 中段、2 浪底）。
   * hollow = 適合的浪型範圍（0 溢波，1 捲波）；pts = 估分基準。 */
  const MOVES = {
    bottom: { name: 'Bottom turn', pts: 0.5, zone: [0, 14, 1.35, 2.4], hollow: [0, 1], where: '浪底，剛衝下浪壁、速度最高的時候', wave: '任何浪。浪越高，衝下來的速度越多', how: '先按 ↓ 衝到浪底，再按住 ↑ 轉上來。加上按住再放開 Space 會更快', why: '把下衝的動能轉向浪壁上方，是所有動作的起點' },
    trim: { name: 'Trim', pts: 0.35, zone: [2, 16, 0.4, 1.2], hollow: [0, 1], where: '浪壁中上段', wave: '浪壁長、不急著崩的浪最好', how: '放開方向鍵，讓板子平穩切在浪壁上', why: '往下的重力分量和往上的水流阻力平衡，所以不用動作也能維持速度' },
    carve: { name: 'Carve', pts: 1.0, zone: [2, 14, 0.5, 1.6], hollow: [0, 1], where: '浪壁中段到上段', wave: '開放、有斜度的浪壁；管浪上要先留意浪唇', how: '有速度時按住 ↓ + → 轉出大弧線，再按 ↑ 接回來。輕按 ↑ ↓ 是加速，不算', why: '板邊和板鰭提供向心力，速度越快弧線越大' },
    cutback: { name: 'Cutback', pts: 1.6, zone: [7, 20, 0.5, 1.6], hollow: [0, 1], where: '浪肩，離崩潰點 7 m 以上', wave: '浪肩變平緩、跑得比浪快時。管浪上別切太深，浪唇在後面等你', how: '按住 ↓ + →，板頭轉回白浪方向就放開', why: '浪肩坡度小、能量低，要回到陡的 pocket 補充重力位能' },
    roundhouse: { name: 'Roundhouse cutback', pts: 1.6, zone: [0, 5, 0.3, 1.4], hollow: [0, 0.8], where: '接在 cutback 之後，靠近白浪', wave: '要有成形的白浪或崩潰的浪唇', how: '在浪肩一直按住 ↓ + →，板頭會指回白浪；快碰到白浪時換按 ↑ 反彈回來', why: '借白浪往岸邊的動量把板子推回浪壁' },
    top: { name: 'Top turn', pts: 0.8, zone: [1, 16, -0.05, 0.95], hollow: [0, 2], where: '浪壁上緣，浪唇線下面', wave: '每種浪都可以', how: '先按 ↓ 滑到浪底，再按住 ↑ 一路衝上浪頂，浪唇線變黃時按住 ↓ 甩下來。只在浪壁中間上下晃不算', why: '把衝上來的速度轉回往下，板尾會甩出水花' },
    snap: { name: 'Snap', pts: 1.8, zone: [0, 13, 0.15, 0.9], hollow: [0, 1], where: '浪唇正下方', wave: '沙灘浪和岬角浪較好練；管浪的浪唇來得快，做完要馬上離開', how: '按 ↑ 衝到浪頂附近，再按住 ↓ + →，甩得比 top turn 更多', why: '重心壓後腳，轉彎半徑變小；浪唇的水往前推，幫板頭轉下來' },
    floater: { name: 'Floater', pts: 1.8, zone: [-4, 3, -0.4, 0.4], hollow: [0.1, 0.7], where: '正在崩落的浪唇上方', wave: '前方一整段同時崩潰 (closing section)，浪唇是滾落而不是拋出', how: '高速按 ↑ 切到浪頂，放開滑過去，再按 ↓ 下來', why: '浪頂的水幾乎和浪同速，踩上去相對水速低、支撐力小，所以要靠原本的速度通過' },
    barrel: { name: 'Barrel', pts: 2.2, zone: [-4, 2, 0.5, 1.5], hollow: [0.5, 1], where: '浪唇拋出後形成的管內，浪壁約 1/3 高', wave: '只有捲波 (ξ 夠大、海底陡)', how: '按 → 減速等浪唇過來，按住 Space 蹲低，進管後按 ← 衝出去', why: '浪唇是自由落體，落地前的空間就是管。太快會跑出去，太慢會被白浪吞掉' },
    air: { name: 'Air', pts: 3.0, zone: [0, 6, -0.1, 0.4], hollow: [0.25, 1], where: '浪唇，當成跳台', wave: '陡的浪唇。衝到浪底時要有 35 km/h 以上', how: '離白浪 6 m 內：① 按住 Space，再按住 ↓ 衝到浪底 ② Space 不放，改按住 ↑ 衝上去 ③ 浪唇線變黃時放開 Space 起跳。空中不要按左右', why: '放開 Space = 後腳蹬板尾，浪唇同時把你往岸邊拋，才會落回浪壁。太早或太晚放開也會飛，只是比較矮' },
    reverse: { name: 'Air reverse', pts: 5.0, zone: [0, 6, -0.1, 0.4], hollow: [0.5, 1], where: '浪唇，當成跳台', wave: '選「礁岩管浪」；岬角浪只有「浪唇要拋出」時才夠陡。衝到浪底時要有 40 km/h 以上', how: '和 Air 一樣：① 按住 Space，再按住 ↓ 衝到浪底 ② Space 不放，改按住 ↑ 衝上去 ③ 浪唇線變黃時放開 Space，馬上按住 ←。空中轉半圈，落水後再滑轉半圈', why: '空中沒有東西可以推，轉動要在起跳時就帶進去，所以一起跳就要按住 ←。板尾先落水，板鰭滑開，才能順著慣性轉完 360°' },
    cross: { name: 'Cross step', pts: 0.6, zone: [2, 9, 0.5, 1.5], hollow: [0, 0.6], where: '穩定 trim 的時候', wave: '平緩、浪壁長的浪', how: 'E 往前走一步，Q 往後退一步；走的時候不要轉彎', why: '重心前移會讓板頭下沉、仰角變小、阻力降低。板尾要有浪蓋住、速度又夠快，才壓得住站在前面的你' },
    hang5: { name: 'Hang five', pts: 1.6, zone: [0, 6, 0.4, 1.4], hollow: [0, 1], where: 'Pocket，板尾靠近崩潰點', wave: '溢波或緩捲波最穩；管浪只能短暫走上去', how: '先按 → 等到離崩潰點約 4 m，再用 E 走到倒數第一步並停住', why: '體重在板頭形成力矩，要靠板尾上方的水壓住' },
    hang10: { name: 'Hang ten', pts: 3.2, zone: [0, 4.5, 0.4, 1.3], hollow: [0.1, 0.6], where: 'Pocket 最深處，離崩潰點約 4 m 內', wave: '溢波或緩捲波；太掏空的浪唇會直接砸到人', how: '先按 → 等到離崩潰點約 4 m，再用 E 走到最前端，十趾掛在板頭', why: '力矩最大，只有碎浪蓋住板尾才撐得住；離崩潰點一遠，板頭就會插水' },
    dropknee: { name: 'Drop knee turn', pts: 1.9, zone: [4, 16, 0.5, 1.8], hollow: [0, 0.6], where: '浪肩到中段', wave: '平緩的浪肩，有時間慢慢轉', how: '先用 Q 退到板尾，再按住 Space 蹲低，同時按 ↓ + → 約 1 秒', why: '長板轉彎半徑大，後膝下沉把體重全壓在板尾和內側板邊，才轉得動' },
  };

  const GRADES = ['普通', '漂亮', '完美'];   // 動作品質分三級；普通不另外標示

  // Pump：往上爬時蹲縮蓄力、往下切時蹬腿伸展。W = 蹬腿時真正變成前進的功率 (瓦)，load = 蓄滿力要爬多久 (秒)，越長的板節奏越慢；trim = 重心往前能把板頭壓平幾度，短板 rocker 彎、壓不平，要靠 pump 才快
  // 靈活度：板子越短越窄、弧度越大，換邊越快、同樣的腿力能轉得越急；長板要畫大弧。只有主動轉向時才有，放著不動的自動平衡每種板都一樣
  const AGILE = { short: 1.35, fish: 1.12, mid: 0.96, long: 0.95 };
  // 浪頂甩尾：板子越短、弧度越大，越能以板尾為軸急轉。a = 只按下時甩到多斜 (rad)，up = 按上衝浪頂時板頭朝上幾 rad，br = 到浪頂前多晚才收 (m/s²)
  // 算不算動作的門檻：板子越靈活，隨手上下就會轉很多，所以要轉得更大、從更低的地方衝上來才算。deg = 浪頂轉彎最少幾度、rise = 最近 2.5 秒從多低衝上來（浪面高度差）、bot = bottom turn 最少幾度
  const BAR = { short: { deg: 50, rise: 0.95, bot: 46 }, fish: { deg: 54, rise: 0.92, bot: 52 }, mid: { deg: 48, rise: 0.76, bot: 46 }, long: { deg: 30, rise: 0.4, bot: 32 } };
  const WHIP = { short: { k: 1, a: 1.3, up: 0.22, br: 10 }, fish: { k: 0.8, a: 1.2, up: 0.18, br: 9 }, mid: { k: 0.55, a: 1.05, up: 0.1, br: 7 }, long: { k: 0.25, a: 0.9, up: 0, br: 4 } };
  const PUMP = { short: { W: 4200, load: 0.26, trim: 1.5 }, fish: { W: 3300, load: 0.3, trim: 2.3 }, mid: { W: 3000, load: 0.42, trim: 2.5 }, long: { W: 500, load: 0.8, trim: 2.6 } };

  // 白浪緩衝：hold = 站姿撐得住多大的衝擊力 (牛頓)，約體重的六成是正常值；back = 離開後幾秒完全恢復；lip／falls = 被浪唇打到、踩在拋出的浪唇上能撐幾秒
  const FOAM = { easy: { hold: 600, back: 2, lip: 0.3, falls: 0.5 }, normal: { hold: 430, back: 3, lip: 0.2, falls: 0.4 }, hard: { hold: 330, back: 4, lip: 0.1, falls: 0.3 } };

  // 隨機浪況：同一種浪點，每道浪的高度、週期、海底坡度、崩潰角度都不太一樣。範圍讓浪的種類不變（溢波仍是溢波、管浪仍是管浪）
  const VARY = { H: 0.18, T: 0.12, slope: 0.12, peel: 0.055 };
  function rollWave(id, rnd = Math.random) {
    const b = WAVES[id], v = {}; for (const k in VARY) v[k] = b[k] * (1 + VARY[k] * (rnd() + rnd() - 1) * 1.25);   // 兩個亂數相加：中間值最常見，極端的浪少見
    for (const k in VARY) v[k] = clamp(v[k], b[k] * (1 - VARY[k]), b[k] * (1 + VARY[k]));
    const n = [v.H / b.H > 1.07 ? '偏大' : v.H / b.H < 0.93 ? '偏小' : '', v.peel / b.peel < 0.98 ? '崩得快' : v.peel / b.peel > 1.02 ? '崩得慢' : ''].filter(Boolean).join('、');
    return { ...b, ...v, H: Math.round(v.H * 10) / 10, note: n || '跟平常差不多' };
  }
  function makeWave(cfg) {
    const H = cfg.H, d = H / 0.78;                    // 碎波指標 H/d = 0.78 (McCowan)
    const c = Math.sqrt(G * (d + H));                 // 孤立波波速
    const L0 = G * cfg.T * cfg.T / (2 * Math.PI);     // 深水波長
    const irib = cfg.slope / Math.sqrt(H / L0);       // Iribarren number：<0.4 溢波，0.4–2 捲波
    // 兩個端點：0 = 這道浪平常的樣子，1 = 遇到淺點、整段立起來拋出的樣子。溢波最多只會變陡
    const hollow0 = smooth(0.12, 1.25, irib), hollow1 = hollow0 < 0.15 ? 0.3 : Math.min(1, hollow0 + 0.65), extra = hollow0 > 0.8 ? 0.12 : 0;
    const Vp = c / Math.tan(cfg.peel * Math.PI / 180);
    const k0 = Math.sqrt(3 * H / (4 * d ** 3));       // 孤立波 KdV 解的寬度
    const kf = k0 * 1.4, kb = k0 * 0.8;               // 淺化後前陡後緩
    // 浪唇拋出的相對速度。管浪的兩個端點 = 小管和大管：拋得越遠，管越寬（見 Sim 的 tube）
    const tubes = hollow0 > 0.8, vjs = tubes ? [0.52, 1.0].map(k => 0.3 + k * Math.sqrt(G * H)) : [hollow0, hollow1 + extra].map(h => 0.3 + h * 0.6 * Math.sqrt(G * H));
    const tFall = Math.sqrt(2 * H * 0.98 / G);
    const sTube = -Vp * tFall, sFoam = sTube * 1.35;
    const aSh = 0.12, A0 = [hollow0, hollow1 + extra].map(h => lerp(0.5, 0.8, h)), A1 = [hollow0, hollow1 + extra].map(h => lerp(0.5, 1.12, h));
    const LS = [5 + 3 * H, 8 + 4.5 * H], Ls = c * cfg.T;
    const w = { ...cfg, H, d, c, L0, irib, hollow0, hollow1, Vp, kf, kb, tFall, sTube, sFoam, Ls, amp: 1, pitch: 0, tubes };
    Object.defineProperties(w, { hollow: { get: () => lerp(hollow0, hollow1, w.pitch) }, vj: { get: () => lerp(vjs[0], vjs[1], w.pitch) } });

    // 白花蓋住浪面的程度 0–1：從崩潰點往後長，由浪頂一路蓋到浪底。畫面和落水判定共用這一條，看到碰到就是碰到
    w.lumpAt = (u, s, h) => {
      const start = lerp(0, sTube, h), full = Math.min(sFoam, start - 1.5); if (s >= start + 1.7) return 0;
      const grow = 1 - smooth(full, start, s), reach = lerp(0.1, 3.1, grow) / kf, W = w.white(s);
      return smooth(start + 0.6, start - 0.5, s) * smooth(reach + 0.9, reach - 0.3, u) * smooth(-2.2 / kb, -0.3 / kb, u) * Math.max(grow, W) * (1 - 0.3 * W);
    };
    w.cover = (u, s) => clamp(lerp(w.lumpAt(u, s, hollow0), w.lumpAt(u, s, hollow1), w.pitch) * 1.45, 0, 1);
    // 白花全力打在站著的人身上有多大 (牛頓)：½ρCdA·v²。水從浪頂落下 v² = 2gH；溢波是貼著浪面滾下來，力道只剩一小部分，捲波是整片砸下來
    Object.defineProperty(w, 'punch', { get: () => 0.5 * 300 * 0.5 * 2 * G * H * lerp(0.25, 1, w.hollow) });   // 300 kg/m³ = 打滿氣泡的水
    w.white = s => 1 - smooth(sFoam - 2.2 * H, sFoam, s);
    // 端點 k 的浪面位置（不含 amp）。畫面的 morph 也用這個，所以和物理完全一致
    w.shapeAt = (u, s, e) => {
      const a0 = A0[e], a1 = A1[e], ls = LS[e];
      const sp = Math.max(s, 0), W = w.white(s);
      let hs = (0.7 + 0.3 * Math.exp(-((sp / (8 + 13 * H)) ** 2))) * (1 - 0.62 * smooth(15, 38, sp));   // 浪肩：離崩潰點越遠，浪越矮越沒力
      let a = s > 0 ? aSh + (a0 - aSh) * Math.exp(-s / ls) : lerp(a0, a1, 1 - Math.exp(s / (1.2 * H)));
      hs = lerp(hs, 0.55, W); a = lerp(a, 0.4, W);
      const k = u > 0 ? kf : kb, q = Math.abs(k * u) > 30 ? 0 : 1 / Math.cosh(k * u), Y = q * q;
      const steep = a / a0;
      let y = H * (hs * Y - 0.09 * steep * Math.exp(-(((kf * u - 2.6) / 0.9) ** 2)));
      if (u < -Ls * 0.4) { const n = Math.round(-u / Ls), q2 = 1 / Math.cosh(clamp(kb * 0.8 * (u + n * Ls), -30, 30)); y += 0.5 * H * q2 * q2 * Math.exp(-n * 0.25); }
      return [u + a / kf * Y ** 2.5, y, s];
    };
    w.at = (u, s) => {
      const p = w.pitch, A = w.shapeAt(u, s, p < 1 ? 0 : 1);
      if (p > 0 && p < 1) { const B = w.shapeAt(u, s, 1); A[0] += (B[0] - A[0]) * p; A[1] += (B[1] - A[1]) * p; }
      A[1] *= w.amp; return A;
    };
    w.frame = (u, s) => {
      const e = 0.01, S = w.at(u, s);
      const Tu = norm(mul(add(w.at(u + e, s), w.at(u - e, s), -1), 1 / (2 * e)));
      const Ts = mul(add(w.at(u, s + e), w.at(u, s - e), -1), 1 / (2 * e));
      return { S, Tu, Ts, n: norm(cross(Ts, Tu)) };
    };
    // 穩定流的 Bernoulli：q² = c² − 2gy；水在浪頂幾乎停滯，正是碎波的條件
    w.q = y => Math.sqrt(Math.max(0.25, c * c - 2 * G * y));
    // 把空間點投影到同一橫切面最近的浪面
    w.project = (p, u) => {
      for (let i = 0; i < 6; i++) {
        const e = 0.02, A = w.at(u, p[2]), B = w.at(u + e, p[2]);
        const tx = (B[0] - A[0]) / e, ty = (B[1] - A[1]) / e;
        const du = ((p[0] - A[0]) * tx + (p[1] - A[1]) * ty) / (tx * tx + ty * ty + 0.02);
        u += clamp(du, -0.25, 0.25);
        if (Math.abs(du) < 1e-5) break;
      }
      return u;
    };
    // 浪唇：自浪頂拋出的彈道薄片，age 是離開浪頂的時間
    w.lipAge = s => s >= 0 ? 0 : Math.min(-s / Vp, tFall);
    w.lipAgeAt = s => w.lipAge(s);                    // 兩端點的落下時間相同，差別只在拋出速度
    w.lipAt = (age, s, k) => { const C = w.shapeAt(0, s, k); return [C[0] + vjs[k] * age, C[1] - 0.5 * G * age * age, s]; };
    w.lip = (age, s) => { const C = w.at(0, s); return [C[0] + w.vj * age, C[1] - 0.5 * G * age * age * w.amp, s]; };
    return w;
  }

  // Savitsky (1964) 平底滑行升力：C_L = τ^1.1 (0.012 √λ + 0.0055 λ^2.5 / Cv²)
  function planing(N, V, tau, b, L, vol = 40) {
    const q = 0.5 * RHO * V * V, Cv2 = V * V / (G * b), t = Math.max(tau, 1) ** 1.1;
    const lift = l => q * b * b * t * (0.012 * Math.sqrt(l) + 0.0055 * l ** 2.5 / Math.max(Cv2, 0.3));
    let lo = 0.05, hi = L / b * 0.92;
    const max = lift(hi);
    if (max > N) { for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; lift(m) > N ? hi = m : lo = m; } }
    const lam = hi, dyn = Math.min(N, max), deficit = N > 0 ? 1 - dyn / N : 0;
    const Re = Math.max(1e4, V * lam * b / 1.1e-6), Cf = 0.075 / (Math.log10(Re) - 2) ** 2; // ITTC-57
    // 低速靠浮力（排水航行），高速才靠動壓；體積越小，身體泡在水裡越多、阻力越大
    const pf = smooth(1.2, 3.6, V), kd = 13 + 14 * clamp(1 - vol / 90, 0, 1);
    const D = pf * dyn * Math.tan(tau * Math.PI / 180) + q * lam * b * b * Cf * 1.3 + ((1 - pf) + deficit * pf) * kd * V * V;
    return { D, lam, deficit };
  }

  // 事件窗口的內容。wave 是對浪的影響，choices 是真實浪人在這個當下會考慮的選項
  const WINDOWS = {
    closeout: (w, b) => ({ name: '前方整段要崩', cue: '崩潰點要加速追上來', dur: 2.6, wave: { vp: 1.65 }, choices: [
      { text: '走高線加速衝過去', keys: '按住 ←', moves: [] },
      ...(b.moves.includes('floater') && w.hollow0 < 0.7 ? [{ text: 'Floater 滑過浪唇', keys: '按 ↑ 到浪頂，再按 ↓', moves: ['floater'] }] : []),
      { text: '翻出浪背離開', keys: '一直按住 ↑', moves: [] }] }),
    pitch: (w, b) => w.hollow0 < 0.15
      ? { name: '浪壁變陡', cue: '浪壁立起來了，能量變大', dur: 3.4, chance: true, wave: { pitch: 1 }, choices: [
        { text: b.moves.includes('snap') ? 'Snap' : '借坡度轉彎', keys: '按 ↑ 衝上去，接 ↓ + →', moves: ['snap', 'top', 'carve', 'dropknee'] }, { text: '乘機加速', keys: '↓ 和 ↑ 輪流按', moves: ['bottom'] }] }
      : { name: w.tubes ? '管子要縮小' : '浪唇要拋出', cue: w.tubes ? '浪唇壓低，蹲低才過得去' : '浪壁掏空，後方會形成管', dur: 3.6, burst: 1.9, wave: { pitch: 1, vp: 1.3 }, choices: [
        { text: '蹲低進管', keys: '按住 Space，同時按 ←', moves: ['barrel'] }, { text: '加速跑出去', keys: '馬上按住 ←', moves: [] }] },
    fat: () => ({ name: '浪肩變平', cue: '前面沒力了，能量在後方', dur: 4, wave: { fat: 1, vp: 0.6 }, choices: [
      { text: 'Cutback 回到 pocket', keys: '按住 ↓ + →，再按 ↑', moves: ['cutback', 'roundhouse', 'dropknee'] }, { text: 'Pump 撐過去', keys: '↓ 和 ↑ 輪流按', moves: ['bottom', 'carve'] }] }),
  };

  class Sim {
    constructor(waveCfg, board, opt = {}) {
      this.w = makeWave(waveCfg); this.b = board; this.assist = opt.assist !== false;
      this.m = 72 + board.m; this.bid = Object.keys(BOARDS).find(k => BOARDS[k] === board); this.seed = opt.seed ?? Math.random() * 100;
      const w = this.w, x0 = 15 + 3 * w.H;
      this.t = 0; this.u = x0;
      this.ta = (x0 - 2.2 / w.kf) / (w.c - 1.6);      // 浪抵達的大約時間
      this.p = [x0, 0, 0.4 * w.Vp * this.ta + (opt.sa ?? 5 + 1.6 * w.H) + 0.8 * this.ta];
      this.v = [-w.c, 0, -0.4 * w.Vp];                      // 世界座標靜止
      this.f = norm([1, 0, 0.06]); this.n = [0, 1, 0]; this.up = [0, 1, 0];
      this.state = 'prone'; this.popT = 0; this.lean = 0; this.om = 0; this.landT = 9; this.tau = 6; this.h = 0; this.hd = 0;
      this.contact = true; this.N = this.m * G; this.g = 1; this.slip = 0; this.Vr = 0; this.lam = 2; this.paddle = 0;
      this.readyT = 0; this.swam = 0; this.early = false; this.crT = 9; this.lows = []; this.lowAt = 0; this.kick = 0; this.whip = this.topT = 0; this.upAt = -9; this.upT = this.upHeld = 0; this.cue = { x: 0, y: 0 }; this.backT = 0; this.jump = -9; this.pearl = 0; this.over = 0; this.rail = 0; this.sink = 0; this.Vp = 0.4 * w.Vp; this.ut = null;
      this.world = [0, 0, 0]; this.F = { grav: [0, 0, 0], lift: [0, 0, 0], drag: [0, 0, 0], fin: [0, 0, 0] };
      this.stats = { time: 0, dist: 0, vmax: 0, gmax: 1, tube: 0, tubeNow: 0, turns: 0, air: 0, airs: 0 };
      this.turn = { a: 0, dir: 0, at: 0 }; this.step_ = 0; this.fp = 0; this.fpT = 0; this.cover = 0; this.hand = 0; this.moves = {}; this.pts = 0; this.lastCut = -9;
      this.level = opt.level || 'normal'; this.evOn = opt.events !== false; this.win = null; this.winLog = []; this.lastWin = null; this.nextWin = null; this.deep = 0; this.foam = 0; this.inFoam = 0; this.foamF = this.foamMax = 0; this.holdF = 1; this.flex = 0; this.push = 0; this.pumpT = this.flipT = 9; this.ySign = this.flips = 0; this.pumps = 0; this.hit = 0; this.struck = false;
      this.rs = Math.floor(this.seed * 7919 + 13) >>> 0; this.ev = { vp: 1, pitch: 0, fat: 0 };
      this.tm = { trim: 0, nose: 0, float: 0 }; this.spin = 0; this.stepsWalked = 0; this.airT = 0; this.events = []; this.end = null;
      this.load = this.holdX = 0; this.popAt = -9; this.popH = 9; this.hop = 0; this.hopV = [0, 0, 0]; this.rev = null; this.air_ = null;   // Air：蹲著的時間、按住左右的時間、放開 Space 的時刻、還沒用掉的蹬板力道、旋轉中的 air reverse、這次離開浪面的紀錄
      this.log = []; this.pend = []; this.tips = []; this.tipAt = {}; this.flow = { at: -9, best: {}, n: 0, win: null };   // 動作紀錄、等待站穩的動作、「差一點」提示、連續小轉
    }
    // 管子 d 秒後會多大 (0 小、1 大)：提示要照「浪人到得了的時候」講，不是照現在
    tubeIn(d) { const q = (this.t + d) * 0.72 + this.seed * 2.3; return smooth(-0.75, 0.75, 0.7 * Math.sin(q) + 0.4 * Math.sin(q * 0.57 + 1)); }
    get worldV() { return [this.v[0] + this.w.c, this.v[1], this.v[2] + this.Vp]; }
    finish(kind, why) {
      if (this.end) return;
      const W = this.win && this.win.phase === 'live' ? this.win : this.lastWin && this.t - this.lastWin.at < 1.5 ? this.lastWin : null;
      if (W && kind === 'wipeout') why = `「${W.name}」沒能通過。${why}`;
      if (this.win) {
        const out = kind === 'exit' && this.u < -3 && !this.swept;
        if (this.win.phase === 'live' || kind === 'wipeout') this.winLog.push({ id: this.win.id, good: out && this.win.id !== 'fat' && !this.win.chance, text: out ? '從浪背離開' : kind === 'wipeout' ? '落水' : '失去動力，浪走了' });
        this.win = null;
      } else if (W && kind === 'wipeout') { const l = this.winLog[this.winLog.length - 1]; if (l) Object.assign(l, { good: false, text: '落水' }); }
      if (kind === 'wipeout' && this.pend.length) this.tips.push(`${MOVES[this.pend[0].id].name} 還沒站穩就落水，不算`); this.pend = [];
      this.end = { kind, why }; if (kind === 'wipeout') this.state = 'fallen'; }

    step(dt, inp) {
      const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
      for (let i = 0; i < n && !this.end; i++) this.sub(h, inp);
    }

    rand() { this.rs = (this.rs + 0x6d2b79f5) >>> 0; let x = this.rs; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; } // mulberry32

    /* 事件窗口：只改變浪（崩潰速度 vp、掏空程度 pitch、浪高 fat），不看玩家按了什麼鍵。
     * 後果完全由上面的力學決定：反應太慢就會被追上、被浪唇打到，或失去動力。 */
    windows(dt) {
      const e = this.ev, st = this.stats, tgt = { vp: 1, pitch: 0, fat: 0 };
      if (this.evOn && this.state === 'stand') {
        this.nextWin ??= this.level === 'easy' ? 8 : 5;
        if (!this.win && st.time >= this.nextWin && this.t < 38 && this.p[2] < 18) {
          const kinds = ['closeout', 'pitch', 'fat'].filter(k => !this.lastWin || k !== this.lastWin.id), id = kinds[Math.floor(this.rand() * kinds.length)], d = WINDOWS[id](this.w, this.b);
          // 崩潰段多快由「照現在的速度滑，崩潰點會追到哪裡」決定：不反應就會被追上，全速衝大約能贏 3–5 m
          const vpN = this.w.Vp, own = clamp(this.worldV[2] / vpN, 0.85, 1.7), lead = { easy: 3, normal: 1.6, hard: 0.9 }[this.level] ?? 1.6;
          // 照平衡輔助平穩滑行時，速度會慢慢逼近這道浪的極限 top；用它預測不反應時的位置
          const top = this.w.hollow0 < 0.15 ? 2.5 : 2.1, avg = own + 0.5 * Math.max(0, top - own);
          const s1 = clamp(this.p[2] + (own + 0.3 * Math.max(0, top - own) - 1) * vpN * lead, 1, 16), reach = id === 'pitch' || this.w.hollow0 > 0.6 ? -1.5 : (this.w.hollow0 < 0.15 ? 2 : -2) - this.w.sFoam;   // 捲波先被浪唇打到，溢波要等白浪追上
          if (d.wave.vp > 1) d.wave.vp = clamp(avg + (s1 + reach) / (vpN * (d.burst || d.dur)), d.wave.vp, 4), d.wave.vp = 1 + (d.wave.vp - 1) * ({ easy: 0.96 }[this.level] || 1);
          d.after = clamp(own + 0.3 * Math.max(0, top - own), 1, 2);   // 拋出之後，崩潰點以接近浪人的速度繼續剝
          this.win = { id, t: 0, lead, phase: 'warn', ...d, at0: { ...this.moves }, tube0: st.tube };
        }
      }
      const W = this.win;
      if (W) {
        W.t += dt; W.phase = W.t < W.lead ? 'warn' : 'live';
        if (W.phase === 'live') { Object.assign(tgt, W.wave); if (W.burst && W.t > W.lead + W.burst) tgt.vp = W.after; }
        if (W.t > W.lead + W.dur) this.closeWin();
      }
      for (const k in e) e[k] += clamp(tgt[k] - e[k], -dt * (k === 'vp' ? 3.5 : 1.6), dt * (k === 'vp' ? 3.5 : 1.6));   // 浪形約 0.6 秒內變化，不會瞬間跳
      return e;
    }
    closeWin() {
      const W = this.win, H = this.u * this.w.kf, s = this.p[2], tube = this.stats.tube - W.tube0;
      const did = W.choices.flatMap(c => c.moves).find(m => (this.moves[m] || 0) > (W.at0[m] || 0) || this.pend.some(p => p.id === m && p.at >= this.t - W.t)), riding = H < 2.2 && s < 17 && !this.swept && !(this.deficit > 0.3);
      const good = W.chance ? !!did && H < 2.6 : riding || (!!did && H < 2.6);
      this.winLog.push({ id: W.id, good, text: !good ? (W.chance && riding ? '沒把握到這段陡浪壁' : '離開能量區，速度快沒了') : tube > 0.4 ? `管內 ${tube.toFixed(1)} 秒` : did ? `做出 ${MOVES[did].name}` : W.id === 'closeout' ? '加速衝過崩潰段' : W.id === 'fat' ? '留在有力的浪壁上' : '守住浪壁' });
      this.lastWin = { id: W.id, name: W.name, at: this.t }; this.win = null; this.nextWin = this.stats.time + 5 + this.rand() * 3;
    }

    // 整個人已經在白浪裡：這裡沒有浪壁，動作、管浪和事件都不算過關
    get swept() { return this.p[2] < this.w.sFoam - 0.5 || this.inFoam > 0.75 && this.p[2] < -1; }
    /* 白浪：foam 0–1 是「快被沖倒」的程度，滿了才落水，離開白浪會恢復。
     * 累積速度 = 衝擊力 ÷ 站姿撐得住的力：小溢波能撐幾秒，管浪的白花整片砸下來，幾乎當場沖倒 */
    foamStep(dt, inp) {
      const w = this.w, K = FOAM[this.level] || FOAM.normal, s = this.p[2], H = this.u * w.kf;
      const top = H < 0.4 && s > w.sFoam ? 0.12 : 1;                                                       // 站在崩落的浪頂上 (floater)：水在腳下滾，不是砸在身上
      this.inFoam = Math.max(w.cover(this.u, s) * top, smooth(-0.3, 1.2, w.sFoam - s)) * (this.deep < 0.6 ? 1 : 0); if (this.inFoam < 0.06) this.inFoam = 0;
      this.foamF = this.inFoam ** 1.7 * w.punch * w.amp; this.holdF = K.hold * (inp.crouch ? 1.4 : 1) * (1 + 0.2 * clamp(inp.weight || 0, 0, 1));   // 蹲低重心低、受風面小；重心往前頂著水，也撐得比較久
      if (this.foamF) this.foam = Math.min(1, this.foam + dt * 0.42 * this.foamF / this.holdF);
      else if (this.struck && w.hollow < 0.5) this.foam = Math.min(1, this.foam + dt * 0.42 * w.punch / this.holdF);   // 滾落的浪唇打在身上，力道和白浪差不多
      else this.foam = Math.max(0, this.foam - dt / K.back);
      if (this.foamF > this.foamMax) { this.foamMax = this.foamF; }
    }

    // 熟練浪人的反射動作：沒有轉向輸入時，自動壓邊維持在浪壁上的高度
    hold(ut, Tu) {
      const ud = dot(this.v, Tu), want = clamp((ut - this.u) * 1.3, -3, 3);
      const up = this.crT > 1 && this.u * this.w.kf < 1 && ud < -1.5;   // 快衝出浪頂時用力壓回來
      return clamp((ud - want) * (up ? 0.45 : 0.3) - this.om * 0.12, up ? -1 : -0.8, 0.8);
    }

    // 浪推得動板子了嗎：短板浮力小，要更接近浪速才站得起來
    // 趴板時板頭的目標方向：先正對岸邊划 (π/2)，浪把板尾抬起來才轉成斜切約 50°
    get aimA() { return lerp(0.9, Math.PI / 2 - 0.03, smooth(2.6, 5.0, this.u * this.w.kf)); }
    // flex 0–1 是腿縮了多少，push 0–1 是正在蹬腿的力道。功率固定，所以速度越快、每次能加的越少 (a = P / mv)
    pump(dt, y, H, V, Tu, acc) {
      const K = PUMP[this.bid] || PUMP.mid, ud = dot(this.v, Tu);
      const good = smooth(2.3, 1.7, H) * smooth(25, 16, this.p[2]) * (1 - this.inFoam) * (1 - this.fp) * (Math.abs(this.heading()) < 80 ? 1 : 0);   // 浪底平水和太外面的浪肩沒有坡度可以蹬
      this.pumpT += dt; this.push = 0;
      if (y && Math.sign(y) !== this.ySign) { this.ySign = Math.sign(y); this.flips = this.flipT < 0.75 ? this.flips + 1 : 1; this.flipT = 0; } else this.flipT += dt;      // 上下輪流按才算 pump；板子跟上按鍵要約 0.3 秒，所以蓄力和蹬腿看板子實際的動向
      if (this.flipT > 0.75) this.flips = 0; if (this.flips < 2) { this.flex = Math.max(0, this.flex - dt / 0.4); return; }
      if (ud < -0.3) this.flex = Math.min(1, this.flex + dt / K.load * smooth(-0.3, -1, ud));
      else if (ud > 0 && this.flex > 0) { const q = Math.min(this.flex, dt / 0.32 * smooth(0, 0.8, ud)); if (q && this.flex > 0.5 && this.pumpT > 0.4) { this.pumpT = 0; this.pumps++; } this.flex -= q; this.push = q / dt * 0.32; for (let i = 0; i < 3; i++) acc[i] += this.f[i] * this.push * good * K.W / (this.m * Math.max(V, 5)); }
    }
    // 最近 1.4 秒內有在 pump
    get pumping() { return this.pumpT < 1.4 && this.contact; }
    get ready() { return this.state === 'prone' && this.worldV[0] > this.w.c * (this.b.vol < 40 ? 0.70 : 0.64) && this.u < 2.7 / this.w.kf && this.u > -1.2; }

    sub(dt, inp) {
      const w = this.w, b = this.b, st = this.stats;
      this.t += dt;
      // 崩潰速度忽快忽慢（浪段變化），參考系跟著加速 → 慣性力
      const ph = this.t * 0.55 + this.seed;
      // peak 先在原地立起，崩潰點再沿浪壁加速跑開
      const ev = this.windows(dt);
      const vp = ev.vp * w.Vp * lerp(0.4, 1, smooth(this.ta + 1, this.ta + 5, this.t)) * (1 + 0.13 * smooth(this.ta + 3, this.ta + 7, this.t) * (Math.sin(ph) * 0.6 + Math.sin(ph * 1.73 + 1) * 0.4));
      this.v[2] -= vp - this.Vp; this.Vp = vp;
      this.deep = smooth(38, 50, this.t);             // 浪進入深水區：H/d 低於 0.78，浪減弱並停止崩潰
      w.amp = (1 - 0.7 * this.deep) * (1 - 0.26 * ev.fat); w.pitch = ev.pitch;
      if (w.tubes) { w.pitch = (1 - ev.pitch) * (1 - smooth(1, 1.35, ev.vp)) * this.tubeIn(0); w.amp *= 1 + 0.15 * w.pitch; }   // 海底有高有低：管子一段大、一段小，大的那段浪也比較高

      this.u = w.project(this.p, this.u);
      const { S, Tu, Ts, n } = w.frame(this.u, this.p[2]);
      const gap = dot(add(this.p, S, -1), n), vn = dot(this.v, n);
      const standing = this.state === 'stand';

      // 腿部伸縮
      const hT = inp.crouch ? 0.38 : 0, acc = (hT - this.h) * 90 - this.hd * 17;
      this.hd += acc * dt; this.h += this.hd * dt;

      // Air 起跳：後腳蹬板尾往上，往前拋的浪唇同時把人往岸邊送，才會落回浪壁而不是浪背。力道分 0.12 秒給完
      if (this.hop > 0) { const k = Math.min(dt / 0.12, this.hop); this.hop -= k; this.v = add(this.v, this.hopV, k); }
      let aN = 0;
      const was = this.contact;
      if (gap <= 0.0) {
        if (vn < 0) {
          if (!was && -vn > (inp.crouch || this.rev ? 6.2 : 4.8) && standing) return this.finish('wipeout', `落水的法向速度 ${(-vn).toFixed(1)} m/s，雙腿吸收不了這次衝擊。`);
          const sp = len(this.v), vt = add(this.v, n, -vn), vl = len(vt);
          aN = -vn / dt;
          this.v = -vn < 0.12 * sp ? mul(vt, sp / vl) : vt;   // 無摩擦約束只改變方向，不改變動能
        }
        this.p = add(this.p, n, -gap);
        this.contact = true;
      } else if (gap > 0.07) this.contact = false;

      this.n = this.contact ? n : norm(add(this.n, n, dt * 2));
      this.f = norm(add(this.f, this.n, -dot(this.f, this.n)));
      const r = cross(this.f, this.n);
      this.N += (this.m * Math.min(aN, 80) - this.N) * Math.min(1, dt * 22);
      const N = Math.max(0, this.N);

      // 水流相對速度
      // 正在拋出的浪唇，水粒子比浪還快（這正是碎波的定義），會把板子往岸邊推；其他地方水往浪背流
      const lipK = smooth(2.5, 0, this.p[2]) * smooth(0.5, 0.1, Math.abs(this.u * w.kf)) * (1 - w.white(this.p[2]));
      const flow = add(mul(Tu, lerp(-w.q(S[1]), w.vj * Math.max(0.2, Tu[0]), lipK)), Ts, -vp);
      const rel = add(this.v, flow, -1), wf = dot(rel, this.f), wl = dot(rel, r), V = Math.hypot(wf, wl);
      this.Vr = V; const beta = Math.atan2(wl, Math.abs(wf) + 0.3); this.slip = beta;

      // 壓邊
      let cmd = inp.lean;
      if (standing && this.assist && !inp.lean) {
        if (this.ut === null) this.ut = clamp(this.u, 0.55 / w.kf, 1.7 / w.kf);
        cmd = this.hold(this.ut, Tu);
      } else {
        this.ut = null;
        // 趴板時的輔助：自動轉向 aimA
        if (this.state === 'prone' && this.assist && !inp.lean) cmd = clamp((Math.atan2(this.f[0], this.f[2]) - this.aimA) * 1.4, -1, 1);
      }
      this.crT = inp.crouch ? 0 : this.crT + dt;
      const ok = standing && this.contact && !this.rev, wh = ok ? Math.max(inp.whip || 0, inp.quick || 0) : 0; this.whip = ok ? inp.whip || 0 : 0;   // 正在浪頂甩尾：重心壓後腳，板頭離水，只剩板尾吃水，換邊和轉向都快得多
      const ag = standing ? lerp(1, AGILE[this.bid] || 1, clamp(inp.agile || 0, 0, 1)) : 1, roll = 4.5 * ag * clamp(3 / b.R, 0.6, 1.25) * (1 + 1.2 * wh);   // 板子越寬越長，換邊越慢
      this.lean += clamp(cmd * 0.95 - this.lean, -roll * dt, roll * dt);
      const wt = standing ? inp.weight : 0;
      // 走板：重心前移量 fp（0 板尾，1 板頭）
      const H = this.u * w.kf;
      if (standing && inp.step && inp.step !== this.stepIn) {
        const i = clamp(this.step_ + inp.step, 0, b.steps.length - 1); if (i !== this.step_) { this.step_ = i; this.stepsWalked++; }
      }
      this.stepIn = inp.step;
      this.fp += clamp(b.steps[this.step_] - this.fp, -0.55 * dt, 0.55 * dt);
      // 板頭力矩平衡：72 kg 站在前方 x 公尺 vs 滑行升力中心前移 + 碎浪壓住板尾
      // 溢波的浪唇貼著浪面滾下來，蓋住板尾；捲波的浪唇會拋到前面，壓不到板尾
      this.cover = smooth(7.5, 3, this.p[2]) * smooth(2.1, 1.5, H) * (1 - 0.7 * smooth(0.35, 0.9, w.hollow));
      const need = 72 * G * this.fp * b.L * 0.45, hold = 470 * Math.min(1.25, (this.Vr / 6.5) ** 2) * (1 + 1.15 * this.cover);
      this.noseLoad = need > 1 ? need / Math.max(hold, 1) : 0;
      const dip = standing ? 26 * Math.max(0, this.noseLoad - 1) : 0;
      this.tau += ((standing ? 7 - wt * (wt > 0 ? (PUMP[this.bid] || PUMP.mid).trim : 4.5) * (1 - this.fp) - 3 * this.fp - dip + 14 * (inp.stall || 0) * (1 - this.fp) : 7) - this.tau) * Math.min(1, dt * (dip ? 2.5 : 7));
      this.hand += ((standing && inp.hand && H < 1.6 && this.contact ? 1 : 0) - this.hand) * Math.min(1, dt * 8);

      this.foamStep(dt, inp); const foam = this.inFoam;
      const acc3 = [0, -G, 0]; this.F.grav = [0, -G * this.m, 0];
      if (this.contact) {
        const R = b.R * (1 + 0.45 * wt) * (1 + 1.6 * this.fp);
        let om = V * Math.sin(this.lean) / R * smooth(1, 4, V) + this.lean * (standing ? 0.5 * clamp(3 / b.R, 0.6, 1.25) : 1.0);
        const gMax = lerp(this.assist ? 1.9 : 2.8, 2.6, +inp.deep || 0) * G / Math.max(V, 2.5);     // 腿力決定能撐多急的彎
        { const k = lerp(ag, 1, wh), cap = Math.min(3.6 + 2 * wh, gMax * k * (1 + 0.9 * wh)); om = clamp(om * k * (1 + 1.1 * wh), -cap, cap); }
        if (standing && this.fp > 0.03) { const top = lerp(1.25, 0.4, smooth(0.1, 0.6, this.fp)); if (this.fp > 0.2 && Math.abs(om) > top + 0.25 && (inp.agile || 0) > 0.6) { if ((this.stuck = (this.stuck || 0) + dt) > 0.35) { this.tip('站太前面轉不動，先按 Q 退回板尾', 'foot'); this.stuck = -3; } } else if (this.stuck > 0) this.stuck = 0; om = clamp(om, -top, top); }   // 站到板頭：壓不到板尾和板鰭，只剩板邊能微調方向
        if (Math.abs(beta) > 0.3) om += clamp((beta - Math.sign(beta) * 0.3) * V * 0.8, -4, 4); // 風標效應：失速後板頭轉回流向
        if (this.rev) om = this.revert(dt, Math.atan2(wl, wf)); else if (wf < -1.5) om += (this.spin < 0 ? -1 : 1) * 5;     // 倒著落水時板子會被水流轉正
        if (foam) om += foam * (inp.crouch ? 0.5 : 1) * (0.9 * Math.sin(this.t * 11 + this.seed) + 0.6 * Math.sin(this.t * 17.3));   // 亂流把板子推得左右晃
        this.landT += dt; this.om += (om - this.om) * Math.min(1, dt * (this.rev ? 12 : lerp(3, 9 * ag + 7 * wh, smooth(0, 0.2, this.landT))));   // 剛落地：板子先吃進水裡，再接回浪面上的轉速

        const pl = planing(Math.max(N, 1), V, this.tau, b.W, b.L, b.vol); this.lam = pl.lam; this.deficit = pl.deficit;
        const D = pl.D + (standing ? 0.5 * 1.2 * 0.55 * V * V : 0) + this.hand * 0.5 * RHO * V * V * 0.005 + (this.rev ? 2.2 * V * V : 0); // 拖手：前臂約 50 cm²
        // 板鰭 + 吃水的板邊：攻角 β 產生側向升力，約 18° 失速
        const area = b.fin + 0.045 * Math.abs(Math.sin(this.lean)) * Math.min(1, N / 700) + (standing ? 0.008 : 0.02), grip = this.rev ? lerp(1, 0.12, smooth(0.1, 0.9, this.rev.left)) : 1 - 0.4 * foam;   // 白浪裡都是氣泡，板鰭抓不住
        const ab = Math.abs(beta), st0 = 0.32;
        const cl = ab < st0 ? 3.4 * ab : lerp(3.4 * st0, 0.65, smooth(st0, 0.75, ab));
        const Ff = -Math.sign(beta) * 0.5 * RHO * V * V * area * cl * grip;
        const dragDir = mul(this.f, -Math.sign(wf || 1));
        this.F.drag = mul(dragDir, D); this.F.fin = mul(r, Ff); this.F.lift = mul(n, N);
        for (let i = 0; i < 3; i++) acc3[i] += (this.F.drag[i] + this.F.fin[i]) / this.m;

        // 白浪像一堵往岸邊跑的水牆：把人帶到接近浪速，並拖慢沿浪壁的速度；重心往前就能借這股推力往浪肩衝
        if (foam) {
          const go = standing ? clamp(inp.weight, 0, 1) ** 2 : 0, wz = this.v[2] + vp;
          const hit = clamp(this.foamF / 1000, 0.6, 2.5); acc3[0] += foam * 1.2 * hit * clamp(-this.v[0], -1, 3); acc3[2] -= foam * 0.35 * (1 - go) * wz;
          for (let i = 0; i < 3; i++) acc3[i] += this.f[i] * foam * go * 3.5 * clamp(1.9 - wz / w.Vp, 0, 1);
        }

        if (this.state === 'prone') {
          const on = inp.paddle ? 1 : 0; this.paddle += dt * on * 6.2;
          const F = on * 125 * (0.7 + 0.3 * Math.sin(this.paddle * 2)) * clamp(1.5 - V / 5, 0, 1);
          for (let i = 0; i < 3; i++) acc3[i] += this.f[i] * F / this.m;
        }
        if (standing) this.pump(dt, inp.updn || 0, H, V, Tu, acc3);
        // Pumping：重心朝曲率中心移動，v(R−h) 守恆 → dv/v = κ dh
        if (standing) {
          const lat = Ff / this.m, kap = clamp(Math.hypot(N / this.m, lat) - G * 0.8, 0, 25) / Math.max(V * V, 9);
          const gain = clamp(-this.hd * kap, -1.2, 1.2);
          this.v = add(this.v, add(rel, n, -dot(rel, n)), gain * dt);
        }
        const cf = add(this.F.lift, this.F.fin), cl2 = len(cf);
        const tgt = cl2 > 60 ? norm(add(norm(cf), n, 0.35)) : n;
        this.up = norm(add(this.up, add(tgt, this.up, -1), Math.min(1, dt * 7)));
        this.g = cl2 / (this.m * G);
      } else {
        this.om += ((this.rev ? this.rev.om : clamp(inp.lean, -1, 1) * 6.4) - this.om) * Math.min(1, dt * (this.rev ? 9 : 6)); this.spin += this.om * dt; this.landT = 0;
        this.g += (0 - this.g) * Math.min(1, dt * 20); this.F.drag = this.F.fin = this.F.lift = [0, 0, 0];
      }
      this.f = norm(add(this.f, r, this.om * dt));
      this.v = add(this.v, acc3, dt); this.p = add(this.p, this.v, dt);
      const wv = this.worldV; this.world = add(this.world, wv, dt);

      // ---- 狀態與失敗條件 ----
      const s = this.p[2], sp = Math.hypot(wv[0], wv[2]);
      if (this.state === 'prone') {
        if (inp.pop) { this.state = 'popup'; this.popT = 0; }
        if (inp.paddle) this.swam += dt; if (this.readyT > 0 || this.ready) this.readyT += dt;
        if (this.u < -1.5) return this.finish('missed', this.swam < 0.5 ? '你沒有划水，浪從底下過去了。看到浪來就按住 Space。' : this.early ? '太早放開 Space，板子還沒跟上浪。按住直到按鈕變紅再放開。' : `浪速 ${(w.c * 3.6).toFixed(0)} km/h，你只有 ${(sp * 3.6).toFixed(0)} km/h，浪從底下過去了。早一點開始划水。`);
        if (this.readyT > 3.2 && !inp.pop) return this.finish('missed', '起乘太晚，一路趴到浪底，錯過站起來的時機。按鈕一變紅就放開 Space。');
        if (this.foam >= 1) return this.finish('wipeout', '還沒站起來就被白浪捲走。起乘位置要離崩潰點遠一點。');
      } else if (this.state === 'popup') { this.popT += dt / 0.55; if (this.popT >= 1) { this.state = 'stand'; this.ut = null; } }

      if (this.state === 'stand') {
        st.time += dt; st.dist += sp * dt; st.vmax = Math.max(st.vmax, sp);
        if (this.t > 1) st.gmax = Math.max(st.gmax, this.g);
        this.recognise(dt, inp, V, H);
        if (this.u < -3.5 && this.contact) return this.finish('exit', this.swept ? '白浪從你身邊過去了，留在浪的後面。' : '從浪肩翻出浪背，乾淨地結束這道浪。');
        if (sp < 1.6 || (this.deficit > 0.55 && this.u > 2.6 / w.kf)) this.sink += dt; else this.sink = Math.max(0, this.sink - dt);
        if (this.sink > 1.6) return this.finish('exit', '離開浪壁後失去動力，速度掉到撐不起滑行，板子沉了下來。');
        this.far = s > 30 ? (this.far || 0) + dt : 0; if (this.far > 2.5) return this.finish('exit', '跑到浪肩太外面，浪在這裡還沒立起來，沒有力量推你了。離崩潰點 5–15 m 才是有力的地方，按 → 減速等浪追上來。');
        if (this.t > 49) return this.finish('exit', '浪進入深水區消退，你把整道浪滑完了。');
      }
      // 捲波的浪唇是正在自由落體的薄水片，站上去會跟著掉下來
      this.falls = standing && this.contact && w.hollow > 0.5 && s < -0.8 && s > w.sFoam && Math.abs(H) < 0.35 ? (this.falls || 0) + dt : 0;
      if (this.falls > (FOAM[this.level] || FOAM.normal).falls) return this.finish('wipeout', '踩在拋出的浪唇上，跟著一起掉下來 (over the falls)。Floater 要選浪唇滾落的溢波。');
      // 浪唇與管內
      this.inTube = this.struck = false;
      if (s < 0 && !this.swept && this.state !== 'fallen' && w.hollow > 0.25 && this.deep < 0.35) {
        const tall = this.state === 'prone' ? 0.4 : 1.55 - this.h * 1.9;
        const head = add(this.p, this.up, tall), C = w.at(0, s), age = (head[0] - C[0]) / w.vj;
        if (age > 0 && age < w.lipAge(s)) {
          // 浪唇有厚度：越靠近浪頂越厚，管頂的高度要算下緣（和畫面的浪唇網格同一個公式）
          const A = w.lipAge(s), y = w.lip(age, s)[1] - (C[1] - w.at(0.35 / w.kf, s)[1]) * (1 - age / A) ** 1.3 - 0.05;
          if (this.p[1] < y) {
            // 浪唇擦到頭還來得及蹲低；滾落的浪唇比較輕，算在白浪緩衝裡 (foamStep)
            if (head[1] > y + 0.06) { this.struck = true; if (w.hollow >= 0.5 && (this.hit += dt) > (FOAM[this.level] || FOAM.normal).lip) return this.finish('wipeout', '被浪唇砸中頭部。進管前蹲低，並貼近浪壁。'); }
            else this.inTube = true;
          }
        } else if (age <= 0 && this.p[1] < C[1] && w.lipAge(s) > 0.3) this.inTube = true;
      }
      if (!this.struck) this.hit = Math.max(0, this.hit - dt * 0.3);
      if (this.inTube && standing) { st.tube += dt; st.tubeNow += dt; }
      else if (st.tubeNow > 0) { if (st.tubeNow > 0.4) this.claim('barrel', clamp(st.tubeNow / 4, 0, 1), `${st.tubeNow.toFixed(1)} 秒`); else if (st.tubeNow > 0.15) this.tip('Barrel 差一點，按住 Space 在管內待久一點', 'barrel'); st.tubeNow = 0; }
      if (this.state === 'stand' || this.state === 'popup') {
        if (this.foam >= 1) return this.finish('wipeout', `被白浪沖倒：衝擊力約 ${Math.round(this.foamMax / 10) * 10} N，是體重的 ${(this.foamMax / 706).toFixed(1)} 倍，${this.foamMax > 2200 ? '這種力道撐不住，要在白花碰到你之前就按 ← 衝出去。' : '一碰到就按住 ← 往浪肩衝，按住 Space 蹲低可以撐久一點。'}`);
        if (this.contact) {
          const half = b.L * 0.5, nose = add(add(this.p, this.f, half), this.n, half * Math.tan(this.tau * Math.PI / 180) + b.rocker);
          const nu = w.project(nose, this.u), F = w.frame(nu, nose[2]), depth = -dot(add(nose, F.S, -1), F.n);
          this.nose = depth;
          this.pearl = depth > 0.12 && V > 3 ? this.pearl + dt : 0;
          if (this.pearl > 0.14) return this.finish('wipeout', this.noseLoad > 1 ? `板頭插水：你站得太前面，板尾沒有足夠的水壓住（離崩潰點 ${Math.max(0, s).toFixed(0)} m）。退到 pocket 再往前走，或按 Q 後退。` : `板頭插水 (pearling)：板頭吃進水面 ${(depth * 100).toFixed(0)} cm。下浪時重心往後，並斜切浪壁。`);
          this.over = this.g > (inp.crouch ? 4.6 : 3.9) ? this.over + dt : 0;
          if (this.over > 0.09) return this.finish('wipeout', `承受 ${this.g.toFixed(1)} G，超過腿部能撐住的負荷。`);
          this.rail = Math.abs(beta) > 1.1 && V > 3.5 && !this.rev ? this.rail + dt : 0;
          if (this.rail > 0.3) return this.finish('wipeout', '板身橫對水流，板邊咬水 (catching a rail)。');
        }
      }
    }
    // 記一個動作：q 是 0–1 的品質；重複同一招會遞減，鼓勵變化
    award(id, q, note) {
      const n = this.moves[id] = (this.moves[id] || 0) + 1; q = clamp(q, 0, 1); const grade = q >= 0.75 ? 2 : q >= 0.45 ? 1 : 0;
      this.pts += MOVES[id].pts * (0.4 + 1.4 * q) / (1 + 0.45 * (n - 1)); if (id !== 'trim' || n === 1) this.events.push(MOVES[id].name + (grade ? `　${GRADES[grade]}` : '') + (note ? `　${note}` : ''));
      this.log.push({ id, t: this.stats.time, q, grade, note: note || '' });
    }
    // 動作做完先不給分，0.4 秒後還站穩在浪壁上才算（見 settle）。at = 動作真正結束的時間
    claim(id, q, note, at = this.t) { if (!this.swept) this.pend.push({ id, q, note, at }); }
    settle(H) {
      while (this.pend.length && this.t - this.pend[0].at >= 0.4) {
        const P = this.pend[0]; if (!this.contact && this.t - P.at < 1) return;                      // 還在空中：等落地
        this.pend.shift(); const flat = H > 2.6 && P.id !== 'bottom' || this.swept;
        if (H < (P.id === 'air' || P.id === 'reverse' ? -0.5 : -0.35) || flat || this.deficit > 0.5) this.tip(`${MOVES[P.id].name} 沒回到浪壁，不算`, P.id); else this.award(P.id, P.q, P.note);
      }
    }
    // 差一點的提示：全部至少隔 6 秒，同一招至少隔 15 秒；這塊板的手冊沒有的動作不提示
    tip(text, id) {
      if (id !== 'foot' && !this.b.moves.includes(id) || this.t - (this.tipAt._ ?? -99) < 6 || this.t - (this.tipAt[id] ?? -99) < 15) return;
      this.tipAt._ = this.tipAt[id] = this.t; this.tips.push(text);
    }
    // 板頭在浪面上的角度（度）：0 沿浪壁、正 = 朝浪底、超過 90 = 指回白浪
    heading() { return Math.atan2(dot(this.f, this.w.frame(this.u, this.p[2]).Tu), this.f[2]) * 57.3; }
    // 一個轉彎弧線結束：依「起點、終點、轉了幾度、多快、離浪唇和崩潰點多遠」決定是什麼動作
    arc(T) {
      const deg = T.a * 57.3, end = T.a1, r = (v, a, b) => clamp((v - a) / (b - a), 0, 1), rate = T.a / T.t, note = `${deg.toFixed(0)}°　${T.g.toFixed(1)} G`, w = this.w;
      const spd = r(T.v, 6, 12), pow = r(T.g, 1.2, 2.3), say = (id, q) => this.claim(id, q, note, T.at), has = id => this.b.moves.includes(id);
      if (deg < 36) return; if (deg >= 45) this.stats.turns++;
      const cut = this.t - this.lastCut < 3.5, W = this.win && this.win.phase === 'live' ? this.win : null;
      // 連著上下切的小弧線是在 pump：同一串裡每種動作只算第一次，除非這次明顯更大；進入事件重新計算
      const F = this.flow; if (T.t0 - F.at > 1.2 || F.win !== W) Object.assign(F, { win: W, best: {}, n: 0 }); F.at = T.at;
      const fresh = (id, keep = 8) => { const b = F.best[id]; if (b && deg < b.deg + 12 && this.t - b.t < keep) { if (++F.n === 5 && !this.tipAt.pump) { this.tipAt.pump = 1; this.tip('上下小轉只會加速，按 ↓ + → 轉大一點才算動作', has('snap') ? 'snap' : 'cutback'); } return false; } F.best[id] = { deg, t: this.t }; return true; };
      const B0 = BAR[this.bid] || BAR.mid, sm = smooth(1.9, 1.3, w.H), bar = { ...B0, deg: B0.deg - 5 * sm }, drive = T.low - T.hi >= B0.rise * (1 - 0.1 * sm),   // 小浪速度慢，放寬一點
         weak = () => this.tip('先滑到浪底再一路衝上來，才算 top turn', 'top');
      const LA = this.lastArc ||= {}, quick = T.at - (LA[T.dir] ?? -9) < 2.45; LA[T.dir] = T.at;   // 同方向的彎不到 2.4 秒又來一次 = 上下來回切
      if (T.dir > 0) {                                // 往浪頂轉
        if (cut && deg > 65) {
          this.lastCut = -9; if (T.near < 5.5) return say('roundhouse', 0.35 * r(deg, 65, 115) + 0.35 * r(T.near, 5.5, 0) + 0.15 * spd + 0.15 * pow);
          if (T.near < 9 && this.w.hollow <= 0.9) this.tip(`Roundhouse 差 ${Math.ceil(T.near - 5.5)} m，再靠近白浪才按 ↑`, 'roundhouse');
        }
        if (T.lo > 1.35 && T.a0 > 45) { if (deg >= bar.bot && (deg > 75 && !quick || fresh('bottom'))) say('bottom', 0.3 * r(T.lo, 1.35, 2.3) + 0.35 * r(T.v, 7, 13) + 0.35 * pow); return; }
        if (cut) return;                              // 回切後轉回浪壁，是 cutback 的收尾
      } else {                                        // 往浪底轉
        // Drop knee：長板、站在板尾、後膝蹲下把體重壓在板尾（姿勢，不是按鍵）
        if (this.b.L > 2.5 && T.back > T.t * 0.5 && this.fp < 0.1 && end > 85 && deg > 50) { this.lastCut = this.t; return say('dropknee', 0.4 * r(deg, 50, 75) + 0.3 * spd + 0.3 * pow); }
        // 浪頂甩尾：只按下是 top turn，再加按右、板頭甩過正下方是 snap；一路轉到指回白浪 120° 以上才算 cutback。節奏太密（不到 2.4 秒一次）只算第一次
        if ((T.wh > 0.1 || T.dn > 0.15 && drive && end < 84) && T.hi < 1.05 && end < 120 && deg > 36) {
          if (!drive || deg < bar.deg) return drive ? undefined : weak();                  // 沒有從下面衝上來，或只是輕輕轉下去：不算
          const id = has('snap') && end > 84 && deg > 60 ? 'snap' : 'top'; const again = T.at - (this.lastTop ?? -9) < 2.45; this.lastTop = T.at; if (!fresh(id, again ? 8 : 0)) return;
          return id === 'snap' ? say('snap', 0.3 * r(deg, 60, 105) + 0.25 * r(T.hi, 0.8, 0.35) + 0.25 * r(rate, 1.6, 3) + 0.2 * r(T.near, 13, 3)) : say('top', 0.4 * r(deg, 36, 85) + 0.25 * r(T.hi, 1, 0.45) + 0.2 * r(T.v, 5, 11) + 0.15 * pow);
        }
        // Snap：沿浪壁或往上衝時起轉，彎頂在浪唇下，半徑小、轉得快，轉完還在浪壁中上段。Cutback 則是一路切到浪底
        if (has('snap') && T.hi < 0.8 && T.lo < 1.5 && rate > 1.6 && T.a0 < 22 && T.near < 16) {
          if (deg > 70) return say('snap', 0.3 * r(deg, 70, 105) + 0.25 * r(T.hi, 0.8, 0.35) + 0.25 * r(rate, 1.6, 2.2) + 0.2 * r(T.near, 13, 3));
          if (false) return this.tip(`Snap 差 ${Math.ceil(70 - deg)}°，按住 ↓ + → 久一點`, 'snap');
        }
        // Cutback：在浪肩，板頭真的轉回白浪方向
        if (T.s > 7 && end > 95 && deg > 55) { this.lastCut = this.t; return say('cutback', 0.4 * r(deg, 55, 90) + 0.25 * r(T.v, 6, 11) + 0.2 * r(T.g, 1.2, 2.1) + 0.15 * r(T.near, 14, 7)); }
        // Top turn：從浪壁上緣轉下來。單純往下滑也會轉 40–60°，差別在 top turn 時重心壓在板尾，或板頭轉過了正下方
        const tail = T.tail > T.t * 0.4, big = deg > 70 ? T.v > 5.5 : deg > 50 && T.v > Math.min(8, 1.25 * w.c) && T.g > Math.min(1.8, 0.28 * w.c);
        if (T.hi < (tail ? 1.05 : 0.95) && T.a0 < 35 && (end > 71 && deg > 42 || tail && deg > 36) && !(has('carve') && big && (T.hi > 0.78 || deg > 75 && T.g > 1.6))) return !drive || deg < bar.deg ? undefined : say('top', 0.4 * r(deg, 36, 85) + 0.25 * r(T.hi, 1, 0.45) + 0.2 * r(T.v, 5, 11) + 0.15 * pow);
        if (T.s > 7 && end > 74) this.tip(`Cutback 差 ${Math.max(5, Math.ceil(95 - end))}°，按住 ↓ + → 再久一點`, 'cutback');
      }
      // Carve：大弧線；50–70° 的要夠快、夠有力才算
      if (this.flips > 2 && !quick && deg < 95) return;   // 正在 pump 的第一下
      if (deg > 70 ? T.v > 5.5 && (!quick || fresh('carve')) : has('carve') && (T.dir < 0 || T.lo > 1.32 || B0.deg < 54) && deg > 50 && T.v > Math.min(8, 1.25 * w.c) && T.g > Math.min(1.8, 0.28 * w.c) && fresh('carve')) say('carve', 0.4 * r(deg, 50, 90) + 0.3 * spd + 0.3 * pow);
    }
    // 從實際軌跡辨識動作：不看按了什麼鍵，只看板子在浪面的哪裡、怎麼動
    recognise(dt, inp, V, H) {
      const st = this.stats, s = this.p[2], T = this.turn, w = this.w, M = this.tm, r = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
      if (this.t - this.lastCut < 1 && Math.abs(this.heading()) > 90) this.lastCut = this.t;   // 板頭還指著白浪：仍在回切途中
      if (this.pend.length) this.settle(H);
      if (this.t - this.lowAt >= 0.1) { this.lowAt = this.t; this.lows.push(H); if (this.lows.length > 25) this.lows.shift(); }
      if (!this.contact) { this.airT += dt; return; }
      if (this.airT > 0.28) {
        const done = H >= -0.35, A = this.air_ || {}, deg = Math.abs(this.spin) * 57.3, hang = r(this.airT, 0.28, 1.05); T.dir = 0; T.a = 0;
        if (!done) this.tip('落在浪背不算，起跳時板頭多朝浪肩', 'air');   // 落在浪背不算完成
        else { st.airs++; st.air += this.airT; if (deg > 150) this.claim('reverse', 0.5 * hang + 0.5 * r(deg, 150, 300), `空中轉 ${deg.toFixed(0)}°`); else { this.claim('air', hang, `滯空 ${this.airT.toFixed(1)} 秒`); if (A.slow) this.tip('速度不夠，飛不高。先衝到浪底，再往上衝', 'air'); else if (A.low) this.tip('來不及轉。放開 Space 的同時就按住 ←', 'reverse'); else if (deg > 90) this.tip(`Air reverse 差 ${Math.ceil(150 - deg)}°，空中按住 ← 或 →`, 'reverse'); } }
      }
      this.airT = 0; if (Math.abs(this.spin) > 0) this.spin *= 1 - Math.min(1, dt * 2);
      // 弧線：同方向的轉動累積起來。中間慢下來不到 0.18 秒仍算同一個弧線；反方向開始轉就立刻結束
      const dir = Math.abs(this.om) > 0.6 ? Math.sign(this.om) : 0;
      if (T.dir && dir !== T.dir) { if (!T.at) { T.at = this.t; T.a1 = this.heading(); } if (dir || this.t - T.at > 0.18) { this.arc(T); T.dir = 0; } }
      if (dir) {
        if (!T.dir) Object.assign(T, { a: 0, dir, t: 1e-3, t0: this.t, a0: this.heading(), h0: H, g: 0, v: 0, hi: 9, lo: -9, back: 0, tail: 0, wh: 0, dn: 0, low: Math.max(H, ...this.lows), s: -99, near: 99 });
        T.at = 0; T.a += Math.abs(this.om) * dt; T.t += dt; T.g = Math.max(T.g, this.g); T.v = Math.max(T.v, V); T.hi = Math.min(T.hi, H); T.lo = Math.max(T.lo, H); T.s = Math.max(T.s, s); T.near = Math.min(T.near, s);
        if (inp.weight < -0.12 && !inp.hand) T.tail += dt; if (this.whip) T.wh += dt; if (inp.updn < -0.3) T.dn += dt;
        T.back += (inp.weight < -0.7 || inp.weight < -0.3 && this.h > 0.15) * dt;
      }
      // 持續型動作
      const calm = Math.abs(this.om) < 0.6 && V > 5 && this.fp < 0.5;
      M.trim = calm && !this.swept && H > 0.3 && H < 1.3 && !this.inTube ? M.trim + dt : 0; if (M.trim > 2.5) { this.award('trim', 0.7 * r(V, 5, 11) + 0.3 * r(s, 14, 4)); M.trim = -4; }
      if (this.fp > 0.8 && this.noseLoad < 1.05) { if (!this.swept) { M.nose += dt; if (this.fp > 0.97) M.ten = (M.ten || 0) + dt; } }
      else {
        const ten = (M.ten || 0) > 0.7, n = ten ? M.ten : M.nose;
        if (M.nose > 0.8) this.claim(ten ? 'hang10' : 'hang5', r(n, 0.4, 3), `${n.toFixed(1)} 秒`); else if (M.nose > 0.3) this.tip('Hang five 要在板頭停滿 0.8 秒', 'hang5');
        M.nose = 0; M.ten = 0;
      }
      if (this.stepsWalked >= 2 && this.fp > 0.5 && !M.walk) { M.walk = 1; this.claim('cross', 0.6 * r(V, 4, 9) + 0.4 * r(this.noseLoad, 1, 0.5)); } if (this.fp < 0.05 && this.step_ === 0) { M.walk = 0; this.stepsWalked = 0; }
      if (H < 0.38 && H > -0.9 && s < 2.5 && s > w.sFoam) M.float += dt;
      else { if (M.float > 0.45 && H > 0) this.claim('floater', r(M.float, 0.3, 1.5), `${M.float.toFixed(1)} 秒`); else if (M.float > 0.25 && H > 0) this.tip('Floater 太短，在浪頂多滑一下再按 ↓', 'floater'); M.float = 0; }
    }
    // 照現在的拋物線（起跳時再加上速度 kick），還要多久落回水面（秒）；land = 落點的浪面高度
    fallIn(kick) {
      let u = this.u, p = this.p, v = kick ? add(this.v, kick) : this.v; const h = 0.04;
      for (let t = h; t < 1.6; t += h) { v = [v[0], v[1] - G * h, v[2]]; p = add(p, v, h); u = this.w.project(p, u); const F = this.w.frame(u, p[2]); if (dot(add(p, F.S, -1), F.n) <= 0 && (!kick || t > 0.2)) { this.land = u * this.w.kf; return t; } }
      this.land = 9;
      return 1.6;
    }
    // Air reverse 的後半：板尾先落水，板鰭滑開，板子順著慣性再轉半圈，直到板頭回到前進方向。psi = 板頭和水流方向的夾角；回傳轉速
    revert(dt, psi) {
      const R = this.rev, left = ((-R.dir * -psi) % 6.2832 + 6.2832) % 6.2832; if (!R.slide) { R.slide = true; R.t = 0; }
      R.t += dt; const done = left < 0.15 || R.left < 1 && left > 5 || R.t > 1.3; R.left = left; if (done) { this.rev = null; this.landT = 0; this.goH = this.drift = null; return 0; }
      return R.dir * Math.min(5.4, Math.sqrt(2 * 9 * left));
    }
    // 目前的浪面適合哪些動作？回傳符合條件的動作，以及差一點的原因
    advice() {
      if (this.state !== 'stand') return [];
      const s = this.p[2], H = this.u * this.w.kf, V = this.Vr, hl = this.w.hollow, out = [];
      for (const id of this.b.moves) {
        const m = MOVES[id], z = m.zone; let miss = '';
        if (hl < m.hollow[0]) miss = '這道浪不夠陡'; else if (hl > m.hollow[1] + 0.1) miss = '這道浪太掏空';
        else if (s < z[0] - 0.5) miss = '太靠近崩潰點'; else if (s > z[1]) miss = `要離崩潰點 ${z[1]} m 內`;
        else if (H < z[2] - 0.05) miss = '位置太高'; else if (H > z[3]) miss = '位置太低';
        else if (id === 'roundhouse' && this.t - this.lastCut > 3.5) miss = '要先做 cutback';
        else if ((id === 'air' || id === 'reverse') && V < 8.4) miss = '速度不夠'; else if (V < 4.5) miss = '速度不夠';
        else if (id === 'hang10' && this.cover < 0.8) miss = '板尾還沒被碎浪壓住';
        else if (id === 'dropknee' && this.fp > 0.1) miss = '先按 Q 退到板尾';
        out.push({ id, ok: !miss, miss });
      }
      return out;
    }
    /* 走板提示：現在能不能再往前一步？只讀物理狀態，不影響結果（狀態存在 _wk，只有提示自己用）。
     * 用和 noseLoad 同一條公式，看「走到那一格時」壓不壓得住：位置和速度照現在的趨勢外推約 0.5–0.8 秒，取現在與之後較差的一個。
     * fwd = 下一步站得住；back = 現在這一步快撐不住；hold = 停在這裡。cue 為 null 時不用看（沒站穩、短板）。
     * room：0 = 板頭快插水，1 = 很穩；why：最該改善的一件事 far 離白浪太遠／slow 速度不夠／low 太低／hollow 浪唇拋太遠，壓不到板尾／near 白浪太近／end 已經在最前面 */
    loadAt(fp, s, H, V) {
      const cover = smooth(7.5, 3, s) * smooth(2.1, 1.5, H) * (1 - 0.7 * smooth(0.35, 0.9, this.w.hollow));
      return 72 * G * fp * this.b.L * 0.45 / Math.max(1, 470 * Math.min(1.25, (V / 6.5) ** 2) * (1 + 1.15 * cover));
    }
    get walkCue() {
      const st = this.b.steps, k = this._wk ||= { t: -9, cue: null, room: 1, why: '', since: -9, bad: -9 }, H = this.u * this.w.kf, s = this.p[2], V = this.Vr;
      if (st.length < 2 || this.state !== 'stand' || this.end) { k.t = -9; k.cue = null; return k; }
      const dt = this.t - k.t; if (dt < 1e-6) return k;
      if (dt > 0.3) Object.assign(k, { V, H, dV: 0, dH: 0, cue: null });
      else { const a = Math.min(1, dt / 0.2); k.dV += ((V - k.V) / dt - k.dV) * a; k.dH += ((H - k.H) / dt - k.dH) * a; k.V = V; k.H = H; }
      k.t = this.t;
      const vs = this.v[2], at = (fp, T) => { let m = 0; for (const q of [0, T / 2, T]) m = Math.max(m, this.loadAt(fp, s + clamp(vs * q, -4, 4), H + clamp(k.dH * q, -0.5, 0.5), Math.max(1, V + clamp(k.dV * q, -2, 1)))); return m; };
      const i = this.step_, now = Math.max(this.fp, st[i]), top = i === st.length - 1, moving = st[i] - this.fp > 0.12;
      const here = at(now, 0.6), next = top ? 9 : at(st[i + 1], (st[i + 1] - this.fp) / 0.55 + 0.35), was = k.cue;
      let c = 'hold';
      if ((i > 0 || this.fp > 0.05) && here > (was === 'back' ? 0.92 : 1)) c = 'back';
      else if (!top && !moving && this.contact && next < (was === 'fwd' ? 0.98 : 0.93) && s + vs * 0.6 > 1.2) c = 'fwd';
      // 往前是邀請，要穩一下才給；後退是警告，立刻給
      if (c === 'fwd' && was !== 'fwd') { if (k.ok == null) k.ok = this.t; if (this.t - k.ok < (this.t - k.bad < 2 ? 1 : 0.2)) c = was === 'back' ? 'back' : 'hold'; } else k.ok = null;
      if (c === 'back') k.bad = this.t; if (c !== was) k.since = this.t;
      k.cue = c; k.room = clamp((1 - here) / 0.5, 0, 1);
      if (c === 'fwd') k.why = ''; else if (c === 'hold' && top) k.why = 'end'; else if (c === 'hold' && next < 0.98) k.why = s < 3 ? 'near' : ''; else {
        const f = c === 'back' ? now : st[i + 1], L0 = this.loadAt(f, s, H, V), g = { far: L0 - this.loadAt(f, 3, H, V), slow: L0 - this.loadAt(f, s, H, Math.max(V, 7.3)), low: L0 - this.loadAt(f, s, Math.min(H, 1.4), V) };
        const b = Object.keys(g).reduce((x, y) => g[y] > g[x] ? y : x); k.why = g[b] > 0.06 ? b : this.w.hollow > 0.45 ? 'hollow' : 'slow';
      }
      return k;
    }
    /* Air 的逐步提示，只讀狀態、不影響結果（_ac 只有提示自己用）。far 太前面、ready 可以開始、climb 該往上衝、slow 速度不夠、go 現在放開、turn 可以轉、spin 轉動中、ride 落地滑轉 */
    get airCue() {
      const k = this._ac ||= { on: -9, off: -9, at: 0, c: '' }, w = this.w, s = this.p[2], H = this.u * w.kf, V = this.Vr;
      if (!this.b.moves.includes('air') || this.state !== 'stand' || this.end || w.hollow < 0.25 || this.inFoam) return '';
      if (this.rev) return this.rev.slide ? 'ride' : 'spin';
      const big = w.hollow >= 0.5; if (!this.contact) return this.air_ && this.air_.pop && big && !this.air_.low && this.t - this.air_.at < 0.35 ? 'turn' : '';
      const lip = Math.sqrt(Math.max(0, V * V - 2 * G * 1.08 * w.H * clamp(H / 1.6, 0, 1))), slow = lip < (big ? 6.8 : 5.7);   // 衝到浪唇時還剩多快
      if (this.t - this.popAt < 0.6 && this.popH < 1.3) return 'go';
      if (this.load > 0 && s > 0.5 && s < 9 && !this.cTube) {
        k.off = -9;
        if (this.t - this.jump < 0.1) { const up = -dot(this.v, w.frame(this.u, s).Tu); return (H - 0.3) / w.kf < up * 0.4 ? 'go' : 'climb'; }
        return H > 1.25 ? (slow ? 'slow' : 'climb') : 'ready';
      }
      // 邀請：每一步最多提示 6–9 秒，沒照做就安靜 10 秒；做成兩次就不再提
      if (!big || this.stats.time < 6 || this.win || this.pumping || H > 1.7 || (this.moves.reverse || 0) > 1 || this.landT < 4 && this.stats.airs) return '';
      const c = this.cTube ? '' : s > 7 ? s < 17 ? 'far' : '' : s > 2 ? 'ready' : ''; if (this.t - k.on > 0.5 || c !== k.c) { k.c = c; k.at = this.t; } k.on = this.t;
      if (this.t - k.off < 10) return ''; if (this.t - k.at > (c === 'far' ? 9 : 6)) { k.off = this.t; return ''; }
      return c;
    }
    // 估計分數：參考競技衝浪重視的速度、力量、難度與變化，不是官方演算法
    score() { const v = 10 * (1 - Math.exp(-(this.pts + Math.min(this.stats.time, 30) * 0.03) / 8)); return this.end && this.end.kind === 'wipeout' ? v * 0.8 : v; }
  }

  /* Air 和 air reverse 的輔助。玩家負責速度、蹲低、時機和要不要轉；細節由熟練浪人的反射動作補上：
   *   蹬板：蹲低 + ↑ 衝向浪唇，放開 Space 就蹬板尾。在浪唇下放開最高；早放會留到浪唇才蹬、一直不放也會起跳，但都比較矮
   *   旋轉：起跳前或空中按住 ← 或 →，滯空夠久就轉起來，落地時剛好約 180°、板尾朝前，再由 Sim.revert 滑完剩下的半圈 */
  const POP = 1.5, SPIN = 7;   // 蹬板往上多快 (m/s)；空中最快轉速 (rad/s)
  function airPlan(m, x, y, crouch, dt, H, V) {
    const can = m.b.moves.includes('air'), dir = Math.abs(x) > 0.5 ? Math.sign(x) : 0;
    const launch = () => { const k = m.air_.pop * smooth(5.8, 8.2, V); m.hop = 1; m.air_.slow = k < 0.3 && m.air_.pop > 0.5; let best = 9;
      for (let i = 0; i <= 8; i++) { const hv = [k * (0.3 + m.w.vj) * i / 8, k * POP, 0]; m.fallIn(hv); const e = Math.abs(m.land - 0.5); if (e < best) { best = e; m.hopV = hv; } } };   // 浪唇往岸邊拋的力道用多少，看哪一種最接近落在浪壁上段
    m.holdX = dir ? dir * Math.min(0.2, Math.max(0, m.holdX * dir) + dt) : m.contact ? Math.sign(m.holdX) * Math.max(0, Math.abs(m.holdX) - dt) : m.holdX;   // 起跳前一點點放掉也算
    if (m.rev && m.rev.slide) return;
    if (m.contact) {
      m.air_ = null;
      if (crouch) m.load += dt; else { if (m.load > 0.15 && m.t - m.jump < 0.12) { m.popAt = m.t; m.popH = H; } m.load = 0; }
      if (can && m.t - m.popAt < 0.6 && H < 0.45 && m.p[2] > 0) { m.air_ = { pop: 1 - 0.5 * smooth(0.55, 1.2, m.popH), at: m.t }; launch(); m.popAt = -9; m.jump = -9; }
      return;
    }
    if (can && !m.air_ && m.t - m.jump < 0.1) { m.air_ = { pop: 0.6, at: m.t }; launch(); return; }   // 忘了放開
    m.air_ ||= { pop: 0, at: m.t }; const left = m.air_.left = m.fallIn(), R = m.rev;
    if (R) { R.om = R.dir * clamp((R.goal - R.dir * m.spin) / Math.max(0.1, left), 0, SPIN); return; }
    if (!can || Math.abs(m.holdX) < 0.06) return;
    const d = Math.sign(m.holdX), goal = Math.PI + d * (m.ang - 0.35);                                // 落地時板尾朝前進方向要轉多少
    if ((left - 0.1) * SPIN > goal - 0.45) m.rev = { dir: d, goal, om: 0, t: 0, slide: false }; else m.air_.low = true;
  }

  /* 玩家的方向輸入 → 身體動作。方向以畫面為準：x 正 = 右（往白浪）、y 正 = 上（往浪頂）。
   * 上下決定「要沿浪面往哪個高度去」，不是「一直轉」：快到浪頂或浪底會提早轉平，放開就停在附近。
   *   上 = 往浪頂，下 = 往浪底，左 = 重心往前加速，右 = 重心往後減速，右下 = 急轉回切
   * 觸控多給一個 T（弧度，0 沿浪壁平走、正 = 朝浪底）：板頭就停在這個角度，x、y 只說明是哪一類動作。
   * 鍵盤算出來的 a 變成「最多能多快靠近浪頂或浪底」的上限，所以不會滑一下就飛出去或掉到浪底；m.clip = 被上限擋掉多少 */
  function steer(m, x, y, crouch, dt = 1 / 60, T = null) {
    // 板頭轉過 180° 時接續原本的方向算，不會突然從 +180° 變成 −180°
    // 畫面提示用：x = 正在浪壁上緣、適合 top turn；y = 照現在的速度，約半秒後會越過浪唇
    { const h = m.u * m.w.kf, up = -dot(m.v, m.w.frame(m.u, m.p[2]).Tu), on = m.contact && m.p[2] > 1 && !(m.backT > 0) ? 1 : 0, ah = h - up * m.w.kf * 0.5; const bar = BAR[m.bid] || BAR.mid; m.cue = { x: on * smooth(bar.rise + 0.25, bar.rise + 0.45, Math.max(0, ...m.lows)) * smooth(1.25, 1.1, h - up * m.w.kf * 0.12 + 0.15) * smooth(0.2, 1, up + (y > 0 ? 1 : 0)) * smooth(4.5, 5.5, m.Vr), y: on * Math.max(smooth(0.1, -0.25, ah) * smooth(0.3, 1, up), y > 0 ? smooth(1.6, 2.2, m.kick) : 0) }; if (crouch && m.b.moves.includes('air') && m.t - m.jump < 0.3) m.cue = { x: m.airCue === 'go' ? 1 : 0, y: 0 }; }
    // 已經在管內還按著 →：輔助只輕輕煞，慢慢往深處退，才有時間看到白花再衝出去
    if (m.assist && x > 0 && m.inTube) x *= 0.3;
    const w = m.w, H = m.u * w.kf, s = m.p[2], wt = clamp(-x, -1, 1), Tu = w.frame(m.u, s).Tu, an = Math.atan2(dot(m.f, Tu), m.f[2]), ang = an < -1.4 && (m.backT > 0 || m.ang > 1.6) ? an + 2 * Math.PI : an, ud = dot(m.v, Tu), V = Math.max(m.Vr, 3); m.ang = ang;
    // 管浪區：浪唇在頭上，活動空間只有浪壁中段一小條。上下改成在這條裡微調高度，放開回到中間；不起跳、不甩尾、不回切
    const tz = smooth(0.4, 0.5, w.hollow) * (m.inTube ? 1 : smooth(1.6, 0.2, s)); m.tz = tz; m.cTube = crouch && (m.inTube || m.cTube); if (y <= 0.5) m.upTube = false; else if (m.inTube || tz > 0.8 || m.cTube) m.upTube = true;   // 在管裡按住的「上」，出管後也要放開再按才算起跳；從管裡一路蹲出來的也一樣，要先放開 Space (cTube)
    const aim = a => clamp((ang - a) * 1.7 - m.om * 0.16, -1, 1) || 0.001;
    airPlan(m, x, y, crouch, dt, H, V);
    if (!m.contact || m.rev) { m.kick = 0; m.goH = null; return { lean: aim(0.9) * 0.4, weight: 0, hand: false }; }   // 空中不按左右：自動把板頭轉向浪底準備落地；旋轉見 airPlan
    // 浪面上的水一直往浪頂流，會把板子往上帶；先扣掉水流，再反推板頭要指哪個角度，才能得到想要的上下速度 v。
    // 水流要取約半秒的平均：板頭剛轉、速度還沒跟上的那一刻，差值不是水流，直接用會讓板頭來回擺個不停
    const raw = ud - V * Math.sin(ang), drift = m.drift = m.drift == null ? raw : m.drift + (raw - m.drift) * Math.min(1, dt / 0.5), climb = v => Math.asin(clamp((v - drift) / V, -0.95, 0.95));
    const hl = m.flips >= 3 && Math.abs(x) < 0.3 + (x < 0) && !crouch;   // 快節奏上下輪流到第三下就是在 pump (按久一點是要轉大彎)：走浪壁上半部的小幅度 (high line)，不繞遠路
    m.upT = y > 0.3 ? m.upT + dt : 0; const rush = (hl ? 0 : m.flips ? smooth(0.5, 0.65, m.upT) : smooth(0.35, 0.55, m.upT)) * smooth(4.7, 6, V);   // 按住 ↑ 才是衝浪頂；一下一下短按是 pump；太慢也不硬衝，會卡在浪頂掉到浪背
    // 煞車曲線：離目標高度 d 公尺時，最快只能用 √(2ad) 靠近；k 太大會衝過頭再折回來
    const go = (h, top, k = 3, br = h < H ? lerp(4, W.br, rush) : 4) => { const d = (h - H) / w.kf; return climb(Math.sign(d) * Math.min(top, Math.sqrt(2 * br * Math.abs(d)), Math.abs(d) * k)); };
    // 沒按左右：輔助自動配速（走上板頭時改成守在崩潰點旁邊，碎浪才壓得住板尾），跑太前面就拖手等浪，太近就往前壓。一般以上的難度，事件中要自己決定快慢
    const W = WHIP[m.bid] || WHIP.mid, lv = m.lv = Math.min(0.75, climb(0)), hd = T == null ? 0 : T > 1.57 ? T : lv + T * (1 + (T < 0 ? lv / 1.22 : -lv / 1.57)); m.clip = 0;   // 水往浪頂流，板頭要略朝下 (lv，約 15–30°) 才是沿浪壁平走：T = 0 就是這個角度
    const own = !m.assist || (m.win && m.win.phase === 'live' && m.level !== 'easy') ? 1 : smooth(0.1, 0.4, Math.abs(x)), nose = m.step_ > 0, far = y > 0 ? 0 : (nose ? smooth(2.6, 4, s) : smooth(11, 15, s) * smooth(5, 6.5, V)), near = nose ? smooth(2.2, 1, s) : smooth(5, 2.5, s), pump = m.pumping && Math.abs(x) < 0.4, pace = pump ? Math.max(0.6, near * 0.7) : lerp(near * 0.7 - far, wt, own), drag = pump ? false : own > 0.5 ? x > 0.5 : far > 0.5;
    // 先決定平常的目標：a = 板頭要指的角度
    let a, weight = pace * 0.6, hand = drag, stall = 0;
    // 浪頂甩尾：剛往上衝到浪壁上緣，接著按下 → 一口氣把板頭甩向浪底，不是慢慢彎下去。快節奏 pump 不算
    let quick = 0; if (y > 0.3) { m.upAt = m.t; m.upHeld = m.upT; m.topT = 0; }
    if (y < -0.3 && !m.topT && !hl && m.upHeld > (m.flips ? 0.65 : 0.2) && !crouch && m.t - m.upAt < 0.5 && H < 1.05 && s > 1.5 && V > 4.5 && ang < 0.7) m.topT = 0.7;
    m.topT = y < -0.3 && ang < W.a - 0.12 + 0.7 * smooth(0.1, 0.9, x) ? Math.max(0, m.topT - dt) : 0; const whip = m.topT > 0 ? W.k : 0;
    m.kick = y > 0 && H < 0.75 && s > 3 && !m.upTube && !crouch ? (m.kick || 0) + dt : 0;                                // 到了浪頂還一直按上 = 想翻出去
    if (y > 0) {
      m.goH = null; hand = drag && !crouch;
      if (crouch && y > 0.5 && !m.upTube && m.b.moves.includes('air') && (T == null || T < -0.4)) m.jump = m.t;   // 不會做 Air 的板（fish、mid、長板）蹲著按上只是往上走，不起跳
      const top = lerp(0.95, 0.5, smooth(4.2, 6.5, V));             // 太慢就爬不高，別硬衝到浪頂
      a = m.t - m.jump < 0.5 || m.t - m.popAt < 0.6 ? -0.15 * y : lerp(go(hl ? Math.max(0.6, top) : lerp(0.15, top, smooth(2, 4, s)), (hl ? 3.6 : 6) * y), -0.9, smooth(-0.2, 0.2, m.kick - (m.assist && !m.win ? 2.8 : 1.6)));
      if (T != null && !hl && m.kick < 1.6 && !(m.b.moves.includes('air') && (m.t - m.jump < 0.5 || m.t - m.popAt < 0.6))) { const all = smooth(0.6, 1, -T), up = Math.max(0, -ud); a = Math.max(hd, Math.min(lv + lerp(0.15, 0.9, smooth(0.35, 0.05, H - up * 0.15 * w.kf)), go(lerp(0.95, lerp(0.5, 0.38, all), smooth(4.2, 6.5, V)) + up * 0.15 * w.kf, 9, lerp(3.5, 5, all), lerp(4, Math.max(6, W.br), all)))); m.clip = a - hd; quick = 0; }
      if (rush && !crouch && m.kick < 1.2 && V > 4.5 && s > 2.5) {
        a -= W.up * rush * smooth(1.75, 1.35, H) * smooth(0.62, 0.85, H) * smooth(4.5, 6.5, V) * y;   // 對著浪頂衝：板頭朝上，才有角度可以甩下來
        quick = 0.8 * W.k * smooth(0.95, 0.75, H) * smooth(0.15, 0.5, a - ang);                    // 一直沒按下：輔助在浪唇前快速收住
      }
    } else if (y < 0) { m.goH = null; a = go(hl ? 1.3 : 1.75, (hl ? 4 : 6.5) * -y); if (T != null && !hl) { m.clip = Math.max(0, hd - a); a = Math.min(a, hd); } if (whip) { a = Math.max(a, Math.min(W.a + 0.25 + 0.45 * smooth(0.1, 0.9, x), T == null ? 9 : T + 0.25)); weight = -0.45; hand = false; } }
    else if (!m.assist) return { lean: 0, weight: wt, hand: drag };
    else {
      if (m.goH == null) m.goH = clamp(H + (Math.sign(ud) * ud * ud / 8 + (V * Math.sin(ang) + drift) * 0.25) * w.kf, 0.7, 1.45);   // 放開：停在順勢能停下來的高度
      const high = x < -0.3 && !crouch && !nose && s < 9 && V > 4.5;                                    // 靠近白浪時按左：走高線，貼著浪壁上半部較陡的地方拿速度，才甩得開白浪。只壓前腳不夠，板子會卡在中下段
      if (high && m.goH > 0.8) m.goH = Math.max(0.8, m.goH - 1.6 * dt);
      const tube = crouch && s < 5 && w.hollow > 0.45;                                                 // 捲波旁蹲低：貼著浪壁中下段，讓出浪唇落下的空間
      a = go(tube ? 1.25 : m.goH, 4, high ? 3 : 1.5); weight = pace; stall = smooth(0.3, 0.7, x) * smooth(0.8 * w.c, 0.8 * w.c + 1.4, V);                    // 一直按右：重心壓板尾讓板頭翹起，阻力大增 (tail stall)；快沉下去之前會自己放鬆
    }
    // 回切：右下按越久，板頭轉越多，最多到指回白浪 (約 170°)；已經指回白浪時，單按右就能維持。太靠近白浪或到浪底就自動收
    // 每個條件都是 0–1 的權重，和平常的目標角混合，方向歪一點或位置差一點都不會突然變成另一個動作
    const back = m.backT > 0 ? smooth(1.3, 1.7, ang) : 0, room = clamp((Math.max(0, -m.v[2]) - 6) * (0.35 + 0.06 * m.b.R + 0.35 * w.hollow), 0, 7);
    if (y <= 0) m.dn = Math.max(smooth(0.1, 0.55, -y), back && m.dn || 0);                               // 這次回切往下按了多少：轉過去之後放開下、只按右，仍維持同樣的力道
    const K = y > 0 ? 0 : (1 - tz) * smooth(0.1, 0.9, x) * m.dn * smooth(0.35, 0.65, smooth(lerp(2, 2.9, back), lerp(1.5, 2.4, back), H) * smooth(1 + room, 4 + room, T == null ? s : s - 1.5));
    const reb = back * (y > 0 ? 1 : Math.max(smooth(10, 8, s), smooth(0.5, 0.1, x))) * (1 - K);                                       // 反彈：按上、放開右，或太靠近白浪時自動，用力轉回浪壁
    if (reb) { a = lerp(a, y > 0 ? 0.1 : 0.2, reb); weight = lerp(weight, y > 0 ? 0.1 : 0.2, reb); hand = hand && reb < 0.5; stall *= 1 - reb; }
    if (K) {
      if (K > 0.5) { m.goH = null; m.backT = Math.min(m.backT + dt, 1.5); }
      const lvl = Math.PI - Math.asin(clamp(((1.15 - H) / w.kf * 2.2 - drift) / V, -0.9, 0.9));   // 指回白浪後，邊往回滑邊守在浪壁中段
      a = lerp(a, Math.min(lerp(2.1, clamp(lvl, 2.3, 3.3), smooth(0.35, 0.9, m.backT)), T == null || T > 2.8 ? 9 : T), K); m.clip *= 1 - K; weight = lerp(weight, m.b.L > 2.5 && !crouch ? -0.2 : -0.5, K); hand = hand && K < 0.5; stall *= 1 - K;
    }
    if (reb > 0.5) m.clip = 1; if (ang < 1.2 && K < 0.5) m.backT = 0;
    if (tz && (m.assist || y)) { a = lerp(a, go(1.25 - 0.2 * y, 2, 1.5), tz); weight = lerp(weight, pace, tz); }
    return { lean: aim(a), weight, hand, stall, whip: whip * (1 - tz), quick: quick * (1 - tz), agile: Math.max(smooth(0.1, 0.5, Math.abs(y)) * (1 - tz), K, reb), deep: Math.max(K, reb), updn: crouch || K > 0.3 || tz > 0.5 ? 0 : y };
  }

  // 示範與測試用的自動駕駛：只透過玩家同樣的輸入操作
  function pilot(sim) {
    const w = sim.w, i = { lean: 0, weight: 0, crouch: false, paddle: true, pop: false }, s = sim.p[2];
    if (sim.state === 'prone') {
      const V = sim.worldV; i.pop = V[0] > w.c * 0.86 || (V[0] > w.c * 0.7 && sim.u < 0.9 / w.kf);
      i.lean = clamp((Math.atan2(sim.f[0], sim.f[2]) - sim.aimA) * 1.4, -1, 1);
      return i;
    }
    // 看到事件窗口就反應：崩潰段走高線、管浪蹲低往前、浪肩變平就把板頭轉回來等浪
    if (sim.win || sim.p[2] > 13) {
      const id = sim.win && sim.win.id, hold = h => sim.hold(h / w.kf, w.frame(sim.u, s).Tu) || 0.001;
      if (id === 'closeout') return { ...i, lean: hold(0.88), weight: 1 };
      if (id === 'pitch') return { ...i, lean: hold(1.1), weight: 1, crouch: true };
      if (s > 8) { const a = Math.atan2(dot(sim.f, w.frame(sim.u, s).Tu), sim.f[2]); return { ...i, lean: clamp((a - (sim.u * w.kf > 1.7 ? 0.4 : 1.5)) * 1.6 - sim.om * 0.12, -1, 1) || 0.001, weight: -0.5 }; }
      return { ...i, lean: hold(1), weight: 0.3 };
    }
    if (s < 0) return { ...i, lean: sim.hold(1.05 / w.kf, w.frame(sim.u, s).Tu) || 0.001, weight: 1, crouch: true };
    const cyc = (Math.sin(sim.t * 2.0) + 1) / 2;
    let ut = lerp(0.65, 1.55, cyc) / w.kf;
    if (s < 5) ut = 0.95 / w.kf;
    if (s > 14) ut = 1.9 / w.kf;
    const Tu = w.frame(sim.u, s).Tu;
    i.lean = sim.hold(ut, Tu) || 0.001;
    i.crouch = s < 2.5 || (cyc > 0.5 && Math.cos(sim.t * 2) > 0);
    i.weight = sim.u > 1.5 / w.kf ? -0.4 : s < 4 ? 0.5 : 0;
    return i;
  }
  return { G, RHO, WAVES, rollWave, BOARDS, MOVES, GRADES, makeWave, planing, Sim, pilot, steer, clamp, lerp, smooth, dot, add, mul, len, norm, cross };
})();
if (typeof module !== 'undefined') module.exports = Surf;
