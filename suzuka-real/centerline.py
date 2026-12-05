# OSM の鈴鹿サーキット relation (284570) の各 way をつないで 1 周の中心線を作る
# 入力: raw/osm_circuit_rel.json   出力: centerline.json (lat/lon 列、1コーナー手前のコントロールライン付近から時計回りでなく走行方向順)
import json, math
from pathlib import Path
from collections import defaultdict

here = Path(__file__).resolve().parent
d = json.loads((here / 'raw/osm_circuit_rel.json').read_text())
rel = next(e for e in d['elements'] if e['type'] == 'relation')
W = {e['id']: e for e in d['elements'] if e['type'] == 'way'}
ways = [W[m['ref']] for m in rel['members'] if m['type'] == 'way' and m['role'] != 'pit_lane']

pos = {}
adj = defaultdict(set)
for w in ways:
    for nid, g in zip(w['nodes'], w['geometry']):
        pos[nid] = (g['lat'], g['lon'])
    for a, b in zip(w['nodes'], w['nodes'][1:]):
        adj[a].add(b); adj[b].add(a)

def dist(a, b):
    (la1, lo1), (la2, lo2) = pos[a], pos[b]
    k = math.cos(math.radians((la1 + la2) / 2))
    return 6371008.8 * math.radians(math.hypot(la2 - la1, (lo2 - lo1) * k))

deg = defaultdict(int)
for n, s in adj.items(): deg[len(s)] += 1
print('nodes', len(adj), 'degree histogram', dict(deg))
branch = [n for n, s in adj.items() if len(s) != 2]
print('non-degree-2 nodes', len(branch))
for n in branch:
    print(' ', n, len(adj[n]), pos[n])

# 1 本の閉路をたどる
start = next(iter(adj))
loop = [start]; prev = None; cur = start
while True:
    nxt = next(n for n in adj[cur] if n != prev) if prev else min(adj[cur])
    if nxt == start: break
    loop.append(nxt); prev, cur = cur, nxt
assert len(loop) == len(adj), 'loop does not cover all nodes'

# 走行方向: メインストレート → 1コーナー
name_of = {}
for w in ways:
    for n in w['nodes']: name_of.setdefault(n, w['tags'].get('name'))
i_ms = next(i for i, n in enumerate(loop) if name_of[n] == 'メインストレート')
i_t1 = next(i for i, n in enumerate(loop) if name_of[n] == '1コーナー')
if (i_t1 - i_ms) % len(loop) > len(loop) / 2: loop.reverse()

# 起点: ピットレーン中点に最も近いループ上の点 (コントロールライン付近の目安)
pit = next(W[m['ref']] for m in rel['members'] if m['role'] == 'pit_lane')
pg = pit['geometry'][len(pit['geometry']) // 2]
pos['pit'] = (pg['lat'], pg['lon'])
k0 = min(range(len(loop)), key=lambda i: dist(loop[i], 'pit'))
loop = loop[k0:] + loop[:k0]

L = sum(dist(a, b) for a, b in zip(loop, loop[1:] + loop[:1]))
print('loop nodes', len(loop), 'length %.1f m (official 5807 m)' % L)
s = 0.0; pts = []
for i, n in enumerate(loop):
    if i: s += dist(loop[i - 1], n)
    pts.append({'s': round(s, 2), 'lat': pos[n][0], 'lon': pos[n][1], 'name': name_of[n]})
out = {'source': 'OpenStreetMap relation 284570 (© OpenStreetMap contributors, ODbL)',
       'length_m': round(L, 1), 'points': pts}
(here / 'centerline.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
seen = []
for p in pts:
    if p['name'] and p['name'] not in seen: seen.append(p['name']); print('  %6.0f m  %s' % (p['s'], p['name']))
