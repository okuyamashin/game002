# 実データ (centerline.json + centerline_elev.json) を suzuka-wire の track.json と同じ形式に変換する
# 出力: track_real.json
#   ds: 点の間隔 (m)  x, z: 平面座標 (m, x=東, z=南)  y: 標高 (m)  r: バンク角 (度, 推定値)
#   k: 曲率 (1/m, 右カーブが正)  c: コーナー [{n, a, b}] (点の番号)  under/over: 立体交差の下/上の点の番号
import json, math, sys
from pathlib import Path

here = Path(__file__).resolve().parent
C = json.loads((here / 'centerline.json').read_text())
E = json.loads((here / 'centerline_elev.json').read_text())
L = C['length_m']; N = 3100; DS = L / N

# 1) 緯度経度 → 平面 (m)。中心付近の緯度で正距円筒近似 (コース 2 km 四方なら誤差は無視できる)
lat0 = sum(p['lat'] for p in C['points']) / len(C['points'])
lon0 = sum(p['lon'] for p in C['points']) / len(C['points'])
R = 6371008.8; kx = math.radians(1) * R * math.cos(math.radians(lat0)); kz = math.radians(1) * R
src = [((p['lon'] - lon0) * kx, -(p['lat'] - lat0) * kz) for p in C['points']]
ss = [p['s'] for p in C['points']] + [L]
src.append(src[0])

def at_s(s):
    s %= L; lo, hi = 0, len(ss) - 1
    while hi - lo > 1:
        m = (lo + hi) // 2
        if ss[m] <= s: lo = m
        else: hi = m
    t = (s - ss[lo]) / (ss[lo + 1] - ss[lo])
    return src[lo][0] + (src[lo + 1][0] - src[lo][0]) * t, src[lo][1] + (src[lo + 1][1] - src[lo][1]) * t

X = [at_s(i * DS)[0] for i in range(N)]; Z = [at_s(i * DS)[1] for i in range(N)]

def csmooth(a, sig_m):
    sig = sig_m / DS; r = int(sig * 3); w = [math.exp(-.5 * (j / sig) ** 2) for j in range(-r, r + 1)]; sw = sum(w)
    return [sum(a[(i + j) % N] * w[j + r] for j in range(-r, r + 1)) / sw for i in range(N)]

# 2) OSM は 20 m 前後おきの折れ線なので、位置をならしてから曲率を出す
SIG = float(sys.argv[1]) if len(sys.argv) > 1 else 8.0
X = csmooth(X, SIG); Z = csmooth(Z, SIG)
hd = [math.atan2(Z[(i + 1) % N] - Z[i], X[(i + 1) % N] - X[i]) for i in range(N)]
K = []
for i in range(N):
    d = hd[i] - hd[i - 1]; d = (d + math.pi) % (2 * math.pi) - math.pi
    K.append(d / DS)
K = csmooth(K, 4)

# 2b) 走行ライン: 速度モデルはマシンが通るラインの曲率で計算するので、中心線の曲率 (130R で半径 85 m など) では遅くなりすぎる。
# コース幅 13 m のうち両端 1.5 m を残した ±5 m の中で、曲がりがいちばんゆるいライン (曲率の二乗和が最小) を求める
HALF = 5.0
NX = [-(Z[(i + 1) % N] - Z[i - 1]) for i in range(N)]; NZ = [X[(i + 1) % N] - X[i - 1] for i in range(N)]
for i in range(N):
    l = math.hypot(NX[i], NZ[i]); NX[i] /= l; NZ[i] /= l
off = [0.0] * N
for step in (32, 16, 8, 4, 2):          # 粗い間隔から順に (多重格子でゆっくりした変形も早く収束させる)
    idx = list(range(0, N, step)); M = len(idx)
    for _ in range(1500):
        P = [(X[i] + off[i] * NX[i], Z[i] + off[i] * NZ[i]) for i in idx]
        # 二階差分 D (曲がり具合)。sum |D|^2 の勾配は D の二階差分なので、その法線成分だけ逆向きに動かす
        D = [(P[q - 1][0] - 2 * P[q][0] + P[(q + 1) % M][0], P[q - 1][1] - 2 * P[q][1] + P[(q + 1) % M][1]) for q in range(M)]
        for q in range(M):
            i = idx[q]
            gx = D[q - 1][0] - 2 * D[q][0] + D[(q + 1) % M][0]; gz = D[q - 1][1] - 2 * D[q][1] + D[(q + 1) % M][1]
            off[i] = max(-HALF, min(HALF, off[i] - 0.06 * (gx * NX[i] + gz * NZ[i])))
    # 間の点は線形補間
    for q in range(M):
        i, b = idx[q], (idx[(q + 1) % M] if q + 1 < M else N)
        for t in range(i + 1, b): off[t] = off[i] + (off[b % N] - off[i]) * (t - i) / (b - i)
RX = [X[i] + off[i] * NX[i] for i in range(N)]; RZ = [Z[i] + off[i] * NZ[i] for i in range(N)]
rhd = [math.atan2(RZ[(i + 1) % N] - RZ[i], RX[(i + 1) % N] - RX[i]) for i in range(N)]
KR = []
for i in range(N):
    d = rhd[i] - rhd[i - 1]; d = (d + math.pi) % (2 * math.pi) - math.pi
    KR.append(d / math.hypot(RX[(i + 1) % N] - RX[i], RZ[(i + 1) % N] - RZ[i]))
KR = csmooth(KR, 6)

# 3) 標高: 10 m 間隔の値を線形補間
ep = E['points']; es = [p['s'] for p in ep] + [L]; eh = [p['elev'] for p in ep] + [ep[0]['elev']]
def elev(s):
    j = min(int(s / E['step_m']), len(ep) - 1); t = (s - es[j]) / (es[j + 1] - es[j])
    return eh[j] + (eh[j + 1] - eh[j]) * t
Y = [elev(i * DS) for i in range(N)]

# 4) コーナー区間: |k| が 1/500 を超える連続区間を拾い、OSM の名前と s の目安で名付ける
runs = []; i = 0
while i < N:
    if abs(K[i]) > 1 / 500:
        j = i
        while j + 1 < N and abs(K[j + 1]) > 1 / 500 and (K[j + 1] > 0) == (K[i] > 0): j += 1
        if (j - i) * DS > 15: runs.append((i, j, 1 if K[i] > 0 else -1, max(abs(K[t]) for t in range(i, j + 1))))
        i = j + 1
    else: i += 1

if __name__ == '__main__' and '--runs' in sys.argv:
    for a, b, sg, km in runs:
        print('%5.0f-%5.0f m  %s  min radius %4.0f m' % (a * DS, b * DS, 'R' if sg > 0 else 'L', 1 / km))
    sys.exit()

# s (m) の範囲 → 名前と推定バンク角 (suzuka-wire/export.py の bank 表と同じ値)
NAMES = [((600, 860), '1コーナー', 5), ((860, 1050), '2コーナー', 3), ((1050, 1480), 'S字', 2),
         ((1480, 1700), '逆バンク', -3), ((1700, 2150), 'ダンロップ', 3), ((2300, 2470), 'デグナー1', 2),
         ((2470, 2620), 'デグナー2', 2), ((2900, 3100), 'ヘアピン', 1), ((3150, 3550), '200R', 3),
         ((3700, 4150), 'スプーン', 3), ((5000, 5300), '130R', 3), ((5400, 5570), 'シケイン', 1),
         ((5570, 5806), '最終コーナー', 3)]
corners = []; bankdeg = [0.0] * N
for (s0, s1), nm, bd in NAMES:
    rs = [r for r in runs if s0 <= r[0] * DS < s1]
    if not rs: print('no corner found for', nm); continue
    a, b = rs[0][0], rs[-1][1]
    corners.append({'n': nm, 'a': a, 'b': b})
    for t in range(a, b + 1): bankdeg[t] = bd * (1 if K[t] > 0 else -1)
roll = csmooth(bankdeg, 25)

# 5) 立体交差: 平面上で交わる 2 点
best = (1e18, 0, 0)
for i in range(0, N, 2):
    for j in range(i + 400, N, 2):
        d = (X[i] - X[j]) ** 2 + (Z[i] - Z[j]) ** 2
        if d < best[0]: best = (d, i, j)
_, ci, cj = best
under, over = (ci, cj) if Y[ci] < Y[cj] else (cj, ci)

out = {'ds': round(DS, 5), 'x': [round(v, 1) for v in X], 'z': [round(v, 1) for v in Z], 'y': [round(v, 2) for v in Y],
       'r': [round(v, 2) for v in roll], 'k': [round(v, 5) for v in KR], 'c': corners, 'under': under, 'over': over,
       # 平面座標 → 緯度経度の換算 (lon = lon0 + x/kx, lat = lat0 - z/kz)。航空写真を貼るときに使う
       'geo': {'lat0': lat0, 'lon0': lon0, 'kx': kx, 'kz': kz}}
(here / 'track_real.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print('N', N, 'ds %.4f' % DS, 'crossing under s=%.0f (y %.1f) over s=%.0f (y %.1f) gap %.1f m' % (under * DS, Y[under], over * DS, Y[over], Y[over] - Y[under]))
for c in corners:
    rc = 1 / max(abs(K[t]) for t in range(c['a'], c['b'] + 1)); rr = 1 / max(abs(KR[t]) for t in range(c['a'], c['b'] + 1))
    print('  %-6s %5.0f-%5.0f m  min radius: centerline %4.0f m, racing line %4.0f m' % (c['n'], c['a'] * DS, c['b'] * DS, rc, rr))
