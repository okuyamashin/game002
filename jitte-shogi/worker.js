importScripts('engine.js?v=5');
const S = self.Shogi;
onmessage = e => {
  const d = e.data, p = S.setup(d.g, d.moves);
  if (d.type === 'think') postMessage({ id: d.id, move: S.choose(p, 'rival', S.rng(d.seed)) });
  else { const r = S.playout(p, d.level, S.rng(d.seed)); postMessage({ id: d.id, winner: r.winner, moves: r.moves }); }
};
