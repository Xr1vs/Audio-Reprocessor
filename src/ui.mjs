import {createElement, LockKeyhole, AudioLines, Box, History, Settings, CircleHelp, FolderOpen, Play, CloudUpload,
  Plus, ShieldCheck, SlidersHorizontal, RotateCcw, Music2, Info, ArrowRight, Layers, Download, Copy,
  ArrowUpRight, UserRoundCheck, ChevronUp, X, Pause, Pencil, Upload, Check, Square, AudioWaveform, Trash2} from "lucide";
import {header, RATE} from "./audio.mjs";
import {xml} from "./model.mjs";

const icons={LockKeyhole,AudioLines,Box,History,Settings,CircleHelp,FolderOpen,Play,CloudUpload,Plus,ShieldCheck,SlidersHorizontal,
  RotateCcw,Music2,Info,ArrowRight,Layers,Download,Copy,ArrowUpRight,UserRoundCheck,ChevronUp,X,Pause,Pencil,Upload,Check,Square,AudioWaveform,Trash2};
export const $=id=>document.getElementById(id);
export function drawIcons(root=document){
  for(const node of root.querySelectorAll("[data-icon]")) node.replaceWith(createElement(icons[node.dataset.icon],{"aria-hidden":true}));
}
export function button(id,icon,label){
  $(id).innerHTML=`<i data-icon="${icon}"></i>${xml(label)}`;
  drawIcons($(id));
}
export function store(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)); return true; } catch { return false; }
}
export function load(key,fallback){
  try {return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}
}
export const fmt=s=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
export const size=n=>n<1e6 ? Math.ceil(n/1000)+" KB" : (n/1e6).toFixed(2)+" MB";
export const safeName=s=>s.replace(/[<>:"/\\|?*\x00-\x1f]/g,"").trim().slice(0,110);
export function save(blob,name){
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=url; a.download=name; document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function dialog(title,html){
  const el=$("dialog");
  $("dialogTitle").textContent=title;
  $("dialogBody").innerHTML=html;
  drawIcons(el);
  if(!el.open)el.showModal();
}
export const close=()=>$("dialog").close();
export function promptText(title,value,submit){
  dialog(title,`<form id="prompt"><input id="answer" required aria-label="${xml(title)}" maxlength="100" value="${xml(value)}"><button class="primary">Save</button></form>`);
  $("answer").select();
  $("prompt").onsubmit=e=>{e.preventDefault(); if(safeName($("answer").value)){submit(safeName($("answer").value)); close();}};
}
export function confirmAction(title,detail,cta,action){
  dialog(title,`<p>${xml(detail)}</p><button class="primary" id="confirm">${xml(cta)}</button>`);
  $("confirm").onclick=()=>{close();action();};
}
const entries=[];
export function log(message) {
  entries.push(new Date().toLocaleTimeString()+"  "+message);
  if(entries.length>400)entries.shift();
  if($("events"))$("events").textContent=entries.slice().reverse().join("\n");
}
export function notice(text="",warn=false){
  const el=$("notice");
  el.textContent=text; el.classList.toggle("warn",warn); el.hidden=!text;
  if(text)log(text);
  if(text && el.getBoundingClientRect().bottom<0)el.scrollIntoView({block:"center"});
}
const key="xr_history_log";
export function historyItem(type,text){
  const list=load(key,[]);
  list.push({ts:Date.now(),type,text});
  store(key,list.slice(-200));
  log(text);
  if(!$("history").hidden)renderHistory();
}
export function renderHistory(){
  const list=load(key,[]);
  $("clearHistory").disabled=!list.length;
  $("activity").innerHTML=list.length?list.reverse().map(e=>`<div class="record"><b>${xml(e.type)}</b><span>${xml(String(e.text).replace(/<[^>]*>/g,""))}</span><time>${new Date(e.ts).toLocaleString()}</time></div>`).join(""):'<p class="muted">Your processing, uploads, and show builds will be listed on this device.</p>';
}

// Draw two interlaced, tapered ribbons at the edges of the drop area.
function waveArt(){
  const canvas=$("waves"), ctx=canvas.getContext("2d");
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(2,devicePixelRatio);
  canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);
  const color=getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  ctx.fillStyle=color;ctx.globalAlpha=.11;
  for(let x=9;x<w;x+=15)for(let y=9;y<h;y+=15)ctx.fillRect(x,y,1,1);
  const reach=w*(w<460?.32:.407);
  for(let side of [0,1]){
    ctx.save();
    ctx.translate(side?w:0,0);ctx.scale(side?-1:1,1);
    const glow=ctx.createRadialGradient(0,h*.52,0,0,h*.52,reach*.93);
    glow.addColorStop(0,color);glow.addColorStop(1,"transparent");ctx.fillStyle=glow;ctx.globalAlpha=.115;ctx.fillRect(0,0,reach,h);
    for(let band=0;band<2;band++){
      const gradient=ctx.createLinearGradient(0,0,reach,0);
      gradient.addColorStop(0,band?"#31b8d6":color);
      gradient.addColorStop(.53,band?"#2388b0":color);
      gradient.addColorStop(1,"transparent");
      ctx.strokeStyle=gradient;
      for(let k=0;k<=44;k++){
        const t=k/44;
        ctx.beginPath();
        for(let i=0;i<=160;i++){
          const x=i/160, amp=(1-x)**1.14;
          const phase=(side?1.2:0.05)+band*1.85;
          const line=Math.sin(x*(10.8+band*1.9)+t*2.4+phase)*(.31-.15*band)
            +Math.sin(x*14.7-t*2.7+phase)*.064+(t-.5)*.3;
          const y=h*(.535+(side?1:-1)*line*amp);
          ctx.lineTo(x*reach,y);
        }
        ctx.globalAlpha=(.21+.53*Math.pow(Math.cos(t*Math.PI*1.5),6))*(band?.53:1);
        ctx.lineWidth=.79;ctx.stroke();
      }
    }
    ctx.restore();
  }
}
export function demo(){
  // Original eight-second chord loop with steady, repeatable background hiss.
  const a=new Int16Array(RATE*8);
  let rand=17;
  const pitches=[220,174.61,130.81,196];
  for(let i=0;i<a.length;i++){
    const time=i/RATE, t=time%2, beat=time%.5;
    rand=(Math.imul(rand,1664525)+1013904223)>>>0;
    const f=pitches[Math.floor(time/2)];
    const sine=(freq,t)=>Math.sin(2*Math.PI*freq*t);
    const pad=(sine(f,t)+.6*sine(f*1.5,t)+.4*sine(f*2,t)) * Math.min(1,t*25,(2-t)*12)*.16;
    const kick=.29*Math.sin(2*Math.PI*(51*beat+3*(1-Math.exp(-50*beat))))*Math.exp(-12*beat);
    const note=sine(f*[2,3,4,3][Math.floor(t*2)],beat)*Math.exp(-10*beat)*.13;
    a[i]=Math.round(32767*(pad+kick+note+(rand/2**32-.5)*.023));
  }
  return new File([header(a.length,RATE,2),a],"Afterglow (sample).wav",{type:"audio/wav",lastModified:1});
}

let prefs=load("xr_design",{}), bg="";
try{bg=localStorage.getItem("xr_bg_image")||"";}catch{}
function appearance() {
  const root=document.documentElement;
  root.classList.toggle("light",prefs.light===true);
  for(const key of ["accent","accent2"])root.style.setProperty("--"+key,prefs[key]||"");
  const dim=(prefs.dim??70)/100;
  $("backdrop").style.backgroundImage=/^data:image\//.test(bg)?`linear-gradient(#06080a${Math.round(dim*255).toString(16).padStart(2,"0")}, #06080a${Math.round(dim*255).toString(16).padStart(2,"0")}),url("${bg}")`:"none";
  store("xr_design",prefs);waveArt();
}
export const suffix=()=>safeName(prefs.suffix??"_rbx");
function settings(){
  dialog("Settings",`<div class="line"><label for="theme">Appearance</label><select id="theme"><option>Dark</option><option>Light</option></select></div>
    <label>Accent gradient</label><div class="row"><input id="accent" aria-label="First color" type="color" value="${xml(prefs.accent||"#59edbe")}"><input id="accent2" aria-label="Second color" type="color" value="${xml(prefs.accent2||"#59edbe")}"><button id="defaultTheme" class="small">Default</button></div>
    <label for="bg">Background image or GIF</label><input type="file" id="bg" accept="image/*">
    <div class="line"><label for="dim">Background dim</label><button class="quiet" id="clearBg">Remove background</button></div><input type="range" id="dim" min="0" max="95" value="${Number(prefs.dim??70)}">
    <label for="suffix">Filename suffix</label><input id="suffix" maxlength="24" value="${xml(prefs.suffix??"_rbx")}">
    <button class="primary" id="done">Done</button>`);
  $("theme").selectedIndex=prefs.light?1:0;
  $("theme").onchange=e=>{prefs.light=!!e.target.selectedIndex;appearance();};
  for(const k of ["accent","accent2","dim","suffix"])$(k).oninput=e=>{prefs[k]=e.target.value;appearance();};
  $("defaultTheme").onclick=()=>{delete prefs.accent;delete prefs.accent2;appearance();settings();};
  $("clearBg").onclick=()=>{bg="";try{localStorage.removeItem("xr_bg_image");}catch{}appearance();$("bg").value="";};
  $("bg").onchange=e=>{
    const file=e.target.files[0];if(!file?.type.startsWith("image/"))return;
    const reader=new FileReader();
    reader.onload=()=>{bg=reader.result;try{localStorage.setItem("xr_bg_image",bg);}catch{notice("Large background images only last for this visit.",true);}appearance();};
    reader.readAsDataURL(file);
  };
  $("done").onclick=close;
}
export function initUI(){
  drawIcons();appearance();
  new ResizeObserver(waveArt).observe($("drop"));
  for(let i=0;i<39;i++){
    const el=document.createElement("span");
    el.style.height=(4+Math.pow(Math.sin(i*.8+.25),2)*33*Math.exp(-Math.abs(19-i)*.075))+"px";
    $("equalizer").append(el);
  }
  $("closeDialog").onclick=close;
  $("dialog").onclick=e=>{if(e.target===$("dialog")&&!e.target.matches(":hover"))close();};
  $("clearHistory").onclick=()=>confirmAction("Clear history?","This removes the activity log on this device. Your files and Roblox assets stay unchanged.","Clear history",()=>{store(key,[]);renderHistory();});
  document.addEventListener("click",e=>{
    switch(e.target.closest("[data-open]")?.dataset.open){
      case "settings": settings();break;
      case "log":dialog("Processing log",'<pre id="events"></pre>');$("events").textContent=entries.slice().reverse().join("\n")||"Ready for audio.";break;
      case "cleanup":dialog("Static reduction",`<p>Studio reduces steady white noise and fades quiet gaps to silence. For more detail in quiet instruments or vocals, try Balanced or Light. Strong keeps the noise filter without the fade. Off bypasses cleanup.</p><h3>In Roblox Studio</h3><p>The player and show model restore listening volume and reduce hiss while the music plays. Use them only with −58 dBFS exports. The preview can’t predict noise added after upload.</p>`);break;
      case "guide":dialog("How it works",`<h3>1. Add audio</h3><p>Drop in music you have permission to use, or try the built-in sample. Concert set uses longer parts for manual upload.</p>
        <h3>2. Clean and preview</h3><p>The processor reduces hiss and sets a −58 dBFS peak for each source. Exports run at 0.3× speed. Preview at 3.4× with listening volume restored.</p>
        <h3>3. Upload or download</h3><p>Link Roblox for direct uploads of parts up to 1:30. For longer parts, use the Creator Dashboard and paste each ID into Assets. Roblox reviews uploaded audio.</p>
        <h3>4. Play in Studio</h3><p>In Assets, paste the IDs in order or select Use linked IDs. Download the player and insert it in StarterPlayer → StarterPlayerScripts. Stop other copies, start a playtest and press play in XrAudio.</p>
        <h3>5. For a concert</h3><p>Enter a show name and your Roblox username in Assets. Insert the model in Studio. Put XrAudio in SoundService and move its LocalScript to StarterPlayerScripts. Use /startshow followed by the show name.</p>`);break;
    }
  });
}
