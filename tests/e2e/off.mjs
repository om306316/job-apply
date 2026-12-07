import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { RADAR } from "./fixtures.mjs";

const extensionPath = fileURLToPath(new URL("../../extension", import.meta.url));
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium", headless: !process.env.E2E_HEADED,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});
const radarUrl = "https://opening-room-om306316.web.app/";
// An autocomplete with no results makes the fallback mouse, keyboard and typing steps observable.
const slowForm = `<!doctype html><head><script>
window.edits = [];
for (const type of ["click", "mousedown", "keydown", "input"]) document.addEventListener(type, e => {
  if (e.target.id === "city") { edits.push([type, e.target.value]); console.log("city:" + type); }
}, true);</script></head><body><form><div><label for="city">City</label>
<input id="city" role="combobox" autocomplete="address-level2" aria-expanded="false"></div>
<label for="last">Last name</label><input id="last"></form></body>`;
const host = page => page.locator("[data-job-apply-panel]");
const off = page => host(page).getByRole("button", { name: "Turn off", exact: true });
const close = page => host(page).getByRole("button", { name: "Turn off assistant for this tab", exact: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, message) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (await test()) return; await wait(50); }
  assert.fail(message);
}
try {
  await ctx.route("**/*", route => route.fulfill({ contentType: "text/html", body:
    route.request().url().startsWith(radarUrl) ? RADAR : route.request().url().endsWith("/slow") ? slowForm : "<h1>Test job</h1>" }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await sw.evaluate(() => chrome.storage.local.set({ paused: true, profileOverride: { city: "Noida", lastName: "Tester" } }));
  const open = async url => { const p = await ctx.newPage(); await p.goto(url); return p; };
  const id = async page => {
    await page.bringToFront();
    return sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  };
  // Exercise the same callback registered with chrome.action.onClicked, not a direct write to tab storage.
  const toolbar = tabId => sw.evaluate(id => toggleTab({ id }), tabId);
  const enabled = (name, tabId) => sw.evaluate(async ([name, id]) => (await getSet(name)).has(id), [name, tabId]);
  const paused = () => sw.evaluate(async () => (await chrome.storage.local.get("paused")).paused);
  const radar = await open(radarUrl);
  const radarId = await id(radar);
  await close(radar).waitFor();
  const other = await open("https://jobs.example.com/other");
  const otherId = await id(other);
  await sw.evaluate(id => setArmed(id, true), otherId);
  await close(other).waitFor();
  const app = await open("https://jobs.example.com/slow");
  const appId = await id(app);
  await sw.evaluate(id => setArmed(id, true), appId);
  await host(app).getByRole("status").filter({ hasText: "Paused" }).waitFor();

  // While the mouse is held on the existing footer button, a status redraw starts the delayed City lookup.
  const center = async locator => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await app.mouse.move(...await center(off(app)));
  await app.mouse.down();
  const opening = app.waitForEvent("console", { predicate: msg => msg.text() === "city:click" });
  await sw.evaluate(() => chrome.storage.local.set({ paused: false }));
  await opening;
  await app.mouse.move(...await center(off(app)));
  await app.mouse.up();
  await until(async () => !(await enabled("armed", appId)), "Turn off click was lost across a redraw");
  await host(app).waitFor({ state: "detached" });
  const edits = await app.evaluate(() => window.edits);
  await wait(3500);
  assert.deepEqual(await app.evaluate(() => window.edits), edits, "no delayed mouse, keyboard or input events after turning off");
  assert.equal(await app.locator("#last").inputValue(), "");
  assert.equal(await paused(), false);
  assert.equal(await enabled("armed", otherId), true);
  await app.reload();
  await wait(750);
  assert.equal(await host(app).count(), 0);
  assert.deepEqual(await app.evaluate(() => window.edits), []);
  await toolbar(appId);
  await close(app).waitFor();
  await close(app).click();
  await until(async () => !(await enabled("armed", appId)), "header close must disarm the application");
  console.log("Application: footer off survives a redraw, cancels the active lookup, persists and can be re-enabled.");

  // Exercise Radar with a real mouse and verify close is outside the drag handle.
  const panel = host(radar).locator(".panel");
  await radar.bringToFront();
  const before = await panel.boundingBox();
  const [x, y] = await center(host(radar).locator(".head"));
  await radar.mouse.move(x, y); await radar.mouse.down();
  await radar.mouse.move(x + 40 - before.x, y + 32 - before.y, { steps: 6 }); await radar.mouse.up();
  await until(async () => { const b = await panel.boundingBox(); return Math.abs(b.x - 40) <= 1 && Math.abs(b.y - 32) <= 1; }, "title bar still drags");
  const saved = () => sw.evaluate(async () => (await chrome.storage.local.get("panelPosition")).panelPosition);
  await until(async () => (await saved())?.left === 40, "drag position saved");
  const position = await saved();
  const [cx, cy] = await center(close(radar));
  await radar.mouse.move(cx, cy); await radar.mouse.down(); await radar.mouse.move(cx + 4, cy + 2); await radar.mouse.up();
  await until(async () => !(await enabled("radar", radarId)), "header close must disable Radar");
  assert.deepEqual(await saved(), position, "close did not drag");
  await radar.evaluate(() => document.body.append(document.createElement("article")));
  await radar.reload();
  await sw.evaluate(() => chrome.storage.local.set({ paused: true }));
  await wait(1800);
  assert.equal(await host(radar).count(), 0, "storage, refresh and watcher do not recreate an off panel");
  assert.equal(await enabled("radar", radarId), false);
  await toolbar(radarId);
  await close(radar).waitFor();
  assert.ok(Math.abs((await panel.boundingBox()).x - position.left) <= 1);
  await host(radar).getByRole("status").filter({ hasText: "Paused" }).waitFor();
  await sw.evaluate(() => chrome.storage.local.set({ paused: false }));
  console.log("Radar: close is separate from dragging, stays off across refresh, and toolbar re-enable restores its position.");

  const count = ctx.pages().length;
  await radar.evaluate(() => {
    const root = document.querySelector("[data-job-apply-panel]").shadowRoot;
    [...root.querySelectorAll("button")].find(b => b.textContent === "Start applying").click();
    root.querySelector("[data-off]").click(); // before the startQueue reply can trigger openNext
  });
  await until(async () => !(await enabled("radar", radarId)), "Radar footer did not turn off");
  const queueOwner = () => sw.evaluate(async () => (await chrome.storage.local.get("queueRadarTabId")).queueRadarTabId);
  assert.equal(await queueOwner(), undefined);
  await wait(750);
  assert.equal(ctx.pages().length, count, "no job opened by the cancelled queue");
  const owner = await open(radarUrl + "?peer");
  const ownerId = await id(owner);
  const [job] = await Promise.all([ctx.waitForEvent("page"), host(owner).getByRole("button", { name: "Start applying" }).click()]);
  await close(job).waitFor();
  assert.equal(await queueOwner(), ownerId);
  await toolbar(radarId);
  await close(radar).click();
  await until(async () => !(await enabled("radar", radarId)), "Radar disabled again");
  assert.equal(await queueOwner(), ownerId, "another Radar tab's queue is preserved");
  assert.equal(await enabled("armed", otherId), true);
  assert.equal(await paused(), false);
  await close(owner).click();
  await until(async () => (await queueOwner()) === undefined, "own remaining queue was not cleared");
  await close(job).waitFor();
  console.log("Queue: close cancels a pending open, clears only the owner's queue and leaves other tabs enabled.");
} finally {
  await ctx.close();
}
