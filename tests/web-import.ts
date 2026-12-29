import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { chromium } from "playwright";

const fixture = await mkdtemp(join(tmpdir(), "codelens-review-"));
const project = join(fixture, "Reviewer React");
const archive = join(fixture, "Reviewer ZIP.zip");
const downloaded = join(fixture, "codelens-react-counter.zip");
const unsupported = join(fixture, "Backend example.zip");
const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".wasm": "application/wasm",
};
const directory = resolve("output/web-demo");
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const file = resolve(
    directory,
    "." + url.pathname,
    ...(url.pathname.endsWith("/") ? ["index.html"] : []),
  );
  try {
    res.setHeader(
      "Content-Type",
      mime[extname(file)] ?? "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});

try {
  const sample = await Promise.all(
    ["index.html", "src/main.tsx", "src/next.ts", "src/style.css"].map(
      async (file) =>
        [
          file,
          await readFile(resolve("samples/react-counter", file), "utf8"),
        ] as const,
    ),
  );
  const files = Object.fromEntries<string>([
    ...sample,
    ["node_modules/ignored.js", "function neverRead() {}"],
    [".env", "IGNORED=fixture"],
  ]);
  for (const [file, source] of Object.entries(files)) {
    const destination = join(project, file);
    await mkdir(resolve(destination, ".."), { recursive: true });
    await writeFile(destination, source);
  }
  await writeFile(
    archive,
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([file, source]) => [
          "review-project/" + file,
          strToU8(source),
        ]),
      ),
    ),
  );
  await writeFile(
    unsupported,
    zipSync({
      "main.ts": strToU8(
        "import express from 'express';\nexport function start() { return express(); }",
      ),
    }),
  );
  let url = process.env.WEB_DEMO_URL;
  if (!url) {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    assert(address && typeof address === "object");
    url = `http://127.0.0.1:${address.port}/`;
  }
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Projects").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Download sample React ZIP" }).click(),
    ]);
    assert.equal(download.suggestedFilename(), "codelens-react-counter.zip");
    await download.saveAs(downloaded);
    for (const [label, path] of [
      ["Choose project folder", project],
      ["Choose project ZIP", archive],
      ["Choose project ZIP", downloaded],
    ]) {
      await button("Projects").click();
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        button(label).click(),
      ]);
      await chooser.setFiles(path);
      await button("Open source for src/next.ts").click();
      await page
        .getByRole("region", { name: "Source code for src/next.ts" })
        .getByText(/value \+ 1/)
        .waitFor();
      assert.equal(
        await page.getByText("ignored.js", { exact: true }).count(),
        0,
      );
      await button("Live trace").click();
      await button("Run preview").click();
      assert.equal(
        await page.locator("iframe").getAttribute("sandbox"),
        "allow-scripts",
      );
      const frame = page.frameLocator(
        'iframe[title="Imported React project preview"]',
      );
      const counter = frame.getByRole("button", {
        name: "Count 0",
        exact: true,
      });
      await counter.click();
      const updated = frame.getByRole("button", {
        name: "Count 1",
        exact: true,
      });
      await updated.waitFor();
      assert.equal(
        await updated.evaluate((element) => getComputedStyle(element).color),
        "rgb(15, 32, 64)",
      );
      await page.getByRole("heading", { name: "Execution timeline" }).waitFor();
      await page
        .getByRole("button", { name: /increment.*Source src\/main.tsx/ })
        .first()
        .click();
      await page
        .getByRole("region", { name: "Source code for src/main.tsx" })
        .getByText(/function increment/)
        .waitFor();
      await page
        .getByRole("button", { name: /next.*Source src\/next.ts/ })
        .click();
      await page
        .getByRole("region", { name: "Source code for src/next.ts" })
        .getByText(/return value \+ 1/)
        .waitFor();
      await button("Stop preview").click();
    }
    await button("Projects").click();
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      button("Choose project ZIP").click(),
    ]);
    await chooser.setFiles(unsupported);
    await button("Open source for main.ts").click();
    await page
      .getByRole("region", { name: "Source code for main.ts" })
      .waitFor();
    await button("Live trace").click();
    await button("Run preview").click();
    await page
      .getByRole("alert")
      .filter({ hasText: 'Cannot load "express"' })
      .waitFor();
    assert.equal(await page.locator("iframe").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS sample ZIP download and import, folder and ZIP import, React preview, CSS, recorded action navigation, and static-only backend project handling",
    );
  } finally {
    await browser.close();
  }
} finally {
  if (server.listening)
    await new Promise<void>((done) => server.close(() => done()));
  await rm(fixture, { recursive: true, force: true });
}
