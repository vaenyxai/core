// One member's visible ChatGPT plan models. Listing never invokes a turn.
// Treat purpose hints as preferences, never as evidence of model capability.
const modelId = (value) =>
  typeof value === "string" && /^[\w.-]{1,160}$/.test(value);
const textModel = (id) =>
  !/(?:^|[-_.])(?:image|audio|video|whisper|tts|realtime|embeddings?|moderation)(?:$|[-_.])/i.test(id);

export function visibleModels(data) {
  if (!Array.isArray(data?.models)) throw Error("invalid_catalogue");
  const ids = new Set();
  for (const row of data.models) {
    if (row?.visibility === "list" && modelId(row.slug)) ids.add(row.slug);
  }
  const visible = [...ids].filter(textModel);
  if (!visible.length) throw Error("empty_catalogue");
  return visible;
}

const version = (id) => {
  const match = /^gpt-(\d{1,2})(?:\.(\d{1,3}))?(?:[-_]|$)/i.exec(id);
  return match ? Number(match[1]) * 1000 + Number(match[2] || 0) : 0;
};
const quick = (id) =>
  /(?:^|[-_.])(?:mini|nano|lite|fast|spark|flash)(?:[-_.]|$)/i.test(id);
const premium = (id) => /(?:^|[-_.])pro(?:[-_.]|$)/i.test(id);

export function workChoices(models) {
  // Keep the provider's order within a generation. Only compare numbered
  // releases within the same family, not dates or unrelated model names.
  const ordered = models.filter(textModel);
  const numbered = ordered
    .filter(version)
    .sort((a, b) => version(b) - version(a));
  let index = 0;
  const ids = ordered.map((id) => (version(id) ? numbered[index++] : id));
  if (!ids.length) throw Error("no_text_models");
  const standard = ids.find((id) => !quick(id) && !premium(id));
  const balanced = standard || ids[0];
  const picks = {
    fast: ids.find(quick) || balanced,
    balanced,
    quality: ids.find((id) => !quick(id)) || balanced,
  };
  return ids.map((id) => ({
    id,
    display_name: id,
    selectable: true,
    efforts: [],
    recommended_for: Object.keys(picks).filter((key) => picks[key] === id),
  }));
}
