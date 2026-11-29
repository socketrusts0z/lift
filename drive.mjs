const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ON_DEVICE_KEY = 'lift-drive-backup';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const CLIENT_ID = /^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/;
let googleScript;

export function loadDriveSignIn() {
  if(globalThis.google?.accounts?.oauth2)return Promise.resolve();
  return googleScript??=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://accounts.google.com/gsi/client';
    script.async=true;
    script.onload=()=>{
      if(globalThis.google?.accounts?.oauth2)resolve();
      else reject(new Error('Google sign-in is unavailable.'));
    };
    script.onerror=()=>reject(new Error('Could not load Google sign-in. Check your connection.'));
    document.head.append(script);
  }).catch(error=>{
    googleScript=undefined;
    throw error;
  });
}

class DriveError extends Error {
  constructor(status){
    super('Drive upload failed.');
    this.status=status;
  }
}

async function driveRequest(fetcher,url,token,options={}){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),45000);
  try{
    const response=await fetcher(url,{
      ...options,
      headers:{...options.headers,Authorization:'Bearer '+token},
      signal:controller.signal
    });
    if(!response.ok)throw new DriveError(response.status);
    return await response.json();
  }finally{
    clearTimeout(timeout);
  }
}

export async function uploadDriveBackup({fetcher=fetch,token,deviceId,content}){
  const params=new URLSearchParams({
    q:`trashed = false and appProperties has { key='liftInstall' and value='${deviceId}' }`,
    fields:'files(id,name)',pageSize:'1',orderBy:'modifiedTime desc'
  });
  const result=await driveRequest(fetcher,DRIVE+'?'+params,token);
  const name='lift-backup-'+deviceId.slice(0,8)+'.json';
  const boundary='lift-'+crypto.randomUUID();
  const metadata={name,mimeType:'application/json',appProperties:{liftInstall:deviceId}};
  const body=new Blob([
    '--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
    JSON.stringify(metadata),
    '\r\n--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
    content,'\r\n--'+boundary+'--\r\n'
  ]);
  const fileId=result.files?.[0]?.id;
  return driveRequest(fetcher,UPLOAD+(fileId?'/'+encodeURIComponent(fileId):'')+'?uploadType=multipart&fields=id,name,webViewLink',token,{
    method:fileId?'PATCH':'POST',
    headers:{'Content-Type':'multipart/related; boundary='+boundary},
    body
  });
}

export function createDriveBackup({getBackup,onChange,storage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)},upload=uploadDriveBackup}){
  let prefs={clientId:'',deviceId:'',auto:false,pending:false,lastBackup:''};
  try{
    const saved=JSON.parse(storage.getItem(ON_DEVICE_KEY)||'null');
    if(saved&&CLIENT_ID.test(saved.clientId))prefs={...prefs,...saved};
  }catch{/* Manual backups remain available if local settings cannot be read. */}
  if(!/^[a-f0-9-]{36}$/i.test(prefs.deviceId))prefs.deviceId=crypto.randomUUID();
  let accessToken='',expiresAt=0,busy=false,connecting=false,revision=0,message='';
  const authorized=()=>Boolean(accessToken&&Date.now()+15000<expiresAt);
  const ready=()=>Boolean(globalThis.google?.accounts?.oauth2);
  const state=()=>({
    clientId:prefs.clientId,auto:prefs.auto,pending:prefs.pending,lastBackup:prefs.lastBackup,
    authorized:authorized(),busy,connecting,message
  });
  const emit=()=>onChange(state());
  function save(next){
    storage.setItem(ON_DEVICE_KEY,JSON.stringify(next));
    prefs=next;
  }
  function configure(clientId){
    const value=clientId.trim();
    if(!CLIENT_ID.test(value))throw new Error('Enter the Web application client ID ending in .apps.googleusercontent.com.');
    if(busy||connecting)throw new Error('Wait for the current Drive action to finish.');
    if(value!==prefs.clientId){
      try{
        save({...prefs,clientId:value,auto:false,pending:false,lastBackup:''});
      }catch{
        throw new Error('Lift couldn’t save the setup on this device. Make sure browser storage is available and try again.');
      }
      accessToken='';
      expiresAt=0;
    }
    message=authorized()?'Google Drive setup saved.':'Setup saved. Tap Connect Drive to continue.';
    emit();
    loadDriveSignIn().catch(()=>{/* Connect Drive retries and reports sign-in loading errors. */});
  }
  function setAuto(enabled){
    if(!prefs.clientId)throw new Error('Set up Google Drive first.');
    save({...prefs,auto:enabled,pending:enabled&&prefs.pending});
    message='';
    emit();
  }
  function connect(){
    if(busy||connecting||!prefs.clientId)return;
    if(!ready()){
      message='Loading Google sign-in…';
      emit();
      loadDriveSignIn().then(()=>{
        message='Google sign-in is ready. Tap Connect.';
        emit();
      }).catch(error=>{message=error.message;emit();});
      return;
    }
    connecting=true;
    message='Waiting for Google permission…';
    emit();
    const done=()=>{
      connecting=false;
      emit();
    };
    try{
      const oauth=globalThis.google.accounts.oauth2;
      const client=oauth.initTokenClient({
        client_id:prefs.clientId,scope:SCOPE,include_granted_scopes:false,
        callback:response=>{
          if(!response.access_token||!oauth.hasGrantedAllScopes(response,SCOPE)){
            message='Drive access was not granted.';
            done();
            return;
          }
          accessToken=response.access_token;
          expiresAt=Date.now()+Number(response.expires_in)*1000;
          message='Google Drive connected.';
          done();
          if(prefs.pending)void flush();
        },
        error_callback:()=>{
          message='Google sign-in didn’t finish. Tap Connect to try again.';
          done();
        }
      });
      client.requestAccessToken({prompt:'select_account'});
    }catch{
      message='Could not start Google sign-in.';
      done();
    }
  }
  function disconnect(){
    if(busy||connecting)return;
    save({...prefs,auto:false,pending:false,lastBackup:''});
    const token=accessToken;
    accessToken='';
    expiresAt=0;
    message='Drive disconnected on this device.';
    if(token&&ready()){
      try{globalThis.google.accounts.oauth2.revoke(token,()=>{});}catch{/* Local disconnect still succeeds. */}
    }
    emit();
  }
  async function flush(){
    if(busy||!prefs.pending||!authorized()||navigator.onLine===false||document.visibilityState==='hidden')return;
    busy=true;
    const uploadingRevision=revision;
    let repeat=false;
    message='Uploading to Drive… Keep Lift open.';
    emit();
    try{
      await upload({token:accessToken,deviceId:prefs.deviceId,content:getBackup()});
      repeat=revision!==uploadingRevision;
      save({...prefs,pending:repeat,lastBackup:new Date().toISOString()});
      message='Backed up to Google Drive.';
    }catch(error){
      if(error.status===401){
        accessToken='';
        expiresAt=0;
        message='Reconnect Google Drive to upload the pending backup.';
      }else if(error.status===403){
        message='Drive denied the upload. Check that the Drive API is enabled and reconnect.';
      }else{
        message='Could not confirm the Drive backup. Try again while online.';
      }
    }finally{
      busy=false;
      emit();
    }
    if(repeat&&prefs.pending)void flush();
  }
  function request({automatic=false}={}){
    if(!prefs.clientId||automatic&&!prefs.auto)return;
    try{
      save({...prefs,pending:true});
      revision++;
    }catch{
      message='Could not queue a Drive backup on this device.';
      emit();
      return;
    }
    if(!busy){
      message=authorized()?'Backup pending. Keep Lift open when connected.':'Connect Google Drive to upload the backup.';
      emit();
    }
    void flush();
  }
  return {state,configure,setAuto,connect,disconnect,request,flush};
}
