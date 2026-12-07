"use strict";
// Job Radar integration: queue the jobs on screen, open each official application site one at a time, and
// (after the employer site confirms a submission) set that job's "Mark in tracker" dropdown to Applied.
(() => {
  const R = globalThis.JobApplyRules;
  if (!R.isRadarHost(location.hostname)) return;
  const send = (message) => new Promise((resolve) => {
    try { chrome.runtime.sendMessage(message, (reply) => { void chrome.runtime.lastError; resolve(reply); }); }
    catch { resolve(undefined); }
  });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // After the extension is reloaded or updated, this script lives on in the open tab with chrome.* gone; it then removes
  // its panel, listeners and timers instead of throwing from a button, timer or observer.
  let dead = false, enabled = false, revision = 0, observer = null, ticker = null;
  const live = () => !dead && globalThis.JobApplyUI.alive();
  function teardown() {
    if (dead) return;
    dead = true;
    setEnabled(false);
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* the API is already gone */ }
  }

  const ROW = "article.job-row[data-job-id]";
  const state = { paused: false, queueLeft: 0, note: "", skipped: [], marking: false, pending: 0, attempts: 0, stuck: "" };
  let panel = null, lastSignature = "";

  function jobFromRow(row) {
    const link = row.querySelector("a.official-apply[href]") || row.querySelector("a.job-title[href]");
    return {
      url: link?.href || "",
      jobId: row.dataset.jobId || "",
      title: (row.querySelector("a.job-title")?.textContent || "").replace(/↗/g, "").trim(),
      company: row.querySelector(".company-line > span:nth-child(2)")?.textContent?.trim() || "",
    };
  }

  function collectJobs() {
    return [...document.querySelectorAll("article.job-row:not(.applied-grid)")]
      .filter((row) => row.querySelector("a.official-apply[href]") && !row.querySelector(".closed"))
      .map(jobFromRow);
  }

  // Remember which job a manual "Apply on official site" click belongs to, so its tab can be tied back to this row.
  const noteApplyClick = (event) => {
    if (!enabled) return;
    const link = event.target.closest?.("a.official-apply, a.job-title");
    const row = link?.closest(ROW);
    if (row) send({ type: "noteApply", job: jobFromRow(row) });
  };

  async function startApplying() {
    const current = revision;
    const result = await send({ type: "startQueue", jobs: collectJobs() });
    if (!enabled || revision !== current || !result) return;
    state.skipped = result.skipped || [];
    state.queueLeft = result.queued;
    state.note = result.queued ? "" : "No openings with an official site found on this page.";
    if (result.queued) await openNext();
    render();
  }

  async function openNext() {
    const current = revision;
    const result = await send({ type: "openNext" });
    if (!enabled || revision !== current || !result) return;
    state.queueLeft = result.left || 0;
    state.note = result.job ? `Opened ${result.job.company} - ${result.job.title}. Review and press Next/Submit in that tab.` : "Queue finished.";
    render();
  }

  // ---------- Mark in tracker ----------
  const selectSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;

  function findRow(job) {
    const rows = [...document.querySelectorAll(ROW)].filter((row) => row.dataset.jobId === String(job.jobId));
    return rows.find((row) => row.querySelector("a.official-apply")?.href === job.url) || rows[0] || null;
  }

  // "set" = changed now, "done" = it was already marked, anything else explains why nothing happened yet.
  function tryMark(job) {
    const row = findRow(job);
    if (!row) return { result: "missing", row: null };
    const select = row.querySelector("select");
    if (!select) return { result: "readonly", row };
    if (select.value !== "not-applied") return { result: "done", row };
    if (select.disabled) return { result: "busy", row };
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.style.outline = "2px solid #f0a020";
    selectSetter.call(select, "applied");
    select.dispatchEvent(new Event("change", { bubbles: true }));
    setTimeout(() => { row.style.outline = ""; }, 2500);
    return { result: "set", row, select };
  }

  async function confirmMark(row, select, current) {
    for (let waited = 0; waited < 10000; waited += 250) {
      await sleep(250);
      if (revision !== current) return false;
      if (!row.isConnected) return true; // the row moves to the Applied tab once the tracker saves
      if (select.value === "applied" && !select.disabled) return true;
    }
    return false;
  }

  async function removePending(job, current) {
    const { pendingMarks = [] } = await chrome.storage.local.get("pendingMarks");
    if (revision !== current) return;
    await chrome.storage.local.set({ pendingMarks: pendingMarks.filter((mark) => !(mark.jobId === job.jobId && mark.at === job.at)) });
  }

  async function processMarks(manual = false) {
    if (!enabled || state.marking || state.paused) return;
    if (!live()) return teardown();
    const current = revision;
    state.marking = true;
    try {
      const { pendingMarks = [] } = await chrome.storage.local.get("pendingMarks");
      if (revision !== current || state.paused) return;
      state.pending = pendingMarks.length;
      if (manual) { state.attempts = 0; state.stuck = ""; }
      if (!pendingMarks.length) { state.attempts = 0; state.stuck = ""; return; }
      const job = pendingMarks[0];
      const { result, row, select } = tryMark(job);
      const label = `${job.company} - ${job.title}`.replace(/^ - | - $/g, "") || `#${job.jobId}`;
      const marked = result === "set" && await confirmMark(row, select, current);
      if (revision !== current) return;
      if (marked || result === "done") {
        await removePending(job, current);
        if (revision !== current) return;
        await send({ type: "markResult", applyTabId: job.applyTabId, jobId: job.jobId, ok: true });
        if (revision !== current) return;
        state.note = marked ? `Marked Applied: ${label}.` : `Already marked in the tracker: ${label}.`;
      } else {
        state.attempts++;
        if (state.attempts >= 40) {
          state.stuck = result === "readonly" ? `Sign in to Job Radar to mark ${label} as Applied, then press Retry marking.`
            : `Couldn't mark ${label}. Open the Openings tab, clear search/filters, then press Retry marking, or set "Mark in tracker" yourself.`;
        }
      }
    } finally {
      if (revision === current) {
        state.marking = false;
        const { pendingMarks = [] } = await chrome.storage.local.get("pendingMarks");
        if (revision === current) { state.pending = pendingMarks.length; render(); }
      }
    }
  }

  function render() {
    if (!enabled) return;
    if (!live()) return teardown();
    const count = collectJobs().length;
    const note = [state.stuck || state.note, state.pending && !state.stuck ? `Marking ${state.pending} submitted application(s) as Applied…` : "",
      state.skipped.length ? `Skipped (needs login): ${state.skipped.join(", ")}` : ""].filter(Boolean).join(" ");
    const signature = JSON.stringify([state.paused, state.queueLeft, note, state.pending, state.stuck, count]);
    if (panel && signature === lastSignature) return;
    lastSignature = signature;
    panel ||= globalThis.JobApplyUI.createPanel("Job Apply Assistant", teardown, () => setEnabled(false));
    panel.update({
      state: state.paused ? "Paused" : state.queueLeft ? `${state.queueLeft} queued` : "Ready",
      tone: state.paused ? "paused" : state.queueLeft ? "busy" : "ok",
      text: state.queueLeft
        ? "Open the next official application site when you have finished the current one."
        : `${count} opening(s) on screen. Start applying to open each official site; I fill the forms and you press Next/Submit.`,
      note,
      buttons: [
        { label: state.paused ? "▶ Resume" : "⏸ Pause", pressed: state.paused, primary: !state.queueLeft, onClick: () => chrome.storage.local.set({ paused: !state.paused }) },
        state.queueLeft ? { label: `Open next job ▶ (${state.queueLeft})`, primary: true, onClick: openNext } : { label: "Start applying", primary: true, onClick: startApplying },
        ...(state.stuck ? [{ label: "Retry marking", onClick: () => processMarks(true) }] : []),
      ],
    });
  }

  const onStorage = (changes, area) => {
    if (!enabled || area !== "local") return;
    if (changes.paused) { state.paused = !!changes.paused.newValue; if (!state.paused) processMarks(true); }
    if (changes.pendingMarks) processMarks(true);
    if (changes.queue || changes.queueIndex || changes.paused) syncState();
  };

  async function syncState() {
    const current = revision;
    const { paused = false, queue = [], queueIndex = 0 } = await chrome.storage.local.get(["paused", "queue", "queueIndex"]);
    if (!enabled || current !== revision) return;
    state.paused = paused;
    state.queueLeft = Math.max(0, queue.length - queueIndex);
    render();
  }
  function setEnabled(value) {
    revision++;
    enabled = value;
    observer?.disconnect();
    clearInterval(ticker); clearTimeout(render.timer);
    document.removeEventListener("click", noteApplyClick, true);
    try { chrome.storage.onChanged.removeListener(onStorage); } catch { /* extension reloaded */ }
    if (!enabled) {
      panel?.destroy(); panel = null;
      Object.assign(state, { note: "", skipped: [], pending: 0, marking: false, attempts: 0, stuck: "" });
      return;
    }
    document.addEventListener("click", noteApplyClick, true);
    chrome.storage.onChanged.addListener(onStorage);
    observer = new MutationObserver(() => { if (!live()) return teardown(); clearTimeout(render.timer); render.timer = setTimeout(render, 600); });
    observer.observe(document.body, { childList: true, subtree: true });
    ticker = setInterval(() => { if (!live()) return teardown(); if (state.pending && !state.stuck) processMarks(); }, 1500);
    syncState().then(() => processMarks(true));
  }
  const onMessage = (message) => {
    if (message.type === "armed" && message.radar) setEnabled(message.value);
  };
  chrome.runtime.onMessage.addListener(onMessage);
  send({ type: "registerRadar" }).then((reply) => { if (!dead && !revision && reply?.enabled) setEnabled(true); });
})();
