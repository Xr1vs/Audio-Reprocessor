-- XrAudio player for -58 dBFS, 0.3x exports only.
-- Place this LocalScript in StarterPlayer > StarterPlayerScripts.
-- Replace the example TRACKS entries below with uploaded audio IDs in order.
-- This player does not require an API key or call any external services.

local Players            = game:GetService("Players")
local RunService          = game:GetService("RunService")

local player = Players.LocalPlayer

-- ============================================================
-- CONFIG — fill this in with your own uploaded asset ids
-- ============================================================

local EXTRA_CLEANUP = false

local TRACKS = {
	{
		name = "Track One",
		artist = "Your Name",
		-- list every chunk in playback order, e.g. _part1, _part2, ...
		chunks = {
			"rbxassetid://0000000001",
			"rbxassetid://0000000002",
		},
	},
	{
		name = "Track Two (Concert Set)",
		artist = "Your Name — Live",
		chunks = {
			"rbxassetid://0000000003",
			"rbxassetid://0000000004",
			"rbxassetid://0000000005",
		},
	},
}

-- ============================================================
-- BEGIN XR PLAYBACK
local PLAYBACK_SPEED = 3.4
-- XrAudio client playback for -58 dBFS exports ONLY.
-- This file is inlined into both downloads. Nothing is fetched at runtime.
local function connect(source, target)
	local wire = Instance.new("Wire")
	wire.SourceInstance = source
	wire.TargetInstance = target
	wire.Parent = target
end

-- Ignore the overall level of the spectrum (it depends on FFT window size).
-- Convert band/total power ratios to estimated energy per bin relative to
-- a broadband noise floor. Only cut bands with little musical content.
local bands = {
	-- low edge, high edge, center, max attenuation in dB
	{  420,   960,  650,  4 },
	{  960,  2000, 1400,  6 },
	{ 2000,  4050, 2850,  8 },
	{ 4050,  7800, 5600, 10 },
	{ 6800, 14400, 8800, 13 },
}
local function bandCuts(spectrum, rms, extra)
	local n = #spectrum
	if n < 32 then return nil end
	local energy = 0
	for _, bin in ipairs(spectrum) do energy += bin * bin end
	local floorPower = 10 ^ ((if extra then -36 else -43) / 10)
	local cuts = {}
	for i, band in ipairs(bands) do
		-- Overlap the analysis windows so a note near a crossover
		-- opens both neighboring filters instead of being attenuated.
		local first = 1 + math.floor(band[1] * 0.83 * (n - 1) / 24000)
		local last = 1 + math.floor(band[2] * 1.2 * (n - 1) / 24000)
		local power = 0
		for k = first, last do power += spectrum[k] * spectrum[k] end
		local density = power * n / ((last - first + 1) * math.max(energy, 1e-18))
		local ratio = density * rms * rms / floorPower
		-- Near full reduction at the floor. Open fully with a clear signal.
		local mix = math.clamp(math.log10(math.max(1, ratio)) / 1.25, 0, 1)
		cuts[i] = -(band[4] + (if extra then 3 else 0)) * (1 - mix * mix * (3 - 2 * mix))
	end
	return cuts
end

local function createPlayback(parent)
	local rack = Instance.new("Folder")
	rack.Name = "XrAudioPlayback"
	rack.Parent = parent
	local function node(class, properties, source)
		local obj = Instance.new(class)
		for key, value in pairs(properties) do obj[key] = value end
		obj.Parent = rack
		if source then connect(source, obj) end
		return obj
	end

	-- A single output path. No legacy EQ or compressor is in the signal
	-- path. Gain adds up to 56 dB, leaving 2 dB of nominal peak headroom.
	local player = node("AudioPlayer", { PlaybackSpeed = PLAYBACK_SPEED, Volume = 10 })
	local gain = node("AudioFader", {Volume = 10}, player)
	gain = node("AudioFader", {Volume = 10 ^ (16 / 20)}, gain)
	local analyzer = node("AudioAnalyzer", {SpectrumEnabled = true}, gain)
	local shelf = node("AudioFilter", {
		FilterType = Enum.AudioFilterType.HighShelf, Frequency = 4000, Gain = -6,
	}, gain)
	local previous = shelf
	local filters = {}
	for i, band in ipairs(bands) do
		local filter = node("AudioFilter", {
			FilterType = if i == #bands then Enum.AudioFilterType.HighShelf else Enum.AudioFilterType.Peak,
			Frequency = band[3], Q = 1.7, Gain = 0,
		}, previous)
		filters[i] = filter
		previous = filter
	end
	local cutoff = node("AudioFilter", {
		FilterType = Enum.AudioFilterType.Lowpass24dB, Frequency = 13700, Q = 0.707,
	}, previous)
	local gate = node("AudioGate", {
		Threshold = NumberRange.new(-48, -42), Attack = 0.002, Release = 0.14,
	}, cutoff)
	local limiter = node("AudioLimiter", {MaxLevel = -2, Release = 0.14}, gate)
	local master = node("AudioFader", {Volume = 1}, limiter)
	node("AudioDeviceOutput", {}, master)

	-- Smooth the cuts, releasing them faster when music returns. The final
	-- volume slider is after detection so turning down never closes the gate.
	local extra = false
	local trebleCut = 6
	local elapsed = 0
	local update = game:GetService("RunService").Heartbeat:Connect(function(dt)
		if not player.IsPlaying then return end
		elapsed += dt
		if elapsed < 0.04 then return end
		local delta = elapsed
		elapsed = 0
		local cuts = bandCuts(analyzer:GetSpectrum(), analyzer.RmsLevel, extra)
		if not cuts then return end
		for i, filter in ipairs(filters) do
			local target = cuts[i]
			local time = if target > filter.Gain then 0.018 else 0.16
			local nextGain = filter.Gain + (target - filter.Gain) * (1 - math.exp(-delta / time))
			if math.abs(nextGain - filter.Gain) > 0.02 then filter.Gain = nextGain end
		end
	end)
	local engine = { player = player, master = master }
	function engine:setExtra(enabled)
		extra = enabled
		gate.Threshold = if extra then NumberRange.new(-42, -36) else NumberRange.new(-48, -42)
		cutoff.Frequency = if extra then 10800 else 13700
		shelf.Gain = -trebleCut - (if extra then 3 else 0)
	end
	function engine:start(asset, offset, treble)
		player:Stop()
		for _, filter in ipairs(filters) do filter.Gain = 0 end
		trebleCut = math.clamp(treble or 6, 0, 12)
		self:setExtra(extra)
		if player.Asset ~= asset then player.Asset = asset end
		player.TimePosition = math.max(offset or 0, 0)
		player:Play()
	end
	function engine:destroy()
		update:Disconnect()
		player:Stop()
		rack:Destroy()
	end
	return engine
end
-- END XR PLAYBACK

-- THEME
-- ============================================================

local THEME = {
	bg        = Color3.fromRGB(15, 17, 21),
	panel     = Color3.fromRGB(24, 27, 33),
	panelHi   = Color3.fromRGB(26, 46, 44),
	hairline  = Color3.fromRGB(52, 57, 65),
	text      = Color3.fromRGB(245, 247, 250),
	textDim   = Color3.fromRGB(159, 168, 182),
	accent    = Color3.fromRGB(89, 237, 190),
}

local function corner(inst, r)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, r or 8)
	c.Parent = inst
	return c
end

local function stroke(inst, color, thickness)
	local s = Instance.new("UIStroke")
	s.Color = color or THEME.hairline
	s.Thickness = thickness or 1
	s.Parent = inst
	return s
end

-- ============================================================
-- UI BUILD
-- ============================================================

local gui = Instance.new("ScreenGui")
gui.Name = "XrAudioPlayer"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = true
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = player:WaitForChild("PlayerGui")

-- Floating launcher button
local launcher = Instance.new("TextButton")
launcher.Name = "Launcher"
launcher.Size = UDim2.fromOffset(52, 52)
launcher.Position = UDim2.new(1, -70, 1, -70)
launcher.AnchorPoint = Vector2.new(0, 0)
launcher.BackgroundColor3 = THEME.panel
launcher.Text = "▶"
launcher.Font = Enum.Font.GothamBold
launcher.TextSize = 20
launcher.TextColor3 = THEME.accent
launcher.Parent = gui
corner(launcher, 26)
stroke(launcher, THEME.accent, 1)

-- Main window
local window = Instance.new("Frame")
window.Name = "Window"
window.Size = UDim2.fromOffset(360, 460)
window.AnchorPoint = Vector2.new(1, 1)
window.Position = UDim2.new(1, -16, 1, -16)
window.BackgroundColor3 = THEME.bg
window.Visible = false
window.Parent = gui
local scale = Instance.new("UIScale")
scale.Parent = window
local function fitWindow()
	local size = gui.AbsoluteSize
	scale.Scale = math.clamp(math.min((size.X - 32) / 360, (size.Y - 80) / 460), 0.4, 1)
end
gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(fitWindow)
fitWindow()
corner(window, 12)
stroke(window, THEME.hairline, 1)

local shadow = Instance.new("UIStroke")
shadow.Color = Color3.new(0, 0, 0)
shadow.Thickness = 0
shadow.Parent = window

-- Header
local header = Instance.new("Frame")
header.Size = UDim2.new(1, 0, 0, 46)
header.BackgroundColor3 = THEME.panel
header.Parent = window
corner(header, 12)

local title = Instance.new("TextLabel")
title.BackgroundTransparency = 1
title.Position = UDim2.fromOffset(16, 0)
title.Size = UDim2.new(1, -190, 1, 0)
title.Font = Enum.Font.GothamBold
title.Text = "XrAudio"
title.TextSize = 14
title.TextColor3 = THEME.text
title.TextXAlignment = Enum.TextXAlignment.Left
title.Parent = header

local cleanupButton = Instance.new("TextButton")
cleanupButton.Size = UDim2.fromOffset(130, 28)
cleanupButton.Position = UDim2.new(1, -182, 0, 9)
cleanupButton.Font = Enum.Font.GothamMedium
cleanupButton.TextColor3 = THEME.accent
cleanupButton.BackgroundColor3 = THEME.panelHi
cleanupButton.TextSize = 12
cleanupButton.Parent = header
corner(cleanupButton, 8)

local closeBtn = Instance.new("TextButton")
closeBtn.BackgroundTransparency = 1
closeBtn.Size = UDim2.fromOffset(36, 36)
closeBtn.Position = UDim2.new(1, -42, 0, 5)
closeBtn.Text = "✕"
closeBtn.Font = Enum.Font.GothamBold
closeBtn.TextSize = 16
closeBtn.TextColor3 = THEME.textDim
closeBtn.Parent = header

-- Now playing card
local npCard = Instance.new("Frame")
npCard.Size = UDim2.new(1, -24, 0, 100)
npCard.Position = UDim2.fromOffset(12, 58)
npCard.BackgroundColor3 = THEME.panel
npCard.Parent = window
corner(npCard, 10)
stroke(npCard)

local npTrack = Instance.new("TextLabel")
npTrack.BackgroundTransparency = 1
npTrack.Position = UDim2.fromOffset(14, 10)
npTrack.Size = UDim2.new(1, -28, 0, 22)
npTrack.Font = Enum.Font.GothamBold
npTrack.Text = if TRACKS[1] then TRACKS[1].name else "No tracks"
npTrack.TextSize = 15
npTrack.TextColor3 = THEME.text
npTrack.TextXAlignment = Enum.TextXAlignment.Left
npTrack.TextTruncate = Enum.TextTruncate.AtEnd
npTrack.Parent = npCard

local npArtist = Instance.new("TextLabel")
npArtist.BackgroundTransparency = 1
npArtist.Position = UDim2.fromOffset(14, 32)
npArtist.Size = UDim2.new(1, -28, 0, 16)
npArtist.Font = Enum.Font.Gotham
npArtist.Text = "Press play to listen"
npArtist.TextSize = 12
npArtist.TextColor3 = THEME.textDim
npArtist.TextXAlignment = Enum.TextXAlignment.Left
npArtist.Parent = npCard

-- Progress bar
local barBack = Instance.new("Frame")
barBack.Position = UDim2.fromOffset(14, 58)
barBack.Size = UDim2.new(1, -28, 0, 6)
barBack.BackgroundColor3 = THEME.hairline
barBack.Parent = npCard
corner(barBack, 3)

local barFill = Instance.new("Frame")
barFill.Size = UDim2.new(0, 0, 1, 0)
barFill.BackgroundColor3 = THEME.accent
barFill.Parent = barBack
corner(barFill, 3)

local timeLabel = Instance.new("TextLabel")
timeLabel.BackgroundTransparency = 1
timeLabel.Position = UDim2.fromOffset(14, 68)
timeLabel.Size = UDim2.new(1, -28, 0, 16)
timeLabel.Font = Enum.Font.Code
timeLabel.Text = "00:00 / 00:00"
timeLabel.TextSize = 11
timeLabel.TextColor3 = THEME.textDim
timeLabel.TextXAlignment = Enum.TextXAlignment.Left
timeLabel.Parent = npCard

-- Transport controls
local transport = Instance.new("Frame")
transport.Size = UDim2.new(1, -24, 0, 44)
transport.Position = UDim2.fromOffset(12, 166)
transport.BackgroundTransparency = 1
transport.Parent = window

local function makeTransportBtn(text, xOffset, w)
	local b = Instance.new("TextButton")
	b.Size = UDim2.fromOffset(w or 44, 44)
	b.Position = UDim2.fromOffset(xOffset, 0)
	b.BackgroundColor3 = THEME.panel
	b.Font = Enum.Font.GothamBold
	b.Text = text
	b.TextSize = 16
	b.TextColor3 = THEME.text
	b.Parent = transport
	corner(b, 10)
	stroke(b)
	return b
end

local prevBtn = makeTransportBtn("⏮", 74)
local playBtn = makeTransportBtn("▶", 126, 84)
local nextBtn = makeTransportBtn("⏭", 218)
playBtn.TextColor3 = THEME.accent

-- Volume slider
local volRow = Instance.new("Frame")
volRow.Size = UDim2.new(1, -24, 0, 24)
volRow.Position = UDim2.fromOffset(12, 220)
volRow.BackgroundTransparency = 1
volRow.Parent = window

local volLabel = Instance.new("TextLabel")
volLabel.BackgroundTransparency = 1
volLabel.Size = UDim2.fromOffset(50, 24)
volLabel.Font = Enum.Font.Code
volLabel.Text = "VOL"
volLabel.TextSize = 11
volLabel.TextColor3 = THEME.textDim
volLabel.TextXAlignment = Enum.TextXAlignment.Left
volLabel.Parent = volRow

local volTrack = Instance.new("Frame")
volTrack.Position = UDim2.fromOffset(50, 10)
volTrack.Size = UDim2.new(1, -50, 0, 4)
volTrack.BackgroundColor3 = THEME.hairline
volTrack.Parent = volRow
corner(volTrack, 2)

local volFill = Instance.new("Frame")
volFill.Size = UDim2.new(0.6, 0, 1, 0)
volFill.BackgroundColor3 = THEME.accent
volFill.Parent = volTrack
corner(volFill, 2)

local volKnob = Instance.new("TextButton")
volKnob.Size = UDim2.fromOffset(14, 14)
volKnob.AnchorPoint = Vector2.new(0.5, 0.5)
volKnob.Position = UDim2.new(0.6, 0, 0.5, 0)
volKnob.BackgroundColor3 = THEME.accent
volKnob.Text = ""
volKnob.Parent = volTrack
corner(volKnob, 7)

-- Playlist
local listLabel = Instance.new("TextLabel")
listLabel.BackgroundTransparency = 1
listLabel.Position = UDim2.fromOffset(12, 252)
listLabel.Size = UDim2.new(1, -24, 0, 18)
listLabel.Font = Enum.Font.GothamBold
listLabel.Text = "PLAYLIST"
listLabel.TextSize = 11
listLabel.TextColor3 = THEME.textDim
listLabel.TextXAlignment = Enum.TextXAlignment.Left
listLabel.Parent = window

local scroll = Instance.new("ScrollingFrame")
scroll.Position = UDim2.fromOffset(12, 274)
scroll.Size = UDim2.new(1, -24, 1, -286)
scroll.BackgroundTransparency = 1
scroll.BorderSizePixel = 0
scroll.ScrollBarThickness = 4
scroll.ScrollBarImageColor3 = THEME.hairline
scroll.CanvasSize = UDim2.new(0, 0, 0, 0)
scroll.AutomaticCanvasSize = Enum.AutomaticSize.Y
scroll.Parent = window

local listLayout = Instance.new("UIListLayout")
listLayout.Padding = UDim.new(0, 6)
listLayout.Parent = scroll

-- ============================================================
-- PLAYBACK ENGINE
-- ============================================================

local currentTrackIndex = 1
local currentChunkIndex = 1
local currentSound = nil
local isPlaying = false
local pausedPosition = 0
local trackButtons = {}
local playback = createPlayback(game:GetService("SoundService"))
playback.master.Volume = 0.6
local function setCleanup(extra)
	EXTRA_CLEANUP = extra
	playback:setExtra(extra)
	cleanupButton.Text = if extra then "Cleanup  ·  Max" else "Cleanup  ·  Studio"
end
setCleanup(EXTRA_CLEANUP)
cleanupButton.Activated:Connect(function()
	setCleanup(not EXTRA_CLEANUP)
end)
script.Destroying:Connect(function()
	playback:destroy()
	gui:Destroy()
end)

local function fmt(t)
	t = math.max(0, t or 0)
	local m = math.floor(t / 60)
	local s = math.floor(t % 60)
	return string.format("%02d:%02d", m, s)
end

local function highlightTrack(i)
	for idx, btn in pairs(trackButtons) do
		if idx == i then
			btn.BackgroundColor3 = THEME.panelHi
			btn.UIStroke.Color = THEME.accent
		else
			btn.BackgroundColor3 = THEME.panel
			btn.UIStroke.Color = THEME.hairline
		end
	end
end

local function playChunk(trackIndex, chunkIndex)
	local track = TRACKS[trackIndex]
	if not track or #track.chunks == 0 then return end
	local assetId = track.chunks[chunkIndex]
	if not assetId then
		-- ran off the end of this track -> advance to next track
		currentTrackIndex = trackIndex + 1
		if currentTrackIndex > #TRACKS then currentTrackIndex = 1 end
		playChunk(currentTrackIndex, 1)
		return
	end

	currentTrackIndex = trackIndex
	currentChunkIndex = chunkIndex
	currentSound = playback.player
	pausedPosition = 0
	playback:start(assetId, 0, track.emphasis)

	npTrack.Text = track.name
	npArtist.Text = (track.artist or "") .. string.format("  ·  Part %d of %d", chunkIndex, #track.chunks)
	task.delay(12, function()
		if currentSound and currentSound.Asset == assetId and not currentSound.IsReady then
			npArtist.Text = "Still loading. Check the ID and audio permissions."
		end
	end)
	highlightTrack(trackIndex)

	isPlaying = true
	playBtn.Text = "⏸"
end

playback.player.Ended:Connect(function()
	if isPlaying and currentSound then
		playChunk(currentTrackIndex, currentChunkIndex + 1)
	end
end)

local function play(trackIndex)
	currentTrackIndex = trackIndex or currentTrackIndex
	currentChunkIndex = 1
	playChunk(currentTrackIndex, currentChunkIndex)
end

local function togglePause()
	if not currentSound then
		play(currentTrackIndex)
		return
	end
	if isPlaying then
		pausedPosition = currentSound.TimePosition
		currentSound:Stop()
		isPlaying = false
		playBtn.Text = "▶"
	else
		currentSound.TimePosition = pausedPosition
		currentSound:Play()
		isPlaying = true
		playBtn.Text = "⏸"
	end
end

local function nextTrack()
	currentTrackIndex = currentTrackIndex + 1
	if currentTrackIndex > #TRACKS then currentTrackIndex = 1 end
	play(currentTrackIndex)
end

local function prevTrack()
	currentTrackIndex = currentTrackIndex - 1
	if currentTrackIndex < 1 then currentTrackIndex = #TRACKS end
	play(currentTrackIndex)
end

-- Build playlist entries
for i, track in ipairs(TRACKS) do
	local item = Instance.new("TextButton")
	item.Size = UDim2.new(1, 0, 0, 40)
	item.BackgroundColor3 = THEME.panel
	item.AutoButtonColor = false
	item.Text = ""
	item.LayoutOrder = i
	item.Parent = scroll
	corner(item, 8)
	stroke(item)
	trackButtons[i] = item

	local nameLbl = Instance.new("TextLabel")
	nameLbl.BackgroundTransparency = 1
	nameLbl.Position = UDim2.fromOffset(12, 4)
	nameLbl.Size = UDim2.new(1, -24, 0, 18)
	nameLbl.Font = Enum.Font.GothamBold
	nameLbl.Text = track.name
	nameLbl.TextSize = 13
	nameLbl.TextColor3 = THEME.text
	nameLbl.TextXAlignment = Enum.TextXAlignment.Left
	nameLbl.Parent = item

	local subLbl = Instance.new("TextLabel")
	subLbl.BackgroundTransparency = 1
	subLbl.Position = UDim2.fromOffset(12, 20)
	subLbl.Size = UDim2.new(1, -24, 0, 16)
	subLbl.Font = Enum.Font.Gotham
	subLbl.Text = string.format("%s  ·  %d chunk(s)", track.artist or "", #track.chunks)
	subLbl.TextSize = 11
	subLbl.TextColor3 = THEME.textDim
	subLbl.TextXAlignment = Enum.TextXAlignment.Left
	subLbl.Parent = item

	item.MouseButton1Click:Connect(function()
		play(i)
	end)
end

-- Progress bar tick
RunService.Heartbeat:Connect(function()
	if currentSound and currentSound.IsReady and currentSound.TimeLength > 0 then
		if npArtist.Text:sub(1, 5) == "Still" then
			npArtist.Text = string.format("Part %d of %d", currentChunkIndex, #TRACKS[currentTrackIndex].chunks)
		end
		-- convert on-disk time to Roblox playback time
		local playedTime = (if isPlaying then currentSound.TimePosition else pausedPosition) / PLAYBACK_SPEED
		local totalTime = currentSound.TimeLength / PLAYBACK_SPEED
		barFill.Size = UDim2.new(math.clamp(playedTime / totalTime, 0, 1), 0, 1, 0)
		timeLabel.Text = fmt(playedTime) .. " / " .. fmt(totalTime)
	end
end)

-- Button wiring
playBtn.MouseButton1Click:Connect(togglePause)
nextBtn.MouseButton1Click:Connect(nextTrack)
prevBtn.MouseButton1Click:Connect(prevTrack)

closeBtn.MouseButton1Click:Connect(function()
	window.Visible = false
end)

launcher.MouseButton1Click:Connect(function()
	window.Visible = not window.Visible
end)

-- Volume drag
local draggingVol = false
volKnob.InputBegan:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch then
		draggingVol = true
	end
end)
RunService.RenderStepped:Connect(function()
	if draggingVol then
		local mouse = player:GetMouse()
		local rel = math.clamp((mouse.X - volTrack.AbsolutePosition.X) / volTrack.AbsoluteSize.X, 0, 1)
		playback.master.Volume = rel
		volFill.Size = UDim2.new(rel, 0, 1, 0)
		volKnob.Position = UDim2.new(rel, 0, 0.5, 0)
	end
end)
game:GetService("UserInputService").InputEnded:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.MouseButton1 or input.UserInputType == Enum.UserInputType.Touch then
		draggingVol = false
	end
end)

if #TRACKS > 0 then
	highlightTrack(1)
end
