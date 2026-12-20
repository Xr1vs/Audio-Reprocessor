-- One local playback path for all show events. Legacy Sound objects are
-- references for asset IDs and scheduling only.
local remote = game:GetService("ReplicatedStorage"):WaitForChild("XrAudioEvent", 60)
if not remote then
	warn("[XrAudio] XrAudioEvent missing. Check the location of the server model.")
	return
end
local playback = createPlayback(game:GetService("SoundService"))
local link = remote.OnClientEvent:Connect(function(command, track, position)
	if command == "play" and track and track:IsA("Sound") and track.SoundId ~= "" then
		local eq = track:FindFirstChildOfClass("EqualizerSoundEffect")
		local emphasis = if eq then math.clamp(eq.MidGain - eq.HighGain - 4, 0, 6) else 6
		playback:start(track.SoundId, position, emphasis)
	elseif command == "stopall" or command == "pauseall" then
		playback.player:Stop()
	end
end)
script.Destroying:Connect(function()
	link:Disconnect()
	playback:destroy()
end)
