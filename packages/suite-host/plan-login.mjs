// Sign in with ChatGPT for a local agent. Only the trusted, local UI can
// start this flow. No remote redirects or client-supplied provider endpoints.
// See https://developers.openai.com/siwc/token-sharing-open-source/sign-in
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { Buffer } from "node:buffer";
import { createServer } from "node:http";
import { once } from "node:events";
import { URL, URLSearchParams } from "node:url";
import { visibleModels } from "./work-models.mjs";

const issuer = "https://auth.openai.com",
  resource = "https://api.openai.com/v1";
const random = () => randomBytes(32).toString("base64url");
// This closure has no access to the login response, identity token or
// verifier. It is held by this worker only, for the current grant lifetime.
const catalogueReader = (request, access) => async (signal) => {
  const response = await request(resource + "/models", {
    method: "GET",
    headers: { Authorization: "Bearer " + access },
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal,
  });
  check(response.ok && !response.redirected);
  return visibleModels(await response.json());
};
const subjectScope = "chatgpt.tokens.use.direct";
const check = (ok) => {
  if (!ok) throw Error("invalid_plan_authorization");
};
const id = (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(s);
const parse = (part) =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
async function identify(token, registration, nonce, keys) {
  check(typeof token === "string" && token.length <= 32000);
  const parts = token.split(".");
  check(parts.length === 3 && parts.every((s) => /^[\w-]+$/.test(s)));
  const [header, payload, signature] = parts;
  const h = parse(header);
  check(h.alg === "RS256" && id(h.kid) && !h.crit);
  const matches = keys.filter(
    (k) =>
      k.kid === h.kid &&
      k.kty === "RSA" &&
      (!k.alg || k.alg === "RS256") &&
      (!k.use || k.use === "sig"),
  );
  check(matches.length === 1);
  const key = createPublicKey({ key: matches[0], format: "jwk" });
  check(
    verify(
      "RSA-SHA256",
      Buffer.from(header + "." + payload),
      key,
      Buffer.from(signature, "base64url"),
    ),
  );
  const claims = parse(payload),
    now = Date.now() / 1000;
  // OpenAI also emits a one-element OIDC audience array. Only this
  // registration is trusted; never coerce objects or allow extra audiences.
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  check(
    audience.length === 1 &&
      audience[0] === registration &&
      (claims.azp === undefined || claims.azp === registration),
  );
  check(
    claims.iss === issuer &&
      claims.nonce === nonce &&
      Number.isFinite(claims.exp) &&
      claims.exp > now &&
      (claims.nbf === undefined ||
        (Number.isFinite(claims.nbf) && claims.nbf <= now)) &&
      typeof claims.sub === "string" &&
      claims.sub.length > 0,
  );
  return claims.sub;
}

// The stable host ID, seat and any prior registration come from the host,
// never from an App. Only one loopback callback is consumed per attempt.
// Credentials stay in this process. An expired grant requires fresh consent.
export async function startLocalPlan({
  owner,
  hostId,
  prior,
  current,
  returnPort,
  progress = () => {},
  remember,
  request = globalThis.fetch,
}) {
  if (returnPort !== undefined)
    check(
      Number.isSafeInteger(returnPort) &&
        returnPort >= 1024 &&
        returnPort <= 65535,
    );
  check(id(owner?.company) && id(owner.member) && current(owner) === true);
  check(
    /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      hostId,
    ),
  );
  if (prior)
    check(
      prior.company === owner.company &&
        prior.member === owner.member &&
        id(prior.registration) &&
        prior.registration !== "dynamic_agent_client" &&
        (prior.subject || /^[0-9a-f]{64}$/.test(prior.subjectFingerprint)) &&
        prior.hostId === hostId,
    );
  owner = Object.freeze({ company: owner.company, member: owner.member });
  if (prior)
    prior = Object.freeze({
      registration: prior.registration,
      subject: prior.subject,
      subjectFingerprint: prior.subjectFingerprint,
    });
  const state = random(),
    nonce = random(),
    verifier = random(),
    controller = new globalThis.AbortController();
  let complete,
    used = false,
    finished = false;
  let origin, redirect, timer;
  const result = new Promise((resolve) => {
    complete = resolve;
  });
  const stop = (value) => {
    if (finished) return;
    finished = true;
    globalThis.clearTimeout(timer);
    controller.abort();
    server.close();
    complete(value);
  };
  const server = createServer({ maxHeaderSize: 16000 }, async (req, res) => {
    const end = (code, msg) => {
      const back = used && returnPort && (code === 200 || code === 403);
      if (back) {
        res.setHeader("Location", "http://127.0.0.1:" + returnPort + "/");
        code = 303;
      }
      res.writeHead(code, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'",
        Connection: "close",
      });
      res.end(msg);
    };
    if (
      !origin ||
      used ||
      finished ||
      req.method !== "GET" ||
      req.headers.host !== origin.host ||
      !req.url.startsWith("/auth/callback?")
    )
      return end(400, "Invalid request.");
    const p = new URL(req.url, origin).searchParams;
    if (p.getAll("state").length !== 1 || p.get("state") !== state)
      return end(400, "Invalid request.");
    used = true;
    try {
      check(
        !p.has("error") &&
          p.getAll("code").length === 1 &&
          p.get("code") &&
          p.getAll("client_id").length <= 1 &&
          (!p.has("iss") ||
            (p.getAll("iss").length === 1 && p.get("iss") === issuer)),
      );
      const registration = p.get("client_id") ?? prior?.registration;
      check(
        id(registration) &&
          registration !== "dynamic_agent_client" &&
          (!prior || prior.registration === registration),
      );
      const json = async (url, options) => {
        check(!finished && current(owner) === true);
        const response = await request(url, {
          ...options,
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
        });
        check(response.ok);
        return response.json();
      };
      progress("exchange");
      const issued = Date.now();
      const token = await json(issuer + "/api/accounts/oauth/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: registration,
          code: p.get("code"),
          redirect_uri: redirect,
          code_verifier: verifier,
          resource,
        }),
      });
      check(
        typeof token.scope === "string" &&
          token.token_type?.toLowerCase() === "bearer" &&
          Number.isSafeInteger(token.expires_in) &&
          token.expires_in > 0 &&
          typeof token.access_token === "string" &&
          !!token.access_token,
      );
      progress("permission");
      const scopes = token.scope.split(/\s+/);
      check(
        scopes.includes(subjectScope) && scopes.includes("resource.invoke"),
      );
      progress("identity");
      const { keys } = await json(issuer + "/.well-known/jwks.json");
      const subject = await identify(token.id_token, registration, nonce, keys);
      progress("account");
      check(
        !prior ||
          (prior.subjectFingerprint
            ? createHash("sha256")
                .update(JSON.stringify([hostId, subject]))
                .digest("hex") === prior.subjectFingerprint
            : subject === prior.subject),
      );
      if (!prior && remember) {
        progress("binding");
        check(!finished && current(owner) === true);
        check(
          (await remember({ ...owner, subject, registration, hostId })) ===
            true,
        );
      }
      progress("catalogue");
      check(!finished && current(owner) === true);
      const readModels = catalogueReader(request, token.access_token);
      const models = await readModels(controller.signal);
      const expires = issued + Math.min(3600, token.expires_in) * 1000;
      check(
        !finished &&
          models.length &&
          current(owner) === true &&
          expires > Date.now(),
      );
      progress("worker");
      end(200, "Authorized. Return to Vaenyx to test your model.");
      stop({
        company: owner.company,
        member: owner.member,
        hostId,
        registration,
        subject,
        scopes,
        access: token.access_token,
        models,
        readModels,
        expires,
      });
    } catch {
      end(403, "Sign-in was not completed. Return to Vaenyx.");
      stop(null);
    }
  });
  server.requestTimeout = 15000;
  server.setTimeout(60000, (s) => s.destroy());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = new URL("http://127.0.0.1:" + server.address().port);
  redirect = origin.origin + "/auth/callback";
  timer = globalThis.setTimeout(() => stop(null), 300000);
  const url = new URL(issuer + "/api/accounts/authorize");
  url.search = new URLSearchParams({
    client_id: prior?.registration ?? "dynamic_agent_client",
    ...(!prior ? { agent_name_hint: "Vaenyx" } : {}),
    ext_agent_host_id: hostId,
    response_type: "code",
    redirect_uri: redirect,
    scope:
      "openid profile email offline_access resource.invoke " + subjectScope,
    resource,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return { url: url.href, cancel: () => stop(null), result };
}
