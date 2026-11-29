import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeProgress} from '../progress.mjs';

const now = new Date(2026,10,28,18).getTime();
function workout(daysAgo, minutes, exercises) {
  const started = new Date(now);
  started.setDate(started.getDate()-daysAgo);
  started.setHours(9);
  return {
    startedAt:started.toISOString(),
    endedAt:new Date(started.getTime()+minutes*60000).toISOString(),
    exercises
  };
}
const set = (weight,reps,type='working',done=true) => ({weight,reps,type,done});
const exercise = (exerciseId,sets=[],mode='weight') => ({exerciseId,name:exerciseId,mode,sets});

test('recent averages use 28 calendar days, and rankings count an exercise once per workout',()=>{
  const history = [
    workout(2,45,[exercise('bench',[set(50,6),set(100,1,'warmup')]),exercise('bench',[set(45,8)]),exercise('squat',[set(70,5,'working',false)])]),
    workout(27,75,[exercise('bench',[set(50,8)])]),
    workout(28,30,[exercise('squat',[set(70,5)])])
  ];
  const summary = summarizeProgress(history,[{name:'Lower body',exercises:[exercise('squat')]}],now);
  assert.equal(summary.weeklyWorkouts,.5);
  assert.equal(summary.averageMinutes,60);
  assert.equal(summary.weeklyMinutes,30);
  assert.equal(summary.workouts,3);
  assert.equal(summary.sets,5);
  assert.equal(summary.popular.length,1);
  const [bench] = summary.popular;
  assert.equal(bench.recentSessions,2);
  assert.equal(bench.recentSets,3);
  assert.equal(bench.sessions.at(-1).metrics.volume,660);
  assert.equal(bench.sessions.at(-1).metrics.load,50);
  assert.deepEqual(summary.missed.map(item=>item.name),['squat']);
  assert.equal(summarizeProgress(history.slice(1),[],now).weeklyWorkouts,.25);
});

test('strength responds to more reps at the same weight, and short histories do not flag dips',()=>{
  const history = [8,7,6,5].map((days,index)=>
    workout(days,30,[exercise('bench',[set(60,[8,8,5,5][index]),set(90,2,'drop')])])
  );
  const summary = summarizeProgress(history,[],now);
  const [bench] = summary.trained;
  assert.equal(bench.sessions[0].metrics.estimate,76);
  assert.equal(bench.sessions[3].metrics.estimate,70);
  assert.equal(bench.sessions[0].metrics.load,90);
  assert.equal(summary.declines[0].exercise.name,'bench');
  assert.equal(summarizeProgress(history.slice(1),[],now).declines.length,0);
});

test('pull-up review compares reps only at a shared added load',()=>{
  const history = [8,7,6,5].map((days,index)=>workout(days,30,[
    exercise('pullup',[set(0,index<2?10:6),set(index<2?5:10,4)],'bodyweight')
  ]));
  const [dip] = summarizeProgress(history,[],now).declines;
  assert.equal(dip.addedLoad,0);
  assert.equal(dip.change,-.4);
  const differentLoads = history.map(w=>({...w,exercises:w.exercises.map(e=>({...e,sets:e.sets.slice(1)}))}));
  assert.equal(summarizeProgress(differentLoads,[],now).declines.length,0);
});

test('timed and distance exercises preserve their distinct session measures',()=>{
  const history = [workout(0,45,[
    exercise('plank',[{done:true,seconds:60},{done:true,seconds:30}],'duration'),
    exercise('run',[{done:true,seconds:300,distance:1},{done:true,seconds:420,distance:1.5}],'distance')
  ])];
  const {trained} = summarizeProgress(history,[],now);
  assert.deepEqual(trained[0].sessions[0].metrics,{sets:2,bestTime:60,time:90});
  assert.deepEqual(trained[1].sessions[0].metrics,{sets:2,bestTime:420,time:720,bestDistance:1.5,distance:2.5});
});
