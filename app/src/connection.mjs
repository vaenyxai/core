// Accept the HTTPS origin printed by Phone Access. Never accept pasted
// credentials, a deep link, or an arbitrary URL disguised as a QR code.
export function phoneOrigin(raw) {
  if (typeof raw !== "string") return null;
  const match = /^https:\/\/([a-z0-9-]{1,63})\.([a-z0-9-]{1,63})\.ts\.net(?::(443|8443|10000))?\/?$/i.exec(raw.trim());
  if (!match || match.slice(1, 3).some(label => /^-|-$/.test(label))) return null;
  const port = match[3] && match[3] !== "443" ? ":" + match[3] : "";
  return "https://" + match[1].toLowerCase() + "." + match[2].toLowerCase() + ".ts.net" + port;
}

export function cameraOrigin(link) {
  if (typeof link !== "string" || !link.startsWith("vaenyx://add/")) return null;
  const address = "https://" + link.slice("vaenyx://add/".length);
  return phoneOrigin(address) === address && !address.endsWith(":8443") ? address : null;
}

// A separate short-lived approval QR may never add or switch a computer.
// Only a canonical request on the already confirmed Full host is eligible.
export function approvalRequest(raw, paired) {
  if (typeof raw !== "string" || !paired || phoneOrigin(paired) !== paired) return null;
  const prefix = paired + "/?connect=";
  if (!raw.startsWith(prefix)) return null;
  const id = raw.slice(prefix.length);
  return id.length === 43 && /^[a-zA-Z0-9_-]+$/.test(id) ? prefix + id : null;
}

// Only store confirmed addresses and display hints. Probe the selected address
// again before opening it. Never restore a grant or trust a cached edition.
const connectionsKey = "vaenyx.connections.v2";
const legacyKey = "vaenyx.origin.v1";

export function readConnections(storage) {
  const raw = storage.getItem(connectionsKey);
  if (raw == null) {
    const active = phoneOrigin(storage.getItem(legacyKey));
    return { active, hosts: active ? [{ origin: active, edition: null }] : [] };
  }
  return decodeConnections(raw);
}

function decodeConnections(raw) {
  const record = JSON.parse(raw);
  const hosts = [];
  for (const entry of Array.isArray(record?.hosts) ? record.hosts : []) {
    const origin = phoneOrigin(entry?.origin);
    if (!origin || hosts.some(host => host.origin === origin)) continue;
    const edition = ["core", "lite", "legacy"].includes(entry.edition) ? entry.edition : null;
    hosts.push({ origin, edition });
  }
  const active = hosts.find(host => host.origin === record.active)?.origin ?? null;
  return { active, hosts };
}

// Android WebView storage can lag behind process termination. Use a durable
// native write and use the old WebView record only on the first migration.
export async function loadConnections(nativeStore, storage) {
  if (!nativeStore) return readConnections(storage);
  const { record } = await nativeStore.loadConnections();
  if (record != null) return decodeConnections(record);
  const prior = readConnections(storage);
  if (prior.hosts.length) await writeConnections(storage, prior.active, prior.hosts, nativeStore);
  return prior;
}

export async function writeConnections(storage, active, hosts, nativeStore) {
  const record = JSON.stringify({ active, hosts });
  if (nativeStore) {
    await nativeStore.saveConnections({ record });
    try {
      storage.removeItem(connectionsKey);
      storage.removeItem(legacyKey);
    } catch { /* The native record is authoritative, even when empty. */ }
    return;
  }
  storage.setItem(connectionsKey, record);
  storage.removeItem(legacyKey);
}

export async function probe(raw, request) {
  const origin = phoneOrigin(raw);
  if (!origin) throw Error("invalid");
  const get = async path => {
    const target = origin + path;
    const response = await request({
      url: target, method: "GET", responseType: "text", disableRedirects: true,
      connectTimeout: 4500, readTimeout: 4500, headers: { Accept: "application/json", "Cache-Control": "no-store" },
    });
    if (response.url !== target) throw Error("unrecognized");
    if (response.status === 200 && typeof response.data === "string") {
      if (response.data.length > 4096) throw Error("unrecognized");
      try { return { ...response, data: JSON.parse(response.data) }; }
      catch { throw Error("unrecognized"); }
    }
    return response;
  };
  const response = await get("/v1/companion");
  if (response.status === 404) {
    const health = await get("/health");
    if (health.status === 200 && health.data?.status === "ok") return { origin, edition: "legacy" };
  }
  const data = response.data;
  if (response.status !== 200 || data?.product !== "Vaenyx" ||
      !["core", "lite"].includes(data.edition) || typeof data.version !== "string"
      || !/^\d+\.\d+\.\d+\.\d+(-dev)?$/.test(data.version)) throw Error("unrecognized");
  return {
    origin, edition: data.edition, version: data.version,
    connectionMenu: data.edition === "core" && data.connectionMenu === true,
  };
}
