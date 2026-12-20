const { randomBytes, createHash } = require("node:crypto");

const root = "https://apis.roblox.com/oauth/v1";
const id = () => process.env.ROBLOX_CLIENT_ID?.trim();
const secret = () => process.env.ROBLOX_CLIENT_SECRET?.trim();
const configured = () => Boolean(id() && secret());
const nonce = () => randomBytes(32).toString("base64url");
const scopes = "openid profile asset:read asset:write";

function appOrigin(req) {
  const host = req.headers.host || "";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const base = process.env.APP_BASE_URL?.trim() || (local ? "http://" + host : "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const url = new URL(base);
  if ((!local && url.protocol !== "https:") || url.host === "undefined" || url.username || url.password || url.pathname !== "/")
    throw Error("Invalid APP_BASE_URL");
  return url.origin;
}
const redirectUri = req => appOrigin(req) + "/api/roblox/oauth-callback";

function authorize(req, state, verifier) {
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    client_id:id(), redirect_uri:redirectUri(req), response_type:"code",
    scope:scopes, state, code_challenge:challenge, code_challenge_method:"S256"
  });
  return root + "/authorize?" + query;
}

async function post(path, fields) {
  const res = await fetch(root+path, {
    method:"POST", signal:AbortSignal.timeout(12000),
    body:new URLSearchParams({client_id:id(),client_secret:secret(),...fields})
  });
  const json = await res.json().catch(()=>({}));
  if (!res.ok) {
    const error = Error("Roblox authorization failed");
    error.code = json.error === "invalid_grant" ? "invalid_grant" :
      json.error === "invalid_client" ? "invalid_client" : "unavailable";
    throw error;
  }
  if (path==="/token" && (!json.access_token || !(json.expires_in > 0))) throw Error("Missing access token");
  return json;
}

async function exchange(req, code, verifier){
  const tokens = await post("/token",{grant_type:"authorization_code",code,
    code_verifier:verifier,redirect_uri:redirectUri(req)});
  const result = await fetch(root+"/userinfo", {signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+tokens.access_token}});
  if(!result.ok) throw Object.assign(Error("Account unavailable"),{code:"profile"});
  const profile=await result.json();
  if(!/^\d+$/.test(profile.sub)) throw Error("Invalid Roblox user");
  return {
    userId:String(profile.sub), displayName:profile.preferred_username||profile.name||String(profile.sub),
    avatarUrl:profile.picture||null, accessToken:tokens.access_token, refreshToken:tokens.refresh_token,
    expiresAt:Date.now()+Number(tokens.expires_in)*1000, scopes:tokens.scope||scopes
  };
}

module.exports={configured,appOrigin,redirectUri,nonce,authorize,exchange,
  refresh: token=>post("/token",{grant_type:"refresh_token",refresh_token:token}),
  revoke: token=>post("/token/revoke",{token})};
