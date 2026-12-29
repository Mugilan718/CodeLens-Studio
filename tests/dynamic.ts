import { chromium } from "playwright";
import express from "express";
import { createServer } from "vite";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { codeLensExpress } from "../packages/sdk/express";
import { assemble, type Trace } from "../packages/core/model";
import { orderSpans } from "../apps/studio/traceOrder";
import { routes } from "./fixtures/dispatch/routes";

const port = Number(process.env.TEST_PORT || 4850) + 8;
const origin = (offset: number) => "http://127.0.0.1:" + (port + offset);
const scratch = resolve(mkdtempSync(".data-test-"));
const root = resolve(scratch, "dispatch");
const data = resolve(scratch, "data");
cpSync("tests/fixtures/dispatch", root, { recursive: true });
const boardPath = resolve(root, "Board.tsx");
writeFileSync(
  boardPath,
  readFileSync(boardPath, "utf8").replace('"./Controls"', '"@/Controls"'),
);
writeFileSync(
  resolve(root, "tsconfig.json"),
  '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }',
);
writeFileSync(
  resolve(root, "tsconfig.app.json"),
  '{ "include": ["*.tsx"], "compilerOptions": { "paths": { "@/*": ["./*"] } } }',
);
writeFileSync(
  resolve(root, "vite.config.mjs"),
  `
import {codeLens} from ${JSON.stringify(pathToFileURL(resolve("dist/vite.mjs")).href)};
export default {resolve:{alias:{"@":${JSON.stringify(root)}}},plugins:[codeLens({endpoints:["/api/dispatch"]})]};
`,
);
const env = { ...process.env, LENS_PORT: String(port), LENS_DATA: data };
execFileSync(
  process.execPath,
  ["--import", "tsx", "main.ts", "analyze", root, origin(1)],
  { env },
);
process.env.LENS_CONFIG = resolve(
  data,
  readdirSync(data).find((name) => name.endsWith(".json"))!,
);
const lens = codeLensExpress(process.env.LENS_CONFIG);
const requests = new Map<string, string>();
const backend = express()
  .use((req, _res, next) => {
    if (req.path === "/api/dispatch")
      requests.set(String(req.query.lane), req.get("x-lens") || "");
    next();
  })
  .use(lens.middleware, routes(), lens.errors)
  .listen(port + 2, "127.0.0.1");
const collector = spawn(process.execPath, ["--import", "tsx", "main.ts"], {
  env,
  stdio: "inherit",
});
try {
  const vite = await createServer({
    root,
    server: {
      host: "127.0.0.1",
      port: port + 1,
      strictPort: true,
      proxy: { "/api": origin(2) },
    },
  });
  try {
    await vite.listen();
    const browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || "chrome",
    });
    try {
      const app = await browser.newPage(),
        studio = await browser.newPage();
      const errors: string[] = [];
      app.on("pageerror", (error) => errors.push(error.message));
      for (let i = 0; i < 100; i++) {
        if (
          await fetch(origin(0))
            .then((r) => r.ok)
            .catch(() => false)
        )
          break;
        await delay(100);
      }
      await studio.goto(origin(0));
      await studio.getByRole("button", { name: "Live trace" }).click();
      await app.goto(origin(1));
      const click = (name: string) =>
        app.getByRole("button", { name, exact: true }).click();
      await click("Dispatch");
      await click("Switch mode");
      await click("Dispatch");
      await click("Recover");
      await click("Tick");
      await app.getByText("Completed 5").waitFor({ timeout: 10000 });
      await click("Disable optional");
      await click("Optional");
      assert.equal(await app.locator("output").textContent(), "Completed 5");
      const { key } = await (
        await fetch(origin(0) + "/session", {
          headers: { "X-Studio": "local" },
        })
      ).json();
      let sessions: Trace[] = [];
      for (let i = 0; i < 100; i++) {
        sessions = (
          await (
            await fetch(origin(0) + "/api/state", {
              headers: { Authorization: "Bearer " + key },
            })
          ).json()
        ).sessions;
        const spans = sessions.flatMap((t) => t.spans);
        if (
          sessions.length === 6 &&
          spans.some((s) => s.symbol.includes("queueMicrotask callback")) &&
          spans.filter((s) => s.kind === "http-server").length === 4 &&
          sessions.every(({ spans }) => !assemble(spans).partial)
        )
          break;
        await delay(100);
      }
      assert.deepEqual(errors, []);
      assert.equal(sessions.length, 6);
      const active = ["timer", "promise", "recovered"].map((lane) => {
        const [trace, http] = requests.get(lane)!.split(".");
        const session = sessions.find((t) => t.id === trace)!;
        assert(session);
        assert(!assemble(session.spans).partial);
        const server = session.spans.find((s) => s.kind === "http-server");
        assert.equal(server?.parent, http);
        assert.equal(server?.http, 202);
        const action = session.spans.find((s) => s.kind === "action")!;
        assert.match(action.symbol, /#event:onClick binding/);
        return session;
      });
      assert.equal(new Set(active.map((t) => t.id)).size, 3);
      const [timer, promise, recovered] = active.map((t) => t.spans);
      assert(timer.some((s) => s.symbol.includes("setTimeout callback")));
      assert(
        promise.some((s) => s.symbol.includes("then fulfillment callback")),
      );
      assert(promise.some((s) => s.symbol.includes("finally callback")));
      assert(promise.some((s) => s.symbol.includes("queueMicrotask callback")));
      assert(
        recovered.some(
          (s) =>
            s.symbol.includes("then rejection callback") &&
            s.status === "error",
        ),
      );
      assert(recovered.some((s) => s.symbol.includes("catch callback")));
      const frame = sessions.find(
        (t) => t.id === requests.get("frame")?.split(".")[0],
      )!;
      assert(!assemble(frame.spans).partial);
      const interval = frame.spans.find((s) =>
        s.symbol.includes("setInterval callback"),
      );
      const animation = frame.spans.find((s) =>
        s.symbol.includes("requestAnimationFrame callback"),
      );
      assert(interval && animation);
      assert.equal(animation.parent, interval.id);
      const session = studio.getByRole("combobox", { name: "Session" });
      await session
        .locator('option[value="' + active[0].id + '"]')
        .waitFor({ state: "attached" });
      await session.selectOption(active[0].id);
      await studio
        .locator(".row")
        .filter({ has: studio.getByText("action", { exact: true }) })
        .click();
      await studio
        .locator(".inspector code .highlight")
        .getByText(/mode ===/)
        .waitFor();
      await studio
        .locator(".row")
        .filter({ hasText: "setTimeout callback" })
        .click();
      await studio
        .locator(".inspector code .highlight")
        .getByText(/lane:\s*string/)
        .waitFor();

      const spreadButton = app.getByRole("button", { name: "Spread dispatch" });
      assert.equal(await spreadButton.getAttribute("data-dispatch"), "present");
      await spreadButton.click();
      await click("Explicit override");
      await click("Disabled spread");
      await app.getByText("Completed 7").waitFor();
      await click("Subscribe");
      await app.getByText("Subscribed a").waitFor();
      assert.equal(await app.title(), "Subscribed a");
      await click("Change subscription");
      await app.getByText("Subscribed b").waitFor();
      assert.equal(await app.title(), "Subscribed b");
      await click("Unsubscribe");
      await app.getByText("Subscribed b").waitFor({ state: "detached" });
      assert.equal(await app.title(), "Dispatch board");
      await click("Forward explicit callback");
      await click("Forward spread callback");
      await click("Disable forwarded callback");
      await click("Adapt callback");
      await click("Submit directly");
      await click("Submit through spread");
      await app.getByText("Completed 12").waitFor();
      await app.getByText("Dispatch ready").waitFor();
      for (let i = 0; i < 100; i++) {
        sessions = (
          await (
            await fetch(origin(0) + "/api/state", {
              headers: { Authorization: "Bearer " + key },
            })
          ).json()
        ).sessions;
        // Server spans can arrive before the browser batch with their parents.
        const requestsRecorded = sessions
          .flatMap((t) => t.spans)
          .filter((s) => s.kind === "http-server").length;
        if (
          requestsRecorded === 15 &&
          sessions.every(({ spans }) => !assemble(spans).partial)
        )
          break;
        await delay(100);
      }
      function correlated(lane: string) {
        const [trace, client] = (requests.get(lane) ?? "").split(".");
        const result = sessions.find((t) => t.id === trace);
        assert(result, "Missing trace for " + lane);
        assert(!assemble(result.spans).partial, "Partial trace for " + lane);
        assert(
          result.spans.some(
            (s) =>
              s.kind === "http-server" && s.parent === client && s.http === 202,
          ),
        );
        return result;
      }
      const spread = correlated("spread");
      assert.match(
        spread.spans.find((s) => s.kind === "action")!.symbol,
        /spread handlers/,
      );
      assert.doesNotMatch(
        correlated("explicit").spans.find((s) => s.kind === "action")!.symbol,
        /spread handlers/,
      );
      assert(!requests.has("overridden"));
      assert.equal(
        sessions.filter((t) =>
          t.spans.some(
            (s) => s.kind === "action" && s.symbol.includes("spread handlers"),
          ),
        ).length,
        1,
      );
      const explicitProp = correlated("component-direct");
      const spreadProp = correlated("component-spread");
      const adaptedProp = correlated("component-adapter");
      const explicitSubmit = correlated("submit-direct");
      const spreadSubmit = correlated("submit-spread");
      const actionOf = (trace: Trace) =>
        trace.spans.find((s) => s.kind === "action")!;
      assert.match(
        actionOf(explicitProp).symbol,
        /^Board\.tsx#.*onClick callback prop/,
      );
      assert.match(
        actionOf(spreadProp).symbol,
        /^Board\.tsx#.*ForwardedControl spread callbacks/,
      );
      assert.match(
        actionOf(explicitSubmit).symbol,
        /^Board\.tsx#.*submit callback prop/,
      );
      assert.match(
        actionOf(spreadSubmit).symbol,
        /^Board\.tsx#.*ForwardedSubmit spread callbacks/,
      );
      assert(
        !sessions.some((t) =>
          t.spans.some((s) => s.symbol.includes("formatLabel callback prop")),
        ),
      );
      assert.equal(
        new Set([
          explicitProp.id,
          spreadProp.id,
          adaptedProp.id,
          explicitSubmit.id,
          spreadSubmit.id,
        ]).size,
        5,
      );
      assert(
        sessions.every(
          (t) =>
            !t.spans.some(
              (s) =>
                s.kind === "action" &&
                /Controls\.tsx#(?:ForwardedControl|ControlButton|ForwardedSubmit|SubmitButton)#/.test(
                  s.symbol,
                ),
            ),
        ),
        "Forwarding a wrapped callback must not create a second action",
      );
      assert.equal(
        sessions.filter((t) =>
          t.spans.some(
            (s) =>
              s.kind === "action" && s.symbol === actionOf(spreadProp).symbol,
          ),
        ).length,
        1,
      );
      const nested = adaptedProp.spans.find(
        (s) =>
          s.kind === "function" &&
          /DispatchControl spread callbacks/.test(s.symbol),
      );
      assert(nested);
      assert(
        adaptedProp.spans.some(
          (s) =>
            s.id === nested.parent &&
            s.symbol.includes("then fulfillment callback"),
        ),
      );
      const lifecycle = ["effect-a", "effect-b", "cleanup-a", "cleanup-b"].map(
        correlated,
      );
      assert.equal(new Set(lifecycle.map((t) => t.id)).size, 4);
      for (const [index, trace] of lifecycle.entries()) {
        const action = trace.spans.find((s) => s.kind === "action")!;
        assert.match(
          action.symbol,
          index < 2 ? /#effect:useEffect$/ : /#effect:useEffect#cleanup$/,
        );
        if (index < 2)
          assert(
            trace.spans.some(
              (s) =>
                s.parent === action.id &&
                s.symbol.includes("queueMicrotask callback"),
            ),
          );
      }
      assert.equal(
        sessions.filter((t) =>
          t.spans.some(
            (s) =>
              s.kind === "action" &&
              s.symbol.includes("#effect:useLayoutEffect"),
          ),
        ).length,
        4,
      );
      assert.equal(
        sessions.filter((t) =>
          t.spans.some(
            (s) =>
              s.kind === "action" &&
              s.symbol.endsWith("#effect:useInsertionEffect"),
          ),
        ).length,
        1,
      );
      for (const [trace, source] of [
        [spread, /eventProps/],
        [lifecycle[0], /queueMicrotask/],
        [explicitProp, /component-direct/],
        [spreadProp, /forwardedProps/],
        [explicitSubmit, /submit-direct/],
        [spreadSubmit, /submitProps/],
      ] as const) {
        await session
          .locator('option[value="' + trace.id + '"]')
          .waitFor({ state: "attached" });
        await session.selectOption(trace.id);
        await studio
          .locator(".row")
          .filter({ has: studio.getByText("action", { exact: true }) })
          .click();
        await studio
          .locator(".inspector code .highlight")
          .getByText(source)
          .first()
          .waitFor();
      }
      await click("Show render preview");
      for (const text of [
        "Render prop ready",
        "Function child Ready",
        "Spread child Ready",
        "Explicit child Ready",
      ])
        await app.getByText(text, { exact: true }).waitFor();
      const renderCases = [
        ["renderLabel render callback", /Render prop ready/],
        ["#render:function child", /Function child/],
        ["ForwardedPanel spread render callbacks", /Spread child/],
        ["children render callback", /Explicit child/],
      ] as const;
      // A rendered element and a telemetry batch can arrive in either order.
      let renders: Trace[] = [];
      for (let i = 0; i < 100; i++) {
        renders = (
          await (
            await fetch(origin(0) + "/api/state", {
              headers: { Authorization: "Bearer " + key },
            })
          ).json()
        ).sessions;
        if (
          renderCases.every(([name]) =>
            renders.some((t) => actionOf(t)?.symbol.includes(name)),
          )
        )
          break;
        await delay(100);
      }
      for (const [name, source] of renderCases) {
        const matches = renders.filter((t) =>
          actionOf(t)?.symbol.includes(name),
        );
        assert.equal(matches.length, 1, name);
        const trace = matches[0];
        assert(!assemble(trace.spans).partial);
        assert.equal(actionOf(trace).status, "ok");
        await session
          .locator('option[value="' + trace.id + '"]')
          .waitFor({ state: "attached" });
        await session.selectOption(trace.id);
        await studio
          .locator(".row")
          .filter({ has: studio.getByText("action", { exact: true }) })
          .click();
        await studio.getByText(/React may render without committing/).waitFor();
        await studio
          .locator(".inspector code .highlight")
          .getByText(source)
          .first()
          .waitFor();
      }
      const failedTrace = active[2];
      const replaySteps = orderSpans(failedTrace.spans);
      const failureIndex = replaySteps.findIndex(
        (s) => s.status === "error" && s.parent,
      );
      const recoveryIndex = replaySteps.findIndex(
        (s, i) => i > failureIndex && s.status === "ok" && s.parent,
      );
      assert(failureIndex >= 0 && recoveryIndex > failureIndex);
      await studio
        .getByRole("button", { name: "Architecture", exact: true })
        .click();
      const mapTrace = studio.getByRole("combobox", { name: "Map trace" });
      const importLink = studio.getByRole("button", {
        name: "Board.tsx → Controls.tsx · imports",
        exact: true,
      });
      await importLink.press("Enter");
      await studio
        .locator(".inspector code")
        .getByText(/ForwardedControl/)
        .first()
        .waitFor();
      await studio
        .getByRole("button", {
          name: "Board → ForwardedControl · renders",
          exact: true,
        })
        .first()
        .waitFor({ state: "attached" });
      await mapTrace.selectOption(failedTrace.id);
      await studio
        .getByRole("button", { name: "Switch to light mode" })
        .click();
      await studio.waitForFunction(() => {
        const failed = document.querySelector(
          '.observed-thread[data-status="error"] .graph-link',
        );
        const successful = document.querySelector(
          '.observed-thread[data-status="ok"] .graph-link',
        );
        return (
          failed &&
          successful &&
          getComputedStyle(failed).stroke === "rgb(189, 35, 67)" &&
          getComputedStyle(successful).stroke === "rgb(8, 120, 62)" &&
          getComputedStyle(failed).strokeDasharray !==
            getComputedStyle(successful).strokeDasharray
        );
      });
      await studio.getByText("Failed span", { exact: true }).waitFor();
      assert(
        await studio
          .locator('.execution-order button[aria-description="Failed"]')
          .count(),
      );
      await studio.getByRole("button", { name: "Switch to dark mode" }).click();
      await studio
        .getByRole("button", { name: "Play trace", exact: true })
        .click();
      const status = (i: number) =>
        studio.getByText(`Playing · Step ${i + 1} of ${replaySteps.length}`, {
          exact: true,
        });
      await status(failureIndex).waitFor();
      const failedEdge = studio.locator(
        '.playback-connection[data-status="error"] .graph-link',
      );
      assert.equal(
        await failedEdge.evaluate((edge) => getComputedStyle(edge).stroke),
        "rgb(255, 101, 121)",
      );
      assert.equal(
        await studio
          .locator(".playback-connection .playback-spark")
          .evaluate((path) => getComputedStyle(path).stroke),
        "rgb(255, 180, 190)",
      );
      const failedSource = studio.locator(
        '.inspector .source-panel[data-playback-status="error"]',
      );
      await failedSource
        .getByText("Playback · Failed", { exact: true })
        .waitFor();
      await failedSource
        .locator("code .highlight")
        .filter({ hasText: /Promise\.reject/ })
        .first()
        .waitFor();
      await status(recoveryIndex).waitFor();
      const recoveredEdge = studio.locator(
        '.playback-connection[data-status="ok"] .graph-link',
      );
      assert.equal(
        await recoveredEdge.evaluate((edge) => getComputedStyle(edge).stroke),
        "rgb(67, 235, 149)",
      );
      await studio.getByRole("button", { name: "Stop playback" }).click();
      await studio
        .locator(".source-panel[data-playback-status]")
        .waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
      writeFileSync(
        resolve(root, "tsconfig.app.json"),
        '{ "include": ["*.tsx"], "compilerOptions": { "paths": { "@/*": ["./alternate/*", "./*"] } } }',
      );
      await vite.restart();
      const afterChange = await vite.transformRequest("/Board.tsx");
      assert(afterChange);
      assert(
        !afterChange.code.includes("virtual:codelens-runtime"),
        "Stale plans must leave the app running with tracing paused",
      );
      await app.close();
      const original = readFileSync(boardPath, "utf8");
      const edited = original.replace(
        "setCount((n) => n + 1);",
        "setCount((n) => n + 2);",
      );
      assert.notEqual(edited, original);
      writeFileSync(boardPath, edited);
      execFileSync(
        process.execPath,
        ["--import", "tsx", "main.ts", "analyze", root, origin(1)],
        { env },
      );
      await studio
        .getByRole("combobox", { name: "Project snapshot" })
        .locator("option")
        .nth(1)
        .waitFor({ state: "attached" });
      await studio
        .getByRole("button", { name: "Changes", exact: true })
        .click();
      const checklist = studio.getByRole("region", {
        name: "What should I retest?",
      });
      await checklist
        .getByText(/Changed symbol recorded/)
        .first()
        .waitFor();
      await checklist
        .getByText("Waiting for a later recording", { exact: true })
        .first()
        .waitFor();
      assert.equal(
        await checklist
          .getByRole("button", { name: "Open in Compare" })
          .count(),
        0,
      );
      await checklist
        .getByRole("button", { name: /deliver Board\.tsx:/ })
        .first()
        .click();
      await studio
        .locator(".inspector code .highlight")
        .getByText(/setCount/)
        .first()
        .waitFor();
      console.log(
        "PASS Dispatch Board: path aliases, stale plan detection, React and Express tracing, replay, and retest suggestions before recapture",
      );
    } finally {
      await browser.close();
    }
  } finally {
    await vite.close();
  }
} finally {
  backend.close();
  collector.kill();
}
