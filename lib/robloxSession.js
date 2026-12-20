const { hkdfSync } = require("node:crypto");
const oauth = require("./robloxOAuth");
const db = require("./tokenStore");
const { parseCookies, setCookie, clearCookie } = require("./cookies");

const SID="xr_session", SEALED="xr_link";
const sessionId=req=>{
  const value=parseCookies(req)[SID];
  return /^[\w-]{32,43}$/.test(value) ? value : null;
};
async function fallback(req,res){
  const { getIronSession } = await import("iron-session");
  const password=Buffer.from(hkdfSync("sha256",process.env.ROBLOX_CLIENT_SECRET.trim(),"xr-audio","browser-session-v1",32)).toString("base64");
  return getIronSession(req,res,{password,cookieName:SEALED,ttl:db.ttl,chunk:true,
    cookieOptions:{secure:Boolean(process.env.VERCEL||process.env.NODE_ENV==="production"),httpOnly:true,sameSite:"lax",path:"/"}});
}

async function connect(req,res,profile){
  const old=sessionId(req);
  const id=oauth.nonce();
  let saved=false;
  if(db.hasRedis()){
    try {await db.write(id,profile);saved=true;}
    catch {console.warn("Session store unavailable. Using a sealed session.");}
  }
  if(saved){
    (await fallback(req,res)).destroy();
    setCookie(res,SID,id,{maxAgeSeconds:db.ttl});
  }else{
    const cookie=await fallback(req,res);
    cookie.profile=profile;
    await cookie.save();
    clearCookie(res,SID);
  }
  if(old&&db.hasRedis())await db.drop(old).catch(()=>{});
}

async function disconnect(req,res){
  const id=sessionId(req);
  const cookie=oauth.configured()?await fallback(req,res):null;
  const profile=id&&db.hasRedis()?await db.read(id).catch(()=>null):cookie?.profile;
  clearCookie(res,SID);
  cookie?.destroy();
  const results=await Promise.allSettled([
    id&&db.hasRedis()?db.drop(id):null,
    profile?.refreshToken?oauth.revoke(profile.refreshToken):null
  ]);
  return results.every(r=>r.status==="fulfilled") && (!id||!!profile);
}

const fresh = s => s && s.expiresAt > Date.now()+60000;
async function current(req,res){
  if(!oauth.configured())return null;
  const id=db.hasRedis()?sessionId(req):null;
  const cookie=id?null:await fallback(req,res);
  let session=id?await db.read(id):cookie.profile;
  if(!session||fresh(session))return session||null;
  if(!session.refreshToken)return null;
  // Roblox refresh tokens rotate. Only one serverless invocation should
  // refresh a given linked account at a time.
  if(id){
    if(!await db.lock(id)){
      for(let n=0;n<6;n++){
        await new Promise(resolve=>setTimeout(resolve,450*(n+1)));
        session=await db.read(id);
        if(!session||fresh(session))return session;
      }
      throw Error("Session refresh in progress");
    }
  }
  try{
    if(id){
      session=await db.read(id);
      if(!session||fresh(session))return session;
    }
    const tokens=await oauth.refresh(session.refreshToken);
    session.accessToken=tokens.access_token;
    session.refreshToken=tokens.refresh_token||session.refreshToken;
    session.expiresAt=Date.now()+tokens.expires_in*1000;
    if(id){
      if(!await db.read(id))return null;
      await db.write(id,session);
      setCookie(res,SID,id,{maxAgeSeconds:db.ttl});
    }else{
      cookie.profile=session;
      await cookie.save();
    }
    return session;
  }catch(error){
    if(error.code!=="invalid_grant")throw error;
    if(id){await db.drop(id);clearCookie(res,SID);}
    else cookie.destroy();
    return null;
  }finally{if(id)await db.unlock(id).catch(()=>{});}
}

function allow(req,res,method){
  res.setHeader("Cache-Control","private, no-store");
  if(req.method!==method){
    res.setHeader("Allow",method);
    res.status(405).json({error:"Method not allowed."});return false;
  }
  if(method==="POST"&&(req.headers["sec-fetch-site"]==="cross-site"||
    (req.headers.origin&&req.headers.origin.split("://")[1]!==req.headers.host))){
    res.status(403).json({error:"Open the app directly to continue."});return false;
  }
  return true;
}
module.exports={allow,connect,current,disconnect};
