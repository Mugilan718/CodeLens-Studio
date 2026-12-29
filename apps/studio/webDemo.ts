/// <reference types="vite/client" />
import {
  compare,
  type Comparison,
  type Graph,
  type Snapshot,
  type Trace,
} from "../../packages/core/model";

export const webDemo = import.meta.env.MODE === "web-demo";

export type WebDemoData = {
  projects: Snapshot[];
  graphs: Record<string, Graph>;
  sessions: Trace[];
};

let demo: Promise<WebDemoData> | undefined;
let revision = 1;
let comparisons: Comparison[] = [];

export async function webDemoRequest(
  route: string,
  body: unknown,
  method: string,
) {
  const data = await (demo ??= fetch(
    `${import.meta.env.BASE_URL}recordings.json`,
  )
    .then((response) => {
      if (!response.ok) throw Error("Could not load the demo recordings.");
      return response.json() as Promise<WebDemoData>;
    })
    .catch((error) => {
      demo = undefined;
      throw error;
    }));
  const [path, query] = route.split("?"),
    [resource, id] = path.split("/");
  if (resource === "state") {
    if (new URLSearchParams(query).get("since") === String(revision))
      return null;
    return {
      projects: [...data.projects],
      sessions: [...data.sessions],
      saved: [...comparisons],
      revision: String(revision),
    };
  }
  if (resource === "graph" && data.graphs[id]) return data.graphs[id];
  if (resource === "compare" && method === "POST") {
    const { a, b } = body as { a: string; b: string };
    const left = data.sessions.find((trace) => trace.id === a);
    const right = data.sessions.find((trace) => trace.id === b);
    if (
      !left ||
      !right ||
      a === b ||
      left.snapshot.slice(0, 36) !== right.snapshot.slice(0, 36)
    )
      throw Error("Choose different sessions in one project.");
    const existing = comparisons.find((pair) => pair.a === a && pair.b === b);
    if (existing) return existing;
    const pair = {
      id: crypto.randomUUID(),
      a,
      b,
      rows: compare(left.spans, right.spans),
    };
    comparisons.unshift(pair);
    revision++;
    return pair;
  }
  if (resource === "compare" && method === "GET") {
    const pair = comparisons.find((item) => item.id === id);
    if (pair) return pair;
  }
  if (resource === "replay" && method === "POST") {
    const source = data.sessions.find((trace) => trace.snapshot === id);
    if (!source)
      throw Error("No sample recording is available for this snapshot.");
    const trace = crypto.randomUUID();
    const ids = new Map(
      source.spans.map((span) => [span.id, crypto.randomUUID()]),
    );
    const elapsed = Date.now() - source.spans[0].started;
    data.sessions.unshift({
      id: trace,
      snapshot: id,
      spans: source.spans.map((span) => ({
        ...span,
        trace,
        id: ids.get(span.id)!,
        parent: span.parent ? ids.get(span.parent) : undefined,
        started: span.started + elapsed,
      })),
    });
    revision++;
    return { id: trace };
  }
  if (method === "DELETE") {
    const snapshots = new Set(
      data.projects
        .filter((item) =>
          resource === "snapshots"
            ? item.id === id
            : resource === "projects" && item.project === id,
        )
        .map((item) => item.id),
    );
    data.projects = data.projects.filter((item) => !snapshots.has(item.id));
    const removed = new Set(
      data.sessions
        .filter(
          (trace) =>
            snapshots.has(trace.snapshot) ||
            (resource === "traces" && trace.id === id),
        )
        .map((trace) => trace.id),
    );
    data.sessions = data.sessions.filter((trace) => !removed.has(trace.id));
    comparisons = comparisons.filter(
      (pair) =>
        !removed.has(pair.a) &&
        !removed.has(pair.b) &&
        !(resource === "comparisons" && pair.id === id),
    );
    revision++;
    return null;
  }
  throw Error("That operation is unavailable in the browser demo.");
}
