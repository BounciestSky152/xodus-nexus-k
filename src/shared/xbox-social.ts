// Xbox social, party and voice types, ported from upstream Xodus Nexus (MIT).
export interface XboxFriend {
  xuid: string;
  avatarUrl?:string|null;
  gamertag: string;
  online: boolean;
  presence: string;
  favorite: boolean;
  inParty: boolean;
}
/** A photo in a message; url is null when Xbox gave no safe link. */
export interface XboxPhoto { url: string | null; fileType: string; width: number | null; height: number | null }
export interface XboxMessage { id: string; sender: string; timestamp: string | null; text: string; hidden: boolean; mine: boolean; images?: XboxPhoto[] }
export interface XboxPlayerProfile { xuid:string;gamertag:string;gamerscore:string|null;avatarUrl?:string|null }
export type XboxPeopleList = 'search'|'recent'|'suggested'|'blocked'|'received-requests'|'sent-requests';
export type XboxRelationshipAction = 'send-request'|'accept-request'|'cancel-request'|'decline-request'|'remove-friend'|'favorite'|'unfavorite'|'block'|'unblock';
export interface XboxRelationship {
  xuid:string;isFriend:boolean;isFollowing:boolean;isFollower:boolean;favorite:boolean;blocked:boolean;
  requestState:'none'|'incoming'|'outgoing'|'unknown';
}
export interface XboxPerson extends XboxFriend {reason?:string;lastSeen?:string}
export interface XboxPeoplePage {items:XboxPerson[];continuation?:string|null;truncated?:boolean}
export interface XboxPlayerDetails extends XboxPlayerProfile {
  isSelf?:boolean;
  bio?:string;location?:string;tenure?:string;
  colors?:{primary?:string;secondary?:string;tertiary?:string};
  counts?:{friends?:number;followers?:number;following?:number};
  relationship?:XboxRelationship;
}
export interface XboxProfileGame {
  titleId:string;name:string;imageUrl?:string;lastPlayed?:string;
  currentGamerscore?:number;totalGamerscore?:number;achievementsUnlocked?:number;achievementsTotal?:number;
}
export interface XboxProfileGames {items:XboxProfileGame[];continuation?:string|null;truncated?:boolean}
export interface XboxProfileRequest { id:string;xuid:string }
export interface XboxConversation {
  id: string;
  avatarUrl?:string|null;
  type: string | null;
  participants: string[];
  gamertag: string;
  unread: boolean;
  lastMessage: XboxMessage | null;
}
export interface XboxPartyState {
  phase: 'idle' | 'connecting' | 'connected' | 'leaving' | 'error';
  id?: string;
  selfXuid?: string;
  members: {xuid:string;role:string|null}[];
  /** Who can join: 'inviteOnly' or 'followedByMembers'; null when the backend does not say. */
  joinability?: string | null;
  owner?: string | null;
  error?: string;
}
export interface XboxPartyAnswer { id:string;answer:{sdpType:'answer';sdp:string;iceCandidates:RTCIceCandidateInit[]} }
export interface XboxInvite {
  id:string;kind:'party'|'game';gamertag:string;sender:string;
  expiresAt:number;sentAt:number|null;titleId:string|null;titleName:string|null;
}
/** Your multiplayer activity in a game: friends can only be invited to, and join, a game that published one. */
export interface XboxGameActivity { titleId:string; joinRestriction?:'Public'|'Followed'|'InviteOnly'; currentPlayers?:number; maxPlayers?:number }
/** The game running under Nexus K, as Xbox sees it for invites. */
export interface XboxGameSession {
  game?:{ title:string; titleId?:string };
  /** Whether the installed backend can send game invites. */
  supported:boolean;
  /** Null when Xbox has no multiplayer activity for you in this game. */
  activity?:XboxGameActivity|null;
  activityError?:string;
}
export interface XboxVoiceApi {
  getXboxParty(): Promise<XboxPartyState>;
  startXboxParty(offer:string,partyId?:string): Promise<XboxPartyAnswer>;
  getXboxActiveParties(): Promise<string[]>;
  leaveExistingXboxParty(id:string): Promise<void>;
  confirmXboxParty(id:string): Promise<void>;
  leaveXboxParty(): Promise<void>;
  inviteXboxPartyFriend(xuid:string): Promise<void>;
  kickXboxPartyMember(xuid:string): Promise<void>;
  setXboxPartyJoinability(joinability:'inviteOnly'|'followedByMembers'): Promise<void>;
  xboxVoiceAllowed(xuid:string): Promise<boolean>;
  allowXboxMicrophone(): Promise<void>;
  onXboxPartyState(callback:(state:XboxPartyState)=>void):()=>void;
  getXboxInvites():Promise<XboxInvite[]>;
  /** Hides a party invite in Nexus K until it expires; Xbox has no decline. */
  dismissXboxInvite(id:string):Promise<void>;
  /** True when the backend keeps one social process running, so refreshing doesn't touch the keyring each time. */
  isXboxSocialLive(): Promise<boolean>;
  acceptXboxPartyInvite(offer:string,id:string):Promise<XboxPartyAnswer>;
  onXboxInvitesChanged(callback:(invites:XboxInvite[])=>void):()=>void;
  getXboxGameSession():Promise<XboxGameSession>;
  /** Invites friends to your multiplayer activity in the running game. */
  inviteToXboxGame(xuids:string[]):Promise<void>;
  /** Game invites you received: unexpired and not dismissed. */
  getXboxGameInvites():Promise<XboxInvite[]>;
  acceptXboxGameInvite(id:string):Promise<{title:string;launched:boolean}>;
  onXboxGameInvitesChanged(callback:(invites:XboxInvite[])=>void):()=>void;
}

export interface XboxVoiceState {
  connected:boolean;muted:boolean;audioBlocked:boolean;mutedMembers:string[];error?:string;
  /** Who is audible right now, 1 (quiet) to 4 (loud), by xuid; "self" is your microphone. */
  levels?:Record<string,number>;
  /** The same speakers' voices in twelve bands, low to high, as digits 0-9: the radial visualizer around their pictures. */
  bands?:Record<string,string>;
}
export type XboxVoiceCommand =
  | {type:'start';partyId?:string}
  | {type:'accept';inviteId:string}
  | {type:'mute';xuid:string;muted:boolean}
  | {type:'setMuted';muted:boolean}
  | {type:'leave'}
  | {type:'resume'}
  /** builtin:<id> or custom:<id>; main attaches a custom sound's file as base64 clip. */
  | {type:'sound';sound:string;volume?:number;clip?:string};
export interface XboxVoiceControlApi {
  getXboxVoiceState():Promise<XboxVoiceState>;
  onXboxVoiceState(callback:(state:XboxVoiceState)=>void):()=>void;
  controlXboxVoice(command:XboxVoiceCommand):Promise<void>;
}
export interface XboxVoiceHostApi {
  xboxVoiceHostReady():Promise<void>;
  publishXboxVoiceHostState(state:XboxVoiceState):Promise<void>;
  onXboxVoiceHostCommand(callback:(request:{id:string;command:XboxVoiceCommand})=>void):()=>void;
  completeXboxVoiceHostCommand(id:string,error?:string):Promise<void>;
}
export interface XboxMessageReceipt {id:string}
