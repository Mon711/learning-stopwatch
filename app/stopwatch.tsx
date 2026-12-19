'use client';
import {lazy,Suspense} from 'react';
const Scheduler=lazy(()=>import('./scheduler'));
import { createPortal } from 'react-dom';
import { workspaceApi, workspaceLink } from '@/lib/workspaces';
import AppSelect from './app-select';
import { boundedFetch as fetch } from '@/lib/browser-request';
import { useCallback,useEffect,useRef,useState,useMemo } from 'react';
import { BookOpen,CodeXml,Folder,BriefcaseBusiness,Play,Pause,Square,Download,ExternalLink,Check,RotateCw,Pencil,Trash2,Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction } from '@/components/ui/alert-dialog';
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter } from '@/components/ui/dialog';
import { Select,SelectTrigger,SelectValue,SelectContent,SelectItem } from '@/components/ui/select';
import { RadioGroup,RadioGroupItem } from '@/components/ui/radio-group';
import { Empty,EmptyTitle,EmptyDescription } from '@/components/ui/empty';
import { activities as defaultActivities,Activity,ActivityType,activityTypes,Session,clock,duration,elapsed,dailyTotals,indiaDay,indiaTimestamp,manualRange,csv } from '@/lib/stopwatch';
import { InstantTimer,TimerSaveError,type TimerAction } from '@/lib/instant-timer';
import LearningTotals from './learning-totals';
import LearningGoals from './learning-goals';
import AreaManager from './area-manager';
import LearningFilterControls from './learning-filters';
import { emptyFilters,filterSessions,sessionActivity } from '@/lib/learning-filters';
import { initialAreas,unassignedArea,noProject,type LearningArea } from '@/lib/learning-areas';
type Snapshot={sessions:Session[];activities?:Activity[];areas?:LearningArea[];now:number;error?:string;saved?:boolean};
const time=(ms:number)=>new Date(ms).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
const date=(day:string)=>new Date(day+'T12:00:00+05:30').toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'});
function ActivityPicker({id,value,onChange,activities,disabled=false,label='Learning activity'}:{label?:string;activities:Activity[];id:string;value:string;onChange:(value:string)=>void;disabled?:boolean}){
 return <div className="activity-picker"><label htmlFor={id}>{label}</label><Select value={value} onValueChange={onChange} disabled={disabled}><SelectTrigger id={id} className="activity-select"><SelectValue/></SelectTrigger><SelectContent className="activity-options" position="popper">{activities.map(a=><SelectItem value={a.name} key={a.name}>{a.name}</SelectItem>)}</SelectContent></Select></div>;
}
export default function Stopwatch({scheduler,starters,work=false,visible,screen,readOnly=false,ownerName=null,recoveryOwner=null,otherTimer,onTimer,banner,canSwitch}:{
 scheduler:boolean;starters:React.RefObject<Partial<Record<'personal'|'work',(id:string)=>void>>>;work?:boolean;visible:boolean;screen:string;readOnly?:boolean;ownerName?:string|null;recoveryOwner?:string|null;
 otherTimer:boolean;onTimer:(blocked:boolean)=>void;banner:HTMLDivElement|null;canSwitch:boolean;
}){
 const workspace=work?'work':'personal';
 const pageLink=(page:string)=>workspaceLink(workspace,page);
 const inputId=useCallback((name:string)=>work?'work-'+name:name,[work]);
 const [savedRevision,setSavedRevision]=useState(0);
 const [activities,setActivities]=useState<Activity[]>(work?[]:defaultActivities);
 const [areas,setAreas]=useState<LearningArea[]>(work?[noProject]:[...initialAreas,unassignedArea]),[courseArea,setCourseArea]=useState(''),[manageAreas,setManageAreas]=useState(false),[historyFilters,setHistoryFilters]=useState({...emptyFilters});
 const availableActivities=activities.filter(a=>!a.status||a.status==='active');
 const activitiesRef=useRef(availableActivities);activitiesRef.current=availableActivities;
 const [courseOpen,setCourseOpen]=useState(false),[courseName,setCourseName]=useState(''),[courseLink,setCourseLink]=useState(''),[courseError,setCourseError]=useState('');
 const [activityAction,setActivityAction]=useState<'archive'|'delete'|null>(null),[deleteHistory,setDeleteHistory]=useState(false);
 const [courseType,setCourseType]=useState<ActivityType>('Course'),[editingCourse,setEditingCourse]=useState<Activity|null>(null);
 const courseId=useRef(''),courseFocus=useRef<HTMLElement|null>(null);
 const [sessions,setSessions]=useState<Session[]>([]),[activity,setActivity]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[now,setNow]=useState(Date.now()),[offset,setOffset]=useState(0),[what,setWhat]=useState(''),[editing,setEditing]=useState<string|null>(null),[editMin,setEditMin]=useState(''),[editWhat,setEditWhat]=useState('');
 const [editActivity,setEditActivity]=useState(activities[0]?.name??''),[editVersion,setEditVersion]=useState(0);
 const [manualOpen,setManualOpen]=useState(false),[manualActivity,setManualActivity]=useState(activities[0]?.name??''),[manualStart,setManualStart]=useState(''),[manualEnd,setManualEnd]=useState(''),[manualWhat,setManualWhat]=useState(''),[manualError,setManualError]=useState('');
 const manualId=useRef(''),manualFocus=useRef<HTMLElement|null>(null);
 const [deleteTarget,setDeleteTarget]=useState<Session|null>(null),[deleteError,setDeleteError]=useState('');
 const deleteFocus=useRef<HTMLElement|null>(null),sessionsRef=useRef(sessions);sessionsRef.current=sessions;
 const [recoveryWarning,setRecoveryWarning]=useState('');
 const [timerPending,setTimerPending]=useState(0),[syncError,setSyncError]=useState('');
 const journalKey=useRef('');
 const lastConfirmed=useRef(false);
 const recovering=useRef(false);
 const timerQueue=useRef<InstantTimer|null>(null),mutationEpoch=useRef(0),offsetRef=useRef(0);
 if(!timerQueue.current)timerQueue.current=new InstantTimer(async command=>{
  let r:Response,data:Snapshot;
  try{r=await fetch(workspaceApi('/api/sessions',work),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...command,response_mode:'ack'}),keepalive:true,signal:AbortSignal.timeout(15000)});data=await r.json() as Snapshot;}
  catch{throw new TimerSaveError('Check your connection, then retry saving.',undefined,true);}
  if(!r.ok)throw new TimerSaveError(data.error??'Your timer has not saved yet. Retry saving.',data.sessions?data:undefined,r.status>=500||r.status===429||r.status===408,Math.max(0,Number(r.headers.get('Retry-After'))*1000||Date.parse(r.headers.get('Retry-After')??'')-Date.now()||0));
  const ack=data as Snapshot&{saved?:boolean;session?:Session};if(ack.saved){data={sessions:[...(ack.session?[ack.session]:[]),...timerQueue.current!.savedSessions.filter(s=>s.id!==command.id)],now:data.now};}if(command.action==='stop'){setWhat(current=>current===command.what?'':current);try{if(journalKey.current)localStorage.removeItem('learning-note-v1:'+journalKey.current);}catch{}setSavedRevision(n=>n+1);}return data;
 },(view,count,failure)=>{sessionsRef.current=view;setSessions(view);setRecoveryWarning(current=>timerQueue.current?.recoveryWarning||current);const open=view.find(s=>s.state!=='stopped');if(open)setActivity(open.activity);setTimerPending(count);setSyncError(failure?'Your timer has not saved yet. '+failure.message:'');if(!count&&recovering.current){recovering.current=false;setTimeout(()=>void syncRef.current(),0);}});
 const lock=useRef(false),syncRef=useRef<()=>Promise<void>>(async()=>{}),mutateRef=useRef<(action:string,override?:Record<string,unknown>)=>Promise<Snapshot>>(async()=>({sessions:[],now:0}));
 const apply=useCallback((data:Snapshot)=>{setSavedRevision(n=>n+1);timerQueue.current!.sync(data.sessions);if(data.activities)setActivities(data.activities);if(data.areas)setAreas(data.areas);const nextOffset=data.now-Date.now();offsetRef.current=nextOffset;setOffset(nextOffset);setNow(Date.now()+nextOffset);const open=data.sessions.find(s=>s.state!=='stopped');if(open)setActivity(open.activity);
 if(!open&&data.activities&&recoveryOwner)try{
  const last=localStorage.getItem('learning-activity:'+recoveryOwner);
  if(last&&data.activities.some(a=>a.name===last&&(!a.status||a.status==='active')))setActivity(last);
 }catch{}
 },[recoveryOwner]);
 const load=useCallback(async(confirmedSave=false)=>{const queue=timerQueue.current!;if(lock.current||queue.count)return;const revision=queue.revision,epoch=mutationEpoch.current;try{const sentAt=Date.now();const r=await fetch(workspaceApi('/api/sessions',work),{cache:'no-store'});const data=await r.json() as Snapshot;if(lock.current||queue.count||queue.revision!==revision||mutationEpoch.current!==epoch)return;if(!r.ok)throw new Error(data.error);if(data.saved)lastConfirmed.current=true;apply({...data,now:data.now+(Date.now()-sentAt)/2});setError('');}catch(e){if(!lock.current&&!queue.count&&queue.revision===revision&&mutationEpoch.current===epoch)if(confirmedSave){setMessage('Saved. Reports could not refresh; use Reload records to update them.');}else setError(e instanceof Error?e.message:'Unable to load records. Please retry.');}finally{setLoading(false);}},[apply,work]);
 useEffect(()=>{
  if(!recoveryOwner)return;
  let disposed=false,release:(()=>void)|undefined;
  const prefix='learning-timer-v1:'+recoveryOwner+':';
  const setup=async()=>{
   try{
    const previous=sessionStorage.getItem(prefix+'tab');
    const fresh=prefix+crypto.randomUUID();
    const keys=[...new Set([...(previous?[previous]:[]),...Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&k!==prefix+'tab'),fresh])];
    for(const key of keys){
     if(disposed)return;
     let acquired=false;
     const configure=async()=>{
      acquired=true;sessionStorage.setItem(prefix+'tab',key);journalKey.current=key;const note=localStorage.getItem('learning-note-v1:'+key);if(note)setWhat(note);
      const raw=localStorage.getItem(key);let draft;
      if(raw){const parsed=JSON.parse(raw);if(!Array.isArray(parsed.confirmed)||!Array.isArray(parsed.commands)||parsed.commands.some((c:Record<string,unknown>)=>!['start','pause','resume','stop'].includes(String(c.action))||typeof c.id!=='string'||typeof c.operation_id!=='string'||typeof c.at_ms!=='number'||!Number.isSafeInteger(c.at_ms)||typeof c.what!=='string'||typeof c.activity!=='string'))throw new Error('Invalid recovery data. Keep the recovery copy for review.');draft=parsed;}
      recovering.current=!!draft;
      timerQueue.current!.configureRecovery(data=>{if(data.commands.length)localStorage.setItem(key,JSON.stringify(data));else localStorage.removeItem(key);},draft);
      if(draft)timerQueue.current!.retry();
      await new Promise<void>(resolve=>{release=resolve;if(disposed)resolve();});
     };
     if(navigator.locks)await navigator.locks.request(key,{ifAvailable:true},async lock=>{if(lock)await configure();});
     else if(key===fresh){await configure();}
     if(acquired)return;
    }
   }catch{setRecoveryWarning('Browser recovery storage is unavailable. Keep this tab open and copy session details before leaving.');}
  };
  void setup();
  const retry=()=>{if(!disposed&&navigator.onLine&&timerQueue.current!.retryable)timerQueue.current!.retry();};
  window.addEventListener('online',retry);
  return()=>{disposed=true;release?.();window.removeEventListener('online',retry);};
 },[recoveryOwner]);
 syncRef.current=load;
 const active=sessions.find(s=>s.state!=='stopped')??null;
 const preference='learning-activity:'+recoveryOwner;
 useEffect(()=>{
  if(loading||active||availableActivities.some(a=>a.name===activity))return;
  let last='';
  try{last=localStorage.getItem(preference)??'';}catch{}
  setActivity(availableActivities.some(a=>a.name===last)?last:availableActivities[0]?.name??'');
 },[availableActivities,active,activity,loading,preference]);
 const pickActivity=(value:string)=>{setActivity(value);if(recoveryOwner)try{localStorage.setItem(preference,value);}catch{}};
 useEffect(()=>{onTimer(loading||!!active||timerPending>0);},[loading,active,timerPending,onTimer]);
 const mutate=async(action:string,override:Record<string,unknown>={})=>{
  if(readOnly)throw new Error('These learning logs are read-only.');
  const queue=timerQueue.current!;
  if(lock.current)throw new Error('A session change is already saving.');
  if(['start','pause','resume','stop'].includes(action)){
   if(action==='start'&&otherTimer)throw new Error('Stop and save the other workspace’s session first.');
   const clickedAt=Math.round(Date.now()+offsetRef.current);mutationEpoch.current++;setNow(clickedAt);setError('');setMessage('');
   try{const saved=queue.enqueue(action as TimerAction,String(override.activity??activity),String(override.what??what),clickedAt,crypto.randomUUID(),crypto.randomUUID());const data=await saved;if(!queue.count&&action==='stop')setMessage('Session saved.');return data;}
   catch(e){setError(e instanceof Error?e.message:'Could not save. Please retry.');if(action==='stop')setWhat(current=>current||String(override.what??what));throw e;}
  }
  if(queue.count)throw new Error('Your timer is still saving. Please wait before changing other records.');
  lastConfirmed.current=false;lock.current=true;mutationEpoch.current++;setBusy(true);setError('');setMessage('');
  try{const r=await fetch(workspaceApi('/api/sessions',work),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id:active?.id??crypto.randomUUID(),version:active?.version,activity,what,...override,response_mode:'ack'})});const data=await r.json() as Snapshot;if((data as Snapshot&{saved?:boolean}).saved){const ack=data as Snapshot&{session:Session|null;id:string};apply({...data,sessions:[...(ack.session?[ack.session]:[]),...sessionsRef.current.filter(s=>s.id!==ack.id)]});}else if(data.sessions)apply(data);if(!r.ok)throw new Error(data.error);if(data.saved)lastConfirmed.current=true;if(action==='manual'){setMessage('Session added.');}if(action==='edit'||action==='edit_activity'){setEditing(null);setMessage('Session updated.');}if(action==='delete'){if(override.id===active?.id)setWhat('');if(override.id===editing)setEditing(null);setMessage('Session deleted.');}return data as Snapshot;}
  catch(e){setError(e instanceof Error?e.message:'Could not save. Reload your records and retry.');throw e;}
  finally{lock.current=false;setBusy(false);setTimeout(()=>void load(lastConfirmed.current),0);}
 };
 mutateRef.current=mutate;
 useEffect(()=>{
  const map=starters.current;
  map[workspace]=(id:string)=>{
   const target=activitiesRef.current.find(a=>a.id===id)
   if(!target||loading||busy||otherTimer||active||syncError||timerPending||readOnly)throw new Error('Check the open timer or refresh activities before starting.')
   pickActivity(target.name)
   window.location.hash=workspaceLink(workspace,'stopwatch')
   void mutateRef.current!('start',{activity:target.name}).catch(()=>{})
  }
  return ()=>{delete map[workspace]}
 },[workspace,starters,active,busy,loading,otherTimer,readOnly,syncError,timerPending,preference]);
 useEffect(()=>{
  const refresh=()=>void load();
  const startup=window.setTimeout(refresh,0);
  window.addEventListener('focus',refresh);
  return()=>{window.clearTimeout(startup);window.removeEventListener('focus',refresh);};
 },[load,visible]);
 useEffect(()=>{if(timerPending)setLoading(false);},[timerPending]);
 const retries=useRef(0);
 useEffect(()=>{
  if(!timerPending){retries.current=0;return;}
  if(!syncError)return;
  if(!navigator.onLine||retries.current>=3||!timerQueue.current!.retryable)return;
  const delay=Math.max([1000,3000,10000][retries.current++],timerQueue.current!.retryAfterMs);
  const timeout=setTimeout(()=>timerQueue.current!.retry(),delay);return()=>clearTimeout(timeout);
 },[syncError,timerPending]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(timerQueue.current!.count){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[]);
 useEffect(()=>{const tick=setInterval(()=>setNow(Date.now()+offset),1000);return()=>clearInterval(tick);},[offset]);
 useEffect(()=>{
  if(work)return;
  type Context={registerTool:(tool:Record<string,unknown>,options:{signal:AbortSignal})=>void|Promise<void>};
  const context=(document as Document&{modelContext?:Context}).modelContext;if(!context?.registerTool)return;
  const lifecycle=new AbortController();
  const tools=[{name:'read_learning_sessions',description:'Read the stopwatch records and current timer. Does not read Learning_Tracker.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true},execute:async()=>{await syncRef.current();const r=await fetch(workspaceApi('/api/sessions',work),{cache:'no-store'});if(!r.ok)throw new Error('Records unavailable');return r.json();}},
   {name:'control_learning_stopwatch',description:'Start a learning session, pause or resume the open session, or stop and save it. Pauses remain in the same session.',inputSchema:{type:'object',properties:{action:{type:'string',enum:['start','pause','resume','stop']},activity:{type:'string',minLength:1,maxLength:120},what:{type:'string',maxLength:2000}},required:['action'],additionalProperties:false},annotations:{readOnlyHint:false},execute:async(input:unknown)=>{const b=input as Record<string,unknown>;if(!b||!['start','pause','resume','stop'].includes(String(b.action))||Object.keys(b).some(k=>!['action','activity','what'].includes(k)))throw new Error('Invalid timer input');if(b.action==='start'&&!activitiesRef.current.some(a=>a.name===b.activity))throw new Error('Choose a learning activity');if(b.what!==undefined&&(typeof b.what!=='string'||b.what.length>2000))throw new Error('Invalid note');const data=await mutateRef.current(String(b.action),{...(b.activity?{activity:b.activity}:{}),...(b.what!==undefined?{what:b.what}:{})});return {sessions:data.sessions,now:data.now};}},
   {name:'request_learning_session_deletion',description:'Open a confirmation to discard an open session or delete a saved session. The record is removed only when the user confirms in the visible dialog.',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false},annotations:{readOnlyHint:false},execute:(input:unknown)=>{const b=input as Record<string,unknown>;if(!b||typeof b.id!=='string'||Object.keys(b).some(k=>k!=='id'))throw new Error('Invalid session ID');const target=sessionsRef.current.find(s=>s.id===b.id);if(!target)throw new Error('Session not found');setDeleteError('');setDeleteTarget(target);return {id:target.id,confirmationRequired:true,deleted:false};}}];
  for(const tool of (readOnly||!visible?tools.slice(0,1):tools))try{void Promise.resolve(context.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{});}catch{}
  return()=>lifecycle.abort();
 },[readOnly,visible,work]);
 const completed=useMemo(()=>sessions.filter(s=>s.state==='stopped'),[sessions]),filteredHistory=useMemo(()=>filterSessions(completed,activities,historyFilters),[completed,activities,historyFilters]),historyFiltered=Object.values(historyFilters).some(Boolean),days=useMemo(()=>dailyTotals(filteredHistory),[filteredHistory]),today=indiaDay(now),todayRecords=completed.filter(s=>s.day===today),selected=activities.find(a=>a.name===activity)??{name:activity,short:activity,description:'Learning activity',link:''};
 const click=(action:string,extra?:Record<string,unknown>)=>void mutate(action,extra).catch(()=>{});
 function requestDelete(s:Session,button:HTMLElement){deleteFocus.current=button;setDeleteError('');setDeleteTarget(s);}
 async function confirmDelete(){if(!deleteTarget)return;try{await mutate('delete',{id:deleteTarget.id,version:deleteTarget.version});setDeleteTarget(null);setDeleteError('');}catch(e){setDeleteError(e instanceof Error?e.message:'Could not delete the session. Please retry.');}}
 const manualRestored=useRef(false);
 useEffect(()=>{if(!recoveryOwner||manualRestored.current)return;manualRestored.current=true;try{const raw=localStorage.getItem('learning-manual-v1:'+recoveryOwner);if(raw){const d=JSON.parse(raw);if(typeof d.id==='string'&&typeof d.start==='string'&&typeof d.end==='string'&&typeof d.what==='string'&&typeof d.activity==='string'){manualId.current=d.id;setManualActivity(d.activity);setManualStart(d.start);setManualEnd(d.end);setManualWhat(d.what);setManualOpen(true);}}}catch{setManualError('Manual recovery storage is unavailable.');}},[recoveryOwner]);
 useEffect(()=>{if(!recoveryOwner||!manualOpen)return;try{localStorage.setItem('learning-manual-v1:'+recoveryOwner,JSON.stringify({id:manualId.current,activity:manualActivity,start:manualStart,end:manualEnd,what:manualWhat}));}catch{setManualError('Manual recovery storage is unavailable. Keep this form open.');}},[recoveryOwner,manualOpen,manualActivity,manualStart,manualEnd,manualWhat]);
 function openManual(button:HTMLElement){manualFocus.current=button;manualId.current=crypto.randomUUID();setManualActivity(availableActivities.some(a=>a.name===activity)?activity:availableActivities[0]?.name??'');setManualStart(indiaTimestamp(now-30*60000));setManualEnd(indiaTimestamp(now));setManualWhat('');setManualError('');setManualOpen(true);}
 let manualPreview='';try{manualPreview=duration(manualRange(manualStart,manualEnd,now).elapsedMs);}catch{}
 async function saveManual(){setManualError('');try{manualRange(manualStart,manualEnd,now);await mutate('manual',{id:manualId.current,activity:manualActivity,start:manualStart,end:manualEnd,what:manualWhat});setManualOpen(false);try{if(recoveryOwner)localStorage.removeItem('learning-manual-v1:'+recoveryOwner);}catch{}}catch(e){setManualError(e instanceof Error?e.message:'Could not add the session. Please retry.');}}
 function openCourse(button:HTMLElement,existing?:Activity){courseFocus.current=button;chooseCourse(existing);setManageAreas(false);setCourseOpen(true);}
 function chooseCourse(existing?:Activity){setEditingCourse(existing??null);courseId.current=existing?.id??crypto.randomUUID();setCourseName(existing?.name??'');setCourseLink(existing?.link??'');setCourseType(existing?.type??'Course');setCourseArea(existing?.areaId??(work?noProject.id:''));setCourseError('');setActivityAction(null);setDeleteHistory(false);}
 async function saveCourse(){
  if(readOnly||lock.current||timerQueue.current!.count)return;lastConfirmed.current=false;lock.current=true;mutationEpoch.current++;setBusy(true);setCourseError('');
  try{const r=await fetch(workspaceApi('/api/courses',work),{method:editingCourse?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...(editingCourse?.status==='archived'?{action:'set_area'}:{}),id:courseId.current,name:courseName,link:courseLink,type:courseType,areaId:courseArea,revision:editingCourse?.revision,originalName:editingCourse?.name,response_mode:'ack'})});const data=await r.json() as Snapshot & {activities:Activity[];course:string;error?:string};if(!r.ok)throw new Error(data.error);if(data.saved)lastConfirmed.current=true;if(data.sessions)apply(data);else if(data.activities)setActivities(data.activities);if(!active&&recoveryOwner)try{localStorage.setItem(preference,data.course);}catch{}if(editingCourse)setEditing(null);setCourseOpen(false);setSavedRevision(n=>n+1);setMessage(editingCourse?'Activity updated.':'Activity added.');setError('');}
  catch(e){setCourseError(e instanceof Error?e.message:'Could not save your activity. Please retry.');}
  finally{lock.current=false;setBusy(false);setTimeout(()=>void load(lastConfirmed.current),0);}
 }
 async function updateActivity(action:'archive'|'restore'|'delete'){
  if(!editingCourse||readOnly||lock.current||timerQueue.current!.count)return;
  lastConfirmed.current=false;lock.current=true;mutationEpoch.current++;setBusy(true);setCourseError('');
  try{const r=await fetch(workspaceApi('/api/courses',work),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:editingCourse.id,action,originalName:editingCourse.name,originalStatus:editingCourse.status??'active',revision:editingCourse.revision,deleteHistory:action==='delete'&&deleteHistory,response_mode:'ack'})});const data=await r.json() as Snapshot;if(!r.ok)throw new Error(data.error);if(data.saved)lastConfirmed.current=true;if(data.sessions)apply(data);setCourseOpen(false);setEditing(null);setMessage(action==='archive'?'Activity archived. History and hours preserved.':action==='restore'?'Activity restored.':deleteHistory?'Activity and its history deleted.':'Activity deleted. History and hours preserved.');setError('');}
  catch(e){setCourseError(e instanceof Error?e.message:'Could not update the activity. Reload your records before retrying.');}
  finally{lock.current=false;setBusy(false);setTimeout(()=>void load(lastConfirmed.current),0);}
 }
 async function saveArea(input:Record<string,unknown>){
  if(readOnly||lock.current||timerQueue.current!.count)throw new Error('Wait for pending saves before changing an area.');
  lastConfirmed.current=false;lock.current=true;mutationEpoch.current++;setBusy(true);
  try{const r=await fetch(workspaceApi('/api/areas',work),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,response_mode:'ack'})});const data=await r.json() as Snapshot;if(!r.ok)throw new Error(data.error);if(data.saved)lastConfirmed.current=true;if(data.sessions)apply(data);if(input.action==='delete'&&courseArea===input.id)setCourseArea(String(input.destinationId??''));if(input.action==='delete'&&editingCourse?.areaId===input.id){const moved=data.activities?.find(a=>a.id===editingCourse?.id);if(moved)setEditingCourse(moved);}setMessage(work?'Projects updated. All activities and sessions preserved.':'Learning areas updated. All activities and sessions preserved.');}
  finally{lock.current=false;setBusy(false);setTimeout(()=>void load(lastConfirmed.current),0);}
 }
 function download(){const url=URL.createObjectURL(new Blob([csv(sessions,activities,work)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`${work?'Work':'Learning'}_Sessions_${today}.csv`;a.click();URL.revokeObjectURL(url);}
 const historyRows=useMemo(()=>days.map(([day,d])=><article className="history-day" key={day}><div className="day-heading"><h3>{day===today?'Today':date(day)}{historyFiltered&&<small className="filtered-day-label"> · filtered</small>}</h3><strong>{duration(d.total)}</strong></div><div className="daily-breakdown">{activities.filter(a=>d.activities[a.name]!==undefined).map(a=><span key={a.name}>{a.short} <b>{duration(d.activities[a.name])}</b></span>)}</div><div className="records">{d.sessions.map((s,i)=><div className="record" key={s.id}>{editing===s.id?<form className="edit-form" onSubmit={e=>{e.preventDefault();click('edit_activity',{id:s.id,version:editVersion,activity:editActivity,minutes:Number(editMin),what:editWhat});}}><ActivityPicker label={work?"Work activity":"Learning activity"} activities={activities.filter(a=>!a.status||a.status==='active'||a.name===s.activity)} id={inputId(`edit-activity-${s.id}`)} value={editActivity} onChange={setEditActivity} disabled={busy}/><label>Duration in minutes<input type="number" min="0" max="100000" step="any" required value={editMin} onChange={e=>setEditMin(e.target.value)}/></label><label>What I did<input maxLength={2000} value={editWhat} onChange={e=>setEditWhat(e.target.value)}/></label><div><Button disabled={busy}>Save correction</Button><Button type="button" variant="ghost" disabled={busy} onClick={()=>setEditing(null)}>Cancel</Button></div></form>:<><span className="record-number">{String(d.sessions.length-i).padStart(2,'0')}</span><div className="record-main"><strong>{s.activity}</strong><small className="history-classification">{sessionActivity(s,activities).areaName??(work?'No project':'Unassigned')}{!work&&' · '+sessionActivity(s,activities).type}</small><span>{time(s.started_at)} – {time(s.stopped_at!)}{s.day!==indiaDay(s.stopped_at!)?' · '+date(indiaDay(s.stopped_at!)):''}</span>{s.what&&<p>{s.what}</p>}</div><strong className="record-duration">{duration(s.elapsed_ms)}</strong>{!readOnly&&<><Button variant="ghost" size="icon" aria-label={`Correct ${s.activity} session from ${time(s.started_at)}`} disabled={busy||timerPending>0} onClick={()=>{setEditing(s.id);setEditActivity(s.activity);setEditVersion(s.version);setEditMin(String(s.elapsed_ms/60000));setEditWhat(s.what);}}><Pencil size={15}/></Button><Button variant="ghost" size="icon" aria-label={`Delete ${s.activity} session from ${date(s.day)} at ${time(s.started_at)}`} disabled={busy||timerPending>0} onClick={e=>requestDelete(s,e.currentTarget)}><Trash2 size={15}/></Button></>}</>}</div>)}</div></article>),[days,activities,editing,editActivity,editMin,editWhat,editVersion,busy,timerPending,today,screen,work,inputId]);
 const bannerVisible=!visible&&banner&&canSwitch&&(active||timerPending>0||syncError||message==='Session saved.');
 return <main hidden={!visible}>
  {bannerVisible&&createPortal(<section className="workspace-timer-banner" aria-label="Open timer">
   <div><strong>{work?'Work':'Personal'} timer{active?' · '+active.activity:''}</strong><div className="secondary">{syncError?'Save needs attention':!active?(message==='Session saved.'?'Session saved.':'Saving session…'):active.state==='paused'?'Paused':'Running'}{active?' · '+clock(elapsed(active,now)):''}</div></div>
   <div className="workspace-timer-actions">{!readOnly&&active&&!syncError&&<><Button variant="outline" disabled={busy||!!error} onClick={()=>click(active.state==='running'?'pause':'resume')}>{active.state==='running'?'Pause':'Resume'}</Button><Button disabled={busy||!!error} onClick={()=>click('stop')}>Stop &amp; save</Button></>}
   <Button asChild variant="ghost"><a href={pageLink('stopwatch')}>Open {work?'Work':'Personal'} stopwatch</a></Button></div>
  </section>,banner)}
  {recoveryWarning&&<p role="alert">{recoveryWarning} Copy your session details before closing this tab.</p>}
  {readOnly&&<p className="shared-notice" role="status">Viewing {ownerName}’s {work?"work logs":"learning logs"} · Read-only access.</p>}
  <nav className="screen-nav" aria-label={work?'Work screens':'Personal screens'}>
   <a href={pageLink('stopwatch')} aria-current={screen==='stopwatch'?'page':undefined}>Stopwatch</a>
   <a href={pageLink('totals')} aria-current={screen==='totals'?'page':undefined}>{work?'Work Totals':'Learning Totals'}</a>
   <a href={pageLink('history')} aria-current={screen==='history'?'page':undefined}>History</a>
   <a href={pageLink(work?'activities':'goals')} aria-current={screen===(work?'activities':'goals')?'page':undefined}>{work?'Activities':'Goals'}</a>
   {scheduler&&<a href={pageLink('scheduler')} aria-current={screen==='scheduler'?'page':undefined}>Scheduler</a>}
  </nav>
  {scheduler&&<Suspense fallback={screen==='scheduler'?<p>Loading schedule…</p>:null}><Scheduler readOnly={readOnly} allowWork={canSwitch} visible={visible&&(screen==='scheduler'||screen==='stopwatch')} compact={screen!=='scheduler'} revision={savedRevision} href={pageLink('scheduler')} start={(category,id)=>{const run=starters.current[category];if(!run)throw new Error('Wait for the stopwatch to load.');run(id)}} blocked={active?active.activity+' · '+active.state:otherTimer?'Check the other workspace timer':timerPending?'Saving timer…':''}/></Suspense>}
  <div hidden={screen!=='totals'}><LearningTotals work={work} visible={visible&&screen==='totals'} savedRevision={savedRevision} pending={timerPending>0} active={active} ownerName={readOnly?ownerName:null}/></div>
  {!work&&<div hidden={screen!=='goals'}><LearningGoals savedRevision={savedRevision} pending={timerPending>0} readOnly={readOnly} today={today} visible={visible&&screen==='goals'}/></div>}
  {work&&screen==='activities'&&<section className="work-activities">
   <div className="page-heading"><h1>Work activities</h1><p>{readOnly?"View work activities and their projects.":"Choose activities for the stopwatch. Assign a project when it’s useful."}</p></div>
   <div className="activity-management">{!readOnly&&<Button disabled={loading||busy} onClick={e=>openCourse(e.currentTarget)}><Plus size={15}/>Add activity</Button>}<Button variant="outline" disabled={loading||busy} onClick={e=>{openCourse(e.currentTarget);setManageAreas(true);}}>{readOnly?"View projects":"Manage projects"}</Button></div>
   <div className="timer-panel work-activity-list">{activities.filter(a=>a.status!=='deleted').map(a=><div className="record" key={a.id}><div className="record-main"><strong>{a.name}</strong><span>{a.areaName}{a.status==='archived'?' · Archived':''}</span></div>{!readOnly&&<Button variant="outline" aria-label={`Manage ${a.name}`} onClick={e=>openCourse(e.currentTarget,a)}>Manage</Button>}</div>)}{!activities.some(a=>a.status!=='deleted')&&<p className="secondary">Your work activities will appear here.</p>}</div>
  </section>}
  <div hidden={screen!=='stopwatch'}>
  <div className="page-heading workspace-heading">
   <h1 id={inputId('stopwatch-title')} tabIndex={-1}>{readOnly?ownerName+' · ':''}{work?'Work':'Personal'} stopwatch</h1>
   {work&&!readOnly&&<Button variant="outline" disabled={loading||busy||timerPending>0||!availableActivities.length} onClick={e=>openManual(e.currentTarget)}><Plus size={15}/>Log time</Button>}</div>
  <div className="main-grid split-view">
  <section className="timer-panel choices" aria-label="Activities">
   <div className="courses-heading"><span>Activities</span>{readOnly&&<Button variant="ghost" className="add-course" disabled={loading} onClick={e=>{openCourse(e.currentTarget);setManageAreas(true);}}>{work?"View projects":"View learning areas"}</Button>}{!readOnly&&<div className="activity-management"><Button variant="ghost" className="add-course" disabled={busy||timerPending>0||loading||!!active||!!syncError||!activities.some(a=>a.status!=='deleted')} onClick={e=>openCourse(e.currentTarget,activities.find(a=>a.name===activity&&a.status!=='deleted')??activities.find(a=>a.status!=='deleted'))}><Pencil size={15}/>Manage<span className="sr-only"> activities</span></Button><Button variant="ghost" className="add-course" disabled={busy||timerPending>0||loading} onClick={e=>openCourse(e.currentTarget)}><Plus size={15}/>Add activity</Button></div>}</div>
   <div className="phone-choice">
    <ActivityPicker id={inputId('phone-activity')} label={work?'Work activity':'Learning activity'} value={activity} activities={availableActivities} onChange={pickActivity} disabled={!!active||busy||loading||!!syncError||!availableActivities.length}/>
   </div>
   <RadioGroup className="activities" value={activity} onValueChange={pickActivity} disabled={!!active||busy||loading||!!syncError} aria-label={work?'Work activity':'Learning activity'}>
    {availableActivities.map((a,i)=>{
     const Icon=work?BriefcaseBusiness:a.type==='Project'?Folder:a.type==='Course'?BookOpen:CodeXml;
     const saved=todayRecords.filter(s=>s.activity===a.name).reduce((n,s)=>n+s.elapsed_ms,0);
     return <label key={a.id??a.name} className={`activity ${activity===a.name?'selected':''}`}>
      <span className="activity-icon"><Icon size={18}/></span>
      <span className="activity-copy"><strong>{a.short}</strong><small>{work?a.areaName:a.type+(a.areaName?' · '+a.areaName:'')}</small></span>
      {saved>0&&<span className="saved-time" title="Saved today">{duration(saved)}</span>}
      <RadioGroupItem className="activity-radio" value={a.name} id={inputId(`activity-${i}`)}/>
     </label>;
    })}
   </RadioGroup>
   {!loading&&!availableActivities.length&&<p className="secondary">{readOnly?"No active activities.":"No active activities. Add an activity or restore one in Manage activities."}</p>}
  </section>
  <section className="timer-panel focus-panel" aria-label={work?'Work stopwatch':'Learning stopwatch'}>
   <div className="focus-name">{availableActivities.length||active?selected.short:'No activity selected'}</div>
   <div className="timer-face">
    <div className="timer-state">{loading?'Loading your timer':active?.state==='running'?'In session':active?.state==='paused'?'Paused':otherTimer?'A timer is open in the other workspace':'Ready when you are'}</div><div className="digits" role="timer" aria-label={work?'Elapsed work time':'Elapsed learning time'}>{clock(elapsed(active,now))}</div><div className="timer-unit" aria-hidden="true">h · m · s</div></div>
   {!readOnly&&<><div className="controls">{!active?<Button className="primary timer-button" disabled={loading||busy||!!error||!!syncError||otherTimer||!availableActivities.length} onClick={()=>click('start')}><Play size={17}/>Start session</Button>:<><Button className="primary timer-button" disabled={busy||!!error||!!syncError} onClick={()=>click(active.state==='running'?'pause':'resume')}>{active.state==='running'?<Pause size={17}/>:<Play size={17}/>} {active.state==='running'?'Pause':'Resume'}</Button><Button variant="outline" className="timer-button stop" disabled={busy||!!error||!!syncError} onClick={()=>click('stop')}><Square size={15}/>Stop & save</Button></>}</div>
   <div className="discard-row">{active&&<Button variant="ghost" className="discard-button" disabled={busy||timerPending>0||!!error||!!syncError} onClick={e=>requestDelete(active,e.currentTarget)}><Trash2 size={14}/>Discard session</Button>}</div>
   <div className="timer-helper" role="status">{syncError?'Save needs a retry.':busy?'Saving…':timerPending?'Saving in background…':active?'Pause takes a break. Stop saves this session.':''}</div>
   <label className="note-label" htmlFor={inputId('session-note')}>{work?"Session notes":"What I did"} <span>optional</span></label><input id={inputId('session-note')} value={what} maxLength={2000} onChange={e=>{setWhat(e.target.value);try{if(journalKey.current)localStorage.setItem('learning-note-v1:'+journalKey.current,e.target.value);}catch{setRecoveryWarning('Note recovery storage is unavailable. Keep this tab open.');}}} placeholder={work?"What did you work on?":"A lesson, an exercise, a project…"} disabled={busy}/></>}
   <div className="course-link">{selected.link&&<a href={selected.link} target="_blank" rel="noreferrer">Open {selected.short}<ExternalLink size={13}/></a>}<span>{readOnly?"Read-only view of the learner’s timer.":"Timer continues if you close this tab."}</span></div>
  </section>
  <details className="today-panel">
   <summary>
    <span>Today · {date(today)}<small>{todayRecords.length} {timerPending?'':'saved '}{todayRecords.length===1?'session':'sessions'}{work&&<> · {new Set(todayRecords.map(s=>sessionActivity(s,activities).areaId).filter(id=>id&&id!==noProject.id)).size} projects</>}</small></span>
    <strong>{loading?'—':duration(todayRecords.reduce((n,s)=>n+s.elapsed_ms,0))}</strong>
   </summary>
   <div className="today-activities">{work?(todayRecords.length?todayRecords.map(s=><div key={s.id}><span>{s.activity}<br/><small>{sessionActivity(s,activities).areaName}</small></span><strong>{duration(s.elapsed_ms)}</strong></div>):<p className="secondary">No work sessions saved today.</p>):activities.filter(a=>!a.status||a.status==='active'||todayRecords.some(s=>s.activity===a.name)).map(a=><div key={a.name}><span>{a.short}</span><strong>{loading?'—':duration(todayRecords.filter(s=>s.activity===a.name).reduce((n,s)=>n+s.elapsed_ms,0))}</strong></div>)}</div>{work&&<div className="today-footer"><a href={pageLink("history")}>Open work history</a></div>}
  </details></div>
  </div>
  {(error||syncError||message)&&<div className="feedback" role={error||syncError?'alert':'status'}>{error||syncError?<><span>{syncError||error}</span>{syncError?<Button variant="outline" onClick={()=>timerQueue.current!.retry()}><RotateCw size={14}/>Retry save</Button>:<Button variant="outline" disabled={busy} onClick={()=>void load()}><RotateCw size={14}/>Reload records</Button>}{syncError&&!timerQueue.current!.retryable&&<details><summary>Review unsaved timer details</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(timerQueue.current!.recovery(),null,2)}</pre></details>}{syncError&&!timerQueue.current!.retryable&&<Button variant="outline" onClick={()=>{try{timerQueue.current!.reviewConflict(draft=>localStorage.setItem('learning-reviewed-v1:'+recoveryOwner+':'+Date.now(),JSON.stringify(draft)));setTimeout(()=>void load(lastConfirmed.current),0);}catch{setError('Could not keep the recovery copy. Download recovery details first.');}}}>Keep recovery copy and load saved records</Button>}{syncError&&<Button variant="outline" onClick={()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(timerQueue.current!.recovery(),null,2)],{type:'application/json'}));a.download='Learning_Timer_Recovery.json';a.click();URL.revokeObjectURL(a.href);}}>Download recovery details</Button>}{(error||syncError).includes('Please sign in')&&<a href="/signin-with-chatgpt?return_to=%2F" target="_top">Sign in</a>}</>:<><Check size={16}/>{message}</>}</div>}
  <div hidden={screen!=='history'}><section className="history" aria-labelledby={inputId('history-title')}><div className="history-header"><div><h1 id={inputId('history-title')} tabIndex={-1}>{work?"Work history":"Session history"}</h1><p>{filteredHistory.length} {historyFiltered?'matching':timerPending?'':'saved'} {filteredHistory.length===1?'session':'sessions'} · {duration(filteredHistory.reduce((n,s)=>n+s.elapsed_ms,0))}{historyFiltered?' matching filters':' in this stopwatch'}</p></div><div className="history-actions">{!readOnly&&<Button variant="outline" className="export" disabled={busy||timerPending>0||loading||!availableActivities.length} onClick={e=>openManual(e.currentTarget)}><Plus size={15}/>{work?"Log time":"Add session"}</Button>}<Button variant="outline" className="export" onClick={download} disabled={!completed.length||loading||timerPending>0}><Download size={15}/>Export CSV</Button></div></div>
   <div className="report-toolbar history-filter-toolbar"><span className="filter-notice">{historyFiltered?`${filteredHistory.length} of ${completed.length} saved sessions`:'All activities · Newest first'}</span><LearningFilterControls work={work} areas={areas} activities={activities} value={historyFilters} onChange={setHistoryFilters}/></div>
   {!loading&&!error&&completed.length>0&&!filteredHistory.length&&<div className="report-empty"><h3>No sessions match these filters</h3><p>Your saved history is preserved.</p><Button variant="outline" onClick={()=>setHistoryFilters({...emptyFilters})}>Clear all filters</Button></div>}
   {!loading&&!error&&!completed.length&&<Empty className="empty-history"><EmptyTitle>No sessions recorded yet.</EmptyTitle><EmptyDescription>{readOnly?"No saved sessions have been shared yet.":"Stop your first session to save it here."}</EmptyDescription></Empty>}
   {loading&&<p className="loading" role="status">Loading saved sessions…</p>}
   {historyRows}
  </section><footer className="footer">{!work&&<p>Learning_Tracker remains your main record. Exported sessions can be added to its Activity Log; nothing syncs automatically.</p>}<p>India time · Sessions are grouped by the date they started · Paused time is excluded</p><p>{work?"CSV includes all saved Work sessions, regardless of screen filters.":"CSV includes all saved sessions, regardless of screen filters. Use the session IDs in Optional Notes to avoid adding the same session twice."}</p></footer></div>
  <Dialog open={visible&&courseOpen&&(!readOnly||manageAreas)} onOpenChange={open=>{if(!busy)setCourseOpen(open);}}><DialogContent className="manual-dialog" showCloseButton={!busy} onCloseAutoFocus={e=>{e.preventDefault();courseFocus.current?.focus();}}>{manageAreas?<AreaManager readOnly={readOnly} work={work} areas={areas} activities={activities} sessions={sessions} busy={busy} onSave={saveArea} onBack={()=>setManageAreas(false)} onDone={()=>setCourseOpen(false)}/>:<><DialogHeader><DialogTitle>{editingCourse?'Manage activity':'Add an activity'}</DialogTitle><DialogDescription>{editingCourse?'Archive or delete an activity, or update its details. History is preserved unless you explicitly choose to delete it.':'Your activity will be available for the stopwatch and manual sessions.'}</DialogDescription></DialogHeader><form className="manual-form" onSubmit={e=>{e.preventDefault();if(!activityAction)void saveCourse();}}>{editingCourse&&<><ActivityPicker label="Activity to manage" activities={activities.filter(a=>a.status!=='deleted')} id={inputId('activity-to-edit')} value={editingCourse.name} onChange={name=>chooseCourse(activities.find(a=>a.name===name))} disabled={busy}/><p className="secondary">Status: {editingCourse.status??'active'}</p></>}
  {!activityAction&&(!editingCourse?.status||editingCourse.status==='active')&&<><label htmlFor={inputId('course-name')}>Activity name<input id={inputId('course-name')} required maxLength={120} value={courseName} disabled={busy} onChange={e=>setCourseName(e.target.value)} placeholder="e.g. Rust fundamentals" autoFocus/></label><div><div className="area-field-heading"><label htmlFor={inputId('activity-area')}>{work?"Project (optional)":"Learning Area"}</label><Button type="button" variant="ghost" disabled={busy} onClick={()=>setManageAreas(true)}>{work?"Manage projects":"Manage learning areas"}</Button></div><AppSelect id={inputId('activity-area')} className="report-select" required value={courseArea} disabled={busy} onValueChange={value=>setCourseArea(value)}><SelectItem value="__empty__">{work?"Choose a project":"Choose a learning area"}</SelectItem>{areas.filter(a=>work||!a.system||a.id===courseArea).map(a=><SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</AppSelect><p className="field-hint">{work?"Use a project to group related work activities.":"The subject you’re learning."}</p></div>{!work&&<label htmlFor={inputId('activity-type')}>Activity type<Select value={courseType} onValueChange={value=>setCourseType(value as ActivityType)} disabled={busy}><SelectTrigger id={inputId('activity-type')} className="activity-select"><SelectValue/></SelectTrigger><SelectContent className="activity-options activity-type-options" position="popper" align="start" sideOffset={4}>{activityTypes.map(type=><SelectItem key={type} value={type}>{type}</SelectItem>)}</SelectContent></Select></label>}<label htmlFor={inputId('course-link')}>Activity link <span className="optional">optional</span><input id={inputId('course-link')} type="url" maxLength={2048} value={courseLink} disabled={busy} onChange={e=>setCourseLink(e.target.value)} placeholder="https://…"/></label></>}
  {editingCourse?.status==='archived'&&!activityAction&&<label>{work?"Project (optional)":"Learning Area"}<AppSelect className="report-select" required value={courseArea} disabled={busy} onValueChange={value=>setCourseArea(value)}><SelectItem value="__empty__">{work?"Choose a project":"Choose a learning area"}</SelectItem>{areas.filter(a=>work||!a.system||a.id===courseArea).map(a=><SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</AppSelect><Button type="button" variant="ghost" onClick={()=>setManageAreas(true)}>{work?"Manage projects":"Manage learning areas"}</Button></label>}
  {!activityAction&&<p className="area-preserve">{work?"Changing the project regroups this activity’s saved time. Dates, durations and notes stay the same.":"Changing the area regroups this activity’s saved time. Dates, durations and notes stay the same."}</p>}
  {editingCourse&&!activityAction&&<div className="activity-lifecycle">{editingCourse.status==='archived'?<Button type="button" variant="outline" disabled={busy} onClick={()=>void updateActivity('restore')}>Restore activity</Button>:<Button type="button" variant="outline" disabled={busy} onClick={()=>setActivityAction('archive')}>Archive activity</Button>}<Button type="button" variant="outline" disabled={busy} onClick={()=>{setDeleteHistory(false);setActivityAction('delete');}}>Delete activity</Button></div>}
  {activityAction&&<div className="activity-confirmation"><h3>{activityAction==='archive'?'Archive':'Delete'} {editingCourse?.name}?</h3><p>{activityAction==='archive'?'This activity will be hidden from the stopwatch. All history and tracked hours are preserved. You can restore it here.':'This activity will be removed from your activity list. Its history and tracked hours are preserved by default.'}</p>{activityAction==='delete'&&<label className="delete-history-choice"><input type="checkbox" checked={deleteHistory} disabled={busy} onChange={e=>setDeleteHistory(e.target.checked)}/><span>Also permanently delete this activity’s session history and tracked hours</span></label>}{deleteHistory&&<p className="delete-error" role="alert">All sessions for this activity and their hours will be permanently removed. This cannot be undone.</p>}</div>}
  {courseError&&<p className="delete-error" role="alert">{courseError}</p>}<DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={()=>activityAction?setActivityAction(null):setCourseOpen(false)}>{activityAction?'Back':'Cancel'}</Button>{activityAction?<Button type="button" variant={activityAction==='delete'?'destructive':'default'} disabled={busy} onClick={()=>void updateActivity(activityAction)}>{busy?'Saving…':activityAction==='archive'?'Confirm archive':deleteHistory?'Delete activity and history':'Delete activity only'}</Button>:(!editingCourse?.status||editingCourse.status==='active'||editingCourse.status==='archived')&&<Button type="submit" disabled={busy||!courseName.trim()||!courseArea}>{busy?'Saving…':editingCourse?'Save activity':'Add activity'}</Button>}</DialogFooter></form></>}</DialogContent></Dialog>
  <Dialog open={visible&&!readOnly&&manualOpen} onOpenChange={open=>{if(!busy)setManualOpen(open);}}><DialogContent className="manual-dialog" showCloseButton={!busy} onCloseAutoFocus={e=>{e.preventDefault();manualFocus.current?.focus();}}><DialogHeader><DialogTitle>{work?"Log work time":"Add a session"}</DialogTitle><DialogDescription>Dates and times are in India time.</DialogDescription></DialogHeader><form className="manual-form" onSubmit={e=>{e.preventDefault();void saveManual();}}><ActivityPicker label={work?"Work activity":"Learning activity"} activities={availableActivities} id={inputId('manual-activity')} value={manualActivity} onChange={setManualActivity} disabled={busy}/><label htmlFor={inputId('manual-start')}>Start<input id={inputId('manual-start')} type="datetime-local" step="60" required value={manualStart} max={indiaTimestamp(now)} disabled={busy} onChange={e=>setManualStart(e.target.value)}/></label><label htmlFor={inputId('manual-end')}>End<input id={inputId('manual-end')} type="datetime-local" step="60" required value={manualEnd} max={indiaTimestamp(now)} disabled={busy} onChange={e=>setManualEnd(e.target.value)}/></label><div className="manual-duration">Duration <strong>{manualPreview||'Choose a valid time range'}</strong></div><label htmlFor={inputId('manual-note')}>{work?"Session notes":"What I did"} <span className="optional">optional</span><input id={inputId('manual-note')} maxLength={2000} value={manualWhat} disabled={busy} onChange={e=>setManualWhat(e.target.value)} placeholder={work?"What did you work on?":"A lesson, an exercise, a project…"}/></label>{manualError&&<p className="delete-error" role="alert">{manualError}</p>}<DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={()=>setManualOpen(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy?'Saving…':'Save session'}</Button></DialogFooter></form></DialogContent></Dialog>
  <AlertDialog open={visible&&!readOnly&&!!deleteTarget} onOpenChange={open=>{if(!open&&!busy){setDeleteTarget(null);setDeleteError('');}}}><AlertDialogContent className="delete-dialog" onCloseAutoFocus={e=>{e.preventDefault();const target=deleteFocus.current; if(target?.isConnected)target.focus();else document.getElementById(inputId(screen==='history'?'history-title':'stopwatch-title'))?.focus();}}><AlertDialogHeader><AlertDialogTitle>{deleteTarget?.state==='stopped'?'Delete this session?':'Discard this session?'}</AlertDialogTitle><AlertDialogDescription>{deleteTarget&&<><strong>{deleteTarget.activity}</strong><br/>{date(deleteTarget.day)} · {time(deleteTarget.started_at)}<br/>{deleteTarget.state==='stopped'?'This record will be removed from history and its time removed from your stopwatch totals.':'The current timer will be cleared without saving it to history.'} This cannot be undone.{!work&&' Learning_Tracker is unchanged.'}</>}</AlertDialogDescription></AlertDialogHeader>{deleteError&&<p className="delete-error" role="alert">{deleteError}</p>}<AlertDialogFooter><AlertDialogCancel disabled={busy}>Keep session</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={e=>{e.preventDefault();void confirmDelete();}}>{busy?'Deleting…':deleteTarget?.state==='stopped'?'Delete session':'Discard session'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
 </main>;
}
