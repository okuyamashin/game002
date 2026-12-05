# 日本のゴルフ場を OSM のデータの多さで並べる (どのコースを使うか決めるのに使った)
# 入力: raw/jp_golf_scan.json (Overpass で取った日本のゴルフ場と golf=* の地物の中心点。約 10 MB なので git に入れない)
# 使い方: python3 scan.py raw/jp_golf_scan.json

import json, math, sys
from collections import defaultdict
d = json.load(open(sys.argv[1]))['elements']
def c(e): return (e['lat'], e['lon']) if 'lat' in e else (e['center']['lat'], e['center']['lon'])
courses = [e for e in d if e.get('tags', {}).get('leisure') == 'golf_course']
feats = [e for e in d if 'golf' in e.get('tags', {})]
print('courses', len(courses), 'features', len(feats))
# grid index courses
grid = defaultdict(list)
for i, e in enumerate(courses):
    la, lo = c(e); grid[(int(la*20), int(lo*20))].append(i)
cnt = defaultdict(lambda: defaultdict(int))
refs = defaultdict(set); pars = defaultdict(int)
for f in feats:
    la, lo = c(f); best = None
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            for i in grid[(int(la*20)+dx, int(lo*20)+dy)]:
                cl, co = c(courses[i]); dd = math.hypot(la-cl, (lo-co)*0.8)
                if best is None or dd < best[0]: best = (dd, i)
    if not best: continue
    g = f['tags']['golf']; cnt[best[1]][g] += 1
    if g == 'hole':
        if 'ref' in f['tags']: refs[best[1]].add(f['tags']['ref'])
        if 'par' in f['tags']: pars[best[1]] += 1
rows = []
for i, k in cnt.items():
    score = min(k['hole'], 36)*3 + min(k['green'],36)*2 + min(k['bunker'],150)*0.5 + min(k['fairway'],36) + min(k['tee'],80)*0.5 + pars[i]
    rows.append((score, i))
rows.sort(reverse=True)
for s, i in rows[:30]:
    e = courses[i]; t = e['tags']; k = cnt[i]
    print(f"{s:6.1f} {e['type'][0]}{e['id']} {t.get('name','?')[:28]:28} hole={k['hole']} refs={len(refs[i])} par={pars[i]} green={k['green']} bunker={k['bunker']} fw={k['fairway']} tee={k['tee']} water={k['water_hazard']+k['lateral_water_hazard']} {c(e)[0]:.4f},{c(e)[1]:.4f}")
