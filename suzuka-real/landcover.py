# 地面のうち、芝と砂利の場所を 2 m 格子の画像 (マスク) にする。ページでは、ここだけ写真の代わりに芝と砂利の模様を描く
# 入力: raw/osm_landcover.json (OSM の landuse=grass / natural=sand など), terrain.json, track_real.json, aerial.jpg
# 出力: landcover.png (R: 芝, G: 砂利、0〜255), landcover.json {x0, z0, res, w, h}
#   砂利: OSM の natural=sand (コーナーの外の砂利のエリア)
#   芝: OSM の landuse=grass と、コースから 30 m 以内で航空写真が枯れた芝の色 (茶色がかった灰色・緑がかった灰色) のところ
#   航空写真は冬の撮影で芝が枯れて茶色く、色だけでは砂利と見分けられないため、砂利は OSM の範囲だけを使う
import json, math, subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
T = json.loads((here / 'track_real.json').read_text()); geo = T['geo']
D = json.loads((here / 'terrain.json').read_text())
RES = 2.0; NEAR = 30; ROAD = 13 / 2 + 1.5   # 路面と縁石 (中心線から 8 m) は対象外
x0, z0 = D['x0'], D['z0']; W = int(D['nx'] * D['g'] / RES); H = int(D['nz'] * D['g'] / RES)

# 航空写真 (ズーム 17、1 ピクセル約 1 m)
PW, PH = 3072, 2048
raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(here / 'aerial.jpg'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                     capture_output=True, check=True).stdout
n17 = 2 ** 17 * 256
def photo(x, z):
    lat = geo['lat0'] - z / geo['kz']; lon = geo['lon0'] + x / geo['kx']
    px = int((lon + 180) / 360 * n17 - 115240 * 256); py = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n17 - 51983 * 256)
    if not (0 <= px < PW and 0 <= py < PH): return None
    k = (py * PW + px) * 3; return raw[k], raw[k + 1], raw[k + 2]

# コースからの距離 (terrain.json の 12 m 格子を双一次補間)
NZ = D['nz'] + 1
def dist(x, z):
    fa = min(D['nx'] - 1e-6, max(0, (x - x0) / D['g'])); fb = min(D['nz'] - 1e-6, max(0, (z - z0) / D['g']))
    a, b = int(fa), int(fb); u, v = fa - a, fb - b; d = D['dist']
    return (d[a * NZ + b] * (1 - u) + d[(a + 1) * NZ + b] * u) * (1 - v) + (d[a * NZ + b + 1] * (1 - u) + d[(a + 1) * NZ + b + 1] * u) * v

# OSM の範囲を格子に塗る (横の走査線ごとに、輪郭との交点のあいだを塗る)
def polys(kinds):
    out = []
    for e in json.loads((here / 'raw/osm_landcover.json').read_text())['elements']:
        t = e.get('tags', {})
        if (t.get('landuse') or t.get('natural')) not in kinds: continue
        rings = [e['geometry']] if e['type'] == 'way' and 'geometry' in e else \
                [m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
        for r in rings:
            out.append([((q['lon'] - geo['lon0']) * geo['kx'], -(q['lat'] - geo['lat0']) * geo['kz']) for q in r])
    return out
def fill(ps):
    m = bytearray(W * H)
    for p in ps:
        zs = [q[1] for q in p]
        for r in range(max(0, int((min(zs) - z0) / RES)), min(H, int((max(zs) - z0) / RES) + 1)):
            z = z0 + (r + .5) * RES; xs = []
            for k in range(len(p)):
                (ax, az), (bx, bz) = p[k - 1], p[k]
                if (az <= z) != (bz <= z): xs.append(ax + (z - az) / (bz - az) * (bx - ax))
            xs.sort()
            for a, b in zip(xs[::2], xs[1::2]):
                for c in range(max(0, math.ceil((a - x0) / RES - .5)), min(W, int((b - x0) / RES - .5) + 1)): m[r * W + c] = 1
    return m
sand = fill(polys({'sand'})); grass = fill(polys({'grass', 'meadow', 'grassland'}))
wood = fill(polys({'forest', 'wood', 'scrub'}))

img = bytearray(W * H * 3); cg = cs = 0
for r in range(H):
    z = z0 + (r + .5) * RES
    for c in range(W):
        k = r * W + c; x = x0 + (c + .5) * RES; d = dist(x, z)
        if d < ROAD: continue
        if sand[k]: img[k * 3 + 1] = 255; cs += 1; continue
        if wood[k]: continue
        g = bool(grass[k])
        if not g and d < NEAR:
            p = photo(x, z)
            if p:
                R, G, B = p; lum = (R + G + B) / 3
                # 枯れた芝は茶色がかった灰色か緑がかった灰色。真っ灰色 (舗装)・明るすぎる (コンクリート)・暗い (木や影)・青っぽい (水、屋根) は除く
                g = 75 <= lum < 175 and ((R - B >= 10 and max(p) - min(p) >= 12) or (G - R >= 5 and G - B >= 3))
        if g: img[k * 3] = 255; cg += 1

# 境目を少しぼかす (3×3 の平均を 2 回)
for _ in range(2):
    src = bytes(img)
    for r in range(1, H - 1):
        for c in range(1, W - 1):
            for ch in (0, 1):
                s = 0
                for dr in (-1, 0, 1):
                    b = ((r + dr) * W + c) * 3 + ch; s += src[b - 3] + src[b] + src[b + 3]
                img[(r * W + c) * 3 + ch] = s // 9

subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-i', '-',
                str(here / 'landcover.png')], input=bytes(img), check=True)
(here / 'landcover.json').write_text(json.dumps({'x0': x0, 'z0': z0, 'res': RES, 'w': W, 'h': H}))
print('grid %d x %d, grass %d, gravel %d cells, landcover.png %d bytes' % (W, H, cg, cs, (here / 'landcover.png').stat().st_size))
