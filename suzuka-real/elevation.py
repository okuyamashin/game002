# centerline.json の各点に国土地理院 DEM の標高を付ける
# 5m メッシュ (dem5a, z15) を双一次補間。欠測 (e) のときは 10m メッシュ (dem, z14) で補う
# 出力: centerline_elev.json (10 m 間隔に再サンプルした s, lat, lon, elev, src)
import json, math, glob, re
from pathlib import Path

here = Path(__file__).resolve().parent
c = json.loads((here / 'centerline.json').read_text())

def load(pattern):
    tiles = {}
    for f in glob.glob(str(here / pattern)):
        z, x, y = map(int, re.findall(r'(\d+)_(\d+)_(\d+)\.txt', f)[0])
        rows = [[None if v == 'e' else float(v) for v in l.strip().split(',')] for l in open(f) if l.strip()]
        tiles[(x, y)] = rows
    return z, tiles

def sampler(z, tiles):
    n = 2 ** z * 256
    def px(lat, lon):
        return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    def at(X, Y):
        t = tiles.get((X // 256, Y // 256))
        return t[Y % 256][X % 256] if t else None
    def f(lat, lon):
        # 値はピクセル中心の標高なので 0.5 ずらして補間
        x, y = px(lat, lon); x -= .5; y -= .5
        X, Y = math.floor(x), math.floor(y); fx, fy = x - X, y - Y
        v = [at(X, Y), at(X + 1, Y), at(X, Y + 1), at(X + 1, Y + 1)]
        if any(a is None for a in v): return None
        return (v[0] * (1 - fx) + v[1] * fx) * (1 - fy) + (v[2] * (1 - fx) + v[3] * fx) * fy
    return f

e5 = sampler(*load('raw/dem5a/*.txt'))
e10 = sampler(*load('raw/dem10b/*.txt'))

pts = c['points']; L = c['length_m']
ss = [p['s'] for p in pts] + [L]
la = [p['lat'] for p in pts] + [pts[0]['lat']]
lo = [p['lon'] for p in pts] + [pts[0]['lon']]

out = []; j = 0; step = 10.0; s = 0.0; miss = 0
while s < L:
    while ss[j + 1] < s: j += 1
    t = (s - ss[j]) / (ss[j + 1] - ss[j])
    lat = la[j] + (la[j + 1] - la[j]) * t; lon = lo[j] + (lo[j + 1] - lo[j]) * t
    h = e5(lat, lon); src = '5m'
    if h is None: h = e10(lat, lon); src = '10m'; miss += 1
    out.append({'s': round(s, 1), 'lat': round(lat, 7), 'lon': round(lon, 7), 'elev': round(h, 2), 'src': src})
    s += step

name_at = []
for p in pts:
    if p['name'] and (not name_at or name_at[-1][1] != p['name']): name_at.append((p['s'], p['name']))

# 地理院の DEM は橋を除いた地面の高さなので、コースが橋で何かを越える所は下の地面まで落ち込む
# (立体交差の上側など)。前後 50 m を結んだ直線より 2 m 以上低い点を「橋」とみなし、前後から直線で埋める
H = [p['elev'] for p in out]; N = len(H); w = 5
bridge = [False] * N
for i in range(N):
    a, b = H[(i - w) % N], H[(i + w) % N]
    if H[i] < (a + b) / 2 - 2.0:
        for k in range(i - w + 1, i + w):
            if H[k % N] < (a + b) / 2 - 1.0: bridge[k % N] = True
fixed = H[:]
i = 0
while i < N:
    if bridge[i]:
        j = i
        while bridge[(j + 1) % N] and j + 1 < N: j += 1
        a, b = (i - 1) % N, (j + 1) % N
        for k in range(i, j + 1): fixed[k] = H[a] + (H[b] - H[a]) * (k - i + 1) / (j - i + 2)
        print('bridge fill s=%.0f-%.0f m (dip to %.1f, filled %.1f-%.1f)' % (out[i]['s'], out[j]['s'], min(H[i:j + 1]), H[a], H[b]))
        i = j + 1
    else: i += 1
# 5 点 (50 m) の移動平均で DEM の細かい凹凸をならす
sm = [sum(fixed[(i + d) % N] for d in range(-2, 3)) / 5 for i in range(N)]
for p, b, h in zip(out, bridge, sm):
    p['elev_raw'] = p['elev']; p['elev'] = round(h, 2)
    if b: p['src'] += '+bridge'

res = {'source': c['source'] + '; elevation: GSI 基盤地図情報 数値標高モデル 5m (dem5a) / 10m (dem) via 地理院タイル',
       'length_m': L, 'step_m': step, 'names': [{'s': s, 'name': n} for s, n in name_at], 'points': out}
(here / 'centerline_elev.json').write_text(json.dumps(res, ensure_ascii=False, indent=1))
h = [p['elev'] for p in out]
lo_i, hi_i = h.index(min(h)), h.index(max(h))
print('samples', len(out), '10m fallback', miss)
print('min %.1f m at s=%.0f, max %.1f m at s=%.0f, range %.1f m' % (h[lo_i], out[lo_i]['s'], h[hi_i], out[hi_i]['s'], max(h) - min(h)))
