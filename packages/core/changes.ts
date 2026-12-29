import type { Graph, Item } from "./model";

function index(graph: Graph) {
  const files = new Map(
    Object.entries(graph.files).map(([p, text]) => [p, text.split("\n")]),
  );
  const items = new Map(graph.nodes.filter((n) => n.ref).map((n) => [n.id, n]));
  function excerpt(n: Item) {
    const r = n.ref!,
      lines = files.get(r.path)!;
    if (n.kind === "file") return graph.files[r.path];
    if (r.start === r.end)
      return lines[r.start - 1]?.slice(r.column, r.endColumn);
    return [
      lines[r.start - 1]?.slice(r.column),
      ...lines.slice(r.start, r.end - 1),
      lines[r.end - 1]?.slice(0, r.endColumn),
    ].join("\n");
  }
  return { items, excerpt };
}
export function changes(a: Graph, b: Graph) {
  const old = index(a),
    next = index(b);
  const rows: { id: string; before?: Item; after?: Item; state: string }[] = [];
  for (const id of new Set([...old.items.keys(), ...next.items.keys()])) {
    const before = old.items.get(id),
      after = next.items.get(id);
    if (before && after && old.excerpt(before) === next.excerpt(after))
      continue;
    rows.push({
      id,
      before,
      after,
      state: !before ? "added" : !after ? "removed" : "modified",
    });
  }
  return rows;
}
