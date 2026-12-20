'use strict';
// Explosion sounds synthesized from filtered noise, after GUNSHIP - KUROBE
// (some024/kurobe-audio.js). Each kind keeps a few variants so repeats differ.
class BlastAudio {
  constructor(ctx){
    this.ctx=ctx;
    this.active=0;
    this.last={};
    // A compressor keeps a chain of blasts from clipping.
    this.out=ctx.createGain();
    this.out.gain.value=.55;
    const limit=ctx.createDynamicsCompressor();
    limit.threshold.value=-14;limit.ratio.value=8;limit.attack.value=.002;limit.release.value=.25;
    this.out.connect(limit).connect(ctx.destination);
    const variants=make=>Array.from({length:3},()=>make.call(this));
    this.sounds={
      small:variants(this.small),
      ground:variants(this.ground),
      large:variants(this.large)
    };
  }
  // kind: kill (normal unit), heavy (tank), missile, boss, core. pan: -1 to 1.
  play(kind,pan=0,level=1){
    const c=this.ctx;
    if(c.state!=='running')return;
    // Merge blasts of one kind that land within 45 ms, and cap the voices.
    if(c.currentTime-(this.last[kind]??-1)<.045||this.active>=8)return;
    this.last[kind]=c.currentTime;
    const [set,pitch,volume]={
      kill:['small',1.08,.55],
      heavy:['small',.84,.75],
      missile:['small',.92,.5],
      boss:['large',1,1],
      core:['ground',1,.85]
    }[kind];
    const list=this.sounds[set];
    const source=c.createBufferSource(),gain=c.createGain(),panner=c.createStereoPanner();
    source.buffer=list[Math.floor(Math.random()*list.length)];
    source.playbackRate.value=(.95+.1*Math.random())*pitch;
    gain.gain.value=volume*level;
    panner.pan.value=Math.max(-1,Math.min(1,pan));
    source.connect(gain).connect(panner).connect(this.out);
    this.active++;
    source.onended=()=>this.active--;
    source.start();
  }
  buffer(duration,sample){
    const c=this.ctx,rate=c.sampleRate,buffer=c.createBuffer(1,Math.ceil(duration*rate),rate);
    const data=buffer.getChannelData(0),noiseScale=Math.sqrt(rate/48000);
    const pole=hz=>1-Math.exp(-2*Math.PI*hz/rate);
    sample(data,rate,pole,()=>(Math.random()*2-1)*noiseScale);
    return buffer;
  }
  // A sharp crack, a low punch, then scattering fragments.
  small(){
    const tau=2*Math.PI,duration=.68;
    return this.buffer(duration,(data,rate,pole,noise)=>{
      const sub=pole(38),low=pole(230),mid=pole(1150),high=pole(4100);
      const bodyHz=63+Math.random()*12,scatterAt=.055+.035*Math.random();
      let subBass=0,bass=0,body=0,air=0;
      for(let i=0;i<data.length;i++){
        const t=i/rate,n=noise();
        subBass+=sub*(n-subBass);bass+=low*(n-bass);body+=mid*(n-body);air+=high*(n-air);
        const u=t-scatterAt;
        const crack=(air-body)*(4.2*Math.exp(-t/.021)+(u<0?0:1.45*Math.exp(-u/.024)));
        const punch=(.85*Math.sin(tau*bodyHz*t)+.4*Math.sin(tau*137*t))*Math.exp(-t/.052);
        const roar=4.8*(body-bass)*Math.exp(-t/.084)+7*(bass-subBass)*Math.exp(-t/.155);
        const fade=Math.min(1,t/.0008,(duration-t)/.045);
        data[i]=.95*fade*Math.tanh(crack+punch+roar);
      }
    });
  }
  // A heavy thud, a long rumble and falling debris.
  ground(){
    const tau=2*Math.PI,duration=1.55;
    return this.buffer(duration,(data,rate,pole,noise)=>{
      const sub=pole(32),low=pole(170),mid=pole(820),high=pole(3200);
      const bodyHz=51+Math.random()*6,dropDecay=Math.exp(-1/(rate*.012));
      let subBass=0,bass=0,body=0,air=0,debris=0,nextDrop=.14;
      for(let i=0;i<data.length;i++){
        const t=i/rate,n=noise();
        subBass+=sub*(n-subBass);bass+=low*(n-bass);body+=mid*(n-body);air+=high*(n-air);
        const thud=(.95*Math.sin(tau*bodyHz*t)+.52*Math.sin(tau*108*t))*Math.exp(-t/.088);
        const crack=3.1*(air-body)*Math.exp(-t/.034);
        const rumble=8.5*(bass-subBass)*Math.exp(-t/.37)+4.8*(body-bass)*Math.exp(-t/.15);
        if(t>=nextDrop){
          debris=(.9+Math.random()*1.8)*Math.exp(-t/.52);
          nextDrop=t+.014+Math.random()*(.045+t*.12);
        }
        debris*=dropDecay;
        const fade=Math.min(1,t/.0015,(duration-t)/.08);
        data[i]=.95*fade*Math.tanh(thud+crack+rumble+debris*(air-bass));
      }
    });
  }
  // The hull tears open, under a long, swelling roar.
  large(){
    const tau=2*Math.PI,duration=1.85;
    return this.buffer(duration,(data,rate,pole,noise)=>{
      const sub=pole(33),low=pole(205),mid=pole(970),high=pole(3600);
      const bodyHz=48+Math.random()*7;
      let subBass=0,bass=0,body=0,air=0;
      for(let i=0;i<data.length;i++){
        const t=i/rate,n=noise();
        subBass+=sub*(n-subBass);bass+=low*(n-bass);body+=mid*(n-body);air+=high*(n-air);
        const punch=(1.05*Math.sin(tau*bodyHz*t)+.56*Math.sin(tau*116*t))*Math.exp(-t/.095);
        const tear=(3.7*(air-body)+.21*Math.sin(tau*386*t)+.14*Math.sin(tau*657*t))*Math.exp(-t/.056);
        const swell=1+.26*Math.sin(tau*4.7*t)+.12*Math.sin(tau*9.3*t);
        const roar=5.8*(body-bass)*Math.exp(-t/.215)+8.3*(bass-subBass)*swell*Math.exp(-t/.43);
        const fade=Math.min(1,t/.001,(duration-t)/.09);
        data[i]=.95*fade*Math.tanh(punch+tear+roar);
      }
    });
  }
}
