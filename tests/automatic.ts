import { createServer, build } from "vite";
import express from "express";
import { chromium } from "playwright";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { routes } from "../examples/unwrapped/routes";
import { codeLensExpress } from "../packages/sdk/express";
import { assemble, type Trace } from "../packages/core/model";
const port = Number(process.env.TEST_PORT || 4850) + 5;
const host = "127.0.0.1",
  url = "http://" + host + ":" + port,
  origin = url.slice(0, url.lastIndexOf(":") + 1) + (port + 1);
const root = resolve("examples/unwrapped");
const dir = mkdtempSync(".data-test-");
const env = {
  ...process.env,
  LENS_DATA: dir,
  LENS_PORT: String(port),
  LENS_LOCAL_MODEL: "protocol-test",
  LENS_MODEL_PORT: String(port + 2),
};
execFileSync(
  process.execPath,
  ["--import", "tsx", "main.ts", "analyze", root, origin],
  { env },
);
const config = resolve(
  dir,
  readdirSync(dir).find((s) => s.endsWith(".json"))!,
);
process.env.LENS_CONFIG = config;
const proc = spawn(process.execPath, ["--import", "tsx", "main.ts"], {
  env,
  stdio: "inherit",
});
const lens = codeLensExpress(config);
const app = express();
let modelRequests = 0;
app.post("/v1/chat/completions", express.json(), (_req, res) => {
  modelRequests++;
  res.json({
    choices: [
      {
        message: {
          content: JSON.stringify({ ids: [modelRequests === 1 ? 0 : 999] }),
        },
      },
    ],
  });
});
const headers: (string | undefined)[] = [];
app.use((req, res, next) => {
  headers.push(req.get("x-lens"));
  next();
});
app.use(lens.middleware, routes(), lens.errors);
const server = app.listen(port + 2, host);
try {
  const proxy = "http://" + host + ":" + (port + 2);
  const vite = await createServer({
    root,
    server: { port: port + 1, proxy: { "/api": proxy, "/public": proxy } },
  });
  try {
    await vite.listen();
    const browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || "chrome",
    });
    try {
      const dashboard = await browser.newPage(),
        shop = await browser.newPage();
      for (let i = 0; i < 120; i++) {
        if (
          await fetch(url)
            .then((r) => r.ok)
            .catch(() => false)
        )
          break;
        await delay(200);
      }
      await dashboard.goto(url);
      dashboard.setDefaultTimeout(10000);
      await dashboard.getByRole("button", { name: "Live trace" }).click();
      await dashboard.getByText("No traces yet").waitFor();
      const errors: string[] = [];
      shop.on("pageerror", (e) => errors.push(e.message));
      shop.on("console", (m) => {
        if (m.type() === "error") console.error(m.text());
      });
      await shop.goto(origin);
      shop.setDefaultTimeout(10000);
      const button = (name: string) =>
        shop.getByRole("button", { name, exact: true });
      await button("Receive").click();
      await shop.getByText("Received 1").waitFor();
      await dashboard
        .locator(".row")
        .filter({ hasText: "HTTP 201" })
        .last()
        .click();
      await dashboard
        .locator(".inspector")
        .getByText(/Express received/)
        .waitFor();
      await dashboard.locator(".row").filter({ hasText: "action" }).click();
      await dashboard
        .locator(".inspector")
        .getByText(/App.tsx:/)
        .first()
        .waitFor();
      await dashboard.getByText(/Local model ·/).click();
      assert.equal(modelRequests, 0);
      const consent = dashboard.getByRole("button", {
        name: "Send selected evidence",
      });
      await consent.click();
      await dashboard
        .locator(".inspector details p")
        .filter({ hasText: "Static ·" })
        .waitFor();
      await consent.click();
      await dashboard.getByText(/No verified model selection/).waitFor();
      assert.equal(modelRequests, 2);
      await button("Local").click();
      await shop.getByText("Received 2").waitFor();
      await shop.evaluate(() => {
        for (const el of document.querySelectorAll("button"))
          if (["Receive", "Repeat"].includes(el.innerText)) el.click();
      });
      await button("Public").click();
      await button("Fail").click();
      const key = (
        await (
          await fetch(url + "/session", { headers: { "X-Studio": "local" } })
        ).json()
      ).key;
      let sessions: Trace[] = [];
      for (let i = 0; i < 60; i++) {
        sessions = (
          await (
            await fetch(url + "/api/state", {
              headers: { Authorization: "Bearer " + key },
            })
          ).json()
        ).sessions;
        if (
          sessions.length === 6 &&
          sessions
            .flatMap((t) => t.spans)
            .filter((s) => s.kind === "http-server").length === 3
        )
          break;
        await delay(100);
      }
      assert.equal(sessions.length, 6);
      assert.equal(headers.filter(Boolean).length, 3);
      assert.equal(headers.filter((h) => !h).length, 1);
      assert.equal(new Set(headers.filter(Boolean)).size, 3);
      assert(sessions.every((t) => !assemble(t.spans).partial));
      assert(
        sessions.some((t) =>
          t.spans.some((s) => s.symbol === "counts.ts#nextCount"),
        ),
      );
      assert(
        sessions.some((t) =>
          t.spans.some((s) => s.error === "TypeError" && s.kind === "action"),
        ),
      );
      assert(errors.includes("Invalid parcel"));
      assert(!JSON.stringify(sessions).includes("Invalid parcel"));
      const runtime = (await vite.transformRequest("virtual:codelens-runtime"))!
        .code;
      assert(!runtime.includes(JSON.parse(readFileSync(config, "utf8")).token));
      assert.equal(
        (
          await fetch(origin + "/__codelens/ingest", {
            method: "POST",
            headers: {
              Origin: "https://example.invalid",
              "Content-Type": "application/json",
            },
            body: "[]",
          })
        ).status,
        403,
      );
      const output = await build({
        root,
        logLevel: "error",
        build: { write: false },
      });
      for (const bundle of Array.isArray(output) ? output : [output])
        if ("output" in bundle)
          for (const chunk of bundle.output)
            if (chunk.type === "chunk")
              assert(!/x-lens|__codelens|__codeLens/.test(chunk.code));
      proc.kill();
      await button("Receive").click();
      await shop.getByText("Received 4").waitFor();
      console.log(
        "PASS unwrapped React, imported helper, async + inline concurrency, HTTP 201, error privacy, production isolation",
      );
    } finally {
      await browser.close();
    }
  } finally {
    await vite.close();
  }
} finally {
  server.close();
  proc.kill();
}
