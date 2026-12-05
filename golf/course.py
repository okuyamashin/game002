# 小野グランドカントリークラブ (兵庫県小野市) の OSM データと国土地理院 DEM から、ページで使うコースデータを作る
# 入力: raw/ono_osm.json (OSM)、raw/dem5a/*.txt (5m メッシュ標高, z15)
# 出力: course.json
#   geo: 平面座標の原点 (lat0, lon0) と 1 度あたりの m (kx, kz)。x = 東、z = 南 (three.js の向きに合わせる)
#   terrain: 標高格子 (x0, z0, g, nx, nz, h は 0.1 m 単位の整数、x が内側のループ)
#   features: 種類ごとのポリゴン / 線 (x, z の組、0.1 m 単位の整数)
#   holes: ホールごとの線と分析値
import json, math, glob, re
from pathlib import Path
from collections import defaultdict

here = Path(__file__).resolve().parent
COURSE_ID = 140502465
osm = json.loads((here / 'raw/ono_osm.json').read_text())['elements']
course = next(e for e in osm if e['type'] == 'way' and e['id'] == COURSE_ID)
outline_ll = [(g['lat'], g['lon']) for g in course['geometry']]

# ---- 平面座標 ----
la = [p[0] for p in outline_ll]; lo = [p[1] for p in outline_ll]
lat0 = (min(la) + max(la)) / 2; lon0 = (min(lo) + max(lo)) / 2
R = 6371008.8
kz = math.radians(1) * R
kx = kz * math.cos(math.radians(lat0))
def xz(lat, lon): return ((lon - lon0) * kx, -(lat - lat0) * kz)
outline = [xz(*p) for p in outline_ll]

def inside(poly, x, z):
    r = False
    for (a, b), (p, q) in zip(poly, poly[1:] + poly[:1]):
        if (b > z) != (q > z) and x < (p - a) * (z - b) / (q - b) + a: r = not r
    return r

def seg_dist(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az; L2 = dx * dx + dz * dz
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / L2))
    return math.hypot(px - ax - t * dx, pz - az - t * dz), t

def poly_dist(poly, x, z):
    return min(seg_dist(x, z, *a, *b)[0] for a, b in zip(poly, poly[1:]))

def area(poly):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))) / 2

def centroid(poly):
    return sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly)

# ---- 標高 (5m DEM、欠測は周りから埋める) ----
tiles = {}
for f in glob.glob(str(here / 'raw/dem5a/*.txt')):
    z, x, y = map(int, re.findall(r'(\d+)_(\d+)_(\d+)\.txt', f)[0])
    tiles[(x, y)] = [[None if v == 'e' else float(v) for v in l.strip().split(',')] for l in open(f) if l.strip()]
NPX = 2 ** 15 * 256
def raw_at(X, Y):
    t = tiles.get((X // 256, Y // 256))
    return t[Y % 256][X % 256] if t else None
def px(lat, lon):
    return (lon + 180) / 360 * NPX - .5, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * NPX - .5

# 欠測 (池の水面など) をラプラス補間で埋めた画素の表を作る
xs = sorted({k[0] for k in tiles}); ys = sorted({k[1] for k in tiles})
X0, Y0 = xs[0] * 256, ys[0] * 256; W = len(xs) * 256; H = len(ys) * 256
grid = [[raw_at(X0 + i, Y0 + j) for i in range(W)] for j in range(H)]
missing = [(i, j) for j in range(H) for i in range(W) if grid[j][i] is None]
print('DEM pixels', W * H, 'missing', len(missing))
mean = sum(v for r in grid for v in r if v is not None) / (W * H - len(missing))
for i, j in missing: grid[j][i] = mean
for it in range(300):
    for i, j in missing:
        s = n = 0
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            a, b = i + di, j + dj
            if 0 <= a < W and 0 <= b < H: s += grid[b][a]; n += 1
        grid[j][i] = s / n
miss_set = set(missing)

def elev_ll(lat, lon):
    x, y = px(lat, lon); x -= X0; y -= Y0
    X, Y = math.floor(x), math.floor(y); fx, fy = x - X, y - Y
    X = max(0, min(W - 2, X)); Y = max(0, min(H - 2, Y))
    v = grid[Y][X], grid[Y][X + 1], grid[Y + 1][X], grid[Y + 1][X + 1]
    return (v[0] * (1 - fx) + v[1] * fx) * (1 - fy) + (v[2] * (1 - fx) + v[3] * fx) * fy

def ll(x, z): return lat0 - z / kz, lon0 + x / kx
def elev(x, z): return elev_ll(*ll(x, z))

# ---- 地物 ----
def kind(t):
    g = t.get('golf')
    if g in ('green', 'fairway', 'tee', 'bunker', 'rough', 'driving_range', 'hole', 'cartpath', 'pin'): return g
    if g in ('water_hazard', 'lateral_water_hazard') or t.get('natural') == 'water' or t.get('landuse') == 'reservoir': return 'water'
    if t.get('natural') in ('wood', 'scrub') or t.get('landuse') == 'forest': return 'wood'
    if 'building' in t: return 'building'
    if t.get('highway') in ('path', 'footway', 'track', 'service') : return 'path'
    if 'highway' in t: return 'road'
    return None

MARGIN = 120  # コースの外もこの距離までは地形として描く
feats = defaultdict(list)
for e in osm:
    if e['type'] != 'way' or e['id'] == COURSE_ID: continue
    k = kind(e['tags'])
    if not k: continue
    pts = [xz(g['lat'], g['lon']) for g in e['geometry']]
    cx, cz = centroid(pts)
    if k in ('green', 'fairway', 'tee', 'bunker', 'rough', 'driving_range', 'hole', 'cartpath'):
        if not inside(outline, cx, cz): continue  # 隣のゴルフ場のものは除く
    else:
        if not inside(outline, cx, cz) and poly_dist(outline + outline[:1], cx, cz) > MARGIN: continue
    feats[k].append({'id': e['id'], 'tags': e['tags'], 'pts': pts})
print({k: len(v) for k, v in feats.items()})

# ---- ホール ----
def hole_key(t):
    m = re.match(r'(Old|New)\s*(\d+)', t.get('ref', ''))
    return m.group(1), int(m.group(2))

def resample(pts, step):
    out = [pts[0]]; acc = 0.0
    segs = list(zip(pts, pts[1:]))
    total = sum(math.dist(a, b) for a, b in segs)
    n = max(1, round(total / step)); d = total / n
    s_list = [i * d for i in range(n + 1)]
    res = []; s0 = 0; si = 0
    for a, b in segs:
        L = math.dist(a, b)
        while si < len(s_list) and s_list[si] <= s0 + L + 1e-9:
            t = (s_list[si] - s0) / L if L else 0
            res.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, s_list[si])); si += 1
        s0 += L
    return res, total

def heading(a, b):  # 北 = 0°、時計回り
    return (math.degrees(math.atan2(b[0] - a[0], -(b[1] - a[1]))) + 360) % 360

import heapq

def centre_path(P, start, goal, cell=2.0):
    # ホールの面を 2 m 格子にし、縁から離れるほど安い経路でティーからグリーンまで結ぶ (面の中央を通る線になる)
    xs = [p[0] for p in P]; zs = [p[1] for p in P]
    ox, oz = min(xs) - cell, min(zs) - cell
    NX = int((max(xs) - ox) / cell) + 2; NZ = int((max(zs) - oz) / cell) + 2
    ins = [[inside(P, ox + i * cell, oz + j * cell) for i in range(NX)] for j in range(NZ)]
    INF = 1e18
    # 縁までの距離 (8 近傍の chamfer)
    dist = [[0.0 if not ins[j][i] else INF for i in range(NX)] for j in range(NZ)]
    for _ in range(2):
        for j in range(NZ):
            for i in range(NX):
                if dist[j][i] == 0: continue
                for di, dj, w in ((-1, 0, 1), (0, -1, 1), (-1, -1, 1.414), (1, -1, 1.414)):
                    a, b = i + di, j + dj
                    if 0 <= a < NX and 0 <= b < NZ: dist[j][i] = min(dist[j][i], dist[b][a] + w)
        for j in range(NZ - 1, -1, -1):
            for i in range(NX - 1, -1, -1):
                if dist[j][i] == 0: continue
                for di, dj, w in ((1, 0, 1), (0, 1, 1), (1, 1, 1.414), (-1, 1, 1.414)):
                    a, b = i + di, j + dj
                    if 0 <= a < NX and 0 <= b < NZ: dist[j][i] = min(dist[j][i], dist[b][a] + w)
    def snap(p):
        i0, j0 = round((p[0] - ox) / cell), round((p[1] - oz) / cell)
        return min(((i, j) for j in range(NZ) for i in range(NX) if ins[j][i]), key=lambda c: (c[0] - i0) ** 2 + (c[1] - j0) ** 2)
    s, g = snap(start), snap(goal)
    best = {s: 0.0}; prev = {}; pq = [(0.0, s)]
    while pq:
        c, u = heapq.heappop(pq)
        if u == g: break
        if c > best[u]: continue
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                if not di and not dj: continue
                v = (u[0] + di, u[1] + dj)
                if not (0 <= v[0] < NX and 0 <= v[1] < NZ and ins[v[1]][v[0]]): continue
                step = math.hypot(di, dj)
                nc = c + step * (1 + 4.0 / dist[v[1]][v[0]])
                if nc < best.get(v, INF): best[v] = nc; prev[v] = u; heapq.heappush(pq, (nc, v))
    path = [g]
    while path[-1] != s: path.append(prev[path[-1]])
    path.reverse()
    pts = [start] + [(ox + i * cell, oz + j * cell) for i, j in path] + [goal]
    # 階段状のぎざぎざを移動平均でならす (両端は固定)
    for _ in range(4):
        pts = [pts[0]] + [((a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4) for a, b, c in zip(pts, pts[1:], pts[2:])] + [pts[-1]]
    return pts

def simplify(pts, tol):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]
    i, d = max(((i, seg_dist(*p, *a, *b)[0]) for i, p in enumerate(pts[1:-1], 1)), key=lambda t: t[1])
    if d <= tol: return [a, b]
    return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)

holes = []
for f in feats['hole']:
    c, n = hole_key(f['tags'])
    P = f['pts'][:-1]
    greens = [g for g in feats['green'] if inside(P, *centroid(g['pts']))]
    if not greens: greens = [min(feats['green'], key=lambda g: poly_dist(f['pts'], *centroid(g['pts'])))]
    green = max(greens, key=lambda g: area(g['pts']))
    gc = centroid(green['pts'])
    tees = [t for t in feats['tee'] if inside(P, *centroid(t['pts']))]
    if tees:
        back = max(tees, key=lambda t: math.dist(centroid(t['pts']), gc)); tee_p = centroid(back['pts'])
    else:
        tee_p = max(P, key=lambda p: math.dist(p, gc))
    pts = simplify(centre_path(P, tee_p, gc), 1.0)
    samp, L = resample(pts, 5)
    prof = [(round(s, 1), round(elev(x, z), 2)) for x, z, s in samp]
    holes.append({'course': c, 'no': n, 'par': int(f['tags']['par']), 'poly': P, 'line': pts, 'len_m': L, 'profile': prof,
                  'osm_id': f['id'], 'green': green, 'n_greens': len(greens), 'tees': tees})
holes.sort(key=lambda h: (h['course'] != 'Old', h['no']))

def hole_of(poly_pts, maxd):
    # 中心がホールの面の中にあればそのホール、なければ面の縁から maxd 以内でいちばん近いホール
    cx, cz = centroid(poly_pts)
    for i, h in enumerate(holes):
        if inside(h['poly'], cx, cz): return i
    best = min(((poly_dist(h['poly'] + h['poly'][:1], cx, cz), i) for i, h in enumerate(holes)))
    return best[1] if best[0] <= maxd else None

for h in holes: h['bunkers'] = []; h['fairways'] = []; h['waters'] = []
for f in feats['bunker']:
    i = hole_of(f['pts'], 15)
    if i is not None: holes[i]['bunkers'].append(f)
for f in feats['fairway']:
    i = hole_of(f['pts'], 5)
    if i is not None: holes[i]['fairways'].append(f)
for f in feats['water']:
    for h in holes:
        if any(inside(h['poly'], x, z) for x, z in f['pts']) or min(poly_dist(h['line'], x, z) for x, z in f['pts']) <= 30:
            h['waters'].append(f)

def plane_slope(poly):
    # ポリゴン内の 2 m 格子で DEM を拾い、平面を当てはめた勾配 (%) と下っていく向き
    xs = [p[0] for p in poly]; zs = [p[1] for p in poly]
    S = []
    x = min(xs)
    while x <= max(xs):
        z = min(zs)
        while z <= max(zs):
            if inside(poly, x, z): S.append((x, z, elev(x, z)))
            z += 2
        x += 2
    if len(S) < 6: return None, None
    n = len(S); mx = sum(s[0] for s in S) / n; mz = sum(s[1] for s in S) / n; mh = sum(s[2] for s in S) / n
    sxx = sum((s[0] - mx) ** 2 for s in S); szz = sum((s[1] - mz) ** 2 for s in S); sxz = sum((s[0] - mx) * (s[1] - mz) for s in S)
    sxh = sum((s[0] - mx) * (s[2] - mh) for s in S); szh = sum((s[1] - mz) * (s[2] - mh) for s in S)
    det = sxx * szz - sxz ** 2
    a = (sxh * szz - szh * sxz) / det; b = (szh * sxx - sxh * sxz) / det
    g = math.hypot(a, b) * 100
    down = (math.degrees(math.atan2(-a, b)) + 360) % 360  # 下る向き (北 = 0°)
    return g, down

YD = 1.0936133
# 公式の距離とパー: JGA「2014 年度 第 24 回日本シニアオープン 開催コースのご紹介」の NEW コース (予定値、6,911 yd・パー72)
# https://www.jga.or.jp/jga/html/jga_data/02KYOUGI_NEWS/2014_KYOUGI/sop_setting.pdf
# OSM では New 6 番が par=4 になっているが、この資料ではパー5 (534 yd)。パーはこちらを使う
OFFICIAL = {('New', i + 1): (yd, par) for i, (yd, par) in enumerate(zip(
    [521, 408, 190, 376, 407, 534, 170, 450, 402, 407, 418, 165, 579, 410, 385, 371, 204, 514],
    [5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5]))}
out_holes = []
for h in holes:
    line = h['line']; prof = h['profile']
    tee_h = prof[0][1]; gx, gz = centroid(h['green']['pts']); green_h = elev(gx, gz)
    dh = green_h - tee_h
    up = sum(max(0, b[1] - a[1]) for a, b in zip(prof, prof[1:]))
    down = sum(max(0, a[1] - b[1]) for a, b in zip(prof, prof[1:]))
    # ドッグレッグ: ティー→グリーンの直線からいちばん離れる点 (折れ点) での曲がる角度
    a, b = line[0], line[-1]
    far = max(line, key=lambda p: seg_dist(*p, *a, *b)[0])
    off = seg_dist(*far, *a, *b)[0]
    bend = 0.0; side = None
    if off > 10:
        h1 = heading(a, far); h2 = heading(far, b)
        bend = (h2 - h1 + 540) % 360 - 180
        side = 'R' if bend > 0 else 'L'
    g_area = area(h['green']['pts'])
    g_slope, g_down = plane_slope(h['green']['pts'])
    fw_area = sum(area(f['pts']) for f in h['fairways'])
    # グリーンまわり (グリーンの縁から 12 m 以内) のバンカー
    gp = h['green']['pts']
    gb = sum(1 for f in h['bunkers'] if min(poly_dist(gp, x, z) for x, z in f['pts']) <= 12)
    q = lambda v, k=10: round(v * k)
    out_holes.append({
        'course': h['course'], 'no': h['no'], 'osm_id': h['osm_id'],
        'par': OFFICIAL[(h['course'], h['no'])][1] if (h['course'], h['no']) in OFFICIAL else h['par'], 'osm_par': h['par'],
        'official_yd': OFFICIAL[(h['course'], h['no'])][0] if (h['course'], h['no']) in OFFICIAL else None,
        'len_m': round(h['len_m'], 1), 'len_yd': round(h['len_m'] * YD),
        'tee_h': round(tee_h, 1), 'green_h': round(green_h, 1), 'dh': round(dh, 1),
        'up': round(up, 1), 'down': round(down, 1),
        'plays_yd': round((h['len_m'] + dh) * YD),
        'heading': round(heading(a, b)), 'bend': round(bend), 'bend_side': side,
        'green_area': round(g_area), 'green_slope': round(g_slope, 1) if g_slope is not None else None,
        'green_down': round(g_down) if g_down is not None else None,
        'fairway_area': round(fw_area),
        'bunkers': len(h['bunkers']), 'green_bunkers': gb,
        'water': len(h['waters']) > 0, 'tees': len(h['tees']), 'greens': h['n_greens'],
        'poly': [[q(x), q(z)] for x, z in h['poly']],
        'line': [[q(x), q(z)] for x, z in line],
        'green_c': [q(gx), q(gz)],
        'profile': prof,
    })
    print(f"{h['course']}{h['no']:>2} par{h['par']} {h['len_m']*YD:4.0f}yd dh={dh:+5.1f} plays={(h['len_m']+dh)*YD:4.0f} bend={bend:+4.0f} bunkers={len(h['bunkers'])}({gb}) fw={len(h['fairways'])} greens={h['n_greens']} green={g_area:4.0f}m2 slope={g_slope or 0:.1f}% water={len(h['waters'])} tees={len(h['tees'])}")

for c in ('Old', 'New'):
    hs = [h for h in out_holes if h['course'] == c]
    print(c, 'official yd', sum(h['official_yd'] or 0 for h in hs), 'par', sum(h['par'] for h in hs), 'yd', sum(h['len_yd'] for h in hs), 'climb', round(sum(h['up'] for h in hs)), 'bunkers', sum(h['bunkers'] for h in hs))

# ---- 地形格子 ----
G = 6; M = 160
xs_ = [p[0] for p in outline]; zs_ = [p[1] for p in outline]
x0 = min(xs_) - M; z0 = min(zs_) - M
nx = math.ceil((max(xs_) - min(xs_) + 2 * M) / G); nz = math.ceil((max(zs_) - min(zs_) + 2 * M) / G)
hgrid = [round(elev(x0 + i * G, z0 + j * G) * 10) for j in range(nz + 1) for i in range(nx + 1)]
print('terrain', nx + 1, 'x', nz + 1, 'min', min(hgrid) / 10, 'max', max(hgrid) / 10)

# 地形の範囲 (緯度経度) — 航空写真を合わせるのに使う
bbox_ll = {'n': ll(0, z0)[0], 's': ll(0, z0 + nz * G)[0], 'w': ll(x0, 0)[1], 'e': ll(x0 + nx * G, 0)[1]}

def enc(pts): return [[round(x * 10), round(z * 10)] for x, z in pts]
FK = ['green', 'fairway', 'tee', 'bunker', 'rough', 'water', 'wood', 'building', 'path', 'road', 'driving_range', 'cartpath']
features = {k: [enc(f['pts']) for f in feats[k]] for k in FK if feats[k]}
features['outline'] = [enc(outline)]

out = {
    'name': course['tags'].get('name'), 'osm_id': COURSE_ID,
    'geo': {'lat0': lat0, 'lon0': lon0, 'kx': kx, 'kz': kz},
    'terrain': {'x0': round(x0, 2), 'z0': round(z0, 2), 'g': G, 'nx': nx, 'nz': nz, 'h': hgrid, 'bbox_ll': bbox_ll},
    'features': features,
    'holes': out_holes,
}
(here / 'course.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print('course.json', (here / 'course.json').stat().st_size // 1024, 'KB')
