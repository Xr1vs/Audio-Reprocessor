import createCore from "/engine/ffmpeg-core.js";
import { RATE, WAV_RATE, LEVEL, STUDIO, FRAME, quietPass, applyQuietPass, peakAfterFades, header, filters, pcm24, db, plan } from "./audio.mjs";

const status = (message, progress) => postMessage({type:"progress", message, progress});

// FFmpeg reads the original File on demand through WORKERFS. Capture its
// float output in bounded pages so a long mix never becomes one WASM file.
function render(core, file, strength) {
  const pages = [], energy = [];
  const buffer = new Float32Array(RATE * 20);
  let used = 0, frames = 0, peak = 0, peakIndex = 0, duration = 0, last = 0;
  const messages = [];
  core.setLogger(({message}) => {
    const m = message.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
    if (m) duration = +m[1]*3600 + +m[2]*60 + +m[3];
    messages.push(message);
    if(messages.length>16) messages.shift();
  });
  const save = () => {
    if(used) pages.push(new Blob([buffer.subarray(0,used)]));
    if(strength===STUDIO){
      // Each 20-second page starts at an exact 10 ms frame boundary.
      for(let i=0;i<used;i+=FRAME){
        const end=Math.min(used,i+FRAME);
        let sum=0;
        for(let j=i;j<end;j++)sum+=buffer[j]*buffer[j];
        energy.push(sum/(end-i));
      }
    }
    used=0;
  };
  const fs = core.FS;
  fs.mkdir("/source");
  fs.mount(fs.filesystems.WORKERFS, { blobs: [{name:"audio", data:file}] }, "/source");
  const dev = fs.makedev(70,0);
  fs.registerDevice(dev, {
    open: stream => { stream.seekable = false; },
    write(stream, bytes, offset, length) {
      if (length%4) throw Error("Unexpected PCM block");
      const samples = new Float32Array(bytes.buffer, bytes.byteOffset+offset, length/4);
      for(let i=0; i<samples.length; i++){
        const sample = samples[i];
        if(!Number.isFinite(sample)) throw Error("Invalid audio samples");
        if(Math.abs(sample)>peak){peak=Math.abs(sample);peakIndex=frames+i;}
        buffer[used++] = sample;
        if(used===buffer.length) save();
      }
      frames += samples.length;
      if(performance.now() - last > 160) {
        status(strength ? "Reducing static" : "Decoding audio", .08 + .65 * Math.min(1,frames/RATE/(duration||600)));
        last = performance.now();
      }
      return length;
    }
  });
  fs.mkdev("/dev/pcm", 0o666, dev);
  const exit = core.exec("-hide_banner","-xerror","-i","/source/audio","-map","0:a:0","-vn",
    "-af", filters(strength), "-ar", String(RATE), "-ac", "1", "-c:a","pcm_f32le","-f","f32le","/dev/pcm");
  if (exit !== 0 || !frames) {
    console.warn("Audio engine", messages);
    throw Error("Couldn’t decode the audio. Check that the file is complete and contains a playable track.");
  }
  save();
  return { pages, frames, peak, peakIndex, energy };
}

onmessage = async ({data:{file, seconds, strength=STUDIO}}) => {
  try {
    status("Loading audio engine",.02);
    const core = await createCore({mainScriptUrlOrBlob: "core#" + btoa(JSON.stringify({
      wasmURL: new URL("/engine/ffmpeg-core.wasm", self.location.href).href
    }))});
    status("Reading audio",.08);
    const {pages, frames, peak, peakIndex, energy} = render(core, file, strength);
    const sizes = plan(frames, seconds);
    const targetPeak=await peakAfterFades(pages,sizes,peak,peakIndex);
    if(targetPeak < 1e-7) throw Error("This track is silent after mixing to mono. Check the source or stereo phase.");
    // One gain across the source maintains the dynamics between all parts.
    const envelope=strength===STUDIO?quietPass(energy,targetPeak):null;
    const gain = (10 ** (LEVEL / 20)) / targetPeak;
    let block, cursor=0, page=0, start=0;
    for(const [index, size] of sizes.entries()) {
      let peakOut = 0, written=0;
      const pieces = [header(size)];
      while(written<size){
        if(!block || cursor===block.length){
          block = new Float32Array(await pages[page].arrayBuffer());
          pages[page++] = null;
          cursor=0;
        }
        const part = block.subarray(cursor,cursor+size-written);
        if(envelope)applyQuietPass(part,start+written,envelope);
        const encoded = pcm24(part,gain,written,size);
        peakOut = Math.max(peakOut,encoded.peak);
        pieces.push(new Blob([encoded.result]));
        written+=part.length;
        cursor+=part.length;
        status(`Encoding WAV · ${index+1} of ${sizes.length}`,.74+.26*(start+written)/frames);
      }
      if(size%2) pieces.push(new Uint8Array(1));
      const blob = new Blob(pieces,{type:"audio/wav"});
      postMessage({type:"part", blob, index, count:sizes.length, start:start/RATE, duration:size/WAV_RATE, peak:db(peakOut)});
      start+=size;
    }
    postMessage({type:"done", frames, inputPeak:db(peak)});
  } catch(error) {
    postMessage({type:"error",message:error.message || "Audio processing failed."});
  }
};
