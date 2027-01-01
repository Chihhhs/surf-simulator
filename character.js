/* 衝浪者：皮膚材質、手腳（融合球曲面），以及頭——單一曲面的臉（五官畫在皮膚貼圖上）＋ hair cards 中長捲髮。頭的座標：+x 臉的方向，+y 頭頂，單位公尺。 */
const SKIN = 0xaa6d45;
// 皮膚的光：陰影面補一點暖色透光（不然只剩海面反上來的青綠，像屍體），邊緣加一圈濕亮
const skinFx = m => { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  float rimK=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.);totalEmissiveRadiance+=diffuseColor.rgb*(vec3(.15,.085,.055)+rimK*vec3(.16,.17,.18));`); }; return m; };
// 融合球：把幾根膠囊平滑聯集，再用 surface nets 取出曲面，指縫和關節自然相連。只在載入時跑一次
// prims：[x0,y0,z0, x1,y1,z1, r0,r1, 圓角]；cut：額外修形；tint(x,y,z,法線) 回傳顏色
function blobGeo(prims, lo, hi, h, cut, tint) {
  const P = prims.map(q => { const d = [q[3] - q[0], q[4] - q[1], q[5] - q[2]]; return [...q, ...d, 1 / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1)]; });
  const sdf = (x, y, z) => { let d = 1; for (const q of P) { const X = x - q[0], Y = y - q[1], Z = z - q[2], t = Math.max(0, Math.min(1, (X * q[9] + Y * q[10] + Z * q[11]) * q[12])), A = X - t * q[9], B = Y - t * q[10], E = Z - t * q[11], e = Math.sqrt(A * A + B * B + E * E) - q[6] - (q[7] - q[6]) * t, k = Math.max(0, 1 - Math.abs(d - e) / q[8]); d = Math.min(d, e) - k * k * q[8] / 4; } return cut ? cut(d, x, y, z) : d; };
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / h) + 1), S = new Float32Array(n[0] * n[1] * n[2]), id = (i, j, k) => (i * n[1] + j) * n[2] + k, V = new Int32Array(S.length).fill(-1), pos = [], nor = [], col = [], ix = [];
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) S[id(i, j, k)] = sdf(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const st = [n[1] * n[2], n[2], 1], grad = (x, y, z) => { const e = 0.0008, g = [sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)], l = Math.hypot(...g) || 1; return [g[0] / l, g[1] / l, g[2] / l]; };
  for (let i = 0; i < n[0] - 1; i++) for (let j = 0; j < n[1] - 1; j++) for (let k = 0; k < n[2] - 1; k++) {
    const o = id(i, j, k); let c = 0, a = [0, 0, 0];
    for (let ax = 0; ax < 3; ax++) { const u = (ax + 1) % 3, w = (ax + 2) % 3; for (let q = 0; q < 4; q++) { const m = o + (q & 1 ? st[u] : 0) + (q & 2 ? st[w] : 0), A = S[m], B = S[m + st[ax]]; if (A < 0 !== B < 0) { c++; a[ax] += A / (A - B); a[u] += q & 1; a[w] += q >> 1; } } }
    if (!c) continue; let p = [lo[0] + (i + a[0] / c) * h, lo[1] + (j + a[1] / c) * h, lo[2] + (k + a[2] / c) * h], g;
    for (let r = 0; r < 2; r++) { g = grad(...p); const d = sdf(...p); p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d]; } g = grad(...p);
    V[o] = pos.length / 3; pos.push(...p); nor.push(...g); const t = tint(...p, g); col.push(t.r, t.g, t.b);
  }
  for (let i = 1; i < n[0] - 1; i++) for (let j = 1; j < n[1] - 1; j++) for (let k = 1; k < n[2] - 1; k++) for (let ax = 0; ax < 3; ax++) { const o = id(i, j, k); if (S[o] < 0 === S[o + st[ax]] < 0) continue; const u = st[(ax + 1) % 3], w = st[(ax + 2) % 3], a = V[o], b = V[o - u], c = V[o - u - w], d = V[o - w]; S[o] < 0 ? ix.push(a, b, c, a, c, d) : ix.push(a, c, b, a, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); return g;
}
// 左右手、左右腳：z 鏡像，三角形順序反過來
const mirrorZ = g => { const o = g.clone(), p = o.attributes.position, n = o.attributes.normal, x = o.index.array; for (let i = 0; i < p.count; i++) { p.setZ(i, -p.getZ(i)); n.setZ(i, -n.getZ(i)); } for (let i = 0; i < x.length; i += 3) { const t = x[i]; x[i] = x[i + 1]; x[i + 1] = t; } return o; };
function makeLimbs() {
  const { clamp, smooth } = Surf, C = x => new THREE.Color(x).convertSRGBToLinear(), base = C(SKIN), tan = C(0x9c5f38), pale = C(0xcf9a70), rosy = C(0xb0603f), nail = C(0xdcab8c), mixc = (a, b, k) => new THREE.Color().lerpColors(a, b, clamp(k, 0, 1));
  // 手：+y 手指、+x 手心、+z 拇指；放鬆時越靠小指彎得越多，手指微微張開
  const H = [[0, -0.012, 0.0064, 0, 0.026, 0.0110, 0.0198, 0.0170, 0.01], [0, -0.012, -0.0064, 0, 0.026, -0.0110, 0.0198, 0.0170, 0.004]], tips = [], F = [[0.0285, 0.090, 0.0095, [0.040, 0.025, 0.018], [0.10, 0.26, 0.22], 0.07], [0.0095, 0.096, 0.0098, [0.043, 0.028, 0.019], [0.15, 0.32, 0.25], 0.015], [-0.0095, 0.092, 0.0094, [0.040, 0.026, 0.018], [0.22, 0.38, 0.28], -0.05], [-0.0275, 0.082, 0.0084, [0.031, 0.019, 0.016], [0.28, 0.42, 0.30], -0.13]];
  for (const [z, y] of F) H.push([0.001, 0.026, z * 0.55, 0.001, y - 0.006, z * 0.98, 0.0145, 0.0118, 0.014]);                 // 手掌
  H.push([0.007, 0.022, 0.017, 0.013, 0.052, 0.034, 0.0135, 0.0125, 0.016], [0.006, 0.022, -0.018, 0.005, 0.060, -0.026, 0.0125, 0.011, 0.014]);   // 拇指根、小指側掌丘
  H.push([0.013, 0.050, 0.035, 0.018, 0.078, 0.049, 0.0112, 0.0100, 0.010], [0.018, 0.078, 0.049, 0.018, 0.100, 0.054, 0.0100, 0.0082, 0.004]); tips.push([0.011, 0.1, 0.0555]);
  for (const [z, y, r, len, curl, sp] of F) { let a = 0, p = [0.001, y - 0.006, z]; len.forEach((l, i) => { a += curl[i]; const q = [p[0] + Math.sin(a) * l, p[1] + Math.cos(a) * Math.cos(sp) * l, p[2] + Math.sin(sp) * l]; H.push([...p, ...q, r * (1 - 0.07 * i), r * (0.93 - 0.08 * i), i ? 0.003 : 0.006]); p = q; }); tips.push([p[0] - Math.cos(a) * 0.007, p[1] + Math.sin(a) * 0.007, p[2]]); }
  const hand = blobGeo(H, [-0.03, -0.04, -0.06], [0.1, 0.2, 0.075], 0.0052, null, (x, y, z, n) => { let c = mixc(mixc(base, tan, 0.3 + 0.2 * smooth(0.0, 0.05, y) * (n[0] < 0 ? 1 : -1) * Math.abs(n[0])), pale, 0.55 * smooth(0.1, 0.8, n[0]) * smooth(0.0, 0.03, y)); c = mixc(c, rosy, 0.35 * smooth(0.06, 0.12, y)); for (const t of tips) c = mixc(c, nail, smooth(0.0085, 0.004, Math.hypot(x - t[0], y - t[1], z - t[2]))); return c; });
  // 腳：+x 腳趾、+y 腳背、+z 內側（大拇趾）；腳底壓平在 y = −0.0105
  const T = [[0.165, 0.0300, 0.0132], [0.169, 0.0075, 0.0094], [0.160, -0.0090, 0.0090], [0.148, -0.0240, 0.0086], [0.133, -0.0375, 0.0084]], A = [
    [-0.046, 0.016, 0, -0.005, 0.018, 0, 0.0275, 0.0300, 0.01], [-0.004, 0.042, 0.022, -0.004, 0.040, -0.022, 0.0125, 0.0125, 0.014],   // 腳跟、踝、內外踝骨
    [0.006, 0.036, 0.003, 0.086, 0.011, 0.007, 0.0310, 0.0170, 0.03], [-0.03, 0.006, -0.012, 0.096, 0.002, -0.029, 0.0220, 0.0150, 0.02], [0.05, 0.014, 0.014, 0.118, 0.003, 0.027, 0.0200, 0.0165, 0.02], [0.05, 0.012, -0.006, 0.120, 0.002, -0.004, 0.0200, 0.0145, 0.02]];   // 腳背、外緣、前腳掌
  for (const [x, z, r] of T) A.push([x - 0.045, 0.004, z * 0.97, x - 0.014, 0.0035, z, r * 1.02, r * 0.94, 0.005], [x - 0.014, 0.0035, z, x, -0.0005, z, r * 0.94, r * 0.96, 0.003]);
  const foot = blobGeo(A, [-0.095, -0.02, -0.06], [0.195, 0.1, 0.06], 0.0072, (d, x, y) => { const f = -(y + 0.0105), k = Math.max(0, 1 - Math.abs(d - f) / 0.006); return Math.max(d, f) + k * k * 0.0015; }, (x, y, z, n) => { let c = mixc(mixc(base, tan, 0.3 * smooth(0.3, 0.9, n[1]) * smooth(0.05, 0.1, x)), rosy, 0.35 * smooth(-0.045, -0.07, x) + 0.3 * smooth(0.13, 0.17, x)); for (const [tx, tz, r] of T) c = mixc(c, nail, n[1] > 0.3 ? smooth(r * 0.75, r * 0.35, Math.hypot(x - tx - 0.002, z - tz)) : 0); return c; });
  // 腳踝一帶的距離場（不含腳趾），給小腿末端融合用
  const K3 = A.slice(0, 7), ankle = (x, y, z, o) => { let d = 1; for (const q of K3) { const ax = q[3] - q[0], ay = q[4] - q[1], az = q[5] - q[2], t = clamp(((x - q[0]) * ax + (y - q[1]) * ay + (z - q[2]) * az) / (ax * ax + ay * ay + az * az), 0, 1), X = x - q[0] - t * ax, Y = y - q[1] - t * ay, Z = z - q[2] - t * az, l = Math.sqrt(X * X + Y * Y + Z * Z) || 1e-6, e = l - q[6] - (q[7] - q[6]) * t, m = d > 0.9 ? 1 : clamp(0.5 + 0.5 * (d - e) / q[8], 0, 1), R_ = q[8], k = Math.max(0, 1 - Math.abs(d - e) / R_); o[0] += (X / l - o[0]) * m; o[1] += (Y / l - o[1]) * m; o[2] += (Z / l - o[2]) * m; d = Math.min(d, e) - k * k * R_ / 4; } const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l; return d; };
  return { hand, foot, ankle };
}
const makeHead = () => {
  const { clamp, lerp, smooth, norm, cross, add, mul } = Surf;
  let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647, RR = (a, b) => a + (b - a) * R();
  const G2 = (v, c, w) => Math.exp(-(((v - c) / w) ** 2));
  const curve = K => y => { let i = 0; while (i < K.length - 2 && y < K[i + 1][0]) i++; const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], f = clamp((b[0] - y) / (b[0] - c[0]), 0, 1), h = b[0] - c[0], m1 = (c[1] - a[1]) / ((a[0] - c[0]) || 1) * h, m2 = (d[1] - b[1]) / ((b[0] - d[0]) || 1) * h, f2 = f * f, f3 = f2 * f; return Math.max(0, (2 * f3 - 3 * f2 + 1) * b[1] + (f3 - 2 * f2 + f) * m1 + (-2 * f3 + 3 * f2) * c[1] + (f3 - f2) * m2); };
  // 各高度的前緣、後緣與半寬（側面與正面輪廓）
  const F = curve([[0.118, 0], [0.113, 0.034], [0.098, 0.066], [0.075, 0.084], [0.05, 0.0915], [0.03, 0.0945], [0.014, 0.0885], [-0.01, 0.0885], [-0.035, 0.0890], [-0.055, 0.0905], [-0.071, 0.0850], [-0.086, 0.0895], [-0.099, 0.0865], [-0.107, 0.070], [-0.112, 0]]);
  const B = curve([[0.118, 0], [0.113, 0.040], [0.098, 0.074], [0.075, 0.093], [0.04, 0.101], [0.0, 0.094], [-0.03, 0.074], [-0.05, 0.050], [-0.07, 0.022], [-0.09, 0.004], [-0.112, 0]]);
  const W = curve([[0.118, 0], [0.113, 0.031], [0.098, 0.053], [0.075, 0.067], [0.045, 0.0725], [0.015, 0.0715], [-0.012, 0.0710], [-0.035, 0.0675], [-0.055, 0.0630], [-0.072, 0.0560], [-0.087, 0.0425], [-0.100, 0.0260], [-0.108, 0.013], [-0.112, 0]]);
  const surf = (az, y, off = 0) => {
    const c = Math.cos(az), s = Math.sin(az), f = c > 0, n = f ? lerp(2.35, 2.0, smooth(-0.05, -0.1, y)) : 2.1, k = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n);
    let x = c * k * (f ? F(y) : B(y)), z = s * k * W(y); const a = Math.abs(z);
    if (x > 0.02) {
      const eye = G2(y, 0.012, 0.012) * G2(a, 0.031, 0.017); x -= eye * 0.0062; x += G2(y, 0.0105, 0.0065) * G2(a, 0.031, 0.0125) * 0.0040;                    // 眼窩、眼球
      x += G2(y, 0.030, 0.007) * G2(a, 0.026, 0.02) * 0.0022;                                                                                      // 眉骨
      const h = y > -0.027 ? 0.0205 * smooth(0.026, -0.027, y) ** 0.95 : 0.0205 * smooth(-0.0415, -0.028, y), w = lerp(0.0062, 0.0098, smooth(0.01, -0.027, y)); x += h * Math.exp(-((a / w) ** 2.4));  // 鼻樑與鼻尖
      x += 0.0085 * G2(y, -0.0295, 0.0065) * G2(a, 0.0125, 0.0055);                                                                                 // 鼻翼
      x += 0.0042 * G2(y, -0.0535, 0.0042) * smooth(0.026, 0.006, a) + 0.0050 * G2(y, -0.0625, 0.0048) * smooth(0.022, 0.004, a) - 0.0022 * G2(y, -0.0578, 0.0014) * smooth(0.027, 0.01, a); // 上下唇
      const cb = G2(y, -0.012, 0.012) * G2(a, 0.054, 0.012); x += cb * 0.0055; z += Math.sign(z) * cb * 0.0025;                                                // 顴骨
      const ho = G2(y, -0.045, 0.017) * G2(a, 0.049, 0.013); x -= ho * 0.0016; z -= Math.sign(z) * ho * 0.0010;                                                // 臉頰凹陷
    }
    const jw = G2(y, -0.071, 0.012) * smooth(-0.02, 0.012, x) * smooth(0.06, 0.03, x) * smooth(0.035, 0.05, a); z += Math.sign(z) * jw * 0.0045;                // 下顎角
    const l = Math.hypot(x, z) || 1; return [x + x / l * off, y + (y > 0.06 ? off * smooth(0.06, 0.118, y) : 0), z + z / l * off];
  };
  function shell(pt, uv, NR = 72, NC = 96) {
    const az = i => { const a = (i / NC - 0.5) * 2 * Math.PI; return a - 0.5 * Math.sin(a); }, yy = j => 0.003 + 0.115 * Math.cos(j / NR * Math.PI), P = [], T = [], I = []; for (let j = 0; j <= NR; j++) for (let i = 0; i <= NC; i++) { const p = pt(az(i), yy(j)); P.push(...p); T.push(...uv(p)); if (i < NC && j < NR) { const k = j * (NC + 1) + i; I.push(k, k + 1, k + NC + 1, k + 1, k + NC + 2, k + NC + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals();
    const n = g.attributes.normal; for (let j = 0; j <= NR; j++) { const a = j * (NC + 1), b = a + NC, v = norm([n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)]); n.setXYZ(a, ...v); n.setXYZ(b, ...v); } return g;
  }

  // ---- 皮膚貼圖：正面投影 ----
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const c = cv.getContext('2d'), X = z => 512 + z / 0.17 * 1024, Yp = y => 512 - y / 0.24 * 1024, sx = 1024 / 0.17, sy = 1024 / 0.24;
  const BASE = '#' + new THREE.Color(SKIN).getHexString(); c.fillStyle = BASE; c.fillRect(0, 0, 1024, 1024);
  const blob = (z, y, rz, ry, col, al) => { c.save(); c.translate(X(z), Yp(y)); c.scale(rz * sx, ry * sy); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, col + Math.round(al * 255).toString(16).padStart(2, '0')); g.addColorStop(1, col + '00'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fill(); c.restore(); };
  // 遠看只剩這些大色塊：眼窩不能壓黑（會像骷髏），臉頰與鼻樑留曬紅，下顎只淡淡一圈鬍渣
  blob(0, 0.06, 0.06, 0.035, '#bd8055', 0.5); blob(0, -0.02, 0.014, 0.03, '#bf7a55', 0.7);
  for (const s of [1, -1]) { blob(s * 0.044, -0.016, 0.026, 0.018, '#b35a3c', 0.42); blob(s * 0.050, -0.010, 0.018, 0.009, '#c98d64', 0.5); blob(s * 0.031, 0.018, 0.020, 0.012, '#8a4f31', 0.32); blob(s * 0.031, 0.001, 0.016, 0.006, '#c08660', 0.45); blob(s * 0.018, -0.002, 0.007, 0.02, '#8d5334', 0.22); }
  blob(0, -0.092, 0.052, 0.026, '#6f4630', 0.30); blob(0, -0.046, 0.024, 0.008, '#6f4630', 0.20); blob(0, -0.073, 0.016, 0.006, '#7a4429', 0.4); blob(0, -0.0385, 0.013, 0.005, '#74402a', 0.5);
  const path = (pts, close) => { c.beginPath(); c.moveTo(X(pts[0][0]), Yp(pts[0][1])); for (let i = 1; i < pts.length - 1; i += 2) c.quadraticCurveTo(X(pts[i][0]), Yp(pts[i][1]), X(pts[i + 1][0]), Yp(pts[i + 1][1])); if (close) c.closePath(); };
  for (const s of [1, -1]) {
    const e = [[s * 0.0170, 0.0080], [s * 0.025, 0.0185], [s * 0.034, 0.0165], [s * 0.042, 0.0145], [s * 0.0455, 0.0102], [s * 0.034, 0.0022], [s * 0.0170, 0.0080]];
    c.save(); path(e, 1); c.fillStyle = '#f1e9df'; c.fill(); c.clip(); const ix = X(s * 0.0305), iy = Yp(0.0108);
    c.save(); c.translate(ix, iy); c.scale(1, sy / sx); const g = c.createRadialGradient(0, 0, 4, 0, 0, 0.0066 * sx); g.addColorStop(0, '#8a5a2c'); g.addColorStop(0.7, '#4c2c17'); g.addColorStop(1, '#1f120b'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 0.0066 * sx, 0, 7); c.fill(); c.fillStyle = '#080504'; c.beginPath(); c.arc(0, 0, 0.0026 * sx, 0, 7); c.fill(); c.restore();
    const sh = c.createLinearGradient(0, Yp(0.017), 0, Yp(0.009)); sh.addColorStop(0, '#2a181088'); sh.addColorStop(1, '#2a181000'); c.fillStyle = sh; c.fillRect(X(s * 0.031) - 90, Yp(0.02), 180, 60); c.fillStyle = '#ffffffdd'; c.beginPath(); c.arc(ix + 8, iy - 8, 4.6, 0, 7); c.fill(); c.restore();
    c.lineCap = 'round'; c.strokeStyle = '#1b100a'; c.lineWidth = 6; path(e.slice(0, 5)); c.stroke(); c.strokeStyle = '#6b402c99'; c.lineWidth = 3; path([e[4], e[5], e[6]]); c.stroke(); c.strokeStyle = '#6b402caa'; c.lineWidth = 3.5; path([[s * 0.019, 0.0145], [s * 0.030, 0.0215], [s * 0.0455, 0.0135]]); c.stroke();
    for (let i = 0; i < 260; i++) { const t = R(), bx = lerp(0.0125, 0.0505, t), cy = 0.0258 + 0.0060 * Math.sin(Math.min(1, t * 1.35) * 1.9) - 0.0075 * smooth(0.62, 1, t), th = 0.0031 * (1 - 0.72 * smooth(0.45, 1, t)) * (0.6 + 0.4 * smooth(0, 0.12, t)), y0 = cy + RR(-1, 1) * th, an = lerp(1.15, -0.25, smooth(0, 0.55, t)) + RR(-0.25, 0.25), l = 0.0055; c.strokeStyle = `rgba(${32 + 22 * R() | 0},${19 + 12 * R() | 0},12,${RR(0.45, 0.85)})`; c.lineWidth = RR(1.4, 2.6); c.beginPath(); c.moveTo(X(s * bx), Yp(y0)); c.lineTo(X(s * (bx + Math.cos(an) * l)), Yp(y0 + Math.sin(an) * l)); c.stroke(); }
    c.fillStyle = '#4a2416cc'; c.beginPath(); c.ellipse(X(s * 0.0072), Yp(-0.0362), 0.0042 * sx, 0.0017 * sy, s * -0.25, 0, 7); c.fill(); c.strokeStyle = '#8a523a88'; c.lineWidth = 4; path([[s * 0.0185, -0.024], [s * 0.021, -0.031], [s * 0.0165, -0.036]]); c.stroke();
  }
  path([[-0.0245, -0.0578], [-0.012, -0.0505], [-0.0045, -0.0497], [0, -0.0520], [0.0045, -0.0497], [0.012, -0.0505], [0.0245, -0.0578], [0, -0.0592], [-0.0245, -0.0578]], 1); c.fillStyle = '#9c5644'; c.fill();
  path([[-0.0235, -0.0580], [0, -0.0585], [0.0235, -0.0580], [0.0, -0.0755], [-0.0235, -0.0580]], 1); c.fillStyle = '#b0685393'; c.fill(); c.strokeStyle = '#4d2219'; c.lineWidth = 4; path([[-0.0255, -0.0572], [-0.008, -0.0592], [0, -0.0580], [0.008, -0.0592], [0.0255, -0.0572]]); c.stroke();
  for (let i = 0; i < 5200; i++) { const z = RR(-0.075, 0.075), y = RR(-0.115, -0.03), a = Math.abs(z), k = Math.max(smooth(-0.066, -0.08, y + (a - 0.03) * -0.55), y < -0.041 && y > -0.05 && a < 0.027 ? 0.8 : 0) * (y > -0.069 && y < -0.049 && a < 0.026 ? 0 : 1); if (R() < k * 0.5 * smooth(0.058, 0.040, a)) { c.fillStyle = `rgba(60,36,22,${RR(0.12, 0.32)})`; c.fillRect(X(z), Yp(y), 1.6, RR(2, 4)); } }
  for (let i = 0; i < 1500; i++) { const z = RR(-0.066, 0.066), y = 0.080 - 0.9 * z * z + RR(-0.006, 0.02); c.strokeStyle = `rgba(52,32,21,${RR(0.15, 0.5)})`; c.lineWidth = RR(1.5, 3); c.beginPath(); c.moveTo(X(z), Yp(y)); c.lineTo(X(z * 1.12 + RR(-0.002, 0.002)), Yp(y + 0.012)); c.stroke(); }   // 髮際線碎髮
  const map = new THREE.CanvasTexture(cv); map.encoding = THREE.sRGBEncoding; map.anisotropy = 4;
  const head = new THREE.Mesh(shell((a, y) => surf(a, y), p => [clamp(p[0] > 0.004 ? 0.5 + p[2] / 0.17 : 0.5 + Math.sign(p[2]) * 0.47, 0, 1), 0.5 + p[1] / 0.24]), skinFx(new THREE.MeshStandardMaterial({ map, roughness: 0.55 })));

  // ---- 頭髮貼圖：4 種髮束並排。中間是實心的髮束、兩側和尾端散成細絲；明暗對比壓低，遠看才不會變成雜訊 ----
  const hc = document.createElement('canvas'); hc.width = 512; hc.height = 512; const h = hc.getContext('2d'); h.lineCap = 'round';
  for (let v = 0; v < 4; v++) { const cx = v * 128 + 64, ph = v * 1.7, edge = y => lerp(46, 8, smooth(0.35, 1, y / 512) ** 1.3) * (0.3 + 0.7 * smooth(0, 0.2, y / 512)), bow = y => Math.sin(ph + y / 512 * 9) * 7 * smooth(0.1, 0.5, y / 512);
    h.fillStyle = '#9a9a9a'; h.beginPath(); h.moveTo(cx - edge(0) * 0.8, 0); for (let y = 0; y <= 430; y += 10) h.lineTo(cx + bow(y) - edge(y) * 0.78, y); for (let y = 430; y >= 0; y -= 10) h.lineTo(cx + bow(y) + edge(y) * 0.78, y); h.fill();
    for (let i = 0; i < 74; i++) { const r0 = RR(-1, 1), out = Math.abs(r0) > 0.8 || i > 64, end = lerp(0.80, 0.99, R()) * 512, q = RR(-0.5, 0.5), g = (out ? 150 : 135) + 90 * R() * R() | 0; h.strokeStyle = `rgb(${g},${g},${g})`; h.lineWidth = out ? RR(2.2, 3.4) : RR(2.5, 6); h.beginPath();
      for (let y = 0; y <= end; y += 12) { const t = y / 512, x = cx + bow(y) + r0 * edge(y) * (out ? 1 + 0.28 * smooth(0.2, 0.9, t) : 1) + Math.sin(q + ph + t * 15) * 3; y ? h.lineTo(x, y) : h.moveTo(x, y); } h.stroke(); } }
  const hm = new THREE.CanvasTexture(hc); hm.encoding = THREE.sRGBEncoding; hm.anisotropy = 4; hm.flipY = false;
  const lin = x => new THREE.Color(x).convertSRGBToLinear(), dark = lin(0x4b2d1b), mid = lin(0x80502c), tip = lin(0xc98f4e), uni = { wind: { value: new THREE.Vector3() }, ht: { value: 0 } };
  const P = [], N = [], T = [], C = [], Wt = [], I = [], SEG = 34;
  const rad0 = a => { const q = surf(a, 0.02); return Math.hypot(q[0], q[2]); };
  // 大波浪：相位隨方位角慢慢變，鄰近的髮束一起彎，才像一頭自然捲而不是亂麻。flick：髮尾外翹
  function card(a0, y0, L, width, off, part, curl, flick = 0) {
    let a = a0, y = y0; const pts = [], out = [], sg = Math.sign(a0) || 1, ph = a0 * 2.2 + Math.sin(a0 * 7) * 0.6 + RR(-0.6, 0.6), tn = L / RR(0.070, 0.088), k = RR(0.84, 1.03), a1 = part ? sg * RR(1.35, 1.75) : a0 + RR(-0.16, 0.16);
    for (let i = 0; i <= SEG; i++) { const t = i / SEG, q = surf(a, y > -0.105 ? y : -0.105, off), r = Math.hypot(q[0], q[2]) || 1e-4, want = y < 0.02 ? (rad0(a) + off) * lerp(1, k, smooth(0.02, -0.09, y)) * (1 + 0.10 * smooth(-0.06, -0.13, y)) : r, m = Math.max(1, want / r), d = [Math.cos(a), 0, Math.sin(a)], wv = curl * smooth(0.10, 0.5, t), th = ph + t * tn * 6.28, e = Math.sin(th) * wv * lerp(0.3, 1, smooth(0.55, 1, t)) + flick * smooth(0.6, 1, t) ** 2, f = Math.cos(th) * wv * 0.9;
      const o = norm([q[0] / r, y > 0.05 ? smooth(0.04, 0.115, y) * 2.2 : 0.12, q[2] / r]); pts.push([(y < 0.02 ? q[0] * m : q[0]) + d[0] * e - d[2] * f, (y < -0.105 ? y : q[1]) + flick * 0.5 * smooth(0.75, 1, t), (y < 0.02 ? q[2] * m : q[2]) + d[2] * e + d[0] * f]); out.push(o);
      let go = L / SEG; while (go > 0) { const n0 = surf(a, Math.max(y, -0.1), off), dy = y > 0.1 ? 0.0006 : 0.002; y -= dy; if (part) a += (a1 - a) * (y > 0.02 ? dy * 24 : 0.02); const n1 = surf(a, Math.max(y, -0.1), off); go -= y > 0.02 ? Math.max(dy, Math.hypot(n1[0] - n0[0], dy, n1[2] - n0[2])) : dy; } }
    const base = P.length / 3, v = (R() * 4 | 0) * 0.25, tone = R(), sun = R() < 0.25 ? 0.5 : 0; for (let i = 0; i <= SEG; i++) { const t = i / SEG, tg = norm(add(pts[Math.min(SEG, i + 1)], pts[Math.max(0, i - 1)], -1)), s = norm(cross(tg, out[i])), w = width * (0.75 + 0.35 * Math.sin(t * 2.6)), col = new THREE.Color().lerpColors(dark, mid, clamp(smooth(0, 0.45, t) * 0.75 + tone * 0.25 + sun * 0.4, 0, 1)).lerp(tip, clamp(smooth(0.35, 1, t) * (0.25 + 0.35 * tone) + sun * smooth(0.05, 0.5, t) * 0.55, 0, 0.9));
      for (const e of [-1, 1]) { P.push(...add(pts[i], s, e * w / 2)); const nn = norm(add(out[i], s, e * 0.55)); N.push(...nn); T.push(v + (e > 0 ? 0.245 : 0.005), t * 0.98); C.push(col.r, col.g, col.b); Wt.push(t * t * L / 0.25); } if (i < SEG) { const b = base + i * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } }
  }
  const ring = (n, f) => { for (let i = 0; i < n; i++) f((i + R()) / n * 2 * Math.PI - Math.PI); };
  ring(44, a => { if (Math.abs(a) > 1.2) card(a, RR(0.02, 0.07), RR(0.14, 0.20), RR(0.022, 0.032), 0.006, 0, 0.007, 0.006); });          // 底層
  ring(62, a => card(a, RR(0.09, 0.108), RR(0.19, 0.245), RR(0.024, 0.036), 0.011, Math.abs(a) < 1.1, 0.011, RR(0, 0.014)));                      // 中層
  ring(70, a => card(a, RR(0.111, 0.1177), RR(0.16, 0.265), RR(0.022, 0.034), RR(0.014, 0.022), Math.abs(a) < 1.25, 0.013, RR(0, 0.022)));                    // 表層
  ring(34, a => card(a, RR(0.085, 0.116), RR(0.15, 0.28), RR(0.007, 0.012), RR(0.022, 0.030), Math.abs(a) < 1.25, 0.017, RR(0.005, 0.03)));       // 浮在外面的散髮，打破頭盔似的輪廓
  for (const s of [1, -1]) for (let i = 0; i < 16; i++) card(s * (i < 5 ? RR(0.01, 0.12) : RR(0.04, 0.55)), RR(0.092, 0.114), RR(0.15, 0.21), RR(0.016, 0.026), RR(0.011, 0.020), 1, 0.010, 0.008); // 中分瀏海
  for (const s of [1, -1]) for (let i = 0; i < 8; i++) card(s * RR(0.0, 0.30), RR(0.080, 0.090), RR(0.13, 0.19), RR(0.016, 0.024), RR(0.008, 0.013), 1, 0.008, 0.006); // 髮際線前緣，蓋住分線的頭皮
  const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', P, 3], ['normal', N, 3], ['uv', T, 2], ['color', C, 3], ['wt', Wt, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setIndex(I);
  const hmat = new THREE.MeshStandardMaterial({ map: hm, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.34 });
  hmat.onBeforeCompile = s => { Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float wt;uniform vec3 wind;uniform float ht;').replace('#include <begin_vertex>', 'vec3 transformed=position+wt*(wind+.010*vec3(sin(ht*9.+position.z*40.),sin(ht*7.+position.x*30.)*.4,sin(ht*8.+position.x*35.)));');
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 geometryNormal=normal;')
      .replace('#include <emissivemap_fragment>', 'float rimK=pow(1.-saturate(abs(dot(normal,normalize(vViewPosition)))),2.);totalEmissiveRadiance+=diffuseColor.rgb*(vec3(.10,.075,.05)+rimK*vec3(.22,.15,.09));'); };   // 用頭型的法線打光，整頂頭髮才會柔和
  // 頭皮：髮際線以上的底色，避免從髮絲縫隙看到皮膚
  const line = a0 => { const a = Math.abs(a0), j = 0.0012 * Math.sin(a0 * 9) + 0.0006 * Math.sin(a0 * 23 + 1); return j + ( a < 0.9 ? 0.080 - 0.012 * smooth(0.3, 0.9, a) : a < 1.5 ? lerp(0.068, -0.012, smooth(0.9, 1.35, a)) : lerp(-0.012, -0.055, smooth(1.5, 2.3, a))); };
  const cap = new THREE.Mesh(shell((a, y) => { const l = line(a), k = smooth(l - 0.006, l + 0.022, y); return surf(a, y, lerp(-0.004, 0.0065, k) + 0.0045 * smooth(0.085, 0.108, y)); }, () => [0, 0], 48, 64), new THREE.MeshStandardMaterial({ color: lin(0x452a1a), roughness: 0.95 }));
  const hair = new THREE.Mesh(g, hmat); hair.frustumCulled = false; head.add(cap, hair);
  return { head, uni };
};
