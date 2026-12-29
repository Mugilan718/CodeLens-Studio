import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { analyze, redact } from "../packages/core/analyze";
import { Store } from "../packages/core/store";
import { span, assemble, compare, type Span } from "../packages/core/model";
import { browser } from "../packages/sdk/browser";
import { backend } from "../packages/sdk/server";
import express from "express";
import type { AddressInfo } from "node:net";
function fixture() {
  return fs.mkdtempSync(".data-test-");
}
const graph = analyze("examples/counter");
const db = new Store(":memory:");
const config = {
  ...db.save("counter", "counter", graph, "http://localhost:5173", "A"),
  collector: "http://127.0.0.1:1",
};
const root: Span = {
  schemaVersion: 1,
  trace: randomUUID(),
  id: randomUUID(),
  project: config.project,
  snapshot: config.snapshot,
  kind: "action",
  symbol: "Counter.jsx#Counter#advance",
  status: "ok",
  ms: 1,
  started: Date.now(),
};
function child(symbol = "math.js#increment"): Span {
  return {
    ...root,
    kind: "function",
    symbol,
    parent: root.id,
    id: randomUUID(),
  };
}
test("original sources, React handlers, routes, cross-file calls", () => {
  const node = graph.nodes.find((n) => n.id === root.symbol)!;
  assert.match(
    graph.files[node.ref!.path].split("\n")[node.ref!.start - 1],
    /function advance/,
  );
  assert(graph.edges.some((e) => e.kind === "handles" && e.to === node.id));
  assert(
    graph.edges.some((e) => e.from === node.id && e.to === "math.js#increment"),
  );
  const shop = analyze("examples/shop");
  assert(
    shop.nodes.some((n) => n.kind === "route" && n.label === "POST /api/cart"),
  );
});
test("index resolution, cycles, syntax gaps, ignores, changes and root boundary", () => {
  const dir = fixture(),
    app = path.join(dir, "app");
  fs.mkdirSync(path.join(app, "lib"), { recursive: true });
  fs.writeFileSync(path.join(dir, "outside.js"), "throw Error()");
  fs.symlinkSync(path.resolve(dir), path.join(app, "escape"), "junction");
  fs.writeFileSync(path.join(app, ".gitignore"), "private.js");
  for (const name of ["private.js", ".env.js"])
    fs.writeFileSync(path.join(app, name), "sensitive");
  fs.writeFileSync(
    path.join(app, "index.ts"),
    "import {f} from './lib';import './missing'; f(); dynamic();",
  );
  fs.writeFileSync(
    path.join(app, "lib/index.ts"),
    "import '../index';export function f(){}",
  );
  const g = analyze(app);
  assert.equal(Object.keys(g.files).length, 2);
  assert(g.edges.some((e) => e.to === "lib/index.ts#f"));
  assert(g.gaps.some((s) => s.includes("missing")));
  assert(g.gaps.some((s) => s.includes("unresolved call")));
  fs.appendFileSync(
    path.join(app, "index.ts"),
    "function another(){};const bad = ;",
  );
  const next = analyze(app);
  assert.notEqual(g.id, next.id);
  assert(next.nodes.some((n) => n.label === "another"));
  assert(next.gaps.some((s) => s.includes("parse error")));
  fs.unlinkSync(path.join(app, "escape"));
});
test("strict attributes, bounds, scope, rollback, deduplication", () => {
  for (const attrs of [
    { body: "x" },
    { headers: {} },
    { count: 99999 },
    { ms: -1 },
    { error: "secret" },
    { symbol: "x".repeat(301) },
  ])
    assert(!span.safeParse({ ...root, ...attrs }).success);
  assert.throws(() => db.ingest("wrong", undefined, [root]));
  assert.throws(() => db.ingest(config.token, "https://wrong.example", [root]));
  assert.throws(() =>
    db.ingest(config.token, undefined, [root, child("missing")]),
  );
  assert.throws(() => db.ingest(config.token, undefined, Array(65).fill(root)));
  assert.equal(db.state().sessions.length, 0);
  db.ingest(config.token, undefined, [root, root]);
  assert.equal(db.trace(root.trace).spans.length, 1);
  assert.throws(() => db.graph("../../outside"));
});
test("sensitive source patterns", () => {
  for (const s of [
    'password = "hidden"',
    'api_key: "hidden"',
    "https://user:hidden@example.org",
    "Bearer hidden12345",
    "-----BEGIN PRIVATE KEY-----\nhidden\n-----END PRIVATE KEY-----",
  ])
    assert(!redact(s).includes("hidden"));
});
test("alignment respects ancestry, repeated calls, moves, error and missing parents", () => {
  const a = child(),
    b = child(),
    c = child("other.js#increment");
  const flow = [root, a, b, c];
  assert(compare(flow, flow).every((r) => r.state === "unchanged"));
  assert.deepEqual(
    compare(flow, [root, a, c]).map((r) => r.state),
    ["unchanged", "unchanged", "removed", "unchanged"],
  );
  assert(compare([root, a], [root, c]).some((r) => r.state === "added"));
  assert(compare(flow, [root, c, a, b]).some((r) => r.state === "removed"));
  assert.equal(
    compare([root], [{ ...root, status: "error" }])[0].state,
    "modified",
  );
  assert(assemble([a]).partial);
  assert(assemble([root, { ...a, kind: "http-client" }]).partial);
  assert(
    compare(flow, [root, a, b, { ...c, parent: a.id }]).some(
      (r) => r.state === "added",
    ),
  );
});
test("persistent restart, immutable graph and deletion cascade", () => {
  const file = path.join(fixture(), "test.sqlite");
  let store = new Store(file);
  const conf = store.save("counter", "counter", graph, "", "A");
  const s = { ...root, project: conf.project, snapshot: conf.snapshot };
  const other = { ...s, id: randomUUID(), trace: randomUUID() };
  store.ingest(conf.token, undefined, [s, other]);
  store.diff(s.trace, other.trace);
  store.db.close();
  store = new Store(file);
  assert.equal(store.state().saved.length, 1);
  assert.equal(store.trace(s.trace).spans[0].id, s.id);
  assert.deepEqual(store.graph(s.snapshot).files, graph.files);
  store.db.prepare("DELETE FROM projects WHERE project=?").run(s.project);
  assert.equal(store.state().sessions.length + store.state().saved.length, 0);
  assert(fs.existsSync("examples/counter/math.js"));
  store.db.close();
});
test("collector outage preserves return, native promise identity and thrown errors", async () => {
  const action = browser(config, []);
  const promise = Promise.resolve(6);
  assert.equal(
    action(root.symbol, () => promise),
    promise,
  );
  assert.equal(
    action(root.symbol, (ctx) => ctx.run("f", () => 42)),
    42,
  );
  assert.throws(
    () =>
      action(root.symbol, () => {
        throw new RangeError("sensitive");
      }),
    RangeError,
  );
  await assert.rejects(
    action(root.symbol, async () => {
      throw Error("secret");
    }),
  );
  await wait(80);
});
test("overlapping Express requests retain separate async contexts and errors", async () => {
  const spans: Span[] = [];
  const receiver = express()
    .use(express.json())
    .post("/ingest", (req, res) => {
      spans.push(...req.body);
      res.sendStatus(204);
    })
    .listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => receiver.once("listening", resolve));
  const lens = backend(
    {
      ...config,
      collector: "http://127.0.0.1:" + (receiver.address() as AddressInfo).port,
    },
    { "GET /work": "route" },
  );
  const app = express().use(lens.middleware);
  app.get("/work", async (req, res) => {
    const slow = req.query.s === "1";
    await wait(slow ? 40 : 1);
    lens.run(slow ? "slow" : "fast", () => lens.output("count", slow ? 1 : 2));
    res.sendStatus(slow ? 400 : 200);
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const ids = [randomUUID(), randomUUID()];
    await Promise.all(
      ids.map((id, i) =>
        fetch(
          "http://127.0.0.1:" +
            (server.address() as AddressInfo).port +
            "/work?s=" +
            i,
          {
            headers: {
              "x-lens": [id, randomUUID(), config.snapshot].join("."),
            },
          },
        ),
      ),
    );
    for (let i = 0; i < 50 && spans.length < 4; i++) await wait(20);
    for (const [i, id] of ids.entries()) {
      const route = spans.find(
        (s) => s.trace === id && s.kind === "http-server",
      )!;
      assert.equal(route.count, i ? 1 : 2);
      assert.equal(route.status, i ? "error" : "ok");
      assert.equal(
        spans.find((s) => s.parent === route.id)?.symbol,
        i ? "slow" : "fast",
      );
    }
  } finally {
    server.close();
    receiver.close();
  }
});
