import { EventEmitter } from 'node:events';
import { XboxChatSocket } from './xbox-chat-socket.js';
import { readXboxSocial } from './xbox-native-social.js';
import type { XboxPartyState } from '../shared/types.js';
import type { XboxGameActivity } from '../shared/xbox-social.js';

type Connection={binary:string;account:string};
export type PartyMember={xuid:string;role:string|null};
export type PartyState=XboxPartyState;
type Document={id:string;members:PartyMember[];transportResponse:string|null;joinability:string|null;owner:string|null};
export const JOINABILITY=['inviteOnly','followedByMembers'] as const;
const string=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const xuid=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v)&&BigInt(v)<=18446744073709551615n;
const same=(a:Connection|undefined,b:Connection|undefined)=>Boolean(a&&b&&a.account===b.account&&a.binary===b.binary);
function document(value:unknown):Document {
  const v=value as Document;
  if(!v || !string(v.id,128) || !/^[A-Za-z0-9_-]+$/.test(v.id) || !Array.isArray(v.members) || v.members.length>128
    || !v.members.every(m=>m&&xuid(m.xuid)&&(m.role===null||string(m.role,64))) || new Set(v.members.map(m=>m.xuid)).size!==v.members.length
    || (v.transportResponse!==null && (typeof v.transportResponse!=='string'||v.transportResponse.length>128*1024)))throw Error('Invalid Xbox party response.');
  // Older backends omit these; they are display hints, so anything unexpected reads as unknown.
  const joinability=string(v.joinability,64)?v.joinability:null, owner=xuid(v.owner)?v.owner:null;
  return {id:v.id,members:v.members.map(({xuid,role})=>({xuid,role})),transportResponse:v.transportResponse,joinability,owner};
}
const details=(d:Document)=>({members:d.members,joinability:d.joinability,owner:d.owner});
function leads(state:PartyState):boolean{
  return Boolean(state.selfXuid&&(state.owner===state.selfXuid||state.members.some(m=>m.xuid===state.selfXuid&&m.role==='owner')));
}

/** Owns only parties explicitly started or joined in this Nexus session. */
const gameTitle=(value:unknown):value is string=>typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)&&Number(value)<=0xffffffff;

export class XboxParty extends EventEmitter {
  private state:PartyState={phase:'idle',members:[]};
  private generation=0;
  private readonly controllers=new Set<AbortController>();
  private bound?:Connection;
  private readonly chat:XboxChatSocket;
  private starting?:Promise<{id:string;answer:unknown}>;
  private leaving?:Promise<void>;
  constructor(private readonly connection:()=>Connection|undefined,private readonly read=readXboxSocial,chat?:XboxChatSocket){
    super();this.chat=chat??new XboxChatSocket(connection);
    this.chat.on('party-changed',event=>{if(event.partyId===this.state.id)void this.refresh().catch(()=>{});});
    this.chat.on('party-removed',()=>{this.clear();this.publish({phase:'error',members:[],error:'You were removed from the Xbox party.'});});
    this.chat.on('disconnected',()=>{
      if(this.state.phase==='connected')this.publish({...this.state,phase:'error',error:'Xbox party notifications disconnected. Leave and reconnect.'});
    });
  }
  get current():PartyState{return this.bound&&!same(this.bound,this.connection())?{phase:'idle',members:[]}:structuredClone(this.state);}
  get active():boolean{const phase=this.current.phase;return phase==='connecting'||phase==='connected'||phase==='leaving';}
  private publish(state:PartyState):void{this.state=state;this.emit('state',this.current);}
  private async rpc(operation:string,fields:Record<string,unknown>={}):Promise<any>{
    const connection=this.connection();if(!connection)throw Error('Sign in to use Xbox voice parties.');
    if(this.bound&&!same(this.bound,connection))throw Error('Xbox account or backend changed. Reconnect your party.');
    const controller=new AbortController();this.controllers.add(controller);
    try{
      const output=await this.read(connection.binary,['party'],JSON.stringify({account:connection.account,operation,...fields}),controller.signal);
      controller.signal.throwIfAborted();
      if(output.length>2*1024*1024 || !same(this.connection(),connection))throw Error('Xbox party account changed or response is invalid.');
      const value=JSON.parse(output);
      if(value.schema!==1 || value.kind!=='party' || value.account!==connection.account || value.operation!==operation)throw Error('Xbox party response has the wrong account or operation.');
      return value.result;
    }finally{this.controllers.delete(controller);}
  }
  async start(offer:string,partyId?:string):Promise<{id:string;answer:unknown}>{
    return this.begin(offer,partyId);
  }
  async accept(offer:string,inviteId:string):Promise<{id:string;answer:unknown}>{
    const context=this.connection(),generation=this.generation;
    if((await this.activeParties()).length)throw Error('Leave the Xbox party active on your account before accepting another invitation.');
    if(!same(context,this.connection())||generation!==this.generation)throw Error('Xbox party account changed. Select the invitation again.');
    return this.begin(offer,undefined,inviteId);
  }
  private async begin(offer:string,partyId?:string,inviteId?:string):Promise<{id:string;answer:unknown}>{
    if(this.bound&&!same(this.bound,this.connection()))this.clear();
    if(this.active || this.state.id)throw Error('Leave the existing Xbox party before connecting another one.');
    if(typeof offer!=='string' || !offer.length || offer.length>128*1024 || partyId!==undefined&&(!string(partyId,128)||!/^[A-Za-z0-9_-]+$/.test(partyId)))throw Error('Invalid party connection offer.');
    const job=this.connect(offer,partyId,inviteId);this.starting=job;
    try{return await job;}finally{if(this.starting===job)this.starting=undefined;}
  }
  private async connect(offer:string,partyId?:string,inviteId?:string):Promise<{id:string;answer:unknown}>{
    const context=this.connection();if(!context)throw Error('Sign in to use Xbox voice parties.');
    const generation=++this.generation;this.bound={...context};
    this.publish({phase:'connecting',members:[]});
    try{
      const identity=await this.chat.connect();
      if(generation!==this.generation)throw Error('Party connection cancelled.');
      let result=document(await this.rpc(inviteId?'accept-invite':partyId?'join':'create',{offer,partyId,inviteId,connectionId:identity.connectionId,serverNonce:identity.serverNonce}));
      if(!same(context,this.connection())||generation!==this.generation&&!this.leaving)throw Error('Party connection cancelled.');
      this.publish({phase:'connecting',id:result.id,selfXuid:identity.xuid,...details(result)});
      if(generation!==this.generation)throw Error('Party connection cancelled.');
      const deadline=Date.now()+30_000;
      while(!result.transportResponse && Date.now()<deadline){
        await new Promise<void>(resolve=>setTimeout(resolve,1000));
        if(generation!==this.generation)throw Error('Party connection cancelled.');
        const next=document(await this.rpc('get',{partyId:result.id}));
        if(next.id!==result.id)throw Error('Xbox returned a different party.');result=next;
      }
      if(!result.transportResponse)throw Error('Xbox did not provide a voice relay connection.');
      const answer=JSON.parse(result.transportResponse);
      if(answer.status!=='success' || answer.sdpType!=='answer' || typeof answer.sdp!=='string' || !answer.sdp.startsWith('v=0\r\n')
        || !Array.isArray(answer.iceCandidates) || answer.iceCandidates.length>128)throw Error('Xbox rejected the voice relay connection.');
      this.publish({phase:'connecting',id:result.id,selfXuid:identity.xuid,...details(result)});
      return {id:result.id,answer:{status:answer.status,sdpType:answer.sdpType,sdp:answer.sdp,iceCandidates:answer.iceCandidates}};
    }catch(error){
      if(generation===this.generation){
        const id=this.state.id;
        let retained=id;
        if(id)await this.rpc('leave',{partyId:id}).then(()=>{retained=undefined;},()=>{});
        if(generation===this.generation){this.chat.close();this.publish({phase:'error',id:retained,members:[],error:error instanceof Error?error.message:'Xbox party failed to connect.'});}
      }
      throw error;
    }
  }
  connected(id:string):void{
    if(!same(this.bound,this.connection())||this.state.phase!=='connecting'||id!==this.state.id)throw Error('This Xbox party is no longer connecting.');
    this.publish({...this.state,phase:'connected'});
  }
  async refresh():Promise<void>{
    const id=this.state.id;if(!id)return;
    const generation=this.generation;const result=document(await this.rpc('get',{partyId:id}));
    if(generation===this.generation&&result.id===id)this.publish({...this.state,...details(result)});
  }
  async voiceAllowed(xuid:string):Promise<boolean>{
    if(!/^[1-9][0-9]{0,19}$/.test(xuid)||BigInt(xuid)>18446744073709551615n)throw Error('Invalid Xbox party member.');
    const result=await this.rpc('voice-policy',{xuid});return result?.isAllowed===true;
  }
  /** Your multiplayer activity in a title, if the game published one: invites and joins go to it. */
  async gameActivity(titleId:string):Promise<XboxGameActivity|undefined>{
    if(!gameTitle(titleId))throw Error('This game has no Xbox title ID.');
    const result=await this.rpc('game-activity');
    if(!Array.isArray(result?.activities)||result.activities.length>512)throw Error('Invalid Xbox game activity response.');
    const row=result.activities.find((entry:any)=>entry?.titleId===titleId);
    if(!row)return undefined;
    const count=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=100_000?value:undefined;
    return {titleId,joinRestriction:['Public','Followed','InviteOnly'].includes(row.joinRestriction)?row.joinRestriction:undefined,currentPlayers:count(row.currentPlayers),maxPlayers:count(row.maxPlayers)};
  }
  /** Invites friends to your multiplayer activity in a title; Xbox refuses when there is none. */
  async gameInvite(titleId:string,xuids:string[]):Promise<void>{
    if(!gameTitle(titleId))throw Error('This game has no Xbox title ID.');
    const users=[...new Set(xuids)];
    if(!users.length||users.length>16||!users.every(user=>typeof user==='string'&&/^[1-9][0-9]{0,19}$/.test(user)&&BigInt(user)<=18446744073709551615n))throw Error('Choose up to 16 friends to invite.');
    let result:any;
    try{result=await this.rpc('game-invite',{titleId,xuids:users});}
    catch(error){
      const cause=(error as {cause?:{stage?:string;status?:number}}).cause;
      if(cause?.stage==='party-http-status'&&[400,404,409].includes(cause.status??0))
        throw Error('Xbox has no joinable session of this game for you, so it can\'t send the invite. Host or join an online session in the game, then try again.',{cause});
      throw error;
    }
    if(result?.success!==true)throw Error('Xbox did not confirm the game invite.');
  }
  async activeParties():Promise<string[]>{
    const result=await this.rpc('active');
    if(!Array.isArray(result?.ids)||result.ids.length>16||!result.ids.every((id:unknown)=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error('Invalid active Xbox party response.');
    return [...new Set(result.ids)] as string[];
  }
  async leaveExisting(id:string):Promise<void>{
    const context=this.connection(),generation=this.generation;
    if(this.active||this.state.id)throw Error('Leave the party in this panel first.');
    if(typeof id!=='string'||!(await this.activeParties()).includes(id))throw Error('That Xbox party is no longer active on this account.');
    if(!same(context,this.connection())||generation!==this.generation)throw Error('Xbox party account changed. Select the party again.');
    await this.rpc('leave',{partyId:id});this.publish({phase:'idle',members:[]});
  }
  async invite(xuid:string):Promise<void>{
    if(this.state.phase!=='connected'||!this.state.id)throw Error('Connect to an Xbox party before inviting a friend.');
    if(!/^[1-9][0-9]{0,19}$/.test(xuid)||BigInt(xuid)>18446744073709551615n)throw Error('Select a player to invite.');
    await this.rpc('invite',{partyId:this.state.id,xuid});
  }
  /** Party leader only: inviteOnly, or followedByMembers (friends of members can join). */
  async setJoinability(value:string):Promise<void>{
    if(this.state.phase!=='connected'||!this.state.id)throw Error('Connect to an Xbox party before changing who can join.');
    if(!(JOINABILITY as readonly string[]).includes(value))throw Error('Choose invite only or friends can join.');
    if(!leads(this.state))throw Error('Only the party leader can change who can join.');
    const id=this.state.id,generation=this.generation;
    const result=await this.rpc('set-joinability',{partyId:id,joinability:value});
    if(generation!==this.generation||this.state.id!==id)return;
    let updated:Document|undefined;try{updated=document(result);}catch{}
    if(updated?.id===id)this.publish({...this.state,...details(updated)});else await this.refresh();
  }
  /** Party leader only: remove one other member. */
  async kick(target:string):Promise<void>{
    if(this.state.phase!=='connected'||!this.state.id)throw Error('Connect to an Xbox party before removing someone.');
    if(!xuid(target))throw Error('Select a party member to remove.');
    if(!leads(this.state))throw Error('Only the party leader can remove people.');
    if(target===this.state.selfXuid)throw Error('Use Leave to leave the party yourself.');
    if(!this.state.members.some(m=>m.xuid===target))throw Error('That player is no longer in the party.');
    const id=this.state.id,generation=this.generation;
    const result=await this.rpc('kick',{partyId:id,xuid:target});
    if(generation!==this.generation||this.state.id!==id)return;
    let updated:Document|undefined;try{updated=document(result);}catch{}
    if(updated?.id===id)this.publish({...this.state,...details(updated)});else await this.refresh();
  }
  async leave():Promise<void>{
    if(this.leaving)return this.leaving;
    const job=this.disconnect();this.leaving=job;
    try{await job;}finally{if(this.leaving===job)this.leaving=undefined;}
  }
  private async disconnect():Promise<void>{
    if(this.bound&&!same(this.bound,this.connection())){this.clear();return;}
    // Let a mutating create return its owned ID before cancelling its follow-up reads.
    const context=this.connection(),generation=++this.generation;await this.starting?.catch(()=>{});
    if(generation!==this.generation)return;
    if(!same(context,this.connection())){this.clear();return;}
    const id=this.state.id;
    this.publish({...this.state,phase:'leaving'});
    for(const controller of this.controllers)controller.abort();this.controllers.clear();
    try{
      if(id)await this.rpc('leave',{partyId:id});
      if(generation===this.generation){this.bound=undefined;this.publish({phase:'idle',members:[]});}
    }catch(error){
      if(generation===this.generation)this.publish({phase:'error',id,members:[],error:'Xbox could not confirm that you left the party. Retry Leave.'});
      throw error;
    }finally{if(generation===this.generation)this.chat.close();}
  }
  clear():void{
    this.generation++;for(const controller of this.controllers)controller.abort();this.controllers.clear();
    this.chat.close();this.bound=undefined;this.publish({phase:'idle',members:[]});
  }
  suspend():void{
    this.generation++;for(const controller of this.controllers)controller.abort();this.controllers.clear();this.chat.close();
    if(this.state.id)this.publish({...this.state,phase:'error',error:'Xbox account is unavailable. Restore sign-in, then leave or reconnect the party.'});
    else this.publish({phase:'idle',members:[]});
  }
}
