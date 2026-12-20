import "../rbxm-patcher.js";
import { SPEED } from "./audio.mjs";

const patch = globalThis.RbxmPatcher;
export const usernameOK = name => /^[a-zA-Z0-9_]{3,20}$/.test(name);
export const idOK = id => /^[1-9]\d{0,18}$/.test(id);

export function whitelistSource(names) {
  if (!names.every(usernameOK)) throw Error("Check the usernames in the show controls.");
  return "return {\n" + names.map(name => `\t"${name}",\n`).join("") + "}\n";
}

export function xml(text) {
  return String(text).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
}

export function playback(track = {}) {
  const gain = Math.min(60, -(track.level ?? -58) - 2);
  const eq = Math.max(0, gain - 50);
  const shelf = [0, 1.5, 3, 5][track.strength ?? 2] ?? 0;
  return {speed:SPEED, volume:10, makeup:gain - eq - 20, eq, high:eq-shelf};
}

function trackLabel(track, i) {
  return String(i+1).padStart(3,"0") + "_" + (track.name.replace(/\.[^.]+$/,"").replace(/[^\w -]/g,"").slice(0,45)||"Audio");
}

export function showXML(name,tracks) {
  return `<roblox version="4"><Item class="Folder"><Properties><string name="Name">${xml(name)}</string></Properties>${
    tracks.map((t,i)=>{
      if(!idOK(t.assetId)) throw Error("Check each asset ID.");
      const p=playback(t);
      return `<Item class="Sound"><Properties>
        <string name="Name">${xml(trackLabel(t,i))}</string>
        <Content name="SoundId"><url>rbxassetid://${t.assetId}</url></Content>
        <float name="PlaybackSpeed">${p.speed}</float><float name="Volume">${p.volume}</float>
        </Properties><Item class="CompressorSoundEffect"><Properties>
          <float name="GainMakeup">${p.makeup}</float><float name="Ratio">1</float>
        </Properties></Item><Item class="EqualizerSoundEffect"><Properties>
          <float name="HighGain">${p.high}</float><float name="LowGain">${p.eq}</float><float name="MidGain">${p.eq}</float>
        </Properties></Item></Item>`;
    }).join("\n")
  }</Item></roblox>`;
}

export function slotCount(bytes) {
  return patch.findAllInstances(patch.parseFile(bytes),"Sound").length;
}

function updateScript(name, text) {
  if(name==="Commands") return text
    .replace('local parts = txt:split(" ")\n\tlocal showName = parts[2]', 'local showName = txt:match("^%S+%s+(.+)$")')
    .replace("return table.find(whitelisted, plr.Name) ~= nil",`for _, name in ipairs(whitelisted) do
        if name:lower() == plr.Name:lower() then return true end
    end
    return false`);
  if(name!=="Server") return text;
  return text.replace('if child:IsA("Sound") then','if child:IsA("Sound") and child.SoundId ~= "" then')
    .replace('return (a:GetAttribute("Tracknumber") or 0) < (b:GetAttribute("Tracknumber") or 0)', 'return a.Name < b.Name')
    .replaceAll("local seekTo = elapsed - offset", "local seekTo = (elapsed - offset) * speed")
    .replace("task.cancel(conn)", 'if coroutine.status(conn) == "suspended" then task.cancel(conn) end')
    .replace(/\t\telse\n\t\t\tlocal delay = offset - elapsed\n\t\t\ttask\.delay\(delay, function\(\)[\s\S]+?\n\t\t\tend\)/, "\t\t\treturn")
    .replace('local tracks = getSortedTracks(show)\n\tprint', 'local tracks = getSortedTracks(show)\n\tif #tracks == 0 then return tracks end\n\tprint');
}

export function makeModel(bytes, name, tracks, admins) {
  if(!name.trim() || !tracks.every(t=>idOK(t.assetId))) throw Error("Enter a show name and a valid ID for every track.");
  const model=patch.parseFile(bytes), overrides=new Map();
  function prop(cls,key) {
    const idx=patch.findPropChunkIndex(model,cls,key);
    if(idx===null) throw Error(`Missing template property ${cls}.${key}`);
    return [idx,model.chunks[idx]];
  }
  const instances=cls=>patch.findAllInstances(model,cls);
  function strings(cls,key,replace) {
    const [idx,ch]=prop(cls,key);
    const values=patch.readStringPropValues(ch).map(replace);
    overrides.set(idx,patch.writeStringPropAll(ch,values));
  }
  const count=instances("Sound").length;
  if(tracks.length>count) throw Error(`This template holds ${count} tracks. Use the show folder for longer sets.`);
  strings("Folder","Name",v=>["XrAudio","Shows"].includes(v)?v:name);
  strings("Sound","Name",(_,i)=>tracks[i]?trackLabel(tracks[i],i):"_unused_"+(i+1));
  strings("Sound","SoundId",(_,i)=>tracks[i]?"rbxassetid://"+tracks[i].assetId:"");
  strings("ModuleScript","Source",()=>whitelistSource(admins));
  const scripts=instances("Script");
  strings("Script","Source",(v,i)=>updateScript(scripts[i].name,v));

  const gains = Array.from({length:count},(_,i)=>playback(tracks[i]));
  function floats(cls,fields) {
    if(instances(cls).length!==count) throw Error("Unexpected number of effects in the template.");
    for(const [key,field] of Object.entries(fields)){
      const [idx,ch]=prop(cls,key);
      overrides.set(idx,patch.writeFloatPropAll(ch,gains.map(p=>typeof field==="string"?p[field]:field)));
    }
  }
  floats("Sound",{PlaybackSpeed:"speed",Volume:"volume"});
  floats("CompressorSoundEffect",{GainMakeup:"makeup", Ratio:1, Attack:0.01});
  floats("EqualizerSoundEffect",{LowGain:"eq",MidGain:"eq",HighGain:"high"});
  const output=patch.rebuildFile(model,overrides);
  if(slotCount(output)!==count) throw Error("The rebuilt model did not pass validation.");
  return output;
}
