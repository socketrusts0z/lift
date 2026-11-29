import {usesAddedWeight} from './model.mjs?v=21';

const exerciseKey = exercise => JSON.stringify([exercise.exerciseId, exercise.mode]);
const mean = (a,b) => (a+b)/2;

function startOfWindow(now, days) {
  const start = new Date(now);
  start.setHours(0,0,0,0);
  start.setDate(start.getDate() - days + 1);
  return start.getTime();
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

export function summarizeProgress(workouts, routines, now = Date.now()) {
  const recentStart = startOfWindow(now,28);
  const comparisonStart = startOfWindow(now,56);
  const exercises = new Map();
  const completed = workouts.filter(workout=>workout.endedAt && Date.parse(workout.endedAt)<=now)
    .sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt));
  let sets = 0, recentCount = 0, recentMinutes = 0;

  for (const workout of completed) {
    const start = Date.parse(workout.startedAt);
    const recent = start >= recentStart;
    if (recent) {
      recentCount++;
      recentMinutes += (Date.parse(workout.endedAt)-start)/60000;
    }

    // Duplicate exercise entries in one workout still count as one session.
    const work = new Map();
    for (const exercise of workout.exercises) {
      const done = exercise.sets.filter(set=>set.done);
      if (!done.length) continue;
      sets += done.length;
      const key = exerciseKey(exercise);
      if (!exercises.has(key)) {
        exercises.set(key,{key,exerciseId:exercise.exerciseId,name:exercise.name,mode:exercise.mode,addedWeight:false,sessions:[],recentSessions:0,recentSets:0});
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
      if (recent) {
        entry.recentSessions++;
        entry.recentSets += group.sets.length;
      }
    }
  }

  const trained = [...exercises.values()].sort((a,b)=>a.name.localeCompare(b.name));
  const popular = trained.filter(exercise=>exercise.recentSessions)
    .sort((a,b)=>b.recentSessions-a.recentSessions || b.recentSets-a.recentSets).slice(0,5);
  const declines = trained.map(exercise=>recentDecline(exercise,recentStart,comparisonStart))
    .filter(Boolean).sort((a,b)=>a.change-b.change).slice(0,4);
  const missed = new Map();
  for (const routine of routines) {
    for (const exercise of routine.exercises) {
      const key = exerciseKey(exercise);
      if (exercises.get(key)?.recentSessions || missed.has(key)) continue;
      missed.set(key,{key,name:exercise.name,routine:routine.name,logged:exercises.has(key)});
    }
  }

  return {
    workouts:completed.length,sets,trained,popular,declines,
    missed:[...missed.values()].filter(exercise=>exercise.logged || recentCount>0).slice(0,5),
    weeklyWorkouts:recentCount/4,weeklyMinutes:recentMinutes/4,
    averageMinutes:recentCount ? recentMinutes/recentCount : null
  };
}
