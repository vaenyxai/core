/* global document, window, URLSearchParams, location, history, URL, fetch, Option */
const el = (id) => document.getElementById(id);
const say = (s) => {
  el("status").textContent = s;
};
const { opener: peer } = window;
const params = new URLSearchParams(location.hash.slice(1));
const site = params.get("origin"),
  nonce = params.get("nonce");
history.replaceState(null, "", location.pathname);
const local =
  ["localhost", "127.0.0.1"].includes(location.hostname) &&
  location.protocol === "http:";
const valid =
  local &&
  peer &&
  site &&
  /^https:\/\//.test(site) &&
  URL.canParse(site) &&
  new URL(site).origin === site &&
  /^[a-f0-9]{32}$/.test(nonce || "");
let offer,
  port,
  submitting = false;
async function call(path, body) {
  const response = await fetch("/v1/owner-analysis/" + path, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Owner-Window": "1" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "LOCAL_REQUEST_FAILED");
  return result;
}
function finish(message) {
  port?.postMessage(message);
  port?.close();
  el("review").hidden = el("login").hidden = true;
  el("text").textContent = "";
  say(
    message.error
      ? "Stopped · " + message.error
      : "Done. Return to the requesting site to see the result.",
  );
  el("cancel").textContent = "Close";
  el("cancel").disabled = false;
  el("cancel").onclick = () => window.close();
}
async function prepare() {
  el("login").hidden = true;
  try {
    offer = await call("prepare", { origin: site });
    for (const c of offer.choices)
      el("profile").add(
        new Option(
          c.name + " · " + c.model + " · " + (c.effort || "default"),
          c.id,
        ),
      );
    say("Waiting for one request…");
    peer.postMessage({ type: "owner-ready", nonce }, site);
  } catch (e) {
    if (e.message === "OWNER_SIGN_IN_REQUIRED") {
      say("Sign in as Owner in User Mode on this computer. Then check again.");
      el("login").hidden = false;
    } else {
      say("Cannot prepare a local Codex request · " + e.message);
      peer.postMessage({ type: "owner-failed", nonce }, site);
    }
  }
}
function receive(e) {
  if (
    port ||
    !offer ||
    e.source !== peer ||
    e.origin !== site ||
    e.data?.nonce !== nonce ||
    e.data.type !== "owner-text" ||
    e.ports.length !== 1
  )
    return;
  const prompt = e.data.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000)
    return;
  port = e.ports[0];
  window.removeEventListener("message", receive);
  el("text").textContent = prompt;
  el("review").hidden = false;
  say("Only approve a site and profile you recognise.");
  el("profile").onchange = () => {
    el("run").disabled = !el("profile").value;
  };
  el("run").onclick = async (event) => {
    const profile = el("profile").value;
    if (!event.isTrusted || submitting || !profile || peer.closed) return;
    submitting = true;
    el("run").disabled = el("profile").disabled = el("cancel").disabled = true;
    say("Running Codex once…");
    try {
      finish({
        result: await call("run", {
          id: offer.id,
          origin: site,
          profile,
          prompt,
        }),
      });
    } catch (e) {
      finish({ error: e.message });
    }
  };
}
el("cancel").onclick = () => {
  port?.postMessage({ error: "CANCELLED" });
  window.close();
};
if (valid && params.get("mode") === "series") {
  const { startSeries } = await import("./owner-series.js");
  startSeries({
    peer,
    site,
    nonce,
    call,
    el,
    say,
    limit: params.get("limit") === "timed" ? "timed" : Number(params.get("limit")),
  });
} else if (!valid)
  say("Start this request from a supported HTTPS app on this computer.");
else {
  el("site").textContent = site;
  window.addEventListener("message", receive);
  el("retry").onclick = prepare;
  void prepare();
}
