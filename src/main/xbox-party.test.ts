import { EventEmitter } from 'node:events';
import { expect,it,vi } from 'vitest';
import { XboxParty } from './xbox-party.js';
class Chat extends EventEmitter {connect=vi.fn(async()=>({xuid:'1',connectionId:'c',serverNonce:'n'}));close=vi.fn();}
const answer=JSON.stringify({status:'success',sdpType:'answer',sdp:'v=0\r\n',iceCandidates:[]});
const doc=(transportResponse:string|null=answer)=>({id:'owned-party',members:[{xuid:'1',role:'owner'}],transportResponse});
function fixture(failAnswer=false,failLeave=false,state:{joinability?:string;leader?:boolean;bareReply?:boolean}={}){
  const chat=new Chat();const calls:any[]=[];
  const read=vi.fn(async(_binary:string,_args:string[],input:string|undefined)=>{
    const request=JSON.parse(input!);calls.push(request);
    if(request.operation==='leave'&&failLeave){failLeave=false;throw Error('Leave acknowledgement lost');}
    const result=request.operation==='create'?doc(failAnswer?'{}':answer):request.operation==='voice-policy'?{isAllowed:false}:{success:true};
    if(state.joinability&&['create','get','set-joinability'].includes(request.operation)){
      if(request.operation==='set-joinability')state.joinability=request.joinability;
      const led=state.leader?[{xuid:'1',role:'owner'}]:[{xuid:'2',role:'owner'},{xuid:'1',role:null}];
      Object.assign(result,{...doc(),members:led,owner:state.leader?'1':'2',joinability:state.joinability});
      if(request.operation==='set-joinability'&&state.bareReply)for(const key of Object.keys(result))delete (result as any)[key];
    }
    return JSON.stringify({schema:1,kind:'party',account:'account',operation:request.operation,result});
  });
  return {party:new XboxParty(()=>({binary:'cli',account:'account'}),read,chat as any),chat,calls};
}
it('separates party creation from verified media connection and leaves only its own party',async()=>{
  const {party,calls,chat}=fixture();const result=await party.start('offer');
  expect(party.current.phase).toBe('connecting');expect(result.id).toBe('owned-party');
  party.connected(result.id);expect(party.current.phase).toBe('connected');
  await party.leave();expect(party.current.phase).toBe('idle');expect(chat.close).toHaveBeenCalledOnce();
  expect(calls.map(c=>c.operation)).toEqual(['create','leave']);expect(calls[1].partyId).toBe('owned-party');
});
it('retains its own party after a failed leave so cleanup can be retried',async()=>{
  const {party,calls}=fixture(false,true);await party.start('offer');
  await expect(party.leave()).rejects.toThrow('acknowledgement lost');
  expect(party.current).toMatchObject({phase:'error',id:'owned-party'});
  await expect(party.start('offer')).rejects.toThrow('Leave the existing');
  await party.leave();expect(party.current).toEqual({phase:'idle',members:[]});
  expect(calls.map(c=>c.operation)).toEqual(['create','leave','leave']);
});
it('cleans up an owned allocation if the relay answer is invalid',async()=>{
  const {party,calls}=fixture(true);await expect(party.start('offer')).rejects.toThrow('rejected');
  expect(calls.map(c=>c.operation)).toEqual(['create','leave']);expect(party.current.phase).toBe('error');expect(party.current.id).toBeUndefined();
});
it('does not turn a denied voice permission into an allowed relationship or send invitations automatically',async()=>{
  const {party,calls}=fixture();expect(await party.voiceAllowed('2')).toBe(false);
  await expect(party.invite('2')).rejects.toThrow('Connect');expect(calls.map(c=>c.operation)).toEqual(['voice-policy']);
});
it('leaves an existing other-device party only after an explicit request and fresh own-account membership check',async()=>{
  const chat=new Chat(),operations:string[]=[];
  const read=async(_binary:string,_args:string[],input:string|undefined)=>{
    const request=JSON.parse(input!);operations.push(request.operation);
    return JSON.stringify({schema:1,kind:'party',account:'account',operation:request.operation,result:request.operation==='active'?{ids:['other-device-party']}:{success:true}});
  };
  const party=new XboxParty(()=>({binary:'cli',account:'account'}),read,chat as any);
  expect(await party.activeParties()).toEqual(['other-device-party']);expect(operations).toEqual(['active']);
  await expect(party.leaveExisting('unrelated')).rejects.toThrow('no longer active');expect(operations).toEqual(['active','active']);
  await party.leaveExisting('other-device-party');expect(operations).toEqual(['active','active','active','leave']);expect(chat.connect).not.toHaveBeenCalled();
});
it('waits for an in-flight create to identify its allocation before cancelling and cleaning it up',async()=>{
  const chat=new Chat(),operations:string[]=[];let release!:(value:string)=>void;
  const read=async(_binary:string,_args:string[],input:string|undefined)=>{
    const request=JSON.parse(input!);operations.push(request.operation);
    if(request.operation==='create')return await new Promise<string>(resolve=>{release=resolve;});
    return JSON.stringify({schema:1,kind:'party',account:'account',operation:request.operation,result:{success:true}});
  };
  const party=new XboxParty(()=>({binary:'cli',account:'account'}),read,chat as any);
  const start=party.start('offer');const rejected=expect(start).rejects.toThrow('cancelled');await vi.waitFor(()=>expect(operations).toEqual(['create']));
  const leaving=party.leave();release(JSON.stringify({schema:1,kind:'party',account:'account',operation:'create',result:doc()}));
  await leaving;await rejected;expect(operations).toEqual(['create','leave']);expect(party.current).toEqual({phase:'idle',members:[]});
});
it('accepts a genuine inbox party handle through the invite endpoint and never creates or sends an invitation',async()=>{
 const chat=new Chat(),requests:any[]=[];
 const read=async(_binary:string,_args:string[],input:string|undefined)=>{
  const request=JSON.parse(input!);requests.push(request);
  const result=request.operation==='active'?{ids:[]}:request.operation==='accept-invite'?doc():{success:true};
  return JSON.stringify({schema:1,kind:'party',account:'account',operation:request.operation,result});
 };
 const party=new XboxParty(()=>({binary:'cli',account:'account'}),read,chat as any);await party.accept('offer','real-inbox-handle');
 expect(requests.map(r=>r.operation)).toEqual(['active','accept-invite']);expect(requests[1]).toMatchObject({inviteId:'real-inbox-handle',connectionId:'c',serverNonce:'n'});
 await party.leave();
});

it('lets only the leader of a connected party change who can join, and publishes the new setting',async()=>{
  const {party,calls}=fixture(false,false,{joinability:'inviteOnly',leader:true});
  await expect(party.setJoinability('followedByMembers')).rejects.toThrow('Connect');
  const {id}=await party.start('offer');party.connected(id);
  expect(party.current).toMatchObject({joinability:'inviteOnly',owner:'1'});
  await expect(party.setJoinability('open')).rejects.toThrow('invite only or friends');
  await party.setJoinability('followedByMembers');
  expect(party.current.joinability).toBe('followedByMembers');
  expect(calls.at(-1)).toMatchObject({operation:'set-joinability',partyId:'owned-party',joinability:'followedByMembers'});
});
it('refuses a visibility change from a member who is not the leader without asking Xbox',async()=>{
  const {party,calls}=fixture(false,false,{joinability:'inviteOnly',leader:false});
  const {id}=await party.start('offer');party.connected(id);
  await expect(party.setJoinability('followedByMembers')).rejects.toThrow('Only the party leader');
  expect(calls.map(c=>c.operation)).toEqual(['create']);
});
it('re-reads the party when the visibility reply has no party document',async()=>{
  const {party,calls}=fixture(false,false,{joinability:'inviteOnly',leader:true,bareReply:true});
  const {id}=await party.start('offer');party.connected(id);
  await party.setJoinability('followedByMembers');
  expect(calls.map(c=>c.operation)).toEqual(['create','set-joinability','get']);
  expect(party.current.joinability).toBe('followedByMembers');
});
it('lets only the leader kick one other member and shows the party Xbox returns',async()=>{
  const chat=new Chat();const calls:any[]=[];let leader=true;
  const read=vi.fn(async(_binary:string,_args:string[],input:string|undefined)=>{
    const request=JSON.parse(input!);calls.push(request);
    const two={...doc(),members:[{xuid:'1',role:leader?'owner':null},{xuid:'2',role:leader?null:'owner'}],owner:leader?'1':'2'};
    const result=request.operation==='kick'?{...doc(),members:[{xuid:'1',role:'owner'}],owner:'1'}:two;
    return JSON.stringify({schema:1,kind:'party',account:'account',operation:request.operation,result});
  });
  const party=new XboxParty(()=>({binary:'cli',account:'account'}),read,chat as any);
  await expect(party.kick('2')).rejects.toThrow('Connect to an Xbox party');
  party.connected((await party.start('offer')).id);
  expect(party.current.members).toHaveLength(2);
  await expect(party.kick('1')).rejects.toThrow('Use Leave');
  await expect(party.kick('3')).rejects.toThrow('no longer in the party');
  await expect(party.kick('x')).rejects.toThrow('Select a party member');
  await party.kick('2');
  expect(calls.at(-1)).toMatchObject({operation:'kick',partyId:'owned-party',xuid:'2'});
  expect(party.current.members).toEqual([{xuid:'1',role:'owner'}]);
  const follower=new XboxParty(()=>({binary:'cli',account:'account'}),read,new Chat() as any);leader=false;
  follower.connected((await follower.start('offer')).id);
  await expect(follower.kick('2')).rejects.toThrow('Only the party leader');
});

it('reads your multiplayer activity in one game and invites friends to it',async()=>{
  const calls:any[]=[];let failure:Error|undefined;
  const read=vi.fn(async(_binary:string,_args:string[],input:string|undefined)=>{
    const request=JSON.parse(input!);calls.push(request);
    if(failure)throw failure;
    const result=request.operation==='game-activity'
      ?{activities:[{titleId:'99',joinRestriction:'Public'},{titleId:'1234',joinRestriction:'Followed',currentPlayers:2,maxPlayers:4},{titleId:'7',joinRestriction:'Odd',currentPlayers:-1}]}
      :{success:true};
    return JSON.stringify({schema:1,kind:'party',account:'account',operation:request.operation,result});
  });
  const party=new XboxParty(()=>({binary:'cli',account:'account'}),read,new Chat() as any);
  expect(await party.gameActivity('1234')).toEqual({titleId:'1234',joinRestriction:'Followed',currentPlayers:2,maxPlayers:4});
  expect(await party.gameActivity('7')).toEqual({titleId:'7',joinRestriction:undefined,currentPlayers:undefined,maxPlayers:undefined});
  expect(await party.gameActivity('5')).toBeUndefined();
  await party.gameInvite('1234',['2','3','2']);
  expect(calls.at(-1)).toEqual({account:'account',operation:'game-invite',titleId:'1234',xuids:['2','3']});
  const sent=calls.length;
  await expect(party.gameActivity('0x4d2')).rejects.toThrow('no Xbox title ID');
  await expect(party.gameInvite('4294967296',['2'])).rejects.toThrow('no Xbox title ID');
  await expect(party.gameInvite('1234',[])).rejects.toThrow('up to 16 friends');
  await expect(party.gameInvite('1234',Array.from({length:17},(_,i)=>String(i+1)))).rejects.toThrow('up to 16 friends');
  await expect(party.gameInvite('1234',['abc'])).rejects.toThrow('up to 16 friends');
  expect(calls).toHaveLength(sent);
  failure=Error('Xbox social request failed.',{cause:{stage:'party-http-status',status:404}});
  await expect(party.gameInvite('1234',['2'])).rejects.toThrow('no joinable session of this game');
  failure=Error('Xbox is limiting party requests.',{cause:{stage:'party-rate-limited'}});
  await expect(party.gameInvite('1234',['2'])).rejects.toThrow('Xbox is limiting party requests.');
});
