import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { apiModels } from "../relay-client/providers.mjs";
import { companyCatalogue, companyChannel, companyWorker } from "./company-api.mjs";
import { ephemeralEnvelope, providers as names, validControl } from "./company-route.mjs";
import { workChoices } from "./work-models.mjs";

const check = (ok) => { if (!ok) throw Error("company_unavailable"); };
const hash = value => createHash("sha256").update(value).digest("hex");
const failed = error => ({ ok: false, error });
const same = (a, b) => a && b && Object.keys(a).length === Object.keys(b).length &&
  names.every(p => a[p] === b[p]);
const id = x => typeof x === "string" && /^[\w.-]{1,100}$/.test(x);
const secret = key => typeof key === "string" && /^[!-~]{1,4096}$/.test(key);
const uuid = v => typeof v === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const rejected = /(?:^|[-_.])(?:embed(?:ding)?s?|moderation|whisper|image|video|tts|audio|realtime|transcribe|search|rerank|guard|dall-e|sora|deep-research|computer-use)(?:[-_.]|$)/i;
// Intersect the advertised IDs with documented Responses effort support.
// Unknown IDs keep their default. Listing is never task verification.
const levels = /^gpt-(?:5\.[1256]|5\.4(?:-mini|-nano)?|6-(?:sol|luna)|6\.1-(?:sol|terra)|6\.2-(?:astra|sol)|6\.3-astra)(?:-\d{4}-\d\d-\d\d)?$/;

function config(state, local) {
  const keys = {}, models = {}, versions = {}, efforts = {};
  let localBaseUrl;
  for (const [provider, entry] of Object.entries(state)) {
    check(names.includes(provider) && uuid(entry.version));
    versions[provider] = entry.version;
    models[provider] = entry.models;
    if (provider === "local") {
      check(local && entry.models.length === 1 && entry.models[0] === local.model);
      localBaseUrl = local.baseUrl;
    } else {
      check(secret(entry.key));
      keys[provider] = entry.key;
      if (provider === "openai")
        for (const m of entry.models) if (levels.test(m)) efforts[m] = ["low", "medium", "high"];
    }
  }
  return { keys, models, versions, efforts, localBaseUrl };
}

async function discover(provider, key, local, fetcher) {
  if (provider === "local") {
    check(local && await local.ready());
    return [local.model];
  }
  const rows = await apiModels(provider, { apiKey: key }, globalThis.AbortSignal.timeout(12000), fetcher);
  const selected = rows.filter(m => m.selectable && id(m.id) && !rejected.test(m.id) &&
    (!m.input.length || m.input.includes("text"))).map(m => m.id);
  check(selected.length);
  return workChoices(selected).map(m => m.id);
}

// store.read/write operate only on the machine's sealed company settings.
// Only one worker cycle or Owner change runs at a time. A failed or unknown
// control result never authorizes a speculative call or a second finish.
export function createCompanyHost({ binding, store, transport, providers = globalThis.fetch,
  local, now = Date.now }) {
  const send = companyChannel(binding, transport);
  const envelope = ephemeralEnvelope();
  const scope = hash(JSON.stringify([binding.origin, binding.company, binding.token]));
  let controlActive = false;
  let workerDone;
  let record, heartbeat;
  const online = () => heartbeat !== undefined && !record?.pending &&
    now() >= heartbeat && now() - heartbeat < 30000;
  function save(next) {
    store.write(next);
    record = next;
  }
  async function initialize() {
    if (record) return;
    const loaded = store.read();
    if (loaded !== null) {
      check(loaded.scope === scope && loaded.current);
      record = loaded;
      return;
    }
    // Never write new state for a revoked binding or silently replace a lost vault.
    const info = await send("inspect");
    check(info?.ok === true && info.versions === undefined);
    // Existing company-local installations have a single dedicated engine.
    const current = {};
    if (local) current.local = { version: randomUUID(), models: [local.model] };
    save({ scope, current });
  }
  function settle(accepted) {
    save({ scope, current: accepted ? record.pending.next : record.current });
  }
  async function reconcile() {
    const pending = record.pending;
    if (!pending) return;
    const info = await send("inspect");
    check(info?.ok === true);
    const accepted = info.lastControl === pending.hash;
    // A lost reply can precede a slow commit. Wait out the ticket to reject it.
    if (!accepted) check(now() > pending.until + 5000);
    check(same(info.versions, config(accepted ? pending.next : record.current, local).versions));
    settle(accepted);
    return accepted;
  }
  async function update(body) {
    const { ticket, operation, provider } = body;
    const proof = { ticket, operation, provider };
    const valid = answer => answer?.ok === true && Number.isSafeInteger(answer.expiresAt) &&
      answer.expiresAt > now() && answer.expiresAt <= now() + 65000;
    const claimed = await send("control", proof);
    if (!valid(claimed)) return failed("denied");
    if (provider === "local" && !local) return failed("local_unavailable");
    const before = record.current[provider];
    if (operation === "connect" ? !!before : !before) return failed("connection_changed");
    const next = { ...record.current };
    if (operation === "disconnect") delete next[provider];
    else {
      const changed = ["change", "connect"].includes(operation);
      let key;
      if (provider !== "local") {
        try { key = changed ? envelope.open(body) : before.key; }
        catch { return failed("invalid_key"); }
        if (!secret(key) || key === binding.token) return failed("invalid_key");
      }
      let models;
      try { models = await discover(provider, key, local, providers); }
      catch (error) {
        if (provider === "local") return failed("local_unavailable");
        return failed(/^RELAY_PROVIDER_HTTP_(401|403)$/.test(error?.message) ?
          "invalid_key" : "catalogue_unavailable");
      }
      if (operation !== "test") next[provider] = {
        version: changed ? randomUUID() : before.version, models, ...(key ? { key } : {}),
      };
    }
    const candidate = config(next, local);
    let catalogue;
    try { catalogue = companyCatalogue(candidate); }
    catch { return failed("catalogue_limit"); }
    const checked = await send("controlCheck", proof);
    if (!valid(checked) || checked.expiresAt !== claimed.expiresAt) return failed("denied");
    try { save({ ...record, pending: { hash: hash(ticket), until: checked.expiresAt, next } }); }
    catch { return failed("storage_unavailable"); }
    try {
      const result = await send("controlFinish", { ...proof, catalogue, versions: candidate.versions });
      if (result?.ok !== true || result.expiresAt !== checked.expiresAt) throw Error();
      settle(true);
    } catch (error) {
      // A definite refusal has not changed Suite. Keep the last active key.
      if ([400, 401, 403, 409, 422, 429].includes(error?.status)) {
        try { settle(false); return failed("denied"); }
        catch { return failed("storage_unavailable"); }
      }
      try { if (await reconcile()) return { ok: true }; } catch { /* pause until reconciled */ }
      return failed("outcome_unknown");
    }
    return { ok: true };
  }
  async function control(body) {
    if (!validControl(body)) return failed("denied");
    if (controlActive) return failed("busy");
    controlActive = true;
    try {
      // Let a short heartbeat finish. Never overlap a change with a live job.
      if (workerDone) {
        await Promise.race([workerDone, delay(2500, undefined, { ref: false })]);
        if (workerDone) return failed("busy");
      }
      await initialize();
      await reconcile();
      return await update(body);
    } catch { return failed(record?.pending ? "outcome_unknown" : "denied"); }
    finally { controlActive = false; }
  }
  async function next() {
    if (workerDone || controlActive) return false;
    const done = Promise.withResolvers();
    workerDone = done.promise;
    try {
      await initialize();
      await reconcile();
      const settings = config(record.current, local);
      if (settings.localBaseUrl) check(await local.ready());
      const worker = companyWorker({
        origin: binding.origin, company: binding.company, token: binding.token,
        ...settings, publicKey: envelope.publicKey,
      }, transport, (url, init) => {
        if (url === settings.localBaseUrl + "/chat/completions" && settings.localBaseUrl)
          return local.invoke(url, init);
        check(url.startsWith("https://"));
        return providers(url, init);
      });
      const started = now();
      const result = await worker();
      heartbeat = started;
      return result;
    } finally { workerDone = undefined; done.resolve(); }
  }
  return { control, next, online };
}
