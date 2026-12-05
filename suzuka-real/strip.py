# コース沿いの高解像度写真 (地理院タイル seamlessphoto ズーム 18、1 ピクセル約 0.5 m) を、
# コースに沿って伸ばした帯の画像に並べ直す
# 入力: track_real.json, raw/photo18/*.jpg   出力: strip.jpg, strip.json
#   帯: 中心線から左右 HALF m を STEP m おき (横 COLS 列)、コースに沿って STEP m おき (全長で K 行)
#   1 枚の画像に収めるため、帯を STRIDE 行ずつに切って横に並べる。各区切りは ROWS 行 (次の区切りと重ねて、
#   ページの 1 区間 (約 1.87 m = 3.7 行) が区切りをまたがないようにする)
# JPEG の読み書きには ffmpeg を使う (Python の標準ライブラリだけで動かすため)
import json, math, glob, re, subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
T = json.loads((here / 'track_real.json').read_text())
geo = T['geo']; N = len(T['x']); DS = T['ds']; L = N * DS
Z = 18; STEP = 0.5; HALF = 16.0
COLS = int(2 * HALF / STEP) + 1            # 65 列
CW = COLS + 1                              # 区切り 1 本の幅 (右に 1 列のすき間。隣とにじまないよう同じ値で埋める)
ROWS = 2048; STRIDE = ROWS - 8
K = math.ceil(L / STEP)
NCH = math.ceil(K / STRIDE)
AW = 512; AH = ROWS
assert NCH * CW <= AW, 'atlas too narrow'

# タイルを読み込む (ffmpeg で生の RGB に)
tiles = {}
for f in glob.glob(str(here / 'raw/photo18/*.jpg')):
    _, x, y = map(int, re.findall(r'(\d+)_(\d+)_(\d+)\.jpg', f)[0])
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    tiles[(x, y)] = raw
n = 2 ** Z * 256
def px(X, Y):
    t = tiles.get((X >> 8, Y >> 8))
    if t is None: return None
    k = ((Y & 255) * 256 + (X & 255)) * 3
    return t[k], t[k + 1], t[k + 2]
def sample(lat, lon):
    x = (lon + 180) / 360 * n - .5; y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n - .5
    X, Y = math.floor(x), math.floor(y); fx, fy = x - X, y - Y
    c = [px(X, Y), px(X + 1, Y), px(X, Y + 1), px(X + 1, Y + 1)]
    if any(v is None for v in c): return None
    w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]
    return tuple(round(sum(c[q][ch] * w[q] for q in range(4))) for ch in range(3))

# 中心線上の位置と右向きの法線 (ページの edge() と同じく、進行方向の右が +)
def frame(s):
    u = (s % L) / DS; i = int(u) % N; t = u - int(u); j = (i + 1) % N
    x = T['x'][i] + (T['x'][j] - T['x'][i]) * t; z = T['z'][i] + (T['z'][j] - T['z'][i]) * t
    a, b = (i - 2) % N, (j + 2) % N
    tx, tz = T['x'][b] - T['x'][a], T['z'][b] - T['z'][a]; l = math.hypot(tx, tz)
    return x, z, -tz / l, tx / l

img = bytearray(AW * AH * 3); miss = 0
for c in range(NCH):
    for r in range(ROWS):
        x, z, rx, rz = frame((c * STRIDE + r) * STEP)
        for q in range(COLS):
            o = -HALF + q * STEP
            X = x + rx * o; Zp = z + rz * o
            v = sample(geo['lat0'] - Zp / geo['kz'], geo['lon0'] + X / geo['kx'])
            if v is None: v = (60, 64, 60); miss += 1
            k = (r * AW + c * CW + q) * 3; img[k:k + 3] = bytes(v)
        k = (r * AW + c * CW + COLS) * 3; img[k:k + 3] = img[k - 3:k]
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{AW}x{AH}', '-i', '-',
                '-q:v', '3', str(here / 'strip.jpg')], input=bytes(img), check=True)
meta = {'step': STEP, 'half': HALF, 'cols': COLS, 'cw': CW, 'rows': ROWS, 'stride': STRIDE, 'aw': AW, 'ah': AH}
(here / 'strip.json').write_text(json.dumps(meta))
print('chunks', NCH, 'rows', K, 'missing samples', miss, 'strip.jpg %d bytes' % (here / 'strip.jpg').stat().st_size)
