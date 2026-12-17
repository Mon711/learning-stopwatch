'use client';

import { useEffect, useState, useRef } from 'react';
import { Timer } from 'lucide-react';
import { type Workspace, workspaceLink, workOwner } from '@/lib/workspaces';
import Stopwatch from './stopwatch';
import ThemeToggle from './theme-toggle';

type Screen = 'scheduler' | 'stopwatch' | 'history' | 'totals' | 'goals' | 'activities';
const initialPages = {personal:'stopwatch',work:'stopwatch'} as Record<Workspace, Screen>;
const validScreen = (value: string | undefined, workspace: Workspace): Screen =>
 value === 'scheduler' || value === 'history' || value === 'totals' || (value === 'goals' && workspace === 'personal') ||
 (value === 'activities' && workspace === 'work') ? value : 'stopwatch';

export default function WorkspaceShell({scheduler,owner,readOnly,ownerName,allowWork}:{
 scheduler:boolean;owner:string|null;readOnly:boolean;ownerName:string|null;allowWork:boolean;
}) {
 const starters=useRef<Partial<Record<Workspace,(id:string)=>void>>>({});
 const [workspace,setWorkspace] = useState<Workspace>('personal');
 const [pages,setPages] = useState(initialPages);
 const [personalTimer,setPersonalTimer] = useState(false);
 const [workTimer,setWorkTimer] = useState(false);
 const [banner,setBanner] = useState<HTMLDivElement|null>(null);
 const [ready,setReady] = useState(false);

 useEffect(()=>{
  const key='learning-workspace:'+owner;
  let last:Workspace='personal', remembered={...initialPages};
  try{
   const saved=JSON.parse(localStorage.getItem(key)??'null');
   if(saved){
    last=saved.workspace==='work'&&allowWork?'work':'personal';
    remembered={personal:validScreen(saved.pages?.personal,'personal'),work:validScreen(saved.pages?.work,'work')};
   }
  }catch{}
  const navigate=()=>{
   const hash=window.location.hash.slice(1);
   const [first,second]=hash.split('/');
   const explicit=first==='personal'||first==='work';
   const target:Workspace=allowWork?(explicit?first:hash?'personal':last):'personal';
   const requested=hash?validScreen(explicit?second:first,target):remembered[target];
   const page=requested==='scheduler'&&!scheduler?'stopwatch':requested;
   remembered={...remembered,[target]:page};
   last=target;
   setWorkspace(target);setPages(remembered);setReady(true);
   document.documentElement.dataset.workspace=target;
   try{localStorage.setItem(key,JSON.stringify({workspace:target,pages:remembered}));}catch{}
  };
  navigate();
  window.addEventListener('hashchange',navigate);
  return()=>{window.removeEventListener('hashchange',navigate);delete document.documentElement.dataset.workspace;};
 },[owner,allowWork,scheduler]);

 return <div className="workspace workspace-shell">
  <header className="masthead workspace-masthead">
   <div className="brand"><Timer size={22} strokeWidth={1.6}/><span>Learning Stopwatch</span></div>
   {allowWork&&<nav className="workspace-switch" aria-label="Switch workspace">
    <a href={workspaceLink('personal',pages.personal)} aria-current={workspace==='personal'?'true':undefined}>Personal</a>
    <a href={workspaceLink('work',pages.work)} aria-current={workspace==='work'?'true':undefined}>Work</a>
   </nav>}
   <div className="masthead-actions">{readOnly&&<span className="private-label">Read-only access</span>}<ThemeToggle/></div>
  </header>
  <div ref={setBanner}/>
  <Stopwatch scheduler={scheduler} starters={starters} visible={ready&&workspace==='personal'} screen={pages.personal} recoveryOwner={readOnly?null:owner} readOnly={readOnly} ownerName={ownerName} otherTimer={workTimer} onTimer={setPersonalTimer} banner={banner} canSwitch={allowWork}/>
  {allowWork&&owner&&<Stopwatch scheduler={scheduler} starters={starters} work visible={ready&&workspace==='work'} screen={pages.work} recoveryOwner={readOnly?null:workOwner(owner)} readOnly={readOnly} ownerName={ownerName} otherTimer={personalTimer} onTimer={setWorkTimer} banner={banner} canSwitch/>}
 </div>;
}
