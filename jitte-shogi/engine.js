// 将棋のルールと、わざと弱いAI。ブラウザ・Worker・Node で共用。
// 盤は横11×縦13の番兵つき一次元配列。添字 = (段+1)*11 + 筋。先手の駒は正、後手は負。
(function (root) {
'use strict';
const FU = 1, KY = 2, KE = 3, GI = 4, KI = 5, KA = 6, HI = 7, OU = 8, WALL = 99;
const NAME = ['', '歩', '香', '桂', '銀', '金', '角', '飛', '玉', 'と', '成香', '成桂', '成銀', '', '馬', '龍'];
const VAL = [0, 90, 230, 260, 370, 450, 570, 650, 15000, 530, 490, 500, 490, 0, 830, 950];
const HANDVAL = [0, 100, 250, 280, 400, 490, 640, 740];
const MATE = 30000;
const G = [-11, -12, -10, -1, 1, 11];
const STEP = [[], [-11], [], [-23, -21], [-11, -12, -10, 10, 12], G, [], [],
  [-11, -12, -10, -1, 1, 11, 10, 12], G, G, G, G, [], [-11, 11, -1, 1], [-12, 12, -10, 10]];
const SLIDE = [[], [], [-11], [], [], [], [-12, 12, -10, 10], [-11, 11, -1, 1], [], [], [], [], [], [],
  [-12, 12, -10, 10], [-11, 11, -1, 1]];
const sq = (f, r) => (r + 1) * 11 + f;
const fileOf = s => s % 11, rankOf = s => ((s / 11) | 0) - 1;
const SQS = [];
for (let r = 1; r <= 9; r++) for (let f = 9; f >= 1; f--) SQS.push(sq(f, r));
const F = new Int8Array(143), R = new Int8Array(143);
SQS.forEach(s => { F[s] = fileOf(s); R[s] = rankOf(s); });
const dist = (a, b) => Math.max(Math.abs(F[a] - F[b]), Math.abs(R[a] - R[b]));

// 手 = 元 | 先<<8 | 成<<16 | 打つ駒<<17
const mk = (from, to, pro, drop) => from | to << 8 | pro << 16 | drop << 17;
const from = m => m & 255, to = m => m >> 8 & 255, pro = m => m >> 16 & 1, drop = m => m >> 17;

class Pos {
  constructor() {
    this.b = new Int8Array(143).fill(WALL);
    SQS.forEach(s => { this.b[s] = 0; });
    this.h = [new Int8Array(8), new Int8Array(8)]; // 0:先手 1:後手
    this.k = [0, 0];
    this.side = 1;
    this.stack = [];
  }
  static initial() {
    const p = new Pos(), back = [KY, KE, GI, KI, OU, KI, GI, KE, KY];
    for (let f = 1; f <= 9; f++) {
      p.b[sq(f, 9)] = back[f - 1]; p.b[sq(f, 1)] = -back[f - 1];
      p.b[sq(f, 7)] = FU; p.b[sq(f, 3)] = -FU;
    }
    p.b[sq(8, 8)] = KA; p.b[sq(2, 8)] = HI; p.b[sq(2, 2)] = -KA; p.b[sq(8, 2)] = -HI;
    p.k = [sq(5, 9), sq(5, 1)];
    return p;
  }
  clone() {
    const p = new Pos();
    p.b.set(this.b); p.h[0].set(this.h[0]); p.h[1].set(this.h[1]);
    p.k = this.k.slice(); p.side = this.side;
    return p;
  }
  key() { return this.b.join() + this.h[0].join() + this.h[1].join() + this.side; }
  make(m) {
    const s = this.side, i = s > 0 ? 0 : 1, t = to(m), d = drop(m);
    let cap = 0;
    if (d) { this.h[i][d]--; this.b[t] = s * d; }
    else {
      const fr = from(m), pc = this.b[fr];
      cap = this.b[t];
      if (cap) { const a = Math.abs(cap); if (a !== OU) this.h[i][a > 8 ? a - 8 : a]++; }
      this.b[fr] = 0;
      this.b[t] = pro(m) ? pc + s * 8 : pc;
      if (pc === s * OU) this.k[i] = t;
    }
    this.stack.push(cap);
    this.side = -s;
  }
  unmake(m) {
    const s = this.side = -this.side, i = s > 0 ? 0 : 1, t = to(m), d = drop(m), cap = this.stack.pop();
    if (d) { this.h[i][d]++; this.b[t] = 0; return; }
    const fr = from(m), pc = this.b[t];
    this.b[fr] = pro(m) ? pc - s * 8 : pc;
    this.b[t] = cap;
    if (cap) { const a = Math.abs(cap); if (a !== OU) this.h[i][a > 8 ? a - 8 : a]--; }
    if (pc === s * OU) this.k[i] = fr;
  }
  attacked(t, by) { // t に by 側の利きがあるか
    const b = this.b;
    for (let di = 0; di < 8; di++) {
      const d = STEP[OU][di];
      let s = t - d * by, pc = b[s] * by, near = true;
      while (pc === 0) { s -= d * by; pc = b[s] * by; near = false; }
      if (pc < 0 || pc === WALL || pc === -WALL) continue;
      if (near && STEP[pc].includes(d)) return true;
      if (SLIDE[pc].includes(d)) return true;
    }
    return b[t + 23 * by] === KE * by || b[t + 21 * by] === KE * by;
  }
  inCheck(side) { return this.attacked(this.k[side > 0 ? 0 : 1], -side); }
  // 王手放置を除かない生成。all=true なら不成も全部出す（人間用）
  gen(capsOnly, all) {
    const out = [], b = this.b, s = this.side, h = this.h[s > 0 ? 0 : 1];
    const add = (fr, t, a) => {
      if (a < 8 && a !== KI) {
        const rt = s > 0 ? R[t] : 10 - R[t], rf = s > 0 ? R[fr] : 10 - R[fr];
        if (rt <= 3 || rf <= 3) {
          out.push(mk(fr, t, 1, 0));
          if ((a === FU || a === KY) && rt === 1 || a === KE && rt <= 2) return;
          if (!all && (a === FU || a === KA || a === HI)) return;
        }
      }
      out.push(mk(fr, t, 0, 0));
    };
    for (let i = 0; i < 81; i++) {
      const fr = SQS[i], a = b[fr] * s;
      if (a <= 0) continue;
      const st = STEP[a], sl = SLIDE[a];
      for (let j = 0; j < st.length; j++) {
        const t = fr + st[j] * s, c = b[t];
        if (c === WALL) continue;
        if (c * s < 0 || c === 0 && !capsOnly) add(fr, t, a);
      }
      for (let j = 0; j < sl.length; j++) {
        const d = sl[j] * s;
        let t = fr + d;
        while (b[t] === 0) { if (!capsOnly) add(fr, t, a); t += d; }
        if (b[t] !== WALL && b[t] * s < 0) add(fr, t, a);
      }
    }
    if (capsOnly) return out;
    for (let p = 1; p < 8; p++) {
      if (!h[p]) continue;
      for (let f = 1; f <= 9; f++) {
        if (p === FU) {
          let nifu = false;
          for (let r = 1; r <= 9; r++) if (b[sq(f, r)] === s * FU) { nifu = true; break; }
          if (nifu) continue;
        }
        for (let r = 1; r <= 9; r++) {
          const rr = s > 0 ? r : 10 - r;
          if (rr === 1 && p <= KE || rr === 2 && p === KE) continue;
          const t = sq(f, r);
          if (b[t] === 0) out.push(mk(0, t, 0, p));
        }
      }
    }
    return out;
  }
  hasLegal() {
    const s = this.side;
    for (const m of this.gen(false, false)) {
      this.make(m); const ok = !this.inCheck(s); this.unmake(m);
      if (ok) return true;
    }
    return false;
  }
  // 合法手。打ち歩詰めも除く
  legal(all) {
    const s = this.side;
    return this.gen(false, all).filter(m => {
      this.make(m);
      let ok = !this.inCheck(s);
      if (ok && drop(m) === FU && this.inCheck(-s) && !this.hasLegal()) ok = false;
      this.unmake(m);
      return ok;
    });
  }
  // 先手から見た評価。駒の損得と、玉のまわりの駒だけを見る素朴なもの
  eval() {
    const b = this.b, k0 = this.k[0], k1 = this.k[1];
    let v = 0;
    for (let i = 0; i < 81; i++) {
      const s = SQS[i], pc = b[s];
      if (!pc) continue;
      const a = pc > 0 ? pc : -pc;
      if (a === OU) continue;
      const own = dist(s, pc > 0 ? k0 : k1), opp = dist(s, pc > 0 ? k1 : k0);
      let x = VAL[a];
      if (a === FU) x += (pc > 0 ? 7 - R[s] : R[s] - 3) * 4;
      else if (a === KI || a === GI) x += own <= 1 ? 45 : own === 2 ? 25 : 0;
      if (a !== KY && a !== KE && opp <= 3) x += (4 - opp) * (a === FU ? 12 : 28);
      v += pc > 0 ? x : -x;
    }
    for (let p = 1; p < 8; p++) v += HANDVAL[p] * (this.h[0][p] - this.h[1][p]);
    v -= Math.max(0, 8 - R[k0]) * 30; v += Math.max(0, R[k1] - 2) * 30;
    return v;
  }
}

function order(p, ms) {
  const b = p.b, sc = m => {
    const c = Math.abs(b[to(m)]);
    return (c ? VAL[c] * 10 - VAL[Math.abs(b[from(m)])] : 0) + (pro(m) ? 1500 : 0);
  };
  return ms.map(m => [sc(m), m]).sort((x, y) => y[0] - x[0]).map(x => x[1]);
}
function qs(p, al, be, d) { // 駒の取り合いだけを読む
  const s = p.side;
  if (p.inCheck(-s)) return MATE;
  const v = p.eval() * s;
  if (v >= be || d === 0) return v;
  if (v > al) al = v;
  for (const m of order(p, p.gen(true, false))) {
    if (v + VAL[Math.abs(p.b[to(m)])] * 2 + 500 < al) continue;
    p.make(m); const x = -qs(p, -be, -al, d - 1); p.unmake(m);
    if (x >= be) return x;
    if (x > al) al = x;
  }
  return al;
}
function search(p, d, al, be, qd) {
  if (d <= 0) return qs(p, al, be, qd);
  if (p.inCheck(-p.side)) return MATE;
  let best = -MATE;
  for (const m of order(p, p.gen(false, false))) {
    p.make(m); const x = -search(p, d - 1, -be, -al, qd); p.unmake(m);
    if (x > best) { best = x; if (x > al) al = x; if (al >= be) break; }
  }
  return best;
}
function mateIn1(p) {
  const s = p.side;
  for (const m of p.legal(false)) {
    p.make(m); const y = p.inCheck(-s) && !p.hasLegal(); p.unmake(m);
    if (y) return m;
  }
  return 0;
}
// depth: 読みの深さ / noise: 評価のぶれ / blunder: 相手の返しを見ずに指す割合
// mate: 1手詰に気づく割合 / guard: 自玉の1手詰を避けるか
const LEVELS = {
  novice:   { depth: 0, q: 4, noise: 260, blunder: .30, mate: .55, guard: false },
  beginner: { depth: 0, q: 6, noise: 90,  blunder: .04, mate: 1,   guard: false },
  club:     { depth: 1, q: 4, noise: 45,  blunder: 0,   mate: 1,   guard: true },
  rival:    { depth: 3, q: 4, noise: 15,  blunder: 0,   mate: 1,   guard: true },
};
function choose(p, name, rnd) {
  const L = LEVELS[name], s = p.side, ms = order(p, p.legal(false));
  if (!ms.length) return 0;
  if (rnd() < L.mate) { const m = mateIn1(p); if (m) return m; }
  const blind = rnd() < L.blunder;
  let best = -Infinity, bm = ms[0];
  for (const m of ms) {
    const n = (rnd() + rnd() - 1) * L.noise;
    p.make(m);
    let x;
    if (blind) x = p.eval() * s;
    else x = -search(p, L.depth, -MATE, best === -Infinity ? MATE : -(best - n), L.q);
    x += n;
    if (x > best && L.guard && mateIn1(p)) x = -MATE + n;
    p.unmake(m);
    if (x > best) { best = x; bm = m; }
  }
  return bm;
}
function rng(seed) {
  let a = seed | 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// 終局まで指す。winner: 1 先手 / -1 後手 / 0 引き分け（千日手・手数切れ）
function playout(start, level, rnd, max = 320) {
  const p = start.clone(), moves = [], seen = new Map();
  while (moves.length < max) {
    const k = p.key(), n = (seen.get(k) || 0) + 1;
    if (n >= 4) return { winner: 0, moves };
    seen.set(k, n);
    const m = choose(p, level, rnd);
    if (!m) return { winner: -p.side, moves };
    p.make(m); moves.push(m);
  }
  return { winner: 0, moves };
}
const usi = m => {
  const sn = s => F[s] + 'abcdefghi'[R[s] - 1];
  return drop(m) ? ' PLNSGBR'[drop(m)] + '*' + sn(to(m)) : sn(from(m)) + sn(to(m)) + (pro(m) ? '+' : '');
};
const fromUsi = u => {
  const p = (f, r) => sq(+f, r.charCodeAt(0) - 96);
  return u[1] === '*' ? mk(0, p(u[2], u[3]), 0, ' PLNSGBR'.indexOf(u[0]))
    : mk(p(u[0], u[1]), p(u[2], u[3]), u[4] === '+' ? 1 : 0, 0);
};
// 先手から見た形勢。駒の取り合いが済んだところで測る
const score = p => !p.hasLegal() ? -p.side * MATE : qs(p, -MATE, MATE, 6) * p.side;
// 盤を180度回した手。後手・上手を持つ対局でも、遊ぶ人を手前（side=1）に置くため
const rot = m => mk(drop(m) ? 0 : 142 - from(m), 142 - to(m), pro(m), drop(m));
// 棋譜 g の n 手目までの手（回転ずみ）と、その開始局面。flip: 遊ぶ人が後手か上手 / off: 上手が落とした駒（香・角・飛）
const gameMoves = (g, n) => g.moves.split(' ').slice(0, n).map(fromUsi).map(m => g.flip ? rot(m) : m);
function setup(g, moves) {
  const p = Pos.initial();
  for (const c of g.off) { const s = sq(...{ 香: [1, 1], 角: [2, 2], 飛: [8, 2] }[c]); p.b[g.flip ? 142 - s : s] = 0; }
  p.side = (g.off ? -1 : 1) * (g.flip ? -1 : 1);
  moves.forEach(m => p.make(m));
  return p;
}
root.Shogi = { rot, gameMoves, setup, score, Pos, SQS, F, R, sq, mk, from, to, pro, drop, NAME, LEVELS, choose, playout, rng, usi, fromUsi };
if (typeof module !== 'undefined') module.exports = root.Shogi;
})(typeof self !== 'undefined' ? self : globalThis);
