import {$,dialog,close,notice,historyItem,log} from "./ui.mjs";
import {xml} from "./model.mjs";
import {MAX_UPLOAD} from "./audio.mjs";

export let account={};
export const connected=()=>Boolean(account.connected&&account.canUpload);
export async function api(route,options={}){
  const res=await fetch("/api/roblox/"+route,{cache:"no-store",signal:AbortSignal.timeout(35000),...options});
  const body=await res.json().catch(()=>null);
  if(!res.ok||!body){
    const msg=res.status===413?"Use 1:30 parts for direct upload.":body?.error||"Roblox didn’t respond. Please try again.";
    throw Object.assign(Error(msg),{status:res.status});
  }
  return body;
}
const errors={
  expired:"The sign-in expired. Try again in this browser with cookies enabled.",
  denied:"Roblox linking was cancelled. Your audio is still here.",
  config:"Check this app’s Roblox client settings, permissions and callback URL.",
  profile:"Roblox did not return your account. Check the openid and profile permissions.",
  unavailable:"Couldn’t finish Roblox sign-in. Try again shortly."
};
let popup, channel, pending, timer, refresh;
const signalKey="xr_link_event";
function render(){
  $("username").textContent=account.connected?"@"+account.displayName:"Link Roblox";
  $("account").title=account.connected?"Manage Roblox connection":"Link your Roblox account";
  if(!account.connected)$("auto").checked=false;
  document.dispatchEvent(new Event("accountchange"));
}
export function check(){
  if(!refresh)refresh=api("oauth-status").then(data=>{account=data;render();return data;})
    .finally(()=>{refresh=null;});
  return refresh;
}
async function receive(code){
  clearInterval(timer);timer=null;
  if(code!=="ok"&&code!=="out"){notice(errors[code]||errors.unavailable,true);return;}
  try{
    await check();
    if(code==="out"){notice("Roblox disconnected.");return;}
    if(!account.connected){notice("Couldn’t save the connection. Allow cookies, then link again.",true);return;}
    historyItem("Roblox","Linked @"+account.displayName);
    notice(connected()?"Linked to @"+account.displayName+".":"Allow asset uploads when you link Roblox.",!connected());
  }catch(e){notice(e.message,true);}
}
function announce(code){
  if(channel)channel.postMessage(code);
  else try{localStorage.setItem(signalKey,JSON.stringify([Date.now(),code]));}catch{}
}
function start(){
  close();
  const login="/api/roblox/oauth-login";
  if(account.origin && account.origin!==location.origin){
    dialog("Use the production site",`<p>Roblox returns to the registered site after sign-in. Open it to link your account.</p><a class="primary" rel="noopener" href="${xml(account.origin)}" target="_blank">Open XrAudio</a>`);
    return;
  }
  if(timer&&!popup?.closed){popup.focus();return;}
  popup=window.open("about:blank","_blank","popup=yes,width=560,height=760");
  if(!popup){
    dialog("Open Roblox",`<p>Your browser blocked the sign-in window. Open this link in another tab, then return here.</p><a class="primary" target="_blank" rel="noopener" href="${login}" id="manual">Continue to Roblox</a>`);
    $("manual").onclick=close;return;
  }
  try{popup.sessionStorage.setItem("xr_popup","1");}catch{}
  popup.opener=null;popup.location.replace(login);
  notice("Finish linking in the Roblox window. Your files will stay here.");
  clearInterval(timer);
  const end=Date.now()+600000;
  timer=setInterval(async()=>{
    if(Date.now()>end||popup.closed){
      clearInterval(timer);timer=null;
      try{await check();if(!account.connected&&$("notice").textContent.startsWith("Finish linking"))notice("Return after authorizing Roblox, or click Link Roblox to try again.");}catch(e){notice(e.message,true);}
    }
  },1200);
}
export function openAccount(){
  if(account.connected){
    dialog("Roblox account",`<h3>@${xml(account.displayName)}</h3><p>Creator ID ${xml(account.userId)}</p>
      <p>${account.canUpload?"Uploads are sent to this account for Roblox review.":"Reconnect and grant asset access to enable uploads."}</p>
      <button id="relink" class="primary">Reconnect</button><button id="unlink" class="wide small">Disconnect</button>`);
    $("relink").onclick=start;
    $("unlink").onclick=async()=>{
      $("unlink").disabled=true;
      try{
        const result=await api("oauth-logout",{method:"POST"});
        close();account={...account,connected:false};render();announce("out");
        notice(result.revoked?"Roblox disconnected.":"Signed out locally. Check connected apps on Roblox to finish revoking access.",!result.revoked);
      }catch(e){close();notice(e.message,true);}
    };
  }else if(account.configured===false){
    dialog("Roblox linking is unavailable",'<p>This deployment needs Roblox OAuth credentials. You can still process audio, download WAVs, and enter asset IDs manually.</p>');
  }else start();
}

export function initAccount(){
  if("BroadcastChannel" in window){
    channel=new BroadcastChannel(signalKey);channel.onmessage=e=>receive(e.data);
  }
  window.addEventListener("storage",e=>{if(e.key===signalKey&&e.newValue)receive(JSON.parse(e.newValue)[1]);});
  const query=new URLSearchParams(location.search);
  const code=query.get("rbx_error")||(query.has("connected")?"ok":null);
  if(code){
    history.replaceState(null,"",location.pathname+location.hash);
    announce(code);
    try{if(sessionStorage.getItem("xr_popup")){sessionStorage.removeItem("xr_popup");window.close();}}catch{}
    receive(code);
  }else check().catch(e=>log(e.message));
  $("account").onclick=openAccount;
  window.addEventListener("focus",()=>check().catch(e=>log(e.message)));
}

export async function send(track, update, owner){
  if(track.assetId||track.busy)return;
  if(track.blob.size>MAX_UPLOAD)throw Error("Choose 1:30 parts or upload manually in Creator Dashboard.");
  if(!connected()||account.userId!==owner||track.owner&&track.owner!==owner)throw Error("Link the original Roblox account to continue.");
  track.busy=true;track.error="";
  update();
  const headers={"x-creator-id":owner};
  try{
    if(!track.operation){
      const form=new FormData();
      form.append("audio",track.blob,track.name);
      form.append("displayName",track.name.replace(/\.wav$/i,""));
      const r=await api("upload",{method:"POST",body:form,headers});
      track.operation=r.operation;track.owner=owner;track.assetId=r.assetId;
    }
    for(let i=0; !track.assetId && i<36;i++){
      await new Promise(resolve=>setTimeout(resolve, Math.min(4000,1200+i*200)));
      const r=await api("upload",{method:"POST",headers:{...headers,"x-operation":track.operation}});
      if(r.assetId)track.assetId=r.assetId;
    }
    if(!track.assetId)throw Error("Still processing. Check again to retrieve the ID.");
    track.operation=null;
    historyItem("Upload",track.name+" · "+track.assetId);
  }catch(e){
    if(e.status===401)check().catch(()=>{});
    track.error=e.message;throw e;
  }finally{track.busy=false;update();}
}
