import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDriveBackup,uploadDriveBackup} from '../drive.mjs';

test('Drive backs up one visible JSON file per installation and updates it later',async()=>{
  const content='{"schema":1,"workouts":[]}';
  const deviceId='00000000-0000-0000-0000-000000000000';
  for(const existing of [false,true]){
    const requests=[];
    const fetcher=async(url,options)=>{
      requests.push({url,options});
      return new Response(JSON.stringify(requests.length===1?{files:existing?[{id:'same-file'}]:[]}:{id:'same-file'}));
    };
    await uploadDriveBackup({fetcher,content,deviceId,token:'test-token'});
    const [find,put]=requests;
    assert(new URL(find.url).searchParams.get('q').includes(deviceId));
    assert.equal(put.options.method,existing?'PATCH':'POST');
    assert.equal(new URL(put.url).pathname.endsWith('/same-file'),existing);
    assert.equal(put.options.headers.Authorization,'Bearer test-token');
    assert.match(await put.options.body.text(),/"name":"lift-backup-00000000.json"/);
    assert((await put.options.body.text()).includes(content));
  }
});

test('auto backup is opt in, waits for permission and coalesces saves during an upload',async()=>{
  const previous=Object.getOwnPropertyDescriptors(globalThis);
  let saved,oauthOptions,release,uploadCount=0,content='initial';
  const configureGlobal=(name,value)=>Object.defineProperty(globalThis,name,{configurable:true,value});
  configureGlobal('navigator',{onLine:true});
  configureGlobal('document',{visibilityState:'visible'});
  configureGlobal('google',{accounts:{oauth2:{
    initTokenClient:options=>{oauthOptions=options;return {requestAccessToken(){}};},
    hasGrantedAllScopes:()=>true
  }}});
  const uploads=[];
  const storage={getItem:()=>saved,setItem:(_,value)=>saved=value};
  try{
    const drive=createDriveBackup({
      storage,getBackup:()=>content,onChange(){},
      upload:async request=>{
        uploads.push(request.content);
        uploadCount++;
        if(uploadCount===1)await new Promise(resolve=>release=resolve);
      }
    });
    drive.configure('123-example.apps.googleusercontent.com');
    drive.request({automatic:true});
    assert.equal(drive.state().pending,false);
    drive.setAuto(true);
    drive.request({automatic:true});
    assert.equal(drive.state().pending,true);
    assert.equal(uploadCount,0);
    drive.connect();
    oauthOptions.callback({access_token:'test-token',expires_in:3600});
    assert(drive.state().busy);
    assert.match(drive.state().message,/Keep Lift open/);
    content='latest';
    drive.request({automatic:true});
    release();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(uploads,['initial','latest']);
    assert.equal(drive.state().pending,false);
    assert(drive.state().lastBackup);
    assert(!saved.includes('test-token'));
  }finally{
    for(const name of ['navigator','document','google']){
      if(previous[name])Object.defineProperty(globalThis,name,previous[name]);
      else delete globalThis[name];
    }
  }
});
