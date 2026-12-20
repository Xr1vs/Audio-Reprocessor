import { $, fmt, drawIcons } from "./ui.mjs";

// Only decode a second copy for the interactive display on short tracks.
// The actual export always reads the original file in a worker.
let current, audio, url, peaks, frame;
const canvas=document.createElement("canvas");
const area=document.createElement("div");
area.className="waveform";area.hidden=true;
area.innerHTML='<input type="range" min="0" max="1000" value="0" aria-label="Seek in source"><div class="line"><span>0:00</span><span></span></div>';
area.prepend(canvas);
$("files").after(area);
const seek=area.querySelector("input");
const clock=area.querySelector("span");
const icon=()=>$("files").querySelector("button.play");
function paint(){
  if(!peaks||!audio||area.hidden)return;
  const ctx=canvas.getContext("2d"), w=canvas.clientWidth, h=canvas.clientHeight;
  if(!w||!h)return;
  const pct=audio.currentTime/current.duration||0;
  clock.textContent=fmt(audio.currentTime);
  seek.value=pct*1000;
  seek.setAttribute("aria-valuetext",clock.textContent);
  canvas.width=w*2;canvas.height=h*2;ctx.scale(2,2);
  const bars=Math.floor(w/4);
  const color=getComputedStyle(document.documentElement).getPropertyValue("--accent");
  ctx.fillStyle=color;
  for(let i=0;i<bars;i++){
    const level=peaks[Math.floor(i*peaks.length/bars)];
    ctx.globalAlpha=i<=bars*pct?1:.5;
    const height=Math.max(2,level*h);
    ctx.fillRect(i*4,(h-height)/2,2.6,height);
  }
  ctx.globalAlpha=1;ctx.fillRect(w*pct,0,1.25,h);
}
function tick(){paint();if(audio&&!audio.paused)frame=requestAnimationFrame(tick);}
function updateIcon(){
  if(!icon()||!audio)return;
  icon().innerHTML=audio.paused?'<i data-icon="Play"></i>':'<i data-icon="Pause"></i>';
  icon().setAttribute("aria-label",audio.paused?"Listen to source":"Pause source");
  drawIcons(icon());
}
new ResizeObserver(paint).observe(canvas);
seek.oninput=()=>{if(audio){audio.currentTime=Number(seek.value)/1000*current.duration;paint();}};
export function pauseSource(){audio?.pause();}
export function toggleSource(file){
  if(!audio||file!==current||area.hidden)return false;
  if(audio.paused)audio.play().catch(()=>{});else audio.pause();
  return true;
}
export async function showWaveform(file){
  if(file===current){updateIcon();return;}
  if(audio){
    audio.onplay=audio.onpause=null;audio.pause();audio=null;
    URL.revokeObjectURL(url);cancelAnimationFrame(frame);
  }
  area.hidden=true;current=file;peaks=null;
  if(!file?.duration||file.duration>300||file.size>48e6)return;
  try{
    const context=new OfflineAudioContext(1,1,12000);
    const buffer=await context.decodeAudioData(await file.arrayBuffer());
    if(current!==file)return;
    const channel=buffer.getChannelData(0);
    peaks=new Float32Array(600);
    for(let i=0;i<channel.length;i++){
      const index=Math.floor(i/channel.length*peaks.length);
      peaks[index]=Math.max(peaks[index],Math.abs(channel[i]));
    }
    const max=Math.max(...peaks)||1;
    peaks=peaks.map(v=>Math.sqrt(v/max));
    audio=new Audio(url=URL.createObjectURL(file));
    audio.volume=.65;
    audio.onplay=()=>{updateIcon();cancelAnimationFrame(frame);tick();};
    audio.onpause=()=>{updateIcon();cancelAnimationFrame(frame);paint();};
    area.querySelector("span:last-child").textContent=fmt(file.duration);
    area.hidden=false;paint();
  }catch{area.hidden=true;}
}
