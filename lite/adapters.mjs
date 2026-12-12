import {
  createDirectClient,
  providers,
} from "../packages/relay-client/direct.mjs";
import { createRelayClient } from "../packages/relay-client/client.mjs";
import { requestJSON, problem } from "../packages/relay-client/protocol.mjs";

export const options = providers();
export const TEXT = "text_analysis",
  SEARCH = "web_search";
function requireValue(condition, code = "invalid_request") {
  if (!condition) throw problem(code);
}
export async function connect(draft, fetcher) {
  const { kind, key, provider, port, address, capability } = draft;
  requireValue([TEXT, SEARCH].includes(capability));
  requireValue(
    typeof key === "string" && key.length <= 8192 && !/[\r\n]/.test(key),
  );
  let models, run, engine, label;
  if (kind === "local") {
    requireValue(capability === TEXT, "RELAY_CAPABILITY_UNSUPPORTED");
    requireValue(Number.isInteger(port) && port > 1023 && port <= 65535);
    label = "127.0.0.1:" + port;
    engine = "local";
    const url = "http://" + label + "/v1/";
    const headers = key ? { authorization: "Bearer " + key } : {};
    const config = { fetcher, secret: key, limit: 1000000 };
    const catalogue = await requestJSON(url + "models", { headers }, config);
    models = catalogue.data?.map((row) => row.id);
    run = async (model, input) => {
      const body = JSON.stringify({
        model,
        stream: false,
        messages: [{ role: "user", content: input }],
      });
      const response = await requestJSON(
        url + "chat/completions",
        {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body,
        },
        { ...config, run: true, timeoutMs: 120000 },
      );
      const choice = response.choices?.[0];
      requireValue(
        choice?.finish_reason === "stop" && response.model === model,
        "response_binding_mismatch",
      );
      return {
        text: choice.message?.content,
        model,
        engine,
        model_reported_by_engine: true,
      };
    };
  } else if (kind === "api") {
    const p = options.find((item) => item.id === provider);
    requireValue(
      p?.capabilities.includes(capability),
      "RELAY_CAPABILITY_UNSUPPORTED",
    );
    label = p.name;
    engine = p.engine;
    const api = createDirectClient({ provider, apiKey: key, fetcher });
    models = (await api.models()).filter((m) => m.selectable).map((m) => m.id);
    run = (model, input) =>
      api.run({ engine, model, capability, prompt: input });
  } else {
    requireValue(
      kind === "relay" &&
        key &&
        /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(address),
    );
    const relay = createRelayClient({
      fetcher,
      connection: {
        read: async () => ({
          data: { connection: { relay_origin: address, token: key } },
        }),
      },
    });
    const selected = await relay.configuredSelection(capability);
    engine = selected.engine;
    requireValue(
      ["openai-cli", "claude-cli"].includes(engine),
      "subscription_required",
    );
    label = engine + " · " + address;
    models = [selected.model];
    run = async (model, input) => {
      const reply = await relay.runConfigured({
        task: "Vaenyx Lite",
        capability,
        routing_revision: selected.routing_revision,
        ...(capability === SEARCH ? { query: input } : { prompt: input }),
      });
      requireValue(
        reply.engine === engine && reply.requested_model === model,
        "response_binding_mismatch",
      );
      return reply;
    };
  }
  requireValue(
    Array.isArray(models) &&
      models.length &&
      models.every((m) => typeof m === "string" && m.trim() && m.length <= 160),
    "models_unavailable",
  );
  return {
    label,
    engine,
    capability,
    models: [...new Set(models)],
    async execute(model, input) {
      requireValue(models.includes(model));
      const reply = await run(model, input);
      requireValue(
        typeof reply.text === "string" &&
          reply.text.trim() &&
          reply.text.length <= 1000000,
        "invalid_response",
      );
      const results = capability === SEARCH ? reply.results : [];
      if (capability === SEARCH)
        requireValue(
          Array.isArray(results) &&
            results.length > 0 &&
            results.every((s) => /^https?:\/\//i.test(s.url)),
          "RELAY_VERIFIABLE_SOURCES_REQUIRED",
        );
      return {
        text: reply.text,
        engine,
        model: reply.model,
        requested_model: model,
        model_reported_by_engine: reply.model_reported_by_engine === true,
        results,
        citations: results.map((s) => s.url),
        fallback_occurred: false,
      };
    },
  };
}
