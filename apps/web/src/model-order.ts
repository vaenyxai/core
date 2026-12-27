// Rank display choices only. Model IDs are not release timestamps. A version
// can be dotted, or hyphenated in Claude IDs. Ignore context and weight sizes.
function version(id: string) {
  const name = id.toLowerCase().split("/").pop()!.replace(/\[.*$/, "");
  const date = name.match(/(?:^|[-_])(20\d{2})-?(\d\d)-?(\d\d)(?=$|[-_:])/);
  const stem = date ? name.slice(0, date.index) : name;
  const match = stem.match(/(?:^|[-_:]|[a-z]v?)(\d{1,3}(?:\.\d+)*)(?=$|[-_:]|o(?:$|-))/);
  const parts = match ? match[1]!.split(".").map(Number) : [];
  if (match && parts.length === 1 && stem.startsWith("claude-")) {
    const minor = stem.slice((match.index ?? 0) + match[0].length).match(/^-(\d{1,2})(?=$|-)/);
    if (minor) parts.push(Number(minor[1]));
  }
  return { parts, date: date ? Number(date.slice(1).join("")) : 0 };
}

export function newestModels<T>(items: readonly T[], id: (item: T) => string): T[] {
  return items.map(item => ({ item, rank: version(id(item)) })).sort((a, b) => {
    const left = a.rank.parts;
    const right = b.rank.parts;
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const diff = (right[i] ?? 0) - (left[i] ?? 0);
      if (diff) return diff;
    }
    return b.rank.date - a.rank.date;
  }).map(entry => entry.item);
}
