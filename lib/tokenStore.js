// Use a POST body. Never put an OAuth token or profile in a Redis URL.
const ttl = 60*60*24*30;
const hasRedis = () => Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
async function redis(...command){
  const endpoint = new URL(process.env.UPSTASH_REDIS_REST_URL.trim());
  if(endpoint.protocol!=="https:") throw Error("Invalid Redis configuration");
  const res = await fetch(endpoint,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(4500),
    headers:{Authorization:"Bearer "+process.env.UPSTASH_REDIS_REST_TOKEN.trim(),"Content-Type":"application/json"},
    body:JSON.stringify(command)
  });
  if(!res.ok) throw Error("Session service unavailable");
  const {result,error}=await res.json();
  if(error) throw Error("Session storage error");
  return result;
}
const key = id => "xr_oauth:"+id;
module.exports={
  ttl,hasRedis,
  read:async id=>JSON.parse(await redis("GET",key(id))),
  write:async (id,session)=>{
    if(await redis("SET",key(id),JSON.stringify(session),"EX",ttl)!=="OK") throw Error("Session not saved");
  },
  drop:id=>redis("DEL",key(id)),
  lock:id=>redis("SET",key(id)+":refresh","1","EX",20,"NX"),
  unlock:id=>redis("DEL",key(id)+":refresh")
};
