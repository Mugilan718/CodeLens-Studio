import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import axe from "axe-core";
import type { Page } from "playwright";

async function auditAccessibility(page: Page, state: string) {
  const violations = await page.evaluate(async () => {
    const engine = (window as Window & { axe?: typeof axe }).axe!;
    const result = await engine.run({
      runOnly: {
        type: "tag",
        values: [
          "wcag2a",
          "wcag2aa",
          "wcag21a",
          "wcag21aa",
          "wcag22aa",
          "best-practice",
        ],
      },
    });
    return result.violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ target, failureSummary }) => ({
        target,
        failureSummary,
      })),
    }));
  });
  assert.deepEqual(violations, [], "Accessibility violations in " + state);
}
const port = Number(process.env.TEST_PORT || 4850);
const env = {
  ...process.env,
  LENS_PORT: String(port),
  LENS_DATA: mkdtempSync(".data-test-"),
};
const url = "http://127.0.0.1:" + port;
const proc = spawn(process.execPath, ["--import", "tsx", "main.ts", "demo"], {
  env,
  stdio: "inherit",
});
try {
  for (let i = 0; i < 120; i++) {
    if (proc.exitCode !== null) throw Error("Demo startup failed");
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(250);
  }
  assert.equal((await fetch(url + "/api/state")).status, 403);
  assert.equal(
    (
      await fetch(url + "/ingest", {
        method: "POST",
        body: "[]",
        headers: { "Content-Type": "application/json" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(url + "/session", {
        headers: { Origin: "https://invalid.example", "X-Studio": "local" },
      })
    ).status,
    403,
  );
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "no-preference",
    });
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => console.error(e));
    await page.addInitScript({ content: axe.source });
    await page.goto(url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.locator(".card").first().waitFor();
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent),
      "Skip to workspace",
    );
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent),
      "Skip to source inspector",
    );
    await page.keyboard.press("Enter");
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "source-inspector",
    );
    await page.getByRole("link", { name: "Skip to workspace" }).focus();
    await page.keyboard.press("Enter");
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "studio-content",
    );
    const graph = page.getByRole("region", { name: "Architecture graph" });
    for (let i = 0; i < 4; i++) await button("Zoom in").click();
    await graph.press("ArrowRight");
    await page.waitForFunction(
      () => document.querySelector(".pan")!.scrollLeft > 0,
    );
    await button("Fit graph").click();
    const code = page.getByRole("region", { name: "Source code for shop.tsx" });
    const initialScroll = await code.evaluate((pane) => pane.scrollTop);
    await code.press("End");
    await page.waitForFunction(
      (start) => document.querySelector(".source-scroll")!.scrollTop > start,
      initialScroll,
    );
    await page.screenshot({ path: env.LENS_DATA + "/graph.png" });
    const theme = () =>
      page.evaluate(() => ({
        scheme: getComputedStyle(document.documentElement).colorScheme,
        panel: getComputedStyle(document.querySelector(".heading")!)
          .backgroundColor,
      }));
    assert.equal((await theme()).scheme, "dark");
    await button("Switch to light mode").click();
    assert.deepEqual(await theme(), {
      scheme: "light",
      panel: "rgb(255, 254, 250)",
    });
    await page.reload();
    await page.getByRole("heading", { name: "Architecture map" }).waitFor();
    assert.equal((await theme()).scheme, "light");
    await page.screenshot({ path: env.LENS_DATA + "/light-theme.png" });
    await button("Switch to dark mode").click();
    assert.equal((await theme()).scheme, "dark");
    const explorer = page.getByRole("region", {
      name: "Source explorer",
    });
    const explorerDivider = page.getByRole("separator", {
      name: "Source explorer",
    });
    const inspectorDivider = page.getByRole("separator", {
      name: "Source inspector",
    });
    const panelWidth = (panel: typeof explorer) =>
      panel.evaluate((element) => element.getBoundingClientRect().width);
    const explorerWidth = () => panelWidth(explorer);
    const inspectorWidth = () => panelWidth(page.locator("#source-inspector"));
    const centerWidth = () => panelWidth(page.locator("#studio-content"));
    const dividerValue = async (
      divider: typeof explorerDivider,
      value = "now",
    ) => Number(await divider.getAttribute("aria-value" + value));
    await explorer.getByText("Analysis & export", { exact: true }).click();
    await explorer.getByRole("button", { name: "Markdown guide" }).focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await explorerDivider.evaluate(
        (divider) => divider === document.activeElement,
      ),
      true,
    );
    assert.equal(
      await explorerDivider.evaluate(
        (divider) => getComputedStyle(divider).outlineWidth,
      ),
      "2px",
    );
    assert.equal(
      await explorerDivider.getAttribute("aria-controls"),
      "source-explorer",
    );
    assert.equal(
      await inspectorDivider.getAttribute("aria-controls"),
      "source-inspector",
    );
    const initialInspectorWidth = await inspectorWidth();
    await page.keyboard.press("End");
    assert.equal(
      await explorerWidth(),
      await dividerValue(explorerDivider, "max"),
    );
    assert((await centerWidth()) >= 350);
    await page.keyboard.press("Home");
    const minimumExplorerWidth = await dividerValue(explorerDivider, "min");
    assert.equal(await explorerWidth(), minimumExplorerWidth);
    await page.keyboard.press("ArrowRight");
    assert.equal(await explorerWidth(), minimumExplorerWidth + 16);
    assert.equal(await inspectorWidth(), initialInspectorWidth);
    await button("Widen source explorer").click();
    assert.equal(await explorerWidth(), minimumExplorerWidth + 32);
    await button("Narrow source explorer").click();
    assert.equal(await explorerWidth(), minimumExplorerWidth + 16);

    async function dragDivider(
      divider: typeof explorerDivider,
      distance: number,
    ) {
      const bounds = await divider.boundingBox();
      assert(bounds);
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + distance, y, { steps: 5 });
      await page.mouse.up();
    }
    await dragDivider(explorerDivider, 110);
    const savedExplorerWidth = await explorerWidth();
    assert.equal(savedExplorerWidth, minimumExplorerWidth + 126);
    assert.equal(await dividerValue(explorerDivider), savedExplorerWidth);
    assert.equal(await inspectorWidth(), initialInspectorWidth);
    await inspectorDivider.press("ArrowLeft");
    assert.equal(await inspectorWidth(), initialInspectorWidth + 16);
    await dragDivider(inspectorDivider, -80);
    const savedInspectorWidth = await inspectorWidth();
    assert.equal(savedInspectorWidth, initialInspectorWidth + 96);
    assert.equal(await dividerValue(inspectorDivider), savedInspectorWidth);
    assert.equal(await explorerWidth(), savedExplorerWidth);

    await page.setViewportSize({ width: 980, height: 900 });
    await page.waitForFunction(
      (wideWidth) =>
        document.querySelector("#source-inspector")!.getBoundingClientRect()
          .width < wideWidth,
      savedInspectorWidth,
    );
    assert((await centerWidth()) >= 350);
    assert((await explorerWidth()) >= minimumExplorerWidth);
    assert(
      (await inspectorWidth()) >= (await dividerValue(inspectorDivider, "min")),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.getByRole("heading", { name: "Architecture map" }).waitFor();
    assert.equal(await explorerWidth(), savedExplorerWidth);
    assert.equal(await inspectorWidth(), savedInspectorWidth);
    const hiddenCallbacks = explorer.getByRole("list", {
      name: "Anonymous callbacks in shop.tsx",
    });
    await hiddenCallbacks.waitFor({ state: "hidden" });
    const callbackDisclosure = explorer.getByText(/\d+ anonymous callbacks/);
    await callbackDisclosure.click();
    await hiddenCallbacks.waitFor();
    await callbackDisclosure.click();
    const taxFile = explorer.getByRole("button", {
      name: /^tax\.ts \d+ symbols?$/,
    });
    assert.equal(await taxFile.getAttribute("aria-expanded"), "false");
    await taxFile.focus();
    await page.keyboard.press("Enter");
    const taxSymbols = explorer.getByRole("list", {
      name: "Symbols in tax.ts",
    });
    await taxSymbols.getByRole("button", { name: /tax/ }).click();
    await page
      .locator(".inspector h2")
      .getByText("tax", { exact: true })
      .waitFor();
    await taxFile.click();
    await taxSymbols.waitFor({ state: "hidden" });
    const sourceSearch = explorer.getByRole("textbox", {
      name: "Find file or symbol",
    });
    await sourceSearch.fill("discount");
    await taxFile.waitFor({ state: "hidden" });
    await explorer
      .getByRole("list", { name: "Symbols in B/price.ts" })
      .getByRole("button", { name: /discount/ })
      .click();
    await page
      .locator(".inspector h2")
      .getByText("discount", { exact: true })
      .waitFor();
    await sourceSearch.fill("");
    assert.equal(await taxFile.getAttribute("aria-expanded"), "false");
    await explorer
      .getByRole("button", { name: "Open source for shop.tsx", exact: true })
      .click();
    await page
      .locator(".inspector h2")
      .getByText("shop.tsx", { exact: true })
      .waitFor();
    await button("Live trace").focus();
    await page.keyboard.press("Enter");
    await page.getByText("No traces yet").waitFor();
    await page.waitForFunction(
      () => document.activeElement?.id === "studio-content",
    );
    await explorer.waitFor({ state: "hidden" });
    await button("Files").click();
    await explorer.waitFor();
    await button("Files").click();
    await explorer.waitFor({ state: "hidden" });
    await auditAccessibility(page, "empty Live trace");
    await page.getByRole("button", { name: /Stop recording B/ }).click();
    await page.getByRole("button", { name: /Start recording B/ }).click();
    await page.getByRole("button", { name: /Stop recording B/ }).waitFor();
    const retest = page.getByRole("region", { name: "What should I retest?" });
    async function downloadRetest() {
      const downloading = page.waitForEvent("download");
      await retest
        .getByRole("button", { name: "Download retest report", exact: true })
        .click();
      const download = await downloading;
      assert.equal(download.suggestedFilename(), "codelens-retest-report.md");
      const report = readFileSync(await download.path(), "utf8");
      assert.match(report, /^# Retest report/);
      assert.match(report, /Earlier snapshot: A\nLater snapshot: B/);
      assert.doesNotMatch(report, /127\.0\.0\.1|B\/price\.ts|D:\\CodeLens/);
      return report;
    }
    const retestAction = (name: string) =>
      retest.getByRole("listitem").filter({
        has: page.getByRole("heading", { name, exact: true }),
      });
    const checkoutResult = retestAction("checkout");
    const addResult = retestAction("add");
    for (const v of ["A", "B"]) {
      if (v === "B") {
        await button("Changes").click();
        await retest.waitFor();
        await checkoutResult
          .getByText("Waiting for a later recording", { exact: true })
          .waitFor();
        await retest
          .getByRole("status")
          .getByText("2 still needs testing", { exact: true })
          .waitFor();
        assert.equal(
          await retest.getByRole("button", { name: "Open in Compare" }).count(),
          0,
        );
      }
      const popup = page.waitForEvent("popup");
      await page
        .getByRole("link", {
          name: v === "B" ? "Open B to retest" : "Open A",
          exact: true,
        })
        .click();
      const shop = await popup;
      shop.on("pageerror", (e) => console.error(e));
      if (v === "A") {
        await shop.getByText("Add to cart").click();
        await shop.getByText(/Cart · 1/).waitFor();
        await page.locator(".row").filter({ hasText: "saveCart" }).waitFor();
      }
      await shop.getByText("Checkout fixed basket").click();
      await shop.getByText(v === "A" ? "Total ₹1180" : "Total ₹1062").waitFor();
      if (v === "B") {
        await checkoutResult
          .getByText("2 changed · 4 matching steps", { exact: true })
          .waitFor();
        await addResult
          .getByText("Waiting for a later recording", { exact: true })
          .waitFor();
        const report = await downloadRetest();
        assert.match(report, /## Changed\n\n### checkout/);
        assert.match(report, /₹1180.*₹1062/);
        assert.match(report, /discount · added/);
        assert.match(report, /\*\*Matching steps\*\*/);
        assert.match(report, /## Unchanged\n\nNone\./);
        assert.match(
          report,
          /## Still needs testing\n\n### add\n\nWaiting for a later recording/,
        );
        await checkoutResult
          .getByText("Review recorded steps", { exact: true })
          .click();
        await checkoutResult.getByText(/₹1180.*₹1062/).waitFor();
        await checkoutResult
          .getByText("discount · added", { exact: true })
          .waitFor();
        await checkoutResult
          .getByRole("heading", { name: "Matching steps" })
          .waitFor();
        await button("Live trace").click();
      }
      await page
        .locator(".row")
        .filter({ hasText: v === "A" ? "1180" : "1062" })
        .click();
      await page
        .locator(".inspector")
        .getByText(/Express received/)
        .waitFor();
      await page
        .getByRole("region", { name: "Source inspector" })
        .getByRole("status")
        .filter({ hasText: /Showing POST \/api\/checkout in server\.ts, line/ })
        .waitFor({ state: "attached" });
      await page
        .getByRole("button", {
          name: /POST \/api\/checkout.*Source server\.ts, line/,
          pressed: true,
        })
        .waitFor();
      await page
        .locator(".inspector")
        .getByText(/server.ts:/)
        .first()
        .waitFor();
      assert.equal(await page.locator(".row").count(), v === "A" ? 5 : 6);
      await button("Latest").click();
      await shop.close();
    }
    await button("Architecture").click();
    const observedLink = page.locator(".graph-link.observed").first();
    const traceFlow = page.locator(".trace-flow").first();
    await observedLink.waitFor();
    await traceFlow.waitFor();
    assert.equal(
      await traceFlow.evaluate((path) => getComputedStyle(path).stroke),
      "rgb(164, 255, 190)",
    );
    const staticLink = page
      .locator(
        ".map-connection:not(.observed-thread) .graph-link:not(.inferred)",
      )
      .first();
    assert.match(
      await staticLink.evaluate((path) => getComputedStyle(path).stroke),
      /^rgb\((116, 134, 166|151, 181, 172)\)$/,
    );
    const order = await page
      .locator(".execution-order li button")
      .allTextContents();
    assert.match(order[0], /^1checkout$/);
    assert(
      order.findIndex((label) => label.includes("POST /api/checkout")) >
        order.findIndex((label) => label.includes("cartService")),
    );
    const connection = page
      .locator(".map-connection")
      .filter({ has: page.locator(".graph-link.observed") })
      .first();
    assert.equal(await connection.getByRole("img").count(), 0);
    const point = await connection.locator(".link-hit").evaluate((element) => {
      const path = element as SVGPathElement;
      const matrix = path.getScreenCTM()!;
      for (let fraction = 0.2; fraction < 0.9; fraction += 0.05) {
        const { x, y } = path
          .getPointAtLength(path.getTotalLength() * fraction)
          .matrixTransform(matrix);
        if (document.elementFromPoint(x, y) === path) return { x, y };
      }
      return null;
    });
    assert(point, "A visible connection should accept pointer input");
    await page.mouse.move(point.x, point.y);
    assert.equal(
      await connection
        .locator(".link-spark")
        .evaluate((path) => getComputedStyle(path).animationName),
      "connection-spark",
    );
    assert.equal(
      await traceFlow.evaluate((path) => getComputedStyle(path).animationName),
      "trace-travel",
    );
    assert.equal(
      await traceFlow.evaluate(
        (path) => getComputedStyle(path).animationIterationCount,
      ),
      "2",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await connection
        .locator(".link-spark")
        .evaluate((path) => getComputedStyle(path).animationName),
      "none",
    );
    await traceFlow.waitFor({ state: "hidden" });
    await observedLink.waitFor();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.screenshot({ path: env.LENS_DATA + "/observed-graph.png" });
    await page.getByLabel("Map trace").selectOption("static");
    await page.locator(".execution-order").waitFor({ state: "hidden" });
    assert(await button("Play trace").isDisabled());
    await page.getByLabel("Map trace").selectOption("");
    await page.locator(".execution-order").waitFor();
    await button("Play trace").click();
    await page.getByText("Playing · Step 1 of 6", { exact: true }).waitFor();
    assert.equal(await page.locator(".playback-connection").count(), 0);
    const playbackSource = page.locator(
      ".inspector .source-panel[data-playback-status]",
    );
    await playbackSource
      .locator("code .highlight")
      .filter({ hasText: /function checkout/ })
      .first()
      .waitFor();
    await page.getByText("Playing · Step 2 of 6", { exact: true }).waitFor();
    assert.equal(await page.locator(".playback-connection").count(), 1);
    assert.match(
      (await page.locator(".playback-connection").getAttribute("aria-label")) ??
        "",
      /checkout → cartService/,
    );
    await playbackSource
      .locator("code .highlight")
      .filter({ hasText: /function cartService/ })
      .first()
      .waitFor();
    assert.equal(
      await page
        .locator(".playback-connection .graph-link")
        .evaluate((path) => getComputedStyle(path).stroke),
      "rgb(67, 235, 149)",
    );
    await button("Pause").click();
    const pausedStep = await page
      .locator(".execution-order [aria-current=step]")
      .textContent();
    await delay(1050);
    assert.equal(
      await page.locator(".execution-order [aria-current=step]").textContent(),
      pausedStep,
    );
    await button("Resume").click();
    await page.getByText("Playing · Step 3 of 6", { exact: true }).waitFor();
    assert.match(
      (await page.locator(".playback-connection").getAttribute("aria-label")) ??
        "",
      /cartService → cartService/,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator(".playback-spark").waitFor({ state: "hidden" });
    await page.locator(".playback-connection .graph-link").waitFor();
    await page.getByText("Playing · Step 4 of 6", { exact: true }).waitFor();
    await playbackSource
      .locator(".source-tab")
      .getByText("server.ts", { exact: true })
      .waitFor();
    await playbackSource
      .locator("code .highlight")
      .filter({ hasText: /app\.post\("\/api\/checkout"/ })
      .first()
      .waitFor();
    await page
      .getByText("Replay complete · Step 6 of 6", { exact: true })
      .waitFor();
    assert.match(await page.locator(".playback-node").innerText(), /tax/);
    await playbackSource
      .locator(".source-tab")
      .getByText("tax.ts", { exact: true })
      .waitFor();
    await playbackSource
      .locator("code .highlight")
      .filter({ hasText: /function tax/ })
      .first()
      .waitFor();
    await button("Replay").click();
    await page.getByText("Playing · Step 1 of 6", { exact: true }).waitFor();
    await button("Stop playback").click();
    await page.locator(".playback-status").waitFor({ state: "hidden" });
    assert(
      await button("Play trace").evaluate(
        (control) => control === document.activeElement,
      ),
    );
    await playbackSource.waitFor({ state: "hidden" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await button("Changes").click();
    const laterPopup = page.waitForEvent("popup");
    await retest
      .getByRole("link", { name: "Open B to retest", exact: true })
      .click();
    const laterShop = await laterPopup;
    await laterShop
      .getByRole("button", { name: "Add to cart", exact: true })
      .click();
    await laterShop.getByText(/Cart · 1/).waitFor();
    await addResult.getByText("Unchanged", { exact: true }).waitFor();
    const firstRunTime = await addResult
      .locator("time")
      .getAttribute("datetime");
    await retest
      .getByRole("status")
      .getByText("0 still needs testing", { exact: true })
      .waitFor();
    const matchingReport = await downloadRetest();
    assert.match(matchingReport, /## Unchanged\n\n### add/);
    assert.match(matchingReport, /## Still needs testing\n\nNone\./);
    await laterShop
      .getByRole("button", { name: "Add to cart", exact: true })
      .click();
    await laterShop.getByText(/Cart · 2/).waitFor();
    await addResult.getByText("Changed", { exact: true }).waitFor();
    const updatedReport = await downloadRetest();
    assert.match(updatedReport, /Count 1.*Count 2/);
    assert.match(updatedReport, /## Unchanged\n\nNone\./);
    assert.notEqual(
      await addResult.locator("time").getAttribute("datetime"),
      firstRunTime,
    );
    await addResult.getByText("Review recorded steps", { exact: true }).click();
    await addResult.getByText(/Count 1.*Count 2/).waitFor();
    await laterShop.close();
    await retest
      .getByText("Changed symbol recorded · B", { exact: true })
      .waitFor();
    await retest
      .getByText("1 recorded action has no linked change evidence.", {
        exact: false,
      })
      .waitFor();
    await retest
      .getByRole("button", { name: /discount.*B\/price\.ts/ })
      .click();
    await page
      .locator(".inspector h2")
      .getByText("discount", { exact: true })
      .waitFor();
    await checkoutResult
      .getByRole("button", { name: "Open in Compare", exact: true })
      .click();
    for (const [name, v] of [
      ["Baseline", "A"],
      ["Candidate", "B"],
    ]) {
      const el = page.getByLabel(name, { exact: true });
      assert.match(
        (await el.locator("option:checked").textContent()) ?? "",
        new RegExp(v + " · checkout"),
      );
    }
    await button("Compare sessions").click();
    await page.locator(".added").filter({ hasText: "discount" }).waitFor();
    assert.equal(await page.locator(".diff.unchanged").count(), 0);
    await page.getByRole("checkbox", { name: "Show unchanged" }).check();
    await page.locator(".diff.unchanged").first().waitFor();
    await page.getByRole("checkbox", { name: "Show unchanged" }).uncheck();
    const text = await page.locator(".modified").innerText();
    assert.match(text, /1180/);
    assert.match(text, /1062/);
    await page.locator(".added button").click();
    await page
      .locator(".inspector")
      .getByText(/B\/price.ts:/)
      .first()
      .waitFor();
    await page.screenshot({ path: env.LENS_DATA + "/comparison.png" });
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const scheme of ["dark", "light"]) {
        if ((await page.locator("html").getAttribute("data-theme")) !== scheme)
          await button(`Switch to ${scheme} mode`).click();
        for (const view of [
          "Architecture",
          "Live trace",
          "Compare",
          "Changes",
          "Projects",
          "Help",
        ]) {
          await button(view).click();
          await page
            .getByRole("heading", {
              level: 1,
              name:
                view === "Architecture"
                  ? "Architecture map"
                  : view === "Projects"
                    ? "Local projects"
                    : view,
              exact: true,
            })
            .waitFor();
          if (view === "Architecture")
            await page
              .locator(".graph-link.observed")
              .first()
              .waitFor({ state: "attached" });
          if (view === "Live trace")
            await page.locator(".timeline .row").first().waitFor();
          if (view === "Compare") await page.locator(".diff.added").waitFor();
          if (view === "Changes")
            await page.getByText(/changed files ·/).waitFor();
          if (view === "Projects")
            await page
              .getByText("Connect your own project", { exact: true })
              .click();
          if (view === "Help") {
            await page.getByRole("link", { name: "FAQ", exact: true }).click();
            await page
              .getByText("Why are there no traces?", { exact: true })
              .click();
            await page
              .getByText(/Select your instrumented snapshot in Live trace/)
              .waitFor();
          }
          assert(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          if (width === 320) {
            assert(
              await page
                .getByRole("navigation", { name: "Workspace" })
                .evaluate((nav) => nav.clientWidth === nav.scrollWidth),
            );
          }
          await auditAccessibility(
            page,
            `${view} at ${width}px in ${scheme} mode`,
          );
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await button("Switch to dark mode").click();
    await page.reload();
    await button("Compare").click();
    await page.locator(".saved-comparisons summary").click();
    await page.locator(".scroll .bar button").first().click();
    await page.locator(".added").waitFor();
    await button("Live trace").click();
    page.once("dialog", (d) => d.accept());
    await button("Delete trace").click();
    await page.getByText("4 sessions").waitFor();
    await page.getByLabel("Filter sessions").fill("absent-session");
    await page.getByText(/No matching sessions/).waitFor();
    await page.getByLabel("Filter sessions").fill("");
    const downloading = page.waitForEvent("download");
    await button("Anonymous trace").click();
    const report = readFileSync(await (await downloading).path(), "utf8");
    assert.match(report, /http-server/);
    assert(!/checkout|server.ts|₹/.test(report));
    await button("Projects").click();
    await page.screenshot({ path: env.LENS_DATA + "/projects.png" });
    await button("Help").press("Enter");
    await page.getByRole("heading", { level: 1, name: "Help" }).waitFor();
    assert.equal(await button("Help").getAttribute("aria-current"), "page");
    await page.waitForFunction(
      () => document.activeElement?.id === "studio-content",
    );
    await page.getByRole("link", { name: "FAQ", exact: true }).press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "help-faq");
    const faq = page.getByRole("searchbox", { name: "Search FAQ" });
    await faq.fill("unmatched question");
    await page
      .getByText("No matching questions. Try a different search.")
      .waitFor();
    await faq.fill("keyboard");
    await page
      .getByText("How do I navigate with the keyboard?", { exact: true })
      .press("Enter");
    await page.getByText(/Press Tab to reach the Skip to workspace/).waitFor();
    await page
      .getByText("Why are there no traces?", { exact: true })
      .waitFor({ state: "hidden" });
    await faq.fill("");
    await page.getByRole("link", { name: "How to use", exact: true }).click();
    await page.screenshot({ path: env.LENS_DATA + "/help.png" });
    await button("Open project setup").click();
    await page.getByText("Enable the Vite plugin", { exact: true }).waitFor();
    assert.match(
      await page.locator(".setup-guide .command").innerText(),
      /npm run analyze/,
    );
    await button("Help").click();
    await button("Try Parcel Desk").click();
    await page.getByRole("heading", { name: "Live trace" }).waitFor();
    await page.waitForFunction(
      () => document.activeElement?.id === "studio-content",
    );
    const deskPopup = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Open Automatic" }).click();
    const desk = await deskPopup;
    await desk.getByRole("button", { name: "Receive" }).click();
    await page
      .locator(".row")
      .filter({ hasText: "POST /api/parcels" })
      .waitFor();
    await desk.close();
    const project = env.LENS_DATA + "/independent";
    mkdirSync(project);
    const ledger =
      "class Ledger { total() { return 42; } reset() { return 0; } }";
    for (const action of ["raise", "lower"]) {
      writeFileSync(
        project + "/Meter.jsx",
        "export function Meter(){function " +
          action +
          "(){return 2} return <button onClick={" +
          action +
          "}>Test</button>}\n" +
          ledger,
      );
      execFileSync(
        process.execPath,
        ["--import", "tsx", "main.ts", "analyze", project],
        { env },
      );
      await button("Projects").click();
      const entries = page.getByRole("button", { name: /independent ·/ });
      await entries.nth(action === "raise" ? 0 : 1).waitFor();
      await entries.first().click();
      await page
        .locator(".card button")
        .filter({ hasText: action })
        .first()
        .waitFor();
    }
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin: url });
    await page.locator(".card button").filter({ hasText: "total" }).click();
    await button("Copy method").click();
    await page.getByText("Copied total", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      "total() { return 42; }",
    );
    await button("Copy class").click();
    await page.getByText("Copied whole class", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      ledger,
    );
    await page.locator(".card button").filter({ hasText: "lower" }).click();
    await page
      .locator(".inspector")
      .getByText(/Meter.jsx:1/)
      .first()
      .waitFor();
    await button("Changes").click();
    await page.locator(".added button").filter({ hasText: "lower" }).click();
    await page.locator(".inspector h2").getByText("lower").waitFor();
    await page.locator(".removed button").filter({ hasText: "raise" }).click();
    await page.locator(".inspector h2").getByText("raise").waitFor();
    await page.getByText(/Potential impact/).click();
    await page
      .locator(".inspector details p")
      .filter({ hasText: /Meter.jsx#Meter/ })
      .first()
      .waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Architecture").click();
    await explorerDivider.waitFor({ state: "hidden" });
    await inspectorDivider.waitFor({ state: "hidden" });
    await explorer.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Architecture map" }).waitFor();
    await page.locator(".card button").filter({ hasText: "lower" }).click();
    await page.locator(".inspector h2").getByText("lower").waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await button("Switch to light mode").click();
    assert.equal((await theme()).scheme, "light");
    await button("Switch to dark mode").click();
    await button("Files").click();
    await explorer.waitFor();
    const mobileFile = explorer.getByRole("button", {
      name: /^Meter\.jsx \d+ symbols?$/,
    });
    assert.equal(await mobileFile.getAttribute("aria-expanded"), "true");
    await mobileFile.click();
    await explorer
      .getByRole("list", { name: "Symbols in Meter.jsx" })
      .waitFor({ state: "hidden" });
    await button("Files").click();
    await explorer.waitFor({ state: "hidden" });
    await page.screenshot({
      path: env.LENS_DATA + "/mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await explorerDivider.waitFor();
    await inspectorDivider.waitFor();
    await page.waitForFunction(
      (width) =>
        document.querySelector("#source-inspector")!.getBoundingClientRect()
          .width === width,
      savedInspectorWidth,
    );
    assert.equal(await explorerWidth(), savedExplorerWidth);
    assert.equal(await inspectorWidth(), savedInspectorWidth);
    console.log(
      "PASS cart, checkouts, keyboard and pointer workspace resizing, source, comparison, deletion, report, reanalysis and mobile layout",
      env.LENS_DATA,
    );
  } finally {
    await browser.close();
  }
} finally {
  proc.kill();
}
