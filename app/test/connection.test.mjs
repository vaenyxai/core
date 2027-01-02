import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { resolve } from "node:path";
import { Buffer } from "node:buffer";
import { clearTimeout, setTimeout } from "node:timers";
import { URL } from "node:url";
const readFileSync = (path, encoding) => read(resolve(import.meta.dirname, "..", path), encoding);
import { phoneOrigin, probe, readConnections } from "../src/connection.mjs";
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
      return { url: options.url, status: 200, data: {
        product: "Vaenyx", edition, version: "0.4.14.19-dev", connectionMenu: true,
      } };
    });
    assert.equal(result.edition, edition);
    assert.equal(result.connectionMenu, edition === "core");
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

async function mobileHarness({ camera, paired, nativeStore, edition = "core", available = () => true, storage = new Map(), scanResult = () => site + ":8443" } = {}) {
  const ids = new Map();
  const createElement = () => ({
    setAttribute() {}, focus() {}, value: "", open: false, children: [],
    append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
  });
  const element = id => {
    if (!ids.has(id)) ids.set(id, createElement());
    return ids.get(id);
  };
  const requests = [];
  const opened = [];
  const externalPages = [];
  if (paired) storage.set("vaenyx.origin.v1", paired);
  const listeners = new Map();
  let closeWorkspace;
  const document = {
    documentElement: {},
    createElement,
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
      getPlatform: () => nativeStore ? "android" : "ios",
      Plugins: {
        CapacitorBarcodeScanner: { scanBarcode: async () => ({ ScanResult: await scanResult() }) },
        CapacitorHttp: { request: async ({url}) => {
          requests.push(url);
          if (!available(url)) throw new Error("offline");
          return { url, status: 200,
            data: { product: "Vaenyx", edition: url.includes(":8443/") ? "lite" : edition,
              version: "0.4.14.26-dev", connectionMenu: true } };
        }},
        VaenyxWorkspace: { takeCameraLink: camera, ...nativeStore, open: (input) => new Promise((resolveOpen) => {
          opened.push(input);
          closeWorkspace = resolveOpen;
        }) },
        Browser: { open: async ({ url }) => externalPages.push(url) },
      },
    },
  };
  const localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const source = readFileSync("src/mobile.mjs", "utf8")
    .replace("./connection.mjs", new URL("../src/connection.mjs", import.meta.url).href)
    .replace("./phone.mjs", new URL("../src/phone.mjs", import.meta.url).href)
    .replace("./ai-report.mjs", new URL("../../apps/web/src/ai-report.mjs", import.meta.url).href)
    .replace('import version from "./version.mjs";', 'const version = "test";')
    .replace('const $ = id', 'const { document, window, navigator, localStorage } = globalThis.__testMobile;\nconst $ = id');
  globalThis.__testMobile = { document, window, localStorage, navigator: { language: "en" } };
  try {
    const moduleId = Math.random().toString(36).slice(2);
    await import("data:text/javascript;base64," + Buffer.from(source).toString("base64") + "#" + moduleId);
  } finally {
    delete globalThis.__testMobile;
  }
  return {
    element, requests, opened, externalPages, storage, listeners, document,
    close: (result) => closeWorkspace(result),
  };
}

const flushMobile = () => new Promise((done) => setTimeout(done, 0));

test("confirmed Core host opens on the first tap and connection settings do not recur", async () => {
    const { element, requests, opened, externalPages, storage, listeners, document, close } = await mobileHarness();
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
    const opening = element("action").onclick();
    await flushMobile();
    assert.deepEqual(requests, [site + "/v1/companion"]);
    assert.equal(element("host").textContent, "home");
    assert.equal(element("full-address").textContent, site);
    assert.equal(element("connection-details").open, false);
    assert.equal(element("answer-options").hidden, true);
    assert.equal(element("report-answer").textContent, "Report Reply");
    assert.deepEqual(opened, [{ origin: site, connectionMenu: true, computers: [{origin: site, name:"home",core:true}] }]);
    assert.equal(JSON.parse(storage.get("vaenyx.connections.v2")).active, site);
    assert.equal(externalPages.length, 2);
    document.hidden = true;
    listeners.get("visibilitychange")();
    document.hidden = false;
    listeners.get("visibilitychange")();
    close({ manageConnection: true });
    await opening;
    assert.equal(element("connection-details").open, false);
    assert.equal(element("computers").hidden, false);
    assert.equal(opened.length, 1);
    assert.equal(requests.length, 1);
    await element("reset").onclick();
    assert.equal(storage.has("vaenyx.origin.v1"), false);
    assert.equal(element("title").textContent, "Connect Your Computer");
});

test("a saved Core hostname resumes automatically and Lite keeps its approval step", async () => {
  const core = await mobileHarness({ paired: site });
  await flushMobile();
  assert.deepEqual(core.opened, [{ origin: site, connectionMenu: true, computers: [{origin: site, name:"home",core:true}] }]);
  core.close({ unavailable: true });
  await flushMobile();
  assert.match(core.element("status").textContent, /Could not open/);
  const lite = await mobileHarness({ paired: site + ":8443", edition: "lite" });
  await flushMobile();
  assert.deepEqual(lite.opened, []);
  assert.equal(lite.element("lite").hidden, false);
  assert.equal(lite.element("run").textContent, "Request Access");
});

test("approval scanner opens only a request on the confirmed Full host, never changes a pairing", async () => {
  const good = site + "/?connect=" + "x".repeat(43);
  let code;
  const app = await mobileHarness({ paired: site, scanResult: () => code });
  await flushMobile();
  app.close({ manageConnection: true });
  await flushMobile();
  const scan = app.element("approve-app");
  assert.equal(scan.hidden, false);
  const before = [...app.storage];
  for (code of [site, good.replace("home.", "other."), good + "#phone", good + "&x=1",
    good.replace("https:", "http:"), good.slice(0,-1), good + "/", "https://unrelated.example/"]) {
    await scan.onclick();
    assert.deepEqual(app.externalPages, []);
  }
  code = good;
  await scan.onclick();
  assert.deepEqual(app.externalPages, [good]);
  assert.deepEqual([...app.storage], before);
  assert.equal(app.opened.length, 1);
  const lite = await mobileHarness({paired:site+":8443",edition:"lite"});
  await flushMobile();
  assert.equal(lite.element("approve-app").hidden,true);
});
test("a saved computer stays recoverable while offline and opens after retry", async () => {
  let online = false;
  const phone = await mobileHarness({ paired: site, available: () => online });
  await flushMobile();
  assert.deepEqual(phone.opened, []);
  assert.equal(phone.element("connection-details").hidden, false);
  assert.match(phone.element("status").textContent, /Offline/);
  online = true;
  const retrying = phone.element("action").onclick();
  await flushMobile();
  assert.deepEqual(phone.opened, [{ origin: site, connectionMenu: true, computers: [{origin: site, name:"home",core:true}] }]);
  phone.close({ manageConnection: true });
  await retrying;
});

test("scan Lite alongside a legacy Core address, switch, restart and forget independently", async () => {
  const app = await mobileHarness({ paired: site });
  const { element, storage } = app;
  await flushMobile();
  app.close({ manageConnection: true });
  await flushMobile();
  element("add-computer").onclick();
  await element("scan").onclick();
  assert.equal(app.requests.length, 1);
  app.listeners.get("visibilitychange")();
  assert.equal(app.requests.length, 1);
  await element("action").onclick();
  assert.equal(element("lite").hidden, false);
  const record = () => JSON.parse(storage.get("vaenyx.connections.v2"));
  assert.deepEqual(record(), {
    active: site + ":8443",
    hosts: [{ origin: site + ":8443", edition: "lite" }, { origin: site, edition: "core" }],
  });
  assert.equal(storage.has("vaenyx.origin.v1"), false);
  element("message").value = "private draft";
  element("saved-connections").children[0].onclick();
  await flushMobile();
  assert.equal(element("message").value, "");
  assert.equal(element("lite").hidden, true);
  assert.equal(app.opened[1].origin, site);
  app.close({ manageConnection: true });
  const restarted = await mobileHarness({ storage, available: url => !url.includes(":8443/") });
  await flushMobile();
  assert.equal(restarted.opened[0].origin, site);
  restarted.close({ manageConnection: true });
  await flushMobile();
  restarted.element("saved-connections").children[0].onclick();
  await flushMobile();
  assert.match(restarted.element("status").textContent, /Offline/);
  assert.equal(record().active, site);
  await restarted.element("reset").onclick();
  assert.deepEqual(record(), { active: site, hosts: [{ origin: site, edition: "core" }] });
});

test("invalid or duplicate saved addresses never become auto-connect targets", () => {
  const hosts = [{ origin: site }, { origin: site + "/" }, { origin: site + "?token=x" }, null];
  const record = readConnections({ getItem: () => JSON.stringify({ active: "https://other.test", hosts }) });
  assert.deepEqual(record, { active: null, hosts: [{ origin: site, edition: null }] });
});

test("Android restores the last confirmed host after WebView loss and never revives a forgotten one", async () => {
  let durable;
  const nativeStore = {
    loadConnections: async () => ({ record: durable }),
    saveConnections: async ({ record }) => { durable = record; },
  };
  const app = await mobileHarness({ paired: site, nativeStore });
  await flushMobile();
  assert.equal(app.storage.size, 0);
  app.close({ manageConnection: true });
  await flushMobile();
  app.element("add-computer").onclick();
  await app.element("scan").onclick();
  await app.element("action").onclick();
  assert.deepEqual(JSON.parse(durable), {
    active: site + ":8443",
    hosts: [{ origin: site + ":8443", edition: "lite" }, { origin: site, edition: "core" }],
  });
  const restarted = await mobileHarness({ nativeStore });
  await flushMobile();
  assert.equal(restarted.element("lite").hidden, false);
  await restarted.element("reset").onclick();
  const again = await mobileHarness({ nativeStore, paired: site + ":8443" });
  await flushMobile();
  assert.equal(again.requests.length, 0);
  assert.equal(again.element("saved-pair").children.length, 1);
  assert.equal(again.element("saved-pair").children[0].children[0].children[0].textContent, new URL(site).host);
});

test("Android waits for durable storage and does not open the workspace on failure", async () => {
  let rejectWrite;
  const nativeStore = {
    loadConnections: async () => ({}),
    saveConnections: () => new Promise((_, reject) => { rejectWrite = reject; }),
  };
  const app = await mobileHarness({ nativeStore });
  app.element("address").value = site;
  app.element("form").onsubmit({ preventDefault() {} });
  const opening = app.element("action").onclick();
  await flushMobile();
  assert.equal(app.opened.length, 0);
  rejectWrite(Error("storage"));
  await opening;
  assert.equal(app.opened.length, 0);
  assert.match(app.element("status").textContent, /Could not save/);
});

test("iOS recording requires the foreground main-frame host and a system prompt", () => {
  const readIOS = (name) => readFileSync("ios/App/App/" + name, "utf8");
  const view = readIOS("CapacitorView.swift");
  const policy = view.split("requestMediaCapturePermissionFor")[1].split("override func")[0];
  for (const guard of [
    "webView === browser", "type == .microphone", "frame.isMainFrame",
    'source.protocol == "https"', "source.host == origin.host",
    "port == (origin.port ?? 443)", "matchesOrigin(page)", "applicationState == .active",
    "decisionHandler(.deny)", "decisionHandler(.prompt)",
  ]) assert.ok(policy.includes(guard), guard);
  assert.doesNotMatch(policy, /decisionHandler\(\.grant\)/);
  assert.match(view, /setMicrophoneCaptureState\(\.none/);
  assert.match(readIOS("Info.plist"), /NSMicrophoneUsageDescription<\/key>\s*<string>[^<]+/);
  const privacy = readIOS("PrivacyInfo.xcprivacy");
  assert.match(privacy, /NSPrivacyAccessedAPICategoryUserDefaults[\s\S]*CA92\.1/);
  assert.match(privacy, /NSPrivacyAccessedAPICategorySystemBootTime[\s\S]*35F9\.1/);
  assert.match(privacy, /NSPrivacyTracking<\/key>\s*<false\/>/);
  const project = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
  assert.match(project, /Begin PBXResourcesBuildPhase section[\s\S]+PrivacyInfo\.xcprivacy in Resources/);
});

test("iOS bridge methods have the non-optional array required by Capacitor", () => {
  for (const [file, name] of [["CapacitorView", "open"], ["AppUpdates", "openStore"]]) {
    const source = readFileSync("ios/App/App/" + file + ".swift", "utf8");
    assert.ok(source.includes('let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "' + name + '"'));
  }
});
for (const platform of ["ios", "android"]) {
  test(platform + " pairs two independent Full computers and switches without falling back", async () => {
    const gaming = "https://gaming.example.ts.net";
    let durable;
    const nativeStore = platform === "android" ? {
      loadConnections: async () => ({ record: durable }),
      saveConnections: async ({ record }) => { durable = record; },
    } : undefined;
    const phone = await mobileHarness({ paired: site, nativeStore, scanResult: () => gaming });
    const { storage, element } = phone;
    const read = () => JSON.parse(durable ?? storage.get("vaenyx.connections.v2"));
    await flushMobile();
    phone.close({ manageConnection: true, theme: "ice" });
    await flushMobile();
    assert.equal(storage.get("vaenyx.theme"), "ice");
    assert.equal(element("computers").hidden, false);
    // The other scanner is for a specific app approval on the current PC.
    assert.equal(element("pair").hidden, true);
    const before=read();
    await element("approve-app").onclick();
    assert.deepEqual(read(),before);
    assert.deepEqual(phone.externalPages,[]);
    assert.equal(read().active,site);
    element("add-computer").onclick();
    await element("scan").onclick();
    assert.equal(phone.opened.length, 1);
    const opening = element("action").onclick();
    await flushMobile();
    assert.deepEqual(phone.opened.map(x => x.origin), [site, gaming]);
    phone.close({ manageConnection: true, theme: "ice#invalid", computerName:"Gaming PC" });
    await opening;
    await flushMobile();
    assert.equal(storage.get("vaenyx.theme"), "ice");
    assert.equal(element("host").textContent, "gaming.example.ts.net");
    assert.equal(storage.get("vaenyx.computerLabel."+gaming),"Gaming PC");
    assert.equal(element("computer-name").textContent,"Gaming PC");
    assert.equal(element("connection-details").open, false);
    element("saved-connections").children[0].onclick();
    await flushMobile();
    assert.equal(phone.opened[2].origin, site);
    phone.close({ manageConnection: true });
    await flushMobile();
    const again = await mobileHarness({ storage, nativeStore, available: url => !url.startsWith(gaming) });
    await flushMobile();
    assert.equal(again.opened[0].origin, site);
    again.close({ manageConnection: true });
    await flushMobile();
    const other = again.element("saved-connections").children[0];
    assert.equal(other.children[0].textContent,"Gaming PC");
    assert.match(other.children[1].textContent,/Unreachable/);
    other.onclick();
    await flushMobile();
    assert.equal(again.opened.length, 1);
    assert.match(again.element("status").textContent, /Offline/);
    assert.equal(read().active, site);
    await again.element("reset").onclick();
    assert.equal(storage.has("vaenyx.computerLabel."+gaming),false);
    assert.deepEqual(read(), { active: site, hosts: [{ origin: site, edition: "core" }] });
  });
}


for (const platform of ["android", "ios"]) {
  for (const appCode of [true, false]) {
    test(platform + " native menu preserves both computers after " + (appCode ? "App" : "Browser") + " scan", async () => {
      const other = "https://gaming.example.ts.net:10000";
      let code = appCode ? other.replace("https://", "vaenyx://add/") : other;
      let durable;
      const nativeStore = platform === "android" ? {
        loadConnections: async () => ({record:durable}),
        saveConnections: async ({record}) => { durable=record; },
      } : undefined;
      const storage = new Map([["vaenyx.computerLabel."+site,"Mini PC"],["vaenyx.computerLabel."+other,"Gaming PC"]]);
      const read = () => JSON.parse(durable ?? storage.get("vaenyx.connections.v2"));
      const phone = await mobileHarness({paired:site,nativeStore,storage,scanResult:()=>code});
      const e = phone.element;
      const select = async (pickerAction,target,computerName) => {
        phone.close({manageConnection:true,pickerAction,target,computerName});
        await flushMobile();
      };
      await flushMobile();
      await select("add");
      assert.equal(e("pair").hidden,false);
      await e("scan").onclick();
      assert.equal(e("host").textContent,other);
      assert.deepEqual(phone.requests,[site+"/v1/companion"]);
      void e("action").onclick();
      await flushMobile();
      assert.equal(read().active,other);
      assert.deepEqual(phone.opened.at(-1).computers,[
        {origin:other,name:"Gaming PC",core:true},{origin:site,name:"Mini PC",core:true}
      ]);
      await select("switch",site,"Office");
      assert.equal(read().active,site);
      assert.equal(phone.opened.at(-1).computers.find(c=>c.origin===other).name,"Office");
      assert.equal(phone.opened.at(-1).computers.find(c=>c.origin===site).name,"Mini PC");
      phone.document.hidden=true;
      await select("switch",other,"invalid\u202ePC");
      assert.equal(storage.get("vaenyx.computerLabel."+site),"Mini PC");
      assert.equal(read().active,site);
      phone.document.hidden=false;
      phone.listeners.get("visibilitychange")();
      await flushMobile();
      assert.deepEqual(phone.opened.map(x=>x.origin),[site,other,site,other]);
      assert.equal(read().active,other);
      await select("add");
      code = site+"/?connect="+"x".repeat(43);
      await e("scan").onclick();
      assert.match(e("status").textContent,/approval codes cannot add/);
      assert.equal(e("pair").hidden,false);
      assert.equal(read().active,other);
      code = site;
      await e("scan").onclick();
      e("cancel").onclick();
      assert.equal(read().active,other);
      const next=await mobileHarness({storage,nativeStore,available:url=>!url.startsWith(site)});
      await flushMobile();
      assert.equal(next.opened[0].origin,other);
      next.close({manageConnection:true,pickerAction:"switch",target:site});
      await flushMobile();
      assert.match(next.element("status").textContent,/Offline/);
      assert.equal(read().active,other);
      assert.equal(next.opened.length,1);
      assert.equal(read().hosts.length,2);
      for (const pickerAction of ["settings","switch"]) {
        const copy = await mobileHarness({storage,nativeStore});
        await flushMobile();
        copy.close({manageConnection:true,pickerAction,target:"https://foreign.example.ts.net"});
        await flushMobile();
        assert.equal(copy.element("connection-details").open,pickerAction==="settings");
        assert.equal(copy.requests.some(url=>url.includes("foreign")),false);
        assert.equal(read().active,other);
      }
    });
  }
}

test("camera codes contain one canonical Full address and nothing else", async () => {
  const { cameraOrigin } = await import("../src/connection.mjs");
  const link = "vaenyx://add/gaming.example.ts.net";
  assert.equal(cameraOrigin(link), "https://gaming.example.ts.net");
  assert.equal(cameraOrigin(link + ":10000"), "https://gaming.example.ts.net:10000");
  for (const suffix of ["/", ":8443", ":443", "?code=value", "#secret", "/approval", "@evil.ts.net", ".evil", "\n"]) {
    assert.equal(cameraOrigin(link + suffix), null);
  }
  const app = await mobileHarness({scanResult: () => link});
  await app.element("scan").onclick();
  assert.equal(app.requests.length, 0);
  app.element("cancel").onclick();
  assert.equal(app.requests.length, 0);
});

for (const warm of [false, true]) {
  test("confirmed system camera link preserves first PC, warm=" + warm, async () => {
    const gaming = "https://gaming.example.ts.net";
    let next = warm ? null : gaming;
    const camera = async () => { const origin = next; next = null; return {origin}; };
    const app = await mobileHarness({ paired: site, camera });
    await flushMobile();
    if (warm) {
      assert.equal(app.opened[0].origin, site);
      next = gaming;
      app.close({manageConnection:true});
      await flushMobile();
    }
    assert.equal(app.opened.at(-1).origin, gaming);
    next = gaming;
    app.close({manageConnection:true});
    await flushMobile();
    const record = JSON.parse(app.storage.get("vaenyx.connections.v2"));
    assert.deepEqual(record.hosts.map(host => host.origin), [gaming, site]);
    app.close({manageConnection:true});
    await flushMobile();
    app.element("saved-connections").children[0].onclick();
    await flushMobile();
    assert.equal(app.opened.at(-1).origin, site);
  });
}

test("an offline camera target never replaces a saved PC", async () => {
  const app = await mobileHarness({ paired: site, camera: async () => ({ origin:"https://offline.example.ts.net" }), available: () => false });
  await flushMobile();
  assert.equal(app.opened.length, 0);
  const again = await mobileHarness({storage:app.storage});
  await flushMobile();
  assert.equal(again.opened[0].origin, site);
});
