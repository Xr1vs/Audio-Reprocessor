# XrAudio

[Open the processor](https://interesting-swart.vercel.app/) · [Roblox audio requirements](https://create.roblox.com/docs/audio/assets)

XrAudio prepares local audio files and builds a Studio show. Try **Try sample** for a short original loop with added white noise. Press the play icon next to the source to hear the original. Process it, then play the output to hear a louder monitor copy at the intended Roblox speed. The download is still very quiet when played as an ordinary WAV.

## Audio settings

- **Studio** is the default. It reduces steady hiss, softens very high frequencies and fades sufficiently quiet gaps to digital silence. It uses a 30 ms lookahead, holds through short pauses and lets notes decay before closing. Quiet details may also fade. **Strong**, **Balanced** and **Light** keep those fades off. **Off** bypasses noise filtering.
- The processor decodes to floating point at 48 kHz, mixes down to mono, compensates for filter latency and measures the whole track. It fixes the sample peak at **−58 dBFS** after accounting for short edge fades. All parts of the same track use the same gain. A quieter part can peak below the target.
- A 0.3× rate change produces a 14.4 kHz, 24-bit PCM WAV. The 3.4× player runs at 1.02× the source tempo. This is intentional.
- The Studio player and show client restore 56 dB on a single output path. A high shelf reverses the export’s treble boost. A spectrum analyzer controls five bands, cutting frequencies with little signal. A low-pass filter, noise gate and limiter follow. The volume control works after detection. **Use these players only for −58 dBFS exports.**
- Roblox can introduce noise when converting uploaded audio. The web preview plays a monitor copy and cannot predict that conversion. A small amount of hiss can remain, especially when a very low-level file gets amplified.
- Processing runs inside a browser worker. FFmpeg reads the source as needed and the worker stores intermediate audio in 20-second Blob pages. Long sets still require sufficient memory or temporary browser storage. Closing or reloading the tab discards the batch.

## Play existing uploads

1. Go to [Assets](https://interesting-swart.vercel.app/#assets). Enter your Roblox audio IDs separated by commas in playback order, or choose **Use linked IDs** for the current batch. Manually entered IDs default to the Studio treble setting. Download the player. The site generates a LocalScript on your device without sending the IDs to the server.
2. Insert the .rbxmx file in **StarterPlayer → StarterPlayerScripts**. Stop other copies of the same track so they don’t play through old effects at the same time. Check that the experience has permission to use each asset.
3. Start a playtest, then press ▶ in XrAudio. Click **Cleanup** to alternate between Studio and Max. Max applies more reduction, lowers the cutoff to 10.8 kHz and raises the gate threshold. Try Studio if the music loses too much treble.
4. To clean noise baked into an existing asset, use the original recording, process it with Studio and upload the new parts. Downloading a player leaves your uploaded audio untouched.

## Upload and build

1. Use audio you have permission to upload. **Song** defaults to 90-second output parts, about 3.89 MB each. A 90-second part covers 27 seconds of source audio. This fits the [Vercel function body limit](https://vercel.com/docs/functions/limitations).
2. **Link Roblox** opens Roblox in another window. Select the personal creator account that should own the uploads. In **Assets**, upload individual outputs or the whole batch. Auto-upload is off by default. When enabled, it starts after the processing batch finishes.
3. **Concert set** defaults to 6½-minute output parts. Upload larger WAVs yourself through [Creator Dashboard](https://create.roblox.com/dashboard/creations) and enter the IDs in Assets. Use a shorter split for automatic upload. Unsplit exports may exceed Roblox limits.
4. Enter a show name and add the usernames allowed to run show commands. Build the model after every output has an asset ID. Place the XrAudio folder in SoundService and move its LocalScript into StarterPlayerScripts. Use `/startshow Show Name`, `/pauseshow`, `/resumeshow` and `/stopshow`. The template has 58 Sound slots. A show folder export can hold more.
5. The optional Lua source download has a TRACKS table for custom playlists. Replace its example IDs with your own. Roblox moderation and experience permissions are separate from show controls. If the permissions API cannot confirm a grant, use Creator Dashboard.

## Development

Use Node.js 22 or newer. The production project runs Node 24.

```sh
npm ci
npm test
npm run test:browser
npm start
```

The unit tests compile the player scripts and simulate playback events in Luau. The browser check uses an installed Chrome browser, or set CHROME_CHANNEL to msedge. It measures a repeatable signal-plus-white-noise fixture and exercises account linking and uploads with simulated Roblox responses. Local development runs at http://localhost:3000. Build output lives in dist/. The browser downloads the self-hosted FFmpeg engine on the first processing run.

## Production

The GitHub main branch is linked to the Vercel project **interesting**. Vercel runs `npm run build` and serves dist/ with the functions in api/roblox. For local OAuth testing, set the variables in your shell or run `node --env-file=.env.local server.js` after building. Keep secrets out of Git.

| Server variable | Purpose |
| --- | --- |
| ROBLOX_CLIENT_ID and ROBLOX_CLIENT_SECRET | Credentials for a confidential Roblox OAuth app |
| APP_BASE_URL | Canonical origin, https://interesting-swart.vercel.app |
| UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN | Optional Redis storage for server-side sessions |
| ROBLOX_API_KEY and ROBLOX_CREATOR_ID | Optional permission grants restricted to the linked owner of the key |

Register `https://interesting-swart.vercel.app/api/roblox/oauth-callback` exactly in Creator Dashboard. Use the identity scopes `openid` and `profile` plus `asset:read` and `asset:write`. A local OAuth app also needs `http://localhost:3000/api/roblox/oauth-callback`. See [Roblox OAuth setup](https://create.roblox.com/docs/cloud/auth/oauth2-registration). The diagnostic route `/api/roblox/oauth-login?debug=1` shows the callback and configuration status without returning secrets.

Sessions use an opaque HTTP-only cookie and Redis. When Redis is missing or a new session cannot be stored, iron-session seals the session into HTTP-only cookies. A temporary lookup or refresh failure retains the existing session. Disconnecting requests revocation from Roblox. The app never asks for Roblox passwords, security cookies or personal API keys.

History and preferences remain in browser storage. WAVs are sent to the server only for uploads selected by the user. The app polls the Roblox operation separately from submitting a file so a slow response can be checked without uploading again.

## Browser dependencies

The build serves the single-threaded [FFmpeg WebAssembly core](https://github.com/ffmpegwasm/ffmpeg.wasm) from @ffmpeg/core 0.12.10 (GPL-2.0-or-later), [Lucide](https://lucide.dev), fflate, Inter, Manrope and IBM Plex Mono. The deployed build includes third-party notices at /licenses.txt.
