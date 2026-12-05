# 航空写真を貼る地面の高さを、国土地理院 DEM から 12 m 格子で作る
# 入力: track_real.json, raw/dem5a/*.txt (5m), raw/dem10b/*.txt (10m, 欠測の予備)
# 出力: terrain.json
#   x0, z0: 格子の原点 (m, track_real.json と同じ平面座標)  g: 間隔 (m)  nx, nz: 区画数 (点は (nx+1)×(nz+1)、x 方向が外側のループ)
#   h: 標高 (m, 0.1 m 単位の整数)
#   near: いちばん近いコースの点の番号  dist: その点までの距離 (m, 整数)
#   ページでは、コースの近くは実際の高さの差のまま、離れるほどコースと同じ EX 倍に近づける。W/2+G m 以内は路面より下に沈める
import json, math, glob, re
from pathlib import Path

here = Path(__file__).resolve().parent
T = json.loads((here / 'track_real.json').read_text())
geo = T['geo']; N = len(T['x'])
G, M, W = 12, 320, 13

def load(pattern):
    tiles = {}; z = None
    for f in glob.glob(str(here / pattern)):
        z, x, y = map(int, re.findall(r'(\d+)_(\d+)_(\d+)\.txt', f)[0])
        tiles[(x, y)] = [[None if v == 'e' else float(v) for v in l.strip().split(',')] for l in open(f) if l.strip()]
    return z, tiles

def sampler(z, tiles):
    n = 2 ** z * 256
    def at(X, Y):
        t = tiles.get((X // 256, Y // 256))
        return t[Y % 256][X % 256] if t else None
    def f(lat, lon):
        x = (lon + 180) / 360 * n - .5; y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n - .5
        X, Y = math.floor(x), math.floor(y); fx, fy = x - X, y - Y
        v = [at(X, Y), at(X + 1, Y), at(X, Y + 1), at(X + 1, Y + 1)]
        if any(a is None for a in v): return None
        return (v[0] * (1 - fx) + v[1] * fx) * (1 - fy) + (v[2] * (1 - fx) + v[3] * fx) * fy
    return f

e5 = sampler(*load('raw/dem5a/*.txt')); e10 = sampler(*load('raw/dem10b/*.txt'))

x0 = min(T['x']) - M; z0 = min(T['z']) - M
nx = math.ceil((max(T['x']) - min(T['x']) + 2 * M) / G); nz = math.ceil((max(T['z']) - min(T['z']) + 2 * M) / G)

# コースの点を 20 m 区画に振り分けて、近い点を速く探す
cell = {}
for i in range(N): cell.setdefault((int(T['x'][i] // 20), int(T['z'][i] // 20)), []).append(i)
R = W / 2 + G  # 12 m の三角形が路面の上にかぶらないよう、道幅の半分 + 1 区画まで

h = []; near = []; c5 = c10 = 0
for a in range(nx + 1):
    for b in range(nz + 1):
        x = x0 + a * G; z = z0 + b * G
        lat = geo['lat0'] - z / geo['kz']; lon = geo['lon0'] + x / geo['kx']
        v = e5(lat, lon)
        if v is None: v = e10(lat, lon); c10 += v is not None
        else: c5 += 1
        h.append(v)
        best, bi = 1e18, -1
        cx, cz = int(x // 20), int(z // 20)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for i in cell.get((cx + dx, cz + dz), ()):
                    d = (T['x'][i] - x) ** 2 + (T['z'][i] - z) ** 2
                    if d < best: best, bi = d, i
        near.append(bi)

# コースから 20 m より遠い点は、隣の格子点の「いちばん近いコースの点」を候補に受け渡して求める (前後 2 方向に繰り返す)
NZ = nz + 1; P = len(h)
gx = lambda k: x0 + (k // NZ) * G; gz = lambda k: z0 + (k % NZ) * G
d2 = lambda k, i: (T['x'][i] - gx(k)) ** 2 + (T['z'][i] - gz(k)) ** 2
for _ in range(3):
    for order in (range(P), range(P - 1, -1, -1)):
        for k in order:
            a, b = divmod(k, NZ)
            for j in ((a - 1) * NZ + b if a > 0 else -1, (a + 1) * NZ + b if a < nx else -1, k - 1 if b > 0 else -1, k + 1 if b < nz else -1):
                if j >= 0 and near[j] >= 0 and (near[k] < 0 or d2(k, near[j]) < d2(k, near[k])): near[k] = near[j]
# 立体交差の近く (上下どちらの道からも 80 m 以内) では、いちばん近い点ではなく、実際の地面の高さに近いほうの道を基準にする
# (橋の下の地面は下の道、上の道へ上がる盛り土は上の道を基準にしないと、高さの強調で地面が道を覆ったり道が宙に浮いたりする)
zones = [[(T[key] + d) % N for d in range(-120, 121)] for key in ('under', 'over')]
for k in range(P):
    if h[k] is None: continue
    cands = [near[k]]
    for zone in zones:
        i = min(zone, key=lambda i: d2(k, i))
        if d2(k, i) < 80 ** 2: cands.append(i)
    if len(cands) == 3:
        near[k] = min(cands, key=lambda i: abs(h[k] - T['y'][i]) + math.sqrt(d2(k, i)) / 40)
dist = [round(math.sqrt(d2(k, near[k]))) for k in range(P)]

# どちらの DEM もない点は、まわりの点の平均で埋める
missing = [k for k, v in enumerate(h) if v is None]
nb = lambda k: [k + d for d in (-1, 1, -(nz + 1), nz + 1) if 0 <= k + d < len(h)]
while missing:
    left = []
    for k in missing:
        vs = [h[j] for j in nb(k) if h[j] is not None]
        if vs: h[k] = sum(vs) / len(vs)
        else: left.append(k)
    if len(left) == len(missing): break
    missing = left

out = {'source': 'GSI 基盤地図情報 数値標高モデル 5m (dem5a) / 10m (dem) via 地理院タイル',
       'x0': round(x0, 2), 'z0': round(z0, 2), 'g': G, 'nx': nx, 'nz': nz,
       'h': [round(v * 10) for v in h], 'near': near, 'dist': dist}
(here / 'terrain.json').write_text(json.dumps(out, separators=(',', ':')))
pts = (nx + 1) * (nz + 1)
print('grid %d x %d = %d points, 5m %d, 10m %d, filled %d, near road %d, min %.1f max %.1f m'
      % (nx + 1, nz + 1, pts, c5, c10, pts - c5 - c10, sum(d <= R for d in dist), min(h), max(h)))
print('terrain.json %d bytes' % (here / 'terrain.json').stat().st_size)
