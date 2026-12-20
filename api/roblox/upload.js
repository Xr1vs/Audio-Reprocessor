const {allow,current}=require("../../lib/robloxSession");
const {create,poll}=require("../../lib/robloxUpload");

module.exports=async(req,res)=>{
  if(!allow(req,res,"POST"))return;
  try{
    const session=await current(req,res);
    if(!session)return res.status(401).json({error:"Link your Roblox account first."});
    if(req.headers["x-creator-id"]!==session.userId)
      return res.status(409).json({error:"The linked account changed. Check the account before uploading."});
    const operation=req.headers["x-operation"];
    if(operation)return res.status(200).json(await poll(session,operation));
    if(Number(req.headers["content-length"])>4250000)
      return res.status(413).json({error:"Use 1:30 parts for direct uploads."});
    const type=req.headers["content-type"]||"";
    if(!type.startsWith("multipart/form-data"))return res.status(400).json({error:"Missing audio file."});
    const incoming=new Request("http://localhost/upload",{method:"POST",headers:{"content-type":type},
      body:Buffer.isBuffer(req.body)?req.body:req,duplex:"half"});
    const form=await incoming.formData();
    res.status(200).json(await create(session,form.get("audio"),form.get("displayName")));
  }catch(e){
    res.status(e.status||502).json({error:e.status?e.message:"Couldn’t confirm the upload. Check Creator Dashboard before retrying."});
  }
};
module.exports.config={api:{bodyParser:false}};
