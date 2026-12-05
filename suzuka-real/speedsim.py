# tpl.html の速度モデル (profile) を Python で再現し、コーナーごとの最低速度とラップタイムを出す
# 使い方: python3 speedsim.py [track.json ...]   (省略時は近似モデルと実データの両方)
import json, math, sys
from pathlib import Path

here = Path(__file__).resolve().parent
g = 9.81
CARS = {'f1': dict(c0=1.75, c1=.00036, pm=940, at=13, kd=.0012, vt=92, b0=2.6, b1=.00031)}

def csmooth(a, sig_m, DS):
    N = len(a); s = sig_m / DS; r = math.ceil(s * 3); w = [math.exp(-.5 * (i / s) ** 2) for i in range(-r, r + 1)]; sw = sum(w)
    return [sum(a[(i + j) % N] * w[j + r] for j in range(-r, r + 1)) / sw for i in range(N)]

def profile(T, c):
    N = len(T['x']); DS = T['ds']; kS = csmooth(T['k'], 7, DS)
    v = []
    for i in range(N):
        R = 1 / max(abs(kS[i]), 1e-6); d = 1 - R * g * c['c1']
        v.append(min(c['vt'], math.sqrt(R * g * c['c0'] / d) if d > 0 else c['vt']))
    for _ in range(2):
        for i in range(N):
            j = (i + 1) % N; u = v[i]; a = min(c['at'], c['pm'] / max(u, 1)) - c['kd'] * u * u
            v[j] = min(v[j], math.sqrt(u * u + 2 * max(a, 0) * DS))
    for _ in range(2):
        for i in range(N - 1, -1, -1):
            j = (i + N - 1) % N; u = v[i]; b = g * (c['b0'] + c['b1'] * u * u)
            v[j] = min(v[j], math.sqrt(u * u + 2 * b * DS))
    return v, sum(DS / x for x in v)

EN = {'1コーナー': 'Turn 1', '2コーナー': 'Turn 2', 'S字': 'Esses', '逆バンク': 'Reverse Bank', 'ダンロップ': 'Dunlop',
      'デグナー1': 'Degner 1', 'デグナー2': 'Degner 2', 'ヘアピン': 'Hairpin', 'スプーン': 'Spoon', 'シケイン': 'Chicane', '最終コーナー': 'Final Corner'}

def report(path, car=None):
    T = json.loads(Path(path).read_text())
    v, t = profile(T, car or CARS['f1'])
    out = {EN.get(c['n'], c['n']): round(min(v[c['a']:c['b'] + 1]) * 3.6) for c in T['c']}
    return out, t

if __name__ == '__main__':
    paths = sys.argv[1:] or [here.parent / 'suzuka-wire/track.json', here / 'track_real.json']
    rows = [(Path(p).parent.name, *report(p)) for p in paths]
    names = list(rows[0][1])
    print('%-13s' % '', *('%10s' % r[0] for r in rows))
    for n in names: print('%-13s' % n, *('%10s' % r[1].get(n, '-') for r in rows))
    print('%-13s' % 'lap', *('%7d:%04.1f' % divmod(r[2], 60) for r in rows))
