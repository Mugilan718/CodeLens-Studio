/// <reference types="vite/client" />
import {
  compare,
  span,
  type Comparison,
  type Graph,
  type Snapshot,
  type Trace,
} from "../../packages/core/model";
import type { ImportedProject } from "./projectWorker";

export const webDemo = import.meta.env.MODE === "web-demo";

export type WebDemoData = {
  projects: Snapshot[];
  graphs: Record<string, Graph>;
  sessions: Trace[];
};

let demo: Promise<WebDemoData> | undefined;
let revision = 1;
let comparisons: Comparison[] = [];
const imported = new Set<string>();
const seenSpans = new Map<string, Set<string>>();

export const isImportedProject = (snapshot: string) => imported.has(snapshot);

export function receivePreviewSpans(
  data: WebDemoData,
  snapshot: string,
  input: unknown,
) {
  const project = data.projects.find((project) => project.id === snapshot);
  if (
    !project ||
    !imported.has(snapshot) ||
    !Array.isArray(input) ||
    input.length > 64
  )
    return;
  const graph = data.graphs[snapshot];
  const symbols = new Set(graph.nodes.map((item) => item.id));
  const ids = seenSpans.get(snapshot) ?? new Set<string>();
  seenSpans.set(snapshot, ids);
  for (const value of input) {
    const parsed = span.safeParse(value);
    if (!parsed.success) continue;
    const step = parsed.data;
    if (
      step.project !== project.project ||
      step.snapshot !== snapshot ||
      !symbols.has(step.symbol) ||
      ids.has(step.id) ||
      (step.kind === "action") === !!step.parent
    )
      continue;
    let trace = data.sessions.find(
      (trace) => trace.snapshot === snapshot && trace.id === step.trace,
    );
    if (!trace) {
      trace = { id: step.trace, snapshot, spans: [] };
      data.sessions.unshift(trace);
      const older = data.sessions
        .filter((trace) => trace.snapshot === snapshot)
        .slice(64);
      for (const removed of older) {
        data.sessions.splice(data.sessions.indexOf(removed), 1);
        for (const span of removed.spans) ids.delete(span.id);
        comparisons = comparisons.filter(
          (pair) => pair.a !== removed.id && pair.b !== removed.id,
        );
      }
    }
    if (trace.spans.length >= 128) continue;
    trace.spans.push(step);
    trace.spans.sort((a, b) => a.started - b.started);
    ids.add(step.id);
    comparisons = comparisons.filter(
      (pair) => pair.a !== trace.id && pair.b !== trace.id,
    );
    revision++;
  }
}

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
  if (resource === "import" && method === "POST") {
    const { snapshot, graph } = body as ImportedProject;
    data.projects.unshift(snapshot);
    data.graphs[snapshot.id] = graph;
    imported.add(snapshot.id);
    revision++;
    return snapshot;
  }
  if (resource === "preview-spans" && method === "POST") {
    receivePreviewSpans(data, id, body);
    return null;
  }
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
    for (const snapshot of snapshots) {
      delete data.graphs[snapshot];
      seenSpans.delete(snapshot);
      if (imported.delete(snapshot))
        void import("./projectClient").then(({ forgetProject }) =>
          forgetProject(snapshot),
        );
    }
    const removedTraces = data.sessions.filter(
      (trace) =>
        snapshots.has(trace.snapshot) ||
        (resource === "traces" && trace.id === id),
    );
    const removed = new Set(removedTraces.map((trace) => trace.id));
    data.sessions = data.sessions.filter((trace) => !removed.has(trace.id));
    for (const trace of removedTraces) {
      const ids = seenSpans.get(trace.snapshot);
      if (ids) for (const step of trace.spans) ids.delete(step.id);
    }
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
