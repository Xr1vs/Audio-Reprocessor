const base="https://apis.roblox.com/assets/v1/";
const fail=(message,status=502)=>Object.assign(Error(message),{status});
const validOp=path=>typeof path==="string" && /^operations\/[\w-]{1,200}$/.test(path);

async function request(path,session,body){
  const res=await fetch(base+path,{method:body?"POST":"GET",body,
    headers:{Authorization:"Bearer "+session.accessToken},signal:AbortSignal.timeout(24000)});
  const json=await res.json().catch(()=>({}));
  if(res.status===401)throw fail("Reconnect your Roblox account to continue.",401);
  if(res.status===403)throw fail("Allow asset uploads for your own creator account when linking Roblox.",403);
  if(res.status===429)throw fail("Roblox is limiting uploads. Wait before trying again.",429);
  if(!res.ok)throw fail(json.message||"Roblox rejected the upload. Check the audio and account limits.",res.status);
  if(json.error)throw fail(json.error.message||"Roblox could not process the upload.",422);
  if(json.response?.assetId)return {assetId:String(json.response.assetId)};
  if(json.done)throw fail("Roblox finished without returning an asset ID.");
  const operation=json.path || (!body&&path);
  if(!validOp(operation))throw fail("No Roblox operation was returned. Check Creator Dashboard before retrying.");
  return {operation};
}
async function create(session,file,name){
  // Accept the console's own mono, 24-bit WAV format only.
  if(!file?.size||file.size<47)throw fail("Choose a processed audio file.",400);
  if(file.size>4200000)throw fail("Use parts of 1:30 or shorter for direct uploads.",413);
  const h=Buffer.from(await file.slice(0,44).arrayBuffer());
  const bytes=h.readUInt32LE(40);
  if(h.toString("ascii",0,4)!=="RIFF"||h.toString("ascii",8,16)!=="WAVEfmt "||
    h.readUInt16LE(20)!==1||h.readUInt16LE(22)!==1||h.readUInt32LE(24)!==14400||
    h.readUInt16LE(34)!==24||h.toString("ascii",36,40)!=="data"||
    bytes%3||bytes+44+(bytes%2)!==file.size)throw fail("Invalid WAV. Process the audio again.",400);
  const body=new FormData();
  body.append("request",JSON.stringify({assetType:"Audio",displayName:String(name||"Audio").slice(0,50),
    description:"Prepared with XrAudio",creationContext:{creator:{userId:session.userId}}}));
  body.append("fileContent",new Blob([file],{type:"audio/wav"}),"audio.wav");
  return request("assets",session,body);
}
async function poll(session,path){
  if(!validOp(path))throw fail("Invalid operation.",400);
  return request(path,session);
}
module.exports={create,poll};
