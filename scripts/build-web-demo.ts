import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { build } from "vite";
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
    const page = await browser.newPage();
    for (const [offset, actions] of [
      [1, ["Add to cart", "Checkout fixed basket"]],
      [2, ["Add to cart", "Checkout fixed basket"]],
      [3, ["Receive", "Fail"]],
      [4, ["Dispatch"]],
    ] as const) {
      await page.goto(origin(offset));
      for (const action of actions)
        await page.getByRole("button", { name: action, exact: true }).click();
    }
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
      const total = (value: number) =>
        state.sessions.some((trace) =>
          trace.spans.some((span) => span.total === value),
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
        total(1180) &&
        total(1062) &&
        parcel.some((trace) => trace.spans.some((span) => span.http === 201)) &&
        parcel.some((trace) =>
          trace.spans.some((span) => span.status === "error"),
        ) &&
        dispatch.some((trace) =>
          trace.spans.some((span) => span.kind === "http-server"),
        )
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
