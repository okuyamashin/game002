// 話し言葉の指し手を合法手に結びつける。画面には触らないので Node でもテストできる。
// 聞き取り結果をかなの読みにそろえ、「筋・段・駒」の読みと比べる。ぴったりでなければ近い合法手を候補として返す。
(function (root) {
'use strict';
const S = root.Shogi || require('./engine.js');
const NUM = [[], ['いち'], ['に'], ['さん'], ['よん', 'し', 'よ'], ['ご'], ['ろく'], ['なな', 'しち'], ['はち'], ['きゅう', 'く']];
const PIECE = [[], ['ふ'], ['きょう', 'きょうしゃ', 'やり'], ['けい', 'けいま'], ['ぎん'], ['きん'], ['かく'], ['ひしゃ', 'ひ'], ['ぎょく', 'おう'],
  ['と', 'ときん'], ['なりきょう'], ['なりけい', 'なりけいま'], ['なりぎん'], [], ['うま'], ['りゅう', 'りゅうおう']];
// 聞き取りがよく返す漢字の読み。長い語を先に置き換える
const WORDS = Object.entries({
  上の: 'ア', うえの: 'ア', 下の: 'サ', したの: 'サ', 真っ直ぐ: 'すぐ', 真っすぐ: 'すぐ', まっすぐ: 'すぐ', 不成: 'ならず', 成ら: 'なら', 成り: 'なり', 成る: 'なる', 鳴る: 'なる',
  上が: 'あが', 上げ: 'あが', 上る: 'あがる', 下が: 'さが', 下げ: 'さが', 引く: 'ひく', 引き: 'ひく', 弾く: 'ひく', 低: 'ひく', 寄る: 'よる', 寄り: 'よる', 寄っ: 'よる', 夜: 'よる',
  打つ: 'うつ', 打ち: 'うつ', 打っ: 'うつ', 動か: 'うごか', 書く: 'かく', 描く: 'かく', 今日: 'きょう', 位置: 'いち', 一番: 'いちばん', 追う: 'おう',
  同じく: 'どう', おなじく: 'どう', 同じ: 'どう', 違: 'ちが', 待: 'ま', 取り消: 'とりけ', です: '', ます: '', お願いし: '', おねがいし: '', ください: '', 下さい: '',
}).sort((a, b) => b[0].length - a[0].length);
const CHARS = {};
Object.entries({
  いち: '1一壱市', に: '2二弐似荷煮', さん: '3三参産山散', よん: '4四', ご: '5五後語碁午呉護誤', ろく: '6六録緑禄', なな: '7七', はち: '8八鉢蜂', きゅう: '9九急級球旧吸給究', く: '区苦句',
  し: '市師死詩氏', しち: '質', よ: '世余予', ふ: '歩布府負付婦譜符腑麩富', きょう: '香京強教橋供協', けい: '桂計系景敬軽k係型', ま: '真間', ぎん: '銀吟', きん: '金近緊禁筋菌今',
  かく: '角各核格確', ひ: '飛費火日非比', しゃ: '車社者射', ぎょく: '玉', おう: '王応', と: '都戸途', ど: '度', うま: '馬', りゅう: '龍竜流柳粒', やり: '槍', なり: '成也',
  みぎ: '右', ひだり: '左', すぐ: '直', うえ: '上', した: '下', ひく: '引', よる: '寄', うつ: '打', ばん: '番', どう: '同動道銅胴堂', いい: '良', きょく: '曲極',
}).forEach(([y, cs]) => { for (const c of cs) if (!CHARS[c]) CHARS[c] = y; });

function norm(t) {
  t = t.normalize('NFKC').toLowerCase().replace(/[\s、。,.!?・ー\-0十]/g, '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
  for (const [w, y] of WORDS) t = t.split(w).join(y);
  return [...t.replace(/[のをへ]/g, '')].map(c => CHARS[c] || c).join('');
}
// 後ろについた「右」「引く」「成り」などを外す
const TAILS = [[/みぎ$/, 'dir', 'R'], [/ひだり$/, 'dir', 'L'], [/(すぐ|ちょく)$/, 'dir', 'S'], [/(うえ|あがる?|あがり)$/, 'mot', 'U'], [/(した|ひく|さがる?|さがり)$/, 'mot', 'D'], [/(よる|より)$/, 'mot', 'Y'],
  [/(うつ|うち)$/, 'drop', true], [/(ならず|ならない|なりません)$/, 'pro', 0], [/(なり|なる)$/, 'pro', 1]];
function split(y) {
  const mods = {};
  for (let again = true; again;) {
    again = false;
    for (const [re, k, v] of TAILS) if (re.test(y) && !(k in mods)) { mods[k] = v; y = y.replace(re, ''); again = true; break; }
  }
  return { y, mods };
}

const EXACT = new Map(); // 読み → [筋, 段, 駒]
for (let f = 1; f < 10; f++) for (let r = 1; r < 10; r++) PIECE.forEach((ps, a) => {
  for (const x of NUM[f]) for (const z of NUM[r]) for (const p of ps) EXACT.set(x + z + p, [f, r, a]);
});
const base = c => c.normalize('NFD')[0];
const soft = c => /[うっ]/.test(c) || !/[ぁ-ん]/.test(c) ? .5 : 1; // 落ちやすい音と、読めなかった漢字は軽く見る
const sub = (a, b) => a === b ? 0 : base(a) === base(b) ? .5 : soft(a) < 1 && !/[ぁ-ん]/.test(a) ? .6 : 1;
function dist(a, b) {
  let row = [0]; for (let j = 0; j < b.length; j++) row.push(row[j] + soft(b[j]));
  for (const c of a) {
    const n = [row[0] + soft(c)];
    for (let j = 0; j < b.length; j++) n.push(Math.min(n[j] + soft(b[j]), row[j + 1] + soft(c), row[j] + sub(c, b[j])));
    row = n;
  }
  return row[b.length];
}

const pieceOf = (pos, m) => S.drop(m) || Math.abs(pos.b[S.from(m)]);
// 盤に書いてある数字での筋と段（盤を回している対局では逆から数える）
const coord = (s, flip) => { const t = flip ? 142 - s : s; return [S.F[t], S.R[t]]; };
const readMove = (c, a) => NUM[c[0]][0] + NUM[c[1]][0] + '、' + PIECE[a][0];

// ctx: { pos, legal, flip, last: 直前の相手の手 }
// 返り値: { groups: [{to, a, moves}], exact, mods } / 指せない手をはっきり言ったときは illegal: [筋, 段, 駒]
function hear(texts, ctx) {
  const gs = new Map();
  for (const m of ctx.legal) {
    const to = S.to(m), a = pieceOf(ctx.pos, m), k = to * 16 + a;
    if (!gs.has(k)) gs.set(k, { to, a, moves: [] });
    gs.get(k).moves.push(m);
  }
  const heard = texts.map(t => split(norm(t))).filter(h => h.y);
  const find = y => {
    let e = EXACT.get(y);
    const d = /^どう(.+)$/.exec(y);
    if (!e && d && ctx.last) { const a = PIECE.findIndex(p => p.includes(d[1])); if (a > 0) e = [...coord(ctx.last, ctx.flip), a]; }
    return e;
  };
  const pick = e => [...gs.values()].find(g => { const c = coord(g.to, ctx.flip); return c[0] === e[0] && c[1] === e[1] && g.a === e[2]; });
  const hits = [];
  let illegal = null;
  for (const h of heard) {
    const e = find(h.y); if (!e) continue;
    const g = pick(e);
    if (!g) { illegal = illegal || e; continue; }
    if (!hits.some(x => x.g === g)) hits.push({ g, mods: h.mods, clean: !illegal });
  }
  if (hits.length && hits[0].clean) {
    // 「きん」と「ぎん」は聞き違えやすいので、両方が候補に挙がったら確かめる
    const [f] = hits, twin = hits.find(x => x !== f && x.g.to === f.g.to && f.g.a + x.g.a === 9 && Math.abs(f.g.a - x.g.a) === 1);
    return twin ? { groups: [f.g, twin.g], exact: false, mods: f.mods } : { groups: [f.g], exact: true, mods: f.mods };
  }
  const near = [];
  for (const g of gs.values()) {
    const [f, r] = coord(g.to, ctx.flip);
    let best = Infinity, mods = {};
    const heads = []; for (const x of NUM[f]) for (const z of NUM[r]) heads.push(x + z);
    if (g.to === ctx.last) heads.push('どう');
    heard.forEach((h, i) => { for (const hd of heads) for (const p of PIECE[g.a]) {
      const t = hd + p, c = dist(h.y, t) + i * .1;
      if (c <= t.length * .4 && c < best) { best = c; mods = h.mods; }
    } });
    if (best < Infinity) near.push({ g, best, mods });
  }
  near.sort((x, y) => x.best - y.best);
  // はっきり聞こえたのに指せない手なら、一音ちがい（金と銀など）だけを候補にする
  const lim = illegal ? .7 : near.length ? near[0].best + .5 : 0, ok = near.filter(n => n.best <= lim).slice(0, 3);
  return { groups: ok.map(n => n.g), exact: false, mods: ok.length ? ok[0].mods : {}, illegal };
}

const motion = m => { const a = S.R[S.from(m)], b = S.R[S.to(m)]; return a > b ? 'U' : a < b ? 'D' : 'Y'; };
// 「右」「上がる」などで絞る。当てはまる駒がなければ元のまま返す
function filter(ms, mods) {
  const keep = (l, f) => { const r = l.filter(f); return r.length ? r : l; };
  if (mods.drop) ms = keep(ms, m => S.drop(m));
  else if (mods.dir || mods.mot || mods.pos) ms = keep(ms, m => !S.drop(m));
  if (!ms.some(m => S.drop(m))) {
    if (mods.mot) ms = keep(ms, m => motion(m) === mods.mot);
    if (mods.dir === 'S') ms = keep(ms, m => S.F[S.from(m)] === S.F[S.to(m)] && motion(m) === 'U');
    else if (mods.dir) { // 遊ぶ人は必ず下側なので、筋の番号が小さいほど右
      const x = ms.map(m => S.F[S.from(m)]), e = Math[mods.dir === 'R' ? 'min' : 'max'](...x);
      ms = ms.filter(m => S.F[S.from(m)] === e);
    }
    if (mods.pos) { const x = ms.map(m => S.R[S.from(m)]), e = Math[mods.pos === 'A' ? 'min' : 'max'](...x); ms = ms.filter(m => S.R[S.from(m)] === e); }
  }
  if ('pro' in mods) ms = keep(ms, m => S.pro(m) === mods.pro);
  return ms;
}
// まだ1手に決まらないとき、次に何を聞くか。決まっていれば { move }
function ask(ms) {
  if (ms.length === 1) return { move: ms[0] };
  const drops = ms.filter(m => S.drop(m));
  if (drops.length) return { kind: 'drop', text: '動かしますか？打ちますか？', opts: [{ label: '盤の駒を動かす', moves: ms.filter(m => !S.drop(m)) }, { label: '持ち駒を打つ', moves: drops }] };
  const froms = [...new Set(ms.map(S.from))].sort((a, b) => S.F[a] - S.F[b] || S.R[a] - S.R[b]);
  if (froms.length === 1) return { kind: 'pro', text: '成りますか？', opts: [{ label: '成る', moves: ms.filter(m => S.pro(m)) }, { label: '成らない', moves: ms.filter(m => !S.pro(m)) }] };
  const opts = froms.map(s => ({ sq: s, moves: ms.filter(m => S.from(m) === s) }));
  let text = '何番の駒ですか？';
  if (opts.length === 2) {
    const mo = opts.map(o => motion(o.moves[0]));
    if (S.F[froms[0]] !== S.F[froms[1]]) { text = '右ですか？左ですか？'; opts[0].label = '右'; opts[1].label = '左'; }
    else if (mo[0] !== mo[1]) {
      opts.sort((a, b) => 'UDY'.indexOf(motion(a.moves[0])) - 'UDY'.indexOf(motion(b.moves[0])));
      opts.forEach(o => { o.label = { U: '上がる', D: '引く', Y: '寄る' }[motion(o.moves[0])]; });
      text = opts.map(o => ({ U: '上がりますか？', D: '引きますか？', Y: '寄りますか？' })[motion(o.moves[0])]).join('');
    }
  }
  return { kind: 'which', text, opts };
}
// 聞き返しへの答え。返り値は残った手、'no'（取り消し）、null（分からない）
function answer(texts, q) {
  for (const t of texts) {
    const y = norm(t);
    if (!y) continue;
    if (q.kind === 'pro') {
      if (/なら|なりません|いいえ|いや|そのまま/.test(y)) return q.opts[1].moves;
      if (/なり|なる|はい|うん|^え+$/.test(y)) return q.opts[0].moves;
    }
    if (isNo(y)) return 'no';
    if (q.kind === 'drop') {
      if (/うつ|うち|もちごま/.test(y)) return q.opts[1].moves;
      if (/うご|ばんの?こま/.test(y)) return q.opts[0].moves;
    }
    const n = NUM.findIndex(a => a.some(x => y === x || y === x + 'ばん' || y === x + 'ばんめ'));
    if (n > 0 && q.opts[n - 1]) return q.opts[n - 1].moves;
    if (q.kind === 'which') {
      const all = q.opts.flatMap(o => o.moves), mods = split(y).mods;
      if (/ア/.test(y)) mods.pos = 'A'; else if (/サ/.test(y)) mods.pos = 'B';
      const r = filter(all, mods);
      if (r.length < all.length) return r;
    }
    if (q.kind === 'guess') {
      if (q.opts.length === 1 && /はい|うん|そう|^え+$|おっけ|ok/.test(y)) return q.opts[0].moves;
      const hit = q.opts.filter(o => PIECE[o.a].some(p => y === p));
      if (hit.length === 1) return hit[0].moves;
    }
  }
  return null;
}
const isNo = y => /まった|まって|ちが|やめ|とりけ|いいえ|だめ|きゃんせる/.test(y);
const stop = texts => texts.some(t => isNo(norm(t)));
root.Voice = { norm, hear, filter, ask, answer, stop, coord, pieceOf, readMove, NUM, PIECE };
if (typeof module !== 'undefined') module.exports = root.Voice;
})(typeof self !== 'undefined' ? self : globalThis);
