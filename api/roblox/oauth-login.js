const oauth=require("../../lib/robloxOAuth");
const {setCookie}=require("../../lib/cookies");
const {allow}=require("../../lib/robloxSession");

module.exports=async(req,res)=>{
  if(!allow(req,res,"GET"))return;
  res.setHeader("Referrer-Policy","no-referrer");
  try{
    const redirectUri=oauth.redirectUri(req);
    if(req.query?.debug==="1")return res.status(200).json({redirectUri,configured:oauth.configured()});
    if(!oauth.configured())throw Error();
    if(new URL(redirectUri).host!==req.headers.host){
      res.writeHead(302,{Location:oauth.appOrigin(req)+"/api/roblox/oauth-login"});return res.end();
    }
    const state=oauth.nonce(), verifier=oauth.nonce();
    const url=oauth.authorize(req,state,verifier);
    setCookie(res,"xr_login_"+state,verifier,{maxAgeSeconds:600});
    res.writeHead(302,{Location:url});res.end();
  }catch{
    res.writeHead(303,{Location:"/?rbx_error=config"});res.end();
  }
};
