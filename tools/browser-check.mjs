// Run after npm run build. Use synthetic audio and mock only Roblox.
import {chromium} from "playwright-core";
import {readFile} from "node:fs/promises";
import {once} from "node:events";
import assert from "node:assert/strict";
import app from "../server.js";

const server=app.listen(0,"127.0.0.1");
await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||"chrome",headless:true});
try {
  const ctx=await browser.newContext();
  let linked=false;
  await ctx.route("**/api/roblox/oauth-status",r=>r.fulfill({json:{
    origin,configured:true,connected:linked,canUpload:linked,displayName:"Example",userId:"456"
  }}));
  await ctx.route("**/api/roblox/oauth-login",route=>{
    linked=true;
    return route.fulfill({status:303,headers:{location:origin+"/?connected=1"}});
  });
  let posts=0;
  await ctx.route("**/api/roblox/upload",route=>{
    const poll=route.request().headers()["x-operation"];
    if(!poll)posts++;
    return route.fulfill({json:poll?{assetId:"1234"}:{operation:"operations/example"}});
  });
  const page=await ctx.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(origin,{waitUntil:"networkidle"});
  assert.equal(await page.inputValue("#strength"),"4");
  assert.equal(await page.locator("#level").count(),0);
  await page.click("#sample");
  await page.waitForSelector(".waveform:visible");
  await page.click("#process");
  await page.waitForSelector("#results .item");
  assert.match(await page.innerText("#results"),/-58.0 dBFS/);
  await page.click("#account");
  await page.waitForFunction(()=>document.querySelector("#username").textContent==="@Example");
  assert.equal(await page.locator("#results .item").count(),1);
  await page.click("#next");
  await page.click("#uploadAll");
  await page.waitForSelector("#ids:visible");
  assert.match(await page.innerText("#ids"),/1234/);
  assert.equal(posts,1);
  await page.click("#useIds");
  assert.equal(await page.inputValue("#playerIds"),"1234");
  await page.fill("#playerIds","rbxassetid://1234, 4567");
  const [download]=await Promise.all([page.waitForEvent("download"),page.click("#downloadPlayer")]);
  assert.equal(download.suggestedFilename(),"XrAudio-Player.rbxmx");
  const xml=await readFile(await download.path(),"utf8");
  const script=await page.evaluate(xml=>new DOMParser().parseFromString(xml,"application/xml")
    .querySelector('Item[class="LocalScript"] ProtectedString[name="Source"]').textContent,xml);
  assert(script.includes("rbxassetid://1234")&&script.includes("rbxassetid://4567"));
  assert(script.includes("AudioAnalyzer")&&script.includes("window.Visible = true"));
  assert(!script.includes("rbxassetid://00000"));
  await page.fill("#playerIds","invalid");
  await page.click("#downloadPlayer");
  assert.match(await page.innerText("#playerStatus"),/numeric/);
  await page.click('nav a[href="#history"]');
  await page.waitForSelector(".record");
  assert.match(await page.innerText("#activity"),/Afterglow/);
  await page.setViewportSize({width:360,height:780});
  for(const key of ["assets","processor","history"]){
    await page.click('nav a[href="#'+key+'"]');
    await page.waitForSelector("#"+key+":visible");
    assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),"Mobile overflow on "+key);
  }

  // The residual after removing the best-fit 440 Hz sine measures noise
  // while audio is active. All levels are relative to the recovered signal.
  const results=await page.evaluate(async ()=>{
    const n=48000*6+127, samples=new Int16Array(n);
    let seed=89;
    for(let i=0;i<n;i++){
      seed=Math.imul(1664525,seed)+1013904223>>>0;
      samples[i]=(i>48000&&i<192000?Math.sin(2*Math.PI*440*i/48000)*.6:0)*32767+600*(seed/4294967296-.5);
    }
    samples[4800]=30000;
    const raw=new ArrayBuffer(44), h=new DataView(raw);
    const tag=(i,s)=>[...s].forEach((c,j)=>h.setUint8(i+j,c.charCodeAt(0)));
    tag(0,"RIFF");h.setUint32(4,36+n*2,true);tag(8,"WAVEfmt ");h.setUint32(16,16,true);
    h.setUint16(20,1,true);h.setUint16(22,1,true);h.setUint32(24,48000,true);
    h.setUint32(28,96000,true);h.setUint16(32,2,true);h.setUint16(34,16,true);
    tag(36,"data");h.setUint32(40,n*2,true);
    const file=new File([raw,samples],"test.wav");
    const rows=[];
    for(let strength=0;strength<5;strength++){
      const worker=new Worker("/worker.js",{type:"module"});
      const data=await new Promise((resolve,reject)=>{
        worker.onerror=e=>reject(Error(e.message));
        worker.onmessage=({data})=>{
          if(data.type==="error")reject(Error(data.message));
          if(data.type==="part")resolve(data);
        };
        worker.postMessage({file,strength,seconds:90,level:-30});
      }).finally(()=>worker.terminate());
      const v=new DataView(await data.blob.arrayBuffer());
      const read=i=>v.getInt32(43+3*i,true)>>8;
      let index=0;
      for(let i=1;i<18000;i++)if(Math.abs(read(i))>Math.abs(read(index)))index=i;
      let s=0,c=0,power=0;
      for(let i=60000;i<180000;i++){
        const w=2*Math.PI*440*i/48000;
        s+=read(i)*Math.sin(w);c+=read(i)*Math.cos(w);power+=read(i)**2;
      }
      const tone=2*(s*s+c*c)/120000**2;
      let gapPeak=0;
      for(let i=240000;i<264000;i++)gapPeak=Math.max(gapPeak,Math.abs(read(i)));
      rows.push({strength,gapPeak,peak:data.peak,missing:n-v.getUint32(40,true)/3,
        delay:index-4800,snr:10*Math.log10(tone/(power/120000-tone))});
    }
    return rows;
  });
  console.table(results);
  for(const row of results){
    assert.equal(row.missing,0);
    assert(Math.abs(row.delay)<=2);
    assert(Math.abs(row.peak+58)<.01);
  }
  assert(results[2].snr-results[0].snr>9);
  assert(results[3].snr-results[0].snr>12);
  assert(results[4].snr-results[0].snr>12);
  assert.equal(results[4].gapPeak,0);
  assert.deepEqual(errors,[]);
  console.log("Browser smoke tests passed.");
} finally{
  await browser.close(); server.close();
}
