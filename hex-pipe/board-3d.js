'use strict';
// Rendering only. The simulation always measures range, time and path length in 2D.
function createBoard3D(canvas,input){
  const T=THREE,V=(...p)=>new T.Vector3(...p),Y=V(0,1,0),Z=V(0,0,1);
  const rot=(axis,a)=>new T.Quaternion().setFromAxisAngle(axis,a);
  const align=(axis,dir)=>new T.Quaternion().setFromUnitVectors(axis,dir.clone().normalize());
  const lerp=(a,b,t)=>a.clone().lerp(b,t),delta=(a,b)=>b.clone().sub(a);
  const offset=(p,x,y,z)=>p.clone().add(V(x,y,z));
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  renderer.autoClear=false;
  const camera=new T.PerspectiveCamera(26,1,5,4000);
  const scene=new T.Scene(),traffic=new T.Scene();
  for(const space of [scene,traffic]){
    space.add(new T.HemisphereLight(0xd6eeff,0x3a3880,1.15));
    for(const [color,power,pos] of [[0xfffaff,3,[-4,8,3]],[0x41caff,2.7,[1,3,-5]],[0x9982ff,1.2,[5,-1,1]]]){
      const light=new T.DirectionalLight(color,power);
      light.position.set(...pos);space.add(light);
    }
  }

  // Each waypoint has its own elevation. The same segment fraction drives both views.
  const nodes=path.map(([x,y],i)=>V((x-380)*1.14,[48,-60,68,-33,49,-62,32][i],(y-200)*.92));
  nodes[0].z=142;nodes[6].z=142;
  const pads=new Map(slots.map(s=>{
    const i=s.code.charCodeAt(0)-65,[x,y]=centers[i];
    return [s,offset(nodes[i+1],(s.x-x)*1.13,0,(s.y-y)*1.37)];
  }));
  const route=segments.map((s,i)=>({a:nodes[i],b:nodes[i+1],axis:delta(nodes[i],nodes[i+1]).normalize(),s}));
  function onPath(d){
    const {a,b,s}=route.find(({s})=>d<=s.start+s.len)||route.at(-1);
    return lerp(a,b,clamp((d-s.start)/s.len,0,1));
  }
  function mapPoint(x,y){
    let best=Infinity,result;
    for(const {a,b,s} of route){
      const t=clamp(((x-s.x)*s.dx+(y-s.y)*s.dy)/s.len,0,1);
      const error=(x-s.x-s.dx*t*s.len)**2+(y-s.y-s.dy*t*s.len)**2;
      if(error<best){best=error;result=lerp(a,b,t)}
    }
    return result;
  }
  const atSlot=(x,y)=>pads.get(slots.find(s=>s.x===x&&s.y===y));

  // A flattened hexagonal bipyramid. Its six waist edges face the same six
  // directions as the 2D hexagon: two for the pipe, four for the pads.
  function bipyramid(height){
    const top=V(0,height,0),bottom=V(0,-height,0),points=[];
    const waist=Array.from({length:6},(_,i)=>{
      const a=(i+.5)*TAU/6;
      return V(Math.cos(a),0,Math.sin(a));
    });
    for(let i=0;i<6;i++){
      const a=waist[i],b=waist[(i+1)%6];
      points.push(top,b,a,bottom,a,b);
    }
    const geometry=new T.BufferGeometry().setFromPoints(points);
    geometry.computeVertexNormals();
    return geometry;
  }
  // Flat-shaded copies, so each facet catches the light as one sharp plane.
  function facets(geometry){
    const flat=geometry.toNonIndexed();
    flat.computeVertexNormals();
    return flat;
  }
  // Small, repeated mechanical parts share buffers and draw calls.
  const shape={
    box:new T.BoxGeometry(),ball:new T.IcosahedronGeometry(1,1),
    cut:new T.OctahedronGeometry(),hull:new T.DodecahedronGeometry(),
    pipe:facets(new T.CylinderGeometry(1,1,1,6,1,true)),hexdrum:facets(new T.CylinderGeometry(1,1,1,6)),
    drum:new T.CylinderGeometry(1,1,1,16),bolt:new T.CylinderGeometry(1,1,1,6),
    nose:new T.CylinderGeometry(.035,1,1,10),ring:new T.TorusGeometry(1,.045,4,6),
    rim:new T.TorusGeometry(1,.12,4,6),gem:bipyramid(.62)
  };
  const metal=new T.MeshPhongMaterial({shininess:70,specular:0x8fb4e6,flatShading:true});
  const light=new T.MeshBasicMaterial();
  // Grazing angles reflect more light, leaving the centre of the tube clear.
  const glass=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec3 n,v;
      void main(){
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        n=normalize(normalMatrix*mat3(instanceMatrix)*normal);
        v=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 n,v;
      void main(){
        vec3 N=normalize(n);
        float f=pow(1.-abs(dot(N,normalize(v))),1.7);
        float band=pow(max(0.,dot(N,normalize(vec3(-.4,.9,.55)))),12.);
        float stripe=pow(max(0.,1.-abs(dot(N,normalize(v))-.55)),48.);
        gl_FragColor=vec4(mix(vec3(.12,.52,.91),vec3(.86,1.,1.),f+.5*band+.4*stripe),
          .12+.78*f+.38*band+.32*stripe);
      }`
  });
  const crystal=new T.MeshPhongMaterial({transparent:true,opacity:.6,depthWrite:false,flatShading:true,shininess:40,specular:0x2f5a8c});
  const pools=new Map(),matrix=new T.Matrix4(),paint=new T.Color(),identity=new T.Quaternion();
  let layer=scene,building=true;
  function part(k,c,p,scale,q=identity,mat=metal){
    const key=(building?'fixed':layer.id)+':'+k+mat.id;
    let mesh=pools.get(key);
    if(!mesh||mesh.count===mesh.instanceMatrix.count){
      const next=new T.InstancedMesh(shape[k],mat,mesh?mesh.count*2:64);
      next.count=mesh?.count||0;
      next.frustumCulled=false;
      if(mesh){
        next.instanceMatrix.array.set(mesh.instanceMatrix.array);
        next.setColorAt(0,paint);
        next.instanceColor.array.set(mesh.instanceColor.array);
        layer.remove(mesh);mesh.dispose();
      }
      if(!building)next.instanceMatrix.setUsage(T.DynamicDrawUsage);
      next.userData.fixed=building;
      layer.add(next);pools.set(key,next);mesh=next;
    }
    mesh.setMatrixAt(mesh.count,matrix.compose(p,q,scale));
    mesh.setColorAt(mesh.count++,paint.set(c));
  }
  function rod(a,b,r,c,mat=metal,k='drum'){
    const d=delta(a,b);
    if(d.lengthSq()>.0001)part(k,c,lerp(a,b,.5),V(r,d.length(),r),align(Y,d),mat);
  }
  function ring(p,n,r,c,thick=false,mat=light){
    part(thick?'rim':'ring',c,p,V(r,r,r),align(Z,n),mat);
  }
  function drum(p,r,h,c,mat=metal){
    part('hexdrum',c,p,V(r,h,r),identity,mat);
  }
  const dark=0x12203e,steel=0x6489b4,ice=0x99ecff,gold=0xffbe53;
  const edgeData=new T.EdgesGeometry(shape.gem,1).getAttribute('position');
  function station(p,i){
    const q=identity;
    const accent=[0x59caff,0x45f6ec,0x64acff,0x939aff,0x40dcff][i];
    part('gem',[0x14559a,0x087f97,0x244aaa,0x4539a7,0x0e658f][i],p,V(61,61,61),q,crystal);
    part('gem',0x102f65,p,V(44,44,44),q);
    const vertex=j=>V().fromBufferAttribute(edgeData,j).multiplyScalar(61).applyQuaternion(q).add(p);
    const corners=new Map();
    for(let j=0;j<edgeData.count;j+=2){
      const a=vertex(j),b=vertex(j+1);
      corners.set(a.toArray().join(),a);corners.set(b.toArray().join(),b);
      rod(a,b,1.3,0x0d1c38,metal,'bolt');
      rod(lerp(a,b,.06),lerp(a,b,.94),1.05,accent,light,'bolt');
    }
    for(const v of corners.values()){
      part('cut',steel,v,V(2.8,2.8,2.8),q);
      part('cut',0xeaffff,lerp(p,v,1.035),V(1.3,1.3,1.3),q,light);
    }
  }
  nodes.slice(1,-1).forEach(station);
  for(const [s,p] of pads){
    const hub=nodes[s.code.charCodeAt(0)-64];
    const a=lerp(hub,p,.52),b=offset(p,0,-6,0);
    rod(a,b,5.6,dark,metal,'bolt');
    rod(offset(a,0,4,0),offset(b,0,4,0),1.15,0x58aaf4,light);
    drum(b,17,9,0x253b61);
    drum(offset(p,0,-3,0),18,4,steel);
    drum(p,16,3,dark);
    ring(offset(p,0,1,0),Y,15,0x7babdf);
    ring(offset(p,0,-8,0),Y,16.5,0x5399e9);
  }
  for(const [i,{a,b,axis}] of route.entries()){
    const p=a.clone().addScaledVector(axis,i?50:20),q=b.clone().addScaledVector(axis,i===5?-20:-50);
    rod(p,q,15.5,0xffffff,glass,'pipe');
    const length=p.distanceTo(q);
    // Collars, bands and edge lines all share the hexagonal pipe's facets.
    const turn=align(Y,axis),flat=turn.clone().multiply(rot(Y,TAU/12)).multiply(rot(V(1,0,0),-Math.PI/2));
    const band=(at,r,c,thick=false,mat=light)=>part(thick?'rim':'ring',c,at,V(r,r,r),flat,mat);
    const collar=(a,b,r,c)=>part('hexdrum',c,lerp(a,b,.5),V(r,a.distanceTo(b),r),turn);
    for(const [origin,sign] of [[p,1],[q,-1]]){
      const end=d=>origin.clone().addScaledVector(axis,d*sign);
      collar(end(-4),end(10),19,dark);
      collar(end(0),end(6),20,steel);
      for(const d of [0,7,10])band(end(d),d===10?16:19.4,d===7?gold:ice);
    }
    for(const t of [.25,.75])band(lerp(p,q,t),15.7,0x8fd0ff);
    for(let k=0;k<6;k++){
      const corner=V(Math.sin(k*TAU/6),0,Math.cos(k*TAU/6)).applyQuaternion(turn).multiplyScalar(15.5);
      rod(p.clone().add(corner),q.clone().add(corner),.5,k%3?0x6fb8ee:ice,light,'bolt');
    }
    Object.assign(route[i],{p,q,length});
  }
  for(const i of [0,6]){
    const p=nodes[i],c=i?0x27faff:0xff455d;
    ring(p,Y,29,steel,true,metal);ring(p,Y,25,c);
    ring(p,Z,26,c);ring(p,Z,30,dark,true,metal);ring(p,Z,34,c);
    for(let j=0;j<8;j++){
      const angle=j*TAU/8;
      part('box',steel,offset(p,31*Math.cos(angle),31*Math.sin(angle),0),V(7,6,11),rot(Z,angle));
    }
  }
  building=false;

  // A perspective orbit with a fitted home view and cursor-centred zoom.
  let w,h,vertical,yaw=0,pitch=.78,zoom=1,panX=0,panY=0;
  const points=new Map(),touches=new Map();
  let dragged=false;
  function project(p){
    const v=p.clone().project(camera);
    const depth=-p.clone().applyMatrix4(camera.matrixWorldInverse).z;
    return {x:(v.x+1)*w/2,y:(1-v.y)*h/2,scale:camera.projectionMatrix.elements[5]*h/(2*depth),depth};
  }
  function frameCamera(){
    camera.position.setFromSphericalCoords(1550,Math.PI/2-pitch,yaw);
    camera.lookAt(0,0,0);
    if(vertical)camera.rotateZ(Math.PI/2);
    camera.updateMatrixWorld();
    camera.aspect=w/h;camera.zoom=1;camera.clearViewOffset();
    let L=Infinity,R=-Infinity,U=Infinity,B=-Infinity;
    for(const p of [...nodes,...pads.values()]){
      const {x,y,scale}=project(p);
      const margin=(nodes.includes(p)?(p===nodes[0]||p===nodes[6]?41:65):38)*scale;
      L=Math.min(L,x-margin);R=Math.max(R,x+margin);
      U=Math.min(U,y-margin);B=Math.max(B,y+margin);
    }
    const reserve=vertical?38:0;
    camera.zoom=zoom*Math.min((w-12)/(R-L),(h-reserve-10)/(B-U));
    panX=clamp(panX,-w*zoom*.5,w*zoom*.5);panY=clamp(panY,-h*zoom*.5,h*zoom*.5);
    camera.setViewOffset(w,h,((L+R-w)*.5)*camera.zoom-panX,((U+B-h)*.5)*camera.zoom-panY-reserve/2,w,h);
    $('#homeView output').textContent=round(zoom*100)+'%';
    $('#zoomIn').disabled=zoom>=3.5;$('#zoomOut').disabled=zoom<=.65;
  }
  function magnify(factor,x=0,y=0){
    const next=clamp(zoom*factor,.65,3.5);
    panX=x-(x-panX)*next/zoom;panY=y-(y-panY)*next/zoom;
    zoom=next;hover=null;frameCamera();
  }
  function resize(width,height,tall){
    if(w){panX*=width/w;panY*=height/h}
    w=width;h=height;vertical=tall;
    renderer.setPixelRatio(Math.min(2,devicePixelRatio));
    renderer.setSize(w,h,false);
    frameCamera();
  }
  function locate(e){
    const bounds=input.getBoundingClientRect();
    return {x:e.clientX-bounds.left,y:e.clientY-bounds.top};
  }
  function pick(p){
    let closest=null,score=Infinity;
    for(const [s,point] of points){
      const dist=Math.hypot(p.x-point.x,p.y-point.y);
      const r=clamp(point.scale*19,15,68);
      const hit=dist/r;
      if(hit<1&&hit<score){score=hit;closest=s}
    }
    return closest;
  }
  function release(){
    for(const id of touches.keys())if(input.hasPointerCapture(id))input.releasePointerCapture(id);
    touches.clear();hover=null;input.style.cursor='';
  }
  function gesture(){
    const [a,b]=touches.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  input.addEventListener('contextmenu',e=>{if(in3D)e.preventDefault()});
  input.addEventListener('wheel',e=>{
    if(!in3D||modal)return;
    e.preventDefault();
    const p=locate(e);
    magnify(Math.exp(-clamp(e.deltaY*(e.deltaMode?18:1),-150,150)*.0025),p.x-w/2,p.y-h/2);
  },{passive:false});
  input.addEventListener('pointerdown',e=>{
    if(!in3D||modal)return;
    const p=locate(e);
    input.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,{...p,move:e.button!==0||e.shiftKey});
    dragged=touches.size>1||e.button!==0||e.shiftKey;
    hover=null;
  });
  input.addEventListener('pointermove',e=>{
    if(!in3D||modal)return;
    const p=locate(e),prev=touches.get(e.pointerId);
    if(!prev){
      if(!touches.size&&e.pointerType!=='touch'){
        hover=pick(p);input.style.cursor=hover?'pointer':'grab';
      }
      return;
    }
    const dx=p.x-prev.x,dy=p.y-prev.y;
    if(!dragged&&Math.hypot(dx,dy)<5)return;
    dragged=true;input.style.cursor='grabbing';hover=null;
    const multi=touches.size>1,old=multi&&gesture();
    Object.assign(prev,p);
    if(multi){
      const now=gesture();
      magnify(now.d/old.d,old.x-w/2,old.y-h/2);
      panX+=now.x-old.x;panY+=now.y-old.y;
    }else if(prev.move){
      panX+=dx;panY+=dy;
    }else{
      yaw-=dx*.008;pitch=clamp(pitch+dy*.006,-1.38,1.52);
    }
    frameCamera();
  });
  input.addEventListener('pointerup',e=>{
    if(!touches.delete(e.pointerId))return;
    if(!dragged&&in3D&&!modal)place(pick(locate(e)));
    input.style.cursor='grab';
  });
  for(const event of ['lostpointercapture','pointercancel'])
    input.addEventListener(event,e=>{touches.delete(e.pointerId)});
  $('#zoomIn').onclick=()=>magnify(1.25);
  $('#zoomOut').onclick=()=>magnify(.8);
  $('#homeView').onclick=()=>{yaw=panX=panY=0;pitch=.78;zoom=1;frameCamera()};

  // Construct in local actor coordinates, with the nose along +Z.
  function actor(p,q){
    const to=(x,y,z)=>V(x,y,z).applyQuaternion(q).add(p);
    function piece(k,color,x,y,z,X,H,D,mat=metal,tilt=identity){
      part(k,color,to(x,y,z),V(X,H,D),q.clone().multiply(tilt),mat);
    }
    return {to,piece};
  }
  function tower(p,s,t){
    const c=types[t.id].color,l=t.level,trim=l===3?gold:l===2?ice:steel;
    const base=offset(p,0,14,0),target=t.aimPoint?mapPoint(t.aimPoint.x,t.aimPoint.y):nodes[s.code.charCodeAt(0)-64];
    const dir=delta(base,target).normalize();
    const q=align(Z,dir);
    const {to,piece}=actor(base,q);
    drum(offset(p,0,6,0),12,8,0x162747);
    ring(offset(p,0,7,0),Y,12,c);
    part('ball',trim,base,V(10,10,10));
    const recoil=clamp((t.cooldown-types[t.id].delay+.13)/.13,0,1)*3;
    if(t.id===0){
      // Mint rail turrets with independently visible barrel sleeves.
      piece('box',0x116960,0,0,2,18,11,14);
      for(const side of [-1,1]){
        piece('box',trim,side*9,0,0,4,13,16);
        piece('box',c,side*9,1,8,3,8,1,light);
      }
      for(const x of barrels[l]){
        rod(to(x,0,6),to(x,0,24-recoil),2.6,0x152645);
        rod(to(x,0,14),to(x,0,20-recoil),2.88,trim);
        ring(to(x,0,23-recoil),dir,2.8,c,true);
      }
      piece('box',c,0,6,1,9,2,11,light);
    }else if(t.id===1){
      // Heavy launcher, armored side pods and orange warheads.
      piece('box',0x80391e,0,0,1,22,15,16);
      for(let j=0;j<l;j++){
        const x=(j-(l-1)*.5)*9;
        rod(to(x,1,-8),to(x,1,14-recoil),l===1?7:5,0x342847,metal,'bolt');
        rod(to(x,1,6),to(x,1,13-recoil),l===1?7.6:5.4,trim,metal,'bolt');
        rod(to(x,1,13-recoil),to(x,1,21-recoil),4.4,c,light,'nose');
      }
      for(const side of [-1,1]){
        const x=side*(10+l);
        piece('box',0xe76525,x,0,-1,5,17,17);
        for(const y of [-4,0,4])piece('box',gold,x,y,8,4,2,2,light);
      }
    }else{
      // Orbiting focusing vanes surrounding a faceted plasma emitter.
      piece('cut',0xc37dff,0,0,11,7,7,15,light,rot(Z,clock));
      ring(to(0,0,10),dir,9,0xe7bdff);
      for(let j=0;j<l+2;j++){
        const a=TAU*j/(l+2)+clock*.65,x=10*Math.cos(a),y=10*Math.sin(a);
        rod(to(x,y,1),to(x,y,18),3.4,trim,metal,'bolt');
        rod(to(x,y,15),to(x*.65,y*.65,26),3,0x9942ee,metal,'nose');
        part('ball',0xf8bbff,to(x,y,17),V(2,2,2),identity,light);
      }
    }
  }
  function drone(e){
    const pos=onPath(e.d),r=enemyRadius(e);
    const dir=delta(onPath(e.d-1),onPath(e.d+1)).normalize();
    const q=align(Z,dir).multiply(rot(Z,e.d*.012));
    const {to,piece}=actor(pos,q);
    const hull=e.hit>0?0xffffff:e.boss?0xb71745:e.fast?0xff8b18:e.tank?0xb61f51:0xf02c42;
    const lens=e.slow>0?0xa365ff:0xffd369;
    piece(e.tank||e.boss?'hull':'cut',hull,0,0,0,r,r,r*(e.fast?1.85:1.28));
    piece('ball',0x2e1329,0,0,r*.53,r*.68,r*.68,r*.72);
    piece('ball',lens,0,0,r,r*.38,r*.38,r*.38,light);
    const count=e.boss?6:e.tank?4:e.fast?2:3;
    for(let j=0;j<count;j++){
      const a=TAU*j/count,x=Math.cos(a)*r,y=Math.sin(a)*r;
      piece('cut',hull,x,y,-.18*r,r*.45,r*.32,r*1.22,metal,rot(Z,a));
      rod(to(x,y,-.7*r),to(x,y,-1.7*r),r*.22,lens,light,'nose');
    }
    ring(pos,dir,r*.95,e.slow>0?0x9b91ff:0xff5b49);
    if(e.boss)ring(pos,dir,1.54*r,gold,true);
    return pos;
  }

  // 2D coordinates from the simulation, placed on the matching pad or pipe.
  const spot=(x,y)=>atSlot(x,y)||mapPoint(x,y);
  const muzzle=(x,y)=>offset(spot(x,y),0,20,0);
  const enemyColor=e=>e.slow>0?'#bb99ff':e.boss?'#ff58ae':e.tank?'#ff735a':e.fast?'#ffc143':'#ff4965';
  // Flat range of a tower, stretched like the pad layout around its hexagon.
  function rangeRing(g,s,r,color){
    const p=pads.get(s);
    g.beginPath();
    for(let i=0;i<=64;i++){
      const a=i*TAU/64,{x,y}=project(offset(p,Math.cos(a)*r*1.13,0,Math.sin(a)*r*1.37));
      i?g.lineTo(x,y):g.moveTo(x,y);
    }
    g.fillStyle=color+'17';g.fill();
    g.setLineDash([4,4]);stroke(g,color+'bd',1);g.setLineDash([]);
  }
  function brackets(g,q){
    const a=clamp(q.scale*22,14,48),b=a*.6;
    for(const i of [-1,1])for(const j of [-1,1]){
      line(g,cream,q.x+i*a,q.y+j*a,q.x+i*b,q.y+j*a,2);
      line(g,cream,q.x+i*a,q.y+j*a,q.x+i*a,q.y+j*b,2);
    }
  }
  function label(g,s,q){
    const t=s.tower,size=clamp(q.scale*14,11,17);
    g.font='bold '+size+'px Arial, sans-serif';
    g.textAlign='center';g.textBaseline='middle';
    if(t){
      const y=q.y+clamp(q.scale*30,18,52),tw=2*size+6,th=size+4;
      g.beginPath();g.roundRect(q.x-tw/2,y-th/2,tw,th,4);
      g.fillStyle='#07132bdd';g.fill();stroke(g,types[t.id].color,.85);
      g.fillStyle=types[t.id].color;g.fillText(s.code,q.x,y+.8);
    }else{
      g.lineWidth=3;g.strokeStyle='#050b1ccc';g.strokeText(s.code,q.x,q.y+.8);
      g.fillStyle=s===hover?'#95ffdf':'#d1e6ff';g.fillText(s.code,q.x,q.y+.8);
    }
  }
  function shot(g,f,p){
    const from=muzzle(f.x,f.y),to=onPath(f.target.d);
    if(f.kind==='bullet'){
      const at=u=>project(lerp(from,to,u));
      const a=at(Math.max(0,p-.3)),b=at(p),w=clamp(b.scale*3,1.5,6)*(1+.25*(f.level-1));
      if(p<.32){const m=at(0);glow(g,m.x,m.y,clamp(m.scale*14,8,30),'#89ffdfdc')}
      glow(g,b.x,b.y,w*3,'#32ffb5b0');
      line(g,'#00cb97',a.x,a.y,b.x,b.y,w);
      line(g,'#ecfffc',a.x,a.y,b.x,b.y,w*.45);
    }else{
      // Missiles arc upward, so the 3D lift is always away from the board.
      const lift=40+from.distanceTo(to)*.15;
      const at=u=>project(offset(lerp(from,to,u),0,4*lift*u*(1-u),0));
      for(let i=10;i>0;i--){
        const u=p-i*.03;if(u<0)continue;
        const q=at(u);
        disc(g,'rgba(220,229,242,'+(.4*(1-i/11))+')',q.x,q.y,clamp(q.scale*(1.6+i*.3),1,8));
      }
      const q=at(p),k=clamp(q.scale*5,2.5,10)*(1+.17*(f.level-1));
      glow(g,q.x,q.y,k*3,'#ff8533cc');
      disc(g,f.level===maxLevel?'#fff18f':'#ffffff',q.x,q.y,k*.8,'#ff6923',1.2);
    }
  }
  function flash(g,f){
    const p=1-f.life/f.max;
    if(f.kind==='bullet'||f.kind==='missile')return shot(g,f,p);
    g.globalAlpha=1-p;
    if(f.kind==='laser'){
      g.globalAlpha=1-p*p;
      const from=muzzle(f.x,f.y),to=onPath(f.target.d);
      // Extend the beam to the tower's full range, as in the 2D view.
      const near=Math.max(1,Math.hypot(f.target.x-f.x,f.target.y-f.y));
      const reach=clamp(Math.hypot(f.tx-f.x,f.ty-f.y)/near,1,3);
      const a=project(from),b=project(from.clone().addScaledVector(delta(from,to),reach));
      const width=(1-.6*p)*clamp(a.scale*1.2,.6,2.4);
      line(g,'#9e56ff55',a.x,a.y,b.x,b.y,16*width*f.level);
      line(g,'#b153ff99',a.x,a.y,b.x,b.y,7*width);
      line(g,'#dc86ff',a.x,a.y,b.x,b.y,4*width);
      line(g,'#fffaff',a.x,a.y,b.x,b.y,1.6*width);
      for(const q of [a,...f.contacts.map(([x,y])=>project(mapPoint(x,y)))]){
        glow(g,q.x,q.y,15,'#dc79ffde');disc(g,cream,q.x,q.y,2.3*width);
      }
    }else if(f.kind==='boom'){
      const q=project(spot(f.x,f.y)),r=51*Math.sqrt(p)*q.scale*1.2;
      glow(g,q.x,q.y,r+8,'#ff7b1cbb');
      glow(g,q.x,q.y,24*q.scale*(1-p),'#fff59bf0');
      disc(g,'#ff812823',q.x,q.y,Math.max(r,.1),f.color,2.2*(1-p));
    }else if(f.kind==='spark'){
      const q=project(spot(f.x,f.y));
      glow(g,q.x,q.y,(9+3*f.level)*q.scale,f.color+'b0');
    }else if(f.kind==='pop'){
      const q=project(spot(f.x,f.y)),k=clamp(q.scale,.6,2.5);
      for(let i=0;i<11;i++){
        const r=(i%3+2)*(p*8+1)*k,a=i*TAU/11;
        line(g,i%2?f.color:cream,q.x+Math.cos(a)*r,q.y+Math.sin(a)*r,q.x+Math.cos(a)*(r+4*k),q.y+Math.sin(a)*(r+4*k),1.5);
      }
    }else if(f.kind==='cash'){
      const q=project(offset(spot(f.x,f.y),0,20+p*30,0));
      g.font='bold 12px monospace';g.textAlign='center';g.textBaseline='alphabetic';
      g.fillStyle=ink;g.fillText(f.text,q.x,q.y+1);
      g.fillStyle=f.color;g.fillText(f.text,q.x,q.y);
    }
    g.globalAlpha=1;
  }
  // Rebuild the moving parts each frame, render, then paint labels and effects on top.
  function draw(g){
    for(const mesh of pools.values())if(!mesh.userData.fixed)mesh.count=0;
    layer=traffic;
    part('cut',0x8ff4ff,offset(nodes[6],0,6+4*Math.sin(clock*2.7),0),V(12,18,12),rot(Y,clock),light);
    for(const [s,p] of pads){
      if(s.tower)tower(p,s,s.tower);
      else if(s===hover&&!selected&&money>=types[choice].price)tower(p,s,{id:choice,level:1,cooldown:0});
      else if(s===hover)ring(offset(p,0,3,0),Y,13,0x9fffe4);
    }
    // A defeated unit remains visible until its final projectile arrives.
    const shown=new Set(enemies);
    for(const f of effects)if(f.hits)for(const h of f.hits)if(h.lethal)shown.add(h.enemy);
    const bars=[...shown].map(e=>[e,drone(e)]);
    for(const mesh of pools.values())if(!mesh.userData.fixed){
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
    layer=scene;
    // Moving parts first, so the glass pipes and crystals blend over them.
    renderer.clear();
    renderer.render(traffic,camera);
    renderer.render(scene,camera);

    g.clearRect(0,0,w,h);
    points.clear();
    for(const [s,p] of pads)points.set(s,project(p));
    const preview=selected||hover;
    if(preview){
      const t=preview.tower,k=types[t?t.id:choice];
      rangeRing(g,preview,k.range+(t?t.level-1:0)*10,k.color);
    }
    for(const [s,q] of points){
      if(selected===s||hover===s&&s.tower)brackets(g,q);
      label(g,s,q);
    }
    for(const [e,pos] of bars){
      const r=enemyRadius(e),q=project(offset(pos,0,r+(e.boss?16:10),0));
      const half=clamp(q.scale*(r+2),6,44);
      rect(g,ink,q.x-half-1,q.y-2,2*half+2,4);
      rect(g,enemyColor(e),q.x-half,q.y-1,2*half*e.displayHp/e.max,2);
    }
    for(const f of effects)flash(g,f);
  }
  return {draw,resize,release};
}
