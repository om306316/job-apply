"use strict";
importScripts("shared/rules.js");
const R = globalThis.JobApplyRules;
const RADAR_URL = "https://opening-room-om306316.web.app/";

// Tabs the assistant may fill. Kept in session storage so a service-worker restart does not forget them.
const session = chrome.storage.session;
const local = chrome.storage.local;

async function getSet(name) { return new Set((await session.get(name))[name] || []); }
async function putSet(name, set) { await session.set({ [name]: [...set] }); }
async function getMap(name) { return (await session.get(name))[name] || {}; }
async function putMap(name, map) { await session.set({ [name]: map }); }

// Tab lists and the queue use read/modify/write in storage. Order their mutations, including toolbar and panel clicks.
let tabChanges = Promise.resolve();
function changeTabs(fn) {
  const result = tabChanges.then(fn);
  tabChanges = result.catch(() => {}); // keep later changes runnable; the caller receives the original rejection
  return result;
}
const offKey = (id) => `tabOff:${id}`;
async function writeArmed(tabId, value, isRadar, explicit) {
  const key = offKey(tabId);
  if (!explicit && (await session.get(key))[key]) return;
  const armed = await getSet("armed");
  const radar = await getSet("radar");
  value && !isRadar ? armed.add(tabId) : armed.delete(tabId);
  value && isRadar ? radar.add(tabId) : radar.delete(tabId);
  await session.set({ armed: [...armed], radar: [...radar], [key]: value ? false : isRadar ? "radar" : "application" });
  if (!value && isRadar) {
    const noted = await getMap("noted");
    delete noted[tabId];
    await putMap("noted", noted);
    if ((await local.get("queueRadarTabId")).queueRadarTabId === tabId)
      await local.remove(["queue", "queueIndex", "queueRadarTabId"]);
  }
  chrome.action.setBadgeText({ tabId, text: value ? "ON" : "" }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#18794e" }).catch(() => {});
  chrome.tabs.sendMessage(tabId, { type: "armed", value, radar: isRadar }).catch(() => {});
}

const setArmed = (id, value, isRadar = false) => changeTabs(() => writeArmed(id, value, isRadar, true));

async function setJob(tabId, job) {
  const jobs = await getMap("jobs");
  job ? (jobs[tabId] = job) : delete jobs[tabId];
  await putMap("jobs", jobs);
}

// Tabs opened from the Job Radar site (or from an armed tab) become armed automatically and inherit the job they belong to.
// A noopener link may leave openerTabId unset, so a fresh "Apply on official site" click noted by the radar page is matched by URL instead.
chrome.tabs.onCreated.addListener((tab) => changeTabs(async () => {
  const radar = await getSet("radar");
  const armed = await getSet("armed");
  const opener = tab.openerTabId;
  const fromRadar = opener != null && radar.has(opener);
  const parent = opener != null && !fromRadar && armed.has(opener) ? (await getMap("jobs"))[opener] : null;
  if (!fromRadar && !parent) {
    // The opener can be unset, or just the active tab, for a noopener link; the click noted by the radar page identifies the tab.
    const noted = await getMap("noted");
    const url = tab.pendingUrl || tab.url || "";
    const radarTabId = Object.keys(noted).map(Number).find((id) => radar.has(id) && R.noteMatchesTab(noted[id], url, Date.now()));
    if (radarTabId == null) {
      if (opener != null && armed.has(opener)) await writeArmed(tab.id, true, false, false);
      return;
    }
    const { job } = noted[radarTabId];
    delete noted[radarTabId];
    await putMap("noted", noted);
    await writeArmed(tab.id, true, false, false);
    await setJob(tab.id, { ...job, radarTabId });
    return;
  }
  await writeArmed(tab.id, true, false, false);
  if (fromRadar) {
    const noted = (await getMap("noted"))[opener];
    if (noted && R.noteMatchesTab(noted, "", Date.now())) await setJob(tab.id, { ...noted.job, radarTabId: opener });
  } else await setJob(tab.id, parent);
}));

chrome.tabs.onRemoved.addListener((tabId) => changeTabs(async () => {
  for (const name of ["armed", "radar", "applied"]) {
    const set = await getSet(name);
    if (set.delete(tabId)) await putSet(name, set);
  }
  await setJob(tabId, null);
  await session.remove(offKey(tabId));
}));

// The employer page's Apply button is clicked at most once per tab. Serialized so two frames cannot both win.
let claimChain = Promise.resolve();
function claimApply(tabId) {
  const run = async () => {
    const clicked = await getSet("applied");
    if (clicked.has(tabId)) return { ok: false };
    clicked.add(tabId);
    await putSet("applied", clicked);
    return { ok: true };
  };
  return (claimChain = claimChain.then(run, run));
}
async function releaseApply(tabId) {
  const clicked = await getSet("applied");
  if (clicked.delete(tabId)) await putSet("applied", clicked);
}

// Persist the toggle even if a refresh means the new content script is not listening yet.
function toggleTab(tab) {
  return changeTabs(async () => {
    const radar = await getSet("radar"), armed = await getSet("armed");
    const isRadar = tab.url ? R.isRadarHost(R.hostOf(tab.url)) : radar.has(tab.id) || (await session.get(offKey(tab.id)))[offKey(tab.id)] === "radar";
    await writeArmed(tab.id, !radar.has(tab.id) && !armed.has(tab.id), isRadar, true);
  });
}
chrome.action.onClicked.addListener(toggleTab);

async function readJson(path) {
  try { const response = await fetch(chrome.runtime.getURL(path)); return response.ok ? await response.json() : null; } catch { return null; }
}

async function getProfile() {
  const { profileOverride } = await local.get("profileOverride");
  return profileOverride || (await readJson("data/profile.json")) || (await readJson("data/profile.example.json"));
}

function toBase64(buffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Employer sites see the file under the user's chosen name (profile.resumeFileName, when set); the stored file is untouched.
async function getResume() {
  const { resumeOverride } = await local.get("resumeOverride");
  let resume = resumeOverride || null;
  if (!resume) {
    try {
      const response = await fetch(chrome.runtime.getURL("data/resume.pdf"));
      if (!response.ok) return null;
      resume = { name: "Resume.pdf", type: "application/pdf", base64: toBase64(await response.arrayBuffer()) };
    } catch { return null; }
  }
  const chosen = String((await getProfile())?.resumeFileName || "").trim();
  return chosen ? { ...resume, name: chosen } : resume;
}

async function startQueue(jobs, radarTabId) {
  const usable = [], skipped = [];
  const seen = new Set();
  for (const job of jobs) {
    if (!/^https:\/\//i.test(job.url) || seen.has(job.url)) continue;
    seen.add(job.url);
    (R.isAmazonHost(R.hostOf(job.url)) ? skipped : usable).push(job);
  }
  await local.set({ queue: usable, queueIndex: 0, queueRadarTabId: radarTabId ?? null });
  return { queued: usable.length, skipped: skipped.map((job) => `${job.company} - ${job.title}`) };
}

async function openNext() {
  const { queue = [], queueIndex = 0, queueRadarTabId = null } = await local.get(["queue", "queueIndex", "queueRadarTabId"]);
  const job = queue[queueIndex];
  if (!job) return { done: true, left: 0, job: null };
  await local.set({ queueIndex: queueIndex + 1 });
  const tab = await chrome.tabs.create({ url: job.url, active: true });
  await writeArmed(tab.id, true, false, false);
  await setJob(tab.id, { ...job, radarTabId: queueRadarTabId });
  return { job, left: queue.length - queueIndex - 1 };
}

async function focusRadar(preferredId) {
  if (preferredId != null && (await session.get(offKey(preferredId)))[offKey(preferredId)]) return;
  const radar = await getSet("radar");
  for (const id of [preferredId, ...radar]) {
    if (id == null || !radar.has(id)) continue;
    try {
      const tab = await chrome.tabs.get(id);
      await chrome.tabs.update(id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return;
    } catch { /* the tab is gone; try the next one */ }
  }
  await chrome.tabs.create({ url: RADAR_URL, active: true });
}

// The employer site showed a submission confirmation (or the user said so): ask the radar page to set this job to Applied.
async function applicationSubmitted(tabId) {
  const job = (await getMap("jobs"))[tabId];
  if (!job || !job.jobId) return { ok: false, reason: "no-job" };
  if (job.marked) return { ok: true, already: true };
  await setJob(tabId, { ...job, marked: true });
  const { pendingMarks = [] } = await local.get("pendingMarks");
  pendingMarks.push({ jobId: job.jobId, url: job.url, title: job.title, company: job.company, applyTabId: tabId, at: Date.now() });
  await local.set({ pendingMarks });
  await focusRadar(job.radarTabId);
  return { ok: true };
}

async function handle(message, sender) {
  const tabId = sender.tab?.id;
  switch (message.type) {
    case "getState": {
      if (message.initialize && sender.frameId === 0) await changeTabs(async () => {
        // A tab may navigate from Radar to an employer. Retire only the former document's registration.
        const radar = await getSet("radar");
        if (radar.delete(tabId)) await putSet("radar", radar);
        const key = offKey(tabId);
        if ((await session.get(key))[key] === "radar") await session.set({ [key]: "application" });
      });
      await tabChanges;
      const { paused = false, queue = [], queueIndex = 0 } = await local.get(["paused", "queue", "queueIndex"]);
      const job = tabId == null ? null : (await getMap("jobs"))[tabId];
      return {
        armed: tabId != null && (await getSet("armed")).has(tabId), paused, queueLeft: Math.max(0, queue.length - queueIndex),
        job: job ? { jobId: job.jobId, title: job.title, company: job.company, marked: !!job.marked } : null,
      };
    }
    case "getProfile": return { profile: await getProfile() };
    case "getResume": return await getResume();
    case "registerRadar": return changeTabs(async () => {
      const key = offKey(tabId);
      if ((await session.get(key))[key]) {
        await session.set({ [key]: "radar" });
        return { enabled: false };
      }
      const radar = await getSet("radar");
      radar.add(tabId);
      const armed = await getSet("armed");
      armed.delete(tabId);
      await session.set({ radar: [...radar], armed: [...armed] });
      const { queue = [], queueIndex = 0 } = await local.get(["queue", "queueIndex"]);
      return { enabled: true, queueLeft: Math.max(0, queue.length - queueIndex) };
    });
    case "noteApply": return changeTabs(async () => {
      if (!(await getSet("radar")).has(tabId)) return {};
      const noted = await getMap("noted");
      noted[tabId] = { job: message.job, at: Date.now() };
      await putMap("noted", noted);
      return {};
    });
    case "setArmed": {
      await setArmed(tabId, !!message.value, R.isRadarHost(R.hostOf(sender.url)));
      return { enabled: !!message.value };
    }
    case "startQueue": return changeTabs(async () => (await getSet("radar")).has(tabId) ? startQueue(message.jobs || [], tabId) : { queued: 0, skipped: [] });
    case "openNext": return changeTabs(async () => (await getSet("radar")).has(tabId) || (await getSet("armed")).has(tabId) ? openNext() : { done: true, left: 0 });
    case "applicationSubmitted": return changeTabs(async () => (await getSet("armed")).has(tabId) ? applicationSubmitted(tabId) : { ok: false });
    case "claimApply": return tabId == null ? { ok: false } : await claimApply(tabId);
    case "releaseApply": if (tabId != null) await releaseApply(tabId); return {};
    case "markResult":
      if (message.applyTabId != null) chrome.tabs.sendMessage(message.applyTabId, { type: "markResult", ok: !!message.ok, jobId: message.jobId }).catch(() => {});
      return {};
    case "report":
      chrome.tabs.sendMessage(tabId, { type: "frameReport", frameId: sender.frameId, report: message.report }, { frameId: 0 }).catch(() => {});
      return {};
    default: return {};
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handle(message, sender).then(sendResponse, (error) => sendResponse({ error: String(error) }));
  return true;
});
