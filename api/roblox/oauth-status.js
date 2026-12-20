const oauth=require("../../lib/robloxOAuth");
const {allow,current}=require("../../lib/robloxSession");
module.exports=async(req,res)=>{
  if(!allow(req,res,"GET"))return;
  try{
    const session=await current(req,res);
    const origin=oauth.configured()?oauth.appOrigin(req):null;
    res.status(200).json({
      configured:oauth.configured(),origin,
      connected:!!session,userId:session?.userId||null,displayName:session?.displayName||null,
      avatarUrl:session?.avatarUrl||null,
      canUpload:!!session&&(!session.scopes||session.scopes.split(" ").includes("asset:write"))
    });
  }catch{
    res.status(503).json({error:"Couldn’t check Roblox right now. Your session was kept. Try again shortly."});
  }
};
