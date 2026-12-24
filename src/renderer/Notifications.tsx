import { useEffect, useRef, useState } from 'react';
import { Bell, Download, MessageCircle, X } from 'lucide-react';
import type { AppSnapshot, XboxConversation } from '../shared/types';
import { FriendsRefresh } from './friends-refresh';
import { messageNoticeKey, notificationBadge, notificationItems, parseNotificationReads, rememberNotices, type Notice } from './notification-state';
import './notifications.css';

export function useNotifications(data:AppSnapshot) {
  const identity=JSON.stringify([data.auth.stored===true?data.auth.username:null,data.backend.binaryPath]);
  const storageKey=data.auth.stored===true&&data.auth.username?'nexus.notifications.v1.'+encodeURIComponent(data.auth.username):undefined;
  const [reads,setReads]=useState<{identity:string;keys:string[]}>({identity:'',keys:[]});
  const [inbox,setInbox]=useState<{identity:string;value:XboxConversation[]}>();
  const [names,setNames]=useState<{identity:string;value:Map<string,string>}>();
  const [failed,setFailed]=useState(false);
  const currentIdentity=useRef(identity);currentIdentity.current=identity;
  const lastViewed=useRef<{identity:string;keys:string[]}>({identity,keys:[]});
  const supported=data.auth.stored===true&&!data.auth.running&&data.backend.available&&data.backend.capabilities.nativeSocial===true;
  useEffect(()=>{
    let keys:string[]=[];
    try{if(storageKey)keys=parseNotificationReads(localStorage.getItem(storageKey));}catch{/* Read state is optional if storage is unavailable. */}
    setReads({identity,keys});lastViewed.current={identity,keys:[]};setFailed(false);
  },[identity,storageKey]);
  const remember=(keys:string[])=>{
    if(!storageKey)return;
    setReads(previous=>{
      const value=rememberNotices(previous.identity===identity?previous.keys:[],keys);
      try{localStorage.setItem(storageKey,JSON.stringify(value));}catch{/* Keep this session's acknowledgements even if persistence fails. */}
      return {identity,keys:value};
    });
  };
  useEffect(()=>{
    if(!supported)return;
    let active=true;
    const refresh=async()=>{
      try{
        const value=await window.launcher.getXboxInbox();
        if(!active||currentIdentity.current!==identity)return true;
        setInbox({identity,value});setFailed(false);
        if(lastViewed.current.identity===identity)remember(lastViewed.current.keys);
        if(value.some(row=>row.unread)){
          try{
            const friends=await window.launcher.getXboxFriends();
            if(active&&currentIdentity.current===identity)setNames({identity,value:new Map(friends.map(friend=>[friend.xuid,friend.gamertag]))});
          }catch{/* Unread state remains useful even when a friend's name is unavailable. */}
        }
        return true;
      }catch{if(active&&currentIdentity.current===identity)setFailed(true);return false;}
    };
    const visible=()=>document.visibilityState==='visible';
    const polling=new FriendsRefresh(refresh,visible,60_000);
    // Initial poll is deferred briefly, avoiding authentication/startup contention.
    const first=window.setTimeout(()=>{if(visible())void refresh().finally(()=>{if(active)polling.start();});else polling.start();},3000);
    const wake=()=>{if(visible())polling.wake();};document.addEventListener('visibilitychange',wake);
    return()=>{active=false;clearTimeout(first);polling.stop();document.removeEventListener('visibilitychange',wake);};
  },[identity,supported]);
  // Upstream also checks for game updates in the background. In Nexus K that starts the Xodus service,
  // which reads the keyring, so the bell only shows updates found by a normal check.
  const notices=notificationItems(data,supported&&inbox?.identity===identity?inbox.value:undefined,names?.identity===identity?names.value:new Map(),reads.identity===identity?reads.keys:[]);
  return {notices,readKeys:reads.identity===identity?reads.keys:[],failed:supported&&failed,unsupported:data.auth.stored===true&&!data.backend.capabilities.nativeSocial,
    // Nexus K reads chats in the overlay, not a launcher chat view, so opening a notice marks it read here.
    acknowledge:(notice:Notice)=>remember([notice.key]),
    viewed:(peer:string,ids:string[])=>{
      const keys=ids.map(id=>messageNoticeKey(peer,id));
      lastViewed.current={identity,keys};remember(keys);
    }};
}

export function NotificationBell({notices,failed=false,unsupported=false,openNotice,onSelect}: {
  notices:Notice[]; failed?:boolean; unsupported?:boolean; openNotice?:(open:boolean)=>void; onSelect:(notice:Notice)=>void;
}) {
  const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),bell=useRef<HTMLButtonElement>(null);
  const count=notices.filter(notice=>notice.unread).length;
  const toggle=(value:boolean)=>{setOpen(value);openNotice?.(value);};
  useEffect(()=>{
    if(!open)return;
    root.current?.querySelector<HTMLElement>('[data-gamepad-initial]')?.focus({preventScroll:true});
    const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))toggle(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();toggle(false);bell.current?.focus({preventScroll:true});}};
    document.addEventListener('pointerdown',outside);window.addEventListener('keydown',escape,true);
    return()=>{document.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',escape,true);};
  },[open]);
  return <div className="notifications" ref={root}>
    <button ref={bell} className="notification-bell" aria-label={count?`Notifications, ${count} unread`:'Notifications'} title={'Notifications'} aria-expanded={open} aria-controls={open?'notification-panel':undefined} onClick={()=>toggle(!open)}>
      <Bell aria-hidden="true"/>{count>0?<span className="notification-badge" aria-hidden="true">{notificationBadge(count)}</span>:null}
    </button>
    {open?<section id="notification-panel" className="notification-panel" role="dialog" aria-label={'Notifications'} data-gamepad-layer>
      <header><h2>{'Notifications'}</h2><button data-gamepad-initial data-gamepad-cancel aria-label={'Close notifications'} onClick={()=>{toggle(false);bell.current?.focus({preventScroll:true});}}><X/></button></header>
      {failed?<p role="status">{'Messages could not be refreshed. Previously loaded notifications are still shown.'}</p>:unsupported?<p>{'Update the backend to receive unread message notifications.'}</p>:null}
      {!notices.length?<p>{"You're all caught up."}</p>:<ul>{notices.map(notice=><li key={notice.key}>
        <button className={notice.unread?'unread':''} onClick={()=>{toggle(false);onSelect(notice);}}>
          {notice.kind==='message'?<MessageCircle aria-hidden="true"/>:<Download aria-hidden="true"/>}
          <span><strong>{notice.kind==='message'?notice.title||'Xbox player':notice.title}</strong><small>{notice.kind==='message'?'Unread conversation':`Game update available, ${notice.detail ?? ""}`}</small></span>
          {notice.unread?<i aria-label={'Unread'}/>:null}
        </button>
      </li>)}</ul>}
    </section>:null}
  </div>;
}
