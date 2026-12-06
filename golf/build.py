# tpl.html の __COURSE__ と __AERIAL__ を course.json と aerial.jpg (data URL) で置き換えて index.html を作る
# 写真をページに埋め込むのは、ファイルを直接開いたときにも写真が出るようにするため (別ファイルだと file:// で読めない)
import base64
from pathlib import Path

here = Path(__file__).resolve().parent
tpl = (here / 'tpl.html').read_text()
course = (here / 'course.json').read_text()
trees = (here / 'trees.json').read_text()
aerial = 'data:image/jpeg;base64,' + base64.b64encode((here / 'aerial.jpg').read_bytes()).decode()
assert tpl.count('__COURSE__') == 1 and tpl.count('__AERIAL__') == 1 and tpl.count('__TREES__') == 1
html = tpl.replace('__COURSE__', course).replace('__TREES__', trees).replace('__AERIAL__', aerial)
(here / 'index.html').write_text(html)
print('index.html', len(html.encode()) // 1024, 'KB')
