// The optional Vosk assets live on the same server as the game. No audio uploads.
class LocalVoice {
  static supported=!!(window.AudioWorkletNode&&navigator.mediaDevices?.getUserMedia);
  static grammar(paused){
    if(paused)return JSON.stringify(['resume','continue','stop listening','[unk]']);
    const phrases=['start wave','start the wave','pause','resume','continue',
      'normal','normal speed','double','double speed','triple','triple speed',
      'stop listening','[unk]'];
    for(const verb of ['gun','cannon','laser','upgrade','sell'])
      for(const zone of ['alpha','bravo','charlie','delta','echo'])
        for(const number of ['one','two','three','four'])
          phrases.push([verb,zone,number].join(' '));
    // A nasal ending on "one" can match "wang". Only allow it in a slot.
    for(const phrase of phrases.filter(p=>p.endsWith(' one')))
      phrases.push(phrase.slice(0,-3)+'wang');
    return JSON.stringify(phrases);
  }
  static async loadLibrary(){
    if(window.Vosk)return;
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='voice-assets/vosk.js';
      script.onload=resolve;
      script.onerror=reject;
      document.head.append(script);
    });
  }
  async open(onError){
    this.onError=onError;
    this.context=new AudioContext({sampleRate:16000});
    await this.context.resume();
    if(this.closed)return;
    await Promise.all([LocalVoice.loadLibrary(),this.context.audioWorklet.addModule('voice-input.js')]);
    if(this.closed)return;
    this.model=new Vosk.Model(new URL('voice-assets/en-0.15.tar.gz',location.href).href,-1);
    this.model.on('error',()=>{if(!this.closed)onError('model')});
    await new Promise((resolve,reject)=>{
      // The first Pages visit downloads the 41 MB model over the network.
      const timer=setTimeout(reject,120000);
      this.model.on('load',message=>{
        clearTimeout(timer);
        if(message.result)resolve();else reject();
      });
    });
    if(this.closed)return;
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}
    });
    if(this.closed){stream.getTracks().forEach(t=>t.stop());return}
    this.stream=stream;
    this.track=stream.getAudioTracks()[0];
    this.track.onended=()=>onError('audio-capture');
    this.node=new AudioWorkletNode(this.context,'voice-input');
    this.node.onprocessorerror=()=>onError('model');
    this.node.port.onmessage=({data})=>this.decoder?.acceptWaveformFloat(data,this.context.sampleRate);
    this.source=this.context.createMediaStreamSource(stream);
    this.source.connect(this.node).connect(this.context.destination);
  }
  listen(onPartial,onFinal,paused){
    const decoder=new this.model.KaldiRecognizer(this.context.sampleRate,LocalVoice.grammar(paused));
    this.paused=paused;
    this.decoder=decoder;
    decoder.setWords(true);
    this.track.enabled=true;
    decoder.on('error',()=>{if(this.decoder===decoder)this.onError('model')});
    decoder.on('partialresult',({result})=>{
      if(this.decoder!==decoder)return;
      this.receiving=!!result.partial;
      if(result.partial)onPartial(result.partial);
    });
    decoder.on('result',({result})=>{
      if(this.decoder!==decoder||!result.text)return;
      const text=result.text.replace(/\b(alpha|bravo|charlie|delta|echo) wang$/,'$1 one');
      const uncertain=result.result?.some(({conf})=>conf<(text.startsWith('sell ')?0.75:0.4));
      onFinal(text,uncertain);
    });
  }
  pause(){
    this.receiving=false;
    if(this.track)this.track.enabled=false;
    this.decoder?.remove();
    this.decoder=null;
  }
  close(){
    this.closed=true;
    this.pause();
    this.stream?.getTracks().forEach(t=>t.stop());
    this.source?.disconnect();
    this.node?.disconnect();
    this.node?.port.close();
    this.context?.close();
    this.model?.terminate();
  }
}
