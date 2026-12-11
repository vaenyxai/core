/* global window, document, Option */
// Only a dedicated, short-lived MessagePort stays open. Every server request
// still consumes a fresh one-use offer bound to this local Owner and profile.
export function startSeries({ peer, site, nonce, limit, call, el, say }) {
  const timed = limit === "timed";
  const count = () => (timed ? String(used) : used + " / " + limit);
  if (!timed && (!Number.isInteger(limit) || limit < 1 || limit > 32))
    return say("Invalid request limit.");
  const profile = el("profile"),
    run = el("run"),
    cancel = el("cancel");
  document.querySelector("h1").textContent = "Review A Limited Session";
  el("site").textContent = site;
  el("review").querySelector("p").textContent =
    "Allow this site to send up to " +
    limit +
    " text requests to your personal Codex for 45 minutes. Each answer returns to this site. No tools, files or paid fallback. Keep both windows open. Stop prevents the next call.";
  el("review").querySelector("details").hidden = true;
  run.textContent = "Allow Up To " + limit + " Calls";
  if (timed) {
    document.querySelector("h1").textContent = "Review A Timed Session";
    el("review").querySelector("p").textContent =
      "Allow this site to send text to your personal Codex for 45 minutes with no call limit. Each answer returns to this site. No tools, files or paid fallback. Keep both windows open. Stop prevents the next call.";
    run.textContent = "Allow For 45 Minutes";
  }
  let offer,
    chosen,
    port,
    expiry,
    used = 0,
    busy = false,
    finished = false;
  function stop(error) {
    if (finished) return;
    finished = true;
    window.clearInterval(timer);
    window.removeEventListener("message", bind);
    port?.postMessage({ type: "end", error });
    port?.close();
    el("review").hidden = el("login").hidden = true;
    say((error || "Session finished") + " · " + count());
    cancel.textContent = "Close";
    cancel.onclick = () => window.close();
  }
  const timer = window.setInterval(() => {
    if (peer.closed || (expiry && Date.now() >= expiry && !busy))
      stop("Session ended");
  }, 1000);
  cancel.onclick = () => {
    if (!port) peer.postMessage({ type: "series-cancel", nonce }, site);
    stop("Stopped");
  };
  async function prepare() {
    el("login").hidden = true;
    try {
      offer = await call("prepare", { origin: site });
      if (finished) return;
      for (const c of offer.choices)
        profile.add(
          new Option(
            c.name + " · " + c.model + " · " + (c.effort || "default"),
            c.id,
          ),
        );
      el("review").hidden = false;
      say("Check the website and select its matching App profile.");
    } catch (e) {
      if (e.message === "OWNER_SIGN_IN_REQUIRED") {
        say("Sign in as Owner in User Mode on this computer.");
        el("login").hidden = false;
      } else {
        peer.postMessage({ type: "series-cancel", nonce }, site);
        stop(e.message);
      }
    }
  }
  el("retry").onclick = prepare;
  profile.onchange = () => {
    run.disabled = !profile.value;
  };
  run.onclick = (e) => {
    if (!e.isTrusted || chosen || finished || peer.closed) return;
    chosen = offer.choices.find((c) => c.id === profile.value);
    if (!chosen) return;
    expiry = Date.now() + 45 * 60000;
    profile.disabled = run.disabled = true;
    cancel.textContent = "Stop";
    say("Waiting for the requesting site…");
    window.addEventListener("message", bind);
    peer.postMessage(
      {
        type: "series-ready",
        nonce,
        model: chosen.model,
        effort: chosen.effort,
        name: chosen.name,
        limit,
        expiresAt: expiry,
      },
      site,
    );
  };
  function bind(e) {
    if (
      finished ||
      port ||
      e.source !== peer ||
      e.origin !== site ||
      e.data?.type !== "series-port" ||
      e.data.nonce !== nonce ||
      e.ports.length !== 1
    )
      return;
    window.removeEventListener("message", bind);
    port = e.ports[0];
    port.onmessage = async ({ data }) => {
      if (finished) return;
      if (data?.type === "end") return stop();
      if (
        busy ||
        (!timed && used >= limit) ||
        peer.closed ||
        Date.now() >= expiry ||
        data?.seq !== used + 1 ||
        typeof data.prompt !== "string" ||
        !data.prompt.trim() ||
        data.prompt.length > 12000
      )
        return stop("Session stopped");
      busy = true;
      try {
        const fresh = await call("prepare", { origin: site });
        if (finished) return;
        if (
          peer.closed ||
          Date.now() >= expiry ||
          !fresh.choices.some(
            (c) =>
              c.id === chosen.id &&
              c.name === chosen.name &&
              c.model === chosen.model &&
              c.effort === chosen.effort &&
              c.revision === chosen.revision,
          )
        )
          return stop("Profile changed or session expired");
        used++;
        say("Running " + count() + " · " + chosen.model);
        const result = await call("run", {
          id: fresh.id,
          origin: site,
          profile: chosen.id,
          prompt: data.prompt,
        });
        if (finished) return;
        port.postMessage({ type: "result", seq: used, result });
        say("Completed " + count());
        if (used === limit) stop();
      } catch (e) {
        stop(e.message);
      } finally {
        busy = false;
      }
    };
    port.postMessage({ type: "bound" });
  }
  void prepare();
}
