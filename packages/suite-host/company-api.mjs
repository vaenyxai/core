import { invokeApi, apiModelHonoured } from "../relay-client/providers.mjs";
import { ApiRelayError } from "../relay-client/provider-wire.mjs";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

export const companyTasks = Object.freeze([
  { app: "mail", task: "classify" }, { app: "mail", task: "reply" }, { app: "estimate", task: "textIn" },
  { app: "files", task: "document-type", trigger: "manual" },
  { app: "flow", task: "voice-rules", trigger: "manual" },
  { app: "flow", task: "todo-task-match", trigger: "manual" },
].map(t => Object.freeze(t)));
const names = ["openai", "anthropic", "gemini"];
const clean = (s) => typeof s === "string" && /^[a-zA-Z0-9._-]{1,100}$/.test(s);
function check(ok) {
  if (!ok) throw Error("company_api_unavailable");
}

// Only the bound host contacts Suite. The caller never supplies a destination.
export function companyChannel({ origin, company, token }, transport = globalThis.fetch) {
  const url = new globalThis.URL(origin);
  check(url.protocol === "https:" && url.origin === origin && clean(company));
  check(typeof token === "string" && /^[\w-]{43}$/.test(token));
  return async function send(action, value = {}) {
    const response = await transport(origin + "/api/integration/company-ai", {
      method: "POST", redirect: "error", cache: "no-store", credentials: "omit",
      signal: globalThis.AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ action, company, ...value }),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw Object.assign(Error("company_api_unavailable"), { status: response.status });
    }
    return response.json();
  };
}

export function companyCatalogue(config) {
  const { keys = {}, models, localBaseUrl, efforts = {} } = config;
  if (localBaseUrl) check(/^http:\/\/127\.0\.0\.1:(?:11434|1234|18473)\/v1$/.test(localBaseUrl));
  const catalogue = [];
  for (const provider of names) {
    if (!Object.hasOwn(keys, provider)) continue;
    check(typeof keys[provider] === "string" && keys[provider].trim() &&
      Array.isArray(models[provider]) && models[provider].length > 0);
    for (const model of models[provider]) {
      check(clean(model) && !catalogue.some(m => m.provider === provider && m.model === model));
      catalogue.push({ provider, model });
      const levels = provider === "openai" && Object.hasOwn(efforts, model) ? efforts[model] : [];
      check(Array.isArray(levels));
      for (const effort of levels) {
        check(["low", "medium", "high"].includes(effort) && !catalogue.some(m => m.model === model && m.provider === provider && m.effort === effort));
        catalogue.push({ provider, model, effort });
      }
    }
  }
  if (localBaseUrl) {
    check(Array.isArray(models.local) && models.local.length > 0);
    for (const model of models.local) {
      check(typeof model === "string" && /^[\w.:-]{1,100}$/.test(model) && !catalogue.some(m => m.provider === "local" && m.model === model));
      catalogue.push({ provider: "local", model });
    }
  }
  check(catalogue.length <= 256);
  return catalogue;
}

// Keep the local model's JSON fields within the receiving app's contract.
// No sample answers, rewriting of responses, or second inference.
function taskText(job) {
  const { app, provider, task, prompt } = job;
  if (provider !== "local" || app !== "flow") return prompt;
  const format = task === "voice-rules" ? [
    "Return exactly one JSON object with rules (array) and summary (one short sentence).",
    "For each rule use exactly three strings: when = the spoken phrase, intent = the exact action identifier from the request, note = a few words about the correction.",
    "Put the command words in when, never in intent. Keep each string under 80 characters.",
  ] : [
    "Return exactly one JSON object with taskId (string), confidence (number from 0 to 1) and reason (string).",
    "For reason give just two or three keywords, under 40 characters. Do not write a sentence.",
  ];
  return [prompt, ...format].join("\n");
}

// The original standalone worker retains its configuration and wire format.
export function companyWorker(config, transport = globalThis.fetch, providers = globalThis.fetch) {
  const { company, keys = {}, localBaseUrl, versions, publicKey } = config;
  const send = companyChannel(config, transport);
  const catalogue = companyCatalogue(config);
  const registration = { catalogue };
  if (versions && publicKey) {
    check(Object.keys(versions).every(p => catalogue.some(m => m.provider === p)));
    check(catalogue.every(m => Object.hasOwn(versions, m.provider)));
    Object.assign(registration, { versions, publicKey });
  } else check(catalogue.length > 0 && catalogue.length <= 30);
  return async function next() {
    const { job } = await send("take", registration);
    if (!job) return false;
    const { id, provider, model, prompt, task, app, capability, effort } = job;
    const allowedTask = companyTasks.find(t => t.app === app && t.task === task);
    check(job.company === company && clean(id) && allowedTask);
    check(allowedTask.trigger ? job.trigger === "manual" : job.trigger === undefined || job.trigger === "manual");
    check(Object.keys(job).every(k => ["company", "id", "provider", "model", "prompt", "task",
      "app", "capability", "effort", "trigger"].includes(k)));
    check(app !== "estimate" || prompt?.length <= 16000);
    check(capability === "structured_output" && typeof prompt === "string" && prompt.trim() && prompt.length <= 64000);
    check(catalogue.some(m => m.provider === provider && m.model === model && m.effort === effort));
    const binding = { id, provider, model, task, app, effort };
    const { allowed } = await send("start", binding);
    check(allowed === true);
    let result;
    try {
      const value = await invokeApi(provider, provider === "local" ? { baseUrl: localBaseUrl } : { apiKey: keys[provider] }, {
        capability, model, effort, prompt: taskText(job), files: [], requirements: { max_output_tokens: 2048 },
      }, globalThis.AbortSignal.timeout(45000), providers);
      check(value.model && apiModelHonoured(provider, model, value.model));
      check(value.text?.trim() && value.text.length <= 24000);
      JSON.parse(value.text);
      const u = value.usage;
      const input = u.input_tokens ?? u.promptTokenCount ?? u.prompt_tokens;
      const output = u.output_tokens ?? u.candidatesTokenCount ?? u.completion_tokens;
      result = { text: value.text, actual: value.model, usage: {
        input: Number.isSafeInteger(input) && input >= 0 ? input : null,
        output: Number.isSafeInteger(output) && output >= 0 ? output : null,
      }};
    } catch (error) {
      // A failed parse or lost response can still have incurred usage.
      const refused = error instanceof ApiRelayError &&
        /^RELAY_PROVIDER_HTTP_(400|401|403|404|413|422|429)$/.test(error.message);
      result = { failed: true, ...(provider === "local" || refused ? { unbilled: true } : {}) };
    }
    await send("finish", { ...binding, ...result });
    return true;
  };
}

if (globalThis.process.argv[1] && import.meta.url === pathToFileURL(globalThis.process.argv[1]).href) {
  try {
    const file = globalThis.process.env.VAENYX_COMPANY_API_CONFIG;
    check(file && !file.includes(".env"));
    const next = companyWorker(JSON.parse(readFileSync(file, "utf8")));
    for (;;) {
      try {
        if (!(await next())) await sleep(2500);
      } catch {
        globalThis.console.error("Company API connection unavailable. Waiting before checking for new work.");
        await sleep(15000);
      }
    }
  } catch {
    globalThis.console.error("Company API configuration unavailable.");
    globalThis.process.exitCode = 1;
  }
}
