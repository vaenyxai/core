import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import process from "node:process";
import { problem } from "../relay-client/protocol.mjs";

const tools =
  process.env.VAENYX_LITE_TOOLS ||
  resolve(import.meta.dirname, "../..", "tools");
const exe = resolve(tools, "codex.exe");
export function available() {
  return binaryAvailable(exe);
}
function binaryAvailable(file, directory = tools) {
  try {
    return (
      process.platform === "win32" &&
      /^[a-z]:\\/i.test(directory) &&
      !lstatSync(directory).isSymbolicLink() &&
      lstatSync(file).isFile()
    );
  } catch {
    return false;
  }
}
export const off = [
  "shell_tool",
  "unified_exec",
  "shell_snapshot",
  "view_image",
  "apps",
  "plugins",
  "hooks",
  "multi_agent",
  "memories",
  "js_repl",
  "request_permissions_tool",
  "computer_use",
  "browser_use",
  "daemon_auto_start",
  "remote_plugin",
  "browser_use_external",
  "skill_mcp_dependency_install",
];
export function settings(search) {
  return [
    'cli_auth_credentials_store="ephemeral"',
    'forced_login_method="chatgpt"',
    'sandbox_mode="read-only"',
    'approval_policy="never"',
    'history.persistence="none"',
    "analytics.enabled=false",
    "project_doc_max_bytes=0",
    "features.code_mode.enabled=false",
    "mcp_servers={}",
    "skills.bundled.enabled=false",
    "skills.include_instructions=false",
    "memories.generate_memories=false",
    "memories.use_memories=false",
    "web_search=" + JSON.stringify(search ? "live" : "disabled"),
    ...off.map((name) => "features." + name + "=false"),
  ];
}
export function launch(search) {
  return isolated(settings(search));
}

// No URL, credentials from the machine, or additional flags are accepted
// from a caller. Only the isolated child receives this account's access token.
export function launchPlan(access, directory = tools) {
  if (typeof access !== "string" || !access) throw problem("codex_refused");
  return isolated(planSettings(), access, directory);
}
export function planSettings() {
  const key = "model_providers.openai_chatgpt_plan.";
  return [
    ...settings(false).filter(
      (flag) =>
        !flag.startsWith("forced_login_method=") &&
        !flag.startsWith("sandbox_mode="),
    ),
    'model_provider="openai_chatgpt_plan"',
    'default_permissions="vaenyx-isolated"',
    'permissions.vaenyx-isolated.filesystem={ ":workspace_roots" = "read" }',
    "permissions.vaenyx-isolated.network.enabled=false",
    key + 'name="ChatGPT plan"',
    key + 'base_url="https://api.openai.com/v1"',
    key + 'env_key="ACCESS_TOKEN"',
    key + 'wire_api="responses"',
    key + "requires_openai_auth=false",
    key + "supports_websockets=false",
    key + "request_max_retries=0",
    key + "stream_max_retries=0",
  ];
}
function isolated(flags, access, directory = tools) {
  const binary = access ? resolve(directory, "codex-plan.exe") : exe;
  if (!binaryAvailable(binary, directory)) throw problem("codex_missing");
  const root = mkdtempSync(resolve(tmpdir(), "vaenyx-lite-"));
  const cleanup = () => {
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* A locked temporary file must never lead to deleting a broader path. */
    }
  };
  try {
    const folder = (name) => {
      const path = resolve(root, name);
      mkdirSync(path, { mode: 0o700 });
      return path;
    };
    const cwd = folder("empty"),
      home = folder("home"),
      system = process.env.SystemRoot;
    const child = spawn(
      binary,
      [
        "app-server",
        "--listen",
        "stdio://",
        ...flags.flatMap((v) => ["-c", v]),
      ],
      {
        cwd,
        windowsHide: true,
        shell: false,
        stdio: ["pipe", "pipe", "ignore"],
        env: {
          ...(access ? { ACCESS_TOKEN: access } : {}),
          SYSTEMROOT: system,
          WINDIR: system,
          PATH: resolve(system, "System32"),
          CODEX_HOME: folder("codex"),
          USERPROFILE: home,
          HOME: home,
          APPDATA: folder("roaming"),
          LOCALAPPDATA: folder("local"),
          TMP: root,
          TEMP: root,
        },
      },
    );
    child.once("close", cleanup);
    return transport(child, cwd);
  } catch {
    cleanup();
    throw problem("codex_unavailable");
  }
}

// One private pipe per reviewed request. Never forward diagnostics or RPC data.
export function transport(child, cwd) {
  let serial = 0,
    pending,
    listener = null,
    buffer = "",
    stopped = false;
  function close(code = "codex_unavailable") {
    if (stopped) return;
    stopped = true;
    if (pending) {
      globalThis.clearTimeout(pending.timer);
      pending.reject(problem(code));
      pending = null;
    }
    listener?.(null, code);
    child.kill();
  }
  child.on("error", () => close()).on("close", () => close());
  child.stdin.on("error", () => close());
  child.stdout
    .on("error", () => close())
    .setEncoding("utf8")
    .on("data", (chunk) => {
      if (stopped) return;
      buffer += chunk;
      if (buffer.length > 2000000) return close();
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (stopped) return;
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.method && msg.id != null) return close("codex_tool_blocked");
          if (msg.method) {
            const item = msg.params?.item;
            if (
              item &&
              ![
                "userMessage",
                "agentMessage",
                "reasoning",
                "webSearch",
              ].includes(item.type)
            )
              return close("codex_tool_blocked");
            if (msg.method === "model/rerouted")
              return close("response_binding_mismatch");
            listener?.(msg);
          } else if (pending?.id === msg.id && pending) {
            const p = pending;
            pending = null;
            globalThis.clearTimeout(p.timer);
            if (msg.error || !msg.result) p.reject(problem("codex_refused"));
            else p.resolve(msg.result);
          } else return close();
        } catch {
          return close();
        }
      }
    });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");
  return {
    cwd,
    close,
    listen(fn) {
      listener = fn;
    },
    notify(method) {
      if (!stopped) send({ method, params: {} });
    },
    call(method, params = {}) {
      return new Promise((resolve, reject) => {
        if (stopped || pending) return reject(problem("codex_unavailable"));
        const id = ++serial;
        pending = {
          id,
          resolve,
          reject,
          timer: globalThis.setTimeout(() => close("codex_timeout"), 20000),
        };
        send({ id, method, params });
      });
    },
  };
}
