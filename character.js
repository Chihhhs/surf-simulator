/* 衝浪者的頭：單一曲面的臉（五官畫在皮膚貼圖上）＋ hair cards 中長捲髮。座標：+x 臉的方向，+y 頭頂，單位公尺。 */
const makeHead = () => {
  const { clamp, lerp, smooth, norm, cross, add, mul } = Surf;
  let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647, RR = (a, b) => a + (b - a) * R();
  const G2 = (v, c, w) => Math.exp(-(((v - c) / w) ** 2));
  const curve = K => y => { let i = 0; while (i < K.length - 2 && y < K[i + 1][0]) i++; const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)], f = clamp((b[0] - y) / (b[0] - c[0]), 0, 1), h = b[0] - c[0], m1 = (c[1] - a[1]) / ((a[0] - c[0]) || 1) * h, m2 = (d[1] - b[1]) / ((b[0] - d[0]) || 1) * h, f2 = f * f, f3 = f2 * f; return Math.max(0, (2 * f3 - 3 * f2 + 1) * b[1] + (f3 - 2 * f2 + f) * m1 + (-2 * f3 + 3 * f2) * c[1] + (f3 - f2) * m2); };
  // 各高度的前緣、後緣與半寬（側面與正面輪廓）
  const F = curve([[0.118, 0], [0.113, 0.034], [0.098, 0.066], [0.075, 0.084], [0.05, 0.0915], [0.03, 0.0945], [0.014, 0.0885], [-0.01, 0.0885], [-0.035, 0.0890], [-0.055, 0.0905], [-0.071, 0.0850], [-0.086, 0.0895], [-0.099, 0.0865], [-0.107, 0.070], [-0.112, 0]]);
  const B = curve([[0.118, 0], [0.113, 0.040], [0.098, 0.074], [0.075, 0.093], [0.04, 0.101], [0.0, 0.094], [-0.03, 0.074], [-0.05, 0.050], [-0.07, 0.022], [-0.09, 0.004], [-0.112, 0]]);
  const W = curve([[0.118, 0], [0.113, 0.031], [0.098, 0.053], [0.075, 0.067], [0.045, 0.0725], [0.015, 0.0715], [-0.012, 0.0705], [-0.035, 0.0640], [-0.055, 0.0590], [-0.072, 0.0530], [-0.087, 0.0400], [-0.100, 0.0260], [-0.108, 0.013], [-0.112, 0]]);
  const surf = (az, y, off = 0) => {
    const c = Math.cos(az), s = Math.sin(az), f = c > 0, n = f ? lerp(2.35, 2.0, smooth(-0.05, -0.1, y)) : 2.1, k = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n);
    let x = c * k * (f ? F(y) : B(y)), z = s * k * W(y); const a = Math.abs(z);
    if (x > 0.02) {
      const eye = G2(y, 0.012, 0.012) * G2(a, 0.031, 0.017); x -= eye * 0.0085; x += G2(y, 0.0105, 0.0062) * G2(a, 0.031, 0.0125) * 0.0045;                    // 眼窩、眼球
      x += G2(y, 0.030, 0.007) * G2(a, 0.026, 0.02) * 0.0035;                                                                                      // 眉骨
      const h = y > -0.027 ? 0.0235 * smooth(0.024, -0.027, y) ** 0.8 : 0.0235 * smooth(-0.0415, -0.028, y), w = lerp(0.0062, 0.0098, smooth(0.01, -0.027, y)); x += h * Math.exp(-((a / w) ** 2.4));  // 鼻樑與鼻尖
      x += 0.0085 * G2(y, -0.0295, 0.0065) * G2(a, 0.0125, 0.0055);                                                                                 // 鼻翼
      x += 0.0042 * G2(y, -0.0535, 0.0042) * smooth(0.026, 0.006, a) + 0.0050 * G2(y, -0.0625, 0.0048) * smooth(0.022, 0.004, a) - 0.0022 * G2(y, -0.0578, 0.0014) * smooth(0.027, 0.01, a); // 上下唇
      const cb = G2(y, -0.012, 0.012) * G2(a, 0.054, 0.012); x += cb * 0.0055; z += Math.sign(z) * cb * 0.0025;                                                // 顴骨
      const ho = G2(y, -0.045, 0.017) * G2(a, 0.049, 0.013); x -= ho * 0.0075; z -= Math.sign(z) * ho * 0.0045;                                                // 臉頰凹陷
    }
    const jw = G2(y, -0.071, 0.012) * smooth(-0.02, 0.012, x) * smooth(0.06, 0.03, x) * smooth(0.035, 0.05, a); z += Math.sign(z) * jw * 0.0045;                // 下顎角
    const l = Math.hypot(x, z) || 1; return [x + x / l * off, y + (y > 0.06 ? off * smooth(0.06, 0.118, y) : 0), z + z / l * off];
  };
  const NR = 96, NC = 128, az = i => { const a = (i / NC - 0.5) * 2 * Math.PI; return a - 0.5 * Math.sin(a); }, yy = j => 0.003 + 0.115 * Math.cos(j / NR * Math.PI);
  function shell(pt, uv) {
    const P = [], T = [], I = []; for (let j = 0; j <= NR; j++) for (let i = 0; i <= NC; i++) { const p = pt(az(i), yy(j)); P.push(...p); T.push(...uv(p)); if (i < NC && j < NR) { const k = j * (NC + 1) + i; I.push(k, k + 1, k + NC + 1, k + 1, k + NC + 2, k + NC + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.computeVertexNormals();
    const n = g.attributes.normal; for (let j = 0; j <= NR; j++) { const a = j * (NC + 1), b = a + NC, v = norm([n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)]); n.setXYZ(a, ...v); n.setXYZ(b, ...v); } return g;
  }

  // ---- 皮膚貼圖：正面投影 ----
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const c = cv.getContext('2d'), X = z => 512 + z / 0.17 * 1024, Yp = y => 512 - y / 0.24 * 1024, sx = 1024 / 0.17, sy = 1024 / 0.24;
  c.fillStyle = '#c08a66'; c.fillRect(0, 0, 1024, 1024);
  const blob = (z, y, rz, ry, col, al) => { c.save(); c.translate(X(z), Yp(y)); c.scale(rz * sx, ry * sy); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, col + Math.round(al * 255).toString(16).padStart(2, '0')); g.addColorStop(1, col + '00'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fill(); c.restore(); };
  blob(0, 0.06, 0.06, 0.035, '#d2a07a', 0.6); blob(0, -0.02, 0.014, 0.03, '#d3987a', 0.6);
  for (const s of [1, -1]) { blob(s * 0.045, -0.014, 0.024, 0.016, '#c4704f', 0.35); blob(s * 0.05, -0.012, 0.018, 0.009, '#dcab86', 0.5); blob(s * 0.053, -0.045, 0.02, 0.022, '#8d5a3f', 0.6); blob(s * 0.031, 0.016, 0.021, 0.013, '#96603f', 0.55); blob(s * 0.018, -0.002, 0.008, 0.02, '#9c664a', 0.35); }
  blob(0, -0.088, 0.055, 0.032, '#7d5a45', 0.42); blob(0, -0.046, 0.026, 0.009, '#7d5a45', 0.30); blob(0, -0.072, 0.017, 0.006, '#85543c', 0.5); blob(0, -0.0385, 0.014, 0.005, '#7a4630', 0.6);
  const path = (pts, close) => { c.beginPath(); c.moveTo(X(pts[0][0]), Yp(pts[0][1])); for (let i = 1; i < pts.length - 1; i += 2) c.quadraticCurveTo(X(pts[i][0]), Yp(pts[i][1]), X(pts[i + 1][0]), Yp(pts[i + 1][1])); if (close) c.closePath(); };
  for (const s of [1, -1]) {
    const e = [[s * 0.0185, 0.0085], [s * 0.026, 0.0170], [s * 0.034, 0.0150], [s * 0.041, 0.0135], [s * 0.0438, 0.0098], [s * 0.034, 0.0040], [s * 0.0185, 0.0085]];
    c.save(); path(e, 1); c.fillStyle = '#ddd3c8'; c.fill(); c.clip(); const ix = X(s * 0.0305), iy = Yp(0.0108);
    c.save(); c.translate(ix, iy); c.scale(1, sy / sx); const g = c.createRadialGradient(0, 0, 4, 0, 0, 0.0060 * sx); g.addColorStop(0, '#7a4a26'); g.addColorStop(0.7, '#4c2c17'); g.addColorStop(1, '#1f120b'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 0.0060 * sx, 0, 7); c.fill(); c.fillStyle = '#080504'; c.beginPath(); c.arc(0, 0, 0.0026 * sx, 0, 7); c.fill(); c.restore();
    const sh = c.createLinearGradient(0, Yp(0.017), 0, Yp(0.009)); sh.addColorStop(0, '#2a1810cc'); sh.addColorStop(1, '#2a181000'); c.fillStyle = sh; c.fillRect(X(s * 0.031) - 90, Yp(0.02), 180, 60); c.fillStyle = '#ffffffdd'; c.beginPath(); c.arc(ix + 7, iy - 7, 3.6, 0, 7); c.fill(); c.restore();
    c.lineCap = 'round'; c.strokeStyle = '#1b100a'; c.lineWidth = 6; path(e.slice(0, 5)); c.stroke(); c.strokeStyle = '#6b402c99'; c.lineWidth = 3; path([e[4], e[5], e[6]]); c.stroke(); c.strokeStyle = '#6b402caa'; c.lineWidth = 3.5; path([[s * 0.019, 0.0145], [s * 0.030, 0.0215], [s * 0.0455, 0.0135]]); c.stroke();
    for (let i = 0; i < 260; i++) { const t = R(), bx = lerp(0.0125, 0.0505, t), cy = 0.0258 + 0.0060 * Math.sin(Math.min(1, t * 1.35) * 1.9) - 0.0075 * smooth(0.62, 1, t), th = 0.0034 * (1 - 0.72 * smooth(0.45, 1, t)) * (0.6 + 0.4 * smooth(0, 0.12, t)), y0 = cy + RR(-1, 1) * th, an = lerp(1.15, -0.25, smooth(0, 0.55, t)) + RR(-0.25, 0.25), l = 0.0055; c.strokeStyle = `rgba(${32 + 22 * R() | 0},${19 + 12 * R() | 0},12,${RR(0.45, 0.85)})`; c.lineWidth = RR(1.4, 2.6); c.beginPath(); c.moveTo(X(s * bx), Yp(y0)); c.lineTo(X(s * (bx + Math.cos(an) * l)), Yp(y0 + Math.sin(an) * l)); c.stroke(); }
    c.fillStyle = '#4a2416cc'; c.beginPath(); c.ellipse(X(s * 0.0072), Yp(-0.0362), 0.0042 * sx, 0.0017 * sy, s * -0.25, 0, 7); c.fill(); c.strokeStyle = '#8a523a88'; c.lineWidth = 4; path([[s * 0.0185, -0.024], [s * 0.021, -0.031], [s * 0.0165, -0.036]]); c.stroke();
  }
  path([[-0.0245, -0.0578], [-0.012, -0.0505], [-0.0045, -0.0497], [0, -0.0520], [0.0045, -0.0497], [0.012, -0.0505], [0.0245, -0.0578], [0, -0.0592], [-0.0245, -0.0578]], 1); c.fillStyle = '#9c5644'; c.fill();
  path([[-0.0235, -0.0580], [0, -0.0585], [0.0235, -0.0580], [0.0, -0.0755], [-0.0235, -0.0580]], 1); c.fillStyle = '#b0685393'; c.fill(); c.strokeStyle = '#4d2219'; c.lineWidth = 4; path([[-0.0255, -0.0572], [-0.008, -0.0592], [0, -0.0580], [0.008, -0.0592], [0.0255, -0.0572]]); c.stroke();
  for (let i = 0; i < 5200; i++) { const z = RR(-0.075, 0.075), y = RR(-0.115, -0.03), a = Math.abs(z), k = Math.max(smooth(-0.066, -0.08, y + (a - 0.03) * -0.55), y < -0.041 && y > -0.05 && a < 0.027 ? 0.8 : 0) * (y > -0.069 && y < -0.049 && a < 0.026 ? 0 : 1); if (R() < k * 0.75) { c.fillStyle = `rgba(45,28,18,${RR(0.15, 0.42)})`; c.fillRect(X(z), Yp(y), 1.6, RR(2, 4)); } }
  for (let i = 0; i < 1500; i++) { const z = RR(-0.066, 0.066), y = 0.080 - 0.9 * z * z + RR(-0.006, 0.02); c.strokeStyle = `rgba(52,32,21,${RR(0.15, 0.5)})`; c.lineWidth = RR(1.5, 3); c.beginPath(); c.moveTo(X(z), Yp(y)); c.lineTo(X(z * 1.12 + RR(-0.002, 0.002)), Yp(y + 0.012)); c.stroke(); }   // 髮際線碎髮
  const map = new THREE.CanvasTexture(cv); map.encoding = THREE.sRGBEncoding; map.anisotropy = 4;
  const head = new THREE.Mesh(shell((a, y) => surf(a, y), p => [clamp(p[0] > 0.004 ? 0.5 + p[2] / 0.17 : 0.5 + Math.sign(p[2]) * 0.47, 0, 1), 0.5 + p[1] / 0.24]), new THREE.MeshStandardMaterial({ map, roughness: 0.72 }));

  // ---- 頭髮貼圖：灰階髮絲＋alpha，4 種髮束並排 ----
  const hc = document.createElement('canvas'); hc.width = 512; hc.height = 512; const h = hc.getContext('2d');
  for (let v = 0; v < 4; v++) for (let i = 0; i < 95; i++) { const cx = v * 128 + 64, r0 = RR(-1, 1), w0 = r0 * 50, end = lerp(0.62, 1, R()) * (1 - 0.18 * Math.abs(r0)) * 512, ph = v + RR(-0.35, 0.35), am = RR(5, 9), g = 105 + 150 * R() | 0; h.strokeStyle = `rgb(${g},${g},${g})`; h.lineWidth = RR(2.2, 4.4); h.lineCap = 'round'; h.beginPath();
    for (let y = 0; y <= end; y += 12) { const t = y / 512, x = cx + w0 * (1 - 0.35 * smooth(0.5, 1, t)) + Math.sin(ph + t * 21) * am * 1.25 * smooth(0.05, 0.35, t); y ? h.lineTo(x, y) : h.moveTo(x, y); } h.stroke(); }
  const hm = new THREE.CanvasTexture(hc); hm.encoding = THREE.sRGBEncoding; hm.anisotropy = 4; hm.flipY = false;
  const lin = x => new THREE.Color(x).convertSRGBToLinear(), dark = lin(0x4a2f20), mid = lin(0x7a4f30), tip = lin(0xc48c52), uni = { wind: { value: new THREE.Vector3() }, ht: { value: 0 } };
  const P = [], N = [], T = [], C = [], Wt = [], I = [], SEG = 30;
  const rad0 = a => { const q = surf(a, 0.02); return Math.hypot(q[0], q[2]); };
  function card(a0, y0, L, width, off, part, curl) {
    let a = a0, y = y0; const pts = [], out = [], sg = Math.sign(a0) || 1, ph = R() * 6.28, tn = L / RR(0.050, 0.068), k = RR(0.80, 1.0), a1 = part ? sg * RR(1.05, 1.45) : a0 + RR(-0.12, 0.12); let hang = 0;
    for (let i = 0; i <= SEG; i++) { const t = i / SEG, q = surf(a, y > -0.105 ? y : -0.105, off), r = Math.hypot(q[0], q[2]) || 1e-4, want = y < 0.02 ? (rad0(a) + off) * lerp(1, k, smooth(0.02, -0.09, y)) * (1 + 0.10 * smooth(-0.06, -0.13, y)) : r, m = Math.max(1, want / r), d = [Math.cos(a), 0, Math.sin(a)], wv = curl * smooth(0.10, 0.45, t);
      const o = norm([q[0] / r, y > 0.05 ? smooth(0.04, 0.115, y) * 2.2 : 0.12, q[2] / r]); pts.push([(y < 0.02 ? q[0] * m : q[0]) + d[0] * Math.sin(ph + t * tn * 6.28) * wv - d[2] * Math.cos(ph + t * tn * 6.28) * wv, (y < -0.105 ? y : q[1]), (y < 0.02 ? q[2] * m : q[2]) + d[2] * Math.sin(ph + t * tn * 6.28) * wv + d[0] * Math.cos(ph + t * tn * 6.28) * wv]); out.push(o);
      let go = L / SEG; while (go > 0) { const n0 = surf(a, Math.max(y, -0.1), off), dy = y > 0.1 ? 0.0006 : 0.002; y -= dy; if (part) a += (a1 - a) * (y > 0.02 ? dy * 24 : 0.02); const n1 = surf(a, Math.max(y, -0.1), off); go -= y > 0.02 ? Math.max(dy, Math.hypot(n1[0] - n0[0], dy, n1[2] - n0[2])) : dy; } }
    const base = P.length / 3, v = (R() * 4 | 0) * 0.25, tone = R(); for (let i = 0; i <= SEG; i++) { const t = i / SEG, tg = norm(add(pts[Math.min(SEG, i + 1)], pts[Math.max(0, i - 1)], -1)), s = norm(cross(tg, out[i])), w = width * (0.75 + 0.35 * Math.sin(t * 2.6)), col = new THREE.Color().lerpColors(dark, mid, clamp(smooth(0, 0.5, t) * 0.8 + tone * 0.35, 0, 1)).lerp(tip, smooth(0.45, 1, t) * (0.25 + 0.6 * tone));
      for (const e of [-1, 1]) { P.push(...add(pts[i], s, e * w / 2)); const nn = norm(add(out[i], s, e * 0.45)); N.push(...nn); T.push(v + (e > 0 ? 0.245 : 0.005), t * 0.98); C.push(col.r, col.g, col.b); Wt.push(t * t * L / 0.25); } if (i < SEG) { const b = base + i * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } }
  }
  const ring = (n, f) => { for (let i = 0; i < n; i++) f((i + R()) / n * 2 * Math.PI - Math.PI); };
  ring(46, a => { if (Math.abs(a) > 1.2) card(a, RR(0.02, 0.07), RR(0.13, 0.19), RR(0.018, 0.026), 0.006, 0, 0.007); });          // 底層
  ring(64, a => card(a, RR(0.09, 0.108), RR(0.19, 0.25), RR(0.018, 0.027), 0.009, Math.abs(a) < 1.1, 0.0095));                      // 中層
  ring(62, a => card(a, RR(0.111, 0.1165), RR(0.15, 0.26), RR(0.016, 0.025), RR(0.011, 0.016), Math.abs(a) < 1.25, 0.010));                    // 表層
  for (const s of [1, -1]) for (let i = 0; i < 13; i++) card(s * RR(0.04, 0.55), RR(0.090, 0.113), RR(0.15, 0.21), RR(0.013, 0.021), RR(0.008, 0.015), 1, 0.008); // 中分瀏海
  const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', P, 3], ['normal', N, 3], ['uv', T, 2], ['color', C, 3], ['wt', Wt, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setIndex(I);
  const hmat = new THREE.MeshStandardMaterial({ map: hm, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, alphaTest: 0.34 });
  hmat.onBeforeCompile = s => { Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float wt;uniform vec3 wind;uniform float ht;').replace('#include <begin_vertex>', 'vec3 transformed=position+wt*(wind+.010*vec3(sin(ht*9.+position.z*40.),sin(ht*7.+position.x*30.)*.4,sin(ht*8.+position.x*35.)));');
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 geometryNormal=normal;'); };   // 用頭型的法線打光，整頂頭髮才會柔和
  // 頭皮：髮際線以上的底色，避免從髮絲縫隙看到皮膚
  const line = a0 => { const a = Math.abs(a0), j = 0.0022 * Math.sin(a0 * 23) + 0.0016 * Math.sin(a0 * 41 + 1); return j + ( a < 0.9 ? 0.080 - 0.012 * smooth(0.3, 0.9, a) : a < 1.5 ? lerp(0.068, -0.012, smooth(0.9, 1.35, a)) : lerp(-0.012, -0.055, smooth(1.5, 2.3, a))); };
  const cap = new THREE.Mesh(shell((a, y) => { const l = line(a), k = smooth(l - 0.006, l + 0.022, y); return surf(a, y, lerp(-0.004, 0.0065, k) + 0.0045 * smooth(0.085, 0.108, y)); }, () => [0, 0]), new THREE.MeshStandardMaterial({ color: lin(0x3a2418), roughness: 0.95 }));
  const hair = new THREE.Mesh(g, hmat); hair.frustumCulled = false; head.add(cap, hair);
  return { head, uni };
};
