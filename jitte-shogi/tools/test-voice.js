// 声の読み解きのテスト。全対局の預かる局面とその先で、どの合法手も声だけで指せることを確かめる
const S = require('../engine.js'), V = require('../voice.js');
const KIFU = require('../kifu.js');
const assert = require('assert');
const same = (a, b) => assert.deepStrictEqual([...a].sort(), [...b].sort());
let n = 0, asked = { drop: 0, which: 0, pro: 0 }, most = 0;
const KAN = '〇一二三四五六七八九';
for (const g of KIFU) for (const at of [0, 2, 4, 6, 8, 10, 20, 30]) {
  const mv = S.gameMoves(g, g.start + at), pos = S.setup(g, mv);
  if (pos.side < 0) continue;
  const legal = pos.legal(true), ctx = { pos, legal, flip: g.flip, last: mv.length ? S.to(mv[mv.length - 1]) : 0 };
  for (const m of legal) {
    const c = V.coord(S.to(m), g.flip), a = V.pieceOf(pos, m), want = legal.filter(x => S.to(x) === S.to(m) && V.pieceOf(pos, x) === a);
    const say = [`${c[0]}${KAN[c[1]]}${S.NAME[a]}`, `${c[0]}${c[1]} ${S.NAME[a]}`, ...V.NUM[c[0]].flatMap(x => V.NUM[c[1]].flatMap(y => V.PIECE[a].map(p => x + y + p)))];
    if (S.to(m) === ctx.last) say.push('同' + S.NAME[a], '同じく' + S.NAME[a]);
    for (const t of say) { const r = V.hear([t], ctx); assert(r.exact, t); same(r.groups[0].moves, want); }
    // 番号だけ、言葉だけ、の両方で最後までたどり着ける
    for (const byNumber of [true, false]) {
      let ms = want, q, k = 0;
      while (!(q = V.ask(ms)).move) {
        assert(++k <= 4);
        const i = q.opts.findIndex(o => o.moves.includes(m)); assert(i >= 0);
        const word = q.kind === 'drop' ? ['動かします', '打ちます'][i] : q.kind === 'pro' ? ['成ります', '成らない'][i] : q.opts[i].label || `${i + 1}番`;
        ms = V.answer([byNumber && q.kind !== 'pro' ? `${i + 1}番` : word], q);
        assert(Array.isArray(ms) && ms.includes(m), `${q.text} ${word}`);
        if (byNumber) asked[q.kind]++;
      }
      assert.strictEqual(q.move, m); most = Math.max(most, k);
    }
    n++;
  }
}
// 作った局面での聞き返し。f,r は盤の数字
const put = (list, hand = {}) => {
  const p = S.Pos.initial(); S.SQS.forEach(s => { p.b[s] = 0; });
  for (const [f, r, a] of [[9, 9, 8], [1, 1, -8], ...list]) { p.b[S.sq(f, r)] = a; if (Math.abs(a) === 8) p.k[a > 0 ? 0 : 1] = S.sq(f, r); }
  for (const d in hand) p.h[0][d] = hand[d];
  return { pos: p, legal: p.legal(true), flip: 0, last: 0 };
};
const q = (ctx, t) => { const r = V.hear([t], ctx); assert(r.exact, t); return V.ask(V.filter(r.groups[0].moves, r.mods)); };
const fr = m => [S.F[S.from(m)], S.R[S.from(m)]].join('');
let c = put([[4, 8, 5], [6, 8, 5]]);
assert.strictEqual(q(c, '5八金').text, '右ですか？左ですか？');
assert.strictEqual(fr(q(c, '58金右').move), '48'); assert.strictEqual(fr(q(c, '五八金左').move), '68');
c = put([[5, 8, 5], [5, 6, 5]]);
assert.strictEqual(q(c, '5七金').text, '上がりますか？引きますか？');
assert.strictEqual(fr(q(c, '五七金上').move), '58'); assert.strictEqual(fr(q(c, '57金引く').move), '56');
assert.strictEqual(fr(V.answer(['上の金'], q(c, '57金'))[0]), '56'); assert.strictEqual(fr(V.answer(['下の金です'], q(c, '57金'))[0]), '58');
c = put([[4, 8, 5], [5, 8, 5], [6, 8, 5]]);
assert.strictEqual(q(c, '57金').text, '何番の駒ですか？'); assert.strictEqual(fr(q(c, '57金直').move), '58');
c = put([[4, 8, 5], [5, 7, 9]], { 5: 1 });
assert.strictEqual(q(c, '58金').kind, 'drop'); assert.strictEqual(S.drop(q(c, '58金打つ').move), 5);
assert.strictEqual(fr(q(c, '58と').move), '57'); assert.strictEqual(fr(q(c, '五八と金').move), '57'); // と金と金は別の駒
c = put([[2, 4, 4]]);
assert.strictEqual(q(c, '23銀').kind, 'pro'); assert.strictEqual(S.pro(q(c, '23銀成').move), 1); assert.strictEqual(S.pro(q(c, '2三銀不成').move), 0); assert.strictEqual(S.pro(q(c, '23銀成らず').move), 0);
// 聞き違い
c = put([[7, 7, 1], [4, 8, 5]]);
let r = V.hear(['7録譜'], c); assert(r.exact);
r = V.hear(['58銀'], c); assert(!r.exact && r.groups.length === 1 && r.groups[0].a === 5 && r.illegal);
r = V.hear(['11飛車'], c); assert(!r.groups.length && r.illegal);
for (const t of ['こんにちは', 'えーと', '今日はいい天気']) assert(!V.hear([t], c).groups.length, t);
c = put([[4, 8, 5], [6, 7, 4]]);
r = V.hear(['58金', '58銀'], c); assert(!r.exact && r.groups.length === 2);
assert(V.stop(['待った']) && V.stop(['ちょっと待って']) && V.stop(['違います']) && !V.stop(['はい']));
console.log(`合法手 ${n} 手すべて声で指せた。聞き返し`, asked, `最大 ${most} 回`);
