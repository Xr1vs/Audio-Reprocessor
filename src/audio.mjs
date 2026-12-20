// The 0.3x export and 3.4x playback are intentional. A 48 kHz stream
// reinterpreted as 14.4 kHz needs no additional lossy pitch conversion.
export const RATE = 48000;
export const SPEED = 3.4;
export const WAV_RATE = RATE * 0.3;
export const MAX_UPLOAD = 4_200_000;
export const LEVEL = -58;
export const levels = ["Off", "Light", "Balanced", "Strong", "Studio"];
export const STUDIO = levels.indexOf("Studio");
export const emphasis = [0, 1.5, 3, 5, 6];
export const FRAME = RATE / 100;

// One envelope for the entire track. Hold past each note and open up to
// 30 ms early so closing the noise floor between notes doesn't cut attacks.
// All decisions refer to the actual cleaned peak, before -58 dBFS scaling.
export function quietPass(energy,peak){
  const env=new Float32Array(energy.length+1);
  let hold=0,level=0;
  for(let i=0;i<energy.length;i++){
    const relative=db(Math.sqrt(energy[i])/peak);
    const x=Math.max(0,Math.min(1,(relative+55)/13));
    let target=x*x*(3-2*x);
    if(target>=.999)hold=7;
    else if(hold>0){target=1;hold--;}
    // About 120 ms to fade from open to closed, then exact digital zero.
    level=Math.max(target,level-1/12);
    env[i]=level;
  }
  for(let i=energy.length-2;i>=0;i--)env[i]=Math.max(env[i],env[i+1]-1/3);
  env[energy.length]=env[energy.length-1];
  return env;
}

export function applyQuietPass(samples,start,env){
  for(let i=0;i<samples.length;i++){
    const frame=(i+start)/FRAME;
    const k=Math.floor(frame);
    samples[i]*=env[k]+(frame-k)*(env[k+1]-env[k]);
  }
}

export function filters(strength) {
  const chain = ["aresample=48000:osf=fltp:ochl=mono"];
  if (strength > 0) {
    // At 48 kHz the FFT denoiser delays output by two 600-sample hops.
    // Flush its tail and remove the delay before making any cuts.
    const [reduction, floor, cutoff] = [[0], [7,-44,18500], [14,-37,16500], [21,-31,14500], [26,-33,13900]][strength];
    const shelf = emphasis[strength];
    chain.push("highpass=f=24", "apad=pad_len=1200",
      `afftdn=nr=${reduction}:nf=${floor}:gs=6:tn=0`, "atrim=start_sample=1200",
      `lowpass=f=${cutoff}:p=2`,
      // Matched by lower high-band gain on playback. This also lowers the
      // level of high-frequency noise introduced after export.
      `treble=f=4000:g=${shelf}:t=q:w=0.7`);
  }
  return chain.join(",");
}

export function header(frames, rate = WAV_RATE, bytes = 3) {
  const dataSize = frames * bytes;
  if (dataSize > 0xffffffff - 37) throw Error("This WAV is too large. Enable splitting.");
  const data = new DataView(new ArrayBuffer(44));
  const tag = (i, s) => [...s].forEach((c,j) => data.setUint8(i+j, c.charCodeAt(0)));
  tag(0,"RIFF"); data.setUint32(4, 36 + dataSize + (dataSize % 2), true);
  tag(8,"WAVEfmt "); data.setUint32(16,16,true);
  data.setUint16(20,1,true); data.setUint16(22,1,true);
  data.setUint32(24,rate,true); data.setUint32(28,rate*bytes,true);
  data.setUint16(32,bytes,true); data.setUint16(34,8*bytes,true);
  tag(36,"data"); data.setUint32(40,dataSize,true);
  return data.buffer;
}

// Use the same 2 ms ramp for measurement and for encoding. Most tracks
// peak away from a boundary and don't need a second measurement pass.
function rampGain(pos,frames){
  const ramp=Math.min(96,Math.floor(frames/4));
  return ramp?Math.min(1,pos/ramp,(frames-1-pos)/ramp):1;
}

export async function peakAfterFades(pages, sizes, peak, peakIndex){
  let start=0;
  for(const size of sizes){
    if(peakIndex<start+size){
      if(rampGain(peakIndex-start,size)===1)return peak;
      break;
    }
    start+=size;
  }
  // A frame containing the highest sample is always open in quietPass.
  // For a peak lost inside an edge fade, remeasure the original dynamics
  // across all parts so we never amplify a quiet part independently.
  let index=0, pos=0, max=0;
  for(const page of pages){
    const block=new Float32Array(await page.arrayBuffer());
    for(let i=0;i<block.length;i++){
      const sample=Math.abs(block[i]);
      if(sample>max)max=Math.max(max,sample*rampGain(pos,sizes[index]));
      if(++pos===sizes[index]){pos=0;index++;}
    }
  }
  return max;
}

const FULL = 8388607;
export const db = value => value ? 20 * Math.log10(value) : -Infinity;
export function pcm24(samples, gain, offset, frames) {
  const result = new Uint8Array(samples.length * 3);
  let max = 0;
  for (let i=0, j=0; i<samples.length; i++) {
    const pos = offset + i;
    // A 2 ms edge ramp prevents clicks between separately scheduled Sounds.
    const edge = rampGain(pos,frames);
    const v = Math.round(samples[i] * gain * FULL * edge);
    max = Math.max(max, Math.abs(v));
    result[j++] = v; result[j++] = v >> 8; result[j++] = v >> 16;
  }
  return { result, peak: max / FULL };
}

// Render a listenable monitor copy from the actual 24-bit export without
// changing the downloaded file or sending the preview to Roblox.
export async function monitor(blob, level) {
  const n = new DataView(await blob.slice(0,44).arrayBuffer()).getUint32(40,true) / 3;
  const blocks = [header(n, Math.round(WAV_RATE * SPEED), 2)];
  const gain = Math.pow(10, (-8 - level) / 20) / 256;
  for(let start=0; start<n; start+=RATE*30) {
    const end = Math.min(n, start + RATE*30);
    const data = new Uint8Array(await blob.slice(44+3*start,44+3*end).arrayBuffer());
    const pcm = new Int16Array(end-start);
    for(let i=0,j=0; i<pcm.length; i++,j+=3){
      const v = (data[j]<<8 | data[j+1]<<16 | data[j+2]<<24) >> 8;
      pcm[i] = Math.round(v * gain);
    }
    blocks.push(pcm);
  }
  return new Blob(blocks,{type:"audio/wav"});
}

export function plan(frames, seconds) {
  const limit = seconds ? Math.round(seconds * WAV_RATE) : frames;
  if (!Number.isSafeInteger(limit) || limit <= 0) throw Error("Invalid split length.");
  const chunks = [];
  for(let i=0; i<frames; i+=limit) chunks.push(Math.min(frames-i, limit));
  // Avoid a tiny final part when a codec has added a few frames of padding.
  if(chunks.length>1 && chunks.at(-1)<WAV_RATE && limit>2*WAV_RATE){
    chunks[chunks.length-2] -= WAV_RATE;
    chunks[chunks.length-1] += WAV_RATE;
  }
  return chunks;
}
