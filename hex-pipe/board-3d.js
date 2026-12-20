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
  // Lights follow the theme: a cool sky over the navy board, plain daylight on paper.
  const skies=[],suns=[];
  for(const space of [scene,traffic]){
    const sky=new T.HemisphereLight();space.add(sky);skies.push(sky);
    for(const pos of [[-4,8,3],[1,3,-5],[5,-1,1]]){
      const light=new T.DirectionalLight();
      light.position.set(...pos);space.add(light);suns.push(light);
    }
  }
  function lightUp(){
    const S=theme.scene;
    for(const sky of skies){sky.color.set(S.sky);sky.groundColor.set(S.ground);sky.intensity=S.skyPower}
    suns.forEach((light,i)=>{const [c,power]=S.lamps[i%3];light.color.set(c);light.intensity=power});
  }
  lightUp();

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
  // A film stretched over each face of a frame and blown outward. Each face is
  // its own cushion: it rises steeply from the frame and is nearly flat across
  // the middle, and the cushions meet the frame in sharp creases.
  const PUFF=.17;
  const bulge=(a,b,c)=>PUFF*Math.pow(27*a*b*c,.4);
  function cushions(frame,steps=10){
    const at=frame.getAttribute('position'),points=[],index=[];
    const v=[0,1,2].map(()=>V());
    for(let j=0;j<at.count;j+=3){
      v.forEach((x,k)=>x.fromBufferAttribute(at,j+k));
      const n=delta(v[0],v[1]).cross(delta(v[0],v[2])).normalize(),first=points.length/3,row=[];
      for(let r=0;r<=steps;r++){
        row[r]=points.length/3;
        for(let c=0;c<=steps-r;c++){
          const a=r/steps,b=c/steps,w=1-a-b,p=V().addScaledVector(v[0],w).addScaledVector(v[1],a).addScaledVector(v[2],b);
          p.addScaledVector(n,bulge(Math.max(w,0),a,b));
          points.push(p.x,p.y,p.z);
        }
      }
      for(let r=0;r<steps;r++)for(let c=0;c<steps-r;c++){
        const i=row[r]+c,down=row[r+1]+c;
        index.push(i,down,i+1);
        if(c<steps-r-1)index.push(i+1,down,down+1);
      }
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  }
  // A single hexagonal film blown out into a shallow dome, flat sides at top and
  // bottom, rising along +z. Like the cushions it rises steeply from its frame.
  function dome(rings=12,spokes=72){
    const points=[0,0,PUFF*1.4],index=[];
    const edge=a=>Math.cos(TAU/12)/Math.cos(((a%(TAU/6))+TAU/6)%(TAU/6)-TAU/12);
    for(let r=1;r<=rings;r++)for(let k=0;k<spokes;k++){
      const a=k*TAU/spokes,u=r/rings,R=edge(a)*u;
      points.push(R*Math.cos(a),R*Math.sin(a),PUFF*1.4*Math.pow(Math.max(1-u*u,0),.4));
    }
    const at=(r,k)=>r?1+(r-1)*spokes+(k%spokes):0;
    for(let r=0;r<rings;r++)for(let k=0;k<spokes;k++){
      if(!r){index.push(0,at(1,k),at(1,k+1));continue}
      index.push(at(r,k),at(r+1,k),at(r+1,k+1),at(r,k),at(r+1,k+1),at(r,k+1));
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
    geometry.setIndex(index);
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
    rim:new T.TorusGeometry(1,.12,4,6),hoop:new T.TorusGeometry(1,.16,6,24),hairline:new T.TorusGeometry(1,.04,6,48),
    tube:new T.CylinderGeometry(1,1,1,40,1,true),octagon:facets(new T.CylinderGeometry(1,1,1,8)),gem:bipyramid(.62),
    pod:cushions(bipyramid(.62)),dome:dome()
  };
  const metal=new T.MeshPhongMaterial({shininess:70,specular:0x8fb4e6,flatShading:true});
  const light=new T.MeshBasicMaterial();
  // A dull finish for broad decks, which would otherwise flare white under the sky light.
  const matte=new T.MeshLambertMaterial({flatShading:true});
  // The theme's see-through pattern, drawn once into a small repeating tile:
  // a honeycomb mesh, pen hatching, a steel grating or leaf veins. Only its alpha is used.
  function patternTile(kind){
    const c=document.createElement('canvas'),x=c.getContext('2d');
    let aspect=1;
    if(kind==='honeycomb'){
      const s=32,hh=Math.sqrt(3)*s;
      c.width=3*s;c.height=Math.round(hh);aspect=3*s/hh;
      x.strokeStyle='#fff';x.lineWidth=2.2;
      for(let i=-1;i<=2;i++)for(let j=-1;j<=1;j++){
        const cx=i*1.5*s,cy=j*hh+(i%2?hh/2:0);
        x.beginPath();
        for(let k=0;k<=6;k++)x.lineTo(cx+s*Math.cos(k*TAU/6),cy+s*Math.sin(k*TAU/6));
        x.stroke();
      }
    }else if(kind==='hatch'){
      c.width=c.height=64;
      x.strokeStyle='#fff';x.lineWidth=2.4;
      for(let k=-2;k<=2;k++){x.beginPath();x.moveTo(k*32,0);x.lineTo(k*32+64,64);x.stroke()}
    }else if(kind==='grate'){
      // Square grating: bars on a grid with a rivet at every crossing.
      c.width=c.height=64;
      x.strokeStyle='#fff';x.fillStyle='#fff';x.lineWidth=3;
      x.strokeRect(1.5,1.5,61,61);
      x.globalAlpha=.45;x.lineWidth=1.4;
      x.beginPath();x.moveTo(32,0);x.lineTo(32,64);x.moveTo(0,32);x.lineTo(64,32);x.stroke();
      x.globalAlpha=1;
      for(const [px,py] of [[0,0],[64,0],[0,64],[64,64]]){x.beginPath();x.arc(px,py,5,0,TAU);x.fill()}
    }else{
      c.width=c.height=256;
      let seed=7;const rnd=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
      x.strokeStyle='#fff';x.fillStyle='#ffffff30';
      for(let i=0;i<9;i++){
        const px=rnd()*256,py=rnd()*256,a=rnd()*TAU,L=26+rnd()*22;
        for(const ox of [-256,0,256])for(const oy of [-256,0,256]){
          x.save();x.translate(px+ox,py+oy);x.rotate(a);
          x.beginPath();x.moveTo(-L,0);x.quadraticCurveTo(0,-L*.5,L,0);x.quadraticCurveTo(0,L*.5,-L,0);
          x.fill();x.lineWidth=1.6;x.stroke();
          x.lineWidth=1.2;x.beginPath();x.moveTo(-L,0);x.lineTo(L*.9,0);
          for(let v=-.6;v<=.6;v+=.3){x.moveTo(v*L,0);x.lineTo(v*L+L*.22,-L*.24);x.moveTo(v*L,0);x.lineTo(v*L+L*.22,L*.24)}
          x.stroke();x.restore();
        }
      }
    }
    const texture=new T.CanvasTexture(c);
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.anisotropy=4;
    return {texture,aspect};
  }
  // Shared by the glass and the film. A fragment reads the tile three ways from its
  // world position and blends them by its normal, so no surface needs its own map.
  const pattern={pat:{value:null},tile:{value:new T.Vector2(1,1)},ptint:{value:new T.Vector3()},pstrength:{value:0}};
  function usePattern(P){
    pattern.pat.value?.dispose();
    const {texture,aspect}=patternTile(P.kind);
    pattern.pat.value=texture;
    pattern.tile.value.set(P.size*aspect,P.size);
    pattern.ptint.value.set(...P.tint);pattern.pstrength.value=P.strength;
  }
  const patternVertex=`
      varying vec3 wp,wn;
      void worldOf(vec3 position,vec3 normal){
        wp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        wn=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
      }`;
  const patternFragment=`
      uniform sampler2D pat;
      uniform vec2 tile;
      uniform vec3 ptint;
      uniform float pstrength;
      varying vec3 wp,wn;
      float patternAt(){
        vec3 w=pow(abs(normalize(wn)),vec3(4.));w/=w.x+w.y+w.z;
        return pstrength*(texture2D(pat,wp.zy/tile).a*w.x+texture2D(pat,wp.xz/tile).a*w.y+texture2D(pat,wp.xy/tile).a*w.z);
      }`;
  // Grazing angles reflect more light, leaving the centre of the tube clear.
  const glass=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{base:{value:new T.Vector3()},rim:{value:new T.Vector3()},alpha:{value:1},...pattern},
    vertexShader:patternVertex+`
      varying vec3 n,v;
      void main(){
        worldOf(position,normal);
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        n=normalize(normalMatrix*mat3(instanceMatrix)*normal);
        v=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:patternFragment+`
      uniform vec3 base,rim;
      uniform float alpha;
      varying vec3 n,v;
      void main(){
        float m=patternAt();
        vec3 N=normalize(n);
        float f=pow(1.-abs(dot(N,normalize(v))),1.7);
        float band=pow(max(0.,dot(N,normalize(vec3(-.4,.9,.55)))),12.);
        float stripe=pow(max(0.,1.-abs(dot(N,normalize(v))-.55)),48.);
        float a=.12+.78*f+.38*band+.32*stripe;
        gl_FragColor=vec4(mix(mix(base,rim,clamp(f+.5*band+.4*stripe,0.,1.)),ptint,m),
          alpha*(a+m*(1.-min(a,1.))*.8));
      }`
  });
  const crystal=new T.MeshPhongMaterial({transparent:true,opacity:.3,depthWrite:false,flatShading:true,shininess:40,specular:0x2f5a8c});
  // The blown film: smooth, glossy and clear, brightest where it curves away.
  // Like the pipes' glass it clears in the middle and brightens toward its slopes,
  // so the curve of each cushion reads as a rim of light and a glossy highlight.
  const film=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{rim:{value:new T.Vector3()},gain:{value:1},alpha:{value:1},...pattern},
    vertexShader:patternVertex+`
      varying vec3 n,v,c;
      void main(){
        worldOf(position,normal);
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        n=normalize(normalMatrix*mat3(instanceMatrix)*normal);
        v=-p.xyz;
        c=vec3(1.);
        #ifdef USE_INSTANCING_COLOR
          c=instanceColor;
        #endif
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:patternFragment+`
      uniform vec3 rim;
      uniform float gain,alpha;
      varying vec3 n,v,c;
      void main(){
        vec3 N=normalize(n),E=normalize(v);
        float f=pow(1.-abs(dot(N,E)),2.2);
        float gloss=pow(max(0.,dot(N,normalize(E+normalize(vec3(-.4,.9,.55))))),60.);
        float m=patternAt(),a=.22+.6*f+.5*gloss;
        gl_FragColor=vec4(mix(mix(c*gain,rim,clamp(.75*f+gloss,0.,1.)),ptint,m),alpha*(a+m*(1.-min(a,1.))*.8));
      }`
  });
  // The inner core is see-through too, so units and blasts inside a station stay visible.
  const core=new T.MeshPhongMaterial({transparent:true,opacity:.2,depthWrite:false,flatShading:true,shininess:40,specular:0x2f5a8c});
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
    const q=identity,S=theme.scene.station;
    const accent=S.accent[i];
    part('pod',S.shell[i],p,V(61,61,61),q,film);
    part('gem',S.core,p,V(44,44,44),q,core);
    const vertex=j=>V().fromBufferAttribute(edgeData,j).multiplyScalar(61).applyQuaternion(q).add(p);
    const corners=new Map();
    for(let j=0;j<edgeData.count;j+=2){
      const a=vertex(j),b=vertex(j+1);
      corners.set(a.toArray().join(),a);corners.set(b.toArray().join(),b);
      rod(a,b,1.3,S.frame,metal,'bolt');
      rod(lerp(a,b,.06),lerp(a,b,.94),1.05,accent,light,'bolt');
    }
    for(const v of corners.values()){
      part('cut',S.corner,v,V(2.8,2.8,2.8),q);
      part('cut',S.spark,lerp(p,v,1.035),V(1.3,1.3,1.3),q,light);
    }
  }
  // How far a ray from a station's centre travels before it leaves the station's surface.
  const STATION=61,faces=[];
  {
    const at=shape.gem.getAttribute('position'),v=[0,1,2].map(()=>V());
    for(let j=0;j<at.count;j+=3){
      v.forEach((x,k)=>x.fromBufferAttribute(at,j+k).multiplyScalar(STATION));
      const n=delta(v[0],v[1]).cross(delta(v[0],v[2])).normalize();
      faces.push({n,d:n.dot(v[0]),v:v.map(x=>x.clone())});
    }
  }
  // The face a ray from the centre leaves through: its distance to the blown film
  // and the face's outward normal. The film's rise is read where the ray meets the
  // flat face, and the ray is carried on through it.
  function surface(u){
    let best={d:Infinity,n:Y,f:null};
    for(const f of faces){
      const c=f.n.dot(u);
      if(c>1e-6&&f.d/c<best.d)best={d:f.d/c,n:f.n,f};
    }
    const w=new T.Vector3();
    new T.Triangle(...best.f.v).getBarycoord(u.clone().multiplyScalar(best.d),w);
    best.d+=bulge(...w.toArray().map(x=>Math.max(x,0)))*STATION/best.n.dot(u);
    return best;
  }
  // Pipes: one plain glass cylinder each, with thin rings of light at even steps.
  // At a station the pipe passes through the glass shell and plugs into the inner
  // core; where it crosses the shell, a seam of light lies flat on the face, the
  // ellipse that a cylinder cuts through a slanted plane.
  const PIPE={r:13.5,step:70},CORE=44/STATION,GATE={r:30,depth:12};
  function seam(at,axis,n,r){
    const cos=Math.abs(axis.dot(n)),u=axis.clone().addScaledVector(n,-axis.dot(n)).normalize(),v=n.clone().cross(u);
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,v,n));
    part('hairline',theme.scene.seam,at,V(r/Math.max(cos,.25),r,r*2.6),q,light);
  }
  function pipes(){
    for(const [i,{a,b,axis}] of route.entries()){
      const back=axis.clone().negate(),out=[surface(axis),surface(back)];
      // Tube ends: inside the stations on the core's face, or just short of the portals.
      const p=i?a.clone().addScaledVector(axis,out[0].d*CORE):a.clone().addScaledVector(axis,GATE.depth);
      const q=i===5?b.clone().addScaledVector(axis,-GATE.depth):b.clone().addScaledVector(back,out[1].d*CORE);
      rod(p,q,PIPE.r,0xffffff,glass,'tube');
      if(i)seam(a.clone().addScaledVector(axis,out[0].d),axis,out[0].n,PIPE.r);
      if(i<5)seam(b.clone().addScaledVector(back,out[1].d),axis,out[1].n,PIPE.r);
      // Rings along the stretch between the station shells.
      const from=i?a.clone().addScaledVector(axis,out[0].d):p,to=i<5?b.clone().addScaledVector(back,out[1].d):q;
      const flat=align(Z,axis),count=Math.max(1,Math.round(from.distanceTo(to)/PIPE.step));
      for(let k=1;k<count;k++)part('hairline',theme.scene.band,lerp(from,to,k/count),V(PIPE.r+.4,PIPE.r+.4,PIPE.r),flat,light);
    }
  }
  // Pads: a thin dark hexagonal deck with a hub underneath, reached from its
  // station by a slim glass tube with a lit thread down the middle. The tube
  // leaves the station's core and crosses the film with a seam of light, like the
  // pipes. The deck's rim of light is drawn each frame, as it shows the pad's state.
  const PAD={r:16,tube:3.2};
  const hexFlat=rot(Y,Math.PI/2).multiply(align(Z,Y));
  function decks(){
    const P=theme.scene.pad;
    for(const [s,p] of pads){
      const hub=nodes[s.code.charCodeAt(0)-64],under=offset(p,0,-3.2,0);
      const axis=delta(hub,under).normalize(),out=surface(axis);
      rod(hub.clone().addScaledVector(axis,out.d*CORE),under,PAD.tube,0xffffff,glass,'tube');
      rod(hub.clone().addScaledVector(axis,out.d*CORE),under,.45,P.thread,light,'bolt');
      seam(hub.clone().addScaledVector(axis,out.d),axis,out.n,PAD.tube);
      drum(p,PAD.r,3,P.deck,matte);
      drum(offset(p,0,1.55,0),PAD.r-2.4,.2,P.inner,matte);
      part('ring',P.line,offset(p,0,1.7,0),V(PAD.r-4.5,PAD.r-4.5,PAD.r-4.5),hexFlat,light);
      drum(under,8,3.4,P.hub);
      part('ring',P.hubLine,offset(under,0,-1.75,0),V(8,8,8),hexFlat,light);
    }
  }
  // Gates: a hexagonal frame standing across each end of the pipe, flat side
  // down, with a film blown outward across it. The pipe plugs into a short
  // collar behind the film. The entrance is red and the exit cyan; rings of light
  // run across the film each frame, outward at the entrance and inward at the exit.
  const gates=[0,6].map(i=>{
    const p=nodes[i],out=i?route[5].axis.clone():route[0].axis.clone().negate();
    const up=Y.clone().addScaledVector(out,-out.y).normalize(),side=up.clone().cross(out);
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(side,up,out));
    return {p,out,q,entry:!i,sign:i?-1:1};
  });
  // A gate's colour and film tone come from the theme.
  const gateColor=g=>g.entry?theme.scene.gate.entry:theme.scene.gate.exit;
  function portals(){
    const G=theme.scene.gate;
    for(const gate of gates){
      const {p,out,q}=gate,color=gateColor(gate),tone=gate.entry?G.entryFilm:G.exitFilm;
      const corner=k=>V(Math.cos(k*TAU/6),Math.sin(k*TAU/6),0).multiplyScalar(GATE.r).applyQuaternion(q).add(p);
      for(let k=0;k<6;k++){
        const a=corner(k),b=corner(k+1);
        rod(a,b,2.4,G.frame,metal,'bolt');
        // A lit line along the frame's front face, so the gate's colour shows from afar.
        rod(lerp(a,b,.1).addScaledVector(out,2.2),lerp(a,b,.9).addScaledVector(out,2.2),.9,color,light,'bolt');
        part('cut',G.corner,a,V(4.4,4.4,4.4),q);
        part('cut',G.spark,a.clone().addScaledVector(out,1.2),V(1.8,1.8,1.8),q,light);
      }
      // Feet: two struts from the lower corners, splayed back to steady the frame.
      for(const k of [4,5])rod(corner(k),corner(k).addScaledVector(out,-14).add(V(0,-12,0)),1.4,G.foot);
      part('dome',tone,p,V(GATE.r,GATE.r,GATE.r),q,film);
      // The collar the pipe plugs into, behind the film.
      const back=p.clone().addScaledVector(out,-GATE.depth/2);
      part('hexdrum',G.collar,back,V(GATE.r*.62,GATE.depth,GATE.r*.62),align(Y,out),matte);
      part('hairline',color,p.clone().addScaledVector(out,-GATE.depth),V(PIPE.r+.6,PIPE.r+.6,PIPE.r*1.4),align(Z,out),light);
    }
  }
  /* ---------- The sky: a full-sphere panorama for each theme ---------- */
  // Drawn into an equirectangular canvas: x is longitude all the way round, y is
  // latitude from straight up (top) to straight down (bottom). Turning the camera
  // shows every part of it. Points scattered evenly over the sphere use
  // y=acos(1-2r), so stars do not bunch up at the poles.
  // The board camera sees only a narrow cone, which would blow the panorama up and
  // blur it. The sky gets its own wide camera turned the same way: at infinity,
  // only the direction matters.
  const SKY_W=4096,SKY_H=2048,skyScene=new T.Scene(),skyCamera=new T.PerspectiveCamera(70,1,.1,10);
  function skyPainter(id){
    const c=document.createElement('canvas');c.width=SKY_W;c.height=SKY_H;
    // Paint in a 2048×1024 frame, scaled up to the canvas for sharper detail.
    const g=c.getContext('2d'),rng=random(311),W=2048,H=1024;
    g.scale(SKY_W/W,SKY_H/H);
    const anywhere=()=>[rng()*W,Math.acos(1-2*rng())/Math.PI*H];
    // Things near the left or right edge are drawn twice, so the seam closes.
    const wrap=(x,r,fn)=>{fn(x);if(x<r)fn(x+W);if(x>W-r)fn(x-W)};
    const latY=lat=>(.5-lat/Math.PI)*H;
    if(id==='mono'){
      rect(g,'#f7f7f4',0,0,W,H);
      for(let i=0;i<=24;i++)line(g,i%6?'#00000012':'#00000022',i*W/24,0,i*W/24,H,1);
      for(let i=1;i<12;i++)line(g,i===6?'#00000030':'#00000012',0,i*H/12,W,i*H/12,i===6?1.4:1);
      for(let i=0;i<900;i++){
        const [x,y]=anywhere(),s=rng()**5,a=1.5+s*3.5;
        g.globalAlpha=.3+rng()*.45;
        wrap(x,6,x=>{if(s>.6){line(g,'#222',x,y-a,x,y+a,.8);line(g,'#222',x-a,y,x+a,y,.8)}else disc(g,'#555',x,y,.7)});
      }
      g.globalAlpha=1;
      const px=W*.3,py=H*.32,r=70;
      disc(g,'#ffffff',px,py,r,'#1b1b1b',1.4);
      g.save();g.beginPath();g.arc(px,py,r,0,TAU);g.clip();
      for(let i=-6;i<=6;i++){g.beginPath();g.ellipse(px,py+i/7*r,r*1.1,r*.14,-.3,0,Math.PI);g.strokeStyle='#00000030';g.lineWidth=.8;g.stroke()}
      g.restore();
    }else if(id==='forest'){
      // Canopy overhead with gaps of light, trunks round the horizon, and the floor below.
      rect(g,grad(g,0,H,'#2a5a26','#1d4220','#0f2614','#163a20','#0c2014'),0,0,W,H);
      for(let i=0;i<40;i++){const [x,y]=[rng()*W,rng()*H*.4];wrap(x,120,x=>glow(g,x,y,40+rng()*80,'#fff3b03a'))}
      for(let i=0;i<70;i++){const x=rng()*W,y=rng()*H*.42;wrap(x,120,x=>canopy(g,x,y,40+rng()*50,rng))}
      for(let i=0;i<46;i++){
        const x=rng()*W,wd=8+rng()*26,top=H*(.25+rng()*.12),bottom=H*(.62+rng()*.08);
        wrap(x,40,x=>{
          rect(g,grad(g,top,bottom-top,'#1a120a00','#2a1c10','#3a2818','#1a120a00'),x-wd/2,top,wd,bottom-top);
          line(g,'#ffffff10',x-wd*.25,top,x-wd*.25,bottom,1);
        });
      }
      for(let i=0;i<60;i++){const x=rng()*W,y=H*(.58+rng()*.42);wrap(x,100,x=>glow(g,x,y,30+rng()*70,i%3?'#2f6a2a30':'#ffe9a018'))}
      const fallen=['#3f7a2e','#5d9a36','#8a9a2e','#a86a28','#2e5a26','#c08a2e'];
      for(let i=0;i<1800;i++){
        const x=rng()*W,y=H*(.55+rng()*.45);
        g.globalAlpha=.35+rng()*.45;
        wrap(x,10,x=>leaf(g,x,y,3+rng()*6,rng()*TAU,fallen[Math.floor(rng()*fallen.length)]));
      }
      g.globalAlpha=1;
      for(let i=0;i<160;i++){const x=rng()*W,y=H*(.3+rng()*.4);wrap(x,10,x=>{glow(g,x,y,7,'#f6ff9a50');disc(g,'#fbffd0',x,y,1.2)})}
    }else if(id==='mech'){
      // A hangar: girders and lamps overhead, panelled walls with pipes and a hazard
      // band round the horizon, and deck plates underfoot.
      rect(g,grad(g,0,H,'#0f1114','#1b1e23','#2a2e35','#23272e','#15171b'),0,0,W,H);
      for(let i=0;i<=32;i++)line(g,'#00000066',i*W/32,0,i*W/32,H*.3,3);
      for(let j=1;j<5;j++)line(g,'#ffffff0c',0,j*H*.06,W,j*H*.06,2);
      for(let i=0;i<16;i++){const x=(i+.5)*W/16,y=H*.14;glow(g,x,y,60,'#ffb02030');disc(g,'#ffe08a',x,y,5)}
      for(let i=0;i<=48;i++){line(g,'#0b0c0e',i*W/48,H*.3,i*W/48,H*.62,2);line(g,'#ffffff10',i*W/48+2,H*.3,i*W/48+2,H*.62,1)}
      for(const [y,wd,c] of [[.36,10,'#5d646e'],[.4,6,'#7c858f'],[.52,14,'#4a515b']]){
        line(g,'#0b0c0e',0,H*y,W,H*y,wd+3);line(g,c,0,H*y,W,H*y,wd);line(g,'#ffffff22',0,H*y-wd*.25,W,H*y-wd*.25,1.2);
      }
      g.save();g.beginPath();g.rect(0,H*.6,W,18);g.clip();rect(g,'#16191e',0,H*.6,W,18);
      for(let x=-30;x<W+30;x+=34)poly(g,'#e0a812',[[x,H*.6+18],[x+17,H*.6],[x+34,H*.6],[x+17,H*.6+18]]);
      g.restore();
      for(let i=0;i<8;i++){const x=(i+.25)*W/8,y=H*.46;wrap(x,90,x=>gear(g,x,y,30+(i%3)*14,12,i,grad(g,y-40,80,'#6b7380','#2f343b'),'#aab2bd'))}
      for(let i=0;i<12;i++){const x=(i+.6)*W/12,y=H*.33;glow(g,x,y,20,i%2?'#ff3b3055':'#3cff7a55');disc(g,i%2?'#ff6a5a':'#7aff9a',x,y,3)}
      for(let i=0;i<=40;i++)line(g,'#0b0c0e',i*W/40,H*.63,i*W/40,H,2);
      for(let v=.66;v<1;v+=.045)line(g,'#0b0c0e',0,H*v,W,H*v,2);
      for(let i=0;i<500;i++){const x=rng()*W,y=H*(.64+rng()*.36);line(g,'#ffffff0c',x,y,x+6,y-3,1.4)}
      for(let i=0;i<14;i++){const x=rng()*W,y=H*(.66+rng()*.3);wrap(x,90,x=>glow(g,x,y,60+rng()*60,'#ffb02018'))}
    }else{
      // Deep space: a navy sky with a band of stardust, nebulae and a ringed planet.
      rect(g,grad(g,0,H,'#0e1937','#0a1228','#080e22','#060c20'),0,0,W,H);
      for(let i=0;i<14;i++){const [x,y]=anywhere();wrap(x,260,x=>glow(g,x,y,120+rng()*160,['#5345bf26','#3464d326','#b04ac41a'][i%3]))}
      for(let u=0;u<W;u+=6){
        const lat=Math.atan(Math.tan(.55)*Math.sin(u/W*TAU)),y=latY(lat);
        if(rng()<.5)glow(g,u,y+(rng()-.5)*60,30+rng()*70,rng()<.5?'#5345bf1c':'#3464d31c');
        for(let k=0;k<3;k++)disc(g,'#c8dcff',u+rng()*6,y+(rng()+rng()-1)*70,.5+rng()*.7);
      }
      for(let i=0;i<5200;i++){
        const [x,y]=anywhere(),s=rng()**6;
        g.globalAlpha=rng()*.7+.25;
        wrap(x,14,x=>{
          if(s>.85){glow(g,x,y,11,'#77acff80');line(g,'#b0ccff',x,y-6,x,y+6,.7);line(g,'#b0ccff',x-4,y,x+4,y,.7)}
          disc(g,s>.7?'#effaff':'#a0c2ff',x,y,.45+s*1.2);
        });
      }
      g.globalAlpha=1;
      const px=W*.3,py=H*.3,r=80;
      glow(g,px,py,r*1.8,'#4283ff70');
      const orb=g.createRadialGradient(px-.27*r,py+.42*r,.12*r,px-.27*r,py+.42*r,r*1.51);
      for(const [t,c] of [[0,'#080e22'],[.62,'#101938'],[.84,'#172f6c'],[.95,'#3864bb'],[.99,'#78caff'],[1,'#d1ffff']])orb.addColorStop(t,c);
      disc(g,orb,px,py,r);
      g.save();g.translate(px,py);g.rotate(-.34);g.scale(1,.24);
      g.beginPath();g.arc(0,0,r*1.7,0,TAU);g.strokeStyle='#9cc4ff66';g.lineWidth=5;g.stroke();
      g.restore();
    }
    const texture=new T.CanvasTexture(c);
    texture.mapping=T.EquirectangularReflectionMapping;
    texture.colorSpace=T.SRGBColorSpace;
    return texture;
  }
  function useSky(){
    skyScene.background?.dispose();
    skyScene.background=skyPainter(theme.id);
  }
  // The fixed board: stations, pipes, pads and gates, in the theme's colours.
  function buildStatic(){
    const S=theme.scene;
    glass.uniforms.base.value.set(...S.glass.base);glass.uniforms.rim.value.set(...S.glass.rim);glass.uniforms.alpha.value=S.glass.alpha;
    film.uniforms.rim.value.set(...S.film.rim);film.uniforms.gain.value=S.film.gain;film.uniforms.alpha.value=S.film.alpha;
    core.opacity=S.station.coreOpacity;
    usePattern(S.pattern);useSky();
    building=true;layer=scene;
    nodes.slice(1,-1).forEach(station);
    pipes();decks();portals();
    building=false;
  }
  buildStatic();
  // A new theme: drop the fixed board and build it again in the new colours.
  function retheme(){
    for(const [key,mesh] of pools)if(mesh.userData.fixed){scene.remove(mesh);mesh.dispose();pools.delete(key)}
    lightUp();buildStatic();
  }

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
    // The tour places the camera itself; only the aspect follows the canvas.
    if(tour){camera.aspect=w/h;camera.updateProjectionMatrix();return}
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
    stopTour();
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
    stopTour();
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
    dragged=true;input.style.cursor='grabbing';hover=null;stopTour();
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
  $('#zoomIn').onclick=()=>{stopTour();magnify(1.25)};
  $('#zoomOut').onclick=()=>{stopTour();magnify(.8)};
  $('#homeView').onclick=()=>{stopTour();yaw=panX=panY=0;pitch=.78;zoom=1;frameCamera()};
  $('#tourView').onclick=()=>tour?stopTour():startTour();

  /* ---------- Camera tour ---------- */
  // Visit the towers in turn. At each, look over its shoulder at its target for a
  // while, then pull up and away in an arc and swing down onto the next one.
  const TOUR={fly:2.6,hold:4.5,fov:46,back:115,up:72,side:28};
  const easeInOut=t=>t<.5?4*t*t*t:1-(-2*t+2)**3/2;
  let tour=null;
  // A tower counts as busy if it fired in the last 1.5 s. The game stops counting
  // down cooldowns between waves, so the time of the last shot is used instead.
  const busy=t=>clock-(t.shotAt??-99)<1.5;
  // Behind, above and to one side of the tower (over its shoulder), facing what it
  // shoots at, or its own hexagon when idle.
  function towerShot(slot,side=tour.side){
    const t=slot.tower,base=offset(pads.get(slot),0,16,0);
    const aim=t.aimPoint&&busy(t)?mapPoint(t.aimPoint.x,t.aimPoint.y):nodes[slot.code.charCodeAt(0)-64];
    const flat=delta(base,aim);flat.y=0;
    if(flat.lengthSq()<1)flat.set(1,0,0);
    flat.normalize();
    const across=V(-flat.z,0,flat.x);
    return {pos:base.clone().addScaledVector(flat,-TOUR.back).addScaledVector(across,TOUR.side*side).add(V(0,TOUR.up,0)),look:lerp(base,aim,.85)};
  }
  // Take the shoulder with more room, away from other towers and the stations.
  function clearSide(slot){
    const others=[...slots.filter(s=>s.tower&&s!==slot).map(s=>pads.get(s)),...nodes.slice(1,-1)];
    const room=side=>{
      const {pos}=towerShot(slot,side);
      return Math.min(...others.map(p=>Math.hypot(p.x-pos.x,p.z-pos.z)));
    };
    return room(1)>=room(-1)?1:-1;
  }
  // With no towers, circle slowly over the board.
  function overview(){
    return {pos:V(Math.cos(tour.angle)*820,460,Math.sin(tour.angle)*820),look:V(0,-10,0)};
  }
  const liveShot=()=>tour.slot?.tower?towerShot(tour.slot):overview();
  // Towers that fired in the last second come first; the rest only when all are idle.
  function nextTower(){
    const all=slots.filter(s=>s.tower);
    if(!all.length)return null;
    const firing=all.filter(s=>busy(s.tower)),pool=firing.length?firing:all;
    return pool[(pool.indexOf(tour.slot)+1)%pool.length];
  }
  function flyTo(slot){
    Object.assign(tour,{phase:'fly',t:0,slot,A:camera.position.clone(),LA:tour.look.clone(),fovA:camera.fov});
    tour.side=slot?clearSide(slot):1;
    const shot=liveShot();
    tour.goal=shot.pos;tour.goalLook=shot.look;
  }
  function startTour(){
    if(!in3D||tour)return;
    // Start from what the orbit camera shows: its height on the board plane, and the zoom as a field of view.
    const dir=camera.getWorldDirection(V()),look=camera.position.clone().addScaledVector(dir,-camera.position.y/Math.min(-.05,dir.y));
    const fov=2*Math.atan(Math.tan(camera.fov*Math.PI/360)/camera.zoom)*180/Math.PI;
    camera.clearViewOffset();camera.zoom=1;camera.fov=fov;camera.updateProjectionMatrix();
    tour={angle:Math.atan2(camera.position.z,camera.position.x),slot:null,look,side:1};
    flyTo(nextTower());
    $('#tourView').setAttribute('aria-pressed',true);
    $('#tourView').textContent='■ 停止';
    for(const b of ['#zoomIn','#zoomOut'])$(b).disabled=true;
  }
  function stopTour(){
    if(!tour)return;
    tour=null;
    camera.fov=26;
    $('#tourView').setAttribute('aria-pressed',false);
    $('#tourView').textContent='▶ ツアー';
    frameCamera();
  }
  function updateTour(dt){
    tour.t+=dt;tour.angle+=dt*.16;
    if(tour.slot&&!tour.slot.tower)return flyTo(nextTower());
    // Ease the goal toward the live shot, so a new target turns the view smoothly.
    const shot=liveShot(),k=1-Math.exp(-dt*2.2);
    tour.goal.lerp(shot.pos,k);tour.goalLook.lerp(shot.look,k);
    let pos,look,fov=TOUR.fov;
    if(tour.phase==='fly'){
      const u=Math.min(1,tour.t/TOUR.fly),e=easeInOut(u);
      const A=tour.A,B=tour.goal,mid=lerp(A,B,.5),dist=A.distanceTo(B);
      // The arc's control point lies above the midpoint and out from the board's centre.
      const out=V(mid.x,0,mid.z);if(out.lengthSq()<1)out.set(0,0,1);out.normalize();
      const C=mid.clone().add(V(0,110+.5*dist,0)).addScaledVector(out,.25*dist);
      pos=A.clone().multiplyScalar((1-e)**2).addScaledVector(C,2*e*(1-e)).addScaledVector(B,e*e);
      look=lerp(tour.LA,tour.goalLook,easeInOut(clamp(u*1.25-.1,0,1)));
      fov=tour.fovA+(TOUR.fov-tour.fovA)*e;
      if(u>=1)Object.assign(tour,{phase:'hold',t:0});
    }else{
      pos=tour.goal;look=tour.goalLook;
      if(tour.t>=TOUR.hold){
        const next=nextTower();
        if(next!==tour.slot)flyTo(next);else tour.t=0;
      }
    }
    tour.look.copy(look);
    camera.position.copy(pos);camera.up.set(0,1,0);camera.lookAt(look);
    camera.fov=fov;camera.aspect=w/h;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }

  // Construct in local actor coordinates, with the nose along +Z.
  function actor(p,q){
    const to=(x,y,z)=>V(x,y,z).applyQuaternion(q).add(p);
    function piece(k,color,x,y,z,X,H,D,mat=metal,tilt=identity){
      part(k,color,to(x,y,z),V(X,H,D),q.clone().multiply(tilt),mat);
    }
    return {to,piece};
  }
  /* ---------- Gun, levels 1 to 3 (design/gun-sheet.png) ---------- */
  // A hexagonal plinth and a turntable that turns to face the target. Two slanted
  // side arms carry a pivot behind the centre; the head tilts on it, propped up by
  // a hydraulic ram in front. Level 1 has one square barrel. Level 2 widens the
  // head for two barrels that fire in turn, adds cooling fins on top and armored
  // side plates with slanted light strips. Level 3 has three barrels firing in
  // turn, an ammunition box with orange corners behind the fins, and heavier side
  // plates with dark slits, an orange marker and a double light strip.
  // Units: the pad's top face is y=0 and its hexagon has a radius of 16.
  const GUN={armor:0xb9c4d3,navy:0x1b2640,slate:0x313d57,glow:0x45eaff,amber:0xffa62b,pivot:V(0,17.5,-4)};
  const GUN_LEVEL=[null,
    {half:4.7,arm:6.2,barrels:[0],tube:3.4,tip:4.2,strips:[-1,1]},
    {half:7,arm:8.4,barrels:[-2.8,2.8],tube:3.1,tip:3.9,strips:[1]},
    {half:9,arm:10.4,barrels:[-5,0,5],tube:3,tip:3.7,strips:[1]}
  ];
  // A barrel kicks straight back when it fires and eases forward again.
  const kick=(t,i)=>{const u=(clock-(t.fired3?.[i]??-9))/.16;return u<0||u>=1?0:2.6*(1-u)*(1-u)};
  let frameDt=0;
  // The gun and the laser stand on the same plinth: a dark recessed foot, a light
  // upper band with glowing strips, and a chamfered top.
  function plinth(top){
    const {armor,navy,glow}=GUN;
    drum(offset(top,0,1,0),12.2,2,navy);
    drum(offset(top,0,3.8,0),13,3.6,armor);
    drum(offset(top,0,6,0),11.4,.8,armor);
    for(let i=0;i<6;i++){
      const a=(i+.5)*TAU/6,face=rot(Y,a),n=V(Math.sin(a),0,Math.cos(a));
      part('box',glow,top.clone().addScaledVector(n,11.32).add(V(0,3.9,0)),V(5.2,.9,.3),face,light);
      part('box',navy,top.clone().addScaledVector(n,10.9).add(V(0,6.1,0)),V(4,.5,1),face);
    }
  }
  // Turn toward the goal angle along the shorter way round.
  const ease=(from,to,k)=>from+(Math.atan2(Math.sin(to-from),Math.cos(to-from)))*k;
  function gun(p,s,t){
    const top=offset(p,0,1.5,0),{armor,navy,slate,glow,amber,pivot}=GUN,L=GUN_LEVEL[t.level],h=L.half;
    // Aim: yaw on the turntable, pitch on the pivot, both eased so the turret swings.
    const target=t.aimPoint?mapPoint(t.aimPoint.x,t.aimPoint.y):nodes[s.code.charCodeAt(0)-64];
    const to3=delta(offset(top,0,pivot.y,0),target);
    const yawGoal=Math.atan2(to3.x,to3.z),pitchGoal=clamp(Math.atan2(to3.y,Math.hypot(to3.x,to3.z)),-.38,.45);
    const k=1-Math.exp(-frameDt*14);
    t.yaw3=t.yaw3===undefined?yawGoal:ease(t.yaw3,yawGoal,k);
    t.pitch3=t.pitch3===undefined?pitchGoal:t.pitch3+(pitchGoal-t.pitch3)*k;
    plinth(top);
    // Turntable, in the yaw frame.
    const yaw=rot(Y,t.yaw3),base=actor(top,yaw);
    part('drum',navy,offset(top,0,8.2,0),V(8.6,3.4,8.6),yaw);
    for(let i=0;i<8;i++){
      const a=i*TAU/8;
      base.piece('box',glow,8.65*Math.sin(a),8.4,8.65*Math.cos(a),2.4,.8,.3,light,rot(Y,a));
    }
    part('hexdrum',slate,offset(top,0,10.4,0),V(7,1.2,7),yaw);
    // Side arms run from the turntable up and back to the pivot hubs.
    for(const side of [-1,1]){
      const x=side*L.arm,a=V(x,10.6,.4),b=V(x,pivot.y,pivot.z),d=delta(a,b);
      base.piece('box',armor,x,(a.y+b.y)/2,(a.z+b.z)/2,1.5,d.length()+3,4,metal,rot(V(1,0,0),Math.atan2(d.z,d.y)));
      base.piece('drum',navy,side*(L.arm+1.1),pivot.y,pivot.z,2.6,1.2,2.6,metal,rot(Z,Math.PI/2));
      base.piece('drum',armor,side*(L.arm+1.8),pivot.y,pivot.z,1.5,.8,1.5,metal,rot(Z,Math.PI/2));
    }
    // Head, in the pitch frame around the pivot.
    const hq=yaw.clone().multiply(rot(V(1,0,0),-t.pitch3)),head=actor(base.to(pivot.x,pivot.y,pivot.z),hq),{piece}=head;
    // The body is lower at the back, where the top shell slopes down behind the pivot.
    piece('box',navy,0,4.6,1.2,2*h,6.6,14);
    piece('box',navy,0,8.9,2.8,2*h,2.2,9.8);
    piece('box',armor,0,10.4,2.9,2*h+.8,3.4,9.6);
    piece('box',armor,0,9.4,-4.3,2*h+.8,1.1,6.4,metal,rot(V(1,0,0),-.62));
    for(const side of [-1,1]){
      piece('box',armor,side*(h+.3),4.6,2.6,.9,6.4,9.6);
      piece('box',glow,side*(h+.8),3.6,1,.2,.9,4.8,light);
      for(const z of [-1.8,-3,-4.2])piece('box',navy,side*(h+.5),8.6,z,.4,.45,.8);
    }
    if(t.level===1)piece('box',glow,0,12.15,2.2,1.8,.25,4.6,light);
    else{
      // Cooling fins on a raised block, a light under their front, and markers between the barrels.
      const fz=t.level===3?2.2:-.4;
      piece('box',navy,0,12.9,fz,6.4,1.6,6.2);
      for(let i=0;i<5;i++)piece('box',slate,(i-2)*1.2,14.4,fz-.2,.45,1.6,5.4);
      piece('box',glow,0,10.9,7.72,2.6,.5,.2,light);
      for(let i=1;i<L.barrels.length;i++)piece('box',glow,(L.barrels[i-1]+L.barrels[i])/2,8.2,8.15,.9,.5,.2,light);
      for(const side of [-1,1]){
        piece('box',armor,side*(h+1.2),4.9,3.4,.9,7,10.2);
        if(t.level===2){
          // Four slanted light strips.
          for(let j=0;j<4;j++)piece('box',glow,side*(h+1.7),4.9,1.6+1.1*j,.2,3,.45,light,rot(V(1,0,0),.42));
        }else{
          // Dark slits, an orange marker on the upper edge, and a double light strip low at the back.
          for(let j=0;j<4;j++)piece('box',navy,side*(h+1.7),5.6,3.4+1.1*j,.2,2.6,.45,metal,rot(V(1,0,0),.42));
          piece('box',amber,side*(h+1.7),8,6.6,.2,.6,2.2,light);
          for(const y of [2.4,3.4])piece('box',glow,side*(h+1.7),y,-.2,.2,.5,4.4,light);
        }
      }
    }
    if(t.level===3){
      // The ammunition box behind the fins: cyan vents on top, orange corners and a grille at the back.
      piece('box',navy,0,13.6,-5,9,5.6,6.6);
      piece('box',slate,0,16.5,-5,8.2,.3,5.8);
      for(const x of [-2.2,-.75,.75,2.2])piece('box',glow,x,16.7,-4.6,.55,.15,2.8,light);
      for(const side of [-1,1]){
        piece('box',amber,side*4.1,15.6,-8.1,1.4,1.6,.6,light);
        piece('box',amber,side*4.1,11.6,-8.1,1.4,1.2,.6,light);
        piece('box',slate,side*4.6,13.6,-5,.3,4.6,5.6);
      }
      for(let i=0;i<4;i++)piece('box',slate,0,12.2+i*1.05,-8.35,5.2,.45,.3);
    }
    // The barrels: a collar, a square tube with light strips, and a heavier tip block.
    piece('box',slate,0,5.2,8.8,L.barrels.at(-1)-L.barrels[0]+L.tube+2,5.4,2.6);
    t.tips3=L.barrels.map((x,i)=>{
      const r=kick(t,i),w=L.tube,tip=L.tip;
      piece('box',slate,x,5.2,15.6-r,w,w,12);
      for(const side of L.strips)piece('box',glow,x+side*(w/2+.05),5.2,15.6-r,.2,.7,5.4,light);
      piece('box',armor,x,5.2,21.6-r,tip,tip,3.6);
      piece('box',0x070b14,x,5.2,23.45-r,tip*.52,tip*.52,.2,light);
      for(const side of [-1,1])piece('box',navy,x+side*(tip/2+.05),5.2,21.2-r,.15,.5,1.6);
      return head.to(x,5.2,23.6-r);
    });
    // The hydraulic ram: its foot is fixed on the turntable, its head follows the pitch.
    const foot=base.to(0,10.8,4.6),ram=head.to(0,.4,6.4),mid=lerp(foot,ram,.55);
    rod(foot,mid,1.35,navy);
    rod(lerp(foot,ram,.42),lerp(foot,ram,.48),1.55,glow,light);
    rod(mid,ram,.75,0xdfe7f1);
  }
  /* ---------- Cannon, levels 1 to 3 (design/cannon-sheet.png) ---------- */
  // A mortar: a taller hexagonal plinth with orange hazard emblems, a turntable
  // with an orange light ring, and a U-shaped yoke holding a round dark bowl by two
  // glowing hubs. The bowl's mouth is a ring of orange blocks with light dashes and
  // a glowing core inside. It turns toward the target and fires high, so a farther
  // target lowers it a little; it kicks back along its axis on each shot.
  // Level 2 has a bigger bowl with a lit belt, glowing fuel tanks piped to the hubs
  // and a fan of lit ribs in front. Level 3 is bigger again, with a second ring of
  // light inside the mouth, larger framed tanks and angled orange wing plates.
  const MORTAR={rust:0xc8642c,flame:0xffa23a,core:0xffd36b};
  const MORTAR_LEVEL=[null,
    {size:1,pivot:18,yoke:7.6,blocks:12},
    {size:1.22,pivot:19.5,yoke:9.2,blocks:14,tank:{x:13.6,y:14.6,r:1.6,h:4.4}},
    {size:1.42,pivot:21,yoke:10.6,blocks:16,tank:{x:15.6,y:15,r:2.1,h:5.8,frame:true}}
  ];
  function cannon(p,s,t){
    const top=offset(p,0,1.5,0),{armor,navy,slate,glow}=GUN,{rust,flame,core}=MORTAR;
    const L=MORTAR_LEVEL[t.level],{pivot,yoke}=L,m=L.size;
    const target=t.aimPoint?mapPoint(t.aimPoint.x,t.aimPoint.y):nodes[s.code.charCodeAt(0)-64];
    const to3=delta(offset(top,0,pivot,0),target),reach=Math.hypot(to3.x,to3.z);
    const k=1-Math.exp(-frameDt*9),yawGoal=Math.atan2(to3.x,to3.z),pitchGoal=clamp(1.15-reach/420,.72,1.05);
    t.yaw3=t.yaw3===undefined?yawGoal:ease(t.yaw3,yawGoal,k);
    t.pitch3=t.pitch3===undefined?pitchGoal:t.pitch3+(pitchGoal-t.pitch3)*k;
    // Plinth: a dark foot with cyan strips, a light band with hazard emblems, a chamfered top.
    drum(offset(top,0,1.5,0),12.6,3,navy);
    drum(offset(top,0,5.4,0),12,4.8,armor);
    drum(offset(top,0,8.3,0),10.6,1,armor);
    for(let i=0;i<6;i++){
      const a=(i+.5)*TAU/6,face=rot(Y,a),n=V(Math.sin(a),0,Math.cos(a)),at=d=>top.clone().addScaledVector(n,d);
      part('box',glow,at(10.95).add(V(0,1.5,0)),V(5.6,.7,.3),face,light);
      if(i%2)continue;
      // An orange trefoil on a dark hexagonal plate.
      const plate=at(10.45).add(V(0,5.4,0));
      part('hexdrum',navy,plate,V(2.1,.3,2.1),face.clone().multiply(rot(V(1,0,0),Math.PI/2)));
      for(let j=0;j<3;j++){
        const b=j*TAU/3,off=V(Math.sin(b)*.85,Math.cos(b)*.85,0).applyQuaternion(face);
        part('box',flame,plate.clone().add(off).addScaledVector(n,.2),V(.95,.95,.15),face.clone().multiply(rot(Z,-b)),light);
      }
    }
    // Turntable with a ring of orange lights, in the yaw frame.
    const yaw=rot(Y,t.yaw3),base=actor(top,yaw),X=V(1,0,0);
    part('drum',navy,offset(top,0,10,0),V(8.4,2.4,8.4),yaw);
    for(let i=0;i<10;i++){
      const a=i*TAU/10;
      base.piece('box',flame,6.9*Math.sin(a),11.25,6.9*Math.cos(a),2.6,.3,.9,light,rot(Y,a));
    }
    part('drum',slate,offset(top,0,11.8,0),V(5.6,1,5.6),yaw);
    if(t.level>1){
      // A fan of ribs across the front, each with a lit edge, leaning out from the bowl.
      for(let i=0;i<7;i++){
        const a=(i-3)*.36,turn=rot(Y,a).multiply(rot(X,.35)),x=6.4*Math.sin(a),z=6.4*Math.cos(a);
        base.piece('box',t.level===3?rust:slate,x,13,z,.7,3.4,2.6,metal,turn);
        base.piece('box',flame,x*1.06,13.3,z*1.06,.25,2.8,.3,light,turn);
      }
    }
    // The U-shaped yoke rises and flares out to the hubs on both sides of the bowl.
    for(const side of [-1,1]){
      const a=V(side*4.6,11,0),b=V(side*yoke,pivot,0),d=delta(a,b);
      base.piece('box',armor,(a.x+b.x)/2,(a.y+b.y)/2,0,1.8,d.length()+1.6,4.2,metal,rot(Z,-Math.atan2(d.x,d.y)));
      base.piece('drum',navy,side*(yoke+1),pivot,0,2.9,1.4,2.9,metal,rot(Z,Math.PI/2));
      base.piece('hoop',flame,side*(yoke+1.75),pivot,0,2,2,2,light,rot(Y,Math.PI/2));
      base.piece('drum',armor,side*(yoke+1.8),pivot,0,1.3,.5,1.3,metal,rot(Z,Math.PI/2));
      base.piece('drum',slate,side*(yoke-1.4),pivot,0,2,2.2,2,metal,rot(Z,Math.PI/2));
      const T=L.tank;
      if(!T)continue;
      // A glowing fuel tank with dark coil bands and light caps, piped up to the hub.
      const x=side*T.x,{y,r,h}=T;
      base.piece('drum',flame,x,y,0,r,h,r,light);
      for(let j=0;j<4;j++)base.piece('drum',navy,x,y-h*.36+j*h*.24,0,r*1.06,.28,r*1.06);
      for(const end of [-1,1])base.piece('drum',armor,x,y+end*(h/2+.45),0,r*1.2,.9,r*1.2);
      base.piece('drum',slate,x,y-h/2-1.3,0,r*.5,1,r*.5);
      // A bracket from the yoke holds the tank.
      base.piece('box',slate,side*(5.6+T.x)/2,y-h*.3,0,T.x-5.6,.9,1.6);
      const over=V(x,pivot+2.2,0),hub=V(side*(yoke+2.2),pivot+1.2,0);
      rod(base.to(x,y+h/2+.9,0),base.to(over.x,over.y,0),.55,slate);
      rod(base.to(over.x,over.y,0),base.to(hub.x,hub.y,0),.55,slate);
      base.piece('ball',armor,over.x,over.y,0,.8,.8,.8);
      if(T.frame){
        // Level 3 houses the tank in an open frame of four posts, with an orange wing plate below.
        for(const i of [-1,1])for(const j of [-1,1])base.piece('box',armor,x+i*(r+.35),y,j*(r+.35),.8,h+2.4,.8);
        const wing=rot(Z,side*.5).multiply(rot(Y,-side*.35));
        base.piece('box',rust,side*10.6,12.2,3.6,1.1,6,4.2,metal,wing);
        base.piece('box',flame,side*11.2,12.2,3.6,.25,4.6,.5,light,wing);
        base.piece('box',flame,side*11.1,12.4,2.4,.25,4.6,.5,light,wing);
      }
    }
    // The bowl, in the pitch frame around the hubs, sliding back along its axis on a shot.
    const kr=kick(t,0)*.55,bowl=actor(base.to(0,pivot,0),yaw.clone().multiply(rot(X,-t.pitch3))),{piece}=bowl;
    const axial=rot(X,Math.PI/2),mouth=5.2*m,z=d=>d*m-kr;
    piece('ball',navy,0,0,z(-1.6),5.4*m,5.4*m,4*m);
    piece('drum',slate,0,0,z(.9),5.7*m,1.6*m,5.7*m,metal,axial);
    piece('drum',navy,0,0,z(2.1),4.6*m,2.6*m,4.6*m,metal,axial);
    piece('drum',flame,0,0,z(3.42),4.3*m,.08,4.3*m,light,axial);
    piece('drum',core,0,0,z(3.46),2.1*m,.08,2.1*m,light,axial);
    if(t.level>1){
      // A lit belt: dashes around the band behind the rim.
      for(let i=0;i<10;i++){
        const a=(i+.5)*TAU/10;
        piece('box',flame,5.78*m*Math.sin(a),5.78*m*Math.cos(a),z(.9),1.4*m,.12,.4*m,light,rot(Z,-a));
      }
    }
    if(t.level===3)piece('hoop',core,0,0,z(3.5),3*m,3*m,1.2*m,light);
    const n=L.blocks,wide=TAU*mouth/n*.9;
    for(let i=0;i<n;i++){
      const a=(i+.5)*TAU/n,x=mouth*Math.sin(a),y=mouth*Math.cos(a),turn=rot(Z,-a);
      piece('box',rust,x,y,z(3.4),wide,1.7*m,2.6*m,metal,turn);
      piece('box',flame,x*1.02,y*1.02,z(3.4)+1.32*m,wide*.55,.38*m,.12,light,turn);
    }
    t.tips3=[bowl.to(0,0,z(4.8))];
  }
  /* ---------- Laser, levels 1 to 3 (design/laser-sheet.png) ---------- */
  // A tall dark column on the gun's plinth and a turntable with cyan lights. A
  // purple crystal glows in a window down its front, light rails run up both
  // sides, and a spine at the back stands above the rest. At the top front, an
  // octagonal housing holds a faceted purple lens under a hood with a lit strip.
  // The column turns toward the target and the housing tilts a little to aim.
  // The crystal and the lens pulse softly, and flare up when a beam is fired.
  // Level 2 has a larger lens held in C-shaped jaws above and below, side pods
  // with lit slots, and a broader, taller spine. Level 3 is larger again, with
  // gold jaws on all four sides, crystal capsules in gold frames, and gold trim.
  const PRISM={violet:0x9b4dff,bright:0xe2b4ff};
  const PRISM_LEVEL=[null,
    {size:1,head:27,column:26,spine:32.4},
    {size:1.3,head:28.4,column:26.6,spine:35,jaws:[[0,1],[0,-1]],pods:'slots'},
    {size:1.55,head:29.8,column:27.2,spine:37.6,jaws:[[0,1],[0,-1],[1,0],[-1,0]],pods:'capsules',trim:gold}
  ];
  const tint=(a,b,u)=>paint.set(a).lerp(new T.Color(b),clamp(u,0,1)).getHex();
  function laser3D(p,s,t){
    const top=offset(p,0,1.5,0),{armor,navy,slate,glow}=GUN,{violet,bright}=PRISM;
    const L=PRISM_LEVEL[t.level],m=L.size,head=V(0,L.head,.4),edge=L.trim||armor;
    const target=t.aimPoint?mapPoint(t.aimPoint.x,t.aimPoint.y):nodes[s.code.charCodeAt(0)-64];
    const to3=delta(offset(top,0,head.y,0),target);
    const k=1-Math.exp(-frameDt*10),yawGoal=Math.atan2(to3.x,to3.z);
    const pitchGoal=clamp(Math.atan2(to3.y,Math.hypot(to3.x,to3.z)),-.32,.32);
    t.yaw3=t.yaw3===undefined?yawGoal:ease(t.yaw3,yawGoal,k);
    t.pitch3=t.pitch3===undefined?pitchGoal:t.pitch3+(pitchGoal-t.pitch3)*k;
    plinth(top);
    // Turntable with cyan lights and a collar, in the yaw frame.
    const yaw=rot(Y,t.yaw3),base=actor(top,yaw),{piece}=base,X=V(1,0,0);
    part('drum',navy,offset(top,0,8.2,0),V(7.6,2.8,7.6),yaw);
    for(let i=0;i<8;i++){
      const a=i*TAU/8;
      piece('box',glow,7.65*Math.sin(a),8.4,7.65*Math.cos(a),2.2,.8,.3,light,rot(Y,a));
    }
    piece('drum',slate,0,10.1,0,5.4,1,5.4);
    // Glow: a slow pulse, and a flare that fades over a third of a second after a shot.
    const flare=Math.max(0,1-(clock-(t.shotAt??-9))/.35),pulse=.5+.5*Math.sin(clock*3+p.x);
    const crystal=tint(violet,bright,.25*pulse+flare);
    // The column, the crystal window down its front, and a step at its foot.
    const height=L.column-10,mid=(L.column+10)/2;
    piece('box',navy,0,mid,0,5.4,height,4.8);
    piece('box',slate,0,17,2.45,3.6,10.4,.3);
    piece('gem',crystal,0,17,2.3,1.9,6.8,1.2,light);
    piece('box',slate,-2.4,11.2,3.2,1.6,1.4,1.8);
    // Light rails up both sides.
    for(const side of [-1,1])piece('box',armor,side*3.05,mid-.6,.2,.8,height-2,5);
    // The spine at the back stands above the head: a light bar at level 1, a broad
    // dark one with light edges and small lit marks above that.
    const sy=(10.6+L.spine)/2,sh=L.spine-10.6;
    if(t.level===1){
      piece('box',armor,1.2,sy,-2.9,3.2,sh,1.6);
      piece('box',bright,1.2,28,-3.75,.3,5,.25,light);
    }else{
      piece('box',navy,.8,sy,-3.2,4.6,sh,2.2);
      for(const side of [-1,1])piece('box',edge,.8+side*2.45,sy,-3.2,.5,sh,2.4);
      for(const y of [L.spine-4,L.spine-7.5])piece('box',bright,.8,y,-4.35,.4,1.6,.2,light);
    }
    piece('box',edge,t.level===1?1.2:.8,L.spine+.6,-2.2,t.level===1?3.2:5.4,1.2,4.2,metal,rot(X,-.25));
    // Side pods: dark boxes with three lit slots, or crystal capsules in gold frames.
    for(const side of [-1,1]){
      const x=side*5;
      if(L.pods==='slots'){
        piece('box',armor,x,15,0,2.6,5.2,4);
        piece('box',navy,x+side*.2,15,0,2.4,4.4,3.4);
        for(const z of [-.8,0,.8])piece('box',bright,x+side*1.42,15,z,.2,2.6,.35,light);
      }else if(L.pods==='capsules'){
        piece('gem',crystal,x+side*.4,15,0,1.5,4.4,1.5,light);
        for(const i of [-1,1])for(const j of [-1,1])piece('box',gold,x+side*.4+i*1.3,15,j*1.3,.5,5.6,.5);
        for(const y of [-1,1])piece('box',gold,x+side*.4,15+y*2.9,0,3.2,.6,3.2);
      }
    }
    // The lens housing, tilting on its mount at the top of the column.
    const hq=yaw.clone().multiply(rot(X,-t.pitch3)),lens=actor(base.to(head.x,head.y,head.z),hq);
    const back=kick(t,0)*.25,axial=rot(X,Math.PI/2),z=d=>d*m-back;
    // An octagonal housing and rim around a faceted lens: a violet octagon with a brighter one on its face.
    const oct=axial.clone().multiply(rot(Y,TAU/16)),lit=.4*pulse+flare;
    lens.piece('octagon',navy,0,0,z(2),3.5*m,4*m,3.5*m,metal,oct);
    lens.piece('octagon',slate,0,0,z(4.2),3.9*m,.9*m,3.9*m,metal,oct);
    lens.piece('octagon',tint(violet,bright,lit*.6),0,0,z(4.75),2.5*m,.5*m,2.5*m,light,oct);
    lens.piece('octagon',tint(violet,bright,.35+lit),0,0,z(5.05),1.4*m,.3*m,1.4*m,light,oct);
    if(!L.jaws){
      // The hood: a light arc over the lens with a lit strip on top.
      lens.piece('box',armor,0,3.9,3.2,5.4,1,4.4);
      lens.piece('box',armor,0,3.2,5.6,5.4,1,1.2,metal,rot(X,.7));
      lens.piece('box',bright,0,4.45,3.4,2.4,.2,.5,light);
    }else{
      // C-shaped jaws reaching forward past the lens and turning in toward it.
      const R=3.9*m;
      for(const [jx,jy] of L.jaws){
        const turn=rot(Z,Math.atan2(-jx,jy)),place=(r,zz,w,h,d,c,mat=metal)=>
          lens.piece('box',c,jx*r,jy*r,zz,w,h,d,mat,turn);
        const wide=jy?3.8*m:2.4*m;
        place(R+.7,z(3.6),wide,1,5.4*m,jx&&!L.trim?armor:edge);
        place(R-.5,z(6.2)+.4,wide,2.2,1,edge);
        place(R+1.25,z(3.6),wide*.6,.2,.5,bright,light);
      }
    }
    t.tips3=[lens.to(0,0,z(5.8))];
  }
  function tower(p,s,t){
    if(t.id===0)return gun(p,s,t);
    if(t.id===1)return cannon(p,s,t);
    return laser3D(p,s,t);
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
  // Shots leave from a barrel tip where a model records one.
  function muzzle(x,y){
    const tip=slots.find(s=>s.x===x&&s.y===y)?.tower?.tips3?.[0];
    return tip?tip.clone():offset(spot(x,y),0,20,0);
  }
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
      line(g,theme.ui.bracket,q.x+i*a,q.y+j*a,q.x+i*b,q.y+j*a,2);
      line(g,theme.ui.bracket,q.x+i*a,q.y+j*a,q.x+i*a,q.y+j*b,2);
    }
  }
  // Slot labels are laid out nearest first. Each one takes the first nearby spot
  // that no earlier label covers, with a thin line back to its pad when moved.
  function labels(g){
    const items=[...points].map(([s,q])=>{
      const size=clamp(q.scale*14,11,17);
      g.font='bold '+size+'px Arial, sans-serif';
      const w=g.measureText(s.code).width+(s.tower?10:6),h=size+4;
      // The selected and hovered slots, then towers, keep their places first.
      const rank=(s===selected||s===hover?-2e4:0)+(s.tower?-1e4:0)+q.depth;
      return {s,q,size,w,h,rank};
    }).sort((a,b)=>a.rank-b.rank);
    const placed=[];
    const covered=(x,y,w,h)=>placed.some(r=>Math.abs(r.x-x)*2<r.w+w+3&&Math.abs(r.y-y)*2<r.h+h+3);
    for(const item of items){
      const {s,q,w,h}=item,home=s.tower?clamp(q.scale*30,18,52):0,d=h+3,side=w*.75+5;
      const spots=[[0,home],[0,home+d],[0,home-d],[side,home],[-side,home],
        [side,home+d],[-side,home+d],[side,home-d],[-side,home-d],[0,home+2*d],[0,home-2*d]];
      const free=spots.find(([dx,dy])=>!covered(q.x+dx,q.y+dy,w,h));
      const [dx,dy]=free||spots[0];
      Object.assign(item,{x:q.x+dx,y:q.y+dy,moved:dx!==spots[0][0]||dy!==spots[0][1],crowded:!free});
      placed.push({x:item.x,y:item.y,w,h});
    }
    // Paint far to near, so a nearer label is never drawn under a farther one.
    for(const item of items.reverse())label(g,item);
  }
  function label(g,{s,q,size,w,h,x,y,moved,crowded}){
    const t=s.tower,U=theme.ui,color=t?types[t.id].color:s===hover?U.slotHover:U.slot;
    // A label with nowhere free to go fades back, rather than hiding its neighbours.
    g.globalAlpha=crowded&&s!==selected&&s!==hover?.35:1;
    if(moved){
      const ex=clamp(q.x,x-w/2,x+w/2),ey=clamp(q.y,y-h/2,y+h/2);
      line(g,U.slotHalo,q.x,q.y,ex,ey,3);line(g,color+'aa',q.x,q.y,ex,ey,1.2);
      disc(g,color,q.x,q.y,2);
    }
    g.font='bold '+size+'px Arial, sans-serif';
    g.textAlign='center';g.textBaseline='middle';
    if(t||moved){
      g.beginPath();g.roundRect(x-w/2,y-h/2,w,h,4);
      g.fillStyle=U.tagSoft;g.fill();stroke(g,t?color:U.tagEdge,.85);
    }else{
      g.lineWidth=3;g.strokeStyle=U.slotHalo;g.strokeText(s.code,x,y+.8);
    }
    g.fillStyle=color;g.fillText(s.code,x,y+.8);
    g.globalAlpha=1;
  }
  /* ---------- Explosions and smoke, after GUNSHIP - KUROBE (kurobe3d.html) ---------- */
  // Layers: flash, shockwave, fireball, sparks, debris, smoke and embers. KUROBE
  // works in metres; U converts them to board units.
  const fx=new T.Scene(),U=2.2,parts=[],MAX_PARTS=6000,seen=new WeakSet();
  const rand=(a,b)=>a+Math.random()*(b-a);
  const easeOut=t=>1-(1-t)*(1-t),easeOutCubic=t=>1-(1-t)**3;
  function randDir(){const u=rand(-1,1),a=rand(0,TAU),r=Math.sqrt(1-u*u);return [Math.cos(a)*r,u,Math.sin(a)*r]}
  // Particle textures, 2×2 atlases. Tile 0 is bottom left, as three.js flips canvases.
  function atlas(paint){
    const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
    for(let i=0;i<4;i++){x.save();x.translate((i%2)*128,(1-Math.floor(i/2))*128);paint(x,i);x.restore()}
    return new T.CanvasTexture(c);
  }
  function blob(x,cx,cy,r,a,inner=1){
    const g=x.createRadialGradient(cx,cy,0,cx,cy,r);
    g.addColorStop(0,'rgba(255,255,255,'+a*inner+')');g.addColorStop(.45,'rgba(255,255,255,'+a*.5+')');g.addColorStop(1,'rgba(255,255,255,0)');
    x.fillStyle=g;x.beginPath();x.arc(cx,cy,r,0,7);x.fill();
  }
  let seed=7;const srnd=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const glowAtlas=atlas((x,i)=>{
    if(i===0)blob(x,64,64,62,1);
    else if(i===1){for(let k=0;k<3;k++){x.strokeStyle='rgba(255,255,255,'+(.35-k*.1)+')';x.lineWidth=7+k*8;x.beginPath();x.arc(64,64,52,0,7);x.stroke()}}
    else if(i===2){for(let k=0;k<10;k++){const a=srnd()*7,d=srnd()*22;blob(x,64+Math.cos(a)*d,64+Math.sin(a)*d,22+srnd()*20,.55)}}
    else{
      blob(x,64,64,62,1);x.globalCompositeOperation='lighter';
      for(const [w,h] of [[124,5],[5,124]]){
        const g=x.createLinearGradient(64-w/2,64-h/2,64+w/2,64+h/2);
        g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.5,'rgba(255,255,255,.9)');g.addColorStop(1,'rgba(255,255,255,0)');
        x.fillStyle=g;x.fillRect(64-w/2,64-h/2,w,h);
      }
    }
  });
  const smokeAtlas=atlas((x,i)=>{
    seed=1000+i*97;
    for(let k=0;k<12;k++){
      const a=srnd()*7,d=srnd()*26,r=18+srnd()*18,cx=64+Math.cos(a)*d,cy=64+Math.sin(a)*d;
      const g=x.createRadialGradient(cx,cy,0,cx,cy,r),v=200+srnd()*55|0,c='rgba('+v+','+v+','+v+',';
      g.addColorStop(0,c+'.5)');g.addColorStop(.6,c+'.25)');g.addColorStop(1,c+'0)');
      x.fillStyle=g;x.beginPath();x.arc(cx,cy,r,0,7);x.fill();
    }
  });
  // Camera-facing quads, many per draw call.
  function instanced(attrs,cap){
    const quad=new T.PlaneGeometry(1,1),g=new T.InstancedBufferGeometry();
    g.index=quad.index;g.setAttribute('position',quad.attributes.position);g.setAttribute('uv',quad.attributes.uv);
    const b={};
    for(const [name,size] of attrs){
      const a=new T.InstancedBufferAttribute(new Float32Array(cap*size),size);
      a.setUsage(T.DynamicDrawUsage);g.setAttribute(name,a);b[name]=a.array;
    }
    g.instanceCount=0;return {g,b,cap,n:0,attrs};
  }
  function finish(sys){sys.g.instanceCount=sys.n;for(const [name] of sys.attrs)sys.g.attributes[name].needsUpdate=true}
  const BILL_VS=`
    attribute vec3 iPos;attribute float iSize;attribute float iRot;attribute vec4 iColor;attribute float iTile;
    uniform vec3 uLP[4];uniform vec3 uLC[4];
    varying vec2 vUv;varying vec4 vColor;varying vec2 vQ;varying vec3 vLit;
    void main(){
      vec4 mv=modelViewMatrix*vec4(iPos,1.);
      float c=cos(iRot),s=sin(iRot);vec2 q=position.xy;vec2 r=vec2(c*q.x-s*q.y,s*q.x+c*q.y);
      mv.xy+=r*iSize;vQ=r*2.;
      vUv=(uv+vec2(mod(iTile,2.),floor(iTile/2.)))*.5;vColor=iColor;
      vec3 lit=vec3(0.);for(int i=0;i<4;i++){vec3 d=uLP[i]-iPos;lit+=uLC[i]/(1.+dot(d,d)/${(30*U)**2}.);}vLit=lit;
      gl_Position=projectionMatrix*mv;
    }`;
  const lightUniforms={uLP:{value:[0,1,2,3].map(()=>V(0,-9999,0))},uLC:{value:[0,1,2,3].map(()=>V())}};
  const billboard=(sys,mat,order)=>{const m=new T.Mesh(sys.g,mat);m.frustumCulled=false;m.renderOrder=order;fx.add(m)};
  // Fire and flashes add up where they overlap.
  const glowSys=instanced([['iPos',3],['iSize',1],['iRot',1],['iColor',4],['iTile',1]],5000);
  billboard(glowSys,new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{map:{value:glowAtlas},...lightUniforms},vertexShader:BILL_VS,
    fragmentShader:`uniform sampler2D map;varying vec2 vUv;varying vec4 vColor;
      void main(){vec4 t=texture2D(map,vUv);gl_FragColor=vec4(vColor.rgb*t.rgb,t.a*vColor.a);}`}),3);
  // Smoke is drawn back to front, shaded by the key light and lit by the blasts.
  const smokeSys=instanced([['iPos',3],['iSize',1],['iRot',1],['iColor',4],['iTile',1]],4000);
  const smokeMat=new T.ShaderMaterial({transparent:true,depthWrite:false,
    uniforms:{map:{value:smokeAtlas},uLight:{value:new T.Vector2(0,1)},uAmb:{value:V(.78,.84,1)},...lightUniforms},vertexShader:BILL_VS,
    fragmentShader:`uniform sampler2D map;uniform vec2 uLight;uniform vec3 uAmb;varying vec2 vUv;varying vec4 vColor;varying vec2 vQ;varying vec3 vLit;
      void main(){vec4 t=texture2D(map,vUv);float shade=.6+.4*clamp(dot(vQ,uLight),-1.,1.);
        gl_FragColor=vec4(vColor.rgb*t.r*uAmb*shade+vLit*.55*t.r,t.a*vColor.a);}`});
  billboard(smokeSys,smokeMat,2);
  // Sparks: thin quads stretched along their velocity.
  const streakSys=instanced([['iPos',3],['iTail',3],['iWidth',1],['iColor',4]],2500);
  billboard(streakSys,new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`attribute vec3 iPos;attribute vec3 iTail;attribute float iWidth;attribute vec4 iColor;varying vec2 vP;varying vec4 vColor;
      void main(){vec4 h=modelViewMatrix*vec4(iPos,1.),t=modelViewMatrix*vec4(iTail,1.);vec3 d=h.xyz-t.xyz;
        vec3 cr=cross(d,normalize(h.xyz));float cl=length(cr);vec3 side=cl>1e-5?cr/cl:vec3(1.,0.,0.);
        float f=position.y+.5;vec3 p=mix(t.xyz,h.xyz,f)+side*position.x*iWidth;vP=vec2(position.x*2.,f);vColor=iColor;gl_Position=projectionMatrix*vec4(p,1.);}`,
    fragmentShader:`varying vec2 vP;varying vec4 vColor;void main(){float a=(1.-vP.x*vP.x)*(.25+.75*vP.y)*vColor.a;gl_FragColor=vec4(vColor.rgb,a);}`}),4);
  // Colour ramps from white-hot to dark.
  const RAMP=24;
  function ramp(stops){
    const out=[];
    for(let i=0;i<RAMP;i++){
      const t=i/(RAMP-1);let k=0;
      while(k<stops.length-2&&t>stops[k+1][0])k++;
      const a=stops[k],b=stops[k+1],u=(t-a[0])/(b[0]-a[0]);
      out.push([0,1,2].map(j=>(a[j+1]+(b[j+1]-a[j+1])*u)/255));
    }
    return out;
  }
  const PAL={
    fire:ramp([[0,255,255,240],[.12,255,236,140],[.35,255,150,45],[.65,200,55,20],[1,70,20,14]]),
    plasma:ramp([[0,245,255,255],[.18,150,235,255],[.45,70,130,255],[.75,120,50,210],[1,35,12,70]]),
    mint:ramp([[0,240,255,250],[.2,140,255,215],[.5,40,210,160],[.8,10,110,100],[1,5,40,40]]),
    violet:ramp([[0,255,245,255],[.2,240,170,255],[.5,170,90,255],[.8,90,40,170],[1,30,10,60]])
  };
  const palAt=(pal,t)=>PAL[pal][Math.min(RAMP-1,Math.max(0,Math.floor(t*(RAMP-1))))];
  function add(p){if(parts.length<MAX_PARTS){p.age=0;p.delay=p.delay||0;parts.push(p)}}
  // Four reusable point lights, each present in both scenes, so blasts light stations and towers.
  const flashes=[0,1,2,3].map(()=>({
    lamps:[scene,traffic].map(space=>{const l=new T.PointLight(0xffffff,0,90*U,2);space.add(l);return l}),
    peak:0,t:9
  }));
  function pulse(p,pal,power){
    const F=flashes.reduce((a,b)=>a.lamps[0].intensity<=b.lamps[0].intensity?a:b),c=palAt(pal,.3);
    for(const l of F.lamps){l.color.setRGB(c[0],c[1],c[2]);l.position.copy(p)}
    F.peak=power;F.t=0;
  }
  function explode(p,s=1,pal='fire',{smoke=true,debris=true}={}){
    const {x,y,z}=p,k=s*U;
    add({kind:'flash',x,y,z,life:.2+.06*s,size:30*k,pal});pulse(p,pal,2.2*s);
    add({kind:'ring',x,y,z,life:.5+.12*s,r0:2*k,r1:24*k,pal});
    for(let i=0,n=Math.round(14+18*s);i<n;i++){
      const d=randDir(),sp=Math.sqrt(Math.random())*26*k,r=rand(2.2,4.5)*Math.sqrt(s)*U;
      add({kind:'fire',x:x+d[0]*k,y:y+d[1]*k,z:z+d[2]*k,vx:d[0]*sp,vy:d[1]*sp,vz:d[2]*sp,drag:rand(3.2,5),
        life:rand(.5,1.1)*(.8+.25*s),r0:r*.6,r1:r*rand(1.6,2.4),heat:rand(.85,1.15),rot:rand(0,7),vr:rand(-1.5,1.5),pal,delay:Math.random()<.25?rand(0,.1):0});
    }
    add({kind:'fire',x,y,z,vx:0,vy:0,vz:0,drag:3,life:.7+.25*s,r0:7*k,r1:15*k,heat:.9,rot:0,vr:.5,pal});
    for(let i=0,n=Math.round(16+20*s);i<n;i++){
      const d=randDir(),sp=rand(55,150)*Math.sqrt(s)*U;
      add({kind:'spark',x,y,z,vx:d[0]*sp,vy:d[1]*sp,vz:d[2]*sp,drag:rand(1.8,3),life:rand(.35,.9),w:rand(.18,.35)*Math.sqrt(s)*U*1.4,pal});
    }
    if(debris)for(let i=0,n=Math.round(3+4*s);i<n;i++){
      const d=randDir(),sp=rand(14,46)*Math.sqrt(s)*U;
      add({kind:'debris',x,y,z,vx:d[0]*sp,vy:d[1]*sp+8*U,vz:d[2]*sp,drag:.9,life:rand(1.4,2.4),s,pal,trail:0,
        size:V(rand(.5,1.4),rand(.3,.9),rand(.5,1.6)).multiplyScalar(Math.sqrt(s)*U*1.3),
        q:new T.Quaternion().random(),axis:V(...randDir()),spin:rand(3,9)});
    }
    if(smoke)for(let i=0,n=Math.round(8+10*s);i<n;i++){
      const d=randDir(),sp=Math.sqrt(Math.random())*11*k;
      add({kind:'smoke',x:x+d[0]*2*k,y:y+d[1]*2*k,z:z+d[2]*2*k,vx:d[0]*sp,vy:d[1]*sp,vz:d[2]*sp,drag:rand(1,1.6),
        life:rand(2.6,4.6)*(.75+.25*s),r0:rand(2.5,4)*k,r1:rand(9,15)*k,rot:rand(0,7),vr:rand(-.25,.25),tile:Math.random()*4|0,delay:rand(.05,.3),peak:rand(.5,.8)});
    }
    for(let i=0,n=Math.round(6+8*s);i<n;i++){
      const d=randDir(),sp=rand(4,22)*Math.sqrt(s)*U;
      add({kind:'ember',x,y,z,vx:d[0]*sp,vy:d[1]*sp,vz:d[2]*sp,drag:rand(.8,1.6),life:rand(1.2,2.8),r:rand(.25,.5)*U,ph:rand(0,7),pal,delay:rand(.05,.3)});
    }
  }
  function hitSpark(p,pal,n=6){
    const {x,y,z}=p;
    for(let i=0;i<n;i++){const d=randDir(),sp=rand(30,80)*U;add({kind:'spark',x,y,z,vx:d[0]*sp,vy:d[1]*sp,vz:d[2]*sp,drag:4,life:rand(.1,.25),w:.15*U*1.4,pal})}
    add({kind:'flash',x,y,z,life:.08,size:4*U*1.6,pal});
  }
  function puff(p,r=1,peak=.35){
    add({kind:'smoke',x:p.x,y:p.y,z:p.z,vx:rand(-.5,.5)*U,vy:rand(-.5,.5)*U,vz:rand(-.5,.5)*U,drag:1,life:rand(1.2,2),
      r0:.5*U*r,r1:rand(2.2,3.4)*U*r,rot:rand(0,7),vr:0,tile:Math.random()*4|0,peak});
  }
  // A destroyed unit keeps billowing smoke for a while. Seconds of emission per
  // kind; each puff then lives about 4.5 s more, so a normal kill clears in ~6 s,
  // a tank in ~7 s and the boss in ~12 s. Rising puffs leave the pipe readable.
  const WRECK={kill:{time:1.6,rate:22,size:1.25},heavy:{time:2.8,rate:24,size:1.6},boss:{time:8,rate:30,size:2.4}};
  const wrecks=[];
  function wreck(p,kind){wrecks.push({p,age:0,...WRECK[kind]})}
  function billow(w,dt){
    w.age+=dt;
    // Thick at first, thinning out; half as much when the screen is already smoky.
    const fade=1-w.age/w.time,busy=smokeSys.n>1800?.5:1;
    w.carry=(w.carry||0)+w.rate*fade*busy*dt;
    for(;w.carry>=1;w.carry--){
      const k=w.size*U,d=randDir();
      add({kind:'smoke',wreck:true,x:w.p.x+d[0]*3*k,y:w.p.y+Math.abs(d[1])*2*k,z:w.p.z+d[2]*3*k,
        vx:d[0]*4*k,vy:rand(5,9)*k,vz:d[2]*4*k,drag:.7,life:rand(3.6,5),
        r0:rand(3,4)*k,r1:rand(9,14)*k*(.7+.3*fade),rot:rand(0,7),vr:rand(-.3,.3),tile:Math.random()*4|0,peak:rand(.6,.8)*(.6+.4*fade)});
    }
    if(w.age<w.time*.6&&Math.random()<dt*6*fade)add({kind:'ember',x:w.p.x,y:w.p.y,z:w.p.z,vx:rand(-6,6)*U,vy:rand(4,12)*U,vz:rand(-6,6)*U,drag:1.2,life:rand(.8,1.6),r:rand(.25,.45)*U,ph:rand(0,7),pal:'fire'});
  }
  const towerPal={'#56ffcf':'mint','#ffb355':'fire','#cc95ff':'violet'};
  // Turn new 2D effects into 3D blasts the first time they are seen.
  function spawn(f){
    if(f.kind==='bullet'||f.kind==='missile'||f.kind==='laser'){
      const from=slots.find(s=>s.x===f.x&&s.y===f.y),t=from?.tower;
      if(t){
        t.shotAt=clock;
        // Barrels take turns: this one kicks back, and the shot leaves from its tip.
        if(t.tips3){
          const i=t.turn3=((t.turn3??-1)+1)%t.tips3.length;
          (t.fired3??=[])[i]=clock;
          f.from3=t.tips3[i].clone();
        }
      }
    }
    if(f.kind==='boom')explode(spot(f.x,f.y),.85+.2*f.level);
    else if(f.kind==='spark')hitSpark(spot(f.x,f.y),'mint',4+2*f.level);
    else if(f.kind==='laser')for(const [x,y] of f.contacts)hitSpark(mapPoint(x,y),'violet',5);
    else if(f.kind==='cash'){
      const reward=Number(f.text.slice(1)),boss=reward>=40,p=spot(f.x,f.y);
      explode(p,boss?2.6:reward>=11?1.15:.65,boss?'plasma':'fire');
      wreck(p,boss?'boss':reward>=11?'heavy':'kill');
      if(boss)for(let i=1;i<=3;i++)setTimeout(()=>explode(offset(p,rand(-30,30),rand(-10,20),rand(-30,30)),1,'fire',{debris:false}),i*180);
    }else if(f.kind==='pop'&&f.color==='#ff415c')explode(nodes[6],1.4,'fire',{debris:false});
    else if(f.kind==='pop'&&towerPal[f.color]){
      const p=offset(spot(f.x,f.y),0,10,0),pal=towerPal[f.color];
      add({kind:'ring',x:p.x,y:p.y,z:p.z,life:.45,r0:4,r1:34,pal});hitSpark(p,pal,14);
    }
  }
  function step3D(dt){
    for(let i=parts.length-1;i>=0;i--){
      const p=parts[i];
      if(p.delay>0){p.delay-=dt;continue}
      p.age+=dt;
      if(p.age>=p.life){parts.splice(i,1);continue}
      if(p.vx!==undefined){const k=Math.exp(-(p.drag||0)*dt);p.vx*=k;p.vy*=k;p.vz*=k;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt}
      if(p.vr)p.rot+=p.vr*dt;
      switch(p.kind){
        case 'fire':p.y+=2.5*U*dt*(p.age/p.life);break;
        case 'smoke':p.y+=2.4*U*dt;break;// rises slowly with the heat
        case 'spark':p.vy-=9.8*U*dt;break;
        case 'ember':p.vy+=(.8*U-p.vy*.2)*dt;p.vx+=rand(-3,3)*U*dt;break;
        case 'debris':
          p.vy-=9.8*U*dt;
          p.q.multiply(rot(p.axis,p.spin*dt));
          p.trail-=dt;
          if(p.trail<=0&&p.age<p.life*.7){p.trail=.035;puff(p,.4*p.s,.55)}
          break;
      }
    }
    for(let i=wrecks.length-1;i>=0;i--){billow(wrecks[i],dt);if(wrecks[i].age>=wrecks[i].time)wrecks.splice(i,1)}
    for(const F of flashes){F.t+=dt;for(const l of F.lamps)l.intensity=F.peak*Math.exp(-F.t*5)}
  }
  const camFwd=V(),keyLight=V(-4,8,3).normalize(),tmp=V();
  function build3D(){
    glowSys.n=smokeSys.n=streakSys.n=0;
    const G=glowSys.b,S=smokeSys.b,K=streakSys.b;
    const pushGlow=(x,y,z,size,rot,r,g,b,a,tile)=>{
      if(glowSys.n>=glowSys.cap)return;const n=glowSys.n++;
      G.iPos[n*3]=x;G.iPos[n*3+1]=y;G.iPos[n*3+2]=z;G.iSize[n]=size;G.iRot[n]=rot;
      G.iColor[n*4]=r;G.iColor[n*4+1]=g;G.iColor[n*4+2]=b;G.iColor[n*4+3]=a;G.iTile[n]=tile;
    };
    const pushStreak=(x,y,z,tx,ty,tz,w,r,g,b,a)=>{
      if(streakSys.n>=streakSys.cap)return;const n=streakSys.n++;
      K.iPos.set([x,y,z],n*3);K.iTail.set([tx,ty,tz],n*3);K.iWidth[n]=w;K.iColor.set([r,g,b,a],n*4);
    };
    camera.getWorldDirection(camFwd);
    const cam=camera.position,smokes=[];
    for(const p of parts){
      if(p.delay>0)continue;
      const t=p.age/p.life;
      switch(p.kind){
        case 'fire':{const r=p.r0+(p.r1-p.r0)*easeOut(t),c=palAt(p.pal,Math.pow(t,.8)*p.heat);pushGlow(p.x,p.y,p.z,r*2,p.rot,...c,Math.pow(1-t,1.3),2);break}
        case 'flash':{const c=palAt(p.pal,.02);pushGlow(p.x,p.y,p.z,p.size*(.5+t*.9),0,...c,Math.pow(1-t,2),3);break}
        case 'ring':{const r=p.r0+(p.r1-p.r0)*easeOutCubic(t),c=palAt(p.pal,.15);pushGlow(p.x,p.y,p.z,r*2,0,...c,Math.pow(1-t,1.5)*.7,1);break}
        case 'ember':{const c=palAt(p.pal,.3),f=.6+.4*Math.sin(clock*25+p.ph);pushGlow(p.x,p.y,p.z,p.r*4,0,...c,(1-t)*f,0);break}
        case 'debris':{
          const heat=Math.max(0,1-t*2.5),c=palAt(p.pal,.35);
          if(heat>0)pushGlow(p.x,p.y,p.z,4*p.s*U,0,...c,heat*.8,0);
          paint.setRGB(.24+.7*heat*c[0],.22+.5*heat*c[1],.21+.3*heat*c[2]);
          part('cut',paint.getHex(),V(p.x,p.y,p.z),p.size,p.q);
          break;
        }
        case 'spark':{const c=palAt(p.pal,t*.6);pushStreak(p.x,p.y,p.z,p.x-p.vx*.03,p.y-p.vy*.03,p.z-p.vz*.03,p.w*(1-t*.5),...c,1-t);break}
        case 'smoke':{
          // Wreck smoke swells in softly and lingers before it thins.
          const r=p.r0+(p.r1-p.r0)*easeOutCubic(t),a=(p.wreck?Math.min(1,t/.15)*Math.pow(1-t,1.1):Math.min(1,t/.06)*Math.pow(1-t,1.3))*p.peak;
          smokes.push({p,r,a,t,d:(p.x-cam.x)*camFwd.x+(p.y-cam.y)*camFwd.y+(p.z-cam.z)*camFwd.z});
          break;
        }
      }
    }
    smokes.sort((a,b)=>b.d-a.d);
    for(const s of smokes){
      if(smokeSys.n>=smokeSys.cap)break;
      // Blast smoke goes from soot black to grey; wreck smoke from dark to pale grey.
      const p=s.p,n=smokeSys.n++,g=p.wreck?.38+.5*Math.min(1,s.t*2):.16+.36*Math.min(1,s.t*1.6);
      S.iPos[n*3]=p.x;S.iPos[n*3+1]=p.y;S.iPos[n*3+2]=p.z;S.iSize[n]=s.r*2.6;S.iRot[n]=p.rot;
      S.iColor[n*4]=g;S.iColor[n*4+1]=g*.97;S.iColor[n*4+2]=g*.95;S.iColor[n*4+3]=s.a;S.iTile[n]=p.tile;
    }
    finish(glowSys);finish(smokeSys);finish(streakSys);
    flashes.forEach((F,i)=>{
      const l=F.lamps[0],k=l.intensity*.25;
      lightUniforms.uLP.value[i].copy(l.position);lightUniforms.uLC.value[i].set(l.color.r*k,l.color.g*k,l.color.b*k);
    });
    tmp.copy(keyLight).transformDirection(camera.matrixWorldInverse);
    smokeMat.uniforms.uLight.value.set(tmp.x,tmp.y).normalize();
  }
  // The same arc as the missile drawn on the overlay.
  function missileAt(f){
    const from=f.from3||muzzle(f.x,f.y),to=onPath(f.target.d),u=1-f.life/f.max;
    return offset(lerp(from,to,u),0,4*(40+from.distanceTo(to)*.15)*u*(1-u),0);
  }

  function shot(g,f,p){
    const from=f.from3||muzzle(f.x,f.y),to=onPath(f.target.d);
    if(f.kind==='bullet'){
      const at=u=>project(lerp(from,to,u));
      const a=at(Math.max(0,p-.3)),b=at(p),w=clamp(b.scale*3,1.5,6)*(1+.25*(f.level-1));
      if(p<.32){const m=at(0);glow(g,m.x,m.y,clamp(m.scale*14,8,30),'#89ffdfdc')}
      glow(g,b.x,b.y,w*3,'#32ffb5b0');
      line(g,'#00cb97',a.x,a.y,b.x,b.y,w);
      line(g,'#ecfffc',a.x,a.y,b.x,b.y,w*.45);
    }else{
      // The smoke trail is made of 3D particles. Only the warhead is painted here.
      const q=project(missileAt(f)),k=clamp(q.scale*5,2.5,10)*(1+.17*(f.level-1));
      glow(g,q.x,q.y,k*3,'#ff8533cc');
      disc(g,f.level===maxLevel?'#fff18f':'#ffffff',q.x,q.y,k*.8,'#ff6923',1.2);
    }
  }
  function flash(g,f){
    const p=1-f.life/f.max;
    if(f.kind==='bullet'||f.kind==='missile')return shot(g,f,p);
    if(f.kind==='laser'){
      g.globalAlpha=1-p*p;
      const from=muzzle(f.x,f.y),to=onPath(f.target.d);
      // Extend the beam past the target to the edge of the board, as in the 2D view.
      const near=Math.max(1,Math.hypot(f.target.x-f.x,f.target.y-f.y));
      const reach=clamp(Math.hypot(f.tx-f.x,f.ty-f.y)/near,1,60);
      const a=project(from),b=project(from.clone().addScaledVector(delta(from,to),reach));
      const width=(1-.6*p)*clamp(a.scale*1.2,.6,2.4);
      line(g,'#9e56ff55',a.x,a.y,b.x,b.y,16*width*f.level);
      line(g,'#b153ff99',a.x,a.y,b.x,b.y,7*width);
      line(g,'#dc86ff',a.x,a.y,b.x,b.y,4*width);
      line(g,'#fffaff',a.x,a.y,b.x,b.y,1.6*width);
      glow(g,a.x,a.y,15,'#dc79ffde');
    }else if(f.kind==='cash'){
      g.globalAlpha=1-p;
      const q=project(offset(spot(f.x,f.y),0,20+p*30,0));
      g.font='bold 12px monospace';g.textAlign='center';g.textBaseline='alphabetic';
      g.fillStyle=ink;g.fillText(f.text,q.x,q.y+1);
      g.fillStyle=f.color;g.fillText(f.text,q.x,q.y);
    }
    g.globalAlpha=1;
  }
  // Particles follow game time, so they pause with the game and speed up with it.
  let lastClock=clock;
  // Rebuild the moving parts each frame, render, then paint labels and effects on top.
  let lastNow=performance.now();
  function draw(g){
    const dt=clamp(clock-lastClock,0,.1);lastClock=clock;frameDt=dt;
    const now=performance.now();
    if(tour)updateTour(clamp((now-lastNow)/1000,0,.1));
    lastNow=now;
    for(const f of effects)if(!seen.has(f)){seen.add(f);spawn(f)}
    for(const f of effects)if(f.kind==='missile'&&(f.puff=(f.puff||0)-dt)<=0){f.puff=.025;puff(missileAt(f),1.2)}
    step3D(dt);
    for(const mesh of pools.values())if(!mesh.userData.fixed)mesh.count=0;
    layer=traffic;
    // Rings of light run across each gate's film: outward from the entrance's
    // centre, inward to the exit's. Each fades as it nears the far edge.
    for(const gate of gates)for(let k=0;k<3;k++){
      const {p,out,q,sign}=gate,color=gateColor(gate);
      let u=(clock*.45+k/3)%1;if(sign<0)u=1-u;
      const r=GATE.r*(.12+.8*u),lift=GATE.r*PUFF*1.4*Math.pow(Math.max(1-(.12+.8*u)**2,0),.4);
      const fade=sign>0?1-u:u;
      part('ring',tint(theme.scene.gate.dim,color,.25+.75*fade),p.clone().addScaledVector(out,lift+.3),V(r,r,r*.6),q,light);
    }
    for(const gate of gates)part('ball',gateColor(gate),gate.p.clone().addScaledVector(gate.out,GATE.r*PUFF*1.4+.6),V(2.4,2.4,2.4).multiplyScalar(1+.25*Math.sin(clock*4)),identity,light);
    for(const [s,p] of pads){
      // The deck's rim: a slow breath of light on empty pads, steady under a tower.
      const breath=.5+.5*Math.sin(clock*2.4-p.x*.01);
      part('ring',s.tower?theme.scene.pad.busy:tint(...theme.scene.pad.idle,breath),offset(p,0,1.2,0),V(PAD.r+.35,PAD.r+.35,PAD.r*1.4),hexFlat,light);
      if(s.tower)tower(p,s,s.tower);
      else if(s===hover&&!selected&&money>=types[choice].price)tower(p,s,{id:choice,level:1,cooldown:0});
      else if(s===hover)ring(offset(p,0,3,0),Y,13,theme.scene.pad.hover);
    }
    // A defeated unit remains visible until its final projectile arrives.
    const shown=new Set(enemies);
    for(const f of effects)if(f.hits)for(const h of f.hits)if(h.lethal)shown.add(h.enemy);
    const bars=[...shown].map(e=>[e,drone(e)]);
    build3D();
    for(const mesh of pools.values())if(!mesh.userData.fixed){
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
    layer=scene;
    // Moving parts first, so the glass pipes and crystals blend over them. Fire and smoke last.
    renderer.clear();
    skyCamera.quaternion.copy(camera.quaternion);
    skyCamera.aspect=camera.aspect;skyCamera.updateProjectionMatrix();
    renderer.render(skyScene,skyCamera);
    renderer.render(traffic,camera);
    renderer.render(scene,camera);
    renderer.render(fx,camera);

    g.clearRect(0,0,w,h);
    points.clear();
    for(const [s,p] of pads)points.set(s,project(p));
    const preview=selected||hover;
    if(preview){
      const t=preview.tower,k=types[t?t.id:choice];
      rangeRing(g,preview,k.range+(t?t.level-1:0)*10,k.color);
    }
    for(const [s,q] of points)if(selected===s||hover===s&&s.tower)brackets(g,q);
    labels(g);
    for(const [e,pos] of bars){
      const r=enemyRadius(e),q=project(offset(pos,0,r+(e.boss?16:10),0));
      const half=clamp(q.scale*(r+2),6,44);
      rect(g,ink,q.x-half-1,q.y-2,2*half+2,4);
      rect(g,enemyColor(e),q.x-half,q.y-1,2*half*e.displayHp/e.max,2);
    }
    for(const f of effects)flash(g,f);
  }
  return {draw,resize,release,retheme};
}
