import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LuauState } from "luau-web";
import { playerXML, parseIds, makeModel } from "../src/model.mjs";

const source=readFileSync("roblox/AudioPrepPlayer.lua","utf8").replaceAll("\r","");
const library=source.match(/-- BEGIN XR PLAYBACK\n([\s\S]+?)-- END XR PLAYBACK/)[1];
const client=library+"\n"+readFileSync("roblox/ShowClient.lua","utf8").replaceAll("\r","");

test("the standalone XML accepts asset IDs only and defaults to no autoplay",()=>{
  const ids=parseIds("rbxassetid://1234, 5678 90123");
  assert.deepEqual(ids,["1234","5678","90123"]);
  for(const input of ["0","-1","1.0","tap","1234, nope","12\")",""])assert.throws(()=>parseIds(input));
  assert.throws(()=>playerXML(source,["33\"} warn('oops')"]));
  const model=playerXML(source,ids,'Example"\n<>&');
  assert.equal(model.match(/<Item /g).length,1);
  assert.match(model,/class="LocalScript"/);
  assert.match(model,/window.Visible = true/);
  assert.doesNotMatch(model,/rbxassetid:\/\/000000|name = &quot;Example&quot;&quot;/);
  assert.deepEqual(model.match(/rbxassetid:\/\/\d+/g),ids.map(id=>"rbxassetid://"+id));
});

test("Luau compiles for the standalone player and the exported show model",async()=>{
  const base=makeModel(new Uint8Array(readFileSync("roblox/XrAudioSystem.rbxm")),"Studio",[],[],client);
  const set=makeModel(base,"Example",[{assetId:"123",name:"first"}],["Example"]);
  const p=globalThis.RbxmPatcher,m=p.parseFile(set);
  const scripts=cls=>p.readStringPropValues(m.chunks[p.findPropChunkIndex(m,cls,"Source")]);
  assert.deepEqual(scripts("LocalScript"),[client]);
  const vm=await LuauState.createAsync();
  try{
    for(const script of [source,client,...scripts("Script"),...scripts("ModuleScript")])vm.loadstring(script,"script",true);
    const simulate=vm.loadstring(library+`
      -- Spectrum with low-level broadband hiss. Extra mode should close
      -- further. A clear tone in one band should leave that band open.
      assert(bandCuts({},0) == nil)
      local bins = table.create(512, 1)
      local quiet = bandCuts(bins, 0.006)
      local extra = bandCuts(bins, 0.006, true)
      for i, band in ipairs(bands) do
        assert(quiet[i] == -band[4] and extra[i] < quiet[i])
      end
      bins[31] = 1000
      local mixed = bandCuts(bins, 0.24)
      assert(mixed[2] == 0 and mixed[5] == -13)
      bins[31] = 1
      bins[82] = 1000
      local crossover = bandCuts(bins, 0.24)
      assert(crossover[3] == 0 and crossover[4] == 0)
      return table.unpack(mixed)
    `,"spectrum",true);
    assert.deepEqual((await simulate()).map(v=>v+0),[-4,0,-8,-10,-13]);
  }finally{vm.destroy();}
});

// These minimal stand-ins only verify Lua control flow, node connections and
// parameter changes. No audio or Roblox account is required.
const mock=`
local function event()
	local callbacks = {}
	return {
		Connect = function(_, fn)
			table.insert(callbacks, fn)
			return {Disconnect = function() end}
		end,
		Fire = function(_, ...)
			for _, fn in ipairs(callbacks) do fn(...) end
		end,
	}
end
local nodes = {}
local function make(class)
	local obj = {
		ClassName = class, AbsoluteSize = {X=900,Y=800}, UIStroke = {},
		GetPropertyChangedSignal = event, WaitForChild = function() return {} end,
		Stop = function(self) self.TimePosition = 0 self.IsPlaying = false end,
		Play = function(self) self.IsPlaying = true end,
		Destroy = function(self) self.destroyed = true end,
		GetSpectrum = function(self) return self.spec end,
		IsReady = true, TimeLength = 90,
		MouseButton1Click = event(), Activated = event(), InputBegan = event(),
		Ended = event(), Destroying = event()
	}
	nodes[class] = nodes[class] or {}
	table.insert(nodes[class], obj)
	return obj
end
local Instance = {new = make}
local services = {
	Players = {LocalPlayer = make("LocalPlayer")},
	RunService = {Heartbeat=event(), RenderStepped=event()},
	UserInputService = {InputEnded=event()},
	SoundService = {},
}
local game = {GetService = function(_,name) assert(services[name],name) return services[name] end}
local function value(...) return {...} end
local task = {delay=function() end}
local Color3 = {fromRGB=value, new=value}
local UDim2, UDim = {new=value,fromOffset=value}, {new=value}
local Vector2, NumberRange = {new=value}, {new=value}
local script = make("LocalScript")
local Enum = setmetatable({}, {__index=function() return setmetatable({},{__index=function(_,k)return k end}) end})
`;
test("mocked player uses one limited path, switches filters, seeks, advances and cleans up",async()=>{
  const model=playerXML(source,["123","456"],"Test",4,true);
  const script=model.match(/<ProtectedString name="Source">([\s\S]*?)<\/ProtectedString>/)[1]
    .replaceAll("&lt;","<").replaceAll("&gt;",">").replaceAll("&apos;","'").replaceAll("&quot;",'"').replaceAll("&amp;","&");
  const vm=await LuauState.createAsync();
  try{
    await vm.loadstring(mock+script+`
      local audio = nodes.AudioPlayer[1]
      assert(#nodes.AudioDeviceOutput == 1 and #nodes.AudioPlayer == 1)
      assert(not nodes.Sound and not audio.IsPlaying)
      assert(nodes.AudioLimiter[1].MaxLevel == -2 and #nodes.AudioGate == 1)
      local input = {}
      for _,wire in ipairs(nodes.Wire) do input[wire.TargetInstance] = wire.SourceInstance end
      local node = nodes.AudioDeviceOutput[1]
      local classes = {}
      while node do classes[node.ClassName]=true node=input[node] end
      assert(classes.AudioGate and classes.AudioLimiter and classes.AudioFilter and classes.AudioPlayer)
      assert(not classes.AudioAnalyzer and input[nodes.AudioAnalyzer[1]])
      playBtn.MouseButton1Click:Fire()
      assert(audio.IsPlaying and audio.PlaybackSpeed == 3.4 and audio.Asset == "rbxassetid://123")
      assert(nodes.AudioFilter[1].Gain == -9)
      cleanupButton.Activated:Fire()
      assert(nodes.AudioFilter[1].Gain == -6)
      local analyzer = nodes.AudioAnalyzer[1]
      analyzer.spec = table.create(512,1)
      analyzer.RmsLevel = 0.006
      for i=1,30 do services.RunService.Heartbeat:Fire(.05) end
      assert(nodes.AudioFilter[6].Gain < -12)
      analyzer.spec[210] = 1000
      analyzer.RmsLevel = 0.2
      services.RunService.Heartbeat:Fire(.05)
      assert(nodes.AudioFilter[6].Gain > -1)
      audio.TimePosition = 10
      playBtn.MouseButton1Click:Fire()
      assert(not audio.IsPlaying)
      playBtn.MouseButton1Click:Fire()
      assert(audio.IsPlaying and audio.TimePosition == 10)
      audio.Ended:Fire()
      assert(audio.Asset == "rbxassetid://456" and audio.TimePosition == 0)
      audio.Ended:Fire()
      assert(audio.Asset == "rbxassetid://123" and #nodes.AudioPlayer == 1)
      script.Destroying:Fire()
      assert(not audio.IsPlaying and nodes.Folder[1].destroyed)
    `,"player",true)();
  }finally{vm.destroy();}
});
