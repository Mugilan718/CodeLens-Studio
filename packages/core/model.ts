import { z } from "zod";
export type Ref = {
  path: string;
  start: number;
  end: number;
  column: number;
  endColumn: number;
};
export type Item = {
  id: string;
  label: string;
  kind: string;
  ref?: Ref;
  classRef?: Ref;
  method?: boolean;
};
export type Edge = {
  from: string;
  to: string;
  kind: string;
  inferred: boolean;
  ref: Ref;
};
export type Graph = {
  id: string;
  files: Record<string, string>;
  sourceColumnsPreserved?: boolean;
  head?: string;
  hashes: Record<string, string>;
  configHashes?: Record<string, string>;
  fetches: { owner: string; ref: Ref }[];
  effects?: { ref: Ref; setup: string; cleanup: string }[];
  asyncCalls?: {
    ref: Ref;
    method?: "then" | "catch" | "finally";
    callbacks: string[];
  }[];
  stack: string;
  nodes: Item[];
  edges: Edge[];
  gaps: string[];
};
const uuid = z.string().uuid();
export const span = z.strictObject({
  schemaVersion: z.literal(1),
  trace: uuid,
  id: uuid,
  parent: uuid.optional(),
  project: z.string().max(40),
  snapshot: z.string().max(64),
  kind: z.enum(["action", "function", "http-client", "http-server"]),
  symbol: z.string().min(1).max(300),
  started: z.number().int().positive(),
  ms: z.number().min(0).max(86400000),
  status: z.enum(["ok", "error", "incomplete"]),
  error: z
    .enum(["Exception", "TypeError", "RangeError", "Rejected"])
    .optional(),
  http: z.number().int().min(100).max(599).optional(),
  total: z.number().int().nonnegative().max(1e8).optional(),
  count: z.number().int().nonnegative().max(10000).optional(),
});
export type Span = z.infer<typeof span>;
export type Snapshot = {
  head?: string;
  project: string;
  id: string;
  name: string;
  version: string;
  url: string;
  time: number;
  recording: number;
  files: number;
  stack: string;
};
export type Trace = { id: string; snapshot: string; spans: Span[] };
export function assemble(spans: Span[]) {
  const rows: { s: Span; depth: number; key: string }[] = [],
    seen = new Set<string>(),
    counts = new Map<string, number>();
  let partial = spans.filter((s) => s.kind === "action").length !== 1;
  function visit(s: Span, depth: number, path: string) {
    if (seen.has(s.id)) return;
    seen.add(s.id);
    const base = path + JSON.stringify([s.kind, s.symbol]),
      n = counts.get(base) || 0;
    counts.set(base, n + 1);
    const key = base + "#" + n;
    rows.push({ s, depth, key });
    const kids = spans.filter((k) => k.parent === s.id);
    if (
      s.status === "incomplete" ||
      (s.kind === "http-client" && !kids.some((k) => k.kind === "http-server"))
    )
      partial = true;
    kids.forEach((k) => visit(k, depth + 1, key));
  }
  spans.filter((s) => !s.parent).forEach((s) => visit(s, 0, ""));
  for (const s of spans)
    if (!seen.has(s.id)) {
      partial = true;
      visit(s, 0, "orphan");
    }
  return { rows, partial };
}
export function compare(a: Span[], b: Span[]) {
  return compareRows(assemble(a).rows, assemble(b).rows);
}
export function compareRows(
  x: ReturnType<typeof assemble>["rows"],
  y: ReturnType<typeof assemble>["rows"],
) {
  const table = Array.from(
    { length: x.length + 1 },
    () => new Uint16Array(y.length + 1),
  );
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      table[i][j] =
        x[i].key === y[j].key
          ? 1 + table[i + 1][j + 1]
          : Math.max(table[i + 1][j], table[i][j + 1]);
  let i = 0,
    j = 0;
  const result: { left?: Span; right?: Span; state: string }[] = [];
  while (i < x.length || j < y.length) {
    if (x[i] && y[j] && x[i].key === y[j].key) {
      const left = x[i++].s,
        right = y[j++].s;
      const changed = (
        ["status", "error", "http", "total", "count"] as const
      ).some((k) => left[k] !== right[k]);
      result.push({ left, right, state: changed ? "modified" : "unchanged" });
    } else if (!y[j] || (x[i] && table[i + 1][j] >= table[i][j + 1]))
      result.push({ left: x[i++].s, state: "removed" });
    else result.push({ right: y[j++].s, state: "added" });
  }
  return result;
}
export type Comparison = {
  id: string;
  a: string;
  b: string;
  rows: ReturnType<typeof compare>;
};
