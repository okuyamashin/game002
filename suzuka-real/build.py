# suzuka-wire/tpl.html をそのまま使い、コースだけ実データ (track_real.json) に差し替えたページを作る
# suzuka-wire/ 側のファイルは変更しない。出力: suzuka-real/index.html
from pathlib import Path

here = Path(__file__).resolve().parent
tpl = (here.parent / 'suzuka-wire/tpl.html').read_text(encoding='utf-8')
data = (here / 'track_real.json').read_text(encoding='utf-8').strip()

REPL = [
    ('<title>Suzuka Wireframe Onboard</title>', '<title>Suzuka Wireframe Onboard (real data)</title>'),
    ('https://okuyamashin.github.io/game002/suzuka-wire/"', 'https://okuyamashin.github.io/game002/suzuka-real/"'),
    ('Suzuka Circuit, 5,807 m. Approximate model with elevation and banking exaggerated 4×',
     'Suzuka Circuit, 5,807 m. Real layout and elevation (OpenStreetMap, GSI), exaggerated 4×'),
    ("The layout is an approximation built from each corner's angle and radius, scaled to 5,807 m. "
     "Elevation (about 30 m of change, lowest near Turn 1 and highest near Spoon) and banking (about 5° at Turn 1, the Reverse Bank tilts outward) are estimates from public information.",
     "The layout is the circuit centerline from OpenStreetMap (5,806.5 m, © OpenStreetMap contributors, ODbL). "
     "Elevation (about 40 m of change, lowest near Turn 2 and highest near Spoon) comes from the GSI 5 m digital elevation model (Geospatial Information Authority of Japan), "
     "with bridges filled in and smoothed over 50 m. Banking (about 5° at Turn 1, the Reverse Bank tilts outward) is still an estimate from public information."),
    # グリップ係数 (横 G = c0 + c1·v², g 単位) を実データ用に合わせ直す。近似モデルはコーナー半径を大きめに取ることで
    # 低めのグリップを打ち消していたので、実際の半径ではそのままだと遅すぎる (F1 で 1:34.7)。
    # F1: 低速で約 2 G、300 km/h で約 6 G。1 周 1:28.1 (2024 年のポールは 1:28.197)。GT500 も同じ比率で上げる。ロードカーはそのまま
    ('f1:{c0:1.75,c1:.00036,', 'f1:{c0:2.0,c1:.00057,'),
    ('gt:{c0:1.45,c1:.00017,', 'gt:{c0:1.66,c1:.00027,'),
    ('Speeds come from a model of corner radius, lateral g and acceleration and braking limits, not real telemetry.',
     'Speeds come from a model of the radius of a minimum-curvature racing line within the track width, lateral g and acceleration and braking limits, not real telemetry.'),
    # オンボード視点で画面に重ねる赤いノーズとヘイロー (コックピットの枠) は出さない
    ("cock.visible=v=='on';", 'cock.visible=false;'),
]
for a, b in REPL:
    n = tpl.count(a)
    assert n >= 1, 'not found in tpl.html: ' + a[:60]
    tpl = tpl.replace(a, b)
(here / 'index.html').write_text(tpl.replace('__TRACK__', data), encoding='utf-8')
print('index.html written')
