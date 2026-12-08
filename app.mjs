import {createDriveBackup,loadDriveSignIn} from './drive.mjs?v=23';
import {installKeyboardHandling} from './keyboard.mjs?v=9';
import {LIBRARY,MODES,uid,clone,newSet,newExercise,initialData,startWorkout,finishWorkout,validSet,workoutStats,displayWeight,toKg,validateData,mergeData,toCSV,removeWorkout,usesAddedWeight,THEMES,nextRoutine,routineForWorkout} from './model.mjs?v=31';
import {groupProgressWorkouts,progressPeriods,summarizeProgress} from './progress.mjs?v=31';
import {animatedLiftingArt,drawLiftingArt} from './lifting-art.mjs?v=36';
import {readData,writeData} from './storage.mjs';
const $=s=>document.querySelector(s), main=$('#main'), modal=$('#modal');
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const drive=createDriveBackup({getBackup:()=>serializeBackup(),onChange:showDriveState});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data,view='',saveQueue=Promise.resolve(),saveFailed=false,saveVersion=0,editRoutine=null,pickerTarget=null,pendingImport=null,selectedExercise='',selectedProgressMetric='',search='',deferredInstall=null,toastTimeout,lockHeld=false;
let selectedProgressWorkout='all',selectedProgressPeriod='28d';
let liftingArtFrame=0;
const names={train:['◫','Train'],session:['▷','Workout'],history:['▤','History'],progress:['↗','Progress'],settings:['⚙','Settings']};
const date=(s,opts={month:'short',day:'numeric'})=>new Date(s).toLocaleDateString(undefined,opts);
const num=v=>new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(v);
const fmtTime=sec=>{sec=Math.max(0,Math.floor(sec));return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');};
const duration=w=>fmtTime((Date.parse(w.endedAt||new Date())-Date.parse(w.startedAt))/1000);
const unit=()=>data.settings.unit;
const library=()=>[...LIBRARY,...data.customExercises];
function toast(message,{success=false}={}){
  const notice=$('#toast');
  $('#toast-message').textContent=message;
  $('#toast-check').hidden=!success;
  $('#toast-status').textContent=message;
  notice.classList.add('is-visible');
  clearTimeout(toastTimeout);
  // Keep actionable messages visible longer than short confirmations.
  const duration=Math.max(2200,1400+message.length*40);
  toastTimeout=setTimeout(()=>{
    notice.classList.remove('is-visible');
    $('#toast-status').textContent='';
  },duration);
}
function error(message){$('#error-banner').textContent=message;$('#error-banner').hidden=false;}
function updateSaveStatus(text,bad=false){$('#save-status').textContent=text;$('#save-status').classList.toggle('error',bad);}
function persist(){const snapshot=clone(data),version=++saveVersion;updateSaveStatus('Saving on device…');saveQueue=saveQueue.catch(()=>{}).then(()=>writeData(snapshot));return saveQueue.then(()=>{if(version===saveVersion){saveFailed=false;updateSaveStatus('Saved on device');$('#error-banner').hidden=true;}return true;}).catch(e=>{saveFailed=true;updateSaveStatus('Not saved',true);error('Device storage could not save your changes. Export a JSON backup now, then free storage and retry. '+e.message);return false;});}
function applyTheme(){
  const root=document.documentElement;
  root.dataset.theme=data.settings.theme;
  const theme=getComputedStyle(root);
  $('meta[name="theme-color"]').content=theme.getPropertyValue('--bg').trim();
  paintLiftingArt({theme});
}
function liftingArt(kind,size='heading'){
  const width={hero:480,heading:320,badge:240}[size];
  return `<canvas class="lifting-art lifting-art-${size}" data-lifting-art="${kind}" width="${width}" height="${width*13/20}" aria-hidden="true"></canvas>`;
}
function seedDriftingGear(){
  const layer=$('#ambient-gear');
  const equipment=['plate','kettlebell','dumbbell','collar'];
  layer.hidden=document.hidden;
  layer.innerHTML=Array.from({length:18},(_,index)=>{
    const kind=equipment[index%equipment.length];
    const duration=19+(index*7)%15;
    const delay=(index*4.67)%duration;
    const position=(index*5.5+1.5)%100;
    const size=32+(index*7)%17;
    const drift=(index%2?-1:1)*(12+(index*13)%33);
    const tilt=(index%2?-1:1)*(14+(index*5)%30);
    const opacity=.19+(index%4)*.04;
    return `<span class="gear-particle" style="--gear-lane:${position}%;--gear-size:${size}px;--gear-drift:${drift}px;--gear-tilt:${tilt}deg;--gear-time:${duration}s;--gear-delay:-${delay.toFixed(2)}s;--gear-opacity:${opacity.toFixed(2)}"><canvas data-lifting-art="${kind}" data-drifting-gear width="90" height="78"></canvas></span>`;
  }).join('');
}
function paintLiftingArt({theme}={}){
  cancelAnimationFrame(liftingArtFrame);
  liftingArtFrame=0;
  const canvases=document.querySelectorAll('[data-lifting-art]');
  if(!canvases.length)return;
  const colors=theme??getComputedStyle(document.documentElement);
  const palette={
    accent:colors.getPropertyValue('--accent').trim(),
    soft:colors.getPropertyValue('--soft').trim(),
    surface:colors.getPropertyValue('--surface').trim()
  };
  const moving=[];
  for(const canvas of canvases){
    if(Object.hasOwn(canvas.dataset,'driftingGear')){
      if(!document.hidden&&!reducedMotion.matches)drawLiftingArt(canvas,palette);
      continue;
    }
    const play=!document.hidden&&!reducedMotion.matches&&animatedLiftingArt.has(canvas.dataset.liftingArt);
    drawLiftingArt(canvas,palette,play ? .2 : 1);
    if(play)moving.push(canvas);
  }
  if(!moving.length)return;
  const period=4800;
  let started;
  let lastDraw=-Infinity;
  function tick(now){
    started??=now;
    if(now-lastDraw>=32){
      const phase=((now-started)%period)/period;
      const frame=.6-.4*Math.cos(phase*Math.PI*2);
      for(const canvas of moving)drawLiftingArt(canvas,palette,frame);
      lastDraw=now;
    }
    liftingArtFrame=requestAnimationFrame(tick);
  }
  liftingArtFrame=requestAnimationFrame(tick);
}
function go(name){if(location.hash==='#'+name)render();else location.hash=name;}
function nav(){const html=Object.entries(names).map(([key,[icon,label]])=>`<a href="#${key}" class="nav-link ${view===key?'active':''}" ${view===key?'aria-current="page"':''}><span class="nav-icon" aria-hidden="true">${icon}</span>${label}</a>`).join('');$('#desktop-nav').innerHTML=html;$('#mobile-nav').innerHTML=html;}
function heading(title,subtitle,action='',art=''){return `<div class="page-heading row"><div class="page-intro"><div><p class="eyebrow muted" style="margin:0 0 12px">YOUR PERSONAL TRAINING SPACE</p><h1>${title}</h1><p class="muted">${subtitle}</p></div>${art?liftingArt(art):''}</div>${action}</div>`;}
function empty(title,description,action=''){return `<div class="empty"><h3>${title}</h3><p>${description}</p>${action}</div>`;}
function render(){
  const previousView=view;
  const route=location.hash.slice(1);
  view=Object.hasOwn(names,route)?route:'train';
  nav();
  main.dataset.view=view;
  document.body.dataset.view=view;
  main.classList.toggle('view-enter',previousView!==view);
  main.innerHTML=({train:renderTrain,session:renderSession,history:renderHistory,progress:renderProgress,settings:renderSettings}[view])();
  paintLiftingArt();
  if(previousView!==view&&view==='train')$('.app-shell').scrollTop=0;
  updateTimers();
  showDriveState();
  if(view==='settings'&&drive.state().clientId&&navigator.onLine!==false)loadDriveSignIn().catch(()=>{});
}
function renderTrain(){const suggested=nextRoutine(data.routines,data.workouts),active=data.active;const now=new Date(),monday=new Date(now);monday.setDate(now.getDate()-(now.getDay()+6)%7);monday.setHours(0,0,0,0);const week=data.workouts.filter(w=>Date.parse(w.startedAt)>=+monday&&Date.parse(w.startedAt)<=Date.now());const days=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(d.getDate()+i);const trained=week.some(w=>new Date(w.startedAt).toDateString()===d.toDateString());return `<div class="week-day ${trained?'done':''}">${['M','T','W','T','F','S','S'][i]}<span>${trained?'✓':d.getDate()}</span></div>`;}).join('');
return heading('Your next stronger day.',date(now,{weekday:'long',month:'long',day:'numeric'}),'<button class="secondary" data-action="start-empty">+ Empty workout</button>')+`<div class="hero-layout"><section class="hero"><span class="eyebrow">${active?'PICK UP WHERE YOU LEFT OFF':suggested?'NEXT UP':'READY WHEN YOU ARE'}</span><h2>${esc(active?.name||suggested?.name||'Make today count.')}</h2><p class="small" style="margin-top:8px">${active?'Your unfinished workout is saved on this device.':suggested?suggested.exercises.length+' exercises · Your pace, your progress':'Start a freestyle workout or create your first routine.'}</p><div class="hero-footer"><div><div class="hero-detail">${esc((active||suggested)?.exercises.slice(0,3).map(e=>e.name).join(' / ')||'Every rep starts somewhere.')}</div><button data-action="${active?'resume':suggested?'start':'start-empty'}" ${suggested?`data-id="${esc(suggested.id)}"`:''}>${active?'Resume workout':'Start workout'}</button></div>${liftingArt('barbell','hero')}</div></section><section class="summary-panel"><div class="row"><div class="art-label">${liftingArt('plate','badge')}<span class="eyebrow muted">THIS WEEK</span></div><span class="badge">${week.length?'Nice work':'A fresh start'}</span></div><div class="summary-number">${week.length} <small>workout${week.length===1?'':'s'}</small></div><div class="week" aria-label="Your training days this week">${days}</div></section></div>
<section class="section"><div class="section-head row"><h2>Your routines <span class="muted small">/ ${data.routines.length}</span></h2><button class="ghost" data-action="new-routine">+ New routine</button></div><div class="routine-grid">${data.routines.map((r,i)=>`<article class="routine-card"><div class="row"><span class="eyebrow muted">${r.exercises.length} EXERCISES</span><span class="badge">${r.exercises.reduce((n,e)=>n+e.sets.length,0)} sets</span></div><h3>${esc(r.name)}</h3><div class="exercise-preview">${r.exercises.slice(0,4).map(e=>esc(e.name)).join('<br>')}${r.exercises.length>4?'<br>+ '+(r.exercises.length-4)+' more':''}</div><div class="actions"><button class="primary" data-action="start" data-id="${esc(r.id)}">Start workout</button><button class="secondary" data-action="edit-routine" data-id="${esc(r.id)}">Edit</button></div></article>`).join('')}</div>${!data.routines.length?empty('Build your starting point.','Save the exercises you train together.','<button data-action="new-routine">Create routine</button>'):''}</section><section class="section"><div class="section-head row"><h2>Last session</h2><a href="#history" class="small">View history</a></div>${data.workouts.length?historyCard([...data.workouts].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt))[0]):empty('Your story starts here.','Completed workouts will appear here. Start a routine or go freestyle.')}</section>`;}
function lastPerformance(exercise){const last=[...data.workouts].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt)).flatMap(w=>w.exercises).find(e=>e.exerciseId===exercise.exerciseId);return last?.sets.filter(s=>s.done)||[];}
function setDescription(set,exercise){
  const {mode}=exercise;
  if(mode==='duration')return fmtTime(set.seconds||0);
  if(mode==='distance')return `${num(set.distance||0)} km · ${fmtTime(set.seconds||0)}`;
  const reps=`${set.reps??'—'} reps`;
  const weight=`${num(displayWeight(set.weight,unit())||0)} ${unit()}`;
  if(mode==='weight')return `${weight} × ${reps}`;
  if(usesAddedWeight(exercise)&&set.weight>0)return `+${weight} × ${reps}`;
  return reps;
}
function renderSession(){const w=data.active;if(!w)return heading('Room for one more rep.','Start with a routine, or make it up as you go.','','dumbbell')+empty('No workout in progress.','Your next session is one tap away.','<button class="primary" data-action="start-empty">Start empty workout</button> <button class="secondary" data-action="train">Choose a routine</button>');const stats=workoutStats(w);return `<section class="session-top"><div class="row wrap"><div class="art-label">${liftingArt('dumbbell','badge')}<span class="eyebrow muted">WORKOUT IN PROGRESS</span></div><div class="actions"><button class="ghost" data-action="discard">Discard</button><button class="primary" data-action="finish">Finish workout</button></div></div><label class="session-title"><span class="sr-only">Workout name</span><input data-workout="name" value="${esc(w.name)}" maxlength="200"></label><div class="metrics"><div class="metric"><strong id="duration">${duration(w)}</strong><span>Duration</span></div><div class="metric"><strong id="completed-sets">${stats.sets}</strong><span>Sets completed</span></div><div class="metric"><strong id="total-volume">${num(displayWeight(stats.volume,unit()))} ${unit()}</strong><span>Working volume</span></div></div></section>
${w.exercises.map((e,index)=>exerciseCard(e,index)).join('')}${!w.exercises.length?empty('What are we training?','Add your first exercise to start logging sets.'):''}<button class="secondary" data-action="add-exercise" style="width:100%;margin-top:20px">+ Add exercises</button><label class="workout-note">Workout notes<textarea data-workout="notes" maxlength="10000" placeholder="Energy, technique, things to remember…">${esc(w.notes)}</textarea></label><p class="small muted" style="margin-top:15px">Every change is saved on this device. You can close the app and resume later.</p>`;}
function exerciseCard(e,index){const previous=lastPerformance(e);const addedWeight=usesAddedWeight(e);const weight=e.mode==='weight'||addedWeight,reps=['weight','bodyweight'].includes(e.mode),distance=e.mode==='distance';return `<article class="exercise-card" data-exercise="${esc(e.id)}"><div class="exercise-header row"><div class="exercise-title"><span class="exercise-number">${String(index+1).padStart(2,'0')}</span><div><h3>${esc(e.name)}</h3><p class="small muted">${addedWeight?'Reps · added weight optional':MODES[e.mode]}</p></div></div><button class="icon-button" data-action="exercise-menu" data-id="${esc(e.id)}" aria-label="Options for ${esc(e.name)}">⋯</button></div><table class="set-table"><thead><tr><th>Set type</th><th class="previous">Previous</th>${weight?`<th>${addedWeight?'Added':'Weight'} (${unit()})</th>`:''}${distance?'<th>km</th>':''}<th>${reps?'Reps':'Seconds'}</th><th>Done</th></tr></thead><tbody>${e.sets.map((s,i)=>`<tr class="${s.done?'completed':''}" data-set="${esc(s.id)}"><td>${renderDropdown('set-type',e.name+' set '+(i+1)+' type',s.type,[['working','Working',i+1],['warmup','Warm-up','Warm'],['drop','Drop set','Drop'],['failure','Failure','Fail']],{compact:true})}</td><td class="previous">${previous[i]?esc(setDescription(previous[i],e)):'—'}</td>${weight?`<td><input type="number" min="0" max="10000" step="any" inputmode="decimal" aria-label="${esc(e.name)} set ${i+1} ${addedWeight?'added weight':'weight'} ${unit()}" data-field="weight" value="${displayWeight(s.weight,unit())}" ${addedWeight?'placeholder="0"':''}></td>`:''}${distance?`<td><input type="number" min="0.001" max="100000" step="any" inputmode="decimal" aria-label="${esc(e.name)} set ${i+1} distance km" data-field="distance" value="${s.distance??''}"></td>`:''}<td><input type="number" min="1" max="${reps?10000:864000}" step="1" inputmode="numeric" aria-label="${esc(e.name)} set ${i+1} ${reps?'reps':'seconds'}" data-field="${reps?'reps':'seconds'}" value="${(reps?s.reps:s.seconds)??''}"></td><td><button class="check" data-action="complete-set" data-preserve-scroll aria-label="${s.done?'Uncheck':'Complete'} ${esc(e.name)} set ${i+1}" aria-pressed="${s.done}"><span class="check-mark" aria-hidden="true">✓</span></button></td></tr>`).join('')}</tbody></table><div class="exercise-footer"><div class="actions"><button class="ghost" data-action="add-set">+ Add set</button><button class="ghost" data-action="remove-set" aria-label="Remove last set of ${esc(e.name)}">− Last set</button></div><label>Rest <input type="number" min="0" max="3600" step="1" data-exercise-field="rest" value="${e.rest}" aria-label="Rest seconds for ${esc(e.name)}"> sec</label></div><textarea class="exercise-note" aria-label="Notes for ${esc(e.name)}" data-exercise-field="notes" placeholder="Exercise notes…" maxlength="10000">${esc(e.notes)}</textarea></article>`;}
function historyCard(w){const stats=workoutStats(w);return `<article class="history-entry"><details class="history-card"><summary><div class="row wrap"><div><p class="tiny muted">${esc(date(w.startedAt,{weekday:'short',month:'short',day:'numeric',year:'numeric'}))}</p><h3 class="text-break" style="margin:5px 0">${esc(w.name)}</h3><p class="small muted">${stats.minutes} min · ${stats.sets} sets · ${w.exercises.filter(e=>e.sets.some(s=>s.done)).length} exercises</p></div><span class="badge">${num(displayWeight(stats.volume,unit()))} ${unit()} volume</span></div></summary><div class="history-details">${w.notes?`<p class="small">${esc(w.notes)}</p>`:''}${w.exercises.filter(e=>e.sets.some(s=>s.done)).map(e=>`<div class="history-exercise"><h3>${esc(e.name)}</h3>${e.sets.filter(s=>s.done).map((s,i)=>`<div class="history-set">${i+1}. ${esc(setDescription(s,e))}${s.type!=='working'?' · '+esc(s.type):''}</div>`).join('')}${e.notes?`<p class="tiny muted">${esc(e.notes)}</p>`:''}</div>`).join('')}<div class="actions"><button class="secondary" data-action="repeat" data-id="${esc(w.id)}">Repeat workout</button><button class="ghost" data-action="workout-to-routine" data-id="${esc(w.id)}">Save as routine</button></div></div></details><div class="history-actions"><button class="danger" data-action="delete-workout" data-id="${esc(w.id)}" aria-label="Delete ${esc(w.name)} from ${esc(date(w.startedAt))}">Delete workout</button></div></article>`;}
function renderHistory(){const filtered=[...data.workouts].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt)).filter(w=>(w.name+' '+w.exercises.map(e=>e.name).join(' ')).toLowerCase().includes(search.toLowerCase()));return heading('Work, recorded.',`${data.workouts.length} completed workout${data.workouts.length===1?'':'s'} on this device.`,`<div class="actions"><button class="secondary" data-action="export-history">Export JSON</button><button class="secondary" data-action="import">Import</button></div>`,'logbook')+`<label style="margin-bottom:22px">Search history<input id="history-search" placeholder="Workout or exercise…" value="${esc(search)}" type="search"></label><div class="history-list" id="history-results">${filtered.map(historyCard).join('')||empty(data.workouts.length?'No matching workouts.':'A history worth building.','Completed workouts appear here, ready to repeat or export.','<button data-action="train">Go to training</button>')}</div>`;}
const progressMetrics = {
  estimate: ['Estimated 1-rep max','load'],
  load: ['Heaviest set','load'],
  volume: ['Working volume','volume'],
  bestReps: ['Most reps in a set','reps'],
  reps: ['Total reps','reps'],
  bestTime: ['Longest set','time'],
  time: ['Total time','time'],
  bestDistance: ['Longest distance in a set','distance'],
  distance: ['Total distance','distance'],
  sets: ['Working sets','sets']
};
function progressValue(value,metric){
  if(value===undefined)return '—';
  const kind=progressMetrics[metric][1];
  if(kind==='time')return fmtTime(value);
  if(kind==='load'||kind==='volume')return `${num(displayWeight(value,unit()))} ${unit()}${kind==='volume'?'·reps':''}`;
  return `${num(value)}${kind==='distance'?' km':kind==='reps'?' reps':''}`;
}
function renderProgress(){
  const title=heading('Stronger over time.','View training stats by workout and date range.','','progress');
  if(!data.workouts.length)return title+empty('Your progress starts with a workout.','Finish a workout to see your training averages and exercise trends.','<button class="primary" data-action="train">Go to training</button>');
  const groups=groupProgressWorkouts(data.workouts,data.routines);
  const group=groups.find(item=>item.key===selectedProgressWorkout);
  selectedProgressWorkout=group?.key??'all';
  const nameCounts=new Map([['all workouts',1]]);
  for(const item of groups){
    const name=item.name.trim().toLowerCase();
    nameCounts.set(name,(nameCounts.get(name)??0)+1);
  }
  const workoutOptions=[['all','All workouts'],...groups.map(item=>{
    if(nameCounts.get(item.name.trim().toLowerCase())===1)return [item.key,item.name];
    const kind=item.routine?'Routine':item.routineId!=null?'Archived routine':'Named workout';
    return [item.key,`${item.name} · ${kind} · ${date(item.latest,{month:'short',day:'numeric',year:'numeric'})}`];
  })];
  const filters=`<div class="panel progress-filters progress-controls" role="group" aria-label="Progress filters">
    ${renderDropdown('progress-workout','Workout',selectedProgressWorkout,workoutOptions,{showLabel:true})}
    ${renderDropdown('progress-period','Date range',selectedProgressPeriod,progressPeriods,{showLabel:true})}
  </div>`;
  const routines=group?(group.routine?[group.routine]:[]):data.routines;
  const summary=summarizeProgress(group?.workouts??data.workouts,routines,Date.now(),selectedProgressPeriod);
  if(!summary.workouts)return title+filters+empty('No workouts in this range.','Choose a longer date range or another workout.');
  const minuteLabel=minutes=>minutes===null?'—':minutes>0&&minutes<1?'<1 min':`${num(Math.round(minutes))} min`;
  const frequency=summary.weeklyWorkouts<.01?'<0.01':new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(summary.weeklyWorkouts);
  const totals=[
    ['Workouts per week',frequency],
    ['Average workout time',minuteLabel(summary.averageMinutes)],
    ['Workout time per week',minuteLabel(summary.weeklyMinutes)],
    ['Workouts logged',num(summary.workouts)],
    ['Completed sets',num(summary.sets)],
    ['Exercises trained',num(summary.trained.length)]
  ];
  const grid=totals.map(([label,value])=>`<div class="panel"><span class="small muted">${label}</span><strong>${esc(value)}</strong></div>`).join('');
  return title+filters+`<div class="progress-grid">${grid}</div>
    <p class="small muted progress-note">Workout time runs from start to finish. ${selectedProgressPeriod==='all'?'Weekly averages start with the first matching workout, with a minimum of one week.':'Weekly averages include the full date range.'}</p>
    ${renderExerciseProgress(summary.trained)}
    <div class="section progress-insights">
      ${renderPopularExercises(summary.popular)}
      ${renderTrainingFocus(summary,routines.length>0)}
    </div>`;
}
function renderPopularExercises(exercises){
  return `<section class="panel"><h2>Most trained exercises</h2>
    <p class="small muted progress-note">Ranked by matching workouts, then by working sets.</p>
    ${exercises.length?`<ol class="progress-list">${exercises.map(exercise=>`<li><strong>${esc(exercise.name)}</strong><span class="small muted">${exercise.sessions.length} ${exercise.sessions.length===1?'workout':'workouts'} · ${exercise.workingSets} ${exercise.workingSets===1?'set':'sets'}</span></li>`).join('')}</ol>`:'<p class="small muted">Log a working set to start your ranking.</p>'}
  </section>`;
}
function renderTrainingFocus({declines,missed},hasRoutines){
  const lower=declines.map(({exercise,metric,change,addedLoad})=>{
    const label=addedLoad===null?progressMetrics[metric][0]:addedLoad===0?'Reps at bodyweight':`Reps at +${num(displayWeight(addedLoad,unit()))} ${unit()}`;
    return `<li><strong>${esc(exercise.name)}</strong><span class="small muted">${esc(label)} down ${num(-change*100)}%</span></li>`;
  }).join('');
  const gaps=missed.map(exercise=>`<li><strong>${esc(exercise.name)}</strong><span class="small muted">${esc(exercise.routine)}</span></li>`).join('');
  return `<section class="panel"><h2>What to review</h2>
    <h3>Recent performance dips</h3>
    <p class="small muted progress-note">Compares the latest two matching sessions with the two before them and flags dips of 5% or more. All four must be within 56 days, with at least one in the last 28.</p>
    ${lower?`<ul class="progress-list">${lower}</ul><p class="small muted progress-note">If the dip was unplanned, check your recent sets before increasing the load.</p>`:'<p class="small muted">No dips flagged from four comparable sessions.</p>'}
    ${hasRoutines?`<h3>Routine exercises missed</h3>
    ${gaps?`<p class="small muted progress-note">These have no matching working sets in the last 28 days. Revisit them if they still fit your plan.</p><ul class="progress-list">${gaps}</ul>`:'<p class="small muted">No routine exercises to flag from recent history.</p>'}`:''}
  </section>`;
}
function renderExerciseProgress(trained){
  const exercise=trained.find(item=>item.key===selectedExercise)??trained[0];
  if(!exercise)return '';
  selectedExercise=exercise.key;
  const {sessions}=exercise;
  const options=Object.keys(progressMetrics).filter(metric=>sessions.some(session=>session.metrics[metric]!==undefined));
  if(!options.includes(selectedProgressMetric))selectedProgressMetric=options[0];
  const exerciseOptions=trained.map(item=>[item.key,item.name]);
  const measureOptions=options.map(metric=>[metric,progressMetricLabel(exercise,metric)]);
  return `<section class="panel section exercise-progress">
    <h2>Exercise progress</h2>
    <div class="progress-controls">
      ${renderDropdown('progress-exercise','Exercise',selectedExercise,exerciseOptions,{showLabel:true})}
      ${options.length?renderDropdown('progress-measure','Measure',selectedProgressMetric,measureOptions,{showLabel:true}):''}
    </div>
    ${options.length?renderExerciseTrend(exercise,selectedProgressMetric):empty('No working sets yet.','Complete a set other than a warm-up to see this exercise’s trend.')}
  </section>`;
}
function progressMetricLabel(exercise,metric){
  return metric==='load'&&exercise.addedWeight?'Heaviest added weight':progressMetrics[metric][0];
}
function renderDropdown(control,label,selected,options,{showLabel=false,compact=false}={}){
  const [,name,short=name]=options.find(([value])=>value===selected);
  const binding=control==='set-type'?'data-field="type"':control==='unit'?'data-setting="unit"':`id="${control}"`;
  return `<div class="dropdown${compact?' dropdown-compact':''}">
    ${showLabel?`<span class="dropdown-label">${esc(label)}</span>`:''}
    <details data-dropdown="${control}" data-label="${esc(label)}">
      <summary aria-label="${esc(label+': '+name)}"><span>${esc(short)}</span></summary>
      <input type="hidden" ${binding} value="${esc(selected)}">
      <div class="dropdown-options" role="group" aria-label="${esc(label)}">
        ${options.map(([value,title,display=title])=>`<button type="button" data-action="dropdown-option" data-id="${esc(value)}" data-display="${esc(display)}" aria-pressed="${value===selected}">${esc(title)}</button>`).join('')}
      </div>
    </details>
  </div>`;
}
function chooseDropdownOption(button){
  const dropdown=button.closest('[data-dropdown]');
  const field=dropdown.querySelector('input');
  const summary=dropdown.querySelector('summary');
  dropdown.open=false;
  summary.focus({preventScroll:true});
  if(field.value===button.dataset.id)return;
  dropdown.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed','false');
  button.setAttribute('aria-pressed','true');
  summary.querySelector('span').textContent=button.dataset.display;
  summary.setAttribute('aria-label',dropdown.dataset.label+': '+button.textContent);
  field.value=button.dataset.id;
  field.dispatchEvent(new Event('input',{bubbles:true}));
}
function renderExerciseTrend(exercise,metric){
  const {sessions}=exercise;
  const label=progressMetricLabel(exercise,metric);
  const latest=sessions.at(-1).metrics[metric];
  const best=sessions.reduce((max,session)=>Math.max(max,session.metrics[metric]??0),0);
  const time=progressMetrics[metric][1]==='time';
  const metrics= [
    ['Latest workout',progressValue(latest,metric)],
    ['Best in range',progressValue(best,metric)],
    ['Workouts logged',num(sessions.length)]
  ].map(([title,value])=>`<div class="metric"><span>${title}</span><strong>${value}</strong></div>`).join('');
  const hasBestSet=sessions.some(session=>session.bestSet[metric]);
  const rows=sessions.slice(-12).reverse().map(session=>`<tr>
    <td>${esc(date(session.startedAt,{month:'short',day:'numeric',year:'numeric'}))}</td><td>${progressValue(session.metrics[metric],metric)}</td>
    ${hasBestSet?`<td>${session.bestSet[metric]?esc(setDescription(session.bestSet[metric],exercise)):'—'}</td>`:''}
  </tr>`).join('');
  const explanation=metric==='estimate'?'Estimated from sets of 1–10 reps, excluding drop sets. Changes in effort can affect the estimate.'
    :metric==='volume'?(exercise.addedWeight?'Adds up added weight × reps for each set.':'Adds up weight × reps for each set.')
      :metric==='bestReps'&&exercise.addedWeight?'Rep counts can vary with added weight. Check the corresponding set below.':'';
  return `<div class="metrics exercise-progress-metrics">${metrics}</div>
    ${progressChart(sessions,metric,label,time)}
    ${explanation?`<p class="small muted progress-note">${explanation}</p>`:''}
    ${sessions.length>12?'<p class="small muted progress-note">Table shows the latest 12 matching workouts.</p>':''}
    <table class="progress-table"><thead><tr><th scope="col">Date</th><th scope="col">${label}</th>${hasBestSet?'<th scope="col">Set</th>':''}</tr></thead><tbody>${rows}</tbody></table>
    <p class="small muted progress-note">Exercise trends exclude warm-up sets.</p>`;
}
function progressChart(rows,metric,label,time){
  const points=rows.filter(session=>session.metrics[metric]!==undefined).map(session=>({
    startedAt:session.startedAt,
    value:['load','volume'].includes(progressMetrics[metric][1])?displayWeight(session.metrics[metric],unit()):session.metrics[metric]
  }));
  if(!points.length)return '<p class="small muted">No matching values for this measure.</p>';
  const axis=value=>time?fmtTime(value):new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(value);
  const max=Math.max(1,...points.map(point=>point.value))*1.12;
  const w=480,h=180,left=54,right=18,top=16,bottom=30;
  const first=points[0].startedAt,last=points.at(-1).startedAt;
  const t0=Date.parse(first),t1=Date.parse(last);
  const dateLabel=value=>date(value,{month:'short',day:'numeric',year:'numeric'});
  const x=point=>t1===t0?(w+left-right)/2:left+(Date.parse(point.startedAt)-t0)/(t1-t0)*(w-left-right);
  const y=value=>h-bottom-value/max*(h-top-bottom);
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)} across ${points.length} matching workouts">
    ${[0,.5,1].map(f=>`<line class="grid" x1="${left}" x2="${w-right}" y1="${y(f*max)}" y2="${y(f*max)}"/><text x="${left-8}" y="${y(f*max)+4}" text-anchor="end">${axis(f*max)}</text>`).join('')}
    <polyline class="trend" points="${points.map(point=>x(point)+','+y(point.value)).join(' ')}"/>
    ${(points.length<=120?points:[points[0],points.at(-1)]).map(point=>`<circle class="point" cx="${x(point)}" cy="${y(point.value)}" r="3.5"><title>${esc(dateLabel(point.startedAt))} · ${esc(time?fmtTime(point.value):num(point.value))}</title></circle>`).join('')}
    <text x="${left}" y="${h-8}">${esc(dateLabel(first))}</text>
    ${t1!==t0?`<text x="${w-right}" y="${h-8}" text-anchor="end">${esc(dateLabel(last))}</text>`:''}
  </svg>`;
}
function themePicker(){
  const options=Object.entries(THEMES).map(([id,name])=>`
    <label class="theme-choice">
      <input class="sr-only" type="radio" name="appearance" data-setting="theme" value="${id}" ${data.settings.theme===id?'checked':''}>
      <span class="theme-option">
        <span class="theme-swatch" data-palette="${id}" aria-hidden="true"><span></span><span></span></span>
        ${name}
      </span>
    </label>`).join('');
  return `<fieldset class="theme-picker"><legend>Appearance</legend><div class="theme-grid">${options}</div></fieldset>`;
}
function renderDrivePanel(){
  return `<section class="panel">
    <h2>Google Drive backup</h2>
    <p class="small muted">Save a copy of your Lift data to your Google Drive. Keep Lift open until the upload finishes.</p>
    <div class="setting-row row" id="drive-auto-row" hidden>
      <label class="drive-toggle"><input type="checkbox" id="drive-auto"> Back up after saving a workout</label>
    </div>
    <div class="actions" style="margin-top:12px">
      <button class="secondary" data-action="drive-setup">Set up Google Drive</button>
      <button class="primary" id="drive-connect" data-action="drive-connect" hidden>Connect Drive</button>
      <button class="primary" id="drive-upload" data-action="drive-upload" hidden>Back up now</button>
      <button class="secondary" id="drive-disconnect" data-action="drive-disconnect" hidden>Disconnect</button>
    </div>
    <p id="drive-status" role="status" class="small muted" style="margin-top:12px"></p>
  </section>`;
}
function showDriveState(state=drive.state()){
  const notice=$('#drive-activity');
  notice.textContent=state.message;
  notice.hidden=view==='settings'||!state.message||!state.busy&&!state.pending&&!state.lastBackup;
  const status=$('#drive-status');
  if(!status)return;
  const active=state.busy||state.connecting;
  const setup=$('[data-action="drive-setup"]');
  setup.textContent=state.clientId?'Edit Drive setup':'Set up Google Drive';
  setup.disabled=active;
  const auto=$('#drive-auto');
  $('#drive-auto-row').hidden=!state.clientId;
  auto.checked=state.auto;
  auto.disabled=active;
  const connect=$('#drive-connect');
  connect.hidden=!state.clientId||state.authorized;
  connect.textContent=state.pending||state.lastBackup?'Reconnect Drive':'Connect Drive';
  connect.disabled=active;
  const upload=$('#drive-upload');
  upload.hidden=!state.authorized;
  upload.disabled=active;
  const disconnect=$('#drive-disconnect');
  disconnect.hidden=!state.authorized&&!state.auto&&!state.pending;
  disconnect.disabled=active;
  const details=state.authorized?'Connected for this session.':state.clientId?'Connect to upload to Drive.':'Set up a Google OAuth Web client to get started.';
  const backup=state.lastBackup?' Last backup: '+new Date(state.lastBackup).toLocaleString()+'.':'';
  status.textContent=(state.message||details)+backup;
}
function driveSetup(){
  openModal('Set up Google Drive',`<form novalidate><div class="stack">
    <p class="small muted">Enable the Google Drive API in a Google Cloud project. Configure the OAuth consent screen and use this authorized JavaScript origin for your Web application client:</p>
    <code>${esc(location.origin)}</code>
    <div>
      <label>Public OAuth client ID<input id="drive-client-id" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="drive-setup-error" value="${esc(drive.state().clientId)}"></label>
      <p id="drive-setup-error" class="small" role="alert"></p>
    </div>
    <a class="small" href="https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid" target="_blank" rel="noopener noreferrer">Google OAuth setup guide</a>
  </div><div class="dialog-actions"><button type="button" class="secondary" data-action="close-modal">Cancel</button><button type="submit" class="primary">Save setup</button></div></form>`);
  const form=modal.querySelector('form');
  const input=form.querySelector('#drive-client-id');
  const feedback=form.querySelector('#drive-setup-error');
  input.addEventListener('input',()=>{feedback.textContent='';});
  form.addEventListener('submit',event=>{
    event.preventDefault();
    try{
      drive.configure(input.value);
    }catch(error){
      feedback.textContent=error.message;
      feedback.scrollIntoView({block:'nearest'});
      return;
    }
    modal.close();
    const connect=$('#drive-connect');
    if(connect&&!connect.hidden)connect.focus({preventScroll:true});
  });
}
function renderSettings(){return heading('Your training. Your data.','Workouts are saved on this device.','','kettlebell')+`<div class="settings-grid"><section class="panel"><h2>Make it yours</h2><div class="setting-row row"><div><h3>Weight unit</h3><p class="small muted">Converts existing weight values.</p></div>${renderDropdown('unit','Weight unit',unit(),[['kg','Kilograms'],['lb','Pounds']])}</div>${themePicker()}<div class="setting-row row"><div><h3>Default rest</h3><p class="small muted">For newly added exercises.</p></div><label><span class="sr-only">Default rest seconds</span><input data-setting="rest" type="number" min="0" max="3600" step="1" style="width:100px" value="${data.settings.rest}"></label></div></section>
${renderDrivePanel()}<section class="panel"><h2>Backup & portability</h2><p class="small muted" style="margin:12px 0 20px">JSON backups include routines, settings, history, custom exercises, and your unfinished session. History JSON can be imported on another device.</p><div class="stack"><button class="primary" data-action="export-all">Export full backup · JSON</button><button class="secondary" data-action="export-history">Export history · JSON</button><button class="secondary" data-action="export-csv">Export history · CSV</button><button class="secondary" data-action="import">Import JSON backup or history</button></div><p class="tiny muted" style="margin-top:15px">CSV is for spreadsheets. Use JSON to restore data in Lift.</p></section>
<section class="panel"><h2>Install on your phone</h2><p class="install-help">iPhone: open in Safari, tap Share, then Add to Home Screen.<br>Android: open in Chrome and choose Install app or Add to Home screen.</p>${deferredInstall?'<button class="primary" data-action="install" style="margin-top:15px">Install Lift</button>':''}<p class="install-help">After the first online visit, Lift can open and log workouts offline. Keep this same web address to retain access to its device storage.</p></section>
<section class="panel"><h2>Keep your training safe</h2><div class="privacy-note" style="margin-top:15px">Lift saves workouts on this device. Optional Drive backups copy your data to your Google account. Clearing browser storage removes the local copy.</div><div class="actions" style="margin-top:16px"><button class="secondary" data-action="persist-storage">Protect local storage</button><button class="ghost" data-action="retry-save">Retry save</button></div><p class="tiny muted" id="storage-info" style="margin-top:10px">Persistent storage depends on your browser; backups remain essential.</p></section></div>`;}
function openModal(title,html){$('#modal-title').textContent=title;$('#modal-content').innerHTML=html;if(!modal.open)modal.showModal();}
function confirmAction(title,description,button,action){openModal(title,`<p class="muted">${description}</p><div class="dialog-actions"><button class="secondary" data-action="close-modal" autofocus>Cancel</button><button class="primary" id="confirm-action">${button}</button></div>`);$('#confirm-action').onclick=async()=>{const b=$('#confirm-action');b.disabled=true;try{await action();}catch(e){toast(e.message);b.disabled=false;}};}
function finishWorkoutDialog(){
  const workout=data.active;
  if(!workout)return;
  if(main.querySelector('[aria-invalid=true]'))throw new Error('Correct the invalid set values first.');
  const {sets}=workoutStats(workout);
  if(!sets)throw new Error('Complete at least one set before finishing.');
  if(!workout.name.trim())throw new Error('Give this workout a name.');
  if(workout.exercises.some(ex=>ex.sets.some(set=>set.done&&!validSet(set,ex.mode))))throw new Error('Check the values in your completed sets.');
  const unfinished=workout.exercises.reduce((total,exercise)=>total+exercise.sets.length,0)-sets;
  const finishedAt=Date.now();
  const elapsed=finishedAt-Date.parse(workout.startedAt);
  const minutes=Math.floor(elapsed/60000);
  const review=elapsed>120*60000;
  openModal(review?'Check workout duration':'Finish this workout?',`<form id="finish-workout-form" novalidate>
    <div class="stack">
      ${review?`<p class="muted">This workout has been open for <strong>${Math.floor(minutes/60)} hr ${minutes%60} min</strong>. Enter the time you spent training or keep the recorded duration.</p>`:''}
      <p class="muted">${sets} completed ${sets===1?'set':'sets'} will be saved.${unfinished?' Only checked sets appear in history.':''}</p>
      ${review?`<label>Actual duration (minutes)<input id="finish-workout-minutes" type="number" inputmode="numeric" min="1" max="${minutes}" step="1" placeholder="e.g. 75" aria-describedby="finish-workout-error"></label>`:''}
    </div>
    <p id="finish-workout-error" class="small" role="alert"></p>
    <div class="dialog-actions">
      <button type="button" class="secondary" data-action="close-modal" autofocus>Cancel</button>
      ${review?'<button type="button" class="secondary" id="keep-workout-time">Keep recorded time</button>':''}
      <button type="submit" class="primary">${review?'Save corrected time':'Save workout'}</button>
    </div>
  </form>`);

  const form=$('#finish-workout-form');
  const input=$('#finish-workout-minutes');
  const feedback=$('#finish-workout-error');
  const controls=[...form.elements,$('#modal-close')];
  let saving=false;
  function showError(message){
    feedback.textContent=message;
    feedback.scrollIntoView({block:'nearest'});
  }
  async function save(minutesToRecord){
    if(saving)return;
    let finished;
    try{
      finished=finishWorkout(workout,finishedAt,minutesToRecord);
    }catch(error){
      input?.setAttribute('aria-invalid','true');
      showError(error.message);
      return;
    }
    saving=true;
    feedback.textContent='';
    controls.forEach(control=>{control.disabled=true;});
    const previous=data;
    data={...previous,workouts:[...previous.workouts,finished],active:null};
    if(!await persist()){
      data=previous;
      saving=false;
      controls.forEach(control=>{control.disabled=false;});
      showError('Couldn’t save this workout. Check device storage and try again.');
      return;
    }
    $('#modal-close').disabled=false;
    modal.close();
    go('history');
    toast('Workout saved',{success:true});
    drive.request({automatic:true});
  }
  input?.addEventListener('input',()=>{
    input.removeAttribute('aria-invalid');
    feedback.textContent='';
  });
  $('#keep-workout-time')?.addEventListener('click',()=>save(null));
  form.addEventListener('submit',event=>{
    event.preventDefault();
    void save(review?input.valueAsNumber:null);
  });
}
function routineEditor(routine){editRoutine=clone(routine||{id:uid(),name:'',notes:'',exercises:[]});drawRoutineEditor();}
function drawRoutineEditor(){openModal('Build your routine',`<div class="stack"><label>Routine name<input id="routine-name" maxlength="200" placeholder="e.g. Upper body A" value="${esc(editRoutine.name)}"></label><label>Notes<textarea id="routine-notes" maxlength="10000" placeholder="Your plan for this session…">${esc(editRoutine.notes)}</textarea></label><div id="routine-exercises">${editRoutine.exercises.map((e,i)=>`<div class="editor-exercise" data-editor-id="${esc(e.id)}"><div class="row"><div><h3>${esc(e.name)}</h3><p class="tiny muted">${usesAddedWeight(e)?'Reps · added weight optional':MODES[e.mode]}</p></div><div class="actions"><button class="icon-button" data-action="routine-up" data-id="${esc(e.id)}" aria-label="Move ${esc(e.name)} up" ${i===0?'disabled':''}>↑</button><button class="icon-button" data-action="routine-remove" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.name)}">×</button></div></div><div class="editor-controls"><label>Sets<input type="number" data-routine-field="sets" min="1" max="30" value="${e.sets.length}"></label><label>${['weight','bodyweight'].includes(e.mode)?'Target reps':'Seconds'}<input type="number" data-routine-field="target" min="1" max="10000" value="${(['weight','bodyweight'].includes(e.mode)?e.sets[0]?.reps:e.sets[0]?.seconds)??''}"></label><label>Rest (sec)<input type="number" data-routine-field="rest" min="0" max="3600" value="${e.rest}"></label>${usesAddedWeight(e)?`<label>Added weight (${unit()})<input type="number" data-routine-field="added-weight" min="0" max="10000" inputmode="decimal" step="any" placeholder="Last used" value="${displayWeight(e.sets[0]?.weight,unit())}"></label>`:''}</div></div>`).join('')}</div><button class="secondary" data-action="routine-add">+ Add exercise</button></div><div class="dialog-actions">${data.routines.some(r=>r.id===editRoutine.id)?'<button class="danger" data-action="delete-routine">Delete routine</button><button class="secondary" data-action="duplicate-routine">Duplicate</button>':''}<button class="primary" data-action="save-routine">Save routine</button></div>`);}
function captureRoutine(){
  editRoutine.name=$('#routine-name')?.value.trim()??editRoutine.name;
  editRoutine.notes=$('#routine-notes')?.value??editRoutine.notes;
  for(const row of document.querySelectorAll('[data-editor-id]')){
    const exercise=editRoutine.exercises.find(item=>item.id===row.dataset.editorId);
    const count=Number(row.querySelector('[data-routine-field=sets]').value);
    const target=row.querySelector('[data-routine-field=target]').value;
    const rest=Number(row.querySelector('[data-routine-field=rest]').value);
    const added=row.querySelector('[data-routine-field=added-weight]');
    if(!Number.isInteger(count)||count<1||count>30||!Number.isFinite(rest)||rest<0||rest>3600||target!==''&&(!Number.isInteger(Number(target))||Number(target)<1||Number(target)>10000)){
      throw new Error('Use 1–30 sets, a positive whole-number target, and 0–3600 rest seconds.');
    }
    if(added&&!added.validity.valid)throw new Error('Enter added weight between 0 and 10,000.');
    const previousWeight=exercise.sets[0]?.weight??null;
    const weightChanged=added&&added.value!==String(displayWeight(previousWeight,unit()));
    const preset=weightChanged?toKg(added.value,unit()):previousWeight;
    const key=['weight','bodyweight'].includes(exercise.mode)?'reps':'seconds';
    while(exercise.sets.length<count)exercise.sets.push(newSet({weight:added?preset:null}));
    exercise.sets=exercise.sets.slice(0,count).map(set=>({
      ...set,
      weight:weightChanged?preset:set.weight,
      [key]:target===''?null:Number(target),
      done:false
    }));
    exercise.rest=rest;
  }
}
function picker(target,query=''){pickerTarget=target;openModal('Choose an exercise',`<input class="picker-search" id="exercise-search" type="search" aria-label="Search exercises" placeholder="Search by name or muscle…" value="${esc(query)}"><div class="picker-list" id="exercise-results">${pickerResults(query)}</div><div class="dialog-actions"><button class="secondary" data-action="custom-exercise">+ Custom exercise</button><button class="primary" data-action="picker-done">Done</button></div>`);}
function pickerResults(query){return library().filter(e=>(e.name+' '+e.muscle).toLowerCase().includes(query.toLowerCase())).map(e=>`<button class="picker-item" data-action="pick-exercise" data-id="${esc(e.id)}"><span>${esc(e.name)}<br><small>${esc(e.muscle)} · ${usesAddedWeight(e)?'Reps + optional weight':MODES[e.mode]}</small></span><span aria-hidden="true">+</span></button>`).join('')||'<p class="muted">No matches. Add a custom exercise below.</p>';}
function importDialog(){pendingImport=null;openModal('Import your training',`<p class="small muted">Choose a Lift JSON backup or history export. Your file is read on this device.</p><label class="section">Backup file<input class="file-input" id="import-file" type="file" accept=".json,application/json"></label><div id="import-preview" class="section" aria-live="polite"></div>`);}
function serializeBackup(history=false){
  const payload=history?{...data,settings:{unit:unit(),theme:'system',rest:90},routines:[],customExercises:data.customExercises,active:null}:data;
  return JSON.stringify({...payload,exportedAt:new Date().toISOString(),app:'Lift'},null,2);
}
function exportData(history=false){
  download(serializeBackup(history),'application/json',`lift-${history?'history':'backup'}-${new Date().toISOString().slice(0,10)}.json`);
  toast(history?'History exported':'Backup exported',{success:true});
}
function download(content,type,name){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
function updateMetrics(){if(view!=='session'||!data?.active)return;const s=workoutStats(data.active);$('#completed-sets').textContent=s.sets;$('#total-volume').textContent=num(displayWeight(s.volume,unit()))+' '+unit();}
let lastRestEnd=null;
function updateTimers(){
  if(!data)return;
  const workout=data.active;
  const activeSession=view==='session'&&workout;
  const durationDisplay=$('#duration');
  if(activeSession&&durationDisplay)durationDisplay.textContent=duration(workout);

  const restBar=$('#rest-bar');
  const left=workout?.restEnd?Math.ceil((workout.restEnd-Date.now())/1000):0;
  const showRest=Boolean(activeSession&&left>0);
  if(showRest)$('#rest-time').textContent=fmtTime(left);
  restBar.classList.toggle('is-running',showRest);

  if(workout?.restEnd&&left<=0){
    if(lastRestEnd!==workout.restEnd){
      lastRestEnd=workout.restEnd;
      toast('Rest complete');
      if(navigator.vibrate)navigator.vibrate([100,60,100]);
    }
    workout.restEnd=null;
    persist();
  }
}
async function begin(template,routineId){if(data.active){toast('Finish or discard the active workout first');go('session');return;}data.active=startWorkout(template,data.workouts,routineId);if(await persist()){go('session');window.scrollTo(0,0);}}
function findExercise(button){return data.active?.exercises.find(x=>x.id===button.closest('[data-exercise]')?.dataset.exercise);}
function setFromElement(el){const exercise=findExercise(el);return {exercise,set:exercise?.sets.find(s=>s.id===el.closest('[data-set]')?.dataset.set)};}
function renderSetCompletion(button,done){
  const label=button.getAttribute('aria-label').replace(/^(Complete|Uncheck) /,'');
  button.setAttribute('aria-label',(done?'Uncheck ':'Complete ')+label);
  button.setAttribute('aria-pressed',String(done));
  const row=button.closest('tr');
  row.classList.toggle('completed',done);
  if(!done)row.classList.remove('set-just-completed');
}
async function handleClick(e){
const openDropdown=$('[data-dropdown][open]');
if(openDropdown&&!openDropdown.contains(e.target))openDropdown.open=false;
const button=e.target.closest('[data-action]');if(!button)return;const action=button.dataset.action,id=button.dataset.id;try{
if(action==='dropdown-option'){chooseDropdownOption(button);return;}
if(action==='train')go('train');if(action==='resume')go('session');if(action==='start-empty')await begin();if(action==='start')await begin(data.routines.find(r=>r.id===id));
if(action==='new-routine')routineEditor();if(action==='edit-routine')routineEditor(data.routines.find(r=>r.id===id));
if(action==='close-modal')modal.close();if(action==='add-exercise')picker('workout');
if(action==='routine-add'){captureRoutine();picker('routine');}
if(action==='pick-exercise'){const item=library().find(e=>e.id===id);const exercise=newExercise(item);exercise.rest=data.settings.rest;if(pickerTarget==='routine')editRoutine.exercises.push(exercise);else{data.active.exercises.push(exercise);await persist();render();}button.textContent='Added · '+item.name;button.disabled=true;}
if(action==='picker-done'){if(pickerTarget==='routine')drawRoutineEditor();else modal.close();}
if(action==='custom-exercise'){openModal('Create an exercise',`<div class="form-grid"><label class="full">Exercise name<input id="custom-name" maxlength="200" placeholder="e.g. Bulgarian split squat"></label><label>Muscle group<input id="custom-muscle" maxlength="200" value="Custom"></label>${renderDropdown('custom-mode','How to track','weight',Object.entries(MODES),{showLabel:true})}</div><div class="dialog-actions"><button class="secondary" data-action="back-picker">Back</button><button class="primary" data-action="save-custom">Create & add</button></div>`);}
if(action==='back-picker')picker(pickerTarget);
if(action==='save-custom'){const name=$('#custom-name').value.trim();if(!name)throw new Error('Give the exercise a name.');const item={id:uid(),name,muscle:$('#custom-muscle').value.trim()||'Custom',mode:$('#custom-mode').value};data.customExercises.push(item);const ex=newExercise(item);ex.rest=data.settings.rest;if(pickerTarget==='routine')editRoutine.exercises.push(ex);else data.active.exercises.push(ex);if(await persist()){render();if(pickerTarget==='routine')drawRoutineEditor();else modal.close();toast('Exercise added',{success:true});}}
if(action==='routine-remove'||action==='routine-up'){captureRoutine();const i=editRoutine.exercises.findIndex(x=>x.id===id);if(action==='routine-remove')editRoutine.exercises.splice(i,1);else if(i>0)[editRoutine.exercises[i-1],editRoutine.exercises[i]]=[editRoutine.exercises[i],editRoutine.exercises[i-1]];drawRoutineEditor();}
if(action==='save-routine'||action==='duplicate-routine'){captureRoutine();if(!editRoutine.name.trim())throw new Error('Give your routine a name.');if(!editRoutine.exercises.length)throw new Error('Add at least one exercise.');const result=clone(editRoutine);if(action==='duplicate-routine'){result.id=uid();result.name+=' (copy)';}const i=data.routines.findIndex(r=>r.id===result.id);if(i<0)data.routines.push(result);else data.routines[i]=result;if(await persist()){modal.close();render();toast('Routine saved',{success:true});}}
if(action==='delete-routine'){const r=editRoutine;confirmAction('Delete routine?',`Remove ${esc(r.name)}? Your completed workouts will stay in history.`,'Delete routine',async()=>{data.routines=data.routines.filter(x=>x.id!==r.id);await persist();modal.close();render();});}
if(action==='add-set'){const ex=findExercise(button),last=ex.sets.at(-1);if(ex.sets.length>=500)throw new Error('This exercise has reached 500 sets.');ex.sets.push(newSet({...last,id:uid(),done:false}));await persist();render();}
if(action==='remove-set'){const ex=findExercise(button);if(ex.sets.length===1)throw new Error('Keep one set, or remove the exercise from its options.');if(ex.sets.at(-1).done){confirmAction('Remove completed set?','This removes the last set from the current workout.','Remove set',async()=>{ex.sets.pop();await persist();modal.close();render();});}else{ex.sets.pop();await persist();render();}}
if(action==='complete-set'){
  const {exercise,set}=setFromElement(button);
  const row=button.closest('tr');
  if([...row.querySelectorAll('input')].some(input=>!input.validity.valid||input.getAttribute('aria-invalid')==='true')){
    throw new Error('Correct the highlighted set values first.');
  }
  if(!set.done&&!validSet(set,exercise.mode)){
    const required={weight:'weight and whole-number reps',bodyweight:'whole-number reps',duration:'seconds',distance:'distance and seconds'};
    throw new Error('Enter valid '+required[exercise.mode]+' before completing the set.');
  }
  set.done=!set.done;
  renderSetCompletion(button,set.done);
  row.classList.toggle('set-just-completed',set.done);
  if(set.done&&exercise.rest>0)data.active.restEnd=Date.now()+exercise.rest*1000;
  updateMetrics();
  updateTimers();
  await persist();
}
if(action==='rest-skip'){
  data.active.restEnd=null;
  updateTimers();
  await persist();
}
if(action==='rest-add'){
  data.active.restEnd=Math.max(Date.now(),data.active.restEnd||0)+30000;
  updateTimers();
  await persist();
}
if(action==='exercise-menu'){const ex=data.active.exercises.find(x=>x.id===id),i=data.active.exercises.indexOf(ex);openModal(ex.name,`<div class="stack"><button class="secondary" data-action="move-exercise" data-id="${esc(id)}" ${i===0?'disabled':''}>Move up</button><button class="secondary" data-action="replace-exercise" data-id="${esc(id)}">Replace exercise</button><button class="danger" data-action="remove-exercise" data-id="${esc(id)}">Remove exercise</button></div>`);}
if(action==='move-exercise'){const i=data.active.exercises.findIndex(x=>x.id===id);if(i>0)[data.active.exercises[i-1],data.active.exercises[i]]=[data.active.exercises[i],data.active.exercises[i-1]];await persist();modal.close();render();}
if(action==='remove-exercise'){confirmAction('Remove exercise?','Its sets will be removed from this unfinished workout.','Remove',async()=>{data.active.exercises=data.active.exercises.filter(x=>x.id!==id);await persist();modal.close();render();});}
if(action==='replace-exercise'){confirmAction('Replace exercise?','The current exercise and its sets will be removed, then you can choose a replacement.','Choose replacement',async()=>{data.active.exercises=data.active.exercises.filter(x=>x.id!==id);await persist();render();picker('workout');});}
if(action==='discard'){confirmAction('Discard workout?','This will delete the workout in progress and the sets you’ve logged.','Discard workout',async()=>{data.active=null;await persist();modal.close();go('train');});}
if(action==='finish')finishWorkoutDialog();
if(action==='repeat'){
  const workout=data.workouts.find(item=>item.id===id);
  if(workout)await begin(workout,routineForWorkout(data.routines,workout)?.id??null);
}
if(action==='workout-to-routine'){const w=data.workouts.find(x=>x.id===id);routineEditor({id:uid(),name:w.name,notes:w.notes,exercises:clone(w.exercises).map(ex=>({...ex,id:uid(),sets:ex.sets.map(s=>({...s,id:uid(),done:false}))}))});}
if(action==='delete-workout'){const w=data.workouts.find(x=>x.id===id);if(!w)return;confirmAction('Delete workout?',`Remove ${esc(w.name)} from ${esc(date(w.startedAt))}? Counts, volume, and exercise records will update. Export history first if you want to keep a copy.`,'Delete workout',async()=>{const previous=data;data=removeWorkout(data,id);if(!await persist()){data=previous;throw new Error('Deletion could not be saved. Your workout has been kept.');}modal.close();render();toast('Workout deleted',{success:true});});}
if(action==='drive-setup')driveSetup();
if(action==='drive-connect')drive.connect();
if(action==='drive-upload')drive.request();
if(action==='drive-disconnect')drive.disconnect();
if(action==='export-all')exportData();if(action==='export-history')exportData(true);if(action==='export-csv'){download(toCSV(data,unit()),'text/csv;charset=utf-8',`lift-history-${new Date().toISOString().slice(0,10)}.csv`);toast('CSV exported',{success:true});}
if(action==='import')importDialog();
if(action==='import-merge'||action==='import-replace'){if(!pendingImport)return;if(action==='import-replace'){const incoming=pendingImport;confirmAction('Replace all device data?',`${incoming.workouts.length} workouts and ${incoming.routines.length} routines will replace your current data. Export a full backup first if you need to keep it.`,'Replace data',async()=>{const old=data;data=clone(incoming);if(await persist()){pendingImport=null;modal.close();applyTheme();render();toast('Backup restored',{success:true});}else{data=old;throw new Error('Import could not be saved. Your original data is still in memory.');}});}else{const merged=mergeData(data,pendingImport);const before=data.workouts.length,old=data;data=merged;if(await persist()){pendingImport=null;modal.close();render();const added=data.workouts.length-before;toast(added?added+' '+(added===1?'workout':'workouts')+' imported':'No new workouts');}else data=old;}}
if(action==='persist-storage'){const granted=await navigator.storage?.persist?.();$('#storage-info').textContent=granted?'Persistent storage granted. Keep exporting backups too.':'Your browser did not grant persistent storage. Export backups regularly.';}
if(action==='retry-save'){if(await persist())toast('Saved on device',{success:true});}
if(action==='install'&&deferredInstall){await deferredInstall.prompt();deferredInstall=null;render();}
}catch(err){toast(err.message);}}
function updateSettingControl(el){
const key=el.dataset.setting;
if(!['unit','theme','rest'].includes(key))return false;
if(key==='rest'&&(el.value===''||!el.validity.valid))return false;
const value=key==='rest'?Number(el.value):el.value;
if(key==='unit'&&!['kg','lb'].includes(value))return false;
if(key==='theme'&&(!el.checked||!Object.hasOwn(THEMES,value)))return false;
if(data.settings[key]===value)return false;
data.settings[key]=value;
if(key==='theme')applyTheme();
persist();
return true;
}
function captureSettings(){if(data&&view==='settings')document.querySelectorAll('[data-setting]').forEach(updateSettingControl);}
function updateInput(e){const el=e.target;if(!data)return;try{if(el.dataset.setting){updateSettingControl(el);return;}
if(['progress-workout','progress-period','progress-exercise','progress-measure'].includes(el.id)){
  if(el.id==='progress-workout')selectedProgressWorkout=el.value;
  if(el.id==='progress-period')selectedProgressPeriod=el.value;
  if(el.id==='progress-exercise'){
    selectedExercise=el.value;
    selectedProgressMetric='';
  }
  if(el.id==='progress-measure')selectedProgressMetric=el.value;
  render();
  $('[data-dropdown="'+el.id+'"] summary').focus({preventScroll:true});
  return;
}
if(el.id==='exercise-search'){$('#exercise-results').innerHTML=pickerResults(el.value);return;}if(el.id==='history-search'){search=el.value;$('#history-results').innerHTML=[...data.workouts].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt)).filter(w=>(w.name+' '+w.exercises.map(x=>x.name).join(' ')).toLowerCase().includes(search.toLowerCase())).map(historyCard).join('')||empty('No matching workouts.','Try another workout or exercise name.');return;}
if(el.dataset.workout&&data.active){data.active[el.dataset.workout]=el.value;persist();}
if(el.dataset.field&&data.active){const {exercise,set}=setFromElement(el);if(!set)return;const key=el.dataset.field;if(key==='type')set.type=el.value;else{if(el.value!==''&&(!el.validity.valid||!Number.isFinite(Number(el.value)))){el.setAttribute('aria-invalid','true');return;}el.removeAttribute('aria-invalid');set[key]=el.value===''?null:key==='weight'?toKg(el.value,unit()):Number(el.value);}if(set.done&&!validSet(set,exercise.mode)){set.done=false;renderSetCompletion(el.closest('tr').querySelector('.check'),false);}persist();updateMetrics();}
if(el.dataset.exerciseField&&data.active){const ex=findExercise(el);const key=el.dataset.exerciseField;if(key==='rest'&&(!el.validity.valid||el.value===''))return;ex[key]=key==='rest'?Number(el.value):el.value;persist();}
}catch(err){toast(err.message);}}
async function updateChange(e){const el=e.target;try{if(el.id==='drive-auto'){drive.setAuto(el.checked);return;}if(el.dataset.setting){if(el.dataset.setting==='rest'&&(el.value===''||!el.validity.valid)){toast('Use 0–3600 seconds');return;}updateSettingControl(el);return;}if(el.id==='import-file'){const file=el.files?.[0];if(!file)return;if(file.size>50*1024*1024)throw new Error('Choose a backup smaller than 50 MB.');pendingImport=validateData(JSON.parse(await file.text()));$('#import-preview').innerHTML=`<div class="privacy-note"><strong>Ready to import</strong><p>${pendingImport.workouts.length} workouts · ${pendingImport.routines.length} routines · ${pendingImport.customExercises.length} custom exercises${pendingImport.active?' · 1 unfinished session':''}</p></div><p class="small muted" style="margin-top:12px">Merge adds missing records and keeps existing records with the same ID. It keeps your settings and current unfinished workout.</p><div class="dialog-actions"><button class="secondary" data-action="import-replace">Replace all data…</button><button class="primary" data-action="import-merge">Merge into device</button></div>`;}}
catch(err){pendingImport=null;if($('#import-preview'))$('#import-preview').textContent='Import rejected: '+err.message;else toast(err.message);}}
reducedMotion.addEventListener('change',()=>paintLiftingArt());
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{
  if(data?.settings.theme==='system')applyTheme();
});
installKeyboardHandling(window,document);
seedDriftingGear();
paintLiftingArt();
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const picker=event.target.closest('[data-dropdown][open]');
  if(!picker)return;
  event.preventDefault();
  picker.open=false;
  picker.querySelector('summary').focus({preventScroll:true});
});
modal.addEventListener('cancel',event=>{if($('#modal-close').disabled)event.preventDefault();});
$('#modal-close').onclick=()=>modal.close();document.addEventListener('click',handleClick);document.addEventListener('input',updateInput);document.addEventListener('change',updateChange);window.addEventListener('hashchange',()=>{if(data){captureSettings();render();window.scrollTo(0,0);}});document.addEventListener('visibilitychange',()=>{
  $('#ambient-gear').hidden=document.hidden;
  paintLiftingArt();
  if(!document.hidden){updateTimers();showDriveState();void drive.flush();}
});window.addEventListener('beforeunload',e=>{if(drive.state().busy||saveFailed||$('#save-status').textContent==='Saving on device…'){e.preventDefault();e.returnValue='';}});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;if(data&&view==='settings')render();});
window.addEventListener('online',()=>{$('#connection').textContent='On-device storage';void drive.flush();});window.addEventListener('offline',()=>$('#connection').textContent='Offline · Ready to train');
async function init(){try{const stored=await readData();data=stored?validateData(stored):initialData();applyTheme();if(!stored){if(!await persist())throw new Error('Local storage is unavailable.');}else updateSaveStatus('Saved on device');render();setInterval(updateTimers,1000);if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js?v=37',{updateViaCache:'none'}).then(registration=>registration.update()).catch(()=>toast('Offline installation is unavailable. You can still train while this page is open.'));}catch(err){error('Lift could not open your saved data. Nothing has been overwritten. '+err.message);main.innerHTML=empty('Your local storage needs attention.','Close other Lift tabs and reload. Do not clear website data if you have workouts saved.');updateSaveStatus('Storage unavailable',true);}}
// A single writer prevents two tabs from overwriting each other's local history.
if(navigator.locks){navigator.locks.request('lift-single-writer',{ifAvailable:true},async lock=>{if(!lock){main.innerHTML=empty('Lift is open in another tab.','Use the other tab, or close it and reload this page.');updateSaveStatus('Another tab is active');return;}lockHeld=true;await init();await new Promise(()=>{});}).catch(e=>error(e.message));}else init();
