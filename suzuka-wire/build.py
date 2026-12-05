# tpl.html の __TRACK__ を track.json の中身で置き換えて index.html を作る
from pathlib import Path
here = Path(__file__).resolve().parent
tpl = (here / 'tpl.html').read_text(encoding='utf-8')
data = (here / 'track.json').read_text(encoding='utf-8').strip()
(here / 'index.html').write_text(tpl.replace('__TRACK__', data), encoding='utf-8')
print('index.html written')
