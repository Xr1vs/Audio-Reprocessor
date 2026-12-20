import { $, initUI, demo, drawIcons, notice, log, historyItem, renderHistory, button, size, fmt, save,
  dialog, confirmAction, promptText, suffix } from "./ui.mjs";
import { account, connected, initAccount, openAccount } from "./account.mjs";
import { renderAssets, initAssets, uploadList, isUploading } from "./assets.mjs";
import { monitor, levels, SPEED, WAV_RATE } from "./audio.mjs";
import { xml } from "./model.mjs";
import { Zip, ZipPassThrough } from "fflate";

import {showWaveform, pauseSource, toggleSource} from "./waveform.mjs";
const sources=[], outputs=[];
let working=false, worker, cancelTask, stop=false;
const pages={
  processor:["Audio processor","Clean, split, and export audio for Roblox."],
  assets:["Roblox assets","Link audio IDs and build a show for Studio."],
  history:["History","Recent activity saved on this device."]
};
function navigate(){ pauseSource();
  const page=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):"processor";
  for(const name of Object.keys(pages))$(name).hidden=name!==page;
  for(const a of document.querySelectorAll("nav a")){
    if(a.hash==="#"+page)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
  }
  [$("title").textContent,$("subtitle").textContent]=pages[page];
  if(page==="history")renderHistory();
  if(page==="assets")renderAssets();
  window.scrollTo(0,0);
}
function sync(){
  for(const k of ["level","strength"]){
    const el=$(k), pct=(el.value-el.min)/(el.max-el.min)*100;
    el.style.setProperty("--pct",pct+"%");
    const value=k==="strength"?levels[el.value]:el.value.replace("-","−")+" dB";
    $(k+"Value").textContent=value;el.setAttribute("aria-valuetext",value);
  }
  $("length").disabled=!$("split").checked;
  const secs=$("split").checked?+$("length").value:0;
  $("lengthInfo").hidden=secs>0&&secs<=90;
  $("lengthInfo").textContent=!secs?"One WAV per source. Long files may exceed Roblox’s upload limits.":`Up to ${size(44+secs*3*WAV_RATE)} per part. Use Creator Dashboard for files above 4.2 MB.`;
  if(secs>90||!secs)$("auto").checked=false;
}
function mode(set){
  $("song").setAttribute("aria-pressed",String(!set));
  $("set").setAttribute("aria-pressed",String(set));
  $("split").checked=true;$("length").value=set?"390":"90";sync();
}
$("song").onclick=()=>mode(false);
$("set").onclick=()=>mode(true);
$("reset").onclick=()=>{
  $("level").value="-58";$("strength").value="2";$("auto").checked=false;mode(false);notice("Processing settings reset.");
};
$("options").oninput=e=>{if(e.target.id!=="auto")sync();};
$("auto").onchange=()=>{
  if(!$("auto").checked)return;
  if(!connected()){
    $("auto").checked=false;openAccount();return;
  }
  $("split").checked=true;
  if(+$("length").value>90)$("length").value="90";
  sync();notice("After processing, audio will upload to @"+account.displayName+".");
};

function iconBtn(action,i,icon,label,classes=""){
  return `<button class="icon ${classes}" data-${action}="${i}" aria-label="${label}" title="${label}"><i data-icon="${icon}"></i></button>`;
}
function info(name,detail){
  return `<div><strong title="${xml(name)}">${xml(name)}</strong><p>${xml(detail)}</p></div>`;
}
function renderFiles(){
  $("inCount").textContent=sources.length;
  $("sample").hidden=$("drop").hidden=!!sources.length;
  $("fileTools").hidden=$("files").hidden=!sources.length;
  $("files").innerHTML=sources.map((f,i)=>`<div class="item">${iconBtn("listen",i,"Play","Listen to source","play")}
    ${info(f.name,[size(f.size),f.duration?fmt(f.duration):"",f.state].filter(Boolean).join(" · "))}
    ${working?"":iconBtn("remove",i,"X","Remove file")}</div>`).join("");
  drawIcons($("files"));showWaveform(sources.length===1&&sources[0].duration?sources[0]:null);
}
function add(files){
  if(working)return;
  let skipped=0;
  for(const f of files){
    if(!f.size||!(/\.(wav|mp3|ogg|flac|m4a|aac|opus|aif|aiff|webm|wma)$/i.test(f.name)||f.type.startsWith("audio/"))||
      sources.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified)){skipped++;continue;}
    sources.push(f);
    const temp=new Audio(),url=URL.createObjectURL(f);
    temp.preload="metadata";
    temp.onloadedmetadata=temp.onerror=()=>{if(Number.isFinite(temp.duration))f.duration=temp.duration;URL.revokeObjectURL(url);renderFiles();};
    temp.src=url;
  }
  notice(skipped?`Skipped ${skipped} duplicate, empty, or unsupported file(s).`:"",!!skipped);
  renderFiles();
}
$("drop").onclick=$("more").onclick=()=>$("fileInput").click();
$("fileInput").onchange=e=>{add(e.target.files);e.target.value="";};
$("sample").onclick=()=>add([demo()]);
$("clearFiles").onclick=()=>{sources.length=0;renderFiles();};
const source=document.querySelector(".source");
source.ondragover=e=>{e.preventDefault();source.classList.add("drag");};
source.ondragleave=()=>source.classList.remove("drag");
source.ondrop=e=>{e.preventDefault();source.classList.remove("drag");add(e.dataTransfer.files);};
window.addEventListener("dragover",e=>e.preventDefault());
window.addEventListener("drop",e=>e.preventDefault());

let previewUrl, monitorContext;
$("dialog").addEventListener("close",()=>{
  $("player")?.pause();
  if(previewUrl)URL.revokeObjectURL(previewUrl);
  previewUrl=null;monitorContext?.close();monitorContext=null;
});
async function listen(file,processed=false){
  dialog(processed?"Output preview":"Source preview",`<p>${xml(file.name)}</p><audio controls id="player"></audio><p id="playerNote">Preparing preview…</p>`);
  pauseSource();
  const player=$("player");
  if(processed&&window.AudioContext){
    monitorContext=new AudioContext();
    const shelf=monitorContext.createBiquadFilter();
    shelf.type="highshelf";shelf.frequency.value=4000;
    shelf.gain.value=-[0,1.5,3,5][file.strength];
    monitorContext.createMediaElementSource(player).connect(shelf).connect(monitorContext.destination);
    monitorContext.resume().catch(()=>{});
  }
  try{
    const audio=processed?await monitor(file.blob,file.level):file;
    if(!$("dialog").open||$("player")!==player)return;
    player.src=previewUrl=URL.createObjectURL(audio);
    player.volume=.65;
    $("playerNote").textContent=processed?
      `Playing the exported WAV at ${SPEED}× with the listening level raised. The file stays at its original output level.`:"Original audio at 1× speed.";
    player.onerror=()=>{if($("playerNote"))$("playerNote").textContent="No browser preview for this format. You can still try processing it.";};
    await player.play().catch(()=>{});
  }catch(e){$("playerNote").textContent=e.message;}
}
$("files").onclick=e=>{
  const b=e.target.closest("button");if(!b)return;
  if(b.hasAttribute("data-listen")){const file=sources[b.dataset.listen];if(!toggleSource(file))listen(file);}
  else if(!working){sources.splice(+b.dataset.remove,1);renderFiles();}
};
function renderOutputs(){
  $("outCount").textContent=outputs.length;
  $("noOutput").hidden=!!outputs.length||working;
  $("renameAll").hidden=!outputs.length||working;
  $("zip").disabled=!outputs.length||working;
  $("next").hidden=!outputs.length||working;
  $("results").innerHTML=outputs.map((t,i)=>`<div class="item">${iconBtn("listen",i,"Play","Preview at 3.4×","play")}
    ${info(t.name,`${fmt(t.duration)} · ${size(t.blob.size)} · ${Number.isFinite(t.peak)?t.peak.toFixed(1)+" dBFS":"Silent"}${t.assetId?" · Linked":t.busy?" · Uploading":t.error?" · Check Assets":""}`)}
    <div class="row">${working?"":iconBtn("rename",i,"Pencil","Rename")}${iconBtn("save",i,"Download","Download WAV")}</div></div>`).join("");
  drawIcons($("results"));
}
function unique(base,except=null){
  let name=base+".wav",n=1;
  while(outputs.some(t=>t!==except&&t.name.toLowerCase()===name.toLowerCase()))name=base+" ("+(++n)+").wav";
  return name;
}
$("results").onclick=e=>{
  const b=e.target.closest("button");if(!b)return;
  const d=b.dataset;
  if("listen" in d)listen(outputs[d.listen],true);
  if("save" in d){const t=outputs[d.save];save(t.blob,t.name);}
  if("rename" in d){
    const t=outputs[d.rename];
    promptText("Rename WAV",t.name.slice(0,-4),v=>{
      t.name=unique(v.replace(/\.wav$/i,""),t);renderOutputs();historyItem("Rename",t.name);
    });
  }
};
$("renameAll").onclick=()=>promptText("Rename all files","Track",name=>{
  outputs.forEach((t,i)=>{t.name=name+" "+String(i+1).padStart(2,"0")+".wav";});renderOutputs();historyItem("Rename",name+" · "+outputs.length+" files");
});
$("zip").onclick=async()=>{
  const chunks=[];$("zip").disabled=true;
  try{
    const zip=new Zip((err,data,last)=>{if(err)throw err;chunks.push(new Blob([data]));if(last)save(new Blob(chunks,{type:"application/zip"}),"XrAudio.zip");});
    for(const t of [...outputs]){
      const entry=new ZipPassThrough(t.name);zip.add(entry);
      for(let i=0;i<t.blob.size;i+=4e6)entry.push(new Uint8Array(await t.blob.slice(i,i+4e6).arrayBuffer()),i+4e6>=t.blob.size);
    }
    zip.end();
  }catch(e){notice("Couldn’t build ZIP. Download each part separately.",true);}
  finally{$("zip").disabled=!outputs.length||working;}
};

function processFile(file,i,settings){
  return new Promise((resolve,reject)=>{
    const parts=[];
    worker=new Worker("/worker.js",{type:"module"});
    cancelTask=()=>reject(Error("Processing cancelled."));
    worker.onerror=()=>reject(Error("Couldn’t load the audio engine. Refresh and try again."));
    worker.onmessage=({data})=>{
      if(data.type==="progress"){
        const fraction=(i+data.progress)/sources.length;
        $("stage").textContent=`${i+1}/${sources.length} · ${data.message}`;
        $("percent").textContent=Math.round(fraction*100)+"%";
        document.querySelector("progress").value=fraction;
      }
      if(data.type==="part"){
        const base=file.name.replace(/\.[^.]+$/,"").replace(/[<>:"/\\|?*\x00-\x1f]/g,"").slice(0,85)||"Audio";
        const part=data.count>1?"_"+String(data.index+1).padStart(3,"0"):"";
        parts.push({...data,...settings,name:unique(base+settings.suffix+part)});
      }
      if(data.type==="error")reject(Error(data.message));
      if(data.type==="done")resolve(parts);
    };
    worker.postMessage({file,...settings});
  }).finally(()=>{worker?.terminate();worker=null;cancelTask=null;});
}
function busy(value){
  working=value;
  for(const key of ["options","sample","more","clearFiles","reset"])$(key).disabled=value;
  $("engineStatus").textContent=value?"Processing":"Ready";
  $("progress").hidden=!value;
  button("process",value?"Square":"AudioLines",value?"Cancel processing":"Process audio");
  renderFiles();renderOutputs();
}
async function run(){
  pauseSource();notice();stop=false;
  const settings={seconds:$("split").checked?Number($("length").value):0,level:+$("level").value,strength:+$("strength").value,suffix:suffix()};
  const owner=$("auto").checked?account.userId:null;
  outputs.length=0;
  sources.forEach(f=>f.state="Queued");
  busy(true);renderAssets();
  let failed=0;
  try{
    for(const [i,file] of sources.entries()){
      file.state="Processing";renderFiles();log("Processing "+file.name);
      try{
        const parts=await processFile(file,i,settings);
        outputs.push(...parts);file.state=parts.length+" WAV"+(parts.length>1?"s":"");
        historyItem("Process",`${file.name} · ${file.state} · ${levels[settings.strength]} · ${settings.level} dB`);
        renderOutputs();
      }catch(e){
        if(stop){file.state="Cancelled";break;}
        failed++;file.state=e.message;log(file.name+" · "+e.message);
      }
      renderFiles();
    }
  }finally{
    sources.forEach(f=>{if(f.state==="Queued")f.state="";});
    busy(false);renderAssets();
  }
  if(stop)return notice("Processing cancelled. Completed files are still available.");
  if(failed)notice(`${failed} file(s) failed. Check the source list for details.`,true);
  if(owner&&outputs.length)await uploadList([...outputs],owner);
}
$("process").onclick=()=>{
  if(working){stop=true;cancelTask?.();return;}
  if(isUploading())return notice("Wait for the current upload to finish.",true);
  if(!sources.length)return $("fileInput").click();
  if(outputs.length)return confirmAction("Replace current output?","This will replace the current WAVs and their asset IDs. Download or copy anything you need first.","Process audio",run);
  run();
};
window.addEventListener("beforeunload",e=>{if(working||isUploading()){e.preventDefault();e.returnValue=true;}});
window.addEventListener("hashchange",navigate);
initUI();initAssets(outputs,renderOutputs);initAccount();sync();renderFiles();renderOutputs();navigate();
