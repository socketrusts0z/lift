import {routineForWorkout,usesAddedWeight} from './model.mjs?v=31';

export const progressPeriods = [
  ['28d','Last 28 days'],['1y','Past year'],['2y','Past 2 years'],['all','All time']
];

const exerciseKey = exercise => JSON.stringify([exercise.exerciseId, exercise.mode]);
const mean = (a,b) => (a+b)/2;

function startOfWindow(now, days) {
  const start = new Date(now);
  start.setHours(0,0,0,0);
  start.setDate(start.getDate() - days + 1);
  return start.getTime();
}

function startOfPeriod(now, period) {
  if (period==='all') return -Infinity;
  if (period==='28d') return startOfWindow(now,28);
  const start = new Date(now);
  const month = start.getMonth();
  start.setHours(0,0,0,0);
  start.setFullYear(start.getFullYear()-(period==='2y'?2:1));
  if (start.getMonth()!==month) start.setDate(0);
  return start.getTime();
}

function calendarDay(time) {
  const date = new Date(time);
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
}

export function groupProgressWorkouts(workouts,routines) {
  const byRoutine = new Map(routines.map(routine=>[routine.id,routine]));
  const groups = new Map();
  for (const workout of workouts) {
    const routine = Object.hasOwn(workout,'routineId')
      ? byRoutine.get(workout.routineId) : routineForWorkout(routines,workout);
    const routineId = routine?.id ?? workout.routineId;
    const key = JSON.stringify(routineId!=null?['routine',routineId]:['name',workout.name.trim().toLowerCase()]);
    if (!groups.has(key)) groups.set(key,{key,name:routine?.name??workout.name,routine,routineId,workouts:[],latest:''});
    const group = groups.get(key);
    if (workout.startedAt>group.latest) {
      group.latest = workout.startedAt;
      if (!routine) group.name = workout.name;
    }
    group.workouts.push(workout);
  }
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name));
}

function summarizeSession(workout, exercise, sets) {
  const {mode} = exercise;
  const addedWeight = usesAddedWeight(exercise);
  const metrics = {sets:sets.length};
  const bestSet = {};
  const repsAtLoad = new Map();
  function record(key, value, set) {
    if (metrics[key] === undefined || value > metrics[key]) {
      metrics[key] = value;
      bestSet[key] = set;
    }
  }

  for (const set of sets) {
    if (mode === 'weight' || mode === 'bodyweight') {
      record('bestReps',set.reps,set);
      metrics.reps = (metrics.reps ?? 0) + set.reps;
    }
    if (mode === 'weight' || addedWeight) {
      const load = set.weight ?? 0;
      record('load',load,set);
      metrics.volume = (metrics.volume ?? 0) + load * set.reps;
      if (mode === 'weight' && load > 0 && set.reps <= 10 && set.type !== 'drop') {
        record('estimate',set.reps === 1 ? load : load * (1 + set.reps/30),set);
      }
      if (addedWeight) repsAtLoad.set(load,Math.max(repsAtLoad.get(load) ?? 0,set.reps));
    }
    if (mode === 'duration' || mode === 'distance') {
      record('bestTime',set.seconds,set);
      metrics.time = (metrics.time ?? 0) + set.seconds;
    }
    if (mode === 'distance') {
      record('bestDistance',set.distance,set);
      metrics.distance = (metrics.distance ?? 0) + set.distance;
    }
  }

  return {startedAt:workout.startedAt, metrics, bestSet, repsAtLoad};
}

function recentDecline(exercise, recentStart, comparisonStart) {
  const last = exercise.sessions.slice(-4);
  if (last.length < 4 || Date.parse(last[0].startedAt) < comparisonStart
      || Date.parse(last[3].startedAt) < recentStart) return null;
  const metric = {weight:'estimate',bodyweight:'bestReps',duration:'bestTime',distance:'bestDistance'}[exercise.mode];
  let values = last.map(session=>session.metrics[metric]);
  let addedLoad = null;
  if (exercise.addedWeight) {
    // Compare reps only at an added load that was logged in all four sessions.
    const sharedLoads = [...last[3].repsAtLoad.keys()].filter(load=>last.every(session=>session.repsAtLoad.has(load)));
    if (!sharedLoads.length) return null;
    addedLoad = Math.max(...sharedLoads);
    values = last.map(session=>session.repsAtLoad.get(addedLoad));
  }
  if (!values.every(Number.isFinite)) return null;
  const before = mean(values[0],values[1]);
  const after = mean(values[2],values[3]);
  const change = after / before - 1;
  return change <= -.05 ? {exercise,metric,change,addedLoad} : null;
}

export function summarizeProgress(workouts, routines, now = Date.now(), period = '28d') {
  const recentStart = startOfWindow(now,28);
  const comparisonStart = startOfWindow(now,56);
  const periodStart = startOfPeriod(now,period);
  const exercises = new Map();
  const completed = workouts.filter(workout=>workout.endedAt && Date.parse(workout.endedAt)<=now && Date.parse(workout.startedAt)>=periodStart)
    .sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt));
  let sets = 0, recentCount = 0, totalMinutes = 0;

  for (const workout of completed) {
    const start = Date.parse(workout.startedAt);
    if (start>=recentStart) recentCount++;
    totalMinutes += (Date.parse(workout.endedAt)-start)/60000;

    // Duplicate exercise entries in one workout still count as one session.
    const work = new Map();
    for (const exercise of workout.exercises) {
      const done = exercise.sets.filter(set=>set.done);
      if (!done.length) continue;
      sets += done.length;
      const key = exerciseKey(exercise);
      if (!exercises.has(key)) {
        exercises.set(key,{key,exerciseId:exercise.exerciseId,name:exercise.name,mode:exercise.mode,addedWeight:false,sessions:[],workingSets:0});
      }
      const entry = exercises.get(key);
      entry.name = exercise.name;
      entry.addedWeight ||= usesAddedWeight(exercise);
      const working = done.filter(set=>set.type!=='warmup');
      if (!working.length) continue;
      if (work.has(key)) work.get(key).sets.push(...working);
      else work.set(key,{exercise,sets:working});
    }

    for (const [key,group] of work) {
      const entry = exercises.get(key);
      entry.sessions.push(summarizeSession(workout,group.exercise,group.sets));
      entry.workingSets += group.sets.length;
    }
  }

  const trained = [...exercises.values()].sort((a,b)=>a.name.localeCompare(b.name));
  const popular = trained.filter(exercise=>exercise.sessions.length)
    .sort((a,b)=>b.sessions.length-a.sessions.length || b.workingSets-a.workingSets).slice(0,5);
  const declines = trained.map(exercise=>recentDecline(exercise,recentStart,comparisonStart))
    .filter(Boolean).sort((a,b)=>a.change-b.change).slice(0,4);
  const missed = new Map();
  for (const routine of routines) {
    for (const exercise of routine.exercises) {
      const key = exerciseKey(exercise);
      const latest = exercises.get(key)?.sessions.at(-1);
      if (Date.parse(latest?.startedAt)>=recentStart || missed.has(key)) continue;
      missed.set(key,{key,name:exercise.name,routine:routine.name,logged:exercises.has(key)});
    }
  }

  const firstDay = period==='all' ? (completed.length?Date.parse(completed[0].startedAt):now) : periodStart;
  const weeks = Math.max(7,calendarDay(now)-calendarDay(firstDay)+1)/7;
  return {
    workouts:completed.length,sets,trained,popular,declines,
    missed:[...missed.values()].filter(exercise=>exercise.logged || recentCount>0).slice(0,5),
    weeklyWorkouts:completed.length/weeks,weeklyMinutes:totalMinutes/weeks,
    averageMinutes:completed.length ? totalMinutes/completed.length : null
  };
}
