import { build } from "esbuild";
import { copyFile, mkdir, writeFile, readFile } from "node:fs/promises";
import { makeModel } from "../src/model.mjs";

await mkdir("dist/roblox", { recursive: true });
await mkdir("dist/engine", { recursive: true });
for (const [from, to] of Object.entries({
  "index.html": "index.html",
  "src/style.css": "style.css",
  "src/mark.svg": "mark.svg",
  "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js": "engine/ffmpeg-core.js",
  "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm": "engine/ffmpeg-core.wasm",
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2": "inter.woff2",
  "node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2": "manrope.woff2",
  "node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2": "mono.woff2"
})) await copyFile(from, "dist/" + to);

// Publish the same calibrated template used by the show builder, even for direct links.
const original = await readFile("roblox/XrAudioSystem.rbxm");
const readLua=async name=>(await readFile("roblox/"+name+".lua","utf8")).replaceAll("\r","");
const player=await readLua("AudioPrepPlayer");
const shared=player.match(/-- BEGIN XR PLAYBACK\n([\s\S]+?)-- END XR PLAYBACK/);
if(!shared)throw Error("Missing shared playback code.");
const client=shared[1]+"\n"+await readLua("ShowClient");
await writeFile("dist/roblox/AudioPrepPlayer.lua", player);
await writeFile("dist/roblox/XrAudioSystem.rbxm", makeModel(new Uint8Array(original), "My Show", [], [], client));
await build({ entryPoints: ["src/app.mjs", "src/worker.mjs"], bundle: true, outdir: "dist",
  format: "esm", target: "es2022", minify: true, external: ["/engine/*"], logLevel: "info" });

const notices = ["@ffmpeg/core 0.12.10 (GPL-2.0-or-later)\nSource and build scripts https://github.com/ffmpegwasm/ffmpeg.wasm\nLicense https://www.gnu.org/licenses/old-licenses/gpl-2.0.html"];
for (const pkg of ["lucide","fflate","@fontsource-variable/inter","@fontsource-variable/manrope","@fontsource/ibm-plex-mono"]) {
  notices.push(pkg + "\n" + await readFile("node_modules/" + pkg + "/LICENSE","utf8"));
}
await writeFile("dist/licenses.txt",notices.join("\n\n"));
