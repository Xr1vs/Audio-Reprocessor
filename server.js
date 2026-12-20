const express=require("express");
const path=require("node:path");
const app=express();
app.disable("x-powered-by");
app.use(express.static(path.join(__dirname,"dist")));
app.use(express.json({limit:"32kb"}));
for(const route of ["oauth-login","oauth-status","oauth-callback","oauth-logout","upload","grant-permission"]){
  const handler=require("./api/roblox/"+route);
  app.all("/api/roblox/"+route,(req,res,next)=>Promise.resolve(handler(req,res)).catch(next));
}
app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  res.status(err.status||500).json({error:"Request failed. Try again."});
});
if(require.main===module)app.listen(process.env.PORT||3000,()=>console.log("XrAudio is ready."));
module.exports=app;
