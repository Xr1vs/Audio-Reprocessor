const {allow,current}=require("../../lib/robloxSession");
const {resolveUserIdsByUsername,grantAudioUsePermission}=require("../../lib/robloxPermissions");

module.exports=async(req,res)=>{
  if(!allow(req,res,"POST"))return;
  try{
    const session=await current(req,res);
    if(!session)return res.status(401).json({error:"Link your Roblox account first."});
    const {username,assetIds}=req.body||{};
    if(typeof username!=="string"||!/^[a-zA-Z0-9_]{3,20}$/.test(username)||
      !Array.isArray(assetIds)||!assetIds.length||assetIds.length>50||assetIds.some(id=>!/^[1-9]\d{0,18}$/.test(id)))
      return res.status(400).json({error:"Check the username and asset IDs."});
    const match=(await resolveUserIdsByUsername([username]))[username];
    if(!match)return res.status(404).json({error:"Username not found. Check the spelling."});
    // A server key, when present, is only available to its linked owner.
    const owner=process.env.ROBLOX_API_KEY && process.env.ROBLOX_CREATOR_ID===session.userId;
    const result=await grantAudioUsePermission({assetIds,subjectUserId:match.userId,
      ...(owner?{apiKey:process.env.ROBLOX_API_KEY}:{accessToken:session.accessToken})});
    if(result.errors.length||result.grantedAssetIds.length!==assetIds.length)
      return res.status(409).json({error:"Roblox didn’t confirm all grants. Check the asset permissions in Creator Dashboard."});
    res.status(200).json({count:result.grantedAssetIds.length,username:match.name});
  }catch{
    res.status(502).json({error:"Roblox couldn’t confirm sharing. Open the audio in Creator Dashboard and check Permissions."});
  }
};
