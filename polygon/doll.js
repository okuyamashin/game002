// ポリゴン人形のエンジン（形・骨格・振り付け・布・描画）。dance.html と duo.html で共有する
'use strict';
// ------------------------------------------------------------
//  ライブラリなし・WebGLなし。画素を1つずつ自分で塗る3D。
//  頂点 → 行列 → 透視投影 → 三角形塗りつぶし（Zバッファ）
// ------------------------------------------------------------
let W, H, F;                      // 描画解像度と焦点距離（切り替え可能）
const NEAR = 0.05;                // これより手前は切り取る
let SMOOTH = false;
let SEG = 1;                      // 断面の角数の倍率（1: 6〜8角形）               // false: フラット / true: グーロー

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
let img, pix, zb;
function setRes(w, h) {
  W = w; H = h; F = H * 1.15;                     // 画角は解像度によらず同じ
  cv.width = W; cv.height = H;
  img = ctx.createImageData(W, H);
  pix = new Uint32Array(img.data.buffer);       // 1画素 = 32bit (ABGR)
  zb = new Float32Array(W * H);                 // Zバッファ（1/z を保存、大きいほど手前）
  cv.style.imageRendering = W <= 320 ? 'pixelated' : 'auto';
}
setRes(320, 240);
const pack = (r, g, b) => 0xff000000 | (b << 16) | (g << 8) | r;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---------- 4x4 行列（行優先、列ベクトルに掛ける） ----------
const M = {
  id: () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
  mul(a, b) {
    const o = new Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
      o[r*4+c] = a[r*4]*b[c] + a[r*4+1]*b[4+c] + a[r*4+2]*b[8+c] + a[r*4+3]*b[12+c];
    return o;
  },
  tr: (x, y, z) => [1,0,0,x, 0,1,0,y, 0,0,1,z, 0,0,0,1],
  rx(a) { const c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,-s,0, 0,s,c,0, 0,0,0,1]; },
  ry(a) { const c = Math.cos(a), s = Math.sin(a); return [c,0,s,0, 0,1,0,0, -s,0,c,0, 0,0,0,1]; },
  rz(a) { const c = Math.cos(a), s = Math.sin(a); return [c,-s,0,0, s,c,0,0, 0,0,1,0, 0,0,0,1]; },
};
const I4 = M.id();

// ---------- 形を作る（すべてコードで頂点を生成） ----------
// 凸形状の三角形を、中心から外向きになるよう向きをそろえる
function orient(tris) {
  let cx = 0, cy = 0, cz = 0, n = 0;
  for (const t of tris) for (let i = 0; i < 9; i += 3) { cx += t[i]; cy += t[i+1]; cz += t[i+2]; n++; }
  cx /= n; cy /= n; cz /= n;
  const out = [];
  for (const t of tris) {
    const ax = t[3]-t[0], ay = t[4]-t[1], az = t[5]-t[2], bx = t[6]-t[0], by = t[7]-t[1], bz = t[8]-t[2];
    const nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx;
    if (nx*nx + ny*ny + nz*nz < 1e-14) continue;
    const mx = (t[0]+t[3]+t[6])/3-cx, my = (t[1]+t[4]+t[7])/3-cy, mz = (t[2]+t[5]+t[8])/3-cz;
    out.push(nx*mx + ny*my + nz*mz < 0 ? [t[0],t[1],t[2], t[6],t[7],t[8], t[3],t[4],t[5]] : t);
  }
  return out;
}
// 回転体（輪切りの半径リストを n 角形でつなぐ）。腕・脚・胴・頭すべてこれ
function lathe(prof, n, o = {}) {
  const sx = o.sx || 1, sz = o.sz || 1, ox = o.ox || 0, oy = o.oy || 0, oz = o.oz || 0, ph = Math.PI / n;
  const ring = prof.map(([r, y]) => {
    const a = [];
    for (let k = 0; k < n; k++) { const t = ph + k * 2 * Math.PI / n; a.push([ox + Math.cos(t)*r*sx, oy + y, oz + Math.sin(t)*r*sz]); }
    return a;
  });
  const T = [], q = (a, b, c) => T.push([...a, ...b, ...c]);
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = ring[i][k], b = ring[i][(k+1)%n], c = ring[i+1][(k+1)%n], d = ring[i+1][k];
    q(a, b, c); q(a, c, d);
  }
  for (const idx of [0, ring.length - 1]) if (prof[idx][0] > 0) {
    const ctr = [ox, oy + prof[idx][1], oz];
    for (let k = 0; k < n; k++) q(ctr, ring[idx][k], ring[idx][(k+1)%n]);
  }
  return orient(T);
}
function box(x0, x1, y0, y1, z0, z1) {
  const p = i => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
  const T = [];
  for (const f of [[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]]) {
    const [a, b, c, d] = f.map(p); T.push([...a, ...b, ...c], [...a, ...c, ...d]);
  }
  return orient(T);
}
// 断面をつなぐ形（足用）。secs: [z, 幅, 甲の高さ]、底は y0 で平ら
function loft(secs, y0) {
  const ring = secs.map(([z, w, top]) => {
    const h = top - y0;
    return [[-w/2, y0, z], [w/2, y0, z], [w/2, y0 + h*0.45, z], [w*0.3, top, z], [-w*0.3, top, z], [-w/2, y0 + h*0.45, z]];
  });
  const T = [], q = (a, b, c) => T.push([...a, ...b, ...c]), n = 6;
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = ring[i][k], b = ring[i][(k+1)%n], c = ring[i+1][(k+1)%n], d = ring[i+1][k];
    q(a, b, c); q(a, c, d);
  }
  for (const r of [ring[0], ring[ring.length - 1]]) for (let k = 1; k < n - 1; k++) q(r[0], r[k], r[k+1]);
  return orient(T);
}
// 三角形リスト + 色 → 描画用の配列（面法線も前計算）
function mk(T, C) {
  const v = new Float32Array(T.length * 9), n = new Float32Array(T.length * 3);
  T.forEach((t, i) => {
    v.set(t, i * 9);
    const ax = t[3]-t[0], ay = t[4]-t[1], az = t[5]-t[2], bx = t[6]-t[0], by = t[7]-t[1], bz = t[8]-t[2];
    let nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx; const l = Math.hypot(nx, ny, nz) || 1;
    n[i*3] = nx/l; n[i*3+1] = ny/l; n[i*3+2] = nz/l;
  });
  // グーロー用の頂点法線：同じ位置を共有する面の法線を平均する。
  // ただし向きが 70° 以上違う面（箱の角、ふた）は混ぜず、角は角のまま残す
  const vn = new Float32Array(T.length * 9), map = new Map();
  const key = (t, c) => Math.round(t[c*3] * 1e4) + ',' + Math.round(t[c*3+1] * 1e4) + ',' + Math.round(t[c*3+2] * 1e4);
  T.forEach((t, i) => { for (let c = 0; c < 3; c++) { const k = key(t, c); if (!map.has(k)) map.set(k, []); map.get(k).push(i); } });
  T.forEach((t, i) => {
    for (let c = 0; c < 3; c++) {
      let sx = 0, sy = 0, sz = 0;
      for (const j of map.get(key(t, c))) {
        if (n[i*3]*n[j*3] + n[i*3+1]*n[j*3+1] + n[i*3+2]*n[j*3+2] < 0.34) continue;
        sx += n[j*3]; sy += n[j*3+1]; sz += n[j*3+2];
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      vn[i*9+c*3] = sx/l; vn[i*9+c*3+1] = sy/l; vn[i*9+c*3+2] = sz/l;
    }
  });
  return { v, n, vn, c: C };
}

// ---------- 骨格（親子関係と、親からの位置） ----------
const JOINTS = [
  ['root',   null,     [0, 0.95, 0]],
  // 骨盤：体の中心(root)の下にあり、脚と背骨はここにぶら下がる。前後に傾く・ひねる・左右に持ち上がる
  ['pelvis', 'root',   [0, 0, 0]],
  ['spine',  'pelvis', [0, 0.08, 0]],
  ['chest',  'spine',  [0, 0.22, 0]],
  ['neck',   'chest',  [0, 0.29, 0]],
  ['head',   'neck',   [0, 0.07, 0]],
  // 鎖骨（肩甲帯）：首の付け根の前から肩先まで。ここが上下・前後に動くので、肩が開いたり閉じたりする
  ['clavL',  'chest',  [ 0.03, 0.255, 0.03]], ['clavR', 'chest', [-0.03, 0.255, 0.03]],
  ['armL',   'clavL',  [ 0.16, -0.035, -0.03]], ['foreL', 'armL', [0, -0.29, 0]], ['handL', 'foreL', [0, -0.25, 0]],
  ['armR',   'clavR',  [-0.16, -0.035, -0.03]], ['foreR', 'armR', [0, -0.29, 0]], ['handR', 'foreR', [0, -0.25, 0]],
  // 手：4本の指は1枚にそろえて2関節、親指も2関節。腕を下ろすと手のひらは体の内側（L は -x、R は +x）を向く
  ['fingL', 'handL', [0, -0.085, 0]], ['fing2L', 'fingL', [0, -0.045, 0]], ['thumbL', 'handL', [-0.008, -0.022, 0.03]], ['thumb2L', 'thumbL', [0, -0.04, 0]],
  ['fingR', 'handR', [0, -0.085, 0]], ['fing2R', 'fingR', [0, -0.045, 0]], ['thumbR', 'handR', [ 0.008, -0.022, 0.03]], ['thumb2R', 'thumbR', [0, -0.04, 0]],
  ['thighL', 'pelvis', [ 0.1, -0.04, 0]], ['shinL', 'thighL', [0, -0.43, 0]], ['footL', 'shinL', [0, -0.42, 0]],
  ['thighR', 'pelvis', [-0.1, -0.04, 0]], ['shinR', 'thighR', [0, -0.43, 0]], ['footR', 'shinR', [0, -0.42, 0]],
];

// ---------- 頭：前後で形の違う断面を積む ----------
// 輪 = [高さ y, 半幅, 後ろ端 z, 前端 z]。頭の関節（首の上端）が原点、前が +z
const HEAD_RINGS = [
  [-0.045, 0.024, 0.05, 0.088],    // あご先の下
  [-0.02,  0.05,  0.0,  0.1],      // あご
  [ 0.02,  0.068, -0.04, 0.106],   // 口・えら
  [ 0.06,  0.075, -0.075, 0.11],   // 鼻の付け根・頬
  [ 0.1,   0.079, -0.09, 0.108],   // 目
  [ 0.14,  0.08,  -0.096, 0.104],  // 額
  [ 0.18,  0.074, -0.091, 0.09],   // 頭頂の手前（後頭部が張る）
  [ 0.215, 0.054, -0.07, 0.058],
  [ 0.237, 0.024, -0.034, 0.022],  // 頭のてっぺん
];
// 髪：前は額より内側から始めて生え際を作り、後ろはえりあしまで下ろす
const HAIR_RINGS = [
  [0.03,  0.081, -0.088, -0.02],
  [0.08,  0.087, -0.102, 0.03],
  [0.13,  0.087, -0.106, 0.084],
  [0.17,  0.084, -0.101, 0.1],
  [0.21,  0.067, -0.082, 0.078],
  [0.245, 0.035, -0.046, 0.036],
];
const HAIR_BOB = [[-0.035, 0.07, -0.08, -0.035], [0.0, 0.08, -0.092, -0.028]];   // 女性寄り：えりあしを覆うボブ
const NOSE = [0, 0.108, 0.104, -0.017, 0.06, 0.106, 0, 0.066, 0.134, 0.017, 0.06, 0.106];   // 4頂点の三角すい
const FACE = [40, 26, 24];
const shade = (c, k) => c.map(v => v * k | 0);
// Catmull-Rom で数値の並びの間を補う（角数を上げたとき縦方向も丸める）
function crResample(list, seg) {
  if (seg <= 1) return list;
  const out = [];
  for (let i = 0; i < list.length - 1; i++) {
    const p0 = list[Math.max(0, i - 1)], p1 = list[i], p2 = list[i + 1], p3 = list[Math.min(list.length - 1, i + 2)];
    for (let s = 0; s < seg; s++) {
      const t = s / seg, t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, j) => 0.5 * (2*p1[j] + (-p0[j] + p2[j])*t + (2*p0[j] - 5*p1[j] + 4*p2[j] - p3[j])*t2 + (-p0[j] + 3*p1[j] - 3*p2[j] + p3[j])*t3)));
    }
  }
  out.push(list[list.length - 1]);
  return out;
}
// 輪を積んで閉じた形にする。断面は超楕円で、前半分は ef、後ろ半分は eb の丸さ（大きいほど平ら）
function ringStack(rings, ef, eb) {
  const n = 12 * SEG, R = crResample(rings, SEG);
  const pw = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
  const ring = R.map(([y, w, z0, z1]) => {
    const zc = (z0 + z1) / 2, hd = (z1 - z0) / 2, a = [];
    for (let k = 0; k < n; k++) {
      const t = k * TAU / n, c = Math.cos(t), s = Math.sin(t), e = s >= 0 ? ef : eb;
      a.push([w * pw(c, e), y, zc + hd * pw(s, e)]);
    }
    return a;
  });
  const T = [], q = (a, b, c) => T.push([...a, ...b, ...c]);
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = ring[i][k], b = ring[i][(k + 1) % n], c = ring[i + 1][(k + 1) % n], d = ring[i + 1][k];
    q(a, b, c); q(a, c, d);
  }
  for (const i of [0, ring.length - 1]) {
    const [y, , z0, z1] = R[i], ctr = [0, y, (z0 + z1) / 2];
    for (let k = 0; k < n; k++) q(ctr, ring[i][k], ring[i][(k + 1) % n]);
  }
  return orient(T);
}

// ---------- 頭キット：頭だけ別の細かさで作る網目（差し替え可能） ----------
// 縦は rows の段（角数 S で曲線補間）、周りは 16×SEG 方向。方向は顔の側に詰めて、後頭部は粗くする。
// rows = [高さ y, 半幅, 後ろ端 z, 前端 z, 前の丸さ, 後ろの丸さ]（丸さは超楕円の指数、大きいほど平ら）。
// bumps = [正面からの角度, 高さ, 角度の広がり, 高さの広がり, 盛り上がり]：左右対称に面を押し出す・へこませる
// 比率は ref/head の資料（Loomis・Fairbanks・頭蓋骨）から：幅 ÷ 高さ ≈ 0.66、奥行き ÷ 高さ ≈ 0.86、目は高さの半分
const HEAD_KITS = {
  male: {
    rows: [
      [-0.048, 0.016, 0.052, 0.088, 2.2, 2.0],   // あご先の下
      [-0.036, 0.040, 0.022, 0.102, 2.4, 2.0],   // あご先
      [-0.016, 0.060, -0.010, 0.107, 2.6, 2.1],  // 下あご
      [ 0.004, 0.070, -0.048, 0.109, 2.8, 2.2],  // えら（下あごの角）
      [ 0.028, 0.074, -0.076, 0.112, 2.8, 2.2],  // 口
      [ 0.052, 0.080, -0.106, 0.112, 2.7, 2.2],  // 鼻の下・後頭部の下
      [ 0.076, 0.086, -0.124, 0.108, 2.6, 2.2],  // 頬骨
      [ 0.098, 0.090, -0.133, 0.106, 2.6, 2.2],  // 目
      [ 0.120, 0.093, -0.137, 0.115, 2.6, 2.2],  // 眉
      [ 0.148, 0.094, -0.136, 0.111, 2.5, 2.2],  // 額
      [ 0.178, 0.090, -0.126, 0.097, 2.4, 2.2],
      [ 0.204, 0.078, -0.106, 0.074, 2.3, 2.2],
      [ 0.226, 0.055, -0.072, 0.040, 2.2, 2.1],
      [ 0.240, 0.020, -0.026, 0.004, 2.0, 2.0],  // 頭のてっぺん
    ],
    bumps: [
      [0.00, 0.120, 0.45, 0.010, 0.005],    // 眉の骨（眉間から左右へ）
      [0.29, 0.097, 0.18, 0.013, -0.009],   // 目のくぼみ
      [0.85, 0.078, 0.30, 0.016, 0.006],    // 頬骨
      [1.10, 0.135, 0.25, 0.020, -0.004],   // こめかみ
      [1.40, 0.002, 0.30, 0.018, 0.006],    // えら
      [0.00, -0.030, 0.28, 0.013, 0.005],   // あご先
      [0.45, 0.040, 0.30, 0.016, -0.003],   // 頬の下（口の横）
    ],
    // 生え際の高さ（正面からの角度ごと）と髪の厚み（生え際 → 頭頂）
    hairline: [[0, 0.170], [0.6, 0.160], [1.0, 0.132], [1.35, 0.120], [1.9, 0.116], [2.25, 0.05], [Math.PI, 0.018]],   // 横は耳の上を回る
    hair: [0.007, 0.016],
    eye: { x0: 0.016, x1: 0.05, y0: 0.093, y1: 0.101 },
    brow: { x0: 0.013, x1: 0.056, y0: 0.115, y1: 0.122 },
    mouth: { w: 0.022, y0: 0.029, y1: 0.035 },
    ear: { y0: 0.055, y1: 0.112, z0: -0.03, z1: 0.012, k: 1 },   // k：耳の開き
    nose: { top: 0.108, tip: 0.062, base: 0.05, out: 0.03, wing: 0.017 },
  },
  // 女性：資料の男女差どおり、眉の骨・えら・あご先を弱め、額は立てて丸く、あごは細く。
  // 目と唇は少し大きく、鼻は小さく。髪は耳を隠してえりあしの下まで（ボブ）
  female: {
    rows: [
      [-0.046, 0.014, 0.050, 0.084, 2.2, 2.0],
      [-0.034, 0.034, 0.024, 0.097, 2.3, 2.0],
      [-0.014, 0.052, -0.008, 0.103, 2.4, 2.1],
      [ 0.006, 0.062, -0.044, 0.106, 2.5, 2.2],
      [ 0.028, 0.068, -0.072, 0.109, 2.5, 2.2],
      [ 0.052, 0.075, -0.100, 0.110, 2.5, 2.2],
      [ 0.076, 0.081, -0.118, 0.107, 2.5, 2.2],
      [ 0.098, 0.085, -0.127, 0.104, 2.5, 2.2],
      [ 0.120, 0.088, -0.131, 0.108, 2.4, 2.2],
      [ 0.148, 0.089, -0.131, 0.108, 2.4, 2.2],
      [ 0.178, 0.086, -0.121, 0.098, 2.3, 2.2],
      [ 0.204, 0.075, -0.102, 0.077, 2.2, 2.2],
      [ 0.226, 0.053, -0.070, 0.043, 2.1, 2.1],
      [ 0.240, 0.020, -0.026, 0.006, 2.0, 2.0],
    ],
    bumps: [
      [0.00, 0.120, 0.45, 0.010, 0.0015],
      [0.29, 0.097, 0.18, 0.013, -0.006],
      [0.85, 0.080, 0.30, 0.016, 0.006],
      [1.10, 0.135, 0.25, 0.020, -0.002],
      [1.40, 0.002, 0.30, 0.018, 0.001],
      [0.00, -0.030, 0.28, 0.013, 0.002],
      [0.45, 0.040, 0.30, 0.016, -0.001],
    ],
    hairline: [[0, 0.172], [0.6, 0.162], [1.0, 0.128], [1.35, 0.09], [1.9, 0.0], [2.25, -0.03], [Math.PI, -0.04]],
    hair: [0.012, 0.02],
    eye: { x0: 0.017, x1: 0.05, y0: 0.092, y1: 0.102 },
    brow: { x0: 0.015, x1: 0.054, y0: 0.117, y1: 0.121 },
    mouth: { w: 0.019, y0: 0.027, y1: 0.036 },
    ear: { y0: 0.058, y1: 0.106, z0: -0.028, z1: 0.01, k: 0.4 },
    nose: { top: 0.105, tip: 0.064, base: 0.053, out: 0.022, wing: 0.014 },
  },
};
// 2つの頭キットを混ぜる（段・こぶ・生え際の数がそろっているので、数を1つずつ線形に）
const lerpDeep = (a, b, t) => typeof a === 'number' ? a + (b - a) * t : Array.isArray(a) ? a.map((v, i) => lerpDeep(v, b[i], t))
  : Object.fromEntries(Object.keys(a).filter(k => k[0] !== '_').map(k => [k, lerpDeep(a[k], b[k] ?? a[k], t)]));
const blendHeads = (A, B, t) => t <= 0 ? A : t >= 1 ? B : lerpDeep(A, B, t);
let HEAD_KIT = HEAD_KITS.male, HEAD_NEW = true;
const HEAD_DIRS = 16, headSeg = () => Math.min(SEG, 2);   // 頭の細かさは体と別：角数 ×4 でも 2 倍まで
// 頭の面の点：段 r の超楕円上、角 φ（0 = +x の横、π/2 = 正面）に、こぶを外向きに足す
function headPoint(kit, r, phi) {
  const [y, w, z0, z1, ef, eb] = r, s = Math.sin(phi), c = Math.cos(phi), e = s >= 0 ? ef : eb;
  const pw = (v, ex) => Math.sign(v) * Math.pow(Math.abs(v), ex);
  const zc = (z0 + z1) / 2, hd = (z1 - z0) / 2, x = w * pw(c, 2 / e), z = zc + hd * pw(s, 2 / e);
  let a = Math.abs(Math.atan2(c, s)), d = 0;     // 正面からの角度 0..π
  for (const [a0, y0, sa, sy, h] of kit.bumps) d += h * Math.exp(-(((a - a0) / sa) ** 2) - ((y - y0) / sy) ** 2);
  // 超楕円の外向き（水平）の向き
  const nx = pw(c, (e - 1) * 2 / e) / Math.max(w, 1e-3), nz = pw(s, (e - 1) * 2 / e) / Math.max(hd, 1e-3), l = Math.hypot(nx, nz) || 1;
  return [x + d * nx / l, y, z + d * nz / l];
}
// 高さ y の段を細かい補間から取り出す
function headRowAt(kit, y) {
  const R = kit._fine || (kit._fine = crResample(kit.rows, 8));
  if (y <= R[0][0]) return R[0];
  for (let i = 1; i < R.length; i++) if (R[i][0] >= y) {
    const a = R[i - 1], b = R[i], t = (y - a[0]) / (b[0] - a[0]);
    return a.map((v, j) => v + (b[j] - v) * t);
  }
  return R[R.length - 1];
}
const headPhis = n => { const out = []; for (let k = 0; k < n; k++) { const u = Math.PI / 2 + k * TAU / n; out.push(u - 0.45 * Math.sin(u - Math.PI / 2)); } return out; };
// 正面側で x に来る点の z（目・眉・口を面に貼る）
function headFrontZ(kit, x, y) {
  const r = headRowAt(kit, y); let best = null;
  for (let i = 0; i <= 96; i++) { const p = headPoint(kit, r, Math.PI / 2 - i / 96 * Math.PI / 2); if (!best || Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p; }
  return best[2];
}
// 網目をつないで閉じる。段の端（あごの下・頭頂）は中心でふさぐ
function gridTris(ring, capLo, capHi) {
  const T = [], q = (a, b, c) => T.push([...a, ...b, ...c]), n = ring[0].length;
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = ring[i][k], b = ring[i][(k + 1) % n], c = ring[i + 1][(k + 1) % n], d = ring[i + 1][k];
    q(a, b, c); q(a, c, d);
  }
  if (capLo) for (let k = 0; k < n; k++) q(capLo, ring[0][(k + 1) % n], ring[0][k]);
  if (capHi) { const L = ring[ring.length - 1]; for (let k = 0; k < n; k++) q(capHi, L[k], L[(k + 1) % n]); }
  return T;
}
function headSkin(kit) {
  const R = crResample(kit.rows, headSeg()), phis = headPhis(HEAD_DIRS * headSeg());
  const ring = R.map(r => phis.map(f => headPoint(kit, r, f)));
  const c = r => [0, r[0], (r[2] + r[3]) / 2];
  return orient(gridTris(ring, c(R[0]), c(R[R.length - 1])));
}
// 髪：同じ網目を生え際から上だけ、頭の中心から外へ厚みぶん持ち上げる（生え際は面に付けて段差をふさぐ）
// 首の付け根より下は頭に沿わず、まっすぐ下へ垂らす（ボブやえりあし）
const HAIR_HANG = 0.05;
function headHair(kit) {
  const hl = kit.hairline;
  const lineY = a => { for (let i = 1; i < hl.length; i++) if (hl[i][0] >= a) { const t = (a - hl[i - 1][0]) / (hl[i][0] - hl[i - 1][0]); return hl[i - 1][1] + (hl[i][1] - hl[i - 1][1]) * t; } return hl[hl.length - 1][1]; };
  const top = kit.rows[kit.rows.length - 1][0], C = [0, 0.095, -0.012], phis = headPhis(HEAD_DIRS * headSeg()), m = 9 * headSeg();
  const [t0, t1] = kit.hair;
  const at = (f, v, th) => {
    const a = Math.abs(Math.atan2(Math.cos(f), Math.sin(f))), y0 = lineY(a), y = y0 + (top - y0) * (1 - (1 - v) ** 1.6);
    const hang = y < HAIR_HANG, p = headPoint(kit, headRowAt(kit, Math.max(y, HAIR_HANG)), f);
    if (hang) p[1] = y;
    const d = [p[0] - C[0], hang ? 0 : p[1] - C[1], p[2] - C[2]], l = Math.hypot(...d);
    return p.map((u, j) => u + d[j] / l * th);
  };
  const ring = [phis.map(f => at(f, 0, 0.001))];
  for (let i = 0; i <= m; i++) { const v = i / m; ring.push(phis.map(f => at(f, v, t0 + (t1 - t0) * Math.sqrt(v)))); }
  const tr = kit.rows[kit.rows.length - 1];
  return orient(gridTris(ring, null, [0, top + t1, (tr[2] + tr[3]) / 2]));
}
function headParts(kit, p) {
  const { eye, brow, mouth, ear, nose } = kit, fz = (x, y) => headFrontZ(kit, x, y);
  const plate = (x0, x1, y0, y1, out, th) => { const z = Math.max(fz(x0, (y0 + y1) / 2), fz(x1, (y0 + y1) / 2), fz((x0 + x1) / 2, (y0 + y1) / 2)) + out; return box(x0, x1, y0, y1, z - th, z); };
  const side = (s, o) => o.map(([x0, x1, ...r]) => s > 0 ? [x0, x1, ...r] : [-x1, -x0, ...r]);
  const out = [[headSkin(kit), p.skin], [headHair(kit), p.hair]];
  for (const s of [1, -1]) {
    const [ex0, ex1] = side(s, [[eye.x0, eye.x1]])[0], [bx0, bx1] = side(s, [[brow.x0, brow.x1]])[0];
    out.push([plate(ex0, ex1, eye.y0, eye.y1, 0.001, 0.008), FACE], [plate(bx0, bx1, brow.y0, brow.y1, 0.002, 0.008), p.hair]);
    const w = headPoint(kit, headRowAt(kit, (ear.y0 + ear.y1) / 2), 0)[0];   // 耳は横の面から少し外へ
    // 前の縁は頭に付け、後ろの縁ほど外へ開く（横から見て面の向きが変わるので見分けられる）。上が広く下が細い
    const E = [[ear.z1, ear.y0 + 0.012, 0.003], [ear.z1, ear.y1 - 0.004, 0.004], [ear.z0, ear.y1, 0.018 * ear.k], [ear.z0 + 0.012, ear.y0, 0.01 * ear.k]];
    const V = E.flatMap(([z, y, o]) => [[s * (w - 0.006), y, z], [s * (w + o), y, z - 0.003 * (o > 0.005)]]);
    out.push([orient([[0, 2, 4], [0, 4, 6], [1, 3, 5], [1, 5, 7], [0, 1, 3], [0, 3, 2], [2, 3, 5], [2, 5, 4], [4, 5, 7], [4, 7, 6], [6, 7, 1], [6, 1, 0]].map(f => f.flatMap(i => V[i]))), shade(p.skin, 0.93)]);
  }
  out.push([plate(-mouth.w, mouth.w, mouth.y0, mouth.y1, 0.001, 0.008), shade(p.skin, 0.62)]);
  // 鼻：鼻筋の上・鼻先・小鼻2つ・鼻の下の5点
  const zt = fz(0, nose.top), zb = fz(0, nose.base);
  const N = [[0, nose.top, zt - 0.004], [0, nose.tip, fz(0, nose.tip) + nose.out], [nose.wing, nose.base + 0.008, fz(nose.wing, nose.base + 0.008) - 0.002],
             [-nose.wing, nose.base + 0.008, fz(-nose.wing, nose.base + 0.008) - 0.002], [0, nose.base, zb - 0.002]];
  out.push([orient([[0, 2, 1], [0, 1, 3], [1, 2, 4], [1, 4, 3], [0, 4, 2], [0, 3, 4]].map(f => f.flatMap(i => N[i]))), p.skin]);
  return out;
}

// 胴の断面（体と服で共有する）。肩から首へ下りる傾斜つき
// BASE_* が標準の体。体型のつまみで作り直したものが *_PROF / *_PTS に入る
const BASE_PELVIS = [[0.12, -0.1], [0.165, 0.0], [0.15, 0.1]];
const BASE_SPINE  = [[0.135, 0], [0.145, 0.25]];
let PELVIS_PROF = BASE_PELVIS, SPINE_PROF = BASE_SPINE;   // 胸は CHEST_PLATES（下の「胸当て」）
const latheSeg = (prof, n, o) => lathe(crResample(prof, SEG), n * SEG, o);

function buildModel(p) {
  // 断面の角数を SEG 倍にする。縦方向も輪切りの間を曲線（Catmull-Rom）で補って丸める
  const L = (prof, n, o) => {
    if (SEG === 1) return lathe(prof, n, o);
    const q = [];
    for (let i = 0; i < prof.length - 1; i++) {
      const p0 = prof[Math.max(0, i - 1)], p1 = prof[i], p2 = prof[i + 1], p3 = prof[Math.min(prof.length - 1, i + 2)];
      for (let s = 0; s < SEG; s++) {
        const t = s / SEG, t2 = t * t, t3 = t2 * t;
        q.push([0, 1].map(j => 0.5 * (2*p1[j] + (-p0[j] + p2[j])*t + (2*p0[j] - 5*p1[j] + 4*p2[j] - p3[j])*t2 + (-p0[j] + 3*p1[j] - 3*p2[j] + p3[j])*t3)));
      }
    }
    q.push(prof[prof.length - 1]);
    return lathe(q, n * SEG, o);
  };
  const upper = () => L(limb([[0.062, 0.03], [0.066, -0.05], [0.05, -0.29]], BF.gArm), 6);
  const fore  = () => L(limb([[0.05, 0], [0.052, -0.08], [0.038, -0.25]], BF.gArm, -0.29), 6);
  // 手の部品は角を丸めた板（断面が角丸の四角＝超楕円の指数 4）
  const palm  = () => ringStack([[0.004, 0.019, -0.03, 0.032], [-0.03, 0.019, -0.04, 0.043], [-0.088, 0.016, -0.04, 0.041]], 4, 4);
  const fing1 = () => ringStack([[0.004, 0.015, -0.039, 0.04], [-0.047, 0.013, -0.037, 0.038]], 4, 4);
  const fing2 = () => ringStack([[0.003, 0.013, -0.037, 0.038], [-0.034, 0.011, -0.033, 0.034], [-0.046, 0.006, -0.022, 0.023]], 4, 4);
  const thmb1 = () => ringStack([[0.006, 0.013, -0.013, 0.013], [-0.042, 0.011, -0.011, 0.011]], 3, 3);
  const thmb2 = () => ringStack([[0.003, 0.011, -0.011, 0.011], [-0.03, 0.009, -0.009, 0.009], [-0.038, 0.005, -0.005, 0.005]], 3, 3);
  const thigh = () => L(limb([[0.088, 0.03], [0.092, -0.1], [0.064, -0.43]], BF.gLeg), 6);
  // すねは足首で細くなってから、くるぶしで少し膨らんで足につながる
  const shin  = () => L(limb([[0.066, 0], [0.062, -0.12], [0.042, -0.35], [0.05, -0.415], [0.038, -0.455]], BF.gLeg, -0.43), 6);
  // かかと → 甲 → つま先 と先細りになる足
  const foot  = () => loft([[-0.07, 0.066, -0.015], [-0.035, 0.08, 0.022], [0.04, 0.092, -0.004], [0.12, 0.098, -0.035], [0.175, 0.07, -0.058]], -0.07);
  const parts = {
    pelvis: [[L(PELVIS_PROF, 8, { sz: BF.sz.pelvis }), p.under]],       // 裸の体：腰は下着だけ
    spine: [[L(SPINE_PROF, 8, { sz: BF.sz.spine }), p.skin]],
    chest: [[chestTris(), p.skin], ...braParts(p.under)],   // 女性寄りなら、胸を覆うスポーツブラ型の下着   // 肩から首へ下りる傾斜
    neck:  [[L(limb([[0.05, -0.02], [0.048, 0.1]], BF.gNeck), 6), p.skin]],
    head:  HEAD_NEW ? headParts(HEAD_KIT, p) : [[ringStack(HEAD_RINGS, 3, 2.2), p.skin], [ringStack(BF.sx >= 0.5 ? HAIR_BOB.concat(HAIR_RINGS) : HAIR_RINGS, 2.5, 2.2), p.hair],
            [orient([[0,1,2],[0,2,3],[0,3,1],[1,3,2]].map(f => f.flatMap(i => NOSE.slice(i * 3, i * 3 + 3)))), p.skin],
            [box(0.072, 0.088, 0.062, 0.112, -0.03, 0.01), p.skin], [box(-0.088, -0.072, 0.062, 0.112, -0.03, 0.01), p.skin],   // 耳
            [box(0.02, 0.048, 0.092, 0.101, 0.094, 0.104), FACE], [box(-0.048, -0.02, 0.092, 0.101, 0.094, 0.104), FACE],     // 目
            [box(0.016, 0.054, 0.114, 0.121, 0.096, 0.106), p.hair], [box(-0.054, -0.016, 0.114, 0.121, 0.096, 0.106), p.hair], // 眉
            [box(-0.019, 0.019, 0.03, 0.036, 0.094, 0.103), shade(p.skin, 0.62)]],                                            // 口
    armL: [[upper(), p.arm]], foreL: [[fore(), p.skin]], handL: [[palm(), p.skin]],
    armR: [[upper(), p.arm]], foreR: [[fore(), p.skin]], handR: [[palm(), p.skin]],
    fingL: [[fing1(), p.skin]], fing2L: [[fing2(), p.skin]], thumbL: [[thmb1(), p.skin]], thumb2L: [[thmb2(), p.skin]],
    fingR: [[fing1(), p.skin]], fing2R: [[fing2(), p.skin]], thumbR: [[thmb1(), p.skin]], thumb2R: [[thmb2(), p.skin]],
    thighL: [[thigh(), p.skin]], shinL: [[shin(), p.skin]], footL: [[foot(), p.shoe]],
    thighR: [[thigh(), p.skin]], shinR: [[shin(), p.skin]], footR: [[foot(), p.shoe]],
  };
  // 頭・手・足は形ごと拡大縮小（頭身、手足の大きさ）
  for (const j in parts) {
    const k = j === 'head' ? BF.hs : /^(hand|fing|thumb)/.test(j) ? BF.hand : /^foot/.test(j) ? BF.foot : 1;
    if (k !== 1) parts[j] = parts[j].map(([t, c]) => [scaleTris(t, k), c]);
  }
  const model = {}; let count = 0;
  for (const j in parts) {
    const T = [], C = [];
    for (const [tris, col] of parts[j]) for (const t of tris) { T.push(t); C.push(col); }
    model[j] = mk(T, C); count += T.length;
  }
  model.count = count;
  return model;
}

function buildShadow() {
  const T = [], C = [], n = 8;
  for (let k = 0; k < n; k++) {
    const a = (k + 0.5) / n * Math.PI * 2, b = (k + 1.5) / n * Math.PI * 2;
    T.push([0, 0, 0, Math.cos(b) * 0.36, 0, Math.sin(b) * 0.26, Math.cos(a) * 0.36, 0, Math.sin(a) * 0.26]);
    C.push([92, 84, 76]);
  }
  return mk(T, C);
}

// ---------- ラスタライザ（ここが「自力で塗る」部分） ----------
let drawn = 0, wireOn = false;
const wire = [];
function raster(x0, y0, z0, x1, y1, z1, x2, y2, z2, col) {
  let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (area < 0) { let t; t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; t = z1; z1 = z2; z2 = t; area = -area; }
  if (area < 1e-6) return;
  const minx = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxx = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
  const miny = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxy = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
  if (minx > maxx || miny > maxy) return;
  drawn++;
  if (wireOn) wire.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
  const inv = 1 / area;
  // 辺関数：画素が3辺すべての内側なら三角形の中
  const A0 = y1 - y2, B0 = x2 - x1, A1 = y2 - y0, B1 = x0 - x2, A2 = y0 - y1, B2 = x1 - x0;
  const px = minx + 0.5, py = miny + 0.5;
  let r0 = B0 * (py - y1) + A0 * (px - x1);
  let r1 = B1 * (py - y2) + A1 * (px - x2);
  let r2 = B2 * (py - y0) + A2 * (px - x0);
  for (let y = miny; y <= maxy; y++) {
    let w0 = r0, w1 = r1, w2 = r2, k = y * W + minx;
    for (let x = minx; x <= maxx; x++, k++) {
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
        const z = (w0 * z0 + w1 * z1 + w2 * z2) * inv;   // 1/z は画面上で線形に補間できる
        if (z > zb[k]) { zb[k] = z; pix[k] = col; }
      }
      w0 += A0; w1 += A1; w2 += A2;
    }
    r0 += B0; r1 += B1; r2 += B2;
  }
}
// 透視投影：x / z, y / z
function project(ax, ay, az, bx, by, bz, cx, cy, cz, col) {
  raster(W/2 + ax*F/az, H/2 - ay*F/az, 1/az,
         W/2 + bx*F/bz, H/2 - by*F/bz, 1/bz,
         W/2 + cx*F/cz, H/2 - cy*F/cz, 1/cz, col);
}
// 手前の面（z < NEAR）で三角形を切り取る
function emit(x0, y0, z0, x1, y1, z1, x2, y2, z2, col) {
  const i0 = z0 >= NEAR, i1 = z1 >= NEAR, i2 = z2 >= NEAR;
  if (i0 && i1 && i2) return project(x0, y0, z0, x1, y1, z1, x2, y2, z2, col);
  if (!i0 && !i1 && !i2) return;
  const P = [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]], out = [];
  for (let i = 0; i < 3; i++) {
    const a = P[i], b = P[(i + 1) % 3], ain = a[2] >= NEAR, bin = b[2] >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t, NEAR]); }
  }
  for (let i = 1; i < out.length - 1; i++) project(...out[0], ...out[i], ...out[i + 1], col);
}

// ---------- グーロー：頂点ごとに色を決め、三角形の中は色を補間する ----------
function rasterG(x0, y0, z0, r0, g0, b0, x1, y1, z1, r1, g1, b1, x2, y2, z2, r2, g2, b2) {
  let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (area < 0) {
    let t; t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; t = z1; z1 = z2; z2 = t;
    t = r1; r1 = r2; r2 = t; t = g1; g1 = g2; g2 = t; t = b1; b1 = b2; b2 = t; area = -area;
  }
  if (area < 1e-6) return;
  const minx = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxx = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
  const miny = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxy = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
  if (minx > maxx || miny > maxy) return;
  drawn++;
  if (wireOn) wire.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
  const inv = 1 / area;
  const A0 = y1 - y2, B0 = x2 - x1, A1 = y2 - y0, B1 = x0 - x2, A2 = y0 - y1, B2 = x1 - x0;
  // z, r, g, b を「1画素右へ進むと増える量」「1行下へ進むと増える量」に直して足し算だけで補間する
  const dzx = (A0*z0 + A1*z1 + A2*z2) * inv, dzy = (B0*z0 + B1*z1 + B2*z2) * inv;
  const drx = (A0*r0 + A1*r1 + A2*r2) * inv, dry = (B0*r0 + B1*r1 + B2*r2) * inv;
  const dgx = (A0*g0 + A1*g1 + A2*g2) * inv, dgy = (B0*g0 + B1*g1 + B2*g2) * inv;
  const dbx = (A0*b0 + A1*b1 + A2*b2) * inv, dby = (B0*b0 + B1*b1 + B2*b2) * inv;
  const px = minx + 0.5, py = miny + 0.5;
  let e0 = B0 * (py - y1) + A0 * (px - x1), e1 = B1 * (py - y2) + A1 * (px - x2), e2 = B2 * (py - y0) + A2 * (px - x0);
  let zr = (e0*z0 + e1*z1 + e2*z2) * inv, rr = (e0*r0 + e1*r1 + e2*r2) * inv, gr = (e0*g0 + e1*g1 + e2*g2) * inv, br = (e0*b0 + e1*b1 + e2*b2) * inv;
  for (let y = miny; y <= maxy; y++) {
    let w0 = e0, w1 = e1, w2 = e2, z = zr, r = rr, g = gr, b = br, k = y * W + minx;
    for (let x = minx; x <= maxx; x++, k++) {
      if (w0 >= 0 && w1 >= 0 && w2 >= 0 && z > zb[k]) {
        zb[k] = z;
        pix[k] = 0xff000000 | (clamp(b, 0, 255) << 16) | (clamp(g, 0, 255) << 8) | clamp(r, 0, 255);
      }
      w0 += A0; w1 += A1; w2 += A2; z += dzx; r += drx; g += dgx; b += dbx;
    }
    e0 += B0; e1 += B1; e2 += B2; zr += dzy; rr += dry; gr += dgy; br += dby;
  }
}
const projG = (a, b, c) => rasterG(
  W/2 + a[0]*F/a[2], H/2 - a[1]*F/a[2], 1/a[2], a[3], a[4], a[5],
  W/2 + b[0]*F/b[2], H/2 - b[1]*F/b[2], 1/b[2], b[3], b[4], b[5],
  W/2 + c[0]*F/c[2], H/2 - c[1]*F/c[2], 1/c[2], c[3], c[4], c[5]);
// 頂点 = [x, y, z, r, g, b]。手前で切るときは色も同じ割合で混ぜる
function emitG(P) {
  const i0 = P[0][2] >= NEAR, i1 = P[1][2] >= NEAR, i2 = P[2][2] >= NEAR;
  if (i0 && i1 && i2) return projG(P[0], P[1], P[2]);
  if (!i0 && !i1 && !i2) return;
  const out = [];
  for (let i = 0; i < 3; i++) {
    const a = P[i], b = P[(i + 1) % 3], ain = a[2] >= NEAR, bin = b[2] >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push(a.map((v, j) => j === 2 ? NEAR : v + (b[j] - v) * t)); }
  }
  for (let i = 1; i < out.length - 1; i++) projG(out[0], out[i], out[i + 1]);
}

const LIGHT = (() => { const l = [0.45, 0.8, -0.4], n = Math.hypot(...l); return l.map(v => v / n); })();
const SKY = [14, 10, 34], FOG = [52, 34, 84];
// メッシュ1つを描く：Mw = ワールド行列（光の計算用）、MV = ビュー×ワールド
function drawMesh(mesh, Mw, MV, flat) {
  const v = mesh.v, nn = mesh.n, cols = mesh.c;
  for (let i = 0, t = 0; i < v.length; i += 9, t++) {
    const x0 = MV[0]*v[i]   + MV[1]*v[i+1] + MV[2]*v[i+2]  + MV[3];
    const y0 = MV[4]*v[i]   + MV[5]*v[i+1] + MV[6]*v[i+2]  + MV[7];
    const z0 = MV[8]*v[i]   + MV[9]*v[i+1] + MV[10]*v[i+2] + MV[11];
    const x1 = MV[0]*v[i+3] + MV[1]*v[i+4] + MV[2]*v[i+5]  + MV[3];
    const y1 = MV[4]*v[i+3] + MV[5]*v[i+4] + MV[6]*v[i+5]  + MV[7];
    const z1 = MV[8]*v[i+3] + MV[9]*v[i+4] + MV[10]*v[i+5] + MV[11];
    const x2 = MV[0]*v[i+6] + MV[1]*v[i+7] + MV[2]*v[i+8]  + MV[3];
    const y2 = MV[4]*v[i+6] + MV[5]*v[i+7] + MV[6]*v[i+8]  + MV[7];
    const z2 = MV[8]*v[i+6] + MV[9]*v[i+7] + MV[10]*v[i+8] + MV[11];
    // 裏向きの面は描かない（カメラから見た向きで判定）
    const ux = x1-x0, uy = y1-y0, uz = z1-z0, wx = x2-x0, wy = y2-y0, wz = z2-z0;
    if ((uy*wz-uz*wy)*x0 + (uz*wx-ux*wz)*y0 + (ux*wy-uy*wx)*z0 >= 0) continue;
    if (SMOOTH && !flat) {
      // グーロー：3つの頂点それぞれで光と霧を計算する
      const col = cols[t], vn = mesh.vn, Z = [z0, z1, z2], C = [];
      for (let c = 0; c < 3; c++) {
        const a = vn[i+c*3], b = vn[i+c*3+1], cc = vn[i+c*3+2];
        const d = (Mw[0]*a + Mw[1]*b + Mw[2]*cc) * LIGHT[0] + (Mw[4]*a + Mw[5]*b + Mw[6]*cc) * LIGHT[1] + (Mw[8]*a + Mw[9]*b + Mw[10]*cc) * LIGHT[2];
        const k = 0.4 + 0.72 * (d > 0 ? d : 0), f = clamp((Z[c] - 14) / 50, 0, 1);
        C.push(Math.min(255, col[0]*k) * (1-f) + FOG[0]*f, Math.min(255, col[1]*k) * (1-f) + FOG[1]*f, Math.min(255, col[2]*k) * (1-f) + FOG[2]*f);
      }
      emitG([[x0, y0, z0, C[0], C[1], C[2]], [x1, y1, z1, C[3], C[4], C[5]], [x2, y2, z2, C[6], C[7], C[8]]]);
      continue;
    }
    // フラットシェーディング：面の向きと光の向きの内積で1色に決める
    let k = 1;
    if (!flat) {
      const a = nn[t*3], b = nn[t*3+1], c = nn[t*3+2];
      const d = (Mw[0]*a + Mw[1]*b + Mw[2]*c) * LIGHT[0] + (Mw[4]*a + Mw[5]*b + Mw[6]*c) * LIGHT[1] + (Mw[8]*a + Mw[9]*b + Mw[10]*c) * LIGHT[2];
      k = 0.4 + 0.72 * (d > 0 ? d : 0);
    }
    const f = clamp(((z0 + z1 + z2) / 3 - 14) / 50, 0, 1);   // 遠くは霧で空になじませる
    const col = cols[t];
    const r = Math.min(255, col[0]*k) * (1-f) + FOG[0]*f, g = Math.min(255, col[1]*k) * (1-f) + FOG[1]*f, b = Math.min(255, col[2]*k) * (1-f) + FOG[2]*f;
    emit(x0, y0, z0, x1, y1, z1, x2, y2, z2, pack(r|0, g|0, b|0));
  }
}
function line(x0, y0, z0, x1, y1, z1, col) {
  const dx = x1 - x0, dy = y1 - y0, n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))) || 1;
  if (n > 3000) return;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = (x0 + dx*t) | 0, y = (y0 + dy*t) | 0;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const k = y * W + x;
    if ((z0 + (z1 - z0)*t) * 1.01 >= zb[k]) pix[k] = col;
  }
}

// ---------- ダンスフロア（タイルの色を拍ごとに塗り替える） ----------
const FLOOR_R = 3, TILE = 0.5, NT = FLOOR_R * 2 / TILE;
const tiles = [];
function buildFloor() {
  const T = [], C = [];
  const quad = (a, b, c, d, want, col, tag) => {
    for (let [p, q, r] of [[a, b, c], [a, c, d]]) {
      const ux = q[0]-p[0], uy = q[1]-p[1], uz = q[2]-p[2], vx = r[0]-p[0], vy = r[1]-p[1], vz = r[2]-p[2];
      if ((uy*vz-uz*vy)*want[0] + (uz*vx-ux*vz)*want[1] + (ux*vy-uy*vx)*want[2] < 0) [q, r] = [r, q];
      if (tag) tag.push(T.length);
      T.push([...p, ...q, ...r]); C.push(col);
    }
  };
  const UP = [0, 1, 0], G = -0.3;
  for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) {
    const x0 = i * 10, z0 = j * 10;
    quad([x0, G, z0], [x0 + 10, G, z0], [x0 + 10, G, z0 + 10], [x0, G, z0 + 10], UP, (i + j) & 1 ? [26, 22, 44] : [22, 19, 38]);
  }
  for (let i = 0; i < NT; i++) for (let j = 0; j < NT; j++) {
    const x0 = -FLOOR_R + i * TILE, z0 = -FLOOR_R + j * TILE, tag = [];
    quad([x0, 0, z0], [x0 + TILE, 0, z0], [x0 + TILE, 0, z0 + TILE], [x0, 0, z0 + TILE], UP, [40, 36, 60], tag);
    tiles.push({ i, j, tris: tag });
  }
  const R = FLOOR_R, side = [60, 52, 96];
  quad([R, 0, -R], [R, 0, R], [R, G, R], [R, G, -R], [1, 0, 0], side);
  quad([-R, 0, -R], [-R, 0, R], [-R, G, R], [-R, G, -R], [-1, 0, 0], side);
  quad([-R, 0, R], [R, 0, R], [R, G, R], [-R, G, R], [0, 0, 1], side);
  quad([-R, 0, -R], [R, 0, -R], [R, G, -R], [-R, G, -R], [0, 0, -1], side);
  return mk(T, C);
}
const FLOOR = buildFloor(), SHADOW = buildShadow();
SHADOW.c.fill([10, 8, 18]);
const NEON = [[255, 60, 150], [60, 200, 255], [255, 210, 60], [140, 90, 255]];
function paintFloor(beat) {
  const n = Math.floor(beat), dip = Math.pow(1 - (beat - n), 2.2);
  const pat = Math.floor(beat / 4) % 3;                     // 4拍ごとに模様を変える
  for (const t of tiles) {
    const ci = t.i - NT / 2 + 0.5, cj = t.j - NT / 2 + 0.5;
    let on, hue;
    if (pat === 0) { on = (t.i + t.j + n) % 2 === 0; hue = (t.i + n) % 4; }
    else if (pat === 1) { const r = Math.round(Math.hypot(ci, cj)); on = r % 3 === n % 3; hue = r % 4; }
    else { on = (t.j + n) % 4 === 0 || (t.i + n) % 4 === 0; hue = (n + (t.i > t.j ? 1 : 3)) % 4; }
    const c = NEON[hue], k = on ? 0.35 + 0.65 * dip : 0;
    const col = [40 + (c[0] - 40) * k | 0, 36 + (c[1] - 36) * k | 0, 60 + (c[2] - 60) * k | 0];
    for (const ti of t.tris) FLOOR.c[ti] = col;
  }
}

// ---------- 振り付け（拍 t を受け取って関節角度を返す） ----------
const NEUTRAL = {
  root: [0, 0, 0], spine: [0.02, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0],
  armL: [0, 0, 0.12], foreL: [-0.25, 0, 0], handL: [0, 0, 0],
  armR: [0, 0, -0.12], foreR: [-0.25, 0, 0], handR: [0, 0, 0],
  thighL: [0, 0, 0.04], shinL: [0.05, 0, 0], footL: [0, 0, 0],
  thighR: [0, 0, -0.04], shinR: [0.05, 0, 0], footR: [0, 0, 0],
  clavL: [0, 0, 0], clavR: [0, 0, 0],   // 鎖骨は [0, 前後, 上下] の意味で書く
  pelvis: [0, 0, 0],                    // 骨盤：rx 前傾(+)・後傾(-) / ry ひねり / rz 左(+)・右(-)の腰が上がる
};
const TAU = Math.PI * 2;
const N = () => { const o = {}; for (const k in NEUTRAL) o[k] = NEUTRAL[k].slice(); return o; };
const add = (p, j, dx, dy = 0, dz = 0) => { const a = p[j]; p[j] = [a[0] + dx, a[1] + dy, a[2] + dz]; };
const set = (p, o) => { for (const k in o) p[k] = o[k].slice(); return p; };
const dipOf = t => (Math.cos(TAU * t) + 1) / 2;            // 拍の頭で 1、裏で 0
const ease = u => u * u * (3 - 2 * u);
function knees(p, a, s) {                                   // 膝を曲げて沈む（足裏は床と平行のまま）
  for (const x of s ? [s] : ['L', 'R']) { add(p, 'thigh' + x, -0.32 * a); add(p, 'shin' + x, 0.64 * a); }
}
function flatFeet(p, exL = 0, exR = 0) {                    // すねの角度を打ち消して足を床と平行に
  p.footL = [-(p.thighL[0] + p.shinL[0]) + exL, 0, 0];
  p.footR = [-(p.thighR[0] + p.shinR[0]) + exR, 0, 0];
}
const out = (p, o = {}) => Object.assign({ p, x: 0, z: 0, yaw: 0, lift: 0, gL: 0.3, gR: 0.3 }, o);
// 握り具合 g（0 = 指をそろえて伸ばす、1 = 握りこぶし）から指の関節角度を決める。
// 指は手のひら側へ曲げる：L は rz を負、R は正の向き
function applyGrip(p, gL, gR) {
  for (const [s, g, sg] of [['L', gL, -1], ['R', gR, 1]]) {
    p['fing' + s]   = [0, 0, sg * (0.05 + 1.55 * g)];
    p['fing2' + s]  = [0, 0, sg * (0.05 + 1.75 * g)];
    p['thumb' + s]  = [-0.45 + 0.15 * g, 0, sg * (-0.25 + 1.05 * g)];   // 開くと前へ、握ると指の前へかぶさる
    p['thumb2' + s] = [0, 0, sg * (0.1 + 0.75 * g)];
  }
}

const ROBOT = [
  { armL: [0, 0, 0.1], foreL: [-1.57, 0, 0], armR: [0, 0, -0.1], foreR: [-1.57, 0, 0], neck: [0, 0, 0] },
  { armL: [0, 0, 1.57], foreL: [0, 0, 1.57], armR: [0, 0, -1.57], foreR: [0, 0, -1.57], neck: [0, 0.6, 0] },
  { armL: [-1.57, 0, 0.05], foreL: [0, 0, 0], armR: [0, 0, -0.1], foreR: [-1.57, 0, 0], neck: [0, -0.6, 0] },
  { armL: [-3.0, 0, 0.15], foreL: [0, 0, 0], armR: [0, 0, -1.57], foreR: [0, 0, -1.57], neck: [0.2, 0, 0] },
];
const DANCE_MOVES = [
  { id: 'bounce', name: 'バウンス', f(t) {
    const p = N(), d = dipOf(t), s = Math.sin(Math.PI * t);
    knees(p, 0.55 * d);
    add(p, 'armL', -0.5 * s, 0, 0.1); add(p, 'armR', 0.5 * s, 0, -0.1);
    add(p, 'foreL', -1.0); add(p, 'foreR', -1.0);
    add(p, 'chest', 0, 0.18 * s); add(p, 'neck', 0.18 * d);
    p.clavL = p.clavR = [0, 0, 0.16 * (1 - d)];             // 裏拍で肩をすくめる
    flatFeet(p); return out(p, { gL: 0.85, gR: 0.85 });
  } },
  { id: 'step', name: 'ステップタッチ', f(t) {
    const p = N(), c = t % 2, d = dipOf(t);
    const lL = c < 1 ? Math.sin(Math.PI * c) : 0, lR = c >= 1 ? Math.sin(Math.PI * (c - 1)) : 0;
    knees(p, 0.35 * d);
    add(p, 'thighL', -0.45 * lL, 0, 0.15 * lL); add(p, 'shinL', 0.9 * lL);
    add(p, 'thighR', -0.45 * lR, 0, -0.15 * lR); add(p, 'shinR', 0.9 * lR);
    add(p, 'armL', -0.35, 0, 0.35 + 0.5 * lR); add(p, 'foreL', -1.5);
    add(p, 'armR', -0.35, 0, -0.35 - 0.5 * lL); add(p, 'foreR', -1.5);
    add(p, 'spine', 0, 0, 0.12 * (lR - lL)); add(p, 'neck', 0, 0, 0.15 * (lL - lR));
    p.pelvis = [0, 0, 0.16 * Math.sin(Math.PI * t)];          // 体重が乗った側の腰が上がる
    flatFeet(p, 0.4 * lL, 0.4 * lR);
    return out(p, { x: 0.22 * Math.sin(Math.PI * t), gL: 0.15 + 0.5 * lR, gR: 0.15 + 0.5 * lL });
  } },
  { id: 'pump', name: 'パンプ', f(t) {
    const p = N(), d = dipOf(t), side = Math.floor(t / 4) % 2 ? 'L' : 'R', sg = side === 'L' ? 1 : -1, o = side === 'L' ? 'R' : 'L';
    knees(p, 0.45 * d);
    p['arm' + side] = [-2.65 - 0.45 * (1 - d), 0, 0.15 * sg]; p['fore' + side] = [-0.9 * d, 0, 0];
    p['arm' + o] = [0.35, 0, -0.75 * sg]; p['fore' + o] = [-1.9, 0, 0];
    add(p, 'spine', -0.08 * (1 - d), 0, 0.12 * sg); add(p, 'neck', -0.25 * (1 - d) + 0.1 * d);
    flatFeet(p); return out(p, side === 'L' ? { gL: 1, gR: 0 } : { gL: 0, gR: 1 });
  } },
  { id: 'run', name: 'ランニングマン', f(t) {
    const p = N(), s = Math.sin(Math.PI * t), L = Math.max(0, s), R = Math.max(0, -s), d = dipOf(t);
    add(p, 'thighL', -1.0 * L + 0.35 * R); add(p, 'shinL', 1.35 * L);
    add(p, 'thighR', -1.0 * R + 0.35 * L); add(p, 'shinR', 1.35 * R);
    knees(p, 0.3 * d);
    add(p, 'armL', 0.7 * s, 0, 0.1); add(p, 'armR', -0.7 * s, 0, -0.1);
    add(p, 'foreL', -1.4); add(p, 'foreR', -1.4);
    add(p, 'spine', 0.15); add(p, 'neck', -0.1 + 0.15 * d);
    flatFeet(p, 0.5 * L, 0.5 * R); return out(p, { gL: 1, gR: 1 });
  } },
  { id: 'twist', name: 'ツイスト', f(t) {
    const p = N(), s = Math.sin(Math.PI * t), d = dipOf(t);
    knees(p, 0.5 + 0.25 * d);
    p.pelvis = [0, 0.6 * s, 0];                               // ひねるのは骨盤。胸は打ち消しで前を向いたまま
    add(p, 'chest', 0, -0.3 * s); add(p, 'neck', 0, 0.25 * s);
    p.armL = [-0.5, 0, 1.0]; p.foreL = [-1.3, 0, 0]; p.armR = [-0.5, 0, -1.0]; p.foreR = [-1.3, 0, 0];
    add(p, 'thighL', 0, 0, 0.1); add(p, 'thighR', 0, 0, -0.1);
    const sh = Math.sin(TAU * 2 * t);                         // 肩を左右交互に前後させるシミー
    p.clavL = [0, 0.2 * sh, 0]; p.clavR = [0, -0.2 * sh, 0];
    flatFeet(p); return out(p, { yaw: 0.2 * s, gL: 0, gR: 0 });
  } },
  { id: 'spin', name: 'スピン', f(t) {
    const p = N(), c = t % 4;
    let yaw = 0, out_ = 0, up = 0, k = 0;
    if (c < 1) k = Math.sin(Math.PI * c) * 0.7;
    else if (c < 3) { const u = (c - 1) / 2; yaw = TAU * ease(u); out_ = Math.sin(Math.PI * u); k = 0.15; }
    else up = Math.sin(Math.PI * (c - 3));
    knees(p, k);
    add(p, 'armL', -2.8 * up - 0.4 * (c < 1 ? k : 0), 0, 1.3 * out_ + 0.25 * up); add(p, 'foreL', -0.9 * (c < 1 ? k : 0));
    add(p, 'armR', -2.8 * up - 0.4 * (c < 1 ? k : 0), 0, -1.3 * out_ - 0.25 * up); add(p, 'foreR', -0.9 * (c < 1 ? k : 0));
    add(p, 'neck', -0.3 * up);
    flatFeet(p); return out(p, { yaw, gL: 0.6 * (1 - out_ - up), gR: 0.6 * (1 - out_ - up) });
  } },
  { id: 'jump', name: 'ジャンプ', f(t) {
    const p = N(), c = t % 2;
    const air = c >= 0.5 && c < 1.5 ? Math.sin(Math.PI * (c - 0.5)) : 0;
    const crouch = c < 0.5 ? Math.sin(Math.PI * c / 0.5) : c >= 1.5 ? Math.sin(Math.PI * (c - 1.5) / 0.5) : 0;
    knees(p, 0.8 * crouch);
    add(p, 'thighL', -0.45 * air); add(p, 'shinL', 0.8 * air); add(p, 'thighR', -0.2 * air); add(p, 'shinR', 0.5 * air);
    add(p, 'armL', -2.9 * air + 0.5 * crouch, 0, 0.3 * air); add(p, 'armR', -2.9 * air + 0.5 * crouch, 0, -0.3 * air);
    add(p, 'spine', 0.3 * crouch - 0.12 * air); add(p, 'neck', -0.2 * air);
    flatFeet(p, 0.5 * air, 0.5 * air);
    return out(p, { lift: 0.32 * air, gL: 0.8 * (1 - air), gR: 0.8 * (1 - air) });
  } },
  { id: 'robot', name: 'ロボット', f(t) {
    const n = Math.floor(t), u = t - n, e = ease(Math.min(1, u / 0.18));   // 拍の頭でカクッと切り替え
    const a = set(N(), ROBOT[(n + 3) % 4]), b = set(N(), ROBOT[n % 4]);
    const p = lerpPose(a, b, e);
    knees(p, 0.12 + 0.1 * dipOf(t));
    flatFeet(p);
    return out(p, { yaw: [0, 0.5, -0.5, 0][n % 4] * e + [0, 0.5, -0.5, 0][(n + 3) % 4] * (1 - e), gL: 0, gR: 0 });
  } },
  { id: 'hiproll', name: 'ヒップロール', f(t) {
    const p = N(), a = Math.PI * t, d = dipOf(t);           // 2拍で腰を1周させる
    knees(p, 0.45 + 0.1 * d);
    p.pelvis = [0.22 * Math.cos(a), 0.12 * Math.sin(a), 0.2 * Math.sin(a)];
    p.armL = [-0.55, 0, 0.55]; p.foreL = [-1.7, 0, 0]; p.armR = [-0.55, 0, -0.55]; p.foreR = [-1.7, 0, 0];
    add(p, 'neck', 0.12 * d);
    flatFeet(p); return out(p, { x: 0.04 * Math.sin(a), gL: 0.3, gR: 0.3 });
  } },
];
// ---------- ボクシング（オーソドックス：左足・左手が前） ----------
// 骨盤のひねりは applyHips が背骨と胸で打ち消すので（胸に残るのは 0.15 倍）、胸まで回したいぶんは spine と chest に足す。
// 首は胸の向きを打ち消して、顔はいつも相手（前）を向く
const lerp3 = (a, b, e) => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
// 体のひねり：骨盤を yaw、胸の向き（世界から見て）を cy にする。首で打ち消して顔は前
function boxTwist(p, yaw, cy) {
  p.pelvis = [p.pelvis[0], yaw, p.pelvis[2]];
  const need = cy - 0.15 * yaw;                               // 背骨と胸で足す量
  p.spine = [p.spine[0], 0.55 * need, p.spine[2]]; p.chest = [p.chest[0], 0.45 * need, p.chest[2]];
  p.neck = [p.neck[0], -cy * 0.85, p.neck[2]];
}
// 構え：足は前後に開いて右へ45°、膝をゆるめ、あごを引く。左手は顔の前、右手はあごの横、肘は脇を締める
function boxGuard(t) {
  const p = N(), d = dipOf(t * 2);                           // 1拍に2回、小さく弾む
  p.thighL = [-0.3, -0.35, 0.05]; p.shinL = [0.06, 0, 0];
  p.thighR = [0.3, -0.65, -0.13]; p.shinR = [0.06, 0, 0];
  knees(p, 0.32 + 0.14 * d);
  p.spine = [0.1, 0, 0]; p.chest = [0.04, 0, 0]; p.neck = [0.14, 0, 0]; p.head = [0.06, 0, 0];
  boxTwist(p, -0.45, -0.42);
  p.armL = [-0.85, -0.35, -0.05]; p.foreL = [-1.95, 0, 0]; p.handL = [0, 0, 0.15];
  p.armR = [-0.55, 0.4, 0.08];   p.foreR = [-2.35, 0, 0]; p.handR = [0, 0, -0.15];
  return { p, d };
}
// パンチの伸び具合：素早く出して（0.22拍）、一瞬止め、ゆっくり戻す
const punchE = u => u < 0.22 ? ease(u / 0.22) : u < 0.32 ? 1 : u < 0.75 ? 1 - ease((u - 0.32) / 0.43) : 0;
const PUNCH = {
  // ジャブ：前の手をまっすぐ。左肩を少し前へ入れ、前足で小さく踏み込む
  jab: (p, e) => {
    p.armL = lerp3(p.armL, [-1.5, -0.2, 0.06], e); p.foreL = lerp3(p.foreL, [-0.06, 0, 0], e); p.handL = lerp3(p.handL, [0, 0, 0.35], e);
    boxTwist(p, -0.45 - 0.12 * e, -0.42 - 0.2 * e);
    add(p, 'thighL', -0.1 * e); add(p, 'spine', 0.06 * e);
    p.armR = lerp3(p.armR, [-0.5, 0.45, 0.05], e);            // 右手はあごに付けたまま
    return { lift: 0, exR: 0.15 * e };
  },
  // ストレート：後ろの手をまっすぐ。後ろ足のかかとを上げて膝を内へ、腰と肩を左へ回して体重を前へ
  straight: (p, e) => {
    p.armR = lerp3(p.armR, [-1.62, 0.28, -0.04], e); p.foreR = lerp3(p.foreR, [-0.05, 0, 0], e); p.handR = lerp3(p.handR, [0, 0, -0.4], e);
    boxTwist(p, -0.45 + 0.6 * e, -0.42 + 0.72 * e);
    add(p, 'thighR', -0.08 * e, 0.55 * e); add(p, 'shinR', 0.18 * e);
    add(p, 'spine', 0.1 * e);
    p.armL = lerp3(p.armL, [-0.6, -0.15, -0.1], e); p.foreL = lerp3(p.foreL, [-2.3, 0, 0], e);   // 左手は引いて顔を守る
    return { exR: 0.7 * e };
  },
  // 左フック：肘を肩の高さまで上げ、腕を「く」の字に固めたまま、体ごと右へ回して横から振る。前足のかかとが外へ回る
  hook: (p, e, u) => {
    const sw = u < 0.22 ? ease(u / 0.22) : 1;                 // 振り抜く向きは戻すときも保ったまま、腕を下ろす
    p.armL = lerp3(p.armL, [-0.25, 0.25 - 1.05 * sw, 1.35], e); p.foreL = lerp3(p.foreL, [-1.65, 0, 0], e); p.handL = lerp3(p.handL, [0, 0, 0.1], e);
    boxTwist(p, -0.45 - 0.4 * e, -0.42 - 0.65 * e);
    add(p, 'thighL', 0, -0.45 * e); add(p, 'thighR', 0, -0.2 * e);
    add(p, 'spine', 0.04 * e, 0, -0.1 * e);
    return { exL: 0.25 * e };
  },
  // 右アッパー：膝を沈めて右へ少しためてから、伸び上がりながら下から突き上げる。腰は左へ
  upper: (p, e, u) => {
    const load = u < 0.18 ? Math.sin(Math.PI * u / 0.36) : u < 0.3 ? 1 - (u - 0.18) / 0.12 : 0;   // ため
    knees(p, 0.25 * load - 0.08 * e);
    add(p, 'spine', 0.1 * load, 0, -0.12 * load);
    p.armR = lerp3(p.armR, [-0.2, 0.3, 0.06], load);
    p.armR = lerp3(p.armR, [-1.05, 0.35, -0.02], e); p.foreR = lerp3(p.foreR, [-2.0, 0, 0], e); p.handR = lerp3(p.handR, [0.3, 0, -0.2], e);
    boxTwist(p, -0.45 - 0.1 * load + 0.55 * e, -0.42 - 0.12 * load + 0.62 * e);
    add(p, 'thighR', 0, 0.45 * e);
    p.armL = lerp3(p.armL, [-0.6, -0.15, -0.1], e); p.foreL = lerp3(p.foreL, [-2.3, 0, 0], e);
    return { exR: 0.55 * e };
  },
  // 右フック：左フックの左右反対。後ろの手なので、腰を大きく左へ回し、右足のかかとを返す
  hookR: (p, e, u) => {
    const sw = u < 0.22 ? ease(u / 0.22) : 1;
    p.armR = lerp3(p.armR, [-0.25, -0.3 + 1.1 * sw, -1.35], e); p.foreR = lerp3(p.foreR, [-1.65, 0, 0], e); p.handR = lerp3(p.handR, [0, 0, -0.1], e);
    boxTwist(p, -0.45 + 0.65 * e, -0.42 + 0.8 * e);
    add(p, 'thighR', -0.06 * e, 0.55 * e); add(p, 'shinR', 0.15 * e);
    add(p, 'spine', 0.04 * e, 0, 0.08 * e);
    p.armL = lerp3(p.armL, [-0.6, -0.15, -0.1], e); p.foreL = lerp3(p.foreL, [-2.3, 0, 0], e);
    return { exR: 0.7 * e };
  },
  // 左アッパー：右アッパーの左右反対。左へ少し沈んでためてから、右へ回りながら突き上げる
  upperL: (p, e, u) => {
    const load = u < 0.18 ? Math.sin(Math.PI * u / 0.36) : u < 0.3 ? 1 - (u - 0.18) / 0.12 : 0;
    knees(p, 0.25 * load - 0.08 * e);
    add(p, 'spine', 0.1 * load, 0, 0.1 * load);
    p.armL = lerp3(p.armL, [-0.25, -0.3, -0.06], load);
    p.armL = lerp3(p.armL, [-1.05, -0.3, 0.04], e); p.foreL = lerp3(p.foreL, [-2.0, 0, 0], e); p.handL = lerp3(p.handL, [0.3, 0, 0.2], e);
    boxTwist(p, -0.45 + 0.1 * load - 0.25 * e, -0.42 + 0.12 * load - 0.35 * e);
    add(p, 'thighL', 0, -0.25 * e);
    return { exL: 0.3 * e };
  },
  // 左ボディフック：膝を沈めて左へ傾き、肘を下げたまま横からわき腹（レバー）を打つ
  bodyHook: (p, e, u) => {
    const sw = u < 0.22 ? ease(u / 0.22) : 1;
    p.armL = lerp3(p.armL, [-0.5, 0.15 - 0.85 * sw, 0.75], e); p.foreL = lerp3(p.foreL, [-1.55, 0, 0], e); p.handL = lerp3(p.handL, [0, 0.9, 0.1], e);
    boxTwist(p, -0.45 - 0.4 * e, -0.42 - 0.6 * e);
    add(p, 'thighL', 0, -0.4 * e); add(p, 'spine', 0, 0, -0.12 * e);
    return { exL: 0.25 * e, k: 0.6 * e, s: 0.25 * e };
  },
  // ボディアッパー：深く沈んで、みぞおちへ下から突き上げる
  bodyUpper: (p, e, u) => {
    const load = u < 0.18 ? Math.sin(Math.PI * u / 0.36) : u < 0.3 ? 1 - (u - 0.18) / 0.12 : 0;
    p.armR = lerp3(p.armR, [-0.2, 0.3, 0.06], load);
    p.armR = lerp3(p.armR, [-0.85, 0.3, -0.02], e); p.foreR = lerp3(p.foreR, [-1.85, 0, 0], e); p.handR = lerp3(p.handR, [0.3, 0, -0.2], e);
    boxTwist(p, -0.45 - 0.1 * load + 0.5 * e, -0.42 - 0.12 * load + 0.55 * e);
    add(p, 'thighR', 0, 0.4 * e);
    p.armL = lerp3(p.armL, [-0.6, -0.15, -0.1], e); p.foreL = lerp3(p.foreL, [-2.3, 0, 0], e);
    return { exR: 0.5 * e, k: 0.35 * load + 0.55 * e };
  },
  // ボディストレート：膝を曲げて頭の高さごと下げ、まっすぐ腹へ。上体はかがめすぎない
  bodyStraight: (p, e, u) => {
    PUNCH.straight(p, e, u);
    p.armR = lerp3(p.armR, [-1.35, 0.3, -0.04], e);
    return { exR: 0.7 * e, k: 0.7 * e };
  },
  // オーバーハンド：肘を高く上げて、右を上から弧を描いて打ち下ろす。頭は左へ沈めて相手のジャブの外へ
  overhand: (p, e, u) => {
    const up = u < 0.14 ? Math.sin(Math.PI * u / 0.28) : u < 0.24 ? 1 - (u - 0.14) / 0.1 : 0;   // 振りかぶり
    p.armR = lerp3(p.armR, [-1.6, 0.0, -0.9], up); p.foreR = lerp3(p.foreR, [-1.9, 0, 0], up);
    p.armR = lerp3(p.armR, [-1.75, 0.5, -0.25], e); p.foreR = lerp3(p.foreR, [-0.45, 0, 0], e); p.handR = lerp3(p.handR, [0.35, 0, -0.3], e);
    boxTwist(p, -0.45 + 0.7 * e, -0.42 + 0.85 * e);
    add(p, 'thighR', -0.08 * e, 0.6 * e); add(p, 'shinR', 0.18 * e); add(p, 'spine', 0.14 * e);
    p.armL = lerp3(p.armL, [-0.6, -0.15, -0.1], e); p.foreL = lerp3(p.foreL, [-2.3, 0, 0], e);
    return { exR: 0.8 * e, k: 0.25 * e, s: 0.5 * e };
  },
  // ---- ディフェンス（e の代わりに、さっと構えて少し保つ dodgeE を使う） ----
  // パーリング：右の手のひらで、来たジャブを内側へ小さくはたき落とす。手は顔から離しすぎない
  parry: (p, e, u) => {
    const a = u < 0.12 ? ease(u / 0.12) : u < 0.2 ? 1 : u < 0.5 ? 1 - ease((u - 0.2) / 0.3) : 0;
    const sw = u < 0.12 ? 0 : ease(clamp((u - 0.12) / 0.1, 0, 1));    // 前へ出してから、内側へはらう
    p.armR = lerp3(p.armR, [-0.95, 0.5 + 0.35 * sw, 0.05], a); p.foreR = lerp3(p.foreR, [-1.75, 0, 0], a); p.handR = lerp3(p.handR, [0.2, 0, -0.5 - 0.3 * sw], a);
    boxTwist(p, -0.45 + 0.08 * a, -0.42 + 0.15 * a);
    return {};
  },
  // ブロッキング（顔）：両腕を立てて額とこめかみを隠し、あごを引いて固める
  block: (p, e, u) => {
    const a = dodgeE(u);
    p.armL = lerp3(p.armL, [-1.25, -0.2, -0.2], a); p.foreL = lerp3(p.foreL, [-2.45, 0, 0], a); p.handL = lerp3(p.handL, [0.3, 0, 0], a);
    p.armR = lerp3(p.armR, [-1.25, 0.2, 0.2], a);   p.foreR = lerp3(p.foreR, [-2.45, 0, 0], a); p.handR = lerp3(p.handR, [0.3, 0, 0], a);
    p.clavL = p.clavR = [0, 0.05 * a, 0.06 * a];
    boxTwist(p, -0.45 + 0.15 * a, -0.42 + 0.25 * a);
    add(p, 'neck', 0.12 * a);
    return { k: 0.2 * a };
  },
  // ブロッキング（ボディ）：肘をわき腹に落とし、少し沈んで体を丸める
  blockBody: (p, e, u) => {
    const a = dodgeE(u);
    p.armL = lerp3(p.armL, [-0.25, -0.4, -0.12], a); p.foreL = lerp3(p.foreL, [-2.35, 0, 0], a);
    p.armR = lerp3(p.armR, [-0.25, 0.4, 0.12], a);   p.foreR = lerp3(p.foreR, [-2.35, 0, 0], a);
    boxTwist(p, -0.45 + 0.15 * a, -0.42 + 0.25 * a);
    add(p, 'chest', 0.12 * a);
    return { k: 0.4 * a };
  },
  // スウェーバック：上体を後ろへ反らせて、パンチの届く距離から顔を外す。体重は後ろ足へ、目は相手から離さない
  sway: (p, e, u) => {
    const a = dodgeE(u);
    add(p, 'spine', -0.35 * a); add(p, 'chest', -0.15 * a); add(p, 'neck', 0.38 * a); add(p, 'head', 0.1 * a);
    knees(p, 0.22 * a, 'R'); knees(p, -0.1 * a, 'L');
    add(p, 'armL', 0.2 * a); add(p, 'armR', 0.15 * a);
    return { sz: -0.07 * a };
  },
  // ショルダーロール：前の肩を上げてあごを隠し、体を右へ回してパンチを肩で受け流す。左腕はお腹の前へ下げる
  roll: (p, e, u) => {
    const a = dodgeE(u);
    boxTwist(p, -0.45 - 0.3 * a, -0.42 - 0.55 * a);
    p.clavL = [0, 0.06 * a, 0.12 * a];
    p.armL = lerp3(p.armL, [-0.45, -0.35, -0.15], a); p.foreL = lerp3(p.foreL, [-1.6, 0, 0], a); p.handL = lerp3(p.handL, [0, 0, 0.1], a);
    add(p, 'neck', 0.08 * a, 0, -0.1 * a);
    knees(p, 0.18 * a, 'R');
    return { s: -0.35 * a, sz: -0.02 * a };
  },
};
// ---------- フットワークとよけ ----------
// 足の位置は「足首をどれだけ前後左右へずらすか」で書く。太ももの角度との対応は、構えの姿勢で
// 骨を少し動かして測った（ヤコビアン）。体型を変えたら測り直す
let GEOM = null;
function guardGeom() {
  if (GEOM && GEOM.bf === BF) return GEOM;
  const pose = (fn) => { const p = boxGuard(0).p; if (fn) fn(p); flatFeet(p, 0.25, 0.4); applyHips(p); return skeleton(out(p)); };
  const at = (Wm, j) => [-Wm[j][3], -Wm[j][11]];                // 体の向き（左 +x、前 +z）に直す
  const W0 = pose(), h = 0.02, J = {};
  for (const s of ['L', 'R']) {
    const f0 = at(W0, 'foot' + s);
    const a = at(pose(p => add(p, 'thigh' + s, h)), 'foot' + s), b = at(pose(p => add(p, 'thigh' + s, 0, 0, h)), 'foot' + s);
    const m = [(a[0] - f0[0]) / h, (b[0] - f0[0]) / h, (a[1] - f0[1]) / h, (b[1] - f0[1]) / h];   // [dx/drx, dx/drz; dz/drx, dz/drz]
    const det = m[0] * m[3] - m[1] * m[2];
    J[s] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];   // 逆行列：ずらしたい量 → 角度
  }
  return GEOM = { bf: BF, J, lead: at(W0, 'footL') };
}
function placeFeet(p, G, off, lift) {                          // off.L / off.R = 足首のずれ [左右, 前後]
  for (const s of ['L', 'R']) {
    const [dx, dz] = off[s], j = G.J[s], drx = j[0] * dx + j[1] * dz, drz = j[2] * dx + j[3] * dz;
    add(p, 'thigh' + s, drx, 0, drz);
    if (lift[s] > 0) knees(p, 0.3 * lift[s], s);                // 足を上げる
  }
}
// よけ：k = 沈む深さ（ダッキング）、s = 頭を横へ（+ で体の左、- で右）
function dodge(p, k, s) {
  knees(p, 1.1 * k + 0.12 * Math.abs(s));
  add(p, 'spine', 0.36 * k, 0.55 * 0.24 * s, -0.16 * s); add(p, 'chest', 0.14 * k, 0.45 * 0.24 * s, -0.1 * s);
  add(p, 'neck', -0.3 * k, -0.85 * 0.24 * s, 0.17 * s); add(p, 'head', -0.1 * k);
  add(p, 'pelvis', 0, 0.1 * s, 0);
}
const stepE = (u, a, b) => ease(clamp((u - a) / (b - a), 0, 1));
const stepLift = (u, a, b) => { const v = (u - a) / (b - a); return v > 0 && v < 1 ? Math.sin(Math.PI * v) : 0; };
const dodgeE = u => u < 0.25 ? ease(u / 0.25) : u < 0.45 ? 1 : u < 0.85 ? 1 - ease((u - 0.45) / 0.4) : 0;   // さっと沈んで、戻る
// 拍ごとの動きを並べて振り付けを作る。1拍 = {punch, step:[左右,前後], first:'L'|'R', w:頭の横位置, duck, yaw}
// step は ht（身長）単位。w と yaw はその拍の終わりの値で、次の拍へ持ち越す。1周で元の位置に戻るように並べる
function boxSeq(id, name, beats) {
  const NB = beats.length, st = [];
  let s = 0, yaw = 0, fL = [0, 0], fR = [0, 0];
  for (const b of beats) {
    st.push({ s, yaw, fL: fL.slice(), fR: fR.slice() });
    if (b.w !== undefined) s = b.w;
    if (b.yaw !== undefined) yaw = b.yaw;
    if (b.step) { fL = [fL[0] + b.step[0], fL[1] + b.step[1]]; fR = [fR[0] + b.step[0], fR[1] + b.step[1]]; }
  }
  return { id, name, f(t) {
    const n = Math.floor(t), u = t - n, b = beats[((n % NB) + NB) % NB], c = st[((n % NB) + NB) % NB];
    const { p, d } = boxGuard(t), G = guardGeom(), ht = BF.ht;
    let r = {};
    if (b.punch) r = PUNCH[b.punch](p, punchE(u), u) || {};
    // 頭の位置：横へ移すときは U の字に沈んでくぐる（ウィービング）
    let s = c.s, k = 0, yaw = c.yaw;
    if (b.w !== undefined) {
      const e = stepE(u, 0, b.punch ? 0.3 : 0.55); s = c.s + (b.w - c.s) * e;
      if (c.s * b.w < 0) k = 1.0 * Math.sin(Math.PI * e);
    }
    if (b.duck) k = Math.max(k, dodgeE(u));
    if (r.k) k = Math.max(k, r.k);
    if (r.s) s += r.s;
    k = Math.max(k, 0.12 * Math.abs(s));
    if (b.yaw !== undefined) yaw = c.yaw + (b.yaw - c.yaw) * stepE(u, 0, 0.45);
    dodge(p, k, s);
    // 足：前の足（L）から出るか、後ろの足（R）から出るか。2歩目は少し遅れて引きつける
    const fL = c.fL.slice(), fR = c.fR.slice(), lift = { L: 0, R: 0 };
    if (b.step) {
      const a1 = stepE(u, 0, 0.28), a2 = stepE(u, 0.2, 0.5), l1 = stepLift(u, 0, 0.28), l2 = stepLift(u, 0.2, 0.5);
      const [aL, aR, lL, lR] = (b.first || 'L') === 'L' ? [a1, a2, l1, l2] : [a2, a1, l2, l1];
      fL[0] += b.step[0] * aL; fL[1] += b.step[1] * aL; fR[0] += b.step[0] * aR; fR[1] += b.step[1] * aR;
      lift.L = lL; lift.R = lR;
    }
    if (b.yaw !== undefined && b.yaw !== c.yaw) lift.R = 0.6 * stepLift(u, 0, 0.45);   // ピボット：後ろ足を回し込む
    // 体の中心は両足のまん中。よけるときは体重ごと横へ移す
    const sh = [0.06 * s, 0.04 * k + (r.sz || 0) * ht], rx = (fL[0] + fR[0]) / 2 * ht, rz = (fL[1] + fR[1]) / 2 * ht;
    placeFeet(p, G, { L: [fL[0] * ht - rx - sh[0], fL[1] * ht - rz - sh[1]], R: [fR[0] * ht - rx - sh[0], fR[1] * ht - rz - sh[1]] }, lift);
    // ピボット：前足を軸に体ごと回す（前足が床の同じ場所に残るよう、中心をずらす）
    const P = G.lead, ca = Math.cos(yaw), sa = Math.sin(yaw);
    const px = P[0] - (P[0] * ca + P[1] * sa), pz = P[1] - (-P[0] * sa + P[1] * ca);
    const bx = rx + px + sh[0] * ca + sh[1] * sa, bz = rz + pz - sh[0] * sa + sh[1] * ca;
    flatFeet(p, 0.25 + (r.exL || 0), 0.4 + (r.exR || 0));
    add(p, 'footL', 0, 0, -(p.thighL[2] - 0.05)); add(p, 'footR', 0, 0, -(p.thighR[2] + 0.13));   // 足裏を床に
    const busy = b.punch ? 1 - punchE(u) : 1;
    return out(p, { x: -bx, z: -bz, yaw, lift: 0.012 * (1 - d) * busy * (1 - k) + 0.02 * Math.max(lift.L, lift.R), gL: 1, gR: 1 });
  } };
}
const boxMove = (id, name, seq) => boxSeq(id, name, seq.map(k => k ? { punch: k } : {}));
const F_ = 0.14, S_ = 0.12;                                     // 1歩の長さ（身長に対して）
const BOX_MOVES = [
  boxMove('guard', '構え', [null]),
  boxMove('jab', 'ジャブ', ['jab', null]),
  boxMove('straight', 'ストレート', ['straight', null]),
  boxMove('hook', '左フック', ['hook', null]),
  boxMove('upper', '右アッパー', ['upper', null]),
  boxMove('onetwo', 'ワンツー', ['jab', 'straight', null, null]),
  boxMove('combo', 'コンビネーション', ['jab', 'straight', 'hook', 'upper', null, 'jab', 'jab', 'straight']),
  // 前へは前足から、後ろへは後ろ足から。足を交差させず、すり足で間合いを保つ
  boxSeq('stepfb', '前後ステップ', [{ step: [0, F_], first: 'L' }, { step: [0, F_], first: 'L' }, { step: [0, -F_], first: 'R' }, { step: [0, -F_], first: 'R' }]),
  // 左へは左足から、右へは右足から
  boxSeq('steplr', '左右ステップ', [{ step: [S_, 0], first: 'L' }, { step: [S_, 0], first: 'L' }, { step: [-S_, 0], first: 'R' }, { step: [-S_, 0], first: 'R' }]),
  boxSeq('pivot', 'ピボット', [{ yaw: 0.8 }, {}, { yaw: 0 }, {}]),
  boxSeq('duck', 'ダッキング', [{ duck: true }, {}]),
  boxSeq('slip', 'スリップ', [{ w: -1 }, { w: 0 }, { w: 1 }, { w: 0 }]),
  boxSeq('weave', 'ウィービング', [{ w: -1 }, { w: 1 }, { w: -1 }, { w: 0 }]),
  boxSeq('stepin12', 'ステップイン・ワンツー', [{ punch: 'jab', step: [0, F_], first: 'L' }, { punch: 'straight' }, { step: [0, -F_], first: 'R' }, {}]),
  boxSeq('weavehook', 'ウィービング→フック', [{ w: -1 }, { w: 1 }, { punch: 'hook', w: 0 }, {}]),
  boxMove('hookR', '右フック', ['hookR', null]),
  boxMove('upperL', '左アッパー', ['upperL', null]),
  boxMove('bodyhook', 'ボディフック', ['bodyHook', null]),
  boxMove('bodyupper', 'ボディアッパー', ['bodyUpper', null]),
  boxMove('bodystr', 'ボディストレート', ['bodyStraight', null]),
  boxMove('overhand', 'オーバーハンド', ['overhand', null]),
  boxMove('parry', 'パーリング', ['parry', null]),
  boxMove('block', 'ブロッキング', ['block', null, 'blockBody', null]),
  boxMove('sway', 'スウェーバック', ['sway', null]),
  boxMove('roll', 'ショルダーロール', ['roll', null]),
  // 防いで、すぐ打ち返す
  boxMove('parry12', 'パーリング→ワンツー', ['parry', 'jab', 'straight', null]),
  boxMove('rollcounter', 'ロール→カウンター', ['roll', 'straight', 'hook', null]),
  boxMove('bodyhead', 'ボディ→顔', ['bodyHook', 'hook', 'straight', null]),
];
// ---------- 空手 ----------
// 立ち方は「両足を床のどこに、どちら向きに置くか」で書き、脚の角度は逆に解く（逆運動学）。
// 長さの単位は脚の長さ（股関節〜足首）。体型が変わってもそのまま使える
const legLen = () => -(JOFF.shinL[1] + JOFF.footL[1]);
const BALL_Z = 0.155;                                          // 足首から足指の付け根まで（前へ）。つま先立ちで床に着くところ
const ANKLE_H = 0.07;                                          // 足を床に着けたときの足首の高さ（GROUND の半径）
function eulerYXZ(R) { return [Math.asin(clamp(-R[6], -1, 1)), Math.atan2(R[2], R[10]), Math.atan2(R[4], R[5])]; }
// 足首の位置（体の中心 root から見て、x 左・y 上・z 前）
function legFK(p, s) {
  const q = { pelvis: p.pelvis.slice(), thighL: p.thighL.slice(), thighR: p.thighR.slice(), shinL: p.shinL.slice(), shinR: p.shinR.slice(),
              footL: p.footL.slice(), footR: p.footR.slice(), spine: p.spine.slice(), chest: p.chest.slice() };
  applyHips(q);
  const P = M.mul(M.tr(...JOFF.pelvis), rotOf(q.pelvis)), hip = M.mul(P, M.tr(...JOFF['thigh' + s]));
  let W = M.mul(hip, rotOf(q['thigh' + s]));
  W = M.mul(W, M.mul(M.tr(...JOFF['shin' + s]), rotOf(q['shin' + s])));
  const k = [W[3], W[7], W[11]];
  W = M.mul(W, M.tr(...JOFF['foot' + s]));
  return { a: [W[3], W[7], W[11]], h: [hip[3], hip[7], hip[11]], k };
}
// 足首を目標 T[s] へ：太ももの前後・左右と膝の曲げを、少しずつ動かして合わせる（ガウス・ニュートン法）
function solveLegs(p, T) {
  for (let it = 0; it < 6; it++) for (const s of ['L', 'R']) {
    const th = p['thigh' + s], sh = p['shin' + s], a0 = legFK(p, s).a;
    const e = [T[s][0] - a0[0], T[s][1] - a0[1], T[s][2] - a0[2]];
    if (e[0] * e[0] + e[1] * e[1] + e[2] * e[2] < 1e-9) continue;
    const h = 1e-3, J = [];
    for (const [v, i] of [[th, 0], [th, 2], [sh, 0]]) { v[i] += h; const a = legFK(p, s).a; v[i] -= h; J.push([(a[0] - a0[0]) / h, (a[1] - a0[1]) / h, (a[2] - a0[2]) / h]); }
    const A = [0, 1, 2].map(i => [0, 1, 2].map(j => J[i][0] * J[j][0] + J[i][1] * J[j][1] + J[i][2] * J[j][2] + (i === j ? 1e-3 : 0)));
    const b = [0, 1, 2].map(i => J[i][0] * e[0] + J[i][1] * e[1] + J[i][2] * e[2]);
    const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det3(A), d = [0, 1, 2].map(k => det3(A.map((row, i) => row.map((x, j) => j === k ? b[i] : x))) / D).map(x => clamp(x, -0.5, 0.5));
    th[0] += d[0]; th[2] += d[1]; sh[0] = Math.max(0.02, sh[0] + d[2]);
  }
}
// 足裏を床に：太もも・すねの回転を打ち消し、足先の向き yaw と、つま先立ち tilt だけを残す
function plantFoot(p, s, yaw, tilt) {
  const R = M.mul(rotOf(p['thigh' + s]), rotOf(p['shin' + s]));
  p['foot' + s] = eulerYXZ(M.mul(transpose3(R), M.mul(M.ry(yaw), M.rx(tilt))));
}
// 立ち方：spec.L / spec.R = [左右, 前後, 足先の向き, つま先立ち, 足を上げる高さ]（体の中心から、脚の長さ単位）、
// spec.drop = 腰を落とす量。届かない広さなら、届くところまで自動で腰を落とす。使った drop を返す
function kStance(p, spec) {
  const L = legLen(), ry = JOFF.root[1], T = {};
  for (const s of ['L', 'R']) { p['thigh' + s] = [-0.2, spec[s][2], 0]; p['shin' + s] = [0.4, 0, 0]; }
  let drop = spec.drop * L;
  const rise = s => 0.13 * Math.sin(spec[s][3] || 0) + (spec[s][4] || 0) * L;
  for (const s of ['L', 'R']) {
    const h = legFK(p, s).h, dx = spec[s][0] * L - h[0], dz = spec[s][1] * L - h[2];
    const v = Math.sqrt(Math.max(0, (0.975 * L) ** 2 - dx * dx - dz * dz));
    drop = Math.max(drop, ry + h[1] - ANKLE_H - rise(s) - v);
  }
  for (const s of ['L', 'R']) T[s] = [spec[s][0] * L, ANKLE_H + rise(s) - (ry - drop), spec[s][1] * L];
  solveLegs(p, T);
  for (const s of ['L', 'R']) plantFoot(p, s, spec[s][2], spec[s][3] || 0);
  return drop / L;
}
const mirrorSpec = sp => ({ L: [-sp.R[0], sp.R[1], -sp.R[2], sp.R[3] || 0, sp.R[4] || 0], R: [-sp.L[0], sp.L[1], -sp.L[2], sp.L[3] || 0, sp.L[4] || 0], drop: sp.drop });
const ST = {
  hachiji: { L: [0.17, 0, 0.35], R: [-0.17, 0, -0.35], drop: 0 },                 // 八字立ち（自然体）
  zen:     { L: [0.15, 0.42, 0.05], R: [-0.15, -0.5, -0.45], drop: 0.04 },        // 前屈立ち（左前）：前膝を曲げ、後ろ脚は伸ばす
  koku:    { L: [0.02, 0.55, 0], R: [-0.02, -0.25, -1.35], drop: 0.15 },          // 後屈立ち：後ろ足は真横、体重の7割が後ろ
  kiba:    { L: [0.48, 0, 0.12], R: [-0.48, 0, -0.12], drop: 0.26 },              // 騎馬立ち
  neko:    { L: [0.04, 0.36, 0, 0.75], R: [-0.04, -0.06, -0.5], drop: 0.16 },     // 猫足立ち：前はつま先だけ
  sanchin: { L: [0.16, 0.12, -0.38], R: [-0.16, -0.12, 0.28], drop: 0.07 },       // 三戦立ち：内股に締める
  kumite:  { L: [0.1, 0.34, 0], R: [-0.12, -0.36, -0.6, 0.45], drop: 0.06 },      // 組手立ち：後ろのかかとを浮かせる
};
// 腕：引き手（拳を腰へ、手のひらを上）と、突き（中心線へまっすぐ、最後に拳を返して手のひらを下）
const KTW = 1.5;                                              // 拳をひねる量
const SH_X = () => JOFF.clavL[0] + JOFF.armL[0];
function aimRy(s, cy, D) {                                     // 胸の向き cy のとき、中心線の前方 D を指す腕の左右角
  const sg = s === 'L' ? 1 : -1, xs = sg * SH_X() * Math.cos(cy), zs = -sg * SH_X() * Math.sin(cy);
  return Math.atan2(-xs, D - zs) - cy;
}
const HIKI = s => { const sg = s === 'L' ? 1 : -1; return { arm: [0.62, 0, sg * 0.14], fore: [-2.15, 0, 0], hand: [0, sg * KTW, 0] }; };
const TSUKI = (s, lvl, cy) => ({ arm: [lvl, aimRy(s, cy, 0.62 * legLen()), 0], fore: [-0.04, 0, 0], hand: [0, (s === 'L' ? -1 : 1) * KTW, 0] });
const LV = { jodan: -1.85, chudan: -1.3 };
function setArm(p, s, A) { p['arm' + s] = A.arm.slice(); p['fore' + s] = A.fore.slice(); p['hand' + s] = A.hand.slice(); }
function blendArm(p, s, A, B, e) {                              // 突き：肘を脇に沿わせて出し、拳は最後の4割で返す。引くときは先に返す
  const out_ = B.fore[0] > A.fore[0], tw = out_ ? stepE(e, 0.6, 1) : stepE(e, 0, 0.4);
  p['arm' + s] = lerp3(A.arm, B.arm, e); p['fore' + s] = lerp3(A.fore, B.fore, e);
  p['hand' + s] = lerp3(A.hand, B.hand, tw);
}
const kE = u => stepE(u, 0, 0.16);                               // 突きは一瞬で出して、その場で止める（極め）
function kBase(t) {
  const p = N();
  p.spine = [0.02, 0, 0]; p.chest = [0, 0, 0]; p.neck = [0.02, 0, 0]; p.head = [0, 0, 0];
  add(p, 'chest', 0.015 * Math.sin(TAU * t / 4));                // ゆっくり呼吸
  return p;
}
const kOut = (p, o = {}) => out(p, Object.assign({ gL: 1, gR: 1 }, o));
// 構え（腕の形）
const KAMAE = {
  yoi: (p) => { p.armL = [-0.22, 0, 0.2]; p.foreL = [-0.55, 0, 0]; p.armR = [-0.22, 0, -0.2]; p.foreR = [-0.55, 0, 0]; },
  zen: (p) => { setArm(p, 'L', TSUKI('L', LV.chudan, 0)); setArm(p, 'R', HIKI('R')); },
  koku: (p) => { p.armL = [-1.0, -0.25, 0.35]; p.foreL = [-1.35, 0, 0]; p.handL = [0, 0.4, 0];
                 p.armR = [-0.25, 0.55, -0.1]; p.foreR = [-2.0, 0, 0]; p.handR = [0, -KTW, 0]; },
  kiba: (p) => { setArm(p, 'L', HIKI('L')); setArm(p, 'R', HIKI('R')); },
  neko: (p) => { p.armL = [-1.15, -0.3, 0.1]; p.foreL = [-1.1, 0, 0]; p.armR = [-0.35, 0.6, -0.1]; p.foreR = [-1.9, 0, 0]; p.handR = [0, -0.8, 0]; },
  sanchin: (p) => { p.armL = [-0.55, -0.2, 0.18]; p.foreL = [-1.85, 0, 0]; p.armR = [-0.55, 0.2, -0.18]; p.foreR = [-1.85, 0, 0]; },
  kumite: (p) => { p.armL = [-1.15, -0.35, 0.05]; p.foreL = [-1.3, 0, 0]; p.armR = [-0.6, 0.45, 0.05]; p.foreR = [-2.15, 0, 0]; },
};
function kStanceMove(id, name, st, kamae, yaw, cy, bounce) {
  return { id, name, f(t) {
    const p = kBase(t); boxTwist(p, yaw, cy); KAMAE[kamae](p);
    const sp = Object.assign({}, ST[st]);
    let lift = 0;
    if (bounce) { const d = dipOf(t * 2); sp.drop += 0.05 * d; lift = 0.012 * (1 - d); }
    kStance(p, sp);
    return kOut(p, { lift });
  } };
}
// 左右交互の突き（その場で）。拍ごとに、突く手が伸びると同時に反対の手を引き手へ
function kAlt(id, name, st, lvl) {
  return { id, name, f(t) {
    const p = kBase(t), n = Math.floor(t), u = t - n, s = n % 2 ? 'R' : 'L', o = s === 'L' ? 'R' : 'L', e = kE(u);
    boxTwist(p, 0, 0);
    blendArm(p, s, HIKI(s), TSUKI(s, LV[lvl], 0), e); blendArm(p, o, TSUKI(o, LV[lvl], 0), HIKI(o), e);
    kStance(p, ST[st]);
    return kOut(p);
  } };
}
// 移動基本：立ち方を保ったまま、後ろ足を支え足の近くを通して（三日月）前へ運び、前後の足を入れ替える。
// 2歩進んで2歩下がる（下がるときは前足を引く）。st は左前の立ち方、arms(p, 新しく前になった側, u) が上半身を決める
const DROPS = new Map();
function stDrop(st) { const c = DROPS.get(st); if (c && c.bf === BF) return c.d; const d = kStance(N(), st); DROPS.set(st, { bf: BF, d }); return d; }
function kStep(t, st, arms) {
  const n = Math.floor(t), u = t - n, k = ((n % 4) + 4) % 4, fwd = k < 2;
  const front = s => s === 'L' ? st.L : [-st.L[0], st.L[1], -st.L[2]];     // その足が前のときの置き場所
  const back = s => s === 'R' ? st.R : [-st.R[0], st.R[1], -st.R[2]];      // 後ろのとき
  const S = st.L[1] - st.R[1];
  // 拍の始め：k=0 左前、1 右前、2 左前（2歩前進後）、3 右前
  const lead0 = k % 2 ? 'R' : 'L', lead1 = lead0 === 'L' ? 'R' : 'L';
  const r0 = [0, 1, 2, 1][k] * S, r1 = r0 + (fwd ? S : -S), es = stepE(u, 0, 0.55), root = r0 + (r1 - r0) * es;
  const mover = fwd ? lead1 : lead0, stay = fwd ? lead0 : lead1;
  const [mA, mB] = fwd ? [back(mover), front(mover)] : [front(mover), back(mover)];
  const [sA, sB] = fwd ? [front(stay), back(stay)] : [back(stay), front(stay)];
  const mz0 = (fwd ? r0 : r0) + mA[1], mz1 = r1 + mB[1], sz = r0 + sA[1];
  const curve = Math.sin(Math.PI * es), lx = (a, b, e) => a + (b - a) * e;
  const spec = { drop: stDrop(st) };
  spec[mover] = [lx(mA[0], mB[0], es) * (1 - 0.75 * curve), lx(mz0, mz1, es) - root, lx(mA[2], mB[2], es), 0, 0.05 * curve];
  spec[stay] = [lx(sA[0], sB[0], es), sz - root, lx(sA[2], sB[2], es)];
  const p = kBase(t), np = fwd ? mover : stay;
  const r = arms(p, np, u) || {};
  kStance(p, spec);
  return kOut(p, Object.assign({ z: -root * legLen() }, r));
}
// 追い突き：着地と同時に、前になった足と同じ側の手で突く
const oiZuki = t => kStep(t, ST.zen, (p, np, u) => {
  const op = np === 'L' ? 'R' : 'L', ep = stepE(u, 0.32, 0.58);
  boxTwist(p, 0, 0);
  blendArm(p, np, HIKI(np), TSUKI(np, LV.chudan, 0), ep); blendArm(p, op, TSUKI(op, LV.chudan, 0), HIKI(op), ep);
});
// 逆突き：左前の前屈立ちで半身から、腰を正面へ切り返して後ろの手（右）で突く。次の拍で半身に戻る
function gyakuZuki(t) {
  const n = Math.floor(t), u = t - n, k = ((n % 2) + 2) % 2;
  const e = k === 0 ? kE(u) : 1 - stepE(u, 0.15, 0.75);
  const p = kBase(t);
  boxTwist(p, -0.5 + 0.55 * e, -0.55 + 0.65 * e);
  const cy = -0.55 + 0.65 * e;
  blendArm(p, 'R', HIKI('R'), TSUKI('R', LV.chudan, cy), e);
  blendArm(p, 'L', TSUKI('L', LV.chudan, -0.55), HIKI('L'), e);
  const sp = { L: ST.zen.L, R: [ST.zen.R[0], ST.zen.R[1], ST.zen.R[2] - 0.35 * (1 - e)], drop: ST.zen.drop };
  add(p, 'spine', 0.04 * e);
  kStance(p, sp);
  return kOut(p);
}
// 刻み突き：組手立ちから前の手で上段を素早く。腰を少し開いて伸ばし、すぐ戻す。続けて逆突きも
function kizami(t, withGyaku) {
  const n = Math.floor(t), u = t - n, k = ((n % 4) + 4) % 4, d = dipOf(t * 2);
  const p = kBase(t);
  const eK = (k === 0 || (!withGyaku && k === 2)) ? punchE(u) : 0, eG = withGyaku && k === 1 ? punchE(u) : 0;
  boxTwist(p, -0.55 - 0.2 * eK + 0.6 * eG, -0.6 - 0.25 * eK + 0.75 * eG);
  KAMAE.kumite(p);
  const cy = -0.6 - 0.25 * eK + 0.75 * eG;
  p.armL = lerp3(p.armL, TSUKI('L', LV.jodan, cy).arm, eK); p.foreL = lerp3(p.foreL, [-0.04, 0, 0], eK);
  p.armR = lerp3(p.armR, TSUKI('R', LV.chudan, cy).arm, eG); p.foreR = lerp3(p.foreR, [-0.04, 0, 0], eG);
  p.handR = lerp3(p.handR, [0, KTW, 0], eG); p.handL = lerp3(p.handL, [0, -KTW, 0], eK);
  if (eG) { p.armL = lerp3(p.armL, HIKI('L').arm, eG); p.foreL = lerp3(p.foreL, HIKI('L').fore, eG); }
  const busy = Math.max(eK, eG);
  const sp = { L: [ST.kumite.L[0], ST.kumite.L[1] + 0.12 * eK, 0], R: [ST.kumite.R[0], ST.kumite.R[1], -0.6 + 0.4 * eG, 0.45 + 0.3 * eG], drop: ST.kumite.drop + 0.05 * d * (1 - busy) + 0.04 * busy };
  kStance(p, sp);
  return kOut(p, { lift: 0.012 * (1 - d) * (1 - busy) });
}
// ---------- 受け ----------
// 受けの形は「肘と手首をどこに置くか、手のひらをどちらへ向けるか」で書き、腕の角度は逆に解く。
// 座標は胸から見た位置（x 左・y 上・z 前、標準体型の長さ）。体型を変えたら解き直す
function armFK(p, s) {
  const q = { armL: p.armL.slice(), armR: p.armR.slice(), clavL: [0, 0, 0], clavR: [0, 0, 0] };
  applyGirdle(q);
  let W = M.mul(M.tr(...JOFF['clav' + s]), rotOf(q['clav' + s]));
  W = M.mul(W, M.mul(M.tr(...JOFF['arm' + s]), rotOf(q['arm' + s])));
  const E = M.mul(W, M.tr(...JOFF['fore' + s]));
  const Wr = M.mul(M.mul(E, rotOf(p['fore' + s])), M.tr(...JOFF['hand' + s]));
  return { e: [E[3], E[7], E[11]], w: [Wr[3], Wr[7], Wr[11]], W: Wr };
}
function solveN(A, b) {                                         // 小さな連立方程式（ガウスの消去法）
  const n = b.length, m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}
// 腕（肩の3方向＋肘の曲げ）を、肘と手首が目標に来るよう解く。手首の向きは、手のひらが palm を向くようにひねる
function solveArm(p, s, T) {
  const sc = -JOFF.foreL[1] / 0.29, tw = T.w.map(v => v * sc), te = T.e.map(v => v * sc), sg = s === 'L' ? 1 : -1;
  p['arm' + s] = [-0.8, 0, sg * 0.3]; p['fore' + s] = [-1.2, 0, 0]; p['hand' + s] = [0, 0, 0];
  const V = [[p['arm' + s], 0], [p['arm' + s], 1], [p['arm' + s], 2], [p['fore' + s], 0]];
  const res = () => { const f = armFK(p, s); return [f.w[0] - tw[0], f.w[1] - tw[1], f.w[2] - tw[2], 0.7 * (f.e[0] - te[0]), 0.7 * (f.e[1] - te[1]), 0.7 * (f.e[2] - te[2])]; };
  for (let it = 0; it < 40; it++) {
    const r0 = res(), h = 1e-4, J = V.map(([v, i]) => { v[i] += h; const r = res(); v[i] -= h; return r.map((x, k) => (x - r0[k]) / h); });
    const A = J.map((a, i) => J.map((b, j) => a.reduce((acc, x, k) => acc + x * b[k], 0) + (i === j ? 1e-4 : 0)));
    const d = solveN(A, J.map(a => -a.reduce((acc, x, k) => acc + x * r0[k], 0)));
    V.forEach(([v, i], k) => { v[i] += clamp(d[k], -0.3, 0.3); });
    p['fore' + s][0] = Math.min(-0.02, p['fore' + s][0]);
  }
  const W = armFK(p, s).W, t = T.palm, wx = [W[0], W[4], W[8]], wz = [W[2], W[6], W[10]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  p['hand' + s] = [0, s === 'L' ? Math.atan2(dot(wz, t), -dot(wx, t)) : Math.atan2(-dot(wz, t), dot(wx, t)), 0];
  return { arm: p['arm' + s].slice(), fore: p['fore' + s].slice(), hand: p['hand' + s].slice() };
}
// 左で受けるときの形（右は左右反転して使う）。'hiki' は引き手
const EXT_R = { e: [-0.115, 0.165, 0.274], w: [-0.05, 0.12, 0.5], palm: [0, -1, 0] };          // 右手を前へ伸ばす（受けの前に）
const LOW_R = { e: [-0.15, 0.0, 0.18], w: [-0.115, -0.18, 0.34], palm: [0, -1, 0] };            // 右手を前下へ
const EAR_L = { e: [0.08, 0.15, 0.25], w: [-0.04, 0.36, 0.1], palm: [-1, 0, 0] };              // 左の拳を右耳の横へ
const UKE_DEF = {
  age:   { yaw: -0.25, prep: { L: { e: [0.15, -0.06, 0.08], w: [-0.08, -0.2, 0.13], palm: [0, 1, 0] }, R: { e: [-0.106, 0.327, 0.252], w: [-0.03, 0.42, 0.47], palm: [0, -0.3, 1] } },
           end: { L: { e: [0.26, 0.42, 0.2], w: [0.04, 0.53, 0.24], palm: [0.2, 0.3, 1] }, R: 'hiki' } },
  soto:  { yaw: -0.5, prep: { L: { e: [0.45, 0.28, 0.05], w: [0.2, 0.42, -0.02], palm: [1, 0, 0.3] }, R: EXT_R },
           end: { L: { e: [0.22, 0.02, 0.24], w: [0.18, 0.28, 0.33], palm: [-0.2, 0, -1] }, R: 'hiki' } },
  uchi:  { yaw: -0.5, prep: { L: { e: [0.12, 0.0, 0.18], w: [-0.12, -0.07, 0.13], palm: [0, -1, 0] }, R: EXT_R },
           end: { L: { e: [0.23, 0.0, 0.24], w: [0.2, 0.27, 0.32], palm: [0.3, 0, -1] }, R: 'hiki' } },
  gedan: { yaw: -0.5, prep: { L: EAR_L, R: LOW_R },
           end: { L: { e: [0.257, -0.01, 0.16], w: [0.274, -0.204, 0.307], palm: [0, -0.5, -0.85] }, R: 'hiki' } },
  shuto: { yaw: -0.9, open: true, prep: { L: EAR_L, R: LOW_R },
           end: { L: { e: [0.28, 0.0, 0.2], w: [0.24, 0.18, 0.39], palm: [0.6, 0, 0.8] }, R: { e: [-0.24, -0.06, 0.0], w: [0.0, -0.08, 0.17], palm: [0, 1, 0] } } },
};
const mirA = A => ({ arm: [A.arm[0], -A.arm[1], -A.arm[2]], fore: [A.fore[0], -A.fore[1], -A.fore[2]], hand: [A.hand[0], -A.hand[1], -A.hand[2]] });
let UKE_KF = null;
function ukeKF() {                                              // 型ごとに一度だけ解いて覚えておく
  if (UKE_KF && UKE_KF.bf === BF) return UKE_KF;
  UKE_KF = { bf: BF };
  for (const k in UKE_DEF) {
    const D = UKE_DEF[k], kf = { yaw: D.yaw, open: !!D.open };
    for (const ph of ['prep', 'end']) {
      const p = N(), L = solveArm(p, 'L', D[ph].L), R = D[ph].R === 'hiki' ? HIKI('R') : solveArm(p, 'R', D[ph].R);
      kf[ph] = { L: { L, R }, R: { L: mirA(R), R: mirA(L) } };       // 右で受けるときは左右反転
    }
    UKE_KF[k] = kf;
  }
  return UKE_KF;
}
const lerpA = (A, B, e) => ({ arm: lerp3(A.arm, B.arm, e), fore: lerp3(A.fore, B.fore, e), hand: lerp3(A.hand, B.hand, e) });
// 受けの腕：前の受けの終わり → 準備（腕を交差させて引き絞る）→ 受け。腰も半身へ切り返す
function ukeArms(p, kind, s, u, t0 = 0) {
  const K = ukeKF()[kind], o = s === 'L' ? 'R' : 'L', sg = s === 'L' ? 1 : -1;
  const a1 = stepE(u, t0, t0 + 0.32), a2 = stepE(u, t0 + 0.36, t0 + 0.6);
  const from = K.end[o], prep = K.prep[s], to = K.end[s];
  for (const x of ['L', 'R']) setArm(p, x, a2 > 0 ? lerpA(prep[x], to[x], a2) : lerpA(from[x], prep[x], a1));
  const yE = sg * K.yaw, yP = -0.3 * yE, yaw = a2 > 0 ? yP + (yE - yP) * a2 : -yE + (yP + yE) * a1;
  boxTwist(p, yaw, 1.1 * yaw);
  return K.open ? { gL: 0, gR: 0 } : {};
}
const ukeStep = (kind, st) => t => kStep(t, st, (p, np, u) => ukeArms(p, kind, np, u));
// 下段払い→逆突き（その場で）：左で払って、すぐ腰を切り返して右で突く
function gedanGyaku(t) {
  const n = Math.floor(t), u = t - n, k = ((n % 2) + 2) % 2, p = kBase(t), K = ukeKF().gedan;
  if (k === 0) {                                                // 逆突きの終わり（右手が伸びている）から払う
    const a1 = stepE(u, 0, 0.3), a2 = stepE(u, 0.34, 0.58);
    const from = { L: HIKI('L'), R: TSUKI('R', LV.chudan, 0.1) };
    for (const x of ['L', 'R']) setArm(p, x, a2 > 0 ? lerpA(K.prep.L[x], K.end.L[x], a2) : lerpA(from[x], K.prep.L[x], a1));
    const yaw = a2 > 0 ? 0.15 + (-0.5 - 0.15) * a2 : 0.05 + 0.1 * a1;
    boxTwist(p, yaw, 1.1 * yaw);
  } else {
    const e = kE(u), cy = -0.55 + 0.65 * e;
    boxTwist(p, -0.5 + 0.55 * e, cy);
    blendArm(p, 'R', HIKI('R'), TSUKI('R', LV.chudan, cy), e);
    setArm(p, 'L', lerpA(K.end.L.L, HIKI('L'), e));
  }
  kStance(p, ST.zen);
  return kOut(p);
}
// ---------- 蹴り ----------
// 片足で立つ：軸足は床の同じ場所に置いたまま、蹴り足は「膝と足首をどこへ運ぶか」と足の向きで書く。
// 位置は軸足の足首から見た座標（x 左・z 前、y は床からの高さ、脚の長さ単位）。拍の中の時刻ごとに並べ、間をなめらかにつなぐ。
// 体の重心が軸足の上に来るよう、体の中心を毎回ずらす（重心は骨の位置の重み付き平均）
const COM_W = [['pelvis', 0.15], ['spine', 0.14], ['chest', 0.2], ['head', 0.08], ['foreL', 0.05], ['foreR', 0.05],
               ['shinL', 0.1], ['shinR', 0.1], ['footL', 0.065], ['footR', 0.065]];
function comRel(p) {                                            // 体の中心から見た重心（体の向き、脚の長さ単位）
  const q = {}; for (const k in p) q[k] = p[k].slice(); applyHips(q);
  const W = skeleton(out(q)); let x = 0, z = 0;
  for (const [j, w] of COM_W) { x += w * W[j][3]; z += w * W[j][11]; }
  const L = legLen(); return [-(x - W.root[3]) / L, -(z - W.root[11]) / L];
}
function solveOne(p, s, T, it = 6) {                            // 片脚だけ足首を合わせる（膝の向きは今のまま）
  const th = p['thigh' + s], sh = p['shin' + s];
  for (let n = 0; n < it; n++) {
    const a0 = legFK(p, s).a, e = [T[0] - a0[0], T[1] - a0[1], T[2] - a0[2]];
    if (e[0] * e[0] + e[1] * e[1] + e[2] * e[2] < 1e-9) break;
    const h = 1e-3, J = [[th, 0], [th, 2], [sh, 0]].map(([v, i]) => { v[i] += h; const a = legFK(p, s).a; v[i] -= h; return [(a[0] - a0[0]) / h, (a[1] - a0[1]) / h, (a[2] - a0[2]) / h]; });
    const A = J.map((a, i) => J.map((b, j) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + (i === j ? 1e-3 : 0)));
    const d = solveN(A, J.map(a => a[0] * e[0] + a[1] * e[1] + a[2] * e[2])).map(x => clamp(x, -0.5, 0.5));
    th[0] += d[0]; th[2] += d[1]; sh[0] = Math.max(0.02, sh[0] + d[2]);
  }
}
function solveKick(p, s, Ta, Tk, it = 14) {                          // 蹴り足：太ももの3方向と膝の曲げで、膝と足首を合わせる
  const th = p['thigh' + s], sh = p['shin' + s], V = [[th, 0], [th, 1], [th, 2], [sh, 0]];
  const res = () => { const f = legFK(p, s); return [f.a[0] - Ta[0], f.a[1] - Ta[1], f.a[2] - Ta[2], 0.7 * (f.k[0] - Tk[0]), 0.7 * (f.k[1] - Tk[1]), 0.7 * (f.k[2] - Tk[2])]; };
  for (let n = 0; n < it; n++) {
    const r0 = res();
    if (r0.reduce((a, x) => a + x * x, 0) < 1e-5) break;          // 前のフレームの解から始めるので、ふつうは数回で終わる
    const h = 1e-4, J = V.map(([v, i]) => { v[i] += h; const r = res(); v[i] -= h; return r.map((x, k) => (x - r0[k]) / h); });
    const A = J.map((a, i) => J.map((b, j) => a.reduce((acc, x, k) => acc + x * b[k], 0) + (i === j ? 1e-4 : 0)));
    const d = solveN(A, J.map(a => -a.reduce((acc, x, k) => acc + x * r0[k], 0)));
    V.forEach(([v, i], k) => { v[i] += clamp(d[k], -0.3, 0.3); });
    sh[0] = Math.max(0.02, sh[0]);
  }
  return res().reduce((a, x) => a + x * x, 0);                    // 残ったずれ（2乗和）
}
// 前のコマの解から解いて合わなければ（太ももの角度の表し方が行き詰まる向きで止まることがある）、
// seeds の姿勢から解き直して、いちばん合ったものを使う
function solveKickSafe(p, s, Ta, Tk, seeds) {
  const th = 'thigh' + s, sh = 'shin' + s;
  let err = solveKick(p, s, Ta, Tk);
  if (err < 1e-4) return err;
  let best = [p[th].slice(), p[sh].slice()];
  for (const [t0, s0] of seeds) {
    p[th] = t0.slice(); p[sh] = s0.slice();
    const e = solveKick(p, s, Ta, Tk, 40);
    if (e < err) { err = e; best = [p[th].slice(), p[sh].slice()]; }
    if (err < 1e-4) break;
  }
  p[th] = best[0]; p[sh] = best[1];
  return err;
}
const nrm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const footDirs = (yaw, tilt) => ({ toe: [Math.sin(yaw) * Math.cos(tilt), -Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)],
                                   sole: [-Math.sin(yaw) * Math.sin(tilt), -Math.cos(tilt), -Math.cos(yaw) * Math.sin(tilt)] });
function aimFoot(p, s, toe, sole) {                             // 足先 toe、足裏 sole の向きに足を向ける
  const z = nrm(toe), n = sole.map(x => -x), dz = n[0] * z[0] + n[1] * z[1] + n[2] * z[2];
  const y = nrm(n.map((x, i) => x - dz * z[i])), x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  const Rw = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1];
  p['foot' + s] = eulerYXZ(M.mul(transpose3(M.mul(rotOf(p['thigh' + s]), rotOf(p['shin' + s]))), Rw));
}
// 蹴りの形は「太もも（股関節→膝）とすね（膝→足首）をどちらへ向けるか」で書く。
// 向きを時刻ごとに並べてなめらかな曲線でつなぐので、膝は股関節のまわりを、足首は膝のまわりを弧を描いて動く（脚の長さは変わらない）。
// lean = 上体全体の傾き [前(+)後ろ(-), 右へ(+)左へ(-)]。腰ごと倒し、頭は少し起こして目線を保つ
const KF_FIELDS = ['d1', 'd2', 'toe', 'sole', 'sup', 'yaw', 'cy', 'lean', 'nk', 'lift', 'ext', 'drop', 'heel'];
function floorKey(D) {                                          // 蹴り足が床にあるとき（立ち方のまま）の値
  if (D._fk && D._fk.bf === BF) return D._fk.v;
  const ks = D.ks, ss = ks === 'L' ? 'R' : 'L', p = N();
  boxTwist(p, D.yaw || 0, D.cy || 0);
  const drop = kStance(p, D.st), f = legFK(p, ks), sub = (a, b) => nrm([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
  const v = { d1: sub(f.k, f.h), d2: sub(f.a, f.k), ...footDirs(D.st[ks][2], D.st[ks][3] || 0), sup: D.st[ss][2], yaw: D.yaw || 0, cy: D.cy || 0,
              lean: [0, 0], nk: [0, 0], lift: 0, ext: 0, drop, heel: 0, stop: true, thigh: p['thigh' + ks].slice(), shin: p['shin' + ks].slice() };
  D._fk = { bf: BF, v }; return v;
}
const DIR_FIELDS = new Set(['d1', 'd2', 'toe', 'sole']);
// 2つの向きの間を、近い側の弧に沿って割合 w だけ回す
function slerpDir(a, b, w) {
  const p = nrm(a), q = nrm(b), c = clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1), ang = Math.acos(c);
  if (ang < 1e-4) return p;
  const sa = Math.sin(ang);
  if (sa < 1e-3) return nrm(p.map((x, i) => x + (q[i] - x) * w));   // ちょうど反対向きは決めようがないので数で混ぜる（使わない）
  const k0 = Math.sin((1 - w) * ang) / sa, k1 = Math.sin(w * ang) / sa;
  return p.map((x, i) => k0 * x + k1 * q[i]);
}
// エルミート曲線：stop の付いた時刻（床・蹴り切り）では止まり、途中の時刻（抱え込み）は止まらずに通り抜ける
function sampleKeys(keys, u) {
  let i = 0; while (i < keys.length - 2 && u > keys[i + 1].t) i++;
  const A = keys[i], B = keys[i + 1], dt = B.t - A.t || 1, s = clamp((u - A.t) / dt, 0, 1);
  const tan = (j, f) => {
    const K = keys[j]; if (K.stop || j === 0 || j === keys.length - 1) return null;
    const P = keys[j - 1], Q = keys[j + 1], w = (Q.t - P.t) || 1;
    return Array.isArray(K[f]) ? K[f].map((_, c) => (Q[f][c] - P[f][c]) / w) : (Q[f] - P[f]) / w;
  };
  const h00 = 2 * s ** 3 - 3 * s * s + 1, h10 = s ** 3 - 2 * s * s + s, h01 = -2 * s ** 3 + 3 * s * s, h11 = s ** 3 - s * s, o = {};
  // 向き（太もも・すね・足先・足裏）は数を混ぜず、球の上を一定の速さで回す。
  // 抱え込み（すねが下・後ろ）→ 蹴り切り（すねが前・上）のように向きが反対近くまで変わると、
  // 数を混ぜた途中のベクトルがほぼ 0 になり、向きが1コマで裏返る（つま先が飛ぶ）ため。
  // 止まる時刻（stop）では速さ 0、通り抜ける時刻では止まらずに進む
  const w = h01 + h10 * (A.stop ? 0 : 1) + h11 * (B.stop ? 0 : 1);
  for (const f of KF_FIELDS) {
    if (DIR_FIELDS.has(f)) { o[f] = slerpDir(A[f], B[f], w); continue; }
    const m1 = tan(i, f), m2 = tan(i + 1, f), a = A[f], b = B[f];
    o[f] = Array.isArray(a) ? a.map((x, c) => h00 * x + h10 * dt * (m1 ? m1[c] : 0) + h01 * b[c] + h11 * dt * (m2 ? m2[c] : 0))
                            : h00 * a + h10 * dt * (m1 || 0) + h01 * b + h11 * dt * (m2 || 0);
  }
  return o;
}
function leanTrunk(p, lean) {                                   // 骨盤から胸まで、合わせて lean だけ倒す（applyHips が骨盤の傾きを打ち消す分を足しておく）
  const [fx, sz] = lean;
  add(p, 'pelvis', 0.6 * fx, 0, 0.6 * sz);                       // rz が正 = 上体が右へ倒れる（左の腰が上がる）
  add(p, 'spine', 0.3 * fx + 0.25 * fx, 0, 0.36 * sz + 0.25 * sz);
  add(p, 'chest', 0.18 * fx + 0.15 * fx, 0, 0.18 * sz + 0.15 * sz);
  add(p, 'neck', -0.45 * fx, 0, -0.45 * sz);                     // 頭は少し起こす
}
function kickMove(id, name, D) {
  const warm = {};
  return { id, name, f(t) {
    const n = Math.floor(t), u = t - n, nb = D.beats || 2, k = ((n % nb) + nb) % nb;
    const F = floorKey(D), ks = D.ks, ss = ks === 'L' ? 'R' : 'L', L = legLen();
    const keys = D.keys.map(K => K === 'floor' ? Object.assign({}, F, { t: 0 }) : Object.assign({}, F, { stop: false }, K));
    const last = keys.length - 1, floorFrom = keys[last - 1].d1 === F.d1 ? keys[last - 1].t : 2;
    const p = kBase(t);
    if (k !== 0 || u >= floorFrom) {                             // 両足が床にある間は、ふつうの立ち方
      boxTwist(p, F.yaw, F.cy);
      const g = D.arms ? D.arms(p, 0, F) : null;
      kStance(p, D.st); warm[ks] = { th: p['thigh' + ks].slice(), sh: p['shin' + ks].slice() };
      return kOut(p, g || {});
    }
    const K = sampleKeys(keys, u);
    boxTwist(p, K.yaw, K.cy); leanTrunk(p, K.lean); add(p, 'neck', K.nk[0], K.nk[1], 0);
    const g = D.arms ? D.arms(p, K.lift, K) : null;
    const w = warm[ks];                                          // 蹴り足は直前の解から始める
    p['thigh' + ks] = w ? w.th.slice() : F.thigh.slice(); p['shin' + ks] = w ? w.sh.slice() : F.shin.slice();
    p['thigh' + ss] = [-0.2, K.sup, 0]; p['shin' + ss] = [0.3, 0, 0];
    const S0 = D.st[ss], rootY = JOFF.root[1] - K.drop * L, Lt = -JOFF.shinL[1], Ls = -JOFF.footL[1];
    const d1 = nrm(K.d1), d2 = nrm(K.d2);
    let r = [-S0[0], -S0[1]];                                    // 軸足から見た体の中心
    const solve = () => {
      solveOne(p, ss, [-r[0] * L, ANKLE_H - rootY, -r[1] * L]);
      for (let j = 0; j < 2; j++) {                              // 股関節の位置は腰の向きで少し動くので、2回合わせる
        const h = legFK(p, ks).h, kn = h.map((x, c) => x + Lt * d1[c]), an = kn.map((x, c) => x + Ls * d2[c]);
        solveKickSafe(p, ks, an, kn, [[F.thigh, F.shin], [[-1.2, 0, 0], [1.2, 0, 0]], [[0, 0, 0], [0.3, 0, 0]]]);
      }
    };
    solve();
    // 軸足のかかとを heel だけ浮かせると、床に着くのは足指の付け根だけになる。
    // 付け根（足首から前へ BALL_Z、足裏の高さ）が床に残るよう体を rise だけ持ち上げ、重心も付け根の上へ寄せる
    const th = K.heel || 0, rise = BALL_Z * Math.sin(th) + ANKLE_H * Math.cos(th) - ANKLE_H;
    const ball = BALL_Z * Math.cos(th) - ANKLE_H * Math.sin(th), b = Math.min(1, th / 0.3), td = footDirs(K.sup, 0).toe;
    const aim = [b * td[0] * ball / L, (1 - b) * 0.04 + b * td[2] * ball / L];   // 重心を置く場所（軸足の足首から、脚の長さ単位）
    const wt = Math.min(1, K.lift / 0.6);                        // 脚が床を離れる前に、重心を軸足へ移し終える
    for (let pass = 0; pass < 2 && wt > 0.01; pass++) {          // 重心を軸足の上へ寄せて、解き直す
      const c = comRel(p);
      r = [r[0] - wt * (r[0] + c[0] - aim[0]), r[1] - wt * (r[1] + c[1] - aim[1])];
      solve();
    }
    warm[ks] = { th: p['thigh' + ks].slice(), sh: p['shin' + ks].slice() };
    plantFoot(p, ss, K.sup, th);
    aimFoot(p, ks, K.toe, K.sole);
    const o = Object.assign({ x: -(S0[0] + r[0]) * L, z: -(S0[1] + r[1]) * L }, g || {});
    o.lift = (o.lift || 0) + rise;
    return kOut(p, o);
  } };
}
// 腕の形
const ARMS_YOKO = (p, e) => { setArm(p, 'R', HIKI('R')); setArm(p, 'L', lerpA(HIKI('L'), { arm: [-0.15, 0, 1.15], fore: [-0.25, 0, 0], hand: [0, -0.6, 0] }, e)); };
const ARMS_HIZA = (p, e, K) => {                                // 相手の首をつかんで、膝に合わせて引き下ろす
  const A = { L: { arm: [-1.75, -0.3, 0.1], fore: [-0.35, 0, 0], hand: [0, 0, 0] }, R: { arm: [-1.75, 0.3, -0.1], fore: [-0.35, 0, 0], hand: [0, 0, 0] } };
  const B = { L: { arm: [-0.65, -0.25, 0.15], fore: [-1.7, 0, 0], hand: [0, 0, 0] }, R: { arm: [-0.65, 0.25, -0.15], fore: [-1.7, 0, 0], hand: [0, 0, 0] } };
  for (const s of ['L', 'R']) setArm(p, s, lerpA(A[s], B[s], K.ext));
  return { gL: 0.85, gR: 0.85 };
};
const ARMS_TSURU = (p) => { setArm(p, 'L', ukeKF().age.end.L.L); setArm(p, 'R', ukeKF().gedan.end.R.R); };
const ZEN_H = { L: ST.zen.L, R: [ST.zen.R[0], ST.zen.R[1], ST.zen.R[2] - 0.35], drop: ST.zen.drop };   // 半身の前屈立ち
// 1拍の時間割：抱え込み → 蹴り出し（止める）→ 止め → 引き戻し → 下ろす
const kickKeys = (chamber, strike, T = { lift: 0.22, snap: 0.36, hold: 0.44, back: 0.6, down: 0.86 }) =>
  ['floor', { t: T.lift, lift: 1, ...chamber }, { t: T.snap, lift: 1, ext: 1, stop: true, ...strike }, { t: T.hold, lift: 1, ext: 1, stop: true, ...strike },
   { t: T.back, lift: 1, ...chamber }, { t: T.down, stop: true }, { t: 1, stop: true }];
// 前蹴り（蹴上げ・後ろ足）：膝を胸の前まで上げ、かかとをお尻の下に残してから、膝を高いまま足先を上へ弾く。
// 軸足はかかとを浮かせ、上体は後ろへ倒して釣り合う。右は引き手、左はみぞおちの前
const ARMS_MAE = (p) => {
  setArm(p, 'R', HIKI('R'));                                    // 蹴る側は腰へ引く
  setArm(p, 'L', { arm: [-1.2, -0.12, 0.28], fore: [-1.05, 0, 0], hand: [0, -0.25, 0] });   // 反対の手はみぞおちの前
};
// 抱え込みの足は、すねに対して直角（足指を反らせて中足を出す用意）。足の甲が前、足裏が下を向く
const MAE = {
  chamber: { stop: true, d1: [0, 0.97, 0.24], d2: [0, -0.9, -0.44], toe: [0, -0.44, 0.9], sole: [0, -0.9, -0.44], yaw: -0.12, cy: -0.1, lean: [-0.22, 0], heel: 0.45 },
  strike:  { d1: [0, 0.9, 0.44], d2: [0, 0.72, 0.7], toe: [0, 1, 0.12], sole: [0, -0.08, 1], yaw: 0.02, cy: 0, lean: [-0.42, 0], heel: 0.6 },
  // 床と抱え込みの間：膝を曲げてすねを後ろへたたみながら、太ももを前へ。脚を伸ばしたまま振ると、足先が床の下を通ってしまう
  pass:    { lift: 0.85, d1: [0, -0.5, 0.87], d2: [0, -0.8, -0.6], toe: [0, -0.7, 0.7], sole: [0, -0.7, -0.7], yaw: -0.2, cy: -0.2, lean: [-0.1, 0], heel: 0.25 },
};
// 蹴り出す前：太ももはそのままで膝を曲げ、かかとを床から離す（そのあいだに重心を軸足へ移す）
MAE.bend = { lift: 0.5, d2: [0, -0.6, -0.8], toe: [0, -0.3, 0.95], sole: [0, -0.95, -0.3], heel: 0.1 };
// 床 → かかとを離す → たたむ → 抱え込み（止める）→ 蹴り出し（止める）→ 止め → 抱え込み → たたむ → かかとを離す → 床
const maeKeys = (T) => ['floor', { t: T.bend, ...MAE.bend }, { t: T.pass, ...MAE.pass }, { t: T.lift, lift: 1, ...MAE.chamber },
  { t: T.snap, lift: 1, ext: 1, stop: true, ...MAE.strike }, { t: T.hold, lift: 1, ext: 1, stop: true, ...MAE.strike },
  { t: T.back, lift: 1, ...MAE.chamber }, { t: T.pass2, ...MAE.pass }, { t: T.bend2, ...MAE.bend }, { t: T.down, stop: true }, { t: 1, stop: true }];
const KICKS = {
  mae: { st: ST.zen, ks: 'R', yaw: -0.3, cy: -0.3, arms: ARMS_MAE,
    keys: maeKeys({ bend: 0.07, pass: 0.16, lift: 0.30, snap: 0.48, hold: 0.58, back: 0.76, pass2: 0.85, bend2: 0.91, down: 0.97 }) },
  // 回し蹴り（後ろ足・足の甲）：膝を胸の前まで上げ、かかとをお尻の下に残す。
  // そこから膝下を外側へ水平に回し、膝は前を指したまま足の甲を頭の高さへ出す。
  // すねの向きを一気に反対まで回すと、最短の弧が頭の上を通って前蹴りのように見える。
  // 上体は蹴り足と反対側へ倒し、軸足はかかとを浮かせて回す
  mawashi: { st: ST.kumite, ks: 'R', yaw: -0.55, cy: -0.6, arms: (p) => KAMAE.kumite(p),
    keys: ['floor',
      { t: 0.08, lift: 0.55, heel: 0.2, d2: [0.1, -0.55, -0.83], toe: [0.1, -0.15, 0.99], sole: [-0.2, -0.95, -0.15], yaw: -0.35, cy: -0.4, sup: 0.25, lean: [0, -0.08] },
      { t: 0.16, lift: 0.9, heel: 0.4, d1: [0.1, 0.15, 0.98], d2: [0.15, -0.78, -0.6], toe: [0.12, -0.3, 0.95], sole: [-0.15, -0.9, -0.4], yaw: -0.05, cy: -0.15, sup: 0.5, lean: [-0.04, -0.16] },
      { t: 0.26, stop: true, lift: 1, heel: 0.5, d1: [0.12, 0.92, 0.37], d2: [0.1, -0.72, -0.69], toe: [0.12, -0.2, 0.97], sole: [-0.25, -0.9, -0.35], yaw: 0.15, cy: 0.0, sup: 0.7, lean: [-0.06, -0.28] },
      { t: 0.36, lift: 1, heel: 0.55, d1: [0.02, 0.78, 0.63], d2: [-0.7, -0.25, -0.67], toe: [-0.35, -0.1, 0.93], sole: [-0.7, -0.7, -0.15], yaw: 0.45, cy: 0.2, sup: 0.95, lean: [-0.1, -0.38] },
      { t: 0.44, lift: 1, heel: 0.58, d1: [-0.06, 0.7, 0.71], d2: [-0.75, 0.2, 0.63], toe: [-0.4, 0.15, 0.9], sole: [-0.65, -0.75, -0.1], yaw: 0.8, cy: 0.4, sup: 1.2, lean: [-0.28, -0.48] },
      { t: 0.52, stop: true, lift: 1, ext: 1, heel: 0.6, d1: [-0.08, 0.72, 0.69], d2: [0.04, 0.42, 0.91], toe: [0.04, 0.28, 0.96], sole: [-0.35, -0.9, 0.12], yaw: 1.05, cy: 0.55, sup: 1.4, lean: [-0.42, -0.5] },
      { t: 0.60, stop: true, lift: 1, ext: 1, heel: 0.6, d1: [-0.08, 0.72, 0.69], d2: [0.04, 0.42, 0.91], toe: [0.04, 0.28, 0.96], sole: [-0.35, -0.9, 0.12], yaw: 1.05, cy: 0.55, sup: 1.4, lean: [-0.42, -0.5] },
      { t: 0.68, lift: 1, heel: 0.58, d1: [-0.06, 0.7, 0.71], d2: [-0.75, 0.2, 0.63], toe: [-0.4, 0.15, 0.9], sole: [-0.65, -0.75, -0.1], yaw: 0.8, cy: 0.4, sup: 1.2, lean: [-0.28, -0.48] },
      { t: 0.76, lift: 1, heel: 0.55, d1: [0.02, 0.78, 0.63], d2: [-0.7, -0.25, -0.67], toe: [-0.35, -0.1, 0.93], sole: [-0.7, -0.7, -0.15], yaw: 0.45, cy: 0.2, sup: 0.95, lean: [-0.1, -0.38] },
      { t: 0.84, stop: true, lift: 1, heel: 0.5, d1: [0.12, 0.92, 0.37], d2: [0.1, -0.72, -0.69], toe: [0.12, -0.2, 0.97], sole: [-0.25, -0.9, -0.35], yaw: 0.15, cy: 0.0, sup: 0.7, lean: [-0.06, -0.28] },
      { t: 0.91, lift: 0.85, heel: 0.28, d1: [0.1, 0.12, 0.99], d2: [0.15, -0.75, -0.64], toe: [0.1, -0.3, 0.95], sole: [-0.15, -0.9, -0.4], yaw: -0.15, cy: -0.25, sup: 0.4, lean: [-0.03, -0.1] },
      { t: 0.96, lift: 0.4, heel: 0.1, d2: [0.1, -0.5, -0.86], toe: [0.1, -0.1, 0.99], sole: [-0.15, -0.97, -0.1], yaw: -0.4, cy: -0.45, sup: 0.15, lean: [0, -0.04] },
      { t: 0.99, stop: true }, { t: 1, stop: true }] },
  // 横蹴り（蹴込み）：騎馬立ちから膝を胸の前へ抱え、腰を返しながら足刀を真横へ突き出す。上体は反対側へ倒す
  yoko: { st: ST.kiba, ks: 'L', arms: (p, e) => ARMS_YOKO(p, e),
    keys: kickKeys({ d1: [0.55, 0.35, 0.75], d2: [-0.45, -0.85, -0.1], toe: [0, -0.3, 1], sole: [0.3, -1, 0], yaw: -0.35, cy: -0.25, sup: -0.5, nk: [0, 1.0], lean: [0, 0.2], drop: 0.14 },
                   { d1: [1, 0.12, 0.05], d2: [1, 0.12, 0.05], toe: [0, -0.35, 0.94], sole: [1, 0, 0], yaw: -0.75, cy: -0.5, sup: -1.0, nk: [0, 1.3], lean: [0, 0.75], drop: 0.12 }) },
  // 後ろ蹴り：膝を胸へ抱えてから、膝を下へ落としつつかかとを真後ろへ。上体は前へ倒し、肩越しに見る
  ushiro: { st: ST.zen, ks: 'R', yaw: -0.3, cy: -0.3, arms: (p) => KAMAE.kumite(p),
    keys: ['floor',
      { t: 0.22, lift: 1, d1: [0, 0.45, 1], d2: [0, -0.6, -0.8], toe: [0, -0.5, 1], sole: [0, -1, -0.5], lean: [0.2, 0], nk: [0, -0.5] },
      { t: 0.31, lift: 1, d1: [0, -0.75, -0.65], d2: [0, 0.1, -1], toe: [0, -1, -0.1], sole: [0, 0.1, -1], lean: [0.55, 0], nk: [-0.3, -1.0] },
      { t: 0.38, lift: 1, ext: 1, stop: true, d1: [-0.05, 0.12, -1], d2: [-0.05, 0.15, -1], toe: [0, -1, 0], sole: [0, 0, -1], lean: [0.85, 0], nk: [-0.45, -1.3], yaw: -0.4, cy: -0.45 },
      { t: 0.46, lift: 1, ext: 1, stop: true, d1: [-0.05, 0.12, -1], d2: [-0.05, 0.15, -1], toe: [0, -1, 0], sole: [0, 0, -1], lean: [0.85, 0], nk: [-0.45, -1.3], yaw: -0.4, cy: -0.45 },
      { t: 0.54, lift: 1, d1: [0, -0.85, -0.5], d2: [0, -0.5, -0.85], toe: [0, -1, -0.1], sole: [0, 0.1, -1], lean: [0.5, 0], nk: [-0.3, -1.0] },
      { t: 0.64, lift: 1, d1: [0, 0.45, 1], d2: [0, -0.6, -0.8], toe: [0, -0.5, 1], sole: [0, -1, -0.5], lean: [0.2, 0], nk: [0, -0.5] },
      { t: 0.86, stop: true }, { t: 1, stop: true }] },
  // 裏回し蹴り：前の足の膝を斜め前へ抱え、相手の外側へ脚を伸ばしてから、膝をたたみつつかかとを外から内へ引っかける
  ura: { st: ST.kumite, ks: 'L', yaw: -0.55, cy: -0.6, arms: (p) => KAMAE.kumite(p),
    keys: ['floor',
      { t: 0.2, lift: 1, d1: [-0.4, 0.3, 0.85], d2: [-0.3, -0.75, 0.45], toe: [-0.3, -0.3, 1], sole: [0, -1, -0.3], yaw: -0.7, cy: -0.6, sup: -0.9, lean: [-0.1, 0.25] },
      { t: 0.32, lift: 1, d1: [-0.45, 0.4, 0.8], d2: [-0.5, 0.5, 0.7], toe: [-0.3, 0.8, -0.5], sole: [0.4, 0.5, 0.75], yaw: -0.85, cy: -0.6, sup: -1.1, lean: [-0.25, 0.5] },
      { t: 0.44, lift: 1, ext: 1, stop: true, d1: [0.05, 0.4, 0.92], d2: [0.6, 0.15, -0.35], toe: [0.2, 0.9, 0.3], sole: [0.3, 0.2, 0.9], yaw: -0.85, cy: -0.6, sup: -1.2, lean: [-0.3, 0.6] },
      { t: 0.6, lift: 1, d1: [-0.4, 0.3, 0.85], d2: [-0.3, -0.75, 0.45], toe: [-0.3, -0.3, 1], sole: [0, -1, -0.3], yaw: -0.7, cy: -0.6, sup: -0.9, lean: [-0.1, 0.25] },
      { t: 0.86, stop: true }, { t: 1, stop: true }] },
  // 膝蹴り：相手を両手で引きつけながら、腰を前へ突き出して膝を突き上げる
  hiza: { st: ST.kumite, ks: 'R', yaw: -0.55, cy: -0.6, arms: ARMS_HIZA,
    keys: kickKeys({ d1: [0, -0.4, 0.9], d2: [0, -0.9, -0.4], toe: [0, -0.6, 0.8], sole: [0, -0.8, -0.6], yaw: -0.2, cy: -0.2, lean: [0.1, 0] },
                   { d1: [0.05, 0.55, 0.84], d2: [0, -0.75, -0.65], toe: [0, -0.8, -0.5], sole: [0, -0.5, 0.8], yaw: 0.3, cy: 0.2, lean: [-0.3, 0] }) },
  // 鶴足立ち：片足で立ち、上げた足の甲を軸足の膝の裏へ添える
  tsuru: { st: ST.hachiji, ks: 'R', beats: 1, arms: ARMS_TSURU,
    keys: [{ t: 0, lift: 1, stop: true, d1: [-0.65, -0.5, 0.55], d2: [0.85, -0.35, -0.4], toe: [0.5, -0.7, -0.3], sole: [0.3, 0.4, -0.85] },
           { t: 1, lift: 1, stop: true, d1: [-0.65, -0.5, 0.55], d2: [0.85, -0.35, -0.4], toe: [0.5, -0.7, -0.3], sole: [0.3, 0.4, -0.85] }] },
  maeH: { st: ZEN_H, ks: 'R', yaw: -0.5, cy: -0.55, beats: 4, arms: (p) => { setArm(p, 'L', TSUKI('L', LV.chudan, -0.55)); setArm(p, 'R', HIKI('R')); },
          keys: maeKeys({ bend: 0.05, pass: 0.12, lift: 0.22, snap: 0.36, hold: 0.44, back: 0.6, pass2: 0.71, bend2: 0.78, down: 0.86 }) },
};
const KICK_MOVES = Object.fromEntries(Object.entries(KICKS).map(([k, D]) => [k, kickMove('kick_' + k, k, D)]));
// 前蹴り→逆突き：蹴った足を元へ戻し、すぐ腰を切り返して逆突き
function maeGyaku(t) { const n = ((Math.floor(t) % 4) + 4) % 4; return n === 1 || n === 2 ? gyakuZuki(t - 1) : KICK_MOVES.maeH.f(t); }
const KARATE_MOVES = [
  kStanceMove('hachiji', '自然体（八字立ち）', 'hachiji', 'yoi', 0, 0),
  kStanceMove('zen', '前屈立ち', 'zen', 'zen', 0, 0),
  kStanceMove('koku', '後屈立ち', 'koku', 'koku', -0.9, -0.95),
  kStanceMove('kiba', '騎馬立ち', 'kiba', 'kiba', 0, 0),
  kStanceMove('neko', '猫足立ち', 'neko', 'neko', -0.4, -0.45),
  kStanceMove('sanchin', '三戦立ち', 'sanchin', 'sanchin', 0, 0),
  kStanceMove('kumite', '組手立ち', 'kumite', 'kumite', -0.55, -0.6, true),
  kAlt('seiken', '正拳突き（中段）', 'kiba', 'chudan'),
  kAlt('jodan', '上段突き', 'kiba', 'jodan'),
  { id: 'oizuki', name: '追い突き', f: oiZuki },
  { id: 'gyaku', name: '逆突き', f: gyakuZuki },
  { id: 'kizami', name: '刻み突き', f: t => kizami(t, false) },
  { id: 'kizamigyaku', name: '刻み突き→逆突き', f: t => kizami(t, true) },
  { id: 'age', name: '上段揚げ受け', f: ukeStep('age', ST.zen) },
  { id: 'soto', name: '中段外受け', f: ukeStep('soto', ST.zen) },
  { id: 'uchi', name: '中段内受け', f: ukeStep('uchi', ST.zen) },
  { id: 'gedan', name: '下段払い', f: ukeStep('gedan', ST.zen) },
  { id: 'shuto', name: '手刀受け', f: ukeStep('shuto', ST.koku) },
  { id: 'gedangyaku', name: '下段払い→逆突き', f: gedanGyaku },
  { id: 'mae', name: '前蹴り', f: t => KICK_MOVES.mae.f(t) },
  { id: 'mawashi', name: '回し蹴り', f: t => KICK_MOVES.mawashi.f(t) },
  { id: 'yoko', name: '横蹴り', f: t => KICK_MOVES.yoko.f(t) },
  { id: 'ushiro', name: '後ろ蹴り', f: t => KICK_MOVES.ushiro.f(t) },
  { id: 'ura', name: '裏回し蹴り', f: t => KICK_MOVES.ura.f(t) },
  { id: 'hiza', name: '膝蹴り', f: t => KICK_MOVES.hiza.f(t) },
  { id: 'tsuru', name: '鶴足立ち', f: t => KICK_MOVES.tsuru.f(t) },
  { id: 'maegyaku', name: '前蹴り→逆突き', f: maeGyaku },
];
let MODE = 'dance', MOVES = DANCE_MOVES;
function lerpPose(a, b, u) {
  const o = {};
  for (const k in a) { const p = a[k], q = b[k] || p; o[k] = [p[0] + (q[0]-p[0])*u, p[1] + (q[1]-p[1])*u, p[2] + (q[2]-p[2])*u]; }
  return o;
}
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
function mixOut(A, B, u) {                                  // 振り付けの切り替えを1拍かけてつなぐ
  return { p: lerpPose(A.p, B.p, u), x: A.x + (B.x - A.x) * u, z: A.z + (B.z - A.z) * u,
           yaw: wrapA(A.yaw) + wrapA(wrapA(B.yaw) - wrapA(A.yaw)) * u, lift: A.lift + (B.lift - A.lift) * u,
           gL: A.gL + (B.gL - A.gL) * u, gR: A.gR + (B.gR - A.gR) * u };
}

// ---------- 骨格 ----------
const GROUND = [['footL', 0.07], ['footR', 0.07], ['shinL', 0.07], ['shinR', 0.07], ['root', 0.14],
                ['chest', 0.13], ['neck', 0.1], ['head', 0.11], ['handL', 0.04], ['handR', 0.04]];
const ZERO = [0, 0, 0];
function skeleton(o) {
  const base = M.mul(M.tr(o.x, 0, o.z), M.ry(Math.PI + o.yaw));   // 初期状態でカメラの方を向く
  const Wm = {};
  for (const [name, par, off] of JOINTS) {
    const r = o.p[name] || ZERO;
    const local = M.mul(M.tr(off[0], off[1], off[2]), rotOf(r));
    Wm[name] = M.mul(par ? Wm[par] : base, local);
  }
  let adj = -1e9;
  for (const [j, rad] of GROUND) adj = Math.max(adj, rad - Wm[j][7]);
  for (const k in Wm) Wm[k][7] += adj + o.lift;            // 床に着けてから、ジャンプの分だけ持ち上げる
  return Wm;
}

// ---------- 皮（スキニング）：骨はそのまま、上に1枚の皮をかぶせる ----------
// 基準姿勢 = 全関節の角度が 0 の姿勢（腕も脚もまっすぐ下）。そのときの関節の位置を覚えておく
const BIND = {};
for (const [name, par, off] of JOINTS) { const p = par ? BIND[par] : [0, 0, 0]; BIND[name] = [p[0] + off[0], p[1] + off[1], p[2] + off[2]]; }
// 肩と股の「補助の骨」：腕（太もも）と同じ位置にあり、回転は腕の半分だけ。
// 付け根の皮を 胴 → 補助 → 腕 と3段階で受け渡し、急な折れ曲がりを2か所に分ける
const JOFF = Object.fromEntries(JOINTS.map(([n, , off]) => [n, off]));
const HELPERS = [['shL', 'clavL', 'armL'], ['shR', 'clavR', 'armR'], ['hipL', 'pelvis', 'thighL'], ['hipR', 'pelvis', 'thighR']];
for (const [h, , j] of HELPERS) BIND[h] = BIND[j];
// ---------- 体型：つまみの値 → 骨の長さ・幅と、場所ごとの太さの倍率 ----------
// 骨格（身長・頭身・肩幅・腰幅）は関節の位置を、肉付き（太る・痩せる・筋肉・男女）は断面の半径を変える。
// 振り付けは関節の角度で書いてあるので、そのまま使える
const BODY = { sex: 0, fat: 0, muscle: 0.2, height: 1, heads: 6.5, shoulder: 0, hip: 0 };
const BASE_OFF = Object.fromEntries(JOINTS.map(([n, , o]) => [n, o.slice()]));
const pwl = (pts, y) => {                                     // 折れ線 [[y, 値], ...]（y は上から順）を読む
  if (y >= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) if (y >= pts[i + 1][0]) { const [y0, a] = pts[i], [y1, b] = pts[i + 1]; return a + (b - a) * (y0 - y) / (y0 - y1); }
  return pts[pts.length - 1][1];
};
const bump = (y, c, w) => Math.exp(-(((y - c) / w) ** 2));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
let BF = null;
function bodyFactors(B) {
  const s = B.sex * 0.5, f = B.fat, m = B.muscle, ht = B.height;   // つまみの「女」いっぱい = 以前の「中間」くらい（それ以上は誇張になる）
  const fk = k => f > 0 ? 1 + f * k : 1 + f * k * 0.55;      // 太る（f>0）と痩せる（f<0）。痩せるほうは控えめに
  const sc = Math.pow(ht, 0.9);                             // 背が低いほど細くもなる（少しだけずんぐり残す）
  const F = { s, sx: B.sex, f, m, ht, sc };
  // 頭身：頭の高さ = 全身 / 頭身。頭を除いた体の高さは 1.565 × 身長
  F.hs = 1.565 * ht / (0.282 * (B.heads - 1));
  // 胴：胸の下（wLow）と肩の高さ（wTop）で横幅の倍率を変え、奥行き（d）は別に決める
  F.wSh = sc * (1 + 0.16 * B.shoulder) * (1 - 0.12 * s) * (1 + 0.04 * m);
  F.wLow = sc * fk(0.22) * (1 + 0.1 * m) * (1 - 0.07 * s);
  F.wTop = F.wSh * fk(0.08) * (1 + 0.06 * m);
  F.dCh = sc * fk(0.3) * (1 + 0.15 * m) * (1 - 0.03 * s);
  F.wSp = sc * fk(0.4) * (1 - 0.13 * s) * (1 + 0.04 * m);   F.dSp = sc * fk(0.65) * (1 + 0.03 * m);   // 腰のくびれとお腹
  F.wP = sc * fk(0.3) * (1 + 0.16 * s) * (1 + 0.15 * B.hip); F.dP = sc * fk(0.35) * (1 + 0.06 * s);    // 骨盤
  F.hipBone = sc * (1 + 0.1 * s) * (1 + 0.15 * B.hip);      // 股関節の間隔
  F.gNeck = () => sc * fk(0.3) * (1 + 0.3 * m) * (1 - 0.15 * s);
  // 腕：太るのは二の腕、手首はほとんど変わらない。筋肉は肩（三角筋）・力こぶ・前腕の上
  F.gArm = y => sc * fk(pwl([[0.0, 0.4], [-0.2, 0.36], [-0.3, 0.2], [-0.54, 0.06]], y))
              * (1 + m * (0.2 * bump(y, 0.03, 0.06) + 0.28 * bump(y, -0.14, 0.08) + 0.2 * bump(y, -0.35, 0.07)))
              * (1 - s * pwl([[0, 0.1], [-0.54, 0.14]], y));
  // 脚：太るのは太もも、膝・足首は細いまま。筋肉は太ももとふくらはぎ。女性は腰回りが張り、膝から下は細い
  F.gLeg = y => sc * fk(pwl([[0.09, 0.38], [-0.25, 0.38], [-0.43, 0.12], [-0.55, 0.16], [-0.8, 0.04]], y))
              * (1 + m * (0.22 * bump(y, -0.12, 0.12) + 0.25 * bump(y, -0.55, 0.07)))
              * (1 + s * pwl([[0.09, 0.1], [-0.1, 0.05], [-0.3, -0.04], [-0.8, -0.1]], y));
  F.hand = ht * (1 - 0.08 * s) * (1 + 0.05 * m) * (f > 0 ? 1 + 0.05 * f : 1);
  F.foot = ht * (1 - 0.08 * s);
  F.bust = s < 0.05 ? 0 : s * (0.8 + 0.4 * Math.max(0, f));
  // 胴の断面の奥行き / 幅（lathe の sz）
  F.sz = { pelvis: 0.68 * F.dP / F.wP, spine: 0.64 * F.dSp / F.wSp, chest: 0.6 * F.dCh / F.wLow };
  return F;
}
const limb = (pts, g, off = 0) => pts.map(([r, y]) => [r * g(y + off), y * BF.ht]);
const chestW = y => BF.wLow + (BF.wTop - BF.wLow) * sstep(0.35, 0.8, y / 0.315);   // 胸の横幅：下から肩へ
// ---------- 胸当て：胸を、交換できる「板」として作る ----------
// 甲冑の胸当てにならい、高さごとに [y, 半幅, 前の厚み, 後ろの厚み, 角張り] で断面を決める。
// 1つの楕円を回す回転体と違い、前後の厚みを別に持てるので、首の付け根は薄く（喉が見える）、
// 肩へは僧帽筋のように平たく下り、胸は前へ張り出せる。角張り 2 = 楕円、大きいほど四角に近い
const CHEST_PLATES = {
  male: {
    rows: [[0.00, 0.145, 0.088, 0.088, 2.3],
           [0.06, 0.165, 0.098, 0.090, 2.4],
           [0.09, 0.176, 0.104, 0.092, 2.45],
           [0.12, 0.185, 0.110, 0.094, 2.5],
           [0.145, 0.189, 0.111, 0.094, 2.5],
           [0.17, 0.192, 0.112, 0.094, 2.5],                   // 乳首の高さ。胸がいちばん厚い
           [0.21, 0.186, 0.100, 0.090, 2.4],
           [0.24, 0.165, 0.078, 0.082, 2.3],                   // 鎖骨。ここから上は前が急に薄くなる
           [0.265, 0.125, 0.056, 0.068, 2.2],                  // 肩へ下りる面（喉当てが覆うところ）
           [0.285, 0.080, 0.046, 0.055, 2.1],
           [0.30, 0.052, 0.042, 0.045, 2.0]],                  // 首の付け根（首の筒の中に隠れる）
    // 胸筋：左右に1つずつの浅いふくらみ。上はなだらか、下の縁ははっきり
    pec: { x: 0.075, y: 0.165, sx: 0.05, up: 0.055, down: 0.022, a: 0.01 },
  },
  // 女性：胸郭は少し細く薄く、首の付け根と肩へ下りる面もひとまわり細い。高さの段は男性と同じ（混ぜられるように）
  female: {
    rows: [[0.00, 0.140, 0.082, 0.084, 2.3],
           [0.06, 0.155, 0.088, 0.086, 2.35],
           [0.09, 0.162, 0.091, 0.087, 2.4],                   // 胸のふくらみの付け根（下の縁）
           [0.12, 0.168, 0.094, 0.088, 2.4],
           [0.145, 0.170, 0.094, 0.088, 2.4],                  // ふくらみのいちばん前
           [0.17, 0.172, 0.094, 0.088, 2.4],
           [0.21, 0.168, 0.086, 0.085, 2.3],
           [0.24, 0.150, 0.068, 0.076, 2.2],
           [0.265, 0.112, 0.050, 0.062, 2.1],
           [0.285, 0.072, 0.040, 0.050, 2.0],
           [0.30, 0.046, 0.036, 0.040, 2.0]],
    // 胸のふくらみ：胸筋の上に左右1つずつ。上は鎖骨の下からなだらかに、下は丸く、付け根（下の縁）ははっきり。
    // 大きさは体型の bust で決まる
    bust: { x: 0.085, y: 0.145, sx: 0.052, up: 0.08, down: 0.045, a: 0.11 },
  },
};
// 男⇔女のつまみ wf（0 = 男、1 = 女）で、男女の胸当てを混ぜる。胸筋は男性、胸のふくらみは女性のものを使う
function blendPlates(A, B, wf) {
  return { rows: A.rows.map((r, i) => r.map((v, j) => v + (B.rows[i][j] - v) * wf)), pec: A.pec, bust: B.bust };
}
let CHEST_PLATE = CHEST_PLATES.male;
// 体型に合わせた断面の並び。o.dr = 外へ膨らませる量（服の厚み）、o.dz = 前後だけさらに足す量、o.dy = 上下に伸ばす量
function plateRows(def, o = {}) {
  const dr = o.dr || 0, dz = o.dz || 0, dy = o.dy || 0, ht = BF.ht;
  const raw = def.rows.map(([y, w, zf, zb, p], i, a) => {
    const k = chestW(y), d = BF.dCh * k / BF.wLow;
    return [y * ht + (i === 0 ? -dy : i === a.length - 1 ? dy : 0), w * k + dr, zf * d + dr + dz, zb * d + dr + dz, p];
  });
  if (SEG === 1) return raw;
  const out = [];                                             // 角数を上げたら、縦も曲線で細かくする
  for (let i = 0; i < raw.length - 1; i++) {
    const p0 = raw[Math.max(0, i - 1)], p1 = raw[i], p2 = raw[i + 1], p3 = raw[Math.min(raw.length - 1, i + 2)];
    for (let s = 0; s < SEG; s++) {
      const t = s / SEG, t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(raw[raw.length - 1]);
  return out;
}
// 胸筋のふくらみ（前へ足す量）。服の上では pk 倍
function pecAt(def, x, y, pk = 1) {
  const P = def.pec; if (!P) return 0;
  const a = P.a * (0.6 + BF.m) * (1 - 0.8 * Math.min(1, BF.sx)) * pk, yy = y / BF.ht - P.y;
  return a * Math.exp(-(((Math.abs(x) / BF.wLow - P.x) / P.sx) ** 2) - (yy / (yy > 0 ? P.up : P.down)) ** 2);
}
// 胸のふくらみ（前へ足す量）。bridge = 服や下着のように、左右の間を張って覆う（谷間を埋める）
function bustAt(def, x, y, bridge) {
  const P = def.bust; if (!P || !BF.bust) return 0;
  const yy = y / BF.ht - P.y, ax = Math.abs(x) / BF.wLow, dx = bridge ? Math.max(0, ax - P.x) : ax - P.x;
  const v = yy > 0 ? (yy / P.up) ** 2 : (yy / P.down) ** 4;   // 上はなだらか、下は丸く張ってから付け根で急に落ちる
  return P.a * BF.bust * BF.sc * Math.exp(-((dx / P.sx) ** 2) - v);
}
const spow = (v, e) => Math.sign(v) * Math.abs(v) ** e;
// 前の面に足すふくらみ（胸筋と胸）。s = 断面の前向きの度合い（横では 0 にして、縁をなめらかに）
const frontBump = (def, x, y, o, s) => (pecAt(def, x, y, o.pk == null ? 1 : o.pk) + bustAt(def, x, y, o.bridge)) * s;
// 断面の1点：角度 t（前 = +z）
function platePoint(def, r, t, o) {
  const [y, w, zf, zb, p] = r, e = 2 / p, c = Math.cos(t), s = Math.sin(t), x = w * spow(c, e);
  return [x, y, (s > 0 ? zf : zb) * spow(s, e) + (s > 0 ? frontBump(def, x, y, o, s) : 0)];
}
const rowAt = (rows, y) => {                                  // 高さ y の断面（間は直線で補う）
  if (y <= rows[0][0]) return rows[0];
  for (let i = 0; i < rows.length - 1; i++) if (y <= rows[i + 1][0]) {
    const a = rows[i], b = rows[i + 1], t = (y - a[0]) / (b[0] - a[0]);
    return a.map((v, j) => v + (b[j] - v) * t);
  }
  return rows[rows.length - 1];
};
// 胸当ての三角形。o.y0/o.y1 を渡すと、その高さの帯だけ（下着の帯など）
function chestTris(o = {}) {
  const def = CHEST_PLATE, n = 12 * SEG, ph = Math.PI / n;
  let rows = plateRows(def, o);
  if (o.y0 != null) { const ys = [0, 1, 2, 3, 4].map(i => o.y0 + (o.y1 - o.y0) * i / 4); rows = ys.map(y => [y, ...rowAt(rows, y).slice(1)]); }
  const ring = rows.map(r => { const a = []; for (let k = 0; k < n; k++) a.push(platePoint(def, r, ph + k * TAU / n, o)); return a; });
  const T = [], q = (a, b, c) => T.push([...a, ...b, ...c]);
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = ring[i][k], b = ring[i][(k + 1) % n], c = ring[i + 1][(k + 1) % n], d = ring[i + 1][k];
    q(a, b, c); q(a, c, d);
  }
  for (const i of [0, ring.length - 1]) { const ctr = [0, rows[i][0], 0]; for (let k = 0; k < n; k++) q(ctr, ring[i][k], ring[i][(k + 1) % n]); }
  return orient(T);
}
// 胸当ての前の面の高さ z（横 x、高さ y）。襟や胸のふくらみを前面に沿わせる用
function chestFront(x, y, o = {}) {
  const def = CHEST_PLATE, [, w, zf, , p] = rowAt(plateRows(def, o), y), e = 2 / p;
  const c = Math.min(0.999, Math.abs(x) / w) ** (1 / e), s = Math.sqrt(1 - c * c);
  return zf * s ** e + frontBump(def, x, y, o, s);
}
const scaleTris = (tris, k) => tris.map(t => t.map(v => v * k));
// 裸のときの胸の下着：胸を左右の間ごと覆う帯（胸当てを少しだけ膨らませ、高さを切ったもの）
function braParts(col) {
  if (!BF.bust) return [];
  const y0 = 0.075 * BF.ht, y1 = 0.235 * BF.ht;
  return [[chestTris({ dr: 0.005, dz: 0.001, y0, y1, pk: 0, bridge: true }), col]];
}
// 断面の折れ線 [[r, y], ...] の高さ y での半径
const PROF_R = (prof, y) => { for (let i = 0; i < prof.length - 1; i++) if (y <= prof[i + 1][1]) { const [r0, y0] = prof[i], [r1, y1] = prof[i + 1]; return r0 + (r1 - r0) * clamp((y - y0) / (y1 - y0), 0, 1); } return prof[prof.length - 1][0]; };
// つまみの値から、骨と断面を作り直す
function applyBody(B) {
  BF = bodyFactors(B);
  const F = BF, ht = F.ht, o = BASE_OFF;
  const setOff = (n, x, y, z) => { const a = JOFF[n]; a[0] = x; a[1] = y; a[2] = z; };
  for (const [n] of JOINTS) { const b = o[n]; setOff(n, b[0], b[1] * ht, b[2] * ht); }
  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1;
    setOff('clav' + s, sg * 0.03 * F.wTop, 0.255 * ht, 0.03 * ht);
    setOff('arm' + s, sg * 0.16 * F.wTop, -0.035 * ht, -0.03 * ht);
    setOff('thigh' + s, sg * 0.1 * F.hipBone, -0.04 * ht, 0);
    for (const j of ['fing', 'fing2', 'thumb', 'thumb2']) { const b = o[j + s]; setOff(j + s, b[0] * F.hand, b[1] * F.hand, b[2] * F.hand); }
  }
  for (const [name, par, off] of JOINTS) { const p = par ? BIND[par] : [0, 0, 0]; BIND[name] = [p[0] + off[0], p[1] + off[1], p[2] + off[2]]; }
  for (const [h, , j] of HELPERS) BIND[h] = BIND[j];
  // 断面
  PELVIS_PROF = BASE_PELVIS.map(([r, y]) => [r * F.wP, y * ht]);
  SPINE_PROF = BASE_SPINE.map(([r, y]) => [r * F.wSp, y * ht]);
  CHEST_PLATE = blendPlates(CHEST_PLATES.male, CHEST_PLATES.female, clamp(F.sx, 0, 1));
  HEAD_KIT = blendHeads(HEAD_KITS.male, HEAD_KITS.female, clamp(F.sx, 0, 1));
  ARM_PTS = limb(BASE_ARM, F.gArm); SLEEVE_PTS = limb(BASE_SLEEVE, F.gArm); GI_SLEEVE_PTS = limb(BASE_GI_SLEEVE, F.gArm);
  LEG_PTS = limb(BASE_LEG, F.gLeg); PANTS_PTS = limb(BASE_PANTS, F.gLeg);
  NECK_PTS = limb(BASE_NECK, F.gNeck);
  // 下ろした腕が太った胴にめり込まないよう、腕を少し外へ開く（手は腰の横、肘は腰のくびれの横）
  const armX = 0.19 * F.wTop, need = (half, rr) => half + rr + 0.015;
  const aH = Math.asin(clamp((need(0.165 * F.wP, 0.05 * F.gArm(-0.45)) - armX) / (0.54 * ht), -1, 1));
  const aE = Math.asin(clamp((need(0.145 * F.wSp, 0.06 * F.gArm(-0.25)) - armX) / (0.29 * ht), -1, 1));
  F.armOut = Math.max(0, aH - 0.12, aE - 0.12);
  // 太ももどうしがぶつかるなら、脚を少し開く
  const rT = 0.092 * F.gLeg(-0.12), hx = 0.1 * F.hipBone;
  F.legOut = Math.max(0, (rT - hx + 0.012) / (0.43 * ht));
}
// 関節の回転：オイラー角 [rx, ry, rz] か、回転行列そのもの（16要素）
function rotOf(r) { return r.length === 16 ? r : M.mul(M.ry(r[1]), M.mul(M.rx(r[0]), M.rz(r[2]))); }
const transpose3 = R => [R[0], R[4], R[8], 0, R[1], R[5], R[9], 0, R[2], R[6], R[10], 0, 0, 0, 0, 1];
// 回転を「半分だけ」にする（四元数にして、何もしない回転との中間を取る）
function halfRot(R) {
  const m00 = R[0], m01 = R[1], m02 = R[2], m10 = R[4], m11 = R[5], m12 = R[6], m20 = R[8], m21 = R[9], m22 = R[10];
  let w, x, y, z; const tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s; }
  if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
  w += 1; const l = Math.hypot(w, x, y, z); w /= l; x /= l; y /= l; z /= l;
  return [1 - 2*(y*y + z*z), 2*(x*y - z*w), 2*(x*z + y*w), 0,
          2*(x*y + z*w), 1 - 2*(x*x + z*z), 2*(y*z - x*w), 0,
          2*(x*z - y*w), 2*(y*z + x*w), 1 - 2*(x*x + y*y), 0, 0, 0, 0, 1];
}
// 肩甲帯のリズム：腕を上げると肩先も上がり、腕を前に出すと肩が前へ、後ろに引くと寄る。
// 振り付けが clav に書いた値（[0, 前後, 上下]）はその上に足す。腕は鎖骨の動きを打ち消して、狙った向きを保つ
function applyGirdle(p) {
  for (const [s, sg] of [['L', 1], ['R', -1]]) {
    const R = rotOf(p['arm' + s]);
    const dy = -R[5], dz = -R[9], dx = -R[1];                   // 胸から見た腕の向き
    const u = clamp((Math.acos(clamp(-dy, -1, 1)) - 0.5) / (Math.PI - 0.5), 0, 1);
    const extra = p['clav' + s] || ZERO;
    const elev = 0.42 * u * u * (3 - 2 * u) + extra[2];
    const pro = 0.22 * Math.max(0, dz) - 0.16 * Math.max(0, -dz) - 0.06 * Math.abs(dx) + extra[1];
    const C = [0, -sg * pro, sg * elev];
    p['clav' + s] = C;
    p['arm' + s] = M.mul(transpose3(rotOf(C)), R);
  }
}
// 骨盤のしくみ：
//  1) 脚を前に振ると、その側の腰も前へ出る（歩くときの骨盤の回旋）
//  2) 骨盤が左右に傾くと、下がった側の脚が長すぎるので、その膝を曲げて両足を床に残す
//  3) 上半身は骨盤の動きを背骨と胸で打ち消して、胸から上はあまり揺れない
//  4) 脚は骨盤の動きを打ち消して、振り付けで決めた向きを保つ
function applyHips(p) {
  const pv = p.pelvis || ZERO;
  const P = [pv[0], pv[1] - 0.16 * ((-p.thighL[0]) - (-p.thighR[0])), pv[2]];
  const Rp = rotOf(P), o = JOFF.thighL;
  const yL = Rp[4] * o[0] + Rp[5] * o[1], yR = -Rp[4] * o[0] + Rp[5] * o[1];   // 左右の股関節の高さ
  const low = yL > yR ? 'R' : 'L', d = Math.abs(yL - yR);
  if (d > 1e-4) { const a = Math.acos(clamp(1 - d / -(JOFF.shinL[1] + JOFF.footL[1]), -1, 1)) / 0.32; knees(p, a, low); add(p, 'foot' + low, -0.32 * a); }
  add(p, 'spine', -0.5 * P[0], -0.5 * P[1], -0.6 * P[2]);
  add(p, 'chest', -0.3 * P[0], -0.35 * P[1], -0.3 * P[2]);
  p.pelvis = P;
  const RT = transpose3(Rp);
  for (const s of ['L', 'R']) p['thigh' + s] = M.mul(RT, rotOf(p['thigh' + s]));
}
function addHelpers(Wm, pose) {
  for (const [h, par, j] of HELPERS) {
    const o = JOFF[j];
    Wm[h] = M.mul(Wm[par], M.mul(M.tr(o[0], o[1], o[2]), halfRot(rotOf(pose[j] || ZERO))));
  }
}
// 半径の折れ線を細かく刻んでから、なだらかにならす
function smoothProfile(pts, step) {
  const y0 = pts[0][1], y1 = pts[pts.length - 1][1], n = Math.max(2, Math.round((y0 - y1) / step));
  let r = []; const ys = [];
  for (let i = 0; i <= n; i++) {
    const y = y0 + (y1 - y0) * i / n; let k = 0;
    while (k < pts.length - 2 && y < pts[k + 1][1]) k++;
    const a = pts[k], b = pts[k + 1], t = (y - a[1]) / (b[1] - a[1]);
    r.push(a[0] + (b[0] - a[0]) * t); ys.push(y);
  }
  for (let pass = 0; pass < 3; pass++) r = r.map((v, i) => i === 0 || i === n ? v : 0.25 * r[i - 1] + 0.5 * v + 0.25 * r[i + 1]);
  return ys.map((y, i) => [r[i], y]);
}
// 骨 at の位置から下へ伸びる1本の筒。ctrl = [[y, 骨], ...]（上から順）で、
// 隣り合う2点の間にある頂点は、その2本の骨に割合を変えながら従う
function buildTube(at, ctrl, pts, col) {
  const prof = smoothProfile(pts, 0.018), n = 6 * SEG, o = BIND[at];
  const bones = [...new Set(ctrl.map(c => c[1]))];
  const P = [], Nn = [], JA = [], JB = [], Wt = [], I = [], ring = [];
  const bind = y => {                                       // y → [骨a, 骨b, bの割合]
    if (y >= ctrl[0][0]) return [ctrl[0][1], ctrl[0][1], 0];
    for (let i = 0; i < ctrl.length - 1; i++) if (y >= ctrl[i + 1][0]) {
      const s = (ctrl[i][0] - y) / (ctrl[i][0] - ctrl[i + 1][0]);
      return [ctrl[i][1], ctrl[i + 1][1], s * s * (3 - 2 * s)];
    }
    const l = ctrl[ctrl.length - 1][1]; return [l, l, 0];
  };
  const vert = (x, y, z, nx, ny, nz) => {
    const [ba, bb, w] = bind(y);
    P.push(o[0] + x, o[1] + y, o[2] + z); Nn.push(nx, ny, nz); JA.push(bones.indexOf(ba)); JB.push(bones.indexOf(bb)); Wt.push(w);
    return P.length / 3 - 1;
  };
  prof.forEach(([r, y], i) => {
    const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)];
    const dr = (a[0] - b[0]) / ((a[1] - b[1]) || 1), l = Math.hypot(1, dr), idx = [];
    for (let k = 0; k < n; k++) { const t = Math.PI / n + k * TAU / n, c = Math.cos(t), sn = Math.sin(t); idx.push(vert(c * r, y, sn * r, c / l, -dr / l, sn / l)); }
    ring.push(idx);
  });
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = ring[i][k], b = ring[i][(k + 1) % n], c = ring[i + 1][(k + 1) % n], d = ring[i + 1][k];
    I.push(a, b, c, a, c, d);
  }
  for (const [ri, up] of [[0, 1], [prof.length - 1, -1]]) {               // 両端のふた
    const [r, y] = prof[ri], ctr = vert(0, y, 0, 0, up, 0), rim = [];
    for (let k = 0; k < n; k++) { const t = Math.PI / n + k * TAU / n; rim.push(vert(Math.cos(t) * r, y, Math.sin(t) * r, 0, up, 0)); }
    for (let k = 0; k < n; k++) { const p = rim[k], q = rim[(k + 1) % n]; if (up > 0) I.push(ctr, q, p); else I.push(ctr, p, q); }
  }
  const nv = P.length / 3;
  return { bones, pos: new Float32Array(P), nrm: new Float32Array(Nn), ja: new Uint8Array(JA), jb: new Uint8Array(JB), w: new Float32Array(Wt), idx: I, col,
           wp: new Float32Array(nv * 3), vp: new Float32Array(nv * 3), vc: new Float32Array(nv * 3) };
}
const BASE_ARM = [[0.012, 0.085], [0.04, 0.075], [0.058, 0.05], [0.066, 0.015],   // 肩は丸く閉じる
                  [0.066, -0.05], [0.056, -0.2], [0.05, -0.29], [0.052, -0.37], [0.038, -0.54]];
const BASE_LEG = [[0.07, 0.09], [0.09, 0.03], [0.092, -0.1], [0.075, -0.3], [0.066, -0.43], [0.062, -0.55], [0.042, -0.78], [0.05, -0.845], [0.038, -0.885]];
const BASE_NECK = [[0.044, 0.1], [0.046, 0.06], [0.05, 0.0], [0.056, -0.06]];
let ARM_PTS = BASE_ARM, LEG_PTS = BASE_LEG, NECK_PTS = BASE_NECK;
const COVERED = new Set(['neck', 'armL', 'foreL', 'armR', 'foreR', 'thighL', 'shinL', 'thighR', 'shinR']);   // 皮の下に隠れる部品
const htCtrl = c => c.map(([y, b]) => [y * BF.ht, b]);     // 骨の段の高さも身長に合わせる
const ARM_CTRL = s => htCtrl([[0.03, 'clav' + s],   // 肩の丸みは鎖骨ごと動く（胴に残すとてっぺんがつまめる）
                       [-0.04, 'sh' + s], [-0.13, 'arm' + s], [-0.22, 'arm' + s], [-0.36, 'fore' + s]]);
const LEG_CTRL = s => htCtrl([[0.06, 'pelvis'], [-0.03, 'hip' + s], [-0.16, 'thigh' + s], [-0.35, 'thigh' + s], [-0.51, 'shin' + s]]);
const tag = (o, part) => (o.part = part, o);
function buildSkins(p) {
  return [tag(buildTube('neck', htCtrl([[0.085, 'head'], [0.035, 'neck'], [-0.03, 'chest']]), NECK_PTS, p.skin), 'neck'),
          tag(buildTube('armL', ARM_CTRL('L'), ARM_PTS, p.skin), 'arm'), tag(buildTube('armR', ARM_CTRL('R'), ARM_PTS, p.skin), 'arm'),
          tag(buildTube('thighL', LEG_CTRL('L'), LEG_PTS, p.skin), 'leg'), tag(buildTube('thighR', LEG_CTRL('R'), LEG_PTS, p.skin), 'leg')];
}

// ---------- 服（タイト）：体と同じ骨・同じ割合で動く、少し大きな2枚目の皮 ----------
// 胴は体の断面を少し膨らませた硬い部品、袖とズボンの脚は体の皮と同じウェイトで曲がる筒。
// 体と服が同じように曲がるので、すき間（厚み）が保たれて体が突き抜けない
const grow = (prof, dr, dy = 0) => prof.map(([r, y], i) => [r + dr, y + (i === 0 ? -dy : i === prof.length - 1 ? dy : 0)]);
const BASE_SLEEVE = [[0.02, 0.097], [0.054, 0.087], [0.074, 0.058], [0.08, 0.015], [0.08, -0.06], [0.079, -0.15]];   // 半袖
const BASE_PANTS  = [[0.08, 0.1], [0.1, 0.03], [0.103, -0.1], [0.086, -0.3], [0.078, -0.43], [0.074, -0.55], [0.062, -0.78], [0.066, -0.85]];
const BASE_GI_SLEEVE = [[0.022, 0.1], [0.058, 0.09], [0.078, 0.06], [0.086, 0.015], [0.087, -0.06], [0.087, -0.125]];
let SLEEVE_PTS = BASE_SLEEVE, PANTS_PTS = BASE_PANTS, GI_SLEEVE_PTS = BASE_GI_SLEEVE;
// 道着の襟：首の後ろから胸の前で左前に重なる帯（胸の表面に沿った細い板を2枚、斜めに）
function collar() {
  const k = BF.wLow, h = BF.ht, GI = { dr: 0.02, dz: 0.012, pk: 0.3, bridge: true };
  const band = (x0, y0, x1, y1, w, lift) => {
    x0 *= k; x1 *= k; y0 *= h; y1 *= h;
    const n = 8, T = [], at = (x, y) => [x, y, chestFront(x, y, GI) + lift];   // 胸の前面に沿わせる
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, xa = x0 + (x1 - x0) * t0, ya = y0 + (y1 - y0) * t0, xb = x0 + (x1 - x0) * t1, yb = y0 + (y1 - y0) * t1;
      const A = at(xa - w, ya), B = at(xa + w, ya), C = at(xb + w, yb), D = at(xb - w, yb);
      for (const t of [[...A, ...B, ...C], [...A, ...C, ...D]]) {
        const nz = (t[3] - t[0]) * (t[7] - t[1]) - (t[4] - t[1]) * (t[6] - t[0]);
        T.push(nz < 0 ? [t[0], t[1], t[2], t[6], t[7], t[8], t[3], t[4], t[5]] : t);   // 前（+z）向きにそろえる
      }
    }
    return T;
  };
  // 右前：着る人の右の襟が下、左の襟が上で右の腰へ
  return [band(-0.075, 0.29, 0.03, 0.12, 0.02, 0.006), band(0.075, 0.29, -0.06, 0.03, 0.02, 0.011)];
}
function koshiita() {
  const V = [[0.12, 0.07, -0.15], [-0.12, 0.07, -0.15], [0.085, 0.215, -0.152], [-0.085, 0.215, -0.152],
             [0.12, 0.07, -0.168], [-0.12, 0.07, -0.168], [0.085, 0.215, -0.17], [-0.085, 0.215, -0.17]]
            .map(([x, y, z]) => [x * BF.wP, y * BF.ht, z * BF.dP]);
  const F = [[0,1,2],[1,3,2],[4,6,5],[5,6,7],[0,2,4],[2,6,4],[1,5,3],[3,5,7],[2,3,6],[3,7,6],[0,4,1],[1,4,5]];
  return orient(F.map(f => f.flatMap(i => V[i])));
}
const UNDER_CLOTHES = new Set(['pelvis', 'spine', 'chest']);   // 服を着ると隠れて描かない体の部品
const rig = parts => { const T = [], C = []; for (const [tris, col] of parts) for (const t of tris) { T.push(t); C.push(col); } return mk(T, C); };
function buildClothes(p) {
  const shirt = p.top, pants = p.pants, Z = BF.sz;
  return {
    rigid: [
      ['pelvis', rig([[latheSeg(grow(PELVIS_PROF, 0.012, 0.012), 8, { sz: Z.pelvis + 0.02 }), pants],
                      [latheSeg([[0.184 * BF.wP, 0.04 * BF.ht], [0.186 * BF.wP, 0.095 * BF.ht]], 8, { sz: Z.pelvis + 0.03 }), p.belt]])],   // ズボンの腰と、腰の形に沿うベルト
      ['spine',  rig([[latheSeg(grow(SPINE_PROF, 0.012, 0.02), 8, { sz: Z.spine + 0.02 }), shirt]])],
      ['chest',  rig([[chestTris({ dr: 0.011, dz: 0.004, dy: 0.008, bridge: true }), shirt]])],
    ],
    tubes: [
      buildTube('armL', ARM_CTRL('L'), SLEEVE_PTS, shirt), buildTube('armR', ARM_CTRL('R'), SLEEVE_PTS, shirt),
      buildTube('thighL', LEG_CTRL('L'), PANTS_PTS, pants), buildTube('thighR', LEG_CTRL('R'), PANTS_PTS, pants),
    ],
    himo: rig([[latheSeg([[0.198 * BF.wP, 0.072 * BF.ht], [0.2 * BF.wP, 0.118 * BF.ht]], 10, { sz: 0.74 * BF.dP / BF.wP }), p.himo]]),   // 袴の腰ひも
    koshiita: rig([[koshiita(), p.hakama]]),                   // 馬乗袴の腰板（後ろの台形の板）
    // 道着：白い胴（少しゆったり）と、肩口だけの硬い袖。その先は布の袖がつながる
    gi: {
      rigid: [
        ['pelvis', rig([[latheSeg(grow(PELVIS_PROF, 0.012, 0.012), 8, { sz: Z.pelvis + 0.02 }), pants]])],
        ['spine',  rig([[latheSeg(grow(SPINE_PROF, 0.026, 0.02), 8, { sz: Z.spine + 0.06 }), p.gi]])],
        ['chest',  rig([[chestTris({ dr: 0.02, dz: 0.012, dy: 0.008, pk: 0.3, bridge: true }), p.gi],
                        ...collar().map(q => [q, p.giEdge])])],
      ],
      tubes: [
        buildTube('armL', ARM_CTRL('L'), GI_SLEEVE_PTS, p.gi), buildTube('armR', ARM_CTRL('R'), GI_SLEEVE_PTS, p.gi),
        buildTube('thighL', LEG_CTRL('L'), PANTS_PTS, pants), buildTube('thighR', LEG_CTRL('R'), PANTS_PTS, pants),
      ],
    },
  };
}
// 頂点ごとに2本の骨の動きを割合で混ぜる（線形ブレンドスキニング）
function drawSkin(sk, Wm, V) {
  // 骨ごとに「基準姿勢 → 今の姿勢」の行列を作っておく
  const Ms = sk.bones.map(j => { const b = BIND[j]; return M.mul(Wm[j], M.tr(-b[0], -b[1], -b[2])); });
  const P = sk.pos, Nn = sk.nrm, Wt = sk.w, JA = sk.ja, JB = sk.jb, wp = sk.wp, vp = sk.vp, vc = sk.vc, col = sk.col, nv = P.length / 3;
  for (let v = 0, i = 0; v < nv; v++, i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2], w = Wt[v], u = 1 - w, A = Ms[JA[v]], B = Ms[JB[v]];
    const px = u * (A[0]*x + A[1]*y + A[2]*z + A[3])  + w * (B[0]*x + B[1]*y + B[2]*z + B[3]);
    const py = u * (A[4]*x + A[5]*y + A[6]*z + A[7])  + w * (B[4]*x + B[5]*y + B[6]*z + B[7]);
    const pz = u * (A[8]*x + A[9]*y + A[10]*z + A[11]) + w * (B[8]*x + B[9]*y + B[10]*z + B[11]);
    wp[i] = px; wp[i + 1] = py; wp[i + 2] = pz;
    vp[i] = V[0]*px + V[1]*py + V[2]*pz + V[3]; vp[i + 1] = V[4]*px + V[5]*py + V[6]*pz + V[7]; vp[i + 2] = V[8]*px + V[9]*py + V[10]*pz + V[11];
    if (SMOOTH) {
      const a = Nn[i], b = Nn[i + 1], c = Nn[i + 2];
      const nx = u * (A[0]*a + A[1]*b + A[2]*c) + w * (B[0]*a + B[1]*b + B[2]*c);
      const ny = u * (A[4]*a + A[5]*b + A[6]*c) + w * (B[4]*a + B[5]*b + B[6]*c);
      const nz = u * (A[8]*a + A[9]*b + A[10]*c) + w * (B[8]*a + B[9]*b + B[10]*c);
      const d = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / (Math.hypot(nx, ny, nz) || 1);
      const k = 0.4 + 0.72 * (d > 0 ? d : 0), f = clamp((vp[i + 2] - 14) / 50, 0, 1);
      vc[i] = Math.min(255, col[0]*k) * (1-f) + FOG[0]*f; vc[i + 1] = Math.min(255, col[1]*k) * (1-f) + FOG[1]*f; vc[i + 2] = Math.min(255, col[2]*k) * (1-f) + FOG[2]*f;
    }
  }
  const I = sk.idx;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const x0 = vp[a], y0 = vp[a+1], z0 = vp[a+2], x1 = vp[b], y1 = vp[b+1], z1 = vp[b+2], x2 = vp[c], y2 = vp[c+1], z2 = vp[c+2];
    const ux = x1-x0, uy = y1-y0, uz = z1-z0, wx = x2-x0, wy = y2-y0, wz = z2-z0;
    if ((uy*wz-uz*wy)*x0 + (uz*wx-ux*wz)*y0 + (ux*wy-uy*wx)*z0 >= 0) continue;
    if (SMOOTH) {
      emitG([[x0, y0, z0, vc[a], vc[a+1], vc[a+2]], [x1, y1, z1, vc[b], vc[b+1], vc[b+2]], [x2, y2, z2, vc[c], vc[c+1], vc[c+2]]]);
    } else {
      // フラット：曲げた後の頂点から面の向きを求め直す
      const ax = wp[b]-wp[a], ay = wp[b+1]-wp[a+1], az = wp[b+2]-wp[a+2], bx = wp[c]-wp[a], by = wp[c+1]-wp[a+1], bz = wp[c+2]-wp[a+2];
      const nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx;
      const d = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / (Math.hypot(nx, ny, nz) || 1);
      const k = 0.4 + 0.72 * (d > 0 ? d : 0), f = clamp(((z0 + z1 + z2) / 3 - 14) / 50, 0, 1);
      emit(x0, y0, z0, x1, y1, z1, x2, y2, z2, pack(Math.min(255, col[0]*k) * (1-f) + FOG[0]*f | 0, Math.min(255, col[1]*k) * (1-f) + FOG[1]*f | 0, Math.min(255, col[2]*k) * (1-f) + FOG[2]*f | 0));
    }
  }
}
applyBody(BODY);
// ---------- 布：点の網を重力で落とし、隣どうしの距離を保たせる（袴と道着の袖で共通） ----------
// 留める点（npin 個、番号の若い順）は骨にくっついて動く（袴は腰ひも、袖は肩口）。それ以外は自由に垂れて、体のカプセルにぶつかる。
// 形を決めるのは「点と点の距離」だけ：横・縦（伸びない）、斜め（ゆがみにくい）、1つ飛ばし（折れにくい）
// 布は「網（patch）」を何枚かつないだもの。網 = 行×列の点番号の表で、列は横にぐるっと閉じる。
// 2枚の網が同じ点番号を使えば、そこで縫い合わさる（馬乗袴の股の分かれ目）
// ctrls = 骨の段の表 [[y, 骨], ...]（上から順）。vctrl[i] = 点 i がどの表に従うか（-1 = 従わない）。
// 皮と同じ割合で骨に従わせた位置を「本来の位置」とし、tmax[i] より遠くへは行かせない（腕や脚が布から抜けない）
function makeMesh({ rest, patches, npin, bone, caps, bendH = 0.3, bendV = 0.3, ITER = 2, ctrls = [], vctrl = null, tmax = null }) {
  const N = rest.length / 3, C = [], seen = new Set();
  const link = (a, b, k) => {
    if (a === b || (a < npin && b < npin)) return;
    const key = a < b ? a * 100000 + b : b * 100000 + a; if (seen.has(key)) return; seen.add(key);
    C.push(a, b, k);
  };
  let tris = 0;
  for (const P of patches) {
    const at = (r, k) => P.ids[r * P.cols + ((k % P.cols) + P.cols) % P.cols];
    for (let r = 0; r < P.rows; r++) for (let k = 0; k < P.cols; k++) {
      link(at(r, k), at(r, k + 1), 1); link(at(r, k), at(r, k + 2), bendH);
      if (r < P.rows - 1) { link(at(r, k), at(r + 1, k), 1); link(at(r, k), at(r + 1, k + 1), 0.5); link(at(r, k + 1), at(r + 1, k), 0.5); }
      if (r < P.rows - 2) link(at(r, k), at(r + 2, k), bendV);
    }
    P.at = at; tris += (P.rows - 1) * P.cols * 2;
  }
  const nc = C.length / 3, ca = new Int32Array(nc), cb = new Int32Array(nc), ck = new Float32Array(nc), cl = new Float32Array(nc);
  for (let c = 0; c < nc; c++) {
    const a = C[c * 3], b = C[c * 3 + 1];
    ca[c] = a; cb[c] = b; ck[c] = C[c * 3 + 2];
    cl[c] = Math.hypot(rest[b*3] - rest[a*3], rest[b*3+1] - rest[a*3+1], rest[b*3+2] - rest[a*3+2]);
  }
  // 点ごとに「どの2本の骨に、どんな割合で従うか」を先に決めておく（buildTube の重みと同じ考え方）
  const sbones = [...new Set(ctrls.flat().map(c => c[1]))], va = new Int8Array(N).fill(-1), vb = new Int8Array(N), vw = new Float32Array(N);
  if (vctrl) for (let i = 0; i < N; i++) {
    if (vctrl[i] < 0) continue;
    const Cl = ctrls[vctrl[i]], y = rest[i * 3 + 1]; let A = Cl[0][1], B = A, w = 0;
    if (y < Cl[0][0]) {
      A = B = Cl[Cl.length - 1][1];
      for (let j = 0; j < Cl.length - 1; j++) if (y >= Cl[j + 1][0]) { const s = (Cl[j][0] - y) / (Cl[j][0] - Cl[j + 1][0]); A = Cl[j][1]; B = Cl[j + 1][1]; w = s * s * (3 - 2 * s); break; }
    }
    va[i] = sbones.indexOf(A); vb[i] = sbones.indexOf(B); vw[i] = w;
  }
  return { N, npin, ITER, bone, caps, rest, patches, tris, ca, cb, ck, cl, sbones, va, vb, vw, tmax: tmax || new Float32Array(N), ready: false,
           tgt: new Float32Array(N * 3), pos: new Float32Array(N * 3), prv: new Float32Array(N * 3),
           nrm: new Float32Array(N * 3), vp: new Float32Array(N * 3), vcO: new Float32Array(N * 3), vcI: new Float32Array(N * 3) };
}
// 1枚の筒の布：shape(r, k) = 骨の上での最初の形。上の PIN 段を留める。init = 骨の段の表、tether = 裾での遠さの上限
function makeCloth({ NC, NR, PIN, shape, init = null, tether = 0, ...o }) {
  const N = NC * NR, rest = new Float32Array(N * 3), ids = new Int32Array(N), vctrl = new Int8Array(N).fill(-1), tmax = new Float32Array(N);
  for (let r = 0; r < NR; r++) for (let k = 0; k < NC; k++) {
    const i = r * NC + k; rest.set(shape(r, k), i * 3); ids[i] = i;
    if (init && r >= PIN) { vctrl[i] = 0; tmax[i] = tether * (r - PIN + 1) / (NR - PIN); }
  }
  return makeMesh({ rest, patches: [{ ids, rows: NR, cols: NC }], npin: PIN * NC, ctrls: init ? [init] : [], vctrl, tmax, ...o });
}
// 袴のカプセルと形（行灯も馬乗も同じ）：前は細かいひだが5本、後ろは2本。腰から広がって、膝から下はほぼまっすぐ
// 体型に合わせて、袴の太さと丈、ぶつかるカプセルの太さを変える
const hakamaCaps = () => [['hipL', 'hipR', 0.135 * BF.dP], ['thighL', 'shinL', 0.115 * BF.gLeg(-0.12)], ['thighR', 'shinR', 0.115 * BF.gLeg(-0.12)],
                          ['shinL', 'footL', 0.085 * BF.gLeg(-0.55)], ['shinR', 'footR', 0.085 * BF.gLeg(-0.55)],
                          ['foreL', 'handL', 0.05 * BF.gArm(-0.35)], ['foreR', 'handR', 0.05 * BF.gArm(-0.35)], ['handL', 'fingL', 0.045 * BF.hand], ['handR', 'fingR', 0.045 * BF.hand]];
function hakamaShape(r, k) {
  const t = r / 23, s = Math.pow(Math.min(1, t / 0.35), 0.6);
  const rx = (0.19 + 0.12 * s + 0.02 * t) * BF.wP, rz = (0.14 + 0.09 * s + 0.015 * t) * BF.dP, amp = 0.11 * Math.min(1, r / 3);
  const th = (k + 0.5) * TAU / 40, per = Math.sin(th) > 0 ? 4 : 10, f = 1 + amp * (1 - 4 * Math.abs((k % per) / per - 0.5));
  return [Math.cos(th) * rx * f, (0.1 - 0.92 * t) * BF.ht, Math.sin(th) * rz * f];
}
// 行灯袴：1枚の筒
const makeAndon = () => makeCloth({ NC: 40, NR: 24, PIN: 2, bone: 'pelvis', bendH: 0.6, caps: hakamaCaps(), shape: hakamaShape });
// 馬乗袴：股（RS 段目）までは行灯袴と同じスカート。そこから下は左右の脚の筒に分かれる。
// 左の筒 = 左半分の外側20列 ＋ 股の内側の MI 列（前から後ろへ）。右の筒も同じ。股の高さの内側の点は左右の筒で共有（縫い目）
function makeUmanori() {
  const NC = 40, NR = 24, PIN = 2, RS = 9, MI = 8, pts = [], vc = [], tm = [];
  const add = (p, ctrl = -1, t = 0) => { pts.push(...p); vc.push(ctrl); tm.push(t); return vc.length - 1; };
  const sk = [];
  for (let r = 0; r <= RS; r++) { sk.push([]); for (let k = 0; k < NC; k++) sk[r].push(add(hakamaShape(r, k))); }
  const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const front = r => mid(hakamaShape(r, 9), hakamaShape(r, 10)), back = r => mid(hakamaShape(r, 29), hakamaShape(r, 30));
  const inner = (r, u, x) => { const F = front(r), B = back(r); return [x, F[1], F[2] + (B[2] - F[2]) * u]; };
  const seam = []; for (let s = 0; s < MI; s++) seam.push(add(inner(RS, (s + 1) / (MI + 1), 0)));
  const LO = [...Array(10).keys()].map(i => 30 + i).concat([...Array(10).keys()]), RO = [...Array(20).keys()].map(i => 10 + i);
  const leg = (side, outer) => {                              // side = 0 左 / 1 右
    const cols = outer.length + MI, rows = NR - RS, ids = new Int32Array(rows * cols), sg = side ? -1 : 1;
    for (let r = RS; r < NR; r++) {
      const row = r - RS, t = 0.1 + 0.2 * row / (NR - 1 - RS);  // 本来の位置からの遠さの上限：股の近くは小さく、裾は大きく
      outer.forEach((k, j) => ids[row * cols + j] = row ? add(hakamaShape(r, k), side, t * BF.ht) : sk[RS][k]);
      for (let s = 0; s < MI; s++) {
        const u = (s + 1) / (MI + 1);                         // 左は前→後ろ、右は後ろ→前の順で並べる（どちらも外向きが表になる）
        ids[row * cols + outer.length + s] = row ? add(inner(r, side ? 1 - u : u, sg * 0.035 * Math.min(1, row / 3)), side, t * BF.ht) : seam[side ? MI - 1 - s : s];
      }
    }
    return { ids, rows, cols };
  };
  const skirt = { ids: Int32Array.from(sk.flat()), rows: RS + 1, cols: NC };
  const legCtrl = s => htCtrl([[-0.05, 'pelvis'], [-0.25, 'thigh' + s], [-0.42, 'thigh' + s], [-0.6, 'shin' + s]]);
  const patches = [skirt, leg(0, LO), leg(1, RO)];            // 先に脚の点を作ってから、全部の点の表を渡す
  return makeMesh({ rest: Float32Array.from(pts), patches, npin: PIN * NC, bone: 'pelvis', bendH: 0.6, caps: hakamaCaps(),
                    ctrls: [legCtrl('L'), legCtrl('R')], vctrl: Int8Array.from(vc), tmax: Float32Array.from(tm) });
}

// 道着の袖：肩口の硬い袖の中から始まり、すぐに広がって前腕の途中まで。前後に平たい筒（縫い目は下）
const SLEEVE_CLOTH = s => makeCloth({ NC: 20, NR: 14, PIN: 2, ITER: 4, bone: 'arm' + s, init: htCtrl([[-0.2, 'arm' + s], [-0.34, 'fore' + s]]), tether: 0.13 * BF.ht, bendH: 0.4, bendV: 0.4,
  caps: [['arm' + s, 'fore' + s, 0.072 * BF.gArm(-0.14)], ['fore' + s, 'hand' + s, 0.06 * BF.gArm(-0.35)], ['hand' + s, 'fing' + s, 0.05 * BF.hand],
         [['chest', [0.07 * BF.wLow, 0.13 * BF.ht, 0]], ['chest', [-0.07 * BF.wLow, 0.13 * BF.ht, 0]], 0.14 * BF.dCh + 0.03 * BF.bust],
         [['spine', [0.05 * BF.wSp, 0.08 * BF.ht, 0]], ['spine', [-0.05 * BF.wSp, 0.08 * BF.ht, 0]], 0.125 * BF.dSp]],   // 胴は横長なので横向きのカプセル
  shape: (r, k) => {
    // 上の2段は硬い袖の外側にかぶせる（継ぎ目の段差を隠す）。そこから広がり、前後に平たくなる
    const t = r / 13, u = Math.min(1, t / 0.3), e = u * u * (3 - 2 * u), rr = (0.093 + 0.025 * e) * BF.gArm(-0.1), th = (k + 0.5) * TAU / 20;
    return [Math.cos(th) * rr * (1 - 0.22 * e), (-0.085 - 0.39 * t) * BF.ht, Math.sin(th) * rr];
  } });
let HAKAMA, UMANORI, SLEEVES;
function buildCloths() { HAKAMA = makeAndon(); UMANORI = makeUmanori(); SLEEVES = [SLEEVE_CLOTH('L'), SLEEVE_CLOTH('R')]; }
buildCloths();

// カプセルの端：骨の名前（関節の位置）か、[骨, [x, y, z]]（骨から少しずらした点）
const capPt = (Wm, a) => {
  if (typeof a === 'string') return [Wm[a][3], Wm[a][7], Wm[a][11]];
  const M_ = Wm[a[0]], [x, y, z] = a[1];
  return [M_[0]*x + M_[1]*y + M_[2]*z + M_[3], M_[4]*x + M_[5]*y + M_[6]*z + M_[7], M_[8]*x + M_[9]*y + M_[10]*z + M_[11]];
};
// 皮と同じように、元の形を骨の割合で曲げた位置を out に書く（骨に従わない点はそのまま）
function skinRest(CL, Wm, out) {
  const b = BIND[CL.bone], rest = CL.rest, va = CL.va, vb = CL.vb, vw = CL.vw;
  const Ms = CL.sbones.map(j => M.mul(Wm[j], M.tr(-BIND[j][0], -BIND[j][1], -BIND[j][2])));
  for (let v = 0, i = 0; v < CL.N; v++, i += 3) {
    if (va[v] < 0) continue;
    const A = Ms[va[v]], B = Ms[vb[v]], w = vw[v], u = 1 - w, x = rest[i] + b[0], y = rest[i + 1] + b[1], z = rest[i + 2] + b[2];
    out[i] = u * (A[0]*x + A[1]*y + A[2]*z + A[3]) + w * (B[0]*x + B[1]*y + B[2]*z + B[3]);
    out[i + 1] = u * (A[4]*x + A[5]*y + A[6]*z + A[7]) + w * (B[4]*x + B[5]*y + B[6]*z + B[7]);
    out[i + 2] = u * (A[8]*x + A[9]*y + A[10]*z + A[11]) + w * (B[8]*x + B[9]*y + B[10]*z + B[11]);
  }
}
function simCloth(CL, Wm, dt) {
  const { N, rest, ca, cb, ck, cl, pos: P, prv: Q } = CL, pin = CL.npin, nc = ca.length;
  const Mp = Wm[CL.bone], caps = CL.caps.map(([a, b, r]) => [...capPt(Wm, a), ...capPt(Wm, b), r]);
  const place = (M, i) => {                                   // 骨の上での形 → 世界の位置
    const x = rest[i], y = rest[i + 1], z = rest[i + 2];
    P[i] = M[0]*x + M[1]*y + M[2]*z + M[3]; P[i + 1] = M[4]*x + M[5]*y + M[6]*z + M[7]; P[i + 2] = M[8]*x + M[9]*y + M[10]*z + M[11];
  };
  if (!CL.ready) {                                            // 最初は形のまま置く（すぐに垂れて落ち着く）
    for (let i = 0; i < N * 3; i += 3) place(Mp, i);
    skinRest(CL, Wm, P);                                      // 曲がった関節の先は先の骨に従わせて置く（肘の先が袖を突き抜けた状態で始めない）
    Q.set(P); CL.ready = true; CL.mPrev = Mp.slice(); CL.cPrev = caps; return;
  }
  const n = clamp(Math.ceil(dt * 300), 1, 10), h = dt / n, g = 9.8 * h * h, keep = 1 - 2.0 * h;
  const T = CL.tgt, TM = CL.tmax;
  skinRest(CL, Wm, T);
  const M0 = CL.mPrev, C0 = CL.cPrev, Mi = new Array(16), nk = caps.length, cap = new Float64Array(nk * 7);
  for (let s = 1; s <= n; s++) {
    const a = s / n;                                          // 留める骨とカプセルは前のコマから今のコマへ少しずつ動かす
    for (let j = 0; j < 16; j++) Mi[j] = M0[j] + (Mp[j] - M0[j]) * a;
    for (let c = 0; c < nk; c++) { for (let j = 0; j < 6; j++) cap[c * 7 + j] = C0[c][j] + (caps[c][j] - C0[c][j]) * a; cap[c * 7 + 6] = caps[c][6]; }
    for (let i = 0; i < pin * 3; i += 3) { place(Mi, i); Q[i] = P[i]; Q[i + 1] = P[i + 1]; Q[i + 2] = P[i + 2]; }
    for (let i = pin * 3; i < N * 3; i += 3) {                // ベルレ積分：前の位置との差が速さ
      const x = P[i], y = P[i + 1], z = P[i + 2];
      P[i] += (x - Q[i]) * keep; P[i + 1] += (y - Q[i + 1]) * keep - g; P[i + 2] += (z - Q[i + 2]) * keep;
      Q[i] = x; Q[i + 1] = y; Q[i + 2] = z;
    }
    for (let it = 0; it < CL.ITER; it++) {
      for (let c = 0; c < nc; c++) {                          // 距離を元の長さに戻す
        const A = ca[c], B = cb[c], wa = A < pin ? 0 : 1, wb = B < pin ? 0 : 1;
        if (wa + wb === 0) continue;
        const ia = A * 3, ib = B * 3, dx = P[ib] - P[ia], dy = P[ib+1] - P[ia+1], dz = P[ib+2] - P[ia+2];
        const d = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1e-9, m = (d - cl[c]) / d * ck[c] / (wa + wb);
        if (wa) { P[ia] += dx * m; P[ia+1] += dy * m; P[ia+2] += dz * m; }
        if (wb) { P[ib] -= dx * m; P[ib+1] -= dy * m; P[ib+2] -= dz * m; }
      }
      for (let i = pin * 3; i < N * 3; i += 3) {              // ひも：骨に沿った本来の位置から、点ごとに決めた距離より遠くへは行かない（腕や脚が抜けない）
        const m = TM[i / 3]; if (!m) continue;
        const dx = P[i] - T[i], dy = P[i + 1] - T[i + 1], dz = P[i + 2] - T[i + 2], d2 = dx*dx + dy*dy + dz*dz;
        if (d2 > m * m) { const k = m / Math.sqrt(d2); P[i] = T[i] + dx * k; P[i + 1] = T[i + 1] + dy * k; P[i + 2] = T[i + 2] + dz * k; }
      }
      for (let i = pin * 3; i < N * 3; i += 3) {              // 体の中に入った点は表面まで押し出す
        let x = P[i], y = P[i + 1], z = P[i + 2];
        for (let c = 0; c < nk * 7; c += 7) {
          const ax = cap[c], ay = cap[c+1], az = cap[c+2], r = cap[c+6], ux = cap[c+3] - ax, uy = cap[c+4] - ay, uz = cap[c+5] - az;
          if (y - r > ay && y - r > ay + uy) continue;           // カプセルより上にある点は調べない
          if (y + r < ay && y + r < ay + uy) continue;           // 下にある点も
          const L2 = ux*ux + uy*uy + uz*uz;
          let t = L2 > 0 ? ((x - ax)*ux + (y - ay)*uy + (z - az)*uz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = x - (ax + ux*t), dy = y - (ay + uy*t), dz = z - (az + uz*t), d2 = dx*dx + dy*dy + dz*dz;
          if (d2 < r * r && d2 > 1e-12) { const k = r / Math.sqrt(d2); x = ax + ux*t + dx*k; y = ay + uy*t + dy*k; z = az + uz*t + dz*k; }
        }
        if (y < 0.012) { y = 0.012; Q[i] += (x - Q[i]) * 0.5; Q[i + 2] += (z - Q[i + 2]) * 0.5; }   // 床：すべりにくく
        P[i] = x; P[i + 1] = y; P[i + 2] = z;
      }
    }
  }
  CL.mPrev = Mp.slice(); CL.cPrev = caps;
}
// 布は薄い1枚：表から見えたら表の色、裏（内側）から見えたら暗い裏の色で、向きを裏返して描く
function clothNormals(CL) {                                  // 点ごとの向き：横 × 下 = 外向き（網ごとに、表の上下左右の隣から）
  const { pos: P, nrm: Nn } = CL;
  for (const { at: id, rows: NR, cols: NC } of CL.patches) for (let r = 0; r < NR; r++) for (let k = 0; k < NC; k++) {
    const i = id(r, k) * 3, e = id(r, k + 1) * 3, w = id(r, k - 1) * 3, u = id(Math.max(0, r - 1), k) * 3, d = id(Math.min(NR - 1, r + 1), k) * 3;
    const ax = P[e] - P[w], ay = P[e+1] - P[w+1], az = P[e+2] - P[w+2], bx = P[d] - P[u], by = P[d+1] - P[u+1], bz = P[d+2] - P[u+2];
    const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx, l = Math.hypot(nx, ny, nz) || 1;
    Nn[i] = nx / l; Nn[i + 1] = ny / l; Nn[i + 2] = nz / l;
  }
}
// 布どうし：外側の布（袖）の点が、内側の布（袴）の表面より内へ入ったら外へ押し出す。
// 袴の点を「向きを持った小さな円板」とみなし、円板の裏側の少しの深さまでに入った袖の点だけを表へ出す（片側だけ）
const CC = { cell: 0.06, map: new Map() };
const ccKey = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0;
function clothVsCloth(outs, inner) {
  clothNormals(inner);
  const { pos: H, nrm: Hn, N } = inner, hp = inner.npin, c = CC.cell, map = CC.map;
  map.clear();
  for (let j = 0; j < N; j++) {
    const k = ccKey(Math.floor(H[j*3] / c), Math.floor(H[j*3+1] / c), Math.floor(H[j*3+2] / c));
    const b = map.get(k); if (b) b.push(j); else map.set(k, [j]);
  }
  const GAP = 0.022, DEEP = 0.09, R2 = 0.042 * 0.042;          // 表からの厚み、拾う深さ、円板の半径
  for (const CL of outs) {
    const P = CL.pos, Q = CL.prv, pin = CL.npin;
    for (let i = pin; i < CL.N; i++) {
      let x = P[i*3], y = P[i*3+1], z = P[i*3+2];
      const cx = Math.floor(x / c), cy = Math.floor(y / c), cz = Math.floor(z / c);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) {
        const list = map.get(ccKey(cx + a, cy + b, cz + e)); if (!list) continue;
        for (const j of list) {
          const dx = x - H[j*3], dy = y - H[j*3+1], dz = z - H[j*3+2], nx = Hn[j*3], ny = Hn[j*3+1], nz = Hn[j*3+2];
          const d = dx*nx + dy*ny + dz*nz;
          if (d >= GAP || d < -DEEP || dx*dx + dy*dy + dz*dz - d*d > R2) continue;
          const m = GAP - d, mo = j < hp ? m : m * 0.75, mi = m - mo;   // 袖が多めに動き、袴も少しへこむ
          x += nx * mo; y += ny * mo; z += nz * mo;
          Q[i*3] += nx * mo * 0.5; Q[i*3+1] += ny * mo * 0.5; Q[i*3+2] += nz * mo * 0.5;   // 押し出した勢いで跳ねないように
          if (mi) { H[j*3] -= nx * mi; H[j*3+1] -= ny * mi; H[j*3+2] -= nz * mi; }
        }
      }
      P[i*3] = x; P[i*3+1] = y; P[i*3+2] = z;
    }
  }
}
function drawCloth(CL, V, col, colIn) {
  const { pos: P, nrm: Nn, vp, vcO, vcI } = CL;
  clothNormals(CL);
  for (const { at: id, rows: NR, cols: NC } of CL.patches) for (let r = 0; r < NR; r++) for (let k = 0; k < NC; k++) {
    const i = id(r, k) * 3, e = id(r, k + 1) * 3, w = id(r, k - 1) * 3;
    const ax = P[e] - P[w], ay = P[e+1] - P[w+1], az = P[e+2] - P[w+2], nx = Nn[i], ny = Nn[i + 1], nz = Nn[i + 2];
    const x = P[i], y = P[i + 1], z = P[i + 2];
    vp[i] = V[0]*x + V[1]*y + V[2]*z + V[3]; vp[i + 1] = V[4]*x + V[5]*y + V[6]*z + V[7]; vp[i + 2] = V[8]*x + V[9]*y + V[10]*z + V[11];
    if (SMOOTH) {
      const dl = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2], f = clamp((vp[i + 2] - 14) / 50, 0, 1);
      // ひだの谷は暗く、山は明るく：左右の隣の真ん中が自分より外にあれば谷
      const cv = (nx * ((P[e] + P[w]) / 2 - x) + ny * ((P[e+1] + P[w+1]) / 2 - y) + nz * ((P[e+2] + P[w+2]) / 2 - z)) / (Math.hypot(ax, ay, az) || 1);
      const ko = (0.4 + 0.72 * (dl > 0 ? dl : 0)) * clamp(1 - 2.2 * cv, 0.5, 1.2), ki = (0.35 + 0.45 * (dl < 0 ? -dl : 0)) * clamp(1 + 2.2 * cv, 0.5, 1.2);
      for (let j = 0; j < 3; j++) { vcO[i + j] = Math.min(255, col[j] * ko) * (1 - f) + FOG[j] * f; vcI[i + j] = Math.min(255, colIn[j] * ki) * (1 - f) + FOG[j] * f; }
    }
  }
  const tri = (a, b, c) => {
    a *= 3; b *= 3; c *= 3;
    const x0 = vp[a], y0 = vp[a+1], z0 = vp[a+2], x1 = vp[b], y1 = vp[b+1], z1 = vp[b+2], x2 = vp[c], y2 = vp[c+1], z2 = vp[c+2];
    const ux = x1-x0, uy = y1-y0, uz = z1-z0, wx = x2-x0, wy = y2-y0, wz = z2-z0;
    const back = (uy*wz-uz*wy)*x0 + (uz*wx-ux*wz)*y0 + (ux*wy-uy*wx)*z0 >= 0;
    if (SMOOTH) {
      const vc = back ? vcI : vcO;
      emitG([[x0, y0, z0, vc[a], vc[a+1], vc[a+2]], [x1, y1, z1, vc[b], vc[b+1], vc[b+2]], [x2, y2, z2, vc[c], vc[c+1], vc[c+2]]]);
    } else {
      const px = P[b]-P[a], py = P[b+1]-P[a+1], pz = P[b+2]-P[a+2], qx = P[c]-P[a], qy = P[c+1]-P[a+1], qz = P[c+2]-P[a+2];
      const nx = py*qz-pz*qy, ny = pz*qx-px*qz, nz = px*qy-py*qx;
      const dl = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / (Math.hypot(nx, ny, nz) || 1), f = clamp(((z0 + z1 + z2) / 3 - 14) / 50, 0, 1);
      const cc = back ? colIn : col, k = back ? 0.35 + 0.45 * (dl < 0 ? -dl : 0) : 0.4 + 0.72 * (dl > 0 ? dl : 0);
      emit(x0, y0, z0, x1, y1, z1, x2, y2, z2, pack(Math.min(255, cc[0]*k) * (1-f) + FOG[0]*f | 0, Math.min(255, cc[1]*k) * (1-f) + FOG[1]*f | 0, Math.min(255, cc[2]*k) * (1-f) + FOG[2]*f | 0));
    }
  };
  for (const { at: id, rows: NR, cols: NC } of CL.patches) for (let r = 0; r < NR - 1; r++) for (let k = 0; k < NC; k++) {
    const a = id(r, k), b = id(r, k + 1), c = id(r + 1, k + 1), d = id(r + 1, k);
    tri(a, b, c); tri(a, c, d);
  }
}
const clothTris = CL => CL.tris;
const polyCount = () => {
  if (!SKIN_ON) return MODEL.count;
  const dressed = CLOTH_MODE > 0;
  let n = JOINTS.reduce((s, [j]) => s + (COVERED.has(j) || !MODEL[j] || (dressed && UNDER_CLOTHES.has(j)) ? 0 : MODEL[j].v.length / 9), 0);
  n += SKINS.reduce((s, k) => s + (dressed && k.part === 'leg' ? 0 : k.idx.length / 3), 0);
  if (!dressed) return n;
  const set = CLOTH_MODE === 2 ? CLOTHES.gi : CLOTHES;
  n += set.rigid.reduce((s, [, m]) => s + m.v.length / 9, 0) + set.tubes.reduce((s, k) => s + k.idx.length / 3, 0);
  if (CLOTH_MODE === 2) n += clothTris(SLEEVES[0]) * 2;
  if (HAKAMA_MODE) n += clothTris(HAKAMA_MODE === 1 ? HAKAMA : UMANORI) + CLOTHES.himo.v.length / 9 + (HAKAMA_MODE === 2 ? CLOTHES.koshiita.v.length / 9 : 0);
  return n;
};
