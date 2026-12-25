import type { XboxVoiceApi } from '../shared/types';

export type VoiceState={connected:boolean;muted:boolean;audioBlocked:boolean;error?:string;levels?:Record<string,number>;bands?:Record<string,string>};

/** RMS of an analyser's current window mapped to 0 (silent) .. 4 (loud). */
export function meterLevel(samples:Float32Array):number{
  let sum=0;for(const value of samples)sum+=value*value;
  const rms=Math.sqrt(sum/Math.max(1,samples.length));
  return rms<0.012?0:rms<0.03?1:rms<0.06?2:rms<0.11?3:4;
}
/** Twelve log-spaced voice bands, about 90 Hz to 4 kHz, as digits 0-9 from an analyser's byte spectrum (-100 to -30 dB). */
export function voiceBands(spectrum:Uint8Array,sampleRate:number):string{
  const binHz=sampleRate/(spectrum.length*2);let text='';
  for(let band=0;band<12;band++){
    const from=Math.max(1,Math.floor(90*(4000/90)**(band/12)/binHz));const to=Math.max(from+1,Math.floor(90*(4000/90)**((band+1)/12)/binHz));
    let peak=0;for(let bin=from;bin<to&&bin<spectrum.length;bin++)peak=Math.max(peak,spectrum[bin]);
    text+=String(Math.min(9,Math.round(Math.max(0,peak-90)/165*9)));
  }
  return text;
}
type Peer={mid:string;allowed:boolean;muted:boolean;privacyVersion:number};
const validXuid=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v)&&BigInt(v)<=18446744073709551615n;

/** Local WebRTC audio; Xbox credentials and the authenticated chat socket stay in main. */
export class XboxVoice {
  private pc?:RTCPeerConnection;
  private channel?:RTCDataChannel;
  private sender?:RTCRtpSender;
  private context?:AudioContext;
  private silence?:MediaStream;
  /** Feeds the silence track; soundboard sounds (and the mic while one plays) mix into it. */
  private mixer?:MediaStreamAudioDestinationNode;
  private micSource?:MediaStreamAudioSourceNode;
  private readonly playing=new Set<AudioBufferSourceNode>();
  private microphone?:MediaStream;
  private readonly audio=new Map<string,HTMLAudioElement>();
  /** Level meters for each remote track (by transceiver mid) and your microphone. */
  private readonly meters=new Map<string,AnalyserNode>();
  private micMeter?:{source:MediaStreamAudioSourceNode;analyser:AnalyserNode};
  private meterTimer?:ReturnType<typeof setInterval>;
  private lastLevels='{}';
  private readonly peers=new Map<string,Peer>();
  private readonly mutedPeers=new Set<string>();
  private timer?:ReturnType<typeof setTimeout>;
  private privacyTimer?:ReturnType<typeof setInterval>;
  private generation=0;
  private microphoneVersion=0;
  private partyId?:string;
  private relayConnected=false;
  private confirming=false;
  private state:VoiceState={connected:false,muted:true,audioBlocked:false};
  constructor(private readonly api:XboxVoiceApi,private readonly changed:(state:VoiceState)=>void){}
  private update(patch:Partial<VoiceState>):void{this.state={...this.state,...patch};this.changed({...this.state});}
  private send(type:string,content:Record<string,unknown>):void{
    if(this.channel?.readyState==='open')this.channel.send(JSON.stringify({type,channelVersion:1,contentMessage:JSON.stringify(content)}));
  }
  private applyPeer(xuid:string):void{
    const peer=this.peers.get(xuid);if(!peer)return;
    const blocked=!peer.allowed,muted=blocked||peer.muted;
    this.send('BlockState',{messageVersion:1,blocked,xuid});this.send('MuteState',{messageVersion:1,muted,xuid});
    const transceiver=this.pc?.getTransceivers().find(t=>t.mid===peer.mid);
    if(transceiver && transceiver.receiver.track.kind==='audio')transceiver.receiver.track.enabled=!muted;
  }
  private async privacy(xuid:string):Promise<void>{
    const peer=this.peers.get(xuid);if(!peer)return;
    const generation=this.generation,version=++peer.privacyVersion;peer.allowed=false;this.applyPeer(xuid);
    const allowed=await this.api.xboxVoiceAllowed(xuid).catch(()=>false);
    if(generation!==this.generation||this.peers.get(xuid)!==peer||version!==peer.privacyVersion)return;
    peer.allowed=allowed;this.applyPeer(xuid);
  }
  mutePeer(xuid:string,muted:boolean):void{if(muted)this.mutedPeers.add(xuid);else this.mutedPeers.delete(xuid);const peer=this.peers.get(xuid);if(peer){peer.muted=muted;this.applyPeer(xuid);}}
  private async complete(generation:number):Promise<void>{
    if(generation!==this.generation||!this.partyId||this.confirming||!this.relayConnected||this.pc?.connectionState!=='connected'||this.channel?.readyState!=='open')return;
    this.confirming=true;
    try{await this.api.confirmXboxParty(this.partyId);if(generation!==this.generation)return;
      clearTimeout(this.timer);this.update({connected:true});
    }catch{await this.failed(generation,'Xbox could not confirm the party connection.');}
  }
  async start(partyId?:string):Promise<void>{
    return this.connect(partyId);
  }
  async accept(inviteId:string):Promise<void>{return this.connect(undefined,inviteId);}
  private async connect(partyId?:string,inviteId?:string):Promise<void>{
    this.closeMedia();const generation=this.generation;
    this.update({connected:false,muted:true,error:undefined,audioBlocked:false});
    try{
      const pc=new RTCPeerConnection({});this.pc=pc;
      this.context=new AudioContext();this.mixer=this.context.createMediaStreamDestination();this.silence=this.mixer.stream;
      const channel=pc.createDataChannel('control',{ordered:true,protocol:'controlV1'});this.channel=channel;
      channel.onopen=()=>{if(generation!==this.generation)return;this.send('SessionConfiguration',{messageVersion:1,useSessionDocumentForPrivacy:false});void this.complete(generation);};
      channel.onclose=()=>{if(generation===this.generation)void this.failed(generation,'Xbox party audio disconnected.');};
      channel.onmessage=event=>{
        if(generation!==this.generation||typeof event.data!=='string'||event.data.length>256*1024)return;
        try{
          const message=JSON.parse(event.data);if(message.channelVersion!==1)return;
          if(!['RelayConnectionState','PeerAdded','PeerRemoved','PrivacyChanged','CleanDisconnect'].includes(message.type))return;
          const content=JSON.parse(message.contentMessage);
          if(message.type==='RelayConnectionState'){
            this.relayConnected=content.state==='Connected';void this.complete(generation);
            if(!this.relayConnected&&this.state.connected)void this.failed(generation,'Xbox party relay disconnected.');
          }else if(message.type==='PeerAdded' && validXuid(content.xuid) && typeof content.transportSinkId==='string' && content.transportSinkId.length<=128){
            if([...this.peers.entries()].some(([id,peer])=>id!==content.xuid&&peer.mid===content.transportSinkId))throw Error('Duplicate audio transport.');
            const previous=this.peers.get(content.xuid);if(previous){previous.allowed=false;this.applyPeer(content.xuid);}
            this.peers.set(content.xuid,{mid:content.transportSinkId,allowed:false,muted:this.mutedPeers.has(content.xuid),privacyVersion:0});void this.privacy(content.xuid);
          }else if(message.type==='PeerRemoved' && validXuid(content.xuid)){
            const peer=this.peers.get(content.xuid);if(peer){peer.allowed=false;this.applyPeer(content.xuid);this.peers.delete(content.xuid);}
          }else if(message.type==='PrivacyChanged')for(const xuid of this.peers.keys())void this.privacy(xuid);
          else if(message.type==='CleanDisconnect')void this.failed(generation,'Xbox ended the party audio connection.');
        }catch{void this.failed(generation,'Xbox sent an invalid party audio message.');}
      };
      for(let i=0;i<15;i++){const t=pc.addTransceiver('audio',{direction:'recvonly'});t.receiver.track.enabled=false;}
      const outgoing=pc.addTransceiver('audio',{direction:'sendonly'});this.sender=outgoing.sender;
      await outgoing.sender.replaceTrack(this.silence.getAudioTracks()[0]);
      if(generation!==this.generation)return;
      const opus=RTCRtpSender.getCapabilities('audio')?.codecs.filter(c=>c.mimeType.toLowerCase().includes('opus'));
      if(opus?.length)outgoing.setCodecPreferences(opus);
      pc.ontrack=event=>{
        event.track.enabled=false;
        if(generation!==this.generation){event.track.stop();return;}
        const audio=document.createElement('audio');audio.autoplay=true;audio.srcObject=new MediaStream([event.track]);
        this.audio.set(event.transceiver.mid??event.track.id,audio);
        try{if(this.context){const analyser=this.context.createAnalyser();analyser.fftSize=512;this.context.createMediaStreamSource(new MediaStream([event.track])).connect(analyser);this.meters.set(event.transceiver.mid??event.track.id,analyser);this.startMeters();}}catch{/* Level meters are cosmetic. */}
        void audio.play().catch(()=>{if(generation===this.generation)this.update({audioBlocked:true});});
        for(const xuid of this.peers.keys())this.applyPeer(xuid);
      };
      pc.onconnectionstatechange=()=>{
        if(generation!==this.generation)return;
        if(pc.connectionState==='failed'||pc.connectionState==='closed')void this.failed(generation,'Xbox party audio disconnected.');
        else void this.complete(generation);
      };
      this.timer=setTimeout(()=>void this.failed(generation,'The Xbox party audio connection timed out.'),60_000);
      const description=await pc.createOffer();if(generation!==this.generation)return;
      await pc.setLocalDescription(description);if(generation!==this.generation)return;
      const bytes=crypto.getRandomValues(new Uint8Array(16));const cv=btoa(String.fromCharCode(...bytes)).replace(/=/g,'')+'.0';
      const offer=JSON.stringify({messageType:'transportConnectionRequestMessage',sdp:pc.localDescription!.sdp,cv,configuration:{control:{minVersion:1,maxVersion:1}}});
      const result=await (inviteId?this.api.acceptXboxPartyInvite(offer,inviteId):this.api.startXboxParty(offer,partyId));if(generation!==this.generation)return;
      this.partyId=result.id;
      await pc.setRemoteDescription({type:result.answer.sdpType,sdp:result.answer.sdp});
      if(generation!==this.generation)return;
      for(const candidate of result.answer.iceCandidates){await pc.addIceCandidate({...candidate,candidate:candidate.candidate==='a=end-of-candidates'?'':candidate.candidate});if(generation!==this.generation)return;}
      this.privacyTimer=setInterval(()=>{for(const xuid of this.peers.keys())void this.privacy(xuid);},60_000);
      void this.complete(generation);
    }catch(error){await this.failed(generation,error instanceof Error?error.message:'Xbox party audio could not connect.');throw error;}
  }
  async setMuted(muted:boolean):Promise<void>{
    const version=++this.microphoneVersion;
    if(muted){this.stopMicMeter();this.microphone?.getTracks().forEach(t=>t.stop());this.microphone=undefined;this.micSource?.disconnect();this.micSource=undefined;
      await this.sender?.replaceTrack(this.silence?.getAudioTracks()[0]??null);if(version===this.microphoneVersion)this.update({muted:true});return;}
    if(!this.state.connected||!this.sender)throw Error('Connect a party before enabling the microphone.');
    const generation=this.generation;await this.api.allowXboxMicrophone();
    if(generation!==this.generation||version!==this.microphoneVersion||!this.sender)throw Error('The party disconnected before microphone capture started.');
    const microphone=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
    try{
      if(generation!==this.generation||version!==this.microphoneVersion||!this.sender)throw Error('The party disconnected before microphone capture started.');
      await this.sender.replaceTrack(microphone.getAudioTracks()[0]);
      if(generation!==this.generation||version!==this.microphoneVersion)throw Error('The party disconnected while enabling the microphone.');
      this.microphone?.getTracks().forEach(t=>t.stop());this.microphone=microphone;this.update({muted:false});
      this.stopMicMeter();try{if(this.context){const analyser=this.context.createAnalyser();analyser.fftSize=512;const source=this.context.createMediaStreamSource(microphone);source.connect(analyser);this.micMeter={source,analyser};this.startMeters();}}catch{/* Level meters are cosmetic. */}
      if(this.playing.size)await this.route();
    }catch(error){microphone.getTracks().forEach(t=>t.stop());throw error;}
  }
  /** Plays a sound to the party and locally: mono samples rendered at the context's rate, or an encoded audio file. */
  async playSound(sound:{render:(rate:number)=>Float32Array}|{data:ArrayBuffer},volume=0.8):Promise<void>{
    const context=this.context,mixer=this.mixer,generation=this.generation;
    if(!this.state.connected||!context||!mixer||!this.sender)throw Error('Join a party to use the soundboard.');
    if(this.playing.size>=3)throw Error('Wait for a sound to finish first.');
    if(context.state!=='running')await context.resume().catch(()=>{});
    let buffer:AudioBuffer;
    if('render' in sound){const samples=sound.render(context.sampleRate);buffer=context.createBuffer(1,samples.length,context.sampleRate);buffer.getChannelData(0).set(samples);}
    else try{buffer=await context.decodeAudioData(sound.data);}catch{throw Error('That sound could not be played.');}
    if(generation!==this.generation||this.context!==context)return;
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=buffer;gain.gain.value=Math.min(1,Math.max(0,volume));source.connect(gain);gain.connect(mixer);gain.connect(context.destination);
    this.playing.add(source);
    source.onended=()=>{gain.disconnect();if(this.playing.delete(source)&&generation===this.generation&&!this.playing.size)void this.route().catch(()=>{});};
    try{await this.route();}catch(error){this.playing.delete(source);gain.disconnect();throw error;}
    source.start();source.stop(context.currentTime+Math.min(buffer.duration,15));
  }
  /** While a sound plays the mic goes through the mixer; otherwise the raw mic track (or silence) is sent. */
  private async route():Promise<void>{
    const microphone=this.microphone,track=microphone?.getAudioTracks()[0];
    if(this.playing.size&&microphone&&track&&this.context&&this.mixer){
      if(!this.micSource){this.micSource=this.context.createMediaStreamSource(microphone);this.micSource.connect(this.mixer);}
      await this.sender?.replaceTrack(this.silence?.getAudioTracks()[0]??null);
    }else{
      this.micSource?.disconnect();this.micSource=undefined;
      await this.sender?.replaceTrack(track??this.silence?.getAudioTracks()[0]??null);
    }
  }
  private stopMicMeter():void{this.micMeter?.source.disconnect();this.micMeter=undefined;}
  private startMeters():void{
    if(this.meterTimer)return;
    const buffer=new Float32Array(512);const spectrum=new Uint8Array(256);
    const read=(analyser:AnalyserNode)=>{analyser.getFloatTimeDomainData(buffer);return meterLevel(buffer);};
    // Bands only for whoever is talking: the radial visualizer around their picture, yours included.
    const bandsOf=(analyser:AnalyserNode)=>{analyser.getByteFrequencyData(spectrum);return voiceBands(spectrum,analyser.context.sampleRate);};
    this.meterTimer=setInterval(()=>{
      const levels:Record<string,number>={};const bands:Record<string,string>={};
      for(const [xuid,peer] of this.peers){const analyser=this.meters.get(peer.mid);if(analyser&&peer.allowed&&!peer.muted){const level=read(analyser);if(level){levels[xuid]=level;bands[xuid]=bandsOf(analyser);}}}
      if(this.micMeter&&!this.state.muted){const level=read(this.micMeter.analyser);if(level){levels.self=level;bands.self=bandsOf(this.micMeter.analyser);}}
      const key=JSON.stringify([levels,bands]);if(key===this.lastLevels)return;
      this.lastLevels=key;this.update({levels:Object.keys(levels).length?levels:undefined,bands:Object.keys(bands).length?bands:undefined});
    },80);
  }
  async resumeAudio():Promise<void>{
    await this.context?.resume();await Promise.all([...this.audio.values()].map(audio=>audio.play()));this.update({audioBlocked:false});
  }
  private async failed(generation:number,error:string):Promise<void>{
    if(generation!==this.generation)return;this.closeMedia();this.update({connected:false,muted:true,error});
    await this.api.leaveXboxParty().catch(()=>{});
  }
  closeMedia():void{
    this.state={...this.state,connected:false,muted:true};
    this.generation++;this.microphoneVersion++;clearTimeout(this.timer);clearInterval(this.privacyTimer);
    clearInterval(this.meterTimer);this.meterTimer=undefined;this.meters.clear();this.stopMicMeter();this.lastLevels='{}';delete this.state.levels;delete this.state.bands;
    this.microphone?.getTracks().forEach(t=>t.stop());this.microphone=undefined;
    for(const source of this.playing){source.onended=null;try{source.stop();}catch{}}this.playing.clear();
    this.micSource?.disconnect();this.micSource=undefined;this.mixer=undefined;
    this.silence?.getTracks().forEach(t=>t.stop());this.silence=undefined;
    for(const audio of this.audio.values()){audio.pause();audio.srcObject=null;}this.audio.clear();this.peers.clear();this.mutedPeers.clear();
    this.channel?.close();this.channel=undefined;this.pc?.close();this.pc=undefined;this.sender=undefined;
    void this.context?.close().catch(()=>{});this.context=undefined;this.partyId=undefined;this.relayConnected=false;this.confirming=false;
  }
  async leave():Promise<void>{this.closeMedia();this.update({connected:false,muted:true});await this.api.leaveXboxParty();}
}
