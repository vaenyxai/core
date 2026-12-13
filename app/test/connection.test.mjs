import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { resolve } from "node:path";
import { Buffer } from "node:buffer";
import { clearTimeout, setTimeout } from "node:timers";
import { URL } from "node:url";
const readFileSync = (path, encoding) => read(resolve(import.meta.dirname, "..", path), encoding);
import { phoneOrigin, probe } from "../src/connection.mjs";
import {phoneSession} from "../src/phone.mjs";

test("Lite keeps the one-use claim separate from the prompt and pins the approved route",async()=>{
  const origin=site+":8443",capability="web_search";
  const id="12345678-1234-4567-8123-123456789abc",claim="a".repeat(43),token="b".repeat(43);
  let time=100, calls=0;
  const session=phoneSession(origin,capability,async options=>{
    const {url,data,headers}=options;
    const ok=value=>({url,status:200,data:JSON.stringify(value)});
    assert.equal(options.disableRedirects,true);
    assert.equal(headers["X-Vaenyx-Companion"],"1");
    calls++;
    if(calls===1){
      assert.equal(url,origin+"/v1/phone/start");
      assert.deepEqual(data,{capability});
      return ok({id,claim,expires:200});
    }
    if(calls<=3){
      assert.equal(headers.Authorization,undefined);
      assert.deepEqual(data,{id,claim});
      return calls===2?ok({pending:true}):ok({capability,token,engine:"abc",model:"m",routing_revision:"r",expires:300});
    }
    assert.equal(headers.Authorization,"Bearer "+token);
    assert.deepEqual(data,{capability,selection:"configured",routing_revision:"r",query:"example"});
    return ok({text:"ok",engine:"abc",model:"m",results:[{url:"https://example.org/"}]});
  },()=>time);
  assert.deepEqual(await session.start(),{code:"12345678",expires:200});
  assert.equal(await session.claim(),null);
  await assert.rejects(session.send("not sent"));
  assert.equal((await session.claim()).model,"m");
  assert.equal((await session.send("example")).text,"ok\n\nhttps://example.org/");
  time=301;
  await assert.rejects(session.send("expired"));
  assert.equal(calls,4);
});
test("Lite ignores late replies, foreign endpoints and redirects",async()=>{
  const create=request=>phoneSession(site+":8443","text_analysis",request);
  assert.throws(()=>phoneSession(site,"text_analysis",()=>{}));
  await assert.rejects(create(()=>({url:site,status:200})).start());
  let release;
  const session=create(({url})=>new Promise(done=>{release=()=>done({url,status:200,data:{}})}));
  const start=session.start();
  session.close();
  release();
  await assert.rejects(start,/inactive/);
  await assert.rejects(session.claim());
});

const site = "https://home.example.ts.net";
test("accept only root URLs produced by Phone Access", () => {
  assert.equal(phoneOrigin(site + "/"), site);
  assert.equal(phoneOrigin(site + ":443"), site);
  assert.equal(phoneOrigin(site + ":8443"), site + ":8443");
  for (const url of [null, "http://home.example.ts.net", "https://127.0.0.1", site + ".example.com",
    site + ":3300", site + "#token", site + "?key=test", site + "/login", site + "@example.com",
    "https://fake@home.example.ts.net", "https://ho%6de.example.ts.net", "https://home.example.ts.net\\@example.com"]) {
    assert.equal(phoneOrigin(url), null);
  }
});
test("inspect a confirmed host without sending the QR payload", async () => {
  for (const edition of ["lite","core"]) {
    const result = await probe(site, async options => {
      assert.equal(options.method, "GET");
      assert.equal(options.url, site + "/v1/companion");
      assert.equal(options.disableRedirects, true);
      return { url: options.url, status: 200, data: { product: "Vaenyx", edition, version: "0.4.14.19-dev" } };
    });
    assert.equal(result.edition, edition);
  }
});
test("no implicit trust of redirects, unrelated sites, or malformed responses", async () => {
  await assert.rejects(probe("file://local", () => assert.fail("request")), /invalid/);
  for (const response of [{ url: site + "/v1/companion", status: 403 },
    { url: site + "/v1/companion", status: 200, data: { product: "Vaenyx", edition: "other", version: "0.4.14.18" } },
    { url: "https://other.example.ts.net/v1/companion", status: 200 },
    { url: site + "/v1/companion", status: 200, data: "<html>" }]) {
    await assert.rejects(probe(site, () => response), /unrecognized/);
  }
});
test("native HTTP may supply text instead of decoded JSON", async () => {
  const host = await probe(site, ({url}) => ({ url, status: 200,
    data: JSON.stringify({product: "Vaenyx", edition: "core", version: "1.0.0.0"}) }));
  assert.equal(host.edition, "core");
});
test("only 404 falls back to exact /health and leaves edition unknown", async () => {
  const result = await probe(site, ({url}) => url.endsWith("/health")
    ? { url, status: 200, data: { status: "ok" } } : { url, status: 404 });
  assert.equal(result.edition, "legacy");
});
test("bridge always uses local code and Android cannot back up connection data", () => {
  const config = JSON.parse(readFileSync("capacitor.config.json", "utf8"));
  assert.equal(config.server, undefined);
  assert.equal(config.android.allowMixedContent, false);
  assert.equal(config.appId, "app.vaef.vaenyx");
  const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(readFileSync("ios/App/App/Info.plist", "utf8"), /NSCameraUsageDescription/);
});

test("workspace is launched only after confirming a supported host", async () => {
  const ids = new Map();
  const element = id => {
    if (!ids.has(id)) ids.set(id, { setAttribute() {}, focus() {}, value: "" });
    return ids.get(id);
  };
  const requests = [];
  const opened = [];
  const externalPages = [];
  const storage = new Map();
  const listeners = new Map();
  const document = {
    documentElement: {},
    getElementById: element,
    addEventListener: (event, listener) => listeners.set(event, listener),
    hidden: false,
  };
  const window = {
    addEventListener() {},
    clearTimeout,
    setTimeout,
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        CapacitorHttp: { request: async ({url}) => {
          requests.push(url);
          return { url, status: 200,
            data: { product: "Vaenyx", edition: "core", version: "0.4.14.21-dev" } };
        }},
        VaenyxWorkspace: { open: async ({origin}) => opened.push(origin) },
        Browser: { open: async ({ url }) => externalPages.push(url) },
      },
    },
  };
  const localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  };
  const source = readFileSync("src/mobile.mjs", "utf8")
    .replace("./connection.mjs", new URL("../src/connection.mjs", import.meta.url).href)
    .replace("./phone.mjs", new URL("../src/phone.mjs", import.meta.url).href)
    .replace("./ai-report.mjs", new URL("../../apps/web/src/ai-report.mjs", import.meta.url).href)
    .replace('import version from "./version.mjs";', 'const version = "test";')
    .replace('const $ = id', 'const { document, window, navigator, localStorage } = globalThis.__testMobile;\nconst $ = id');
  globalThis.__testMobile = { document, window, localStorage, navigator: { language: "en" } };
  try {
    await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
    assert.deepEqual(externalPages, []);
    await element("privacy-policy").onclick();
    await element("delete-account").onclick();
    assert.deepEqual(externalPages, [
      "https://github.com/vaenyxai/core/blob/main/docs/legal/privacy-policy.md",
      "https://github.com/vaenyxai/core/blob/main/docs/account-deletion.md",
    ]);
    assert.deepEqual(requests, []);
    const submit = () => element("form").onsubmit({ preventDefault() {} });
    element("address").value = site + "/login";
    submit();
    assert.equal(requests.length, 0);
    element("address").value = site;
    submit();
    assert.equal(element("host").textContent, site);
    assert.equal(opened.length, 0);
    await element("action").onclick();
    assert.deepEqual(requests, [site + "/v1/companion"]);
    assert.equal(element("host").textContent, "home");
    assert.equal(element("full-address").textContent, site);
    assert.equal(element("connection-details").open, false);
    assert.equal(element("report-answer").hidden, true);
    assert.equal(opened.length, 0);
    await element("action").onclick();
    assert.deepEqual(opened, [site]);
    assert.equal(externalPages.length, 2);
    document.hidden = true;
    listeners.get("visibilitychange")();
    assert.equal(element("open-browser").hidden, true);
  } finally {
    delete globalThis.__testMobile;
  }
});
