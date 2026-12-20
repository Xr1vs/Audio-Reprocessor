import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {plan,pcm24,db,header,monitor,MAX_UPLOAD,WAV_RATE,peakAfterFades,quietPass,applyQuietPass,FRAME} from "../src/audio.mjs";
import {makeModel,slotCount,showXML,whitelistSource} from "../src/model.mjs";

test("24-bit PCM, target peak, ramp, padding and monitor",async()=>{
  const data=new Float32Array(1001).fill(-1);
  const {result,peak}=pcm24(data,10**(-58/20),0,data.length);
  assert(Math.abs(db(peak)+58)<.001);
  assert.equal(Buffer.from(result).readIntLE(0,3),0);
  assert.equal(Buffer.from(result).readIntLE(3000,3),0);
  assert.equal(Buffer.from(result).readIntLE(600,3),-10561);
  const wave=new Blob([header(1001),result,new Uint8Array(1)]);
  const preview=await monitor(wave,-58);
  assert.equal(new DataView(await preview.arrayBuffer()).getUint32(24,true),48960);
  const view=new DataView(await wave.arrayBuffer());
  assert.equal(view.getUint32(4,true),wave.size-8);
  assert.equal(view.getUint16(34,true),24);
});
test("normalization accounts for edge fades without raising noise between parts",async()=>{
  const first=new Float32Array(4000).fill(.25);
  const second=new Float32Array(4000).fill(.03);
  first[0]=1;first[3999]=1;second[0]=1;
  const pages=[new Blob([first,second.slice(0,13)]),new Blob([second.slice(13)])];
  assert.equal(await peakAfterFades(pages,[4000,4000],1,3999),.25);
  const energy=new Float32Array(70);
  energy[29]=1;energy[40]=1;
  const envelope=quietPass(energy,1);
  const track=new Float32Array(70*FRAME).fill(1);
  applyQuietPass(track.subarray(0,31*FRAME+5),0,envelope);
  applyQuietPass(track.subarray(31*FRAME+5),31*FRAME+5,envelope);
  assert.equal(track[5*FRAME],0);
  assert.equal(track[29*FRAME],1);
  assert.equal(track[40*FRAME],1);
  assert.equal(track[69*FRAME],0);
  for(let i=1;i<track.length;i++)assert(Math.abs(track[i]-track[i-1])<.001);
});
test("split times are measured at 0.3x, preserve all frames and fit both upload paths",()=>{
  for(const seconds of [30,60,90,180,300,390]){
    for(const n of [1,WAV_RATE*seconds,WAV_RATE*seconds+12,48000*3*3600+1]){
      const sizes=plan(n,seconds);
      assert.equal(sizes.reduce((a,b)=>a+b),n);
      assert(sizes.every(v=>v>0&&v<=seconds*WAV_RATE&&v*3+45<(seconds<=90?MAX_UPLOAD:20e6)));
    }
  }
});
test("Studio model, XML and blank template agree on speed, order, IDs and playback gains",()=>{
  const source=new Uint8Array(readFileSync("roblox/XrAudioSystem.rbxm"));
  const base=makeModel(source,"My Show",[],[]);
  const tracks=[{name:"Bass.wav",assetId:"1234",strength:2,level:-58},{name:"Air.wav",assetId:"5678",strength:3,level:-58}];
  const built=makeModel(base,"My Show",tracks,["Player1"]);
  const p=globalThis.RbxmPatcher,m=p.parseFile(built),n=slotCount(built);
  const prop=(cls,k)=>m.chunks[p.findPropChunkIndex(m,cls,k)];
  const strings=(cls,k)=>p.readStringPropValues(prop(cls,k));
  const floats=(cls,k)=>p.readFloatPropValues(prop(cls,k),n);
  assert.equal(n,58);
  assert.deepEqual(strings("Sound","SoundId").slice(0,3),["rbxassetid://1234","rbxassetid://5678",""]);
  assert(floats("Sound","PlaybackSpeed").every(v=>Math.abs(v-3.4)<.0001));
  assert(floats("Sound","Volume").every(v=>v===10));
  assert(floats("CompressorSoundEffect","GainMakeup").every(v=>v===30));
  assert.deepEqual(floats("EqualizerSoundEffect","HighGain").slice(0,2),[-1,-3]);
  assert.match(strings("Script","Source").join("\n"),/child.SoundId ~= ""/);
  assert.match(strings("ModuleScript","Source")[0],/"Player1"/);
  assert.throws(()=>whitelistSource(['user"script']));
  assert.throws(()=>makeModel(base,"test",Array(59).fill(tracks[0]),[]));
  assert.match(showXML("A & B",tracks),/A &amp; B/);
  assert.match(showXML("A",tracks),/PlaybackSpeed">3.4/);
});
