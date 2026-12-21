import { problem } from "./protocol.mjs";

const kinds = new Map([
  ["text", "text_analysis"],
  ["vision", "vision_analysis"],
  ["reading", "document_analysis"],
  ["web", "web_search"],
  ...[
    "text_analysis",
    "structured_output",
    "vision_analysis",
    "document_analysis",
    "web_search",
  ].map((x) => [x, x]),
]);
export function capabilityFor(value) {
  if (!kinds.has(value)) throw problem("RELAY_CAPABILITY_UNSUPPORTED");
  return kinds.get(value);
}
export function keyFor(id) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,59}$/i.test(id))
    throw problem("invalid_job");
  return "job:" + id;
}
// Apps supply stable, non-personal IDs. The labels are local UI only.
export function assignments(jobs) {
  if (!Array.isArray(jobs)) throw problem("invalid_job");
  const all = new Map([
    ["default", { id: "default", capability: "text_analysis" }],
  ]);
  for (const { id, label, capability = "text_analysis" } of jobs) {
    keyFor(id);
    if (
      all.has(id) ||
      typeof label !== "string" ||
      !label.trim() ||
      label.length > 80
    )
      throw problem("invalid_job");
    all.set(id, {
      id,
      label: label.trim(),
      capability: capabilityFor(capability),
    });
  }
  const lookup = (job = "default") => {
    keyFor(job);
    if (all.size > 1 && !all.has(job)) throw problem("invalid_job");
    return all.get(job) ?? { id: job, capability: "text_analysis" };
  };
  function resolve(saved, route, job) {
    const definition = lookup(job),
      custom = saved.choices?.[keyFor(job)],
      app = saved.choices?.[keyFor("default")];
    const pick = custom ?? app;
    const current = pick ?? route.primary;
    const key = keyFor(job);
    const evidence = saved.jobTests?.[key];
    const last =
      evidence &&
      evidence.capability === definition.capability &&
      evidence.model === current?.model &&
      evidence.engine === current?.engine &&
      (!current?.effort || evidence.effort === current.effort)
        ? evidence
        : null;
    return {
      ...definition,
      follows: !custom,
      source: custom ? "choice" : app ? "app" : "vaenyx",
      model: current?.model ?? null,
      engine: pick?.engine ?? route.app_engine,
      effort: current?.effort,
      lastTest: last,
    };
  }
  return {
    lookup,
    resolve,
    infer: (task) => (all.size > 1 ? lookup(task).id : "default"),
    list: (saved, route) =>
      Array.from(all.keys(), (id) => resolve(saved, route, id)),
    validate(job, capability) {
      const definition = lookup(job);
      if (
        job !== "default" &&
        all.size > 1 &&
        capabilityFor(capability) !== definition.capability
      )
        throw problem("job_capability_mismatch");
    },
  };
}
export function checkProof(proof, choice, capability) {
  if (
    proof.status !== "ok" ||
    proof.capability !== capability ||
    proof.engine !== choice.engine ||
    proof.requested_model !== choice.model ||
    (choice.effort && proof.effort !== choice.effort)
  )
    throw problem("RELAY_MODEL_TEST_REQUIRED");
  return {
    engine: choice.engine,
    model: choice.model,
    capability,
    ...(proof.effort ? { effort: proof.effort } : {}),
    ...(Number.isFinite(Date.parse(proof.verified_at))
      ? { testedAt: proof.verified_at }
      : {}),
  };
}
