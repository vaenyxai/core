import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import process from "node:process";
import { isIP } from "node:net";
import { problem } from "../packages/relay-client/protocol.mjs";
const execute = promisify(execFile);
const target = "http://127.0.0.1:3195";
const requireValue = (ok, code = "phone_identity_required") => {
  if (!ok) throw problem(code);
};
function binary() {
  requireValue(
    process.platform === "win32" && process.env.ProgramFiles,
    "tailscale_unavailable",
  );
  return resolve(process.env.ProgramFiles, "Tailscale", "tailscale.exe");
}
const cli = {
  async json(args) {
    try {
      const { stdout } = await execute(binary(), args, {
        windowsHide: true,
        shell: false,
        timeout: 4000,
        maxBuffer: 1500000,
      });
      return JSON.parse(stdout);
    } catch {
      throw problem("tailscale_unavailable");
    }
  },
  serve(args) {
    return spawn(binary(), args, {
      windowsHide: true,
      shell: false,
      stdio: "ignore",
    });
  },
};
const status = ["serve", "status", "--json"];
function inspect(config) {
  const root = config ?? {};
  requireValue(
    typeof root === "object" && !Array.isArray(root),
    "tailscale_unavailable",
  );
  requireValue(
    Object.keys(root).every((name) =>
      [
        "TCP",
        "Web",
        "AllowFunnel",
        "Foreground",
        "Services",
        "ETag",
        "Funnel",
      ].includes(name),
    ) && !root.Funnel,
    "tailscale_unavailable",
  );
  const entries = [
    root,
    ...Object.values(root.Foreground ?? {}),
    ...Object.values(root.Services ?? {}),
  ];
  return entries.filter(
    (item) =>
      Object.hasOwn(item.TCP ?? {}, "8443") ||
      [
        ...Object.keys(item.Web ?? {}),
        ...Object.keys(item.AllowFunnel ?? {}),
      ].some((h) => h.endsWith(":8443")),
  );
}
export function exactRoute(config, host) {
  const matching = inspect(config);
  if (matching.length !== 1) return false;
  const [row] = matching;
  const handlers = row.Web?.[host]?.Handlers;
  const proxy = handlers?.["/"]?.Proxy;
  return (
    Object.values(config?.Foreground ?? {}).includes(row) &&
    Object.keys(row.Web ?? {}).length === 1 &&
    row.TCP?.["8443"]?.HTTPS === true &&
    !Object.entries(row.AllowFunnel ?? {}).some(
      ([key, value]) => key.endsWith(":8443") && value,
    ) &&
    handlers &&
    Object.keys(handlers).length === 1 &&
    (proxy === target || proxy === target + "/")
  );
}
async function self(cli) {
  const s = await cli.json(["status", "--json", "--peers=false"]);
  const me = s?.Self,
    id = me?.UserID;
  const login = s?.User?.[id]?.LoginName,
    dns = me?.DNSName?.replace(/\.$/, "");
  requireValue(
    s.BackendState === "Running" &&
      me?.Online === true &&
      !me.Tags?.length &&
      Number.isSafeInteger(id) &&
      id > 0 &&
      typeof login === "string" &&
      /^[\x21-\x7e]{1,180}$/.test(login) &&
      /^[a-z\d-]{1,63}\.[a-z\d-]{1,63}\.ts\.net$/.test(dns),
    "tailscale_sign_in",
  );
  requireValue(s.CertDomains?.includes(dns), "tailscale_https_required");
  return { host: dns + ":8443", id, login };
}
export async function preflight(agent = cli) {
  const me = await self(agent);
  requireValue(!inspect(await agent.json(status)).length, "phone_port_busy");
  return me;
}
export async function peer(agent, owner, headers) {
  const ip = headers["x-forwarded-for"];
  requireValue(
    headers["x-forwarded-proto"] === "https" &&
      headers["x-forwarded-host"] === owner.host &&
      headers["tailscale-user-login"] === owner.login &&
      isIP(ip) &&
      (/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip) ||
        /^fd7a:115c:a1e0:/i.test(ip)),
  );
  const info = await agent.json(["whois", "--json", ip]);
  const node = info?.Node;
  requireValue(
    node &&
      node.User === owner.id &&
      info.UserProfile?.ID === owner.id &&
      info.UserProfile.LoginName === owner.login &&
      !node.Tags?.length &&
      !node.Sharer &&
      Number.isSafeInteger(node.ID) &&
      node.ID > 0 &&
      !node.Expired &&
      node.Addresses?.some((a) => a === ip + (isIP(ip) === 4 ? "/32" : "/128")),
  );
  const device = node.Name?.replace(/\.$/, "");
  requireValue(
    /^[a-z\d-]{1,63}\.[a-z\d-]{1,63}\.ts\.net$/.test(device) &&
      device + ":8443" !== owner.host,
  );
  return { node: String(node.ID), device };
}
export function openRoute({ owner, agent = cli, onStop }) {
  const child = agent.serve(["serve", "--https=8443", target]);
  let closed = false,
    checking = false;
  const close = () => {
    if (closed) return;
    closed = true;
    globalThis.clearInterval(poll);
    process.off("exit", close);
    if (child.exitCode == null) child.kill();
    onStop();
  };
  const poll = globalThis.setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      const current = await self(agent);
      if (
        current.id !== owner.id ||
        current.login !== owner.login ||
        current.host !== owner.host ||
        !exactRoute(await agent.json(status), owner.host)
      )
        close();
    } catch {
      close();
    } finally {
      checking = false;
    }
  }, 15000);
  poll.unref();
  child.once("error", close).once("exit", close);
  process.once("exit", close);
  return {
    close,
    async ready() {
      for (let i = 0; i < 10 && !closed; i++) {
        const config = await agent.json(status);
        if (!closed && exactRoute(config, owner.host)) return;
        if (inspect(config).length) break;
        await new Promise((resolve) => globalThis.setTimeout(resolve, 300));
      }
      throw problem("phone_serve_failed");
    },
    async authorize(headers) {
      requireValue(!closed);
      const result = await peer(agent, owner, headers);
      requireValue(!closed);
      return result;
    },
  };
}
