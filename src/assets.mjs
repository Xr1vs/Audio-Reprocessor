import { $, drawIcons, store, load, notice, historyItem, save, confirmAction, size } from "./ui.mjs";
import { account, connected, openAccount, send, api } from "./account.mjs";
import { slotCount, makeModel, showXML, whitelistSource, idOK, usernameOK, playerXML, parseIds, xml } from "./model.mjs";
import { MAX_UPLOAD, STUDIO } from "./audio.mjs";

const key="xr_whitelist_usernames";
const names=load(key,[]).filter(usernameOK);
let template,capacity,uploading=false,tracks=[],refreshRows;
const ids=()=>tracks.filter(t=>t.assetId);
const pending=()=>tracks.filter(t=>!t.assetId);
const luaIds=()=>ids().map(t=>`"rbxassetid://${t.assetId}",`).join("\n");
export const isUploading=()=>uploading||tracks.some(t=>t.busy);
function builders(){
  const count=ids().length;
  $("assetCount").textContent=tracks.length;
  $("assetNote").textContent=tracks.length?
    "Upload processed WAVs or enter their Roblox asset IDs. "+count+" of "+tracks.length+" linked.":
    "Process audio first. Each output can be uploaded here or linked with its asset ID.";
  $("uploadAll").disabled=!pending().length||isUploading();
  $("uploadAll").textContent=uploading?"Uploading…":connected()?"Upload all":"Link Roblox";
  $("idBlock").hidden=!count;
  $("useIds").hidden=!count||!!pending().length;
  $("ids").textContent=luaIds();
  $("build").disabled=!tracks.length||isUploading();
  $("build").textContent=pending().length?"Upload & build model":"Download model (.rbxm)";
  $("folder").disabled=!count||pending().length>0;
  $("buildNote").textContent=`${capacity?capacity+" sound slots · ":""}3.4× playback. ${count<tracks.length?"Every part needs an asset ID.":"Use the model with XrAudio exports."}`;
  $("shareForm").querySelector("button").disabled=!count;
}
export function renderAssets(){
  builders();
  if($("assets").hidden)return;
  const target=$("uploads");
  target.innerHTML=tracks.map((t,i)=>`<div class="item">
    <div><strong title="${xml(t.name)}">${xml(t.name)}</strong><p>${size(t.blob.size)} · ${t.assetId?"Linked":t.blob.size>MAX_UPLOAD?"Manual upload":t.busy?"Uploading…":"Ready"}</p></div>
    <input inputmode="numeric" data-id="${i}" aria-label="Asset ID for ${xml(t.name)}" placeholder="Paste asset ID" value="${xml(t.assetId||"")}" ${t.busy?"disabled":""}>
    ${t.assetId?`<a class="small" target="_blank" rel="noopener" href="https://create.roblox.com/store/asset/${t.assetId}">View <i data-icon="ArrowUpRight"></i></a>`:
      `<button class="small" data-send="${i}" ${t.busy||uploading||t.blob.size>MAX_UPLOAD?"disabled":""}>${t.operation?"Check":"Upload"}</button>`}
    </div>${t.error?`<p class="warn">${xml(t.error)}</p>`:""}`).join("");
  drawIcons(target);
}
function renderNames(){
  store(key,names);
  $("admins").innerHTML=names.map((n,i)=>`<button data-index="${i}" aria-label="Remove ${n}">${n}<i data-icon="X"></i></button>`).join("");
  drawIcons($("admins"));
}
export async function uploadList(list,owner=account.userId){
  if(!connected()){openAccount();return false;}
  if(isUploading())return false;
  uploading=true;
  let errors=0;
  try{
    for(const t of list){
      if(t.assetId)continue;
      try{await send(t,()=>{renderAssets();refreshRows();},owner);}
      catch(e){t.error=e.message;errors++;if([401,403,429].includes(e.status)||!connected()||account.userId!==owner)break;}
    }
  }finally{uploading=false;renderAssets();refreshRows();}
  if(errors)notice("Some uploads need attention. Check Assets for details.",true);
  else if(list.length)notice("Uploads submitted. Roblox reviews audio before it can be used.");
  return !errors;
}
async function getTemplate(){
  if(template)return template;
  const res=await fetch("/roblox/XrAudioSystem.rbxm");
  if(!res.ok)throw Error("Couldn’t load the Studio template.");
  template=new Uint8Array(await res.arrayBuffer());
  capacity=slotCount(template);builders();
  return template;
}
async function build(folder=false){
  const name=$("show").value.trim();
  if(!name){$("show").focus();notice("Enter a show name first.",true);return;}
  try{
    if(!folder){
      await getTemplate();
      if(tracks.length>capacity)throw Error(`Use the show folder option for more than ${capacity} parts.`);
    }
    if(pending().length&&!(await uploadList(pending())))return;
    if(!tracks.length||pending().length)throw Error("Add an asset ID for every part.");
    const data=folder?showXML(name,tracks):makeModel(template,name,tracks,names);
    save(new Blob([data]),folder?"Show.rbxmx":"XrAudioSystem.rbxm");
    historyItem("Build",name+" · "+tracks.length+" parts");
    notice(names.length||folder?"Show ready. See How it works for Studio setup.":"Model built with no show controllers. Add your username and rebuild to use chat commands.",!names.length&&!folder);
  }catch(e){notice(e.message,true);}
}
export function initAssets(outputs,refresh){
  tracks=outputs;refreshRows=refresh;
  renderNames();
  $("useIds").onclick=()=>{
    $("playerIds").value=ids().map(t=>t.assetId).join(", ");
    $("playerIds").focus();
    $("playerStatus").textContent="Ready to download with "+ids().length+" linked part(s).";
  };
  $("playerIds").oninput=()=>{ $("playerStatus").textContent=""; };
  $("playerForm").onsubmit=async e=>{
    e.preventDefault();
    const button=$("downloadPlayer"), message=$("playerStatus");
    button.disabled=true;
    try{
      const parts=parseIds($("playerIds").value);
      const linked=parts.length===tracks.length&&parts.every((id,i)=>tracks[i].assetId===id);
      const strength=linked?tracks[0].strength:STUDIO;
      const name=linked?tracks[0].name.replace(/(?:_\d{3})?\.wav$/i,""):"My audio";
      const res=await fetch("/roblox/AudioPrepPlayer.lua");
      if(!res.ok)throw Error("Couldn’t load the player. Try again.");
      const model=playerXML(await res.text(),parts,name,strength);
      save(new Blob([model],{type:"application/xml"}),"XrAudio-Player.rbxmx");
      message.textContent="Player ready with "+parts.length+(parts.length===1?" part.":" parts.");
      $("install").open=true;
    }catch(err){message.textContent=err.message;}
    finally{button.disabled=false;}
  };
  $("adminForm").onsubmit=e=>{
    e.preventDefault();
    const name=$("admin").value.trim().replace(/^@/,"");
    if(!usernameOK(name))return notice("Enter a valid Roblox username.",true);
    if(!names.some(n=>n.toLowerCase()===name.toLowerCase())){
      names.push(name);historyItem("Controls","Added @"+name);renderNames();
    }
    $("admin").value="";notice();
  };
  $("admins").onclick=e=>{
    const btn=e.target.closest("button");if(btn){names.splice(+btn.dataset.index,1);renderNames();}
  };
  $("uploads").onchange=e=>{
    const t=tracks[e.target.dataset.id];
    if(!t||t.busy)return;
    const id=e.target.value.trim().replace(/^rbxassetid:\/\//,"");
    if(id&&!idOK(id)){notice("Asset IDs contain only digits.",true);e.target.value=t.assetId||"";return;}
    t.assetId=id;t.error="";t.operation=null;t.owner=null;
    if(id)historyItem("Linked",t.name+" · "+id);
    notice();renderAssets();refreshRows();
  };
  $("uploads").onclick=e=>{
    const b=e.target.closest("[data-send]");if(b)uploadList([tracks[b.dataset.send]]);
  };
  $("uploadAll").onclick=()=>uploadList(pending());
  $("build").onclick=()=>build();
  $("folder").onclick=()=>build(true);
  $("whitelist").onclick=()=>save(new Blob([`<roblox version="4"><Item class="ModuleScript"><Properties><string name="Name">Whitelist</string><ProtectedString name="Source">${xml(whitelistSource(names))}</ProtectedString></Properties></Item></roblox>`]),"Whitelist.rbxmx");
  $("copy").onclick=async()=>{try{await navigator.clipboard.writeText(luaIds());notice("Player IDs copied.");}catch{notice("Select the IDs and copy them manually.",true);}};
  $("shareForm").onsubmit=e=>{
    e.preventDefault();
    if(!connected())return openAccount();
    const username=$("shareName").value.trim().replace(/^@/,"");
    if(!usernameOK(username))return notice("Enter a valid Roblox username.",true);
    const assets=[...new Set(ids().map(t=>t.assetId))];
    confirmAction("Grant audio access?",`Allow @${username} to use ${assets.length} asset(s) in their experiences. Check the username before continuing.`,"Grant access",async()=>{
      const el=$("shareNote");let count=0;
      el.textContent="Checking Roblox permissions…";
      try{
        for(let i=0;i<assets.length;i+=50){
          const result=await api("grant-permission",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({username,assetIds:assets.slice(i,i+50)})});
          count+=result.count;
        }
        el.textContent=`Shared ${count} assets with @${username}.`;historyItem("Sharing",el.textContent);
      }catch(err){el.textContent=`${count} confirmed. ${err.message}`;}
    });
  };
  document.addEventListener("accountchange",renderAssets);
  getTemplate().catch(e=>{ $("buildNote").textContent=e.message; });
}
