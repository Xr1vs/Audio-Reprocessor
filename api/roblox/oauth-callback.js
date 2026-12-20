const oauth=require("../../lib/robloxOAuth");
const {parseCookies,clearCookie}=require("../../lib/cookies");
const {allow,connect}=require("../../lib/robloxSession");

module.exports=async(req,res)=>{
  if(!allow(req,res,"GET"))return;
  res.setHeader("Referrer-Policy","no-referrer");
  const finish=error=>{
    const location=error?"/?rbx_error="+error:"/?connected=1";
    res.writeHead(303,{Location:location});res.end();
  };
  const {state,code,error}=req.query||{};
  if(typeof state!=="string"||!/^[\w-]{43}$/.test(state))return finish("expired");
  const name="xr_login_"+state;
  const verifier=parseCookies(req)[name];
  clearCookie(res,name);
  if(!verifier||new URL(oauth.redirectUri(req)).host!==req.headers.host)return finish("expired");
  if(error)return finish(error==="access_denied"?"denied":"config");
  if(!code||typeof code!=="string")return finish("expired");
  try{
    const profile=await oauth.exchange(req,code,verifier);
    await connect(req,res,profile);
    finish();
  }catch(e){
    finish(({invalid_grant:"expired",invalid_client:"config",profile:"profile"})[e.code]||"unavailable");
  }
};
