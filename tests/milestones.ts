import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { analyze } from "../packages/core/analyze";
import { changes } from "../packages/core/changes";
import type { Graph, Span, Trace } from "../packages/core/model";
import { retest } from "../packages/core/retest";
import { guide } from "../packages/core/guide";
import { transform } from "../packages/sdk/transform";
import { automatic } from "../packages/sdk/auto";
import { transformSync } from "esbuild";

test("Git metadata, tracked file and symbol changes, ignored external pointers", () => {
  const dir = mkdtempSync(".data-test-");
  const head = join(dir, ".git", "HEAD");
  mkdirSync(join(dir, ".git", "refs", "heads"), { recursive: true });
  writeFileSync(head, "ref: refs/heads/main");
  writeFileSync(join(dir, ".git", "refs", "heads", "main"), "a".repeat(40));
  const p = join(dir, "calc.ts");
  writeFileSync(p, "function calc(){return 1}\nfunction same(){return 3}");
  const a = analyze(dir);
  assert.equal(a.head, "a".repeat(40));
  writeFileSync(head, "b".repeat(40));
  writeFileSync(p, "function calc(){return 2}\nfunction same(){return 3}");
  const b = analyze(dir);
  assert.equal(b.head, "b".repeat(40));
  assert.deepEqual(
    changes(a, b).map((r) => r.id),
    ["calc.ts", "calc.ts#calc"],
  );
  writeFileSync(head, "ref: refs/heads/../../../outside");
  assert.equal(analyze(dir).head, undefined);
});

test("Retest ranks observed changes and distinguishes static paths and file-level edits", () => {
  const dir = mkdtempSync(".data-test-");
  writeFileSync(
    join(dir, "actions.ts"),
    `import { price, same } from "./price";
    export function checkout() { return price(); }
    export function browse() { return price(); }
    export function add() { return same(); }`,
  );
  const price = join(dir, "price.ts");
  const mode = join(dir, "mode.ts");
  writeFileSync(
    price,
    "export function price() { return 120; }\nexport function same() { return 0; }",
  );
  writeFileSync(
    mode,
    "const setting = 1;\nexport function read() { return setting; }",
  );
  const before = analyze(dir);
  writeFileSync(
    price,
    "export function price() { return 100; }\nexport function same() { return 0; }",
  );
  writeFileSync(
    mode,
    "const setting = 2;\nexport function read() { return setting; }",
  );
  const after = analyze(dir);
  const rows = changes(before, after);
  function record(
    graph: Graph,
    id: string,
    action: string,
    child?: string,
    parent = "root",
  ): Trace {
    const root: Span = {
      schemaVersion: 1,
      id: "root",
      trace: id,
      project: "sample",
      snapshot: graph.id,
      kind: "action",
      symbol: action,
      started: 1,
      ms: 1,
      status: "ok",
    };
    return {
      id,
      snapshot: graph.id,
      spans: child
        ? [
            root,
            { ...root, id: "child", kind: "function", parent, symbol: child },
          ]
        : [root],
    };
  }
  const baseline = record(
    before,
    "checkout-a",
    "actions.ts#checkout",
    "price.ts#price",
  );
  const browse = record(before, "browse-a", "actions.ts#browse");
  const read = record(before, "read-a", "mode.ts#read");
  const add = record(
    before,
    "add-a",
    "actions.ts#add",
    "price.ts#price",
    "missing-parent",
  );
  const waiting = retest(before, after, rows, [baseline, browse, read, add]);
  assert.equal(waiting.length, 4);
  const linked = waiting.filter((action) => action.evidence !== undefined);
  assert.deepEqual(
    linked.map(({ id, evidence }) => [id, evidence?.kind, evidence?.target.id]),
    [
      ["actions.ts#checkout", "observed", "price.ts#price"],
      ["actions.ts#browse", "dependency", "price.ts#price"],
      ["mode.ts#read", "file", "mode.ts"],
    ],
  );
  assert.deepEqual(
    linked[1].evidence?.path.map((edge) => edge.kind),
    ["calls"],
  );
  assert.equal(linked[0].candidate, undefined);
  assert.equal(linked[0].review.status, "pending");
  const candidate = record(
    after,
    "checkout-b",
    "actions.ts#checkout",
    "price.ts#price",
  );
  candidate.spans[0].ms = 50;
  const otherSnapshot = record(
    { ...after, id: "other" },
    "checkout-x",
    "actions.ts#checkout",
    "price.ts#price",
  );
  const paired = retest(before, after, rows, [
    otherSnapshot,
    candidate,
    baseline,
  ]);
  assert.equal(paired.length, 1);
  assert.equal(paired[0].baseline?.trace.id, baseline.id);
  assert.equal(paired[0].candidate?.trace.id, candidate.id);
  assert.equal(paired[0].review.status, "unchanged");

  const rerun = record(after, "checkout-b2", "actions.ts#checkout");
  rerun.spans[0].started = 2;
  const [latest] = retest(before, after, rows, [candidate, rerun, baseline]);
  assert.equal(latest.candidate?.trace.id, rerun.id);
  assert.equal(latest.evidence?.kind, "observed");
  assert(latest.review.status === "changed");
  assert.deepEqual(
    latest.review.changed.map(({ state }) => state),
    ["removed"],
  );
  assert.equal(latest.review.unchanged.length, 1);

  const partial = record(
    after,
    "checkout-b3",
    "actions.ts#checkout",
    "price.ts#price",
    "missing-parent",
  );
  partial.spans[0].started = 3;
  assert.deepEqual(
    retest(before, after, rows, [candidate, partial, baseline])[0].review,
    {
      status: "pending",
      reason: "Later recording is partial",
    },
  );
  partial.spans.push({
    ...partial.spans[0],
    id: "missing-parent",
    kind: "function",
    symbol: "actions.ts#browse",
    parent: "root",
  });
  assert.equal(
    retest(before, after, rows, [candidate, partial, baseline])[0].review
      .status,
    "changed",
  );
});
test("TypeScript references and local extends resolve aliases within the project", () => {
  const sandbox = mkdtempSync(".data-test-");
  const dir = join(sandbox, "app");
  for (const folder of ["src/tools", "src/alternate", "server", "config"])
    mkdirSync(join(dir, folder), { recursive: true });
  writeFileSync(
    join(dir, "tsconfig.json"),
    '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./server" }] }',
  );
  writeFileSync(
    join(dir, "tsconfig.app.json"),
    '{ "extends": "./config/aliases.json", "include": ["src"] }',
  );
  const aliases = join(dir, "config/aliases.json");
  const configure = (folder: string) =>
    writeFileSync(
      aliases,
      `{
    // Paths are relative to this inherited configuration.
    "compilerOptions": { "baseUrl": "../src", "paths": {
      "@/*": ["./not-here/*", "./*"],
      "@score": ["./${folder}/score.js"],
      "@outside": ["../../outside.ts"]
    } }
  }`,
    );
  configure("tools");
  writeFileSync(
    join(dir, "server/tsconfig.json"),
    '{ "extends": "../../outside.json", "include": ["*.ts"], "compilerOptions": { "paths": { "@score": ["./score"] } } }',
  );
  writeFileSync(
    join(sandbox, "outside.json"),
    '{ "compilerOptions": { "paths": { "@score": ["./outside"] } } }',
  );
  writeFileSync(
    join(sandbox, "outside.ts"),
    "export function score() { return 99; }",
  );
  writeFileSync(
    join(dir, "src/tools/score.ts"),
    "export function score() { return 1; }",
  );
  writeFileSync(
    join(dir, "src/alternate/score.ts"),
    "export function score() { return 2; }",
  );
  writeFileSync(
    join(dir, "src/tools/index.ts"),
    'export { score } from "./score";',
  );
  writeFileSync(
    join(dir, "server/score.ts"),
    "export function score() { return 3; }",
  );
  writeFileSync(
    join(dir, "server/index.ts"),
    'import { score } from "@score"; export function run() { return score(); }',
  );
  writeFileSync(
    join(dir, "src/App.tsx"),
    'import { score } from "@score"; import { score as barrel } from "@/tools"; import "@outside"; import "@/missing"; import "react"; export function App() { return <p>{score() + barrel()}</p>; }',
  );
  const graph = analyze(dir);
  const links = (from: string, kind: string, to: string) =>
    graph.edges.some((e) => e.from === from && e.kind === kind && e.to === to);
  assert(links("src/App.tsx", "imports", "src/tools/score.ts"));
  assert(links("src/App.tsx", "imports", "src/tools/index.ts"));
  assert(links("src/tools/index.ts", "imports", "src/tools/score.ts"));
  assert(links("src/App.tsx#App", "calls", "src/tools/score.ts#score"));
  assert(links("server/index.ts#run", "calls", "server/score.ts#score"));
  assert(links("src/App.tsx", "imports", "pkg:react"));
  assert(
    graph.gaps.some((message) =>
      message.includes("unresolved path alias @outside"),
    ),
  );
  assert(
    graph.gaps.some((message) =>
      message.includes("unresolved path alias @/missing"),
    ),
  );
  assert(!graph.nodes.some((node) => node.id.includes("outside")));
  assert.deepEqual(Object.keys(graph.configHashes ?? {}).sort(), [
    "config/aliases.json",
    "server/tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.json",
  ]);
  configure("alternate");
  const changed = analyze(dir);
  assert.notEqual(changed.id, graph.id);
  assert(
    changed.edges.some(
      (e) =>
        e.from === "src/App.tsx#App" && e.to === "src/alternate/score.ts#score",
    ),
  );
});
test("jsconfig baseUrl resolves local bare imports while ignored sources stay excluded", () => {
  const dir = mkdtempSync(".data-test-");
  mkdirSync(join(dir, "lib"));
  writeFileSync(
    join(dir, "jsconfig.json"),
    '{ "compilerOptions": { "baseUrl": "./lib" }, "include": ["**/*.js"] }',
  );
  writeFileSync(
    join(dir, "index.js"),
    'import { local } from "local"; import "private"; export const run = () => local();',
  );
  writeFileSync(join(dir, "lib/local.js"), "export function local() {}");
  writeFileSync(join(dir, "lib/private.js"), "export function hidden() {}");
  const graph = analyze(dir, ["lib/private.js"]);
  assert(
    graph.edges.some(
      (e) => e.from === "index.js#run" && e.to === "lib/local.js#local",
    ),
  );
  assert(!graph.nodes.some((item) => item.id === "lib/private.js"));
});
test("JSX syntax, source maps, shadowed fetch, custom props and generators", () => {
  const dir = mkdtempSync(".data-test-");
  const code = `function* skip(){yield 1}
function run(){return 4}
function View(){
 const fetch=(name:string)=>name
 return <><button onClick={()=>run()}/><button onMouseDown={()=>fetch("x")}/><button onClick={skip}/><Widget onClick={run}/></>
}`;
  writeFileSync(join(dir, "View.tsx"), code);
  const g = analyze(dir);
  const output = transform(code, "View.tsx", g)!;
  assert.equal(output.map.sourcesContent?.[0], code);
  assert(output.map.mappings.length > 0);
  assert.equal(output.code.match(/\.handler\(/g)?.length, 2);
  assert(!output.code.includes(".request("));
  assert(output.code.includes("onClick={skip}"));
  assert.match(output.code, /<Widget onClick=\{__codeLens\.prop\(/);
  transformSync(output.code, { loader: "tsx" });
});
test("automatic binding preserves this, all arguments, identity and sync and async failures", async () => {
  const api = automatic(
    {
      project: "p",
      snapshot: "s",
      token: "local",
      collector: "http://127.0.0.1:1",
    },
    [],
  );
  const fn = function (this: { n: number }, a: number, b: number) {
    return this.n + a + b;
  };
  const wrapped = api.handler("id", fn);
  assert.equal(wrapped, api.handler("id", fn));
  assert.equal(wrapped.call({ n: 1 }, 2, 3), 6);
  const promise = Promise.resolve(8);
  assert.equal(api.handler("p", () => promise)(), promise);
  assert.throws(
    api.handler("throw", () => {
      throw new TypeError();
    }),
    TypeError,
  );
  await assert.rejects(
    api.handler("reject", async () => {
      throw new Error();
    })(),
  );
  assert.equal(api.current(), undefined);
});
test("effect instrumentation follows React imports and JSX spreads support component props", () => {
  const dir = mkdtempSync(".data-test-");
  const code = `import {useEffect as observe} from "react";
import * as React from "react";
function View(props) {
  observe(() => {});
  React.useLayoutEffect(() => {});
  function Local(observe, React) {
    observe(() => {});
    React.useLayoutEffect(() => {});
  }
  return <><button {...props}/><Widget {...props}/></>;
}`;
  writeFileSync(join(dir, "View.tsx"), code);
  const result = transform(code, "View.tsx", analyze(dir))!;
  assert.equal(result.code.match(/\.effect\(/g)?.length, 2);
  assert.equal(result.code.match(/\.spread\(/g)?.length, 2);
  assert.match(
    result.code,
    /<Widget \{\.\.\.__codeLens\.spread\(.*props,true,/,
  );
  transformSync(result.code, { loader: "tsx" });
});
test("spread instrumentation reads enumerable props once and preserves non-handler values", () => {
  const api = automatic(
    {
      project: "p",
      snapshot: "s",
      token: "local",
      collector: "http://127.0.0.1:1",
    },
    [],
  );
  let reads = 0;
  const symbol = Symbol();
  const onClick = () => 7;
  const props = {
    get onClick() {
      reads++;
      return onClick;
    },
    onBlur: undefined,
    [symbol]: "metadata",
  };
  const spread = api.spread("spread", props);
  assert.equal(reads, 1);
  assert.equal(spread.onClick(), 7);
  assert.equal(reads, 1);
  assert.equal(spread.onBlur, undefined);
  assert.equal(spread[symbol], "metadata");
  const forwarded = api.prop("parent", onClick);
  assert.equal(api.prop("parent", onClick), forwarded);
  assert.equal(
    api.spread("child", { onClick: forwarded }, true).onClick,
    forwarded,
  );
  assert.equal(api.handler("button", forwarded), forwarded);
  assert.equal(forwarded(), 7);
  const submitProps = api.spread(
    "parent",
    { submit: onClick, ref: onClick },
    true,
  );
  assert.equal(submitProps.ref, onClick);
  assert.equal(submitProps.submit.name, onClick.name);
  assert.equal(submitProps.submit(), 7);
  assert.equal(api.prop("next", submitProps.submit, true), submitProps.submit);
  const domHandler = api.handler("button", submitProps.submit);
  assert.notEqual(domHandler, submitProps.submit);
  assert.equal(api.handler("other button", submitProps.submit), domHandler);
});
test("local model protocol accepts only ranked evidence IDs and falls back offline", async () => {
  let response = '{"ids":[0]}',
    payload = "";
  const app = express()
    .use(express.json())
    .post("/v1/chat/completions", (req, res) => {
      payload = JSON.stringify(req.body);
      res.json({ choices: [{ message: { content: response } }] });
    });
  const listener = app.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const service = {
    model: "protocol-test",
    url:
      "http://127.0.0.1:" +
      (listener.address() as AddressInfo).port +
      "/v1/chat/completions",
  };
  const g = analyze("examples/counter");
  const request = () => guide(g, "Counter.jsx#Counter#advance", service);
  try {
    const facts = await request();
    assert(facts?.[0].source.includes("Counter.jsx:"));
    assert(!payload.includes("setCount("));
    response = '{"ids":[123]}';
    assert.equal(await request(), undefined);
    response = '{"ids":[0],"claim":"invented"}';
    assert.equal(await request(), undefined);
  } finally {
    listener.close();
    await once(listener, "close");
  }
  assert.equal(await request(), undefined);
});
