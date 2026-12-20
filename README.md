# XrAudio

[Open the processor](https://interesting-swart.vercel.app/) · [Roblox audio requirements](https://create.roblox.com/docs/audio/assets)

XrAudio prepares local audio files and builds a Studio show. Try **Try sample** for a short original loop with added white noise. Press the play icon next to the source to hear the original. Process it, then play the output to hear a louder monitor copy at the intended Roblox speed. The download is still very quiet when played as an ordinary WAV.

## Audio settings

- **Balanced** applies FFT noise reduction, low-frequency cleanup and a gentle high-frequency roll-off. Try **Light** if cymbals or vocals lose detail, **Strong** for persistent hiss, or **Off** to skip these filters.
- The processor decodes to floating point at 48 kHz, mixes down to mono, compensates for filter latency and measures the whole track. It sets a **−58 dBFS sample peak** by default. All parts of the same track use the same gain. A quieter part can peak below the target.
- A 0.3× rate change produces a 14.4 kHz, 24-bit PCM WAV. The 3.4× player runs at 1.02× the source tempo. This is intentional.
- The Studio model restores volume using Sound volume, compressor makeup and EQ. A slight treble boost before export is paired with reduced high-band gain after playback. This helps limit the audibility of high-frequency noise introduced in between. Use freshly built models with the matching exports. **Do not use these gains with ordinary full-volume audio.**
- Studio transcodes uploaded audio. The local player approximates playback and cannot predict that conversion. A small amount of hiss can remain, especially when a very low-level file gets amplified.
- Processing runs inside a browser worker. FFmpeg reads the source as needed and the worker stores intermediate audio in 20-second Blob pages. Long sets still require sufficient memory or temporary browser storage. Closing or reloading the tab discards the batch.

## Upload and build

1. Use audio you have permission to upload. **Song** defaults to 90-second output parts, about 3.89 MB each. A 90-second part covers 27 seconds of source audio. This fits the [Vercel function body limit](https://vercel.com/docs/functions/limitations).
2. **Link Roblox** opens Roblox in another window. Select the personal creator account that should own the uploads. In **Assets**, upload individual outputs or the whole batch. Auto-upload is off by default. When enabled, it starts after the processing batch finishes.
3. **Concert set** defaults to 6½-minute output parts. Upload larger WAVs yourself through [Creator Dashboard](https://create.roblox.com/dashboard/creations) and enter the IDs in Assets. Use a shorter split for automatic upload. Unsplit exports may exceed Roblox limits.
4. Enter a show name and add the usernames allowed to run show commands. Build the model after every output has an asset ID. Place the XrAudio folder in SoundService and move its LocalScript into StarterPlayerScripts. Use `/startshow Show Name`, `/pauseshow`, `/resumeshow` and `/stopshow`. The template has 58 Sound slots. A show folder export can hold more.
5. The standalone Lua player uses the default Balanced playback settings. Replace the sample IDs in its TRACKS table with the copied IDs. Roblox moderation and experience permissions are separate from show controls. If the permissions API cannot confirm a grant, use Creator Dashboard.

## Development

Use Node.js 22 or newer. The production project runs Node 24.

```sh
npm ci
npm test
npm run test:browser
npm start
```

The browser check uses an installed Chrome browser, or set CHROME_CHANNEL to msedge. It measures a repeatable signal-plus-white-noise fixture and exercises account linking and uploads with simulated Roblox responses. Local development runs at http://localhost:3000. Build output lives in dist/. The browser downloads the self-hosted FFmpeg engine on the first processing run.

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
