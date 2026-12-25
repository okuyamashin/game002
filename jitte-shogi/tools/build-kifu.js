// 棋譜の全手が合法か確かめ、開始局面と基準の勝率を決めて kifu.js を書き出す（10コアで数分）。
// node jitte-shogi/tools/build-kifu.js [games.json]   引数なしなら今の kifu.js を使う
// games.json: [{ id, foe, me, year, off, flip, moves: 'USI を空白区切り', start?, ref? }]
// me は実際に勝った側。ref がある対局は測り直さない（AI を変えたら --all）。角落ち以上は五分に近いものだけで 100局まで補う
const { Worker, isMainThread, parentPort } = require('worker_threads');
const fs = require('fs'), path = require('path'), os = require('os'), S = require('../engine.js');
const rate = (p, l, N, seed) => { let w = 0; for (let i = 0; i < N; i++) { const r = S.playout(p, l, S.rng(seed + i)); w += r.winner > 0 ? 1 : r.winner ? 0 : .5; } return w / N; };
if (isMainThread) {
  const file = process.argv.slice(2).find(a => a !== '--all');
  const src = file ? JSON.parse(fs.readFileSync(file)) : require('../kifu.js');
  if (process.argv.includes('--all')) src.forEach(g => { delete g.ref; });
  for (const g of src) { const p = S.setup(g, []); S.gameMoves(g).forEach((m, i) => { if (!p.legal(true).includes(m)) throw Error(`${g.id}: ${i + 1}手目が反則`); p.make(m); }); }
  console.log(src.length + '局 全手合法');
  const out = [], skip = [], n = Math.max(1, os.cpus().length - 2);
  let next = 0, live = n;
  for (let i = 0; i < n; i++) {
    const w = new Worker(__filename), feed = () => next < src.length ? w.postMessage(src[next++]) : w.terminate();
    w.on('message', g => { g.ref ? out.push(g) : skip.push(g.id); feed(); });
    w.on('error', e => { console.error(e); process.exitCode = 1; });
    w.on('exit', () => {
      if (--live) return;
      const off = g => Math.abs(g.ref.beginner[0] - 50), light = g => g.off === '' || g.off === '香';
      const heavy = out.filter(g => !light(g)).sort((a, b) => off(a) - off(b)), keep = out.filter(light);
      keep.push(...heavy.slice(0, Math.max(0, 100 - keep.length)));
      console.log('角落ち以上の候補', heavy.length); out.length = 0; out.push(...keep);
      out.sort((a, b) => a.id - b.id);
      fs.writeFileSync(path.join(__dirname, '../kifu.js'), `// tools/build-kifu.js が書き出す。天野宗歩の対局 ${out.length}局。me（遊ぶ人の側）が実際に勝った将棋だけ
// start: 何手目から預かるか / ref: 託す相手ごとの勝率% [預かる局面から, 本譜どおり10手ずつ進めたあとから]
(function (r) {
r.KIFU = [
${out.map(g => JSON.stringify(g)).join(',\n')}
];
if (typeof module !== 'undefined') module.exports = r.KIFU;
})(typeof self !== 'undefined' ? self : globalThis);
`);
      console.log('採用', out.length, '見送り', skip.join(' '));
    });
    feed();
  }
} else parentPort.on('message', g => {
  if (g.ref) return parentPort.postMessage(g);
  const all = S.gameMoves(g), at = n => S.setup(g, all.slice(0, n));
  let best = g.start && { n: g.start, d: 0 };
  if (!best) {
    // 遊ぶ人の手番で、初級者同士なら五分に近い局面を40手目に近い順に探す
    const c = []; for (let n = 30; n <= 56 && n + 20 <= all.length; n++) if (at(n).side > 0) c.push(n);
    c.sort((a, b) => Math.abs(a - 40) - Math.abs(b - 40));
    let tried = 0;
    for (const n of c) {
      const p = at(n);
      if (Math.abs(S.score(p)) > 450 || p.inCheck(1)) continue;
      const d = Math.abs(rate(p, 'beginner', 80, 900) - .5);
      if (!best || d < best.d) best = { n, d };
      if (d <= .08 || ++tried >= 8) break;
    }
  }
  if (!best || best.d > (g.off === '' || g.off === '香' ? .15 : .1)) return parentPort.postMessage({ id: g.id });
  const ref = {}, a = at(best.n), b = at(best.n + 20), pc = x => Math.round(x * 100);
  for (const [l, N] of [['novice', 200], ['beginner', 200], ['club', 60]]) ref[l] = [pc(rate(a, l, N, 1)), pc(rate(b, l, N, 1))];
  const { id, me, foe, year, off, flip, moves } = g;
  parentPort.postMessage({ id, me, foe, year, off, flip, start: best.n, ref, moves });
});
