import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { build } from "vite";
import { build as bundleRuntime } from "esbuild";
import { zipSync } from "fflate";
import type { WebDemoData } from "../apps/studio/webDemo";

const port = Number(process.env.WEB_DEMO_PORT || 4930);
const origin = (offset = 0) => `http://127.0.0.1:${port + offset}`;
const output = resolve("output/web-demo");
const server = spawn(process.execPath, ["--import", "tsx", "main.ts", "demo"], {
  env: {
    ...process.env,
    LENS_PORT: String(port),
    LENS_DATA: await mkdtemp(".data-test-web-"),
  },
  stdio: "inherit",
});

async function until<T>(load: () => Promise<T | undefined>): Promise<T> {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) throw Error("Fixture server exited.");
    const value = await load();
    if (value !== undefined) return value;
    await delay(250);
  }
  throw Error("Timed out waiting for the fixture demo.");
}

try {
  const { key } = await until(async () => {
    const response = await fetch(origin() + "/session", {
      headers: { "X-Studio": "local" },
    }).catch(() => undefined);
    return response?.ok
      ? ((await response.json()) as { key: string })
      : undefined;
  });
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
  });
  try {
    async function sample(offset: number) {
      const page = await browser.newPage();
      await page.goto(origin(offset));
      return page;
    }
    for (const [offset, total] of [
      [1, 1180],
      [2, 1062],
    ]) {
      const page = await sample(offset);
      await page
        .getByRole("button", { name: "Add to cart", exact: true })
        .click();
      await page.getByText("Cart · 1 items", { exact: true }).waitFor();
      await page
        .getByRole("button", { name: "Checkout fixed basket", exact: true })
        .click();
      await page.getByText(`Total ₹${total}`, { exact: true }).waitFor();
    }
    const parcelPage = await sample(3);
    await parcelPage.getByRole("button", { name: "Fail", exact: true }).click();
    await parcelPage
      .getByRole("button", { name: "Receive", exact: true })
      .click();
    await parcelPage.getByText("Received 1", { exact: true }).waitFor();
    const dispatchPage = await sample(4);
    await dispatchPage
      .getByRole("button", { name: "Dispatch", exact: true })
      .click();
    await dispatchPage.getByText("Completed 1", { exact: true }).waitFor();
    async function api(path: string) {
      const result = await fetch(origin() + "/api/" + path, {
        headers: { Authorization: "Bearer " + key },
      });
      assert(result.ok, `Fixture request failed for ${path}`);
      return result.json();
    }
    const { projects, sessions } = await until(async () => {
      const state = (await api("state")) as Pick<
        WebDemoData,
        "projects" | "sessions"
      >;
      const completed = (
        trace: WebDemoData["sessions"][number],
        code: number,
        total?: number,
      ) =>
        trace.spans.some(
          (span) => span.kind === "action" && span.status === "ok",
        ) &&
        trace.spans.some(
          (span) => span.kind === "http-client" && span.http === code,
        ) &&
        trace.spans.some(
          (span) =>
            span.kind === "http-server" &&
            span.http === code &&
            (total === undefined || span.total === total),
        );
      const sampleTraces = (name: string) =>
        state.sessions.filter((trace) =>
          state.projects.some(
            (project) =>
              project.id === trace.snapshot && project.name.startsWith(name),
          ),
        );
      const parcel = sampleTraces("Parcel desk"),
        dispatch = sampleTraces("Dispatch Board");
      if (
        state.sessions.some((trace) => completed(trace, 200, 1180)) &&
        state.sessions.some((trace) => completed(trace, 200, 1062)) &&
        parcel.some((trace) => completed(trace, 201)) &&
        parcel.some((trace) =>
          trace.spans.some((span) => span.status === "error"),
        ) &&
        dispatch.some((trace) => completed(trace, 202))
      )
        return state;
    });
    assert.equal(projects.length, 5);
    const data: WebDemoData = {
      projects: projects.map((project) => ({
        ...project,
        url: "",
        recording: 0,
      })),
      sessions,
      graphs: Object.fromEntries(
        await Promise.all(
          projects.map(async ({ id }) => [id, await api("graph/" + id)]),
        ),
      ),
    };
    const json = JSON.stringify(data);
    assert(
      !json.includes("127.0.0.1:" + port),
      "Fixture server address must not be deployed",
    );
    assert(!json.includes(key), "Collector session key must not be deployed");
    await build({
      root: "apps/studio",
      base: "./",
      mode: "web-demo",
      build: { outDir: output, emptyOutDir: true },
    });
    await writeFile(resolve(output, "recordings.json"), json);
    const sampleFiles = [
      "README.md",
      "index.html",
      "package.json",
      "src/main.tsx",
      "src/next.ts",
      "src/style.css",
    ];
    const archiveFiles = Object.fromEntries(
      await Promise.all(
        sampleFiles.map(async (name) => [
          `codelens-react-counter/${name}`,
          await readFile(resolve("samples/react-counter", name)),
        ]),
      ),
    );
    await writeFile(
      resolve(output, "assets/codelens-react-counter.zip"),
      zipSync(archiveFiles),
    );
    await bundleRuntime({
      entryPoints: ["apps/studio/previewRuntime.ts"],
      outfile: resolve(output, "assets/preview-runtime.js"),
      format: "iife",
      globalName: "CodeLensPreview",
      bundle: true,
      minify: true,
      legalComments: "inline",
      define: { "process.env.NODE_ENV": '"production"' },
    });
    await writeFile(resolve(output, ".nojekyll"), "");
    console.log(
      `Built web demo with ${projects.length} snapshots and ${sessions.length} recorded actions.`,
    );
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
