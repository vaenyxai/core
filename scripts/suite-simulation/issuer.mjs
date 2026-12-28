// In-memory synthetic issuer. Never send an authorization URL off-device.
import { generateKeyPairSync, sign, createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const kid = randomUUID(),
  key = publicKey.export({ format: "jwk" });
const encode = (data) =>
  Buffer.from(JSON.stringify(data)).toString("base64url");
const issuer = "https://auth.openai.com";
export async function rehearsal(startLocalPlan, options = {}) {
  const {
    owner = { company: "a", member: "b" },
    model = "fictional-text",
    hostId = "urn:uuid:" + randomUUID(),
    prior,
    expected = randomUUID(),
    subject = owner.member,
    current = () => true,
    change = {},
  } = options;
  let code = randomUUID(),
    registration = prior?.registration ?? randomUUID(),
    exchanges = 0;
  const attempt = await startLocalPlan({
    owner,
    hostId,
    prior,
    current,
    returnPort: options.returnPort,
    progress: options.progress,
    remember: options.remember,
    request: async (url, init) => {
      assert.equal(init.redirect, "error");
      const reply = (value) => new Response(JSON.stringify(value));
      if (url === issuer + "/.well-known/jwks.json")
        return reply({ keys: [{ kid, ...key }] });
      if (url === "https://api.openai.com/v1/models") {
        if (change.noModels) return reply({ models: [] });
        assert(init.headers.Authorization === "Bearer " + expected);
        assert.equal(init.cache, "no-store");
        assert.equal(init.credentials, "omit");
        assert.equal(init.method, "GET");
        if (change.catalogue) return reply({ models: await change.catalogue(owner) });
        return reply({
          models: [
            { slug: model, visibility: "list" },
            { slug: "hidden", visibility: "hide" },
          ],
        });
      }
      assert.equal(url, issuer + "/api/accounts/oauth/token");
      exchanges++;
      const form = init.body;
      assert.equal(form.get("client_id"), registration);
      assert.equal(form.get("redirect_uri"), p.get("redirect_uri"));
      assert.equal(form.get("code"), code);
      assert.equal(
        createHash("sha256")
          .update(form.get("code_verifier"))
          .digest("base64url"),
        p.get("code_challenge"),
      );
      const input =
        encode({ alg: "RS256", kid }) +
        "." +
        encode({
          iss: issuer,
          aud: change.stringAudience ? registration : [registration],
          nonce: p.get("nonce"),
          sub: subject,
          exp: Date.now() / 1000 + 60,
          ...change.claims,
        });
      const signature = sign(
        "RSA-SHA256",
        Buffer.from(input),
        privateKey,
      ).toString("base64url");
      return reply({
        access_token: expected,
        token_type: "Bearer",
        expires_in: 600,
        scope: "chatgpt.tokens.use.direct resource.invoke",
        id_token: input + "." + signature,
        ...change.token,
      });
    },
  });
  const p = new URL(attempt.url).searchParams;
  assert.equal(
    p.get("client_id"),
    prior?.registration ?? "dynamic_agent_client",
  );
  assert.equal(p.get("ext_agent_host_id"), hostId);
  assert.equal(p.get("agent_name_hint"), prior ? null : "Vaenyx");
  const callback = new URL(p.get("redirect_uri"));
  assert.equal(callback.hostname, "127.0.0.1");
  callback.search = new URLSearchParams({
    state: p.get("state"),
    client_id: registration,
    code,
  }).toString();
  return {
    ...attempt,
    callback,
    exchanges: () => exchanges,
    async approve() {
      const response = await fetch(callback);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert(!(await response.text()).includes(expected));
      return attempt.result;
    },
  };
}
