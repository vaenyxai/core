// A deterministic, offline app-server double. No real SDK, CLI or network.
import { createInterface } from "node:readline";
import { settings } from "../../lite/codex-pipe.mjs";
import process from "node:process";

if (!process.send || process.env.NODE_ENV !== "test")
  throw Error("Test child only");
const config = { features: { code_mode: { enabled: false } } };
for (const flag of settings(false)) {
  const [name, raw] = flag.split("=");
  if (name.startsWith("features.")) {
    if (!name.includes("code_mode"))
      config.features[name.slice(9)] = JSON.parse(raw);
  } else config[name] = JSON.parse(raw);
}
const write = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const event = (method, params) => write({ method, params });
let signedIn = false;
let pending;
let quota = [10, 20];
const identity = {
  type: "chatgpt",
  email: "test-" + process.pid + "@example.invalid",
};
const lines = createInterface({ input: process.stdin });
lines.on("close", () => process.exit(0));
process.on("disconnect", () => process.exit(0));
process.on("message", (message) => {
  if (message.action === "approve") {
    signedIn = true;
    event("account/login/completed", { loginId: "same", success: true });
  }
  if (message.action === "quota") quota = message.value;
  if (message.action === "release" && pending) {
    event("item/completed", {
      threadId: "same",
      turnId: "same",
      item: {
        type: "agentMessage",
        text: pending,
      },
    });
    event("turn/completed", {
      threadId: "same",
      turn: { id: "same", status: "completed" },
    });
    pending = null;
  }
  if (message.action === "crash") process.exit(1);
  process.send({ ack: message.action });
});
lines.on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialized") return;
  // RPC, login, thread and turn IDs deliberately collide across workers.
  const responses = {
    initialize: {},
    "config/read": { config },
    "mcpServerStatus/list": { data: [] },
    "account/read": { account: signedIn ? identity : null },
    "account/login/start": {
      type: "chatgptDeviceCode",
      loginId: "same",
      verificationUrl: "https://auth.openai.com/codex/device",
      userCode: "DEMO-0000",
    },
    "model/list": { data: [{ model: "fictional-text" }] },
    "account/rateLimits/read": { windows: quota },
    "thread/start": {
      thread: { id: "same", ephemeral: true },
      approvalPolicy: "never",
      sandbox: { type: "readOnly", networkAccess: false },
      model: "fictional-text",
      modelProvider: "openai",
    },
    "turn/start": { turn: { id: "same" } },
  };
  if (!Object.hasOwn(responses, method)) process.exit(2);
  write({ id, result: responses[method] });
  if (method === "turn/start") {
    if (
      !signedIn ||
      pending ||
      params.model !== "fictional-text" ||
      params.threadId !== "same"
    )
      process.exit(3);
    const fixture = JSON.parse(params.input[0].text);
    pending = JSON.stringify({
      review: fixture.sample,
      source: fixture.source,
      worker: process.pid,
    });
    process.send({ started: true });
  }
});
