"use strict";
// Small floating control panel rendered in a shadow root so page CSS cannot restyle or hide it.
(() => {
  const STYLE = `
    :host { all: initial; }
    .panel { position: fixed; left: auto; top: auto; right: 16px; bottom: 16px; z-index: 2147483647; width: 300px; box-sizing: border-box;
      font: 13px/1.4 system-ui, "Segoe UI", sans-serif; color: #f4f4f4; background: #1f1f24; border: 1px solid #4b4b57;
      border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,.45); padding: 12px; }
    .bar { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
    .head { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 600; cursor: grab; touch-action: none; user-select: none; }
    .head:active { cursor: grabbing; }
    .state { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #3a3a45; white-space: nowrap; }
    .state[data-tone="busy"] { background: #1d5fd1; } .state[data-tone="ok"] { background: #18794e; }
    .state[data-tone="wait"], .state[data-tone="paused"] { background: #b25e09; }
    .text { margin: 6px 0; color: #d9d9e0; } .text.small { font-size: 12px; color: #aeaeb9; }
    ul { margin: 2px 0 6px 16px; padding: 0; color: #ffd28a; font-size: 12px; max-height: 190px; overflow-y: auto; overflow-wrap: anywhere; }
    li { margin: 0 0 4px; } li span { color: #aeaeb9; }
    .list-title { margin: 6px 0 0; color: #ffd28a; font-size: 12px; font-weight: 600; }
    .row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    [data-buttons] { display: contents; }
    button { all: unset; cursor: pointer; padding: 6px 10px; border-radius: 8px; background: #34343f; font-size: 12px; }
    .close { padding: 0 5px; font-size: 18px; line-height: 24px; }
    button:hover { background: #44444f; } button:focus-visible { outline: 2px solid #7cb7ff; }
    button:disabled { opacity: .55; cursor: default; }
    button.primary { background: #f0a020; color: #1b1200; font-weight: 700; } button.primary:hover { background: #ffb84a; }
  `;

  // After the extension is reloaded or updated, a content script left in an open tab loses chrome.* (chrome.storage is undefined).
  const alive = () => { try { return !!(chrome.runtime?.id && chrome.storage?.local); } catch { return false; } };

  // onDead runs instead of a button's action once the extension context is gone, and when an action throws because of that.
  function createPanel(title, onDead, onOff, onContinue) {
    // Only one panel per page: drop one left behind by an older instance of this script.
    for (const old of document.querySelectorAll(`[data-job-apply-panel="${title}"]`)) old.remove();
    const host = document.createElement("div");
    host.setAttribute("data-job-apply-panel", title);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLE}</style><section class="panel" role="region" aria-label="${title}">
      <div class="bar"><div class="head" title="Drag to move" aria-label="Drag to move panel"><span>${title}</span><span class="state" role="status"></span></div>
      <button class="close" type="button" aria-label="Turn off assistant for this tab" title="Turn off assistant for this tab">&times;</button></div>
      <div class="text" data-text></div><div class="list-title" data-list-title hidden></div><ul data-list hidden></ul><div class="text small" data-note></div><div class="row"><span data-buttons></span>${onContinue ? '<button type="button" data-step disabled>Continue</button>' : ""}<button type="button" data-off>Turn off</button></div></section>`;
    document.documentElement.append(host);
    const $ = (selector) => root.querySelector(selector);
    // Both off buttons stay mounted while status updates replace the other actions.
    const turnOff = async () => {
      if (!alive()) return onDead();
      onOff(); // stop this document before waiting for the worker to persist and notify the other frames
      try {
        const reply = await chrome.runtime.sendMessage({ type: "setArmed", value: false });
        if (reply?.enabled !== false) throw new Error(reply?.error || "No confirmation from the background worker");
      } catch (error) {
        if (alive()) console.error("[job-apply] Stopped this page, but could not save Turn off for this tab:", error);
        else onDead();
      }
    };
    $(".close").addEventListener("click", turnOff);
    $("[data-off]").addEventListener("click", turnOff);
    const step = $("[data-step]");
    step?.addEventListener("click", event => {
      if (!alive()) return onDead();
      if (event.isTrusted && event.detail <= 1 && !step.disabled) onContinue();
    });
    const panel = $(".panel");
    const clampPosition = (left, top) => ({
      left: Math.max(0, Math.min(left, window.innerWidth - panel.offsetWidth)),
      top: Math.max(0, Math.min(top, window.innerHeight - panel.offsetHeight)),
    });
    const applyPosition = (left, top) => {
      const position = clampPosition(left, top);
      panel.style.left = `${position.left}px`;
      panel.style.top = `${position.top}px`;
      panel.style.right = "auto";
      panel.style.bottom = "auto";
      return position;
    };
    const savePosition = (left, top) => {
      if (!alive()) return;
      try {
        chrome.storage.local.set({ panelPosition: { left, top } }).catch((error) => { if (alive()) throw error; });
      } catch (error) {
        if (alive()) throw error;
      }
    };
    const dragHandle = $(".head");
    let drag = null;
    const onPointerMove = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const position = applyPosition(event.clientX - drag.offsetX, event.clientY - drag.offsetY);
      drag.left = position.left;
      drag.top = position.top;
    };
    const onPointerUp = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const moved = drag.moved;
      const { left, top } = drag;
      drag = null;
      if (dragHandle.hasPointerCapture(event.pointerId)) dragHandle.releasePointerCapture(event.pointerId);
      if (moved) savePosition(left, top);
    };
    dragHandle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      const rect = panel.getBoundingClientRect();
      const position = applyPosition(rect.left, rect.top);
      drag = { pointerId: event.pointerId, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, left: position.left, top: position.top, moved: false };
      dragHandle.setPointerCapture(event.pointerId);
    });
    dragHandle.addEventListener("pointermove", (event) => {
      if (drag && (Math.abs(event.movementX) > 0 || Math.abs(event.movementY) > 0)) drag.moved = true;
      onPointerMove(event);
    });
    dragHandle.addEventListener("pointerup", onPointerUp);
    dragHandle.addEventListener("pointercancel", onPointerUp);
    const onResize = () => {
      if (!panel.style.left || !panel.style.top) return;
      const position = applyPosition(Number.parseFloat(panel.style.left), Number.parseFloat(panel.style.top));
      if (alive()) savePosition(position.left, position.top);
    };
    window.addEventListener("resize", onResize);
    try {
      chrome.storage.local.get("panelPosition").then(({ panelPosition }) => {
        if (!alive() || !Number.isFinite(panelPosition?.left) || !Number.isFinite(panelPosition?.top)) return;
        const position = applyPosition(panelPosition.left, panelPosition.top);
        if (position.left !== panelPosition.left || position.top !== panelPosition.top) savePosition(position.left, position.top);
      }).catch((error) => { if (alive()) throw error; });
    } catch (error) {
      if (alive()) throw error;
    }
    return {
      host,
      // list items are strings, or [question, reason] pairs shown as "question — reason"
      update({ state = "", tone = "", text = "", note = "", list = [], listTitle = "", buttons = [], canContinue = false }) {
        const badge = $(".state");
        badge.textContent = state; badge.dataset.tone = tone;
        if (step) {
          step.disabled = !canContinue;
          step.title = canContinue ? "Go to the next application step" : "No safe next step available. Use the site directly.";
        }
        $("[data-text]").textContent = text;
        $("[data-note]").textContent = note;
        const title = $("[data-list-title]");
        title.hidden = !listTitle || !list.length;
        title.textContent = listTitle;
        const ul = $("[data-list]");
        ul.hidden = !list.length;
        ul.replaceChildren(...list.map((item) => {
          const li = document.createElement("li");
          if (Array.isArray(item)) {
            li.append(document.createTextNode(item[0]));
            if (item[1]) { const reason = document.createElement("span"); reason.textContent = ` — ${item[1]}`; li.append(reason); }
          } else li.textContent = item;
          return li;
        }));
        const row = $("[data-buttons]");
        row.replaceChildren(...buttons.map(({ label, onClick, primary, pressed }) => {
          const button = Object.assign(document.createElement("button"), { type: "button", textContent: label });
          if (primary) button.className = "primary";
          if (pressed !== undefined) button.setAttribute("aria-pressed", String(pressed));
          const dead = () => { try { onDead?.(); } catch { /* nothing left to clean up */ } };
          button.addEventListener("click", (event) => {
            if (!alive()) return dead();
            try { Promise.resolve(onClick(event)).catch((error) => { if (alive()) throw error; dead(); }); } catch (error) { if (alive()) throw error; dead(); }
          });
          return button;
        }));
      },
      destroy() { window.removeEventListener("resize", onResize); host.remove(); },
    };
  }

  globalThis.JobApplyUI = { createPanel, alive };
})();
