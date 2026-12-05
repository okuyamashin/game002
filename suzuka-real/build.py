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
# コース沿いの高解像度写真 (ズーム 18 を strip.py で帯に並べ直したもの)
STRIP = dict(json.loads((here / 'strip.json').read_text()),
             src='data:image/jpeg;base64,' + base64.b64encode((here / 'strip.jpg').read_bytes()).decode())
# 芝と砂利の場所 (landcover.py)
LAND = dict(json.loads((here / 'landcover.json').read_text()),
            src='data:image/png;base64,' + base64.b64encode((here / 'landcover.png').read_bytes()).decode())
PHOTO_JS = """// ---------- aerial photo (real-data page only) ----------
const PHOTO=""" + json.dumps(PHOTO) + """;
const STRIP=""" + json.dumps(STRIP) + """;
const LAND=""" + json.dumps(LAND) + """;
const TERRAIN=""" + (here / 'terrain.json').read_text().strip() + """;
const BLD=""" + (here / 'buildings.json').read_text().strip() + """;
let terObj=null,roadMs=null,photoObj=null,photoTex=null,stripTex=null,decoObj=null,surf='photo';
// 路面の帯: 道幅の外 (縁石の外側 W/2+1.5 m から先) は傾けずに水平に伸ばし、少しずつ下げる
const CW_EDGE=W/2+1.5;
function corr(i,o){if(Math.abs(o)<=CW_EDGE)return edge(i,o);const sg=Math.sign(o),e=Math.abs(o)-CW_EDGE,p=edge(i,sg*CW_EDGE).addScaledVector(R[i],sg*e);p.y-=0.06*e;return p}
// 帯のいちばん低いところ (地面はこれより下に沈める)
function lowY(i){return Math.min(edge(i,-CW_EDGE).y,edge(i,CW_EDGE).y)-0.06*(STRIP.half-CW_EDGE)}
function photoUV(x,z){const g=T.geo,n=2**PHOTO.z*256,lon=g.lon0+x/g.kx,lat=g.lat0-z/g.kz;
 const px=(lon+180)/360*n-PHOTO.x0*256,py=(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n-PHOTO.y0*256;return[px/PHOTO.w,1-py/PHOTO.h]}
// 芝と砂利: LAND のマスク (R: 芝, G: 砂利) のところだけ、写真の代わりに模様を描く。
// 芝はコースに沿った刈り跡の縞 (コースからの距離 dst で 5 m ごとに明暗)、砂利は細かい粒。むらは決まった乱数のノイズ画像から
let landTex=null,noiseTex=null;
function makeNoise(){const n=128,cv=document.createElement('canvas');cv.width=cv.height=n;const c=cv.getContext('2d'),im=c.createImageData(n,n);
 let sd=11;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;for(let k=0;k<im.data.length;k++)im.data[k]=k%4==3?255:rnd()*255;
 c.putImageData(im,0,0);const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=ren.capabilities.getMaxAnisotropy();return t}
function withLand(m){
 if(!landTex){landTex=new THREE.TextureLoader().load(LAND.src);noiseTex=makeNoise()}
 m.onBeforeCompile=sh=>{Object.assign(sh.uniforms,{lcMask:{value:landTex},lcNoise:{value:noiseTex},lcO:{value:new THREE.Vector2(LAND.x0,LAND.z0)},lcS:{value:new THREE.Vector2(LAND.w*LAND.res,LAND.h*LAND.res)}});
  sh.vertexShader='attribute float dst;varying float vDst;varying vec2 vXZ;\\n'+sh.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\\nvDst=dst;vXZ=position.xz;');
  sh.fragmentShader='uniform sampler2D lcMask,lcNoise;uniform vec2 lcO,lcS;varying float vDst;varying vec2 vXZ;\\n'+sh.fragmentShader.replace('#include <map_fragment>',`
   vec4 texelColor=texture2D(map,vUv);vec3 c=texelColor.rgb;
   vec2 lq=(vXZ-lcO)/lcS;vec2 mk=texture2D(lcMask,vec2(lq.x,1.-lq.y)).rg;
   float n1=texture2D(lcNoise,vXZ/9.).r,n2=texture2D(lcNoise,vXZ/41.).g,n3=texture2D(lcNoise,vXZ/1.7).b;
   float st=smoothstep(.3,.7,abs(fract(vDst/10.)*2.-1.));
   vec3 grass=vec3(.30,.47,.17)*(.84+.16*st)*(.9+.2*n1)*(.9+.2*n2)*(.93+.14*n3);
   vec3 gravel=vec3(.66,.57,.45)*(.86+.12*n1)*(.8+.4*n3);
   c=mix(c,grass,mk.r);c=mix(c,gravel,mk.g);diffuseColor.rgb*=c;`)}
 return m}
// アスファルトの模様: 512 px 四方 = 路面の ASPH_M m 四方に繰り返す。決まった乱数で毎回同じ模様にする
const ASPH_M=6;let asphTex=null;
function makeAsphalt(){const n=512,cv=document.createElement('canvas');cv.width=cv.height=n;const c=cv.getContext('2d');
 let sd=7;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
 c.fillStyle='#2b2f35';c.fillRect(0,0,n,n);
 // ゆるいむら (継ぎ目が出ないよう端をまたいで描く)
 for(let k=0;k<90;k++){const x=rnd()*n,y=rnd()*n,r=30+rnd()*90,l=rnd()<.5?0:255,a=.012+rnd()*.02;
  for(const dx of[-n,0,n])for(const dy of[-n,0,n]){const g=c.createRadialGradient(x+dx,y+dy,0,x+dx,y+dy,r);g.addColorStop(0,`rgba(${l},${l},${l},${a})`);g.addColorStop(1,`rgba(${l},${l},${l},0)`);
   c.fillStyle=g;c.fillRect(x+dx-r,y+dy-r,2*r,2*r)}}
 // 骨材の粒
 const im=c.getImageData(0,0,n,n),d=im.data;for(let k=0;k<d.length;k+=4){const v=(rnd()-.5)*26+(rnd()<.03?(rnd()*40):0);d[k]+=v;d[k+1]+=v;d[k+2]+=v+2}
 c.putImageData(im,0,0);
 const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=ren.capabilities.getMaxAnisotropy();return t}
// ---------- dusk sky (Photo のときだけ) ----------
// 太陽: 4 月の日没ごろの鈴鹿 (方位 約 280° = 西北西、高さ 約 3°)。x = 東、z = 南
const SUN=new THREE.Vector3(Math.sin(280*Math.PI/180)*Math.cos(3*Math.PI/180),Math.sin(3*Math.PI/180),-Math.cos(280*Math.PI/180)*Math.cos(3*Math.PI/180)).normalize();
const DUSK_FOG=0xa8786c;
function fogD(v){return(v=='top'?.00018:(v=='chase'?.0009:.0011))*(surf=='photo'?.55:1)}
// Video モードの前奏: 車が走り出す前 (最初の Start の区切りから、車が動き出す区切りまで) は、
// コース全体を上から回りながら車へ寄っていき、最後の 3 割で選んでいる視点 (オンボード / チェイス / 空撮) の位置に重ねてつなぐ
let introOn=false,introC=null;const _qa=new THREE.Quaternion(),_qb=new THREE.Quaternion(),_v1=new THREE.Vector3(),_m4=new THREE.Matrix4();
function introEnd(){const c=VD.cues;if(mode!='video'||!c||c.length<2)return 0;let t=0;for(const q of c){if(q.lt!=c[0].lt)break;t=q.t}return t}
function introCam(A){const te=introEnd(),tt=vTime();
 if(!(te>0&&tt<te)){if(introOn){introOn=false;scene.fog.density=fogD(view)}return}
 introOn=true;
 if(!introC){let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9,y=0;for(let i=0;i<N;i++){x0=Math.min(x0,T.x[i]);x1=Math.max(x1,T.x[i]);z0=Math.min(z0,T.z[i]);z1=Math.max(z1,T.z[i]);y+=H(i)}
  introC={c:new THREE.Vector3((x0+x1)/2,y/N,(z0+z1)/2),r:Math.hypot(x1-x0,z1-z0)/2}}
 const u=Math.min(1,tt/te),sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x),k=sm(u/0.85),w=sm((u-0.7)/0.3);
 // 終わりの姿勢 (ふだんの視点のカメラ) を覚えておく
 // チェイスはふだん前の位置から少しずつ寄せるので、本来の位置をここで求める
 let E=cam.position.clone();_qb.copy(cam.quaternion);
 if(view=='chase'){E=at(sPos-11).p.clone();E.y+=4;const tg=at(sPos+18).p.clone();tg.y+=1;_m4.lookAt(E,tg,_v1.set(0,1,0));_qb.setFromRotationMatrix(_m4)}
 // 回る: 中心はコース全体から車へ、距離は指数で縮める。向きは 1.25 周して、最後は車の真後ろ
 const ctr=introC.c.clone().lerp(A.p,sm(u/0.8)),d=introC.r*1.6*Math.pow(70/(introC.r*1.6),k),ph=0.45+0.6*k,
  th=Math.atan2(-A.fw.z,-A.fw.x)-(1-k)*Math.PI*2.5;
 const P=new THREE.Vector3(ctr.x+d*Math.sin(ph)*Math.cos(th),ctr.y+d*Math.cos(ph),ctr.z+d*Math.sin(ph)*Math.sin(th));
 _m4.lookAt(P,ctr,_v1.set(0,1,0));_qa.setFromRotationMatrix(_m4);
 cam.position.copy(P).lerp(E,w);cam.quaternion.copy(_qa).slerp(_qb,w);
 scene.fog.density=fogD('top')+(fogD(view)-fogD('top'))*w}
function makeSky(){
 const m=new THREE.Mesh(new THREE.SphereGeometry(8000,32,16),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{sun:{value:SUN}},
  vertexShader:'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`uniform vec3 sun;varying vec3 vDir;
void main(){vec3 d=normalize(vDir);float h=d.y,s=max(dot(d,sun),0.);
 vec3 zen=vec3(.10,.14,.29),mid=vec3(.40,.31,.48),hor=vec3(.86,.52,.42),horS=vec3(1.,.70,.40),low=vec3(.20,.15,.17);
 vec3 hc=mix(hor,horS,pow(s,3.));
 vec3 c=h>0.?mix(hc,mix(mid,zen,smoothstep(.12,.6,h)),smoothstep(0.,.22,h)):mix(hc,low,smoothstep(0.,.12,-h));
 c+=vec3(1.,.55,.25)*pow(s,20.)*.5+vec3(1.,.88,.65)*smoothstep(.99955,.99975,s);
 gl_FragColor=vec4(c,1.);}`}));
 // いつもカメラの位置に置く (位置だけ合わせ、向きはそのまま)
 m.frustumCulled=false;m.renderOrder=-1;m.onBeforeRender=(r,sc,c)=>{m.matrixWorld.setPosition(new THREE.Vector3().setFromMatrixPosition(c.matrixWorld));m.modelViewMatrix.multiplyMatrices(c.matrixWorldInverse,m.matrixWorld)};
 return m}
// ---------- buildings (OSM の輪郭 + 推定の高さ) ----------
// 地面 (TERRAIN の格子) の外にかかる建物は建てない。足元は輪郭の角の地面のいちばん低い所、屋根はいちばん高い所 + 高さ (高さは実際の値のまま。地形の強調はしない)
function makeBuildings(terrainAt){
 const g=new THREE.Group(),lp=[],fp=[];
 const L=(a,b)=>lp.push(a.x,a.y,a.z,b.x,b.y,b.z),F=(...v)=>{for(const q of v)fp.push(q.x,q.y,q.z)};
 const D=TERRAIN,inside=([x,z])=>x>=D.x0&&x<=D.x0+D.nx*D.g&&z>=D.z0&&z<=D.z0+D.nz*D.g;
 for(const b of BLD.b){if(!b.p.every(inside))continue;const P=b.p,n=P.length;let lo=1e9,hi=-1e9;for(const[x,z]of P){const y=terrainAt(x,z);lo=Math.min(lo,y);hi=Math.max(hi,y)}
  const y0=lo-.5,y1=hi+b.h,B=P.map(([x,z])=>new THREE.Vector3(x,y0,z)),Tp=P.map(([x,z])=>new THREE.Vector3(x,y1,z));
  for(let k=0;k<n;k++){const j=(k+1)%n;L(B[k],B[j]);L(Tp[k],Tp[j]);L(B[k],Tp[k]);F(B[k],B[j],Tp[j],B[k],Tp[j],Tp[k])}
  for(const t of THREE.ShapeUtils.triangulateShape(P.map(([x,z])=>new THREE.Vector2(x,z)),[]))F(Tp[t[0]],Tp[t[1]],Tp[t[2]])}
 // 観覧車: 輪郭の長い辺の向きに立つ輪。スポーク 24 本と、足 2 本
 const W2=BLD.wheel;if(W2){const ax=new THREE.Vector3(W2.ax,0,W2.az),up=new THREE.Vector3(0,1,0),base=terrainAt(W2.x,W2.z),c=new THREE.Vector3(W2.x,base+W2.r+3,W2.z);
  const pt=t=>c.clone().addScaledVector(ax,Math.cos(t)*W2.r).addScaledVector(up,Math.sin(t)*W2.r);
  for(let k=0;k<48;k++){const t=k/48*Math.PI*2,t2=(k+1)/48*Math.PI*2;L(pt(t),pt(t2));if(k%2==0){L(c,pt(t));const q=pt(t);L(q,q.clone().add(new THREE.Vector3(0,-2.5,0)))}}
  const foot=new THREE.Vector3(W2.x,base,W2.z);L(c,foot.clone().addScaledVector(ax,W2.r*.55));L(c,foot.clone().addScaledVector(ax,-W2.r*.55))}
 const gl=new THREE.BufferGeometry();gl.setAttribute('position',new THREE.Float32BufferAttribute(lp,3));
 g.add(new THREE.LineSegments(gl,new THREE.LineBasicMaterial({color:0xffe2c4,transparent:true,opacity:.6})));
 const gf=new THREE.BufferGeometry();gf.setAttribute('position',new THREE.Float32BufferAttribute(fp,3));
 g.add(new THREE.Mesh(gf,new THREE.MeshBasicMaterial({color:0x3a3140,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})));
 return g}
// 観客席 (OSM の leisure=bleachers): コースに近い辺の高さ 1.2 m (+ lift) から、遠い辺へ一定の傾きで上がる段々。
// 上がる高さは奥行きの半分 (約 27°)、最大 14 m。席の列の線を 2 m おきに引く。
// メインスタンド上段 (V2) の奥には、柱の上に 2 階建てのガラスの部屋を載せる。屋根はその部屋のひさしだけ
function makeStands(terrainAt){
 const g=new THREE.Group(),lp=[],fp=[],rp=[];
 const V=(x,y,z)=>new THREE.Vector3(x,y,z),L=(a,b)=>lp.push(a.x,a.y,a.z,b.x,b.y,b.z),F=(...v)=>{for(const q of v)fp.push(q.x,q.y,q.z)};
 for(const st of BLD.s||[]){const P=st.p,n=P.length,dv=st.d,d0=Math.min(...dv),d1=Math.max(...dv),dep=Math.max(1,d1-d0),slope=Math.min(dep*.5,14)/dep;
  const front=P.filter((_,k)=>dv[k]<d0+3).map(([x,z])=>terrainAt(x,z)),g0=front.reduce((a,b)=>a+b,0)/front.length;
  const top=P.map(([x,z],k)=>V(x,Math.max(g0+1.2+st.lift+(dv[k]-d0)*slope,terrainAt(x,z)+1.2),z)),bot=P.map(([x,z])=>V(x,terrainAt(x,z)-.5,z));
  for(let k=0;k<n;k++){const j=(k+1)%n;L(top[k],top[j]);L(bot[k],top[k]);F(bot[k],bot[j],top[j],bot[k],top[j],top[k])}
  const tri=THREE.ShapeUtils.triangulateShape(P.map(([x,z])=>new THREE.Vector2(x,z)),[]);
  for(const t of tri){F(top[t[0]],top[t[1]],top[t[2]]);
   // 席の列: 三角形の中で、コースからの距離が 2 m おきの値になる線 (三角形の辺の上で距離を直線補間)
   for(let lv=Math.ceil((d0+.5)/2)*2;lv<d1;lv+=2){const q=[];for(const[a,b]of[[t[0],t[1]],[t[1],t[2]],[t[2],t[0]]]){const da=dv[a],db=dv[b];
     if((da-lv)*(db-lv)<0){const f=(lv-da)/(db-da);q.push(top[a].clone().lerp(top[b],f).add(V(0,.05,0)))}}
    if(q.length==2)L(q[0],q[1])}}
  // ガラスの部屋: 奥側 4 割の上。床はいちばん高い席の 4 m 上、2 階建てで高さ 8 m、前に 4 m 張り出すひさし。奥の辺に柱
  if(st.suite){const cut=d0+dep*.6,rv=[],rd=[];
   for(let k=0;k<n;k++){const j=(k+1)%n,a=P[k],b=P[j];if(dv[k]>=cut){rv.push([a[0],a[1]]);rd.push(dv[k])}
    if((dv[k]-cut)*(dv[j]-cut)<0){const f=(cut-dv[k])/(dv[j]-dv[k]);rv.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);rd.push(cut)}}
   const y0=Math.max(...top.map(v=>v.y))+4,m=rv.length,lv=y=>rv.map(([x,z])=>V(x,y,z));
   const F0=lv(y0),F1=lv(y0+4),F2=lv(y0+8);
   // ひさし: 部屋の前の辺 (コースに近い頂点) を、コースのほうへ 4 m 出す。向きは輪郭の頂点の距離の差から
   const cx=rv.reduce((s,q)=>s+q[0],0)/m,cz=rv.reduce((s,q)=>s+q[1],0)/m;
   let fx=0,fz=0;for(let k=0;k<m;k++){const w=(Math.min(...rd)+1-rd[k]);if(w>0){fx+=(rv[k][0]-cx)*w;fz+=(rv[k][1]-cz)*w}}
   const fl=Math.hypot(fx,fz)||1,ovh=rv.map(([x,z],k)=>rd[k]<cut+1?V(x+fx/fl*4,y0+8.4,z+fz/fl*4):V(x,y0+8.4,z));
   for(let k=0;k<m;k++){const j=(k+1)%m;L(F0[k],F0[j]);L(F1[k],F1[j]);L(F2[k],F2[j]);L(ovh[k],ovh[j]);L(F0[k],F2[k]);L(F2[k],ovh[k]);
    F(F0[k],F0[j],F2[j],F0[k],F2[j],F2[k])}
   for(const t of THREE.ShapeUtils.triangulateShape(rv.map(([x,z])=>new THREE.Vector2(x,z)),[])){F(F0[t[0]],F0[t[1]],F0[t[2]]);for(const q of t)rp.push(ovh[q].x,ovh[q].y,ovh[q].z)}
   // 柱: 部屋の下に 12 m おき。奥の辺と、前の辺
   for(let k=0;k<m;k++){const j=(k+1)%m,len=Math.hypot(rv[j][0]-rv[k][0],rv[j][1]-rv[k][1]),c=Math.max(1,Math.round(len/12));
    for(let u=0;u<c;u++){const x=rv[k][0]+(rv[j][0]-rv[k][0])*u/c,z=rv[k][1]+(rv[j][1]-rv[k][1])*u/c,dd=rd[k]+(rd[j]-rd[k])*u/c;
     L(V(x,Math.max(g0+1.2+st.lift+(dd-d0)*slope,terrainAt(x,z)+1.2),z),V(x,y0,z))}}}}
 const gl=new THREE.BufferGeometry();gl.setAttribute('position',new THREE.Float32BufferAttribute(lp,3));
 g.add(new THREE.LineSegments(gl,new THREE.LineBasicMaterial({color:0xffe2c4,transparent:true,opacity:.55})));
 const gf=new THREE.BufferGeometry();gf.setAttribute('position',new THREE.Float32BufferAttribute(fp,3));
 g.add(new THREE.Mesh(gf,new THREE.MeshBasicMaterial({color:0x4a3c4c,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})));
 const gr=new THREE.BufferGeometry();gr.setAttribute('position',new THREE.Float32BufferAttribute(rp,3));
 g.add(new THREE.Mesh(gr,new THREE.MeshBasicMaterial({color:0x2c2433,side:THREE.DoubleSide,transparent:true,opacity:.85,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})));
 return g}
function addPhoto(){
 if(!photoTex){photoTex=new THREE.TextureLoader().load(PHOTO.src);photoTex.anisotropy=ren.capabilities.getMaxAnisotropy()}
 // 夕暮れの空に合わせて暖かい色味に。線が上に見えるよう面は少し奥へ (polygonOffset)
 const mat=()=>withLand(new THREE.MeshBasicMaterial({map:photoTex,color:0xc4ab9c,polygonOffset:true,polygonOffsetFactor:3,polygonOffsetUnits:3}));
 const grp=new THREE.Group();
 // 地面: 国土地理院 DEM の 12 m 格子 (terrain.json)。コースからの高さの差を、コースの近くは実際のまま (1 倍)、
 // 200 m 離れるとコースと同じ EX 倍になるよう少しずつ強める (近くまで EX 倍にすると切り通しが深い谷に見えるため)。
 // コースから W/2+G m 以内は、路面の帯のいちばん低いところより少し下に沈める (バンクを 4 倍にしているので、
 // カーブの内側の縁石は路面の中心より 2〜3 m 低い。中心を基準にすると縁石が地面に埋まる)
 const D=TERRAIN,nx=D.nx,nz=D.nz,R0=W/2+D.g,pos=[],uv=[],idx=[];
 for(let a=0;a<=nx;a++)for(let b=0;b<=nz;b++){const k=a*(nz+1)+b,x=D.x0+a*D.g,z=D.z0+b*D.g;const i=D.near[k],d=D.dist[k],t=Math.min(1,Math.max(0,(d-R0)/(200-R0))),f=1+(EX-1)*t*t*(3-2*t);let y=H(i)+(D.h[k]/10-T.y[i])*f;if(d<=R0)y=Math.min(y,lowY(i)-0.6);pos.push(x,y,z);uv.push(...photoUV(x,z))}
 for(let a=0;a<nx;a++)for(let b=0;b<nz;b++){const p=a*(nz+1)+b,q=p+nz+1;idx.push(p,p+1,q,p+1,q+1,q)}
 const gt=new THREE.BufferGeometry();gt.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));gt.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));gt.setIndex(idx);
 gt.setAttribute('dst',new THREE.Float32BufferAttribute(D.dist.slice(),1));
 grp.add(new THREE.Mesh(gt,mat()));
 // 地面の高さ (この格子を双一次補間)。建物の足元に使う
 const terrainAt=(x,z)=>{const fa=Math.min(nx-1e-6,Math.max(0,(x-D.x0)/D.g)),fb=Math.min(nz-1e-6,Math.max(0,(z-D.z0)/D.g)),a=Math.floor(fa),b=Math.floor(fb),u=fa-a,v=fb-b,
  Y=(a2,b2)=>pos[(a2*(nz+1)+b2)*3+1];return(Y(a,b)*(1-u)+Y(a+1,b)*u)*(1-v)+(Y(a,b+1)*(1-u)+Y(a+1,b+1)*u)*v};
 grp.add(makeBuildings(terrainAt));
 grp.add(makeStands(terrainAt));
 // 路面と両側: コース沿いの高解像度写真 (STRIP) を、中心線から ±half m の帯に貼る
 if(!stripTex){stripTex=new THREE.TextureLoader().load(STRIP.src);stripTex.anisotropy=ren.capabilities.getMaxAnisotropy()}
 const S=STRIP,OS=[-S.half,-12,-CW_EDGE,-W/2,-4,-2,0,2,4,W/2,CW_EDGE,12,S.half],rp=[],ru=[],rd=[],ap=[],au=[];
 const uvAt=(s,c,o)=>[(c*S.cw+(o+S.half)/S.step+.5)/S.aw,1-((s/S.step-c*S.stride)+.5)/S.ah];
 for(let i=0;i<N;i++){const j=(i+1)%N,s0=i*DS,s1=s0+DS,c=Math.floor(s0/S.step/S.stride);
  for(let q=0;q+1<OS.length;q++){const o0=OS[q],o1=OS[q+1],a=corr(i,o0),b=corr(i,o1),cc=corr(j,o0),d=corr(j,o1);
   const ua=uvAt(s0,c,o0),ub=uvAt(s0,c,o1),uc=uvAt(s1,c,o0),ud=uvAt(s1,c,o1);
   // 路面 (|o|<=W/2) はアスファルトの模様、その外側だけ写真 (写真の道は OSM の中心線と数 m ずれる所があるため)
   const road=Math.abs(o0)<=W/2&&Math.abs(o1)<=W/2,TP=ASPH_M,qa=[o0/TP,s0/TP],qb=[o1/TP,s0/TP],qc=[o0/TP,s1/TP],qd=[o1/TP,s1/TP];
   for(const[v,u,w]of[[a,ua,qa],[b,ub,qb],[cc,uc,qc],[b,ub,qb],[d,ud,qd],[cc,uc,qc]]){if(road){ap.push(v.x,v.y,v.z);au.push(w[0],w[1])}else{rp.push(v.x,v.y,v.z);ru.push(u[0],u[1]);rd.push(Math.abs(v===a||v===cc?o0:o1))}}}}
 const gr=new THREE.BufferGeometry();gr.setAttribute('position',new THREE.Float32BufferAttribute(rp,3));gr.setAttribute('uv',new THREE.Float32BufferAttribute(ru,2));
 gr.setAttribute('dst',new THREE.Float32BufferAttribute(rd,1));
 const rm=new THREE.Mesh(gr,withLand(new THREE.MeshBasicMaterial({map:stripTex,color:0xc4ab9c,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})));grp.add(rm);
 if(!asphTex)asphTex=makeAsphalt();
 const ga=new THREE.BufferGeometry();ga.setAttribute('position',new THREE.Float32BufferAttribute(ap,3));ga.setAttribute('uv',new THREE.Float32BufferAttribute(au,2));
 grp.add(new THREE.Mesh(ga,new THREE.MeshBasicMaterial({map:asphTex,color:0xe0cfc6,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})));
 grp.add(makeSky());
 photoObj=grp;world.add(grp);setSurf(surf)}
function setSurf(v){surf=v;if(photoObj)photoObj.visible=v=='photo';if(terObj)terObj.visible=v!='photo';if(roadMs)roadMs.visible=v!='photo';
 if(decoObj)decoObj.visible=v!='photo';scene.fog.color.set(v=='photo'?DUSK_FOG:0x04060b);scene.fog.density=fogD(view)}
"""

REPL = [
    # x.com などで URL を貼ったときのカード: 実データ版の画像 (og.png) とタイトル・説明文
    ('content="Suzuka Wireframe Onboard"', 'content="Suzuka Wireframe Onboard (real data)"'),
    ("content=\"Suzuka Circuit rebuilt as a thin-line wireframe, lapped from the driver's seat. Includes a one-button rhythm-game play mode (hold = throttle, release = brake).\"",
     "content=\"Suzuka Circuit on real data: the OpenStreetMap centerline, GSI elevation and aerial photos, and real building and grandstand outlines. Lap it from the driver's seat or play the one-button rhythm mode (hold = throttle, release = brake).\""),
    ('https://okuyamashin.github.io/game002/suzuka-wire/og.png', 'https://okuyamashin.github.io/game002/suzuka-real/og.png'),
    # チェイス / 空撮の車の箱 (赤い線) は出さない (車のモデルを作っていないため)
    ('carObj=segs(c,0xff3340);scene.add(carObj)}', 'carObj=segs(c,0xff3340)}'),
    (' if(carObj.visible){carObj.position.copy(A.p)', ' introCam(A);\n if(carObj.visible){carObj.position.copy(A.p)'),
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
    # ラップタイマー: Saira Condensed は数字の幅がそろっておらず (tabular-nums も効かない)、右寄せの表示が毎フレーム左右に揺れる。
    # 1 文字ずつ同じ幅の枠に入れて固定長にする (数字 0.52em、「:」と「.」は 0.24em)
    ('#lap .s{font-size:14px;', '#lap .t span{display:inline-block;width:.52em;text-align:center}#lap .t span.p{width:.24em}#lap .s{font-size:14px;'),
    ("$('lt').textContent=fmt(lapT);", "setLT(fmt(lapT));"),
    ('function fmt(t){', "function setLT(str){const el=$('lt');if(el.childElementCount!=str.length||el.dataset.n!=str.length){el.textContent='';for(const ch of str){const sp=document.createElement('span');el.appendChild(sp)}el.dataset.n=str.length}\n for(let k=0;k<str.length;k++){const sp=el.children[k],ch=str[k];if(sp.textContent!=ch){sp.textContent=ch;sp.className=/[0-9]/.test(ch)?'':'p'}}}\nfunction fmt(t){"),
    # 飾り (観覧車とスタンド) は Photo のときは出さない。Photo では OSM の位置に本物の観覧車を建てる
    ("world.add(segs(deco,0xa06ad8,.8));", "decoObj=segs(deco,0xa06ad8,.8);decoObj.visible=surf!='photo';world.add(decoObj);"),
    # 霧の濃さは Ground の切り替え (写真のときは薄く) も考えて決める
    ("scene.fog.density=v=='top'?.00018:(v=='chase'?.0009:.0011)}", 'scene.fog.density=fogD(v)}'),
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
     'Elevation and banking are shown exaggerated 4×. Aerial photo: GSI seamless photo (Geospatial Information Authority of Japan). Building outlines are from OpenStreetMap; their heights are estimates from type, name and size.'),
]
# Video モードのキューシート: Var.3 用 (cues_var3.txt) を初めから入れる。保存先も近似モデルのページと分ける
import re as _re
_cues = (here / 'cues_var3.txt').read_text(encoding='utf-8').rstrip('\n').replace('`', "'")
_m = _re.search(r'const DEFAULT_CUES=`[^`]*`;', tpl)
assert _m, 'DEFAULT_CUES not found'
tpl = tpl[:_m.start()] + 'const DEFAULT_CUES=`' + _cues + '`;' + tpl[_m.end():]
# 初期値を変えたら保存名も変える (前の初期値がブラウザに残っていると、そちらが読まれるため)
REPL.append(("'suzuka-cues4'", "'suzuka-real-cues-var3-2'"))
for a, b in REPL:
    n = tpl.count(a)
    assert n >= 1, 'not found in tpl.html: ' + a[:60]
    tpl = tpl.replace(a, b)
(here / 'index.html').write_text(tpl.replace('__TRACK__', data), encoding='utf-8')
print('index.html written')
