const test=require("node:test");
const assert=require("node:assert/strict");
const app=require("../server");
const originalFetch=global.fetch;

test("Roblox linking, token rotation, upload and logout", async t=>{
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  t.after(()=>{global.fetch=originalFetch;server.close();});
  const origin="http://127.0.0.1:"+server.address().port;
  process.env.APP_BASE_URL=origin;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.ROBLOX_CLIENT_ID;
  const cookies=new Map(),cache=new Map();
  const call=async(route,opts={})=>{
    const response=await originalFetch(origin+"/api/roblox/"+route,{
      redirect:"manual",...opts,headers:{cookie:[...cookies].map(([k,v])=>k+"="+v).join("; "),...opts.headers}});
    for(const line of response.headers.getSetCookie()){
      const [name,value]=line.split(";")[0].split("=");
      if(value)cookies.set(name,value);else cookies.delete(name);
      assert.match(line,/httponly/i);
    }
    return response;
  };
  assert.equal((await (await call("oauth-status")).json()).configured,false);
  process.env.ROBLOX_CLIENT_ID="test-client";
  process.env.ROBLOX_CLIENT_SECRET="fake-server-side-value";
  let failRefresh=false,posts=0,refreshes=0,revoked=0,redisDown=false;
  global.fetch=async(url,opts)=>{
    const {pathname,host}=new URL(url);
    if(host==="db.invalid"){
      if(redisDown)return new Response("",{status:503});
      assert.equal(opts.method,"POST");
      const [cmd,k,v]=JSON.parse(opts.body);
      if(cmd==="SET")cache.set(k,v);
      if(cmd==="DEL")cache.delete(k);
      return Response.json({result:cmd==="GET"?cache.get(k)||null:"OK"});
    }
    assert.equal(host,"apis.roblox.com");
    if(pathname.endsWith("/token")){
      assert.equal(opts.body.get("client_id"),"test-client");
      if(opts.body.get("grant_type")==="refresh_token"){
        refreshes++;
        if(failRefresh)return Response.json({error:"server_error"},{status:503});
        return Response.json({access_token:"valid",refresh_token:"new-secret",expires_in:900});
      }
      assert.equal(opts.body.get("redirect_uri"),origin+"/api/roblox/oauth-callback");
      assert.equal(opts.body.get("code_verifier").length,43);
      return Response.json({access_token:"test",refresh_token:"refresh-secret",expires_in:30});
    }
    if(pathname.endsWith("/userinfo"))return Response.json({sub:"456",preferred_username:"Example"});
    if(pathname.endsWith("/revoke")){assert.equal(opts.body.get("token"),"new-secret");revoked++;return new Response();}
    if(pathname.endsWith("/assets")){
      posts++;assert.equal(opts.headers.Authorization,"Bearer valid");
      assert.equal(JSON.parse(opts.body.get("request")).creationContext.creator.userId,"456");
      assert.equal(opts.body.get("fileContent").type,"audio/wav");
      return Response.json({path:"operations/test-42"});
    }
    if(pathname.endsWith("/operations/test-42"))return Response.json({done:true,response:{assetId:"1234"}});
    throw Error("Unexpected dependency");
  };
  assert.equal((await call("oauth-logout")).status,405);
  assert.equal((await call("oauth-logout",{method:"POST",headers:{origin:"https://other.invalid"}})).status,403);
  assert.equal((await call("upload",{method:"POST"})).status,401);
  const expired=await call("oauth-callback?state=fake&code=fake");
  assert.equal(expired.headers.get("location"),"/?rbx_error=expired");
  for(const mode of ["sealed","redis","outage"]){
    if(mode!=="sealed"){
      process.env.UPSTASH_REDIS_REST_TOKEN="test";
      process.env.UPSTASH_REDIS_REST_URL="https://db.invalid";
      redisDown=mode==="outage";
    }
    const start=await call("oauth-login");
    assert.equal(start.status,302);
    const auth=new URL(start.headers.get("location"));
    assert.equal(auth.host,"apis.roblox.com");
    assert.equal(auth.searchParams.get("code_challenge_method"),"S256");
    assert.equal(auth.searchParams.get("scope"),"openid profile asset:read asset:write");
    const state=auth.searchParams.get("state");
    const cb=await call("oauth-callback?code=ok&state="+state);
    assert.equal(cb.headers.get("location"),"/?connected=1");
    assert(![...cookies.values()].join("").includes("refresh-secret"));
    assert.equal(cookies.has("xr_session"),mode==="redis");
    assert.equal((await call("oauth-callback?code=replay&state="+state)).headers.get("location"),"/?rbx_error=expired");
    failRefresh=true;
    assert.equal((await call("oauth-status")).status,503);
    failRefresh=false;
    const status=await (await call("oauth-status")).json();
    assert.equal(status.connected,true);
    assert.equal(status.displayName,"Example");
    assert(!("accessToken" in status));
    const {header}=await import("../src/audio.mjs");
    const form=new FormData();
    form.append("audio",new Blob([header(4),new Uint8Array(12)]),"My Song.wav");
    const headers={"x-creator-id":"456"};
    assert.equal((await call("upload",{method:"POST",headers:{"x-creator-id":"789"}})).status,409);
    const {operation}=await (await call("upload",{method:"POST",headers,body:form})).json();
    assert.equal(operation,"operations/test-42");
    const done=await call("upload",{method:"POST",headers:{...headers,"x-operation":operation}});
    assert.equal((await done.json()).assetId,"1234");
    assert.equal((await call("upload",{method:"POST",headers:{...headers,"x-operation":"../unexpected"}})).status,400);
    assert.equal((await (await call("oauth-logout",{method:"POST"})).json()).revoked,true);
    assert.equal((await (await call("oauth-status")).json()).connected,false);
  }
  assert.deepEqual({posts,revoked,refreshes},{posts:3,revoked:3,refreshes:6});
});
