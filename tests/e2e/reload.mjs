// Regression: after the extension is reloaded, the content script left in an already-open tab must not throw
// ("Cannot read properties of undefined (reading 'set')" from its Pause button) and must remove its own panel.
import { chromium } from "playwright";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import * as F from "./fixtures.mjs";

const extensionPath = resolve(fileURLToPath(new URL("../../extension", import.meta.url)));
const PAGES = { "jobs.example.com/apply/1": F.GENERIC, "opening-room-om306316.web.app/": F.RADAR };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const panelCount = (page) => page.evaluate(() => document.querySelectorAll("[data-job-apply-panel]").length);
// Click the Pause/Resume button the way a user would, whether or not the panel is still there; true when a panel took the click.
const clickPause = (page) => page.evaluate(() => {
  for (const host of document.querySelectorAll("[data-job-apply-panel]")) {
    const button = [...host.shadowRoot.querySelectorAll("button")].find((b) => /Pause|Resume/.test(b.textContent));
    if (button) { button.click(); return true; }
  }
  return false;
});

const userDataDir = mkdtempSync(join(tmpdir(), "job-apply-reload-"));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: "chromium",
  headless: !process.env.E2E_HEADED,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});
let failed = null;
try {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const body = PAGES[`${url.hostname}${url.pathname}`];
    if (body && route.request().resourceType() === "document") return route.fulfill({ contentType: "text/html", body });
    return route.fulfill({ status: 404, body: "" });
  });
  const sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  await sw.evaluate(async () => chrome.storage.local.set({ paused: false }));

  const errors = [];
  const watch = (page) => page.on("pageerror", (error) => errors.push(error.message));
  const radar = await context.newPage();
  watch(radar);
  await radar.goto("https://opening-room-om306316.web.app/");
  const tab = await context.newPage();
  watch(tab);
  await tab.goto("https://jobs.example.com/apply/1");
  await tab.bringToFront();
  await sw.evaluate(async () => { const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await setArmed(active.id, true); });
  for (let i = 0; i < 60 && !(await panelCount(tab) && await panelCount(radar)); i++) await sleep(250);
  assert.equal(await panelCount(tab), 1, "armed tab shows one panel");
  assert.equal(await panelCount(radar), 1, "radar page shows one panel");

  process.stdout.write("- reload with panels open: old panels go quietly ... ");
  await sw.evaluate(() => chrome.runtime.reload()).catch(() => {});
  // Click Pause the whole time the extension is going away: before, during and after the old scripts lose chrome.*.
  let clicked = 0;
  for (let i = 0; i < 100 && ((await panelCount(tab)) || (await panelCount(radar))); i++) {
    for (const page of [tab, radar]) if (await clickPause(page)) clicked++;
    await sleep(100);
  }
  assert.ok(clicked > 0, "Pause was clicked on an old panel");
  assert.equal(await panelCount(tab), 0, "old assistant panel removed itself");
  assert.equal(await panelCount(radar), 0, "old radar panel removed itself");
  await sleep(4000); // a few more timer ticks of the orphaned scripts
  assert.deepEqual(errors, [], "no uncaught errors from the orphaned scripts");
  console.log("ok");
  console.log("Reload regression passed");
} catch (error) {
  failed = error;
} finally {
  await context.close().catch(() => {});
  rmSync(userDataDir, { recursive: true, force: true });
}
if (failed) { console.error(failed); process.exit(1); }
