const {allow,disconnect}=require("../../lib/robloxSession");
module.exports=async(req,res)=>{
  if(!allow(req,res,"POST"))return;
  const revoked=await disconnect(req,res);
  res.status(200).json({ok:true,revoked});
};
