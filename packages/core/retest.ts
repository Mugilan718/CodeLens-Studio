import type { changes } from "./changes";
import {
  assemble,
  compareRows,
  type Edge,
  type Graph,
  type Item,
  type Trace,
} from "./model";

type Evidence = {
  kind: "observed" | "dependency" | "file";
  snapshot: string;
  target: Item;
  path: Edge[];
};

const priority: Record<Evidence["kind"], number> = {
  observed: 3,
  dependency: 2,
  file: 1,
};
const runtimeEdges = new Set([
  "calls",
  "handles",
  "possible request",
  "schedules",
  "binds event",
  "registers effect",
  "may return cleanup",
  "references callback",
  "renders",
  "passes callback prop",
  "passes render callback",
  "spreads callback props",
  "spreads event props",
  "spreads render callbacks",
]);

function evidenceForSnapshot(graph: Graph, changed: Item[]) {
  const symbols = new Map(
    changed
      .filter((item) => item.kind !== "file")
      .map((item) => [item.id, item]),
  );
  const symbolFiles = new Set(
    [...symbols.values()].map((item) => item.ref!.path),
  );
  const files = new Map(
    changed
      .filter((item) => item.kind === "file" && !symbolFiles.has(item.id))
      .map((item) => [item.id, item]),
  );
  const byId = new Map(graph.nodes.map((item) => [item.id, item]));
  const incoming = new Map<string, Edge[]>();
  for (const edge of graph.edges) {
    if (!runtimeEdges.has(edge.kind)) continue;
    const list = incoming.get(edge.to);
    if (list) list.push(edge);
    else incoming.set(edge.to, [edge]);
  }

  // Walk backwards from every changed symbol to find the nearest change for each caller.
  const steps = new Map<string, Edge>();
  const queue = [...symbols.keys()].map((id) => ({ id, depth: 0 }));
  for (const { id, depth } of queue) {
    if (depth === 12) continue;
    for (const edge of incoming.get(id) ?? []) {
      if (symbols.has(edge.from) || steps.has(edge.from)) continue;
      steps.set(edge.from, edge);
      queue.push({ id: edge.from, depth: depth + 1 });
    }
  }
  const cache = new Map<string, Evidence | undefined>();
  return (id: string) => {
    if (cache.has(id)) return cache.get(id);
    const observed = symbols.get(id);
    let evidence: Evidence | undefined;
    if (observed) {
      evidence = {
        kind: "observed",
        snapshot: graph.id,
        target: observed,
        path: [],
      };
    } else if (steps.has(id)) {
      const path: Edge[] = [];
      let next = id;
      for (let edge = steps.get(next); edge; edge = steps.get(next)) {
        path.push(edge);
        next = edge.to;
      }
      evidence = {
        kind: "dependency",
        snapshot: graph.id,
        target: symbols.get(next)!,
        path,
      };
    } else {
      const file = byId.get(id)?.ref?.path;
      const target = file && files.get(file);
      if (target)
        evidence = { kind: "file", snapshot: graph.id, target, path: [] };
    }
    cache.set(id, evidence);
    return evidence;
  };
}

type Recording = { trace: Trace; started: number };
type Action = {
  id: string;
  baseline?: Recording;
  candidate?: Recording;
  evidence?: Evidence;
};

const rank = (evidence?: Evidence) => (evidence ? priority[evidence.kind] : 0);

function review({ baseline, candidate }: Action) {
  if (!baseline || !candidate)
    return {
      status: "pending",
      reason: baseline
        ? "Waiting for a later recording"
        : "Earlier recording unavailable",
    } as const;
  const earlier = assemble(baseline.trace.spans);
  const later = assemble(candidate.trace.spans);
  if (earlier.partial || later.partial)
    return {
      status: "pending",
      reason:
        earlier.partial && later.partial
          ? "Both recordings are partial"
          : earlier.partial
            ? "Earlier recording is partial"
            : "Later recording is partial",
    } as const;
  const rows = compareRows(earlier.rows, later.rows);
  const changed = rows.filter((row) => row.state !== "unchanged");
  const unchanged = rows.filter((row) => row.state === "unchanged");
  return {
    status: changed.length ? "changed" : "unchanged",
    changed,
    unchanged,
  } as const;
}

export function retest(
  before: Graph,
  after: Graph,
  rows: ReturnType<typeof changes>,
  traces: Trace[],
) {
  const beforeEvidence = evidenceForSnapshot(
    before,
    rows.flatMap((row) => (row.before ? [row.before] : [])),
  );
  const afterEvidence = evidenceForSnapshot(
    after,
    rows.flatMap((row) => (row.after ? [row.after] : [])),
  );
  const actions = new Map<string, Action>();
  for (const trace of traces) {
    if (trace.snapshot !== before.id && trace.snapshot !== after.id) continue;
    const roots = trace.spans.filter(
      (span) => span.kind === "action" && !span.parent,
    );
    if (roots.length !== 1) continue;
    const root = roots[0];
    const earlier = trace.snapshot === before.id;
    const findEvidence = earlier ? beforeEvidence : afterEvidence;
    // In partially captured traces, count only spans connected to the action.
    const children = new Map<string, typeof trace.spans>();
    for (const span of trace.spans) {
      if (!span.parent) continue;
      const list = children.get(span.parent);
      if (list) list.push(span);
      else children.set(span.parent, [span]);
    }
    const connected = new Set([root]);
    let evidence: Evidence | undefined;
    for (const span of connected) {
      const match = findEvidence(span.symbol);
      if (rank(match) > rank(evidence)) evidence = match;
      if (evidence?.kind === "observed") break;
      for (const child of children.get(span.id) ?? []) connected.add(child);
    }
    const action = actions.get(root.symbol) ?? { id: root.symbol };
    // Evidence stays available when the latest rerun takes a different path.
    if (
      rank(evidence) > rank(action.evidence) ||
      (evidence &&
        earlier &&
        action.evidence?.snapshot !== before.id &&
        rank(evidence) === rank(action.evidence))
    )
      action.evidence = evidence;
    const side = earlier ? "baseline" : "candidate";
    const existing = action[side];
    if (!existing || root.started > existing.started)
      action[side] = { trace, started: root.started };
    actions.set(root.symbol, action);
  }

  const byEvidence = [...actions.values()].sort(
    (a, b) => rank(b.evidence) - rank(a.evidence) || a.id.localeCompare(b.id),
  );
  return byEvidence.map((action) => ({ ...action, review: review(action) }));
}
