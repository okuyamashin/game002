# 空中写真の暗い林に、同じ形の木を置く位置と高さを出す。
# フェアウェイ、グリーン、ティー、バンカー、池、建物の上には置かない。
# 出力: trees.json  [[x, z, h], ...]  単位は 0.1 m。高さは 8〜18 m の相似のまま。
import json, math, subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
C = json.loads((here / 'course.json').read_text())
geo, T = C['geo'], C['terrain']
PH = dict(n=34.87917166216767, s=34.84987503195417, w=135.010986328125, e=135.03021240234375)

raw = subprocess.check_output(
    ['ffmpeg', '-v', 'error', '-i', str(here / 'aerial.jpg'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
# タイルの並びは tpl.html の写真 UV と同じ (北が上)
W = H = None
# 1792 x 3328 はズーム 17 の 7 x 13 枚
W, H = 1792, 3328
assert len(raw) == W * H * 3, len(raw)

def merc_y(lat):
    return math.log(math.tan(math.pi / 4 + lat * math.pi / 360))

MN, MS = merc_y(PH['n']), merc_y(PH['s'])

def pix(x, z):
    lat = geo['lat0'] - z / geo['kz']
    lon = geo['lon0'] + x / geo['kx']
    c = (lon - PH['w']) / (PH['e'] - PH['w']) * W
    r = (MN - merc_y(lat)) / (MN - MS) * H
    return c, r

def rgb(x, z):
    c, r = pix(x, z)
    if not (0 <= c < W and 0 <= r < H):
        return None
    i = (int(r) * W + int(c)) * 3
    return raw[i], raw[i + 1], raw[i + 2]

CELL = 4.0
MW = math.ceil(T['nx'] * T['g'] / CELL) + 1
MH = math.ceil(T['nz'] * T['g'] / CELL) + 1
x0, z0 = T['x0'], T['z0']

def fill(mask, polys, scale=0.1):
    for poly in polys:
        pts = [(p[0] * scale, p[1] * scale) for p in poly]
        if len(pts) < 3:
            continue
        zs = [p[1] for p in pts]
        j0 = max(0, int((min(zs) - z0) / CELL) - 1)
        j1 = min(MH - 1, int((max(zs) - z0) / CELL) + 1)
        for j in range(j0, j1 + 1):
            z = z0 + (j + 0.5) * CELL
            xs = []
            for (x1, z1), (x2, z2) in zip(pts, pts[1:] + pts[:1]):
                if (z1 > z) != (z2 > z):
                    xs.append(x1 + (x2 - x1) * (z - z1) / (z2 - z1))
            xs.sort()
            for a, b in zip(xs[0::2], xs[1::2]):
                i0 = max(0, int((a - x0) / CELL))
                i1 = min(MW - 1, int((b - x0) / CELL))
                row = j * MW
                for i in range(i0, i1 + 1):
                    mask[row + i] = 1

def dilate(src, radius):
    out = bytearray(src)
    r2 = radius * radius
    for j in range(MH):
        row = j * MW
        for i in range(MW):
            if not src[row + i]:
                continue
            for dj in range(-radius, radius + 1):
                jj = j + dj
                if not (0 <= jj < MH):
                    continue
                for di in range(-radius, radius + 1):
                    if di * di + dj * dj > r2:
                        continue
                    ii = i + di
                    if 0 <= ii < MW:
                        out[jj * MW + ii] = 1
    return out

F = C['features']
block = bytearray(MW * MH)
fill(block, F.get('fairway', []) + F.get('green', []) + F.get('tee', []) + F.get('bunker', []) + F.get('driving_range', []) + F.get('building', []))
water = bytearray(MW * MH)
fill(water, F.get('water', []))
water = dilate(water, 2)  # 水面の縁の暗い画素まで避ける
for i, v in enumerate(water):
    if v:
        block[i] = 1

def is_tree(r, g, b):
    # 林は暗くて緑。フェアウェイ (合計 400 前後) や田、砂は明るい
    if g < 30 or r + g + b > 330:
        return False
    if g + 8 < r or g < b + 2:
        return False
    return True

STEP = 8.0  # m
trees = []
j = 0
while z0 + (j + 0.5) * CELL < z0 + T['nz'] * T['g']:
    i = 0
    z = z0 + (j + 0.5) * CELL
    while x0 + (i + 0.5) * CELL < x0 + T['nx'] * T['g']:
        if (i % 2 == 0) and (j % 2 == 0) and not block[j * MW + i]:
            x = x0 + (i + 0.5) * CELL
            col = rgb(x, z)
            if col and is_tree(*col):
                bright = sum(col) / 3
                t = max(0.0, min(1.0, (112 - bright) / 75))
                h = 8 + 10 * t
                h += (((int(x) * 13 + int(z) * 7) % 5) - 2) * 0.5
                h = max(7.5, min(18.5, h))
                trees.append([round(x * 10), round(z * 10), round(h * 10)])
        i += 1
    j += 1

(here / 'trees.json').write_text(json.dumps(trees, separators=(',', ':')))
print('trees', len(trees), 'height m', min(t[2] for t in trees) / 10, max(t[2] for t in trees) / 10)

# 確認用。北が上の縮小写真に木を赤で打つ
prev_w = 640
prev = bytearray(prev_w * (prev_w * H // W) * 3)
PHH = prev_w * H // W
PW = prev_w
for r in range(PHH):
    for c in range(PW):
        s = ((r * H // PHH) * W + (c * W // PW)) * 3
        o = (r * PW + c) * 3
        prev[o:o + 3] = raw[s:s + 3]
for x, z, _h in trees[::3]:
    c, r = pix(x / 10, z / 10)
    c, r = int(c * PW / W), int(r * PHH / H)
    if 0 <= c < PW and 0 <= r < PHH:
        o = (r * PW + c) * 3
        prev[o:o + 3] = b'\xff\x30\x30'
subprocess.run(
    ['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{PW}x{PHH}', '-i', 'pipe:0',
     '-q:v', '4', '/tmp/tree-preview.jpg'],
    input=bytes(prev), check=True)
print('preview /tmp/tree-preview.jpg')
