# OSM の建物の輪郭に推定の高さを付けて、ページの平面座標に変換する
# 入力: raw/osm_buildings.json (航空写真の範囲の building / building:part / 観覧車), raw/osm_grandstands.json (観客席 leisure=bleachers),
#       track_real.json
# 出力: buildings.json
#   b: [{p: [[x, z], ...] (輪郭、m), h: 高さ (m、推定)}]   wheel: 観覧車 {x, z, ax, az (輪の面の向き), r (半径 m)}
#   s: 観客席 [{p: 輪郭, d: 各頂点からコースの中心線までの距離 (m), n: 名前, lift: 前の辺を持ち上げる高さ (m), suite: 奥の上にガラスの部屋を載せるか}]
# 高さは実データではない。OSM に高さや階数の情報がないため、名前と種類と面積から決める
import json, math
from pathlib import Path

here = Path(__file__).resolve().parent
d = json.loads((here / 'raw/osm_buildings.json').read_text())
geo = json.loads((here / 'track_real.json').read_text())['geo']
xy = lambda g: (round((g['lon'] - geo['lon0']) * geo['kx'], 1), round(-(g['lat'] - geo['lat0']) * geo['kz'], 1))

# 名前で決める高さ (m)。公開されている写真や階数からの目安
BY_NAME = [('ピットビル', 16), ('コントロールタワー', 18), ('鈴鹿サーキットホテル', 15), ('館', 12), ('センターハウス', 10),
           ('S-PLAZA', 10), ('スポーツガーデン', 12), ('屋内テニスコート', 12), ('高等学校', 14), ('中学校', 14),
           ('コースター', 8), ('配水池', 8), ('チームオフィス', 7)]
# 種類で決める高さ (m)
BY_TYPE = {'industrial': 10, 'warehouse': 10, 'school': 14, 'retail': 8, 'roof': 5}

def area(p):
    return abs(sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))) / 2

def height(tags, p):
    name = tags.get('name', '')
    if 'height' in tags:
        try: return float(tags['height'])
        except ValueError: pass
    if 'building:levels' in tags:
        try: return float(tags['building:levels']) * 3.2
        except ValueError: pass
    for key, h in BY_NAME:
        if key in name: return h
    t = tags.get('building', 'yes')
    if t in BY_TYPE: return BY_TYPE[t]
    a = area(p)   # 種類がわからない建物は面積で: 小屋 → 住宅 → 中くらい → 大きな建物
    return 3.5 if a < 60 else 6.5 if a < 300 else 8 if a < 2000 else 11

out = []; wheel = None
for e in d['elements']:
    tags = e.get('tags', {})
    rings = []
    if e['type'] == 'way': rings = [e['geometry']]
    elif e['type'] == 'relation': rings = [m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    if tags.get('attraction') == 'big_wheel' and rings:
        # 輪郭 (細長い四角) の長い辺の向きが輪の面、長さが直径
        p = [xy(g) for g in rings[0]]
        cx = sum(q[0] for q in p) / len(p); cz = sum(q[1] for q in p) / len(p)
        best = max(((p[i][0] - p[j][0]) ** 2 + (p[i][1] - p[j][1]) ** 2, i, j) for i in range(len(p)) for j in range(len(p)))
        _, i, j = best; L = math.sqrt(best[0]); ax = (p[j][0] - p[i][0]) / L; az = (p[j][1] - p[i][1]) / L
        wheel = {'x': round(cx, 1), 'z': round(cz, 1), 'ax': round(ax, 4), 'az': round(az, 4), 'r': round(L / 2, 1)}
        continue
    if 'building' not in tags and 'building:part' not in tags: continue
    if tags.get('leisure') == 'bleachers': continue   # 観客席は下で段々の形にする
    for g in rings:
        p = [xy(q) for q in g]
        if len(p) > 1 and p[0] == p[-1]: p = p[:-1]
        if len(p) < 3: continue
        out.append({'p': p, 'h': height(tags, p)})

# 観客席: 輪郭の各頂点からコースまでの距離を付ける。ページでは、コースに近い辺から遠い辺へ段々に上がる形にする
# メインスタンドは V1 が下段 (コースに近い側)、V2 が上段 (V1 のすぐ後ろ)。V2 は V1 の後ろの端の高さから始める
# 屋根は V2 の上段だけ (2 階建てのガラスの部屋が柱の上に載り、そのひさし)。ref/photos の写真と席の案内から
T = json.loads((here / 'track_real.json').read_text()); NT = len(T['x'])
def dist(x, z): return min(math.hypot(T['x'][i] - x, T['z'][i] - z) for i in range(NT))
stands = []
for e in json.loads((here / 'raw/osm_grandstands.json').read_text())['elements']:
    if e['type'] != 'way' or 'geometry' not in e: continue
    p = [xy(q) for q in e['geometry']]
    if len(p) > 1 and p[0] == p[-1]: p = p[:-1]
    if len(p) < 3: continue
    name = e.get('tags', {}).get('name', '')
    stands.append({'p': p, 'd': [round(dist(x, z), 1) for x, z in p], 'n': name, 'lift': 0, 'suite': name == 'V2'})
# 段の傾きはページと同じ: 上がる高さは奥行きの半分、最大 14 m
rise = lambda st: min((max(st['d']) - min(st['d'])) * .5, 14)
v1 = next(st for st in stands if st['n'] == 'V1'); v2 = next(st for st in stands if st['n'] == 'V2')
slope1 = rise(v1) / max(1, max(v1['d']) - min(v1['d']))
v2['lift'] = round((min(v2['d']) - min(v1['d'])) * slope1, 1)

(here / 'buildings.json').write_text(json.dumps({'source': 'OpenStreetMap (© OpenStreetMap contributors, ODbL); heights are estimates',
                                                 'b': out, 'wheel': wheel, 's': stands}, ensure_ascii=False, separators=(',', ':')))
print('buildings', len(out), 'stands', len(stands), 'wheel', wheel, 'bytes', (here / 'buildings.json').stat().st_size)
from collections import Counter
print(sorted(Counter(b['h'] for b in out).items()))
