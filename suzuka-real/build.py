# suzuka-wire/tpl.html をそのまま使い、コースだけ実データ (track_real.json) に差し替えたページを作る
# suzuka-wire/ 側のファイルは変更しない。出力: suzuka-real/index.html
from pathlib import Path

here = Path(__file__).resolve().parent
tpl = (here.parent / 'suzuka-wire/tpl.html').read_text(encoding='utf-8')
data = (here / 'track_real.json').read_text(encoding='utf-8').strip()

import base64, json
# 航空写真: 国土地理院 シームレス空中写真 (地理院タイル seamlessphoto)、ズーム 17 の 12×8 枚をつないだもの (aerial.jpg)
PHOTO = {'z': 17, 'x0': 115240, 'y0': 51983, 'w': 3072, 'h': 2048,
         'src': 'data:image/jpeg;base64,' + base64.b64encode((here / 'aerial.jpg').read_bytes()).decode()}
PHOTO_JS = """// ---------- aerial photo (real-data page only) ----------
const PHOTO=""" + json.dumps(PHOTO) + """;
const TERRAIN=""" + (here / 'terrain.json').read_text().strip() + """;
let terObj=null,roadMs=null,photoObj=null,photoTex=null,surf='photo';
function photoUV(x,z){const g=T.geo,n=2**PHOTO.z*256,lon=g.lon0+x/g.kx,lat=g.lat0-z/g.kz;
 const px=(lon+180)/360*n-PHOTO.x0*256,py=(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n-PHOTO.y0*256;return[px/PHOTO.w,1-py/PHOTO.h]}
function addPhoto(){
 if(!photoTex){photoTex=new THREE.TextureLoader().load(PHOTO.src);photoTex.anisotropy=ren.capabilities.getMaxAnisotropy()}
 // 夜の配色に合わせて暗めに。線が上に見えるよう面は少し奥へ (polygonOffset)
 const mat=()=>new THREE.MeshBasicMaterial({map:photoTex,color:0x8f9aa6,polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2});
 const grp=new THREE.Group();
 // 地面: 国土地理院 DEM の 12 m 格子 (terrain.json)。コースからの高さの差を、コースの近くは実際のまま (1 倍)、
 // 200 m 離れるとコースと同じ EX 倍になるよう少しずつ強める (近くまで EX 倍にすると切り通しが深い谷に見えるため)。
 // コースから W/2+G m 以内は路面より少し下に沈めて、面が路面にかぶらないようにする
 const D=TERRAIN,nx=D.nx,nz=D.nz,R0=W/2+D.g,pos=[],uv=[],idx=[];
 for(let a=0;a<=nx;a++)for(let b=0;b<=nz;b++){const k=a*(nz+1)+b,x=D.x0+a*D.g,z=D.z0+b*D.g;const i=D.near[k],d=D.dist[k],t=Math.min(1,Math.max(0,(d-R0)/(200-R0))),f=1+(EX-1)*t*t*(3-2*t);let y=H(i)+(D.h[k]/10-T.y[i])*f;if(d<=R0)y=Math.min(y,H(i)-0.6);pos.push(x,y,z);uv.push(...photoUV(x,z))}
 for(let a=0;a<nx;a++)for(let b=0;b<nz;b++){const p=a*(nz+1)+b,q=p+nz+1;idx.push(p,p+1,q,p+1,q+1,q)}
 const gt=new THREE.BufferGeometry();gt.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));gt.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));gt.setIndex(idx);
 grp.add(new THREE.Mesh(gt,mat()));
 // 路面: コースの面に、その場所の写真を貼る
 const rp=[],ru=[];for(let i=0;i<N;i++){const j=(i+1)%N,a=edge(i,-W/2),b=edge(i,W/2),c=edge(j,-W/2),d=edge(j,W/2);
  for(const v of[a,b,c,b,d,c]){rp.push(v.x,v.y,v.z);ru.push(...photoUV(v.x,v.z))}}
 const gr=new THREE.BufferGeometry();gr.setAttribute('position',new THREE.Float32BufferAttribute(rp,3));gr.setAttribute('uv',new THREE.Float32BufferAttribute(ru,2));
 const rm=new THREE.Mesh(gr,mat());rm.material.side=THREE.DoubleSide;grp.add(rm);
 photoObj=grp;world.add(grp);setSurf(surf)}
function setSurf(v){surf=v;if(photoObj)photoObj.visible=v=='photo';if(terObj)terObj.visible=v!='photo';if(roadMs)roadMs.visible=v!='photo'}
"""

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
    # 立体交差の橋脚: 近似モデルは交差点の前後 5 点 (約 9 m) だけ柱を立てなかったが、実データは斜めに交差するので
    # 下の道路が橋の下を長く横切り、道路の真ん中に柱が立つ。柱の足元が下の道路 (中心線から W/2+3 m 以内) にかかるときは立てない
    ('if(Math.abs(d)>5){const g0=b.clone();',
     'if((()=>{for(let k=-80;k<=80;k++){const j=(T.under+k+N)%N,dx=T.x[j]-b.x,dz=T.z[j]-b.z;if(dx*dx+dz*dz<(W/2+3)**2)return false}return true})()){const g0=b.clone();'),
    # ---- 航空写真 (Ground: Wire / Photo の切り替え) ----
    (' <div class="row opt"><span>Speed</span>',
     ' <div class="row opt"><span>Ground</span><div class="seg" id="surf"><button data-v="wire">Wire</button><button data-v="photo" aria-pressed="true">Photo</button></div></div>\n'
     ' <div class="row opt"><span>Speed</span>'),
    ('function build(){', PHOTO_JS + 'function build(){'),
    ('world.add(ms)}', 'roadMs=ms;world.add(ms)}'),
    ('world.add(segs(ter,0,1));', 'terObj=segs(ter,0,1);world.add(terObj);addPhoto();'),
    ("seg('car',setCar);seg('view',applyView);", "seg('car',setCar);seg('view',applyView);seg('surf',setSurf);"),
    ('Elevation and banking are shown exaggerated 4×.',
     'Elevation and banking are shown exaggerated 4×. Aerial photo: GSI seamless photo (Geospatial Information Authority of Japan).'),
]
for a, b in REPL:
    n = tpl.count(a)
    assert n >= 1, 'not found in tpl.html: ' + a[:60]
    tpl = tpl.replace(a, b)
(here / 'index.html').write_text(tpl.replace('__TRACK__', data), encoding='utf-8')
print('index.html written')
