"use strict";
// Automatic filling only edits fields and picks answers; it never clicks
// Next / Continue / Submit / Review / Save and Continue / Apply Manually / Use My Last Application (see clickAllowed).
// Its only deliberate extra clicks are the job page's "Apply" entry button (once per tab), Workday's
// "Autofill with Resume", the SmartRecruiters "I'm interested" link, and (once) the Delete control of the extra
// Workday Education 2 entry. Runs only in tabs the user armed.
(() => {
  if (globalThis.__jobApplyFiller || globalThis.JobApplyRules.isRadarHost(location.hostname)) return;
  globalThis.__jobApplyFiller = true;

  const R = globalThis.JobApplyRules;
  const T = R.T;
  const isTop = window === window.top;
  const S = {
    armed: false, paused: false, profile: null, resumeFile: undefined, running: false, rerun: false,
    filling: false, allowedTarget: null, workdayChosen: false, filled: 0, failures: new WeakMap(),
    done: new WeakSet(), report: { state: "idle", left: [], note: "" }, frames: new Map(), panel: null,
    timer: null, interval: null, observer: null, queueLeft: 0, lastSignature: "", job: null, submitted: false, markNote: "",
    applyTried: false, applyUnclear: false, resumeAttempted: false, resumeNote: "", fileSeen: new WeakMap(),
    roots: new WeakSet(), touched: new WeakSet(), wrote: new WeakSet(), writes: new WeakMap(), scoped: null, workAuth: true, eduRemoved: false, flags: [],
    corrected: new WeakSet(), parseStart: 0, parseSeen: false, resumeSince: 0, langCount: 0, langAsk: false, langNote: "", langBusy: false,
  };

  // Each arming gets a fresh signal: even an immediate re-enable must not revive the previous pass's waits.
  const OFF = Symbol("tab turned off");
  let activation = null;
  const sleep = (ms) => new Promise((resolve, reject) => {
    const signal = activation?.signal;
    if (!signal || signal.aborted) return reject(OFF);
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    const cancel = () => { clearTimeout(timer); reject(OFF); };
    signal.addEventListener("abort", cancel, { once: true });
  });
  const unlessOff = (error) => { if (error !== OFF) throw error; };
  const send = (message) => new Promise((resolve) => {
    try { chrome.runtime.sendMessage(message, (reply) => { void chrome.runtime.lastError; resolve(reply); }); }
    catch { resolve(undefined); }
  });

  // After the extension is reloaded or updated, this script lives on in an already-open tab with chrome.* gone. It then removes
  // its panel, listeners and timers (live() / teardown()) instead of throwing from a button, timer or observer.
  let dead = false;
  const hooked = new Set();
  const live = () => !dead && globalThis.JobApplyUI.alive();
  function teardown() {
    if (dead) return;
    dead = true;
    S.armed = false;
    stop();
    for (const root of hooked) {
      root.removeEventListener("submit", guardSubmit, true);
      root.removeEventListener("click", guardClick, true);
      root.removeEventListener("input", noteEdit, true);
      root.removeEventListener("change", noteEdit, true);
    }
    hooked.clear();
    try { chrome.runtime.onMessage.removeListener(onMessage); chrome.storage.onChanged.removeListener(onStorage); } catch { /* the API is already gone */ }
    globalThis.__jobApplyFiller = false;
  }

  // ---------- DOM helpers ----------
  const visible = (el) => {
    if (!el.isConnected || !el.getClientRects().length) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };

  // Web components (SmartRecruiters' spl-*, for one) keep their fields in open shadow roots, which document.querySelectorAll
  // never enters. These helpers see through them; the assistant's own panel is skipped.
  const PANEL_SEL = "[data-job-apply-panel]";
  const parentOf = (node) => node.parentElement || (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
  function deepAll(selector, root = document) {
    const found = [];
    const walk = (scope) => {
      found.push(...scope.querySelectorAll(selector));
      for (const host of [scope, ...scope.querySelectorAll("*")]) {
        if (host.nodeType === 1 && host.shadowRoot && !host.matches(PANEL_SEL)) walk(host.shadowRoot);
      }
    };
    walk(root);
    return found;
  }
  const deepRoots = () => {
    const roots = [];
    const walk = (scope) => {
      for (const host of scope.querySelectorAll("*")) {
        if (host.shadowRoot && !host.matches(PANEL_SEL)) { roots.push(host.shadowRoot); walk(host.shadowRoot); }
      }
    };
    walk(document);
    return roots;
  };
  function closestDeep(el, selector) {
    for (let node = el; node; node = parentOf(node)) if (node.nodeType === 1 && node.matches(selector)) return node;
    return null;
  }
  function deepText(node, limit = 500, shownOnly = false) {
    let out = "";
    const walk = (parent) => {
      for (const child of parent.childNodes) {
        if (out.length > limit) return;
        if (child.nodeType === 3) out += `${child.nodeValue} `;
        else if (child.nodeType === 1) {
          // A hidden template or message ("Upload failed") is not what the page shows.
          if (shownOnly && (/^(?:SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(child.tagName) || child.hidden || getComputedStyle(child).display === "none")) continue;
          if (child.shadowRoot) walk(child.shadowRoot);
          walk(child);
        }
      }
    };
    walk(node);
    return T(out);
  }
  // The words a person actually sees. A web component's light-DOM children show only through its <slot>s, so slots are replaced by what
  // is assigned to them (SmartRecruiters keeps each question's text in the host's slot="label-content" element, and its options'
  // words inside nested shadow roots), and a shadow root is read instead of the host's own children.
  function renderedText(node, limit = 500) {
    let out = "";
    const walk = (n) => {
      if (out.length > limit) return;
      if (n.nodeType === 3) { out += `${n.nodeValue} `; return; }
      if (n.nodeType !== 1 || /^(?:SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(n.tagName)) return;
      if (n.tagName === "SLOT") {
        const assigned = n.assignedNodes({ flatten: true });
        (assigned.length ? assigned : [...n.childNodes]).forEach(walk);
      } else if (n.shadowRoot) [...n.shadowRoot.childNodes].forEach(walk);
      else n.childNodes.forEach(walk);
    };
    walk(node);
    return T(out);
  }
  const textOf = (node) => renderedText(node) || T(node.textContent);

  const visibleish = (el) => visible(el) || [...(el.labels || [])].some(visible) || (closestDeep(el, "label") && visible(closestDeep(el, "label")));
  const textOfIds = (ids, root = document) => T((ids || "").split(/\s+/).map((id) => { const node = root.getElementById?.(id); return node ? textOf(node) : ""; }).join(" "));
  const hintOf = (el) => T(`${el.getAttribute("name") || ""} ${el.id || ""} ${el.getAttribute("data-automation-id") || ""}`
    .replace(/[\[\]_.\-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"));
  const FILLABLE = "input:not([type=hidden]),select,textarea";

  // A control that only backs another widget (react-select keeps a transparent required input beside its search box).
  const isBackingInput = (el) => el.getAttribute("aria-hidden") === "true"
    || (el.tabIndex === -1 && el instanceof HTMLInputElement && el.getAttribute("role") !== "combobox" && getComputedStyle(el).opacity === "0");

  function ancestorLabel(el, tolerateGroup = false) {
    let node = parentOf(el);
    for (let depth = 0; node && depth < 4; depth++, node = parentOf(node)) {
      if (!tolerateGroup && deepAll(FILLABLE, node).filter((c) => !isBackingInput(c)).length > 1) break;
      for (const candidate of node.querySelectorAll("label,legend,[class*='label' i]")) {
        const text = textOf(candidate);
        if (!el.contains(candidate) && text && text.length <= 500) return text;
      }
    }
    return "";
  }

  // A component that keeps its question text in a slotted child of the host (<spl-input><span slot="label-content">…): the label
  // inside its shadow root is only the slot and the required mark, so the text is read from the nearest host that has one.
  const LABEL_SLOT_SEL = ":scope > [slot=label-content], :scope > [slot=label]";
  function slotLabel(el) {
    for (let node = el, depth = 0; node && depth < 5; node = parentOf(node), depth++) {
      if (node.nodeType !== 1) continue;
      for (const slotted of node.querySelectorAll(LABEL_SLOT_SEL)) {
        const text = R.tidyLabel(textOf(slotted)).text;
        if (text) return text;
      }
    }
    return "";
  }
  // The text of an option: what is shown (slotted or in a shadow root), else its accessible name.
  const optionText = (option) => textOf(option) || T(option.getAttribute("aria-label") || option.getAttribute("title"));

  // The question text as the page shows it: every source (aria-labelledby, <label for>, aria-label) deduplicated, with the
  // "*" / "Required" marks taken off and reported separately. Long legal questions are kept whole.
  function readLabel(el) {
    const labelIds = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(id => id !== el.id).join(" ");
    const parts = [textOfIds(labelIds, el.getRootNode()), ...[...(el.labels || [])].map(textOf), el.getAttribute("aria-label")]
      .map((part) => R.tidyLabel(part)).filter((part) => part.text);
    let required = parts.some((part) => part.required);
    let texts = parts.map((part) => part.text);
    texts = texts.filter((text, i) => !texts.some((other, j) => j !== i && R.compact(other).includes(R.compact(text)) && (R.compact(other).length > R.compact(text).length || j < i)));
    let text = texts.join(" ");
    if (!text) {
      const fallback = R.tidyLabel(slotLabel(el) || ancestorLabel(el) || el.getAttribute("placeholder"));
      text = fallback.text; required ||= fallback.required;
    }
    if (R.isWorkdayHost(location.hostname) && (!text || /^(?:search|select one)[.…]*$/i.test(text))) {
      const field = closestDeep(el, "[data-automation-id^='formField-']");
      const real = field?.querySelector("label,legend,[data-automation-id=fieldLabel]");
      if (real) { const label = R.tidyLabel(textOf(real)); text = label.text; required ||= label.required; }
    }
    return { text: R.tidyLabel(text).text.slice(0, 600), required };
  }
  const labelOf = (el) => readLabel(el).text;

  const AUTOCOMPLETE = { "given-name": "firstName", "family-name": "lastName", name: "fullName", email: "email", tel: "phone",
    "tel-national": "phone", "address-level2": "city", "address-level1": "state", "postal-code": "postalCode",
    country: "country", "country-name": "country", "street-address": "addressLine", "address-line1": "addressLine" };

  // Workday numbers its My Experience / Education entries (container data-automation-id "education-2", input id "education-2--school").
  function blockInfo(el) {
    for (let node = el; node; node = parentOf(node)) {
      const m = /^(workExperience|education)(?:Section)?-(\d+)$/.exec(node.getAttribute?.("data-automation-id") || "");
      if (m) return { kind: m[1] === "education" ? "education" : "work", n: Number(m[2]), el: node };
    }
    const own = `${el.id || ""} ${el.getAttribute?.("data-automation-id") || ""} ${el.getAttribute?.("name") || ""}`;
    const byId = /(workExperience|education)-(\d+)(?:--|\b)/.exec(own);
    return byId ? { kind: byId[1] === "education" ? "education" : "work", n: Number(byId[2]), el: null } : null;
  }

  const isComboEl = (el) => el.getAttribute("role") === "combobox" || el.getAttribute("aria-haspopup") === "listbox";
  const PICKER_SEL = `${FILLABLE},[role=combobox],button[aria-haspopup=listbox]`;
  // A country picker that sits beside the phone number input is the phone's country code, not a postal-address country.
  function inPhoneWidget(el) {
    for (let node = parentOf(el), depth = 0; node && depth < 5; node = parentOf(node), depth++) {
      if (!deepAll("input[type=tel]", node).length) continue;
      return deepAll(PICKER_SEL, node).filter((c) => !isBackingInput(c) && !c.contains(el) && !el.contains(c)).length <= 2;
    }
    return false;
  }

  function keyFor(el, label) {
    if (R.isReferralDetail(label)) return null;
    const screening = R.screeningKey(label, S.answers, [S.job?.company, location.hostname.split(".")[0], document.title, location.pathname.split("/")[1]]);
    if (screening !== undefined) return screening;
    const hint = hintOf(el);
    const answered = R.classifyScoped(label, S.answers) || R.allowedQuestion(label);
    if (answered) return answered;
    if (R.SENSITIVE_RE.test(`${label} ${hint}`)) return null;
    const auto = AUTOCOMPLETE[(el.getAttribute("autocomplete") || "").toLowerCase().split(" ").pop()];
    let key = R.classify(label) || auto || R.classify(hint) || (el.type === "email" ? "email" : el.type === "tel" ? "phone" : null);
    const block = blockInfo(el);
    if (block?.kind === "education" && block.n === 1 && !key) {
      if (/^from$/i.test(label)) key = "educationStartYear";
      else if (/^to(?:\s*\(actual or expected\))?$/i.test(label)) key = "graduationYear";
    }
    // Only the first education row is the degree on the resume; later rows are left for the user.
    if (block?.kind === "education" && block.n !== 1 && /^(?:educationStartYear|graduationYear|university|degree|fieldOfStudy)$/.test(key || "")) return null;
    // Workday's skills box is a typeahead of suggestions; the user's skills are never typed into it.
    if (key === "skills" && R.isWorkdayHost(location.hostname)) return null;
    if (isComboEl(el) && (key === "country" || (!key && /country|dial|calling/i.test(label))) && inPhoneWidget(el)) key = "phoneCode";
    if (!key && R.LANGUAGE_LEVEL_RE.test(label) && languageEntryFor(el)) return "languageProficiency";
    return key;
  }

  // Which of the profile's languages a Workday "Languages N" block is about, read from the dropdown value in the same block.
  function selectedText(node) {
    if (node instanceof HTMLSelectElement) return T(node.selectedOptions[0]?.textContent);
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) return T(node.value);
    return node.children.length ? "" : T(node.textContent);
  }
  function languageEntryFor(el) {
    const skills = R.languageSkills(S.profile);
    if (!skills.length) return null;
    for (let node = parentOf(el), depth = 0; node && depth < 8; node = parentOf(node), depth++) {
      const found = new Map();
      for (const candidate of node.querySelectorAll("*")) {
        if (candidate.closest("[role=listbox],[role=option]")) continue;
        const entry = R.languageEntry(S.profile, selectedText(candidate));
        if (entry) found.set(entry.name.toLowerCase(), entry);
      }
      if (found.size === 1) return [...found.values()][0];
      if (found.size > 1) return null;
    }
    return null;
  }

  const isRequired = (el, labelRequired) => el.required || el.getAttribute("aria-required") === "true" || !!labelRequired;

  // ---------- Safety: the only things automation may click ----------
  function submitCapable(el) {
    for (let node = el, depth = 0; node && depth < 4; node = parentOf(node), depth++) {
      if (node.tagName === "BUTTON" && node.type !== "button") return true;
      if (node.tagName === "INPUT" && ["submit", "image", "reset"].includes(node.type)) return true;
      if (node.tagName === "A" && node.hasAttribute("href") && node.getAttribute("role") !== "option") return true;
    }
    return false;
  }
  const CLICK_ROLES = new Set(["option", "radio", "checkbox", "menuitemradio", "menuitemcheckbox", "combobox"]);
  function clickAllowed(el) {
    if (!el || !el.isConnected || submitCapable(el)) return false;
    if (el.getAttribute("aria-haspopup") === "listbox" || CLICK_ROLES.has(el.getAttribute("role")) || el.getAttribute("data-automation-id") === "promptOption") return true;
    return el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox");
  }
  function safeClick(el) {
    if (!clickAllowed(el)) return false;
    S.filling = true;
    try { el.click(); } finally { S.filling = false; }
    return true;
  }
  // Defence in depth: while we are writing, drop any scripted submit or click on a navigation control. Submit events don't leave
  // a shadow root, so every open root gets the same listeners (see watchRoots).
  const guardSubmit = (event) => { if (S.filling && !event.isTrusted) { event.preventDefault(); event.stopImmediatePropagation(); } };
  const guardClick = (event) => {
    const target = event.composedPath?.()[0] || event.target;
    if (event.isTrusted && target instanceof Element) {
      const picker = closestDeep(target, "[role=combobox],button[aria-haspopup=listbox],select");
      if (picker) S.touched.add(picker);
    }
    if (S.filling && !event.isTrusted && target !== S.allowedTarget && submitCapable(target)) { event.preventDefault(); event.stopImmediatePropagation(); }
  };
  // Only the user's own (trusted) typing marks a field as edited by them; our synthetic events are untrusted.
  const noteEdit = (event) => { if (event.isTrusted) S.touched.add(event.composedPath?.()[0] || event.target); };
  function hookRoot(root) {
    hooked.add(root);
    root.addEventListener("submit", guardSubmit, true);
    root.addEventListener("click", guardClick, true);
    root.addEventListener("input", noteEdit, true);
    root.addEventListener("change", noteEdit, true);
  }
  hookRoot(document);
  function watchRoots() {
    for (const root of deepRoots()) {
      if (S.roots.has(root)) continue;
      S.roots.add(root);
      hookRoot(root);
      S.observer?.observe(root, { childList: true, subtree: true });
    }
  }

  // ---------- Writers ----------
  // The value setter comes from the element's own prototype chain (so any realm and any form control works); an element with no
  // value property is left alone.
  function nativeSet(el, value) {
    for (let proto = Object.getPrototypeOf(el); proto; proto = Object.getPrototypeOf(proto)) {
      const set = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (set) { set.call(el, value); return true; }
    }
    if (!("value" in el)) return false;
    el.value = value;
    return true;
  }
  function setValue(el, value) {
    S.filling = true;
    try {
      if (!nativeSet(el, value)) return;
      for (const type of ["input", "change", "blur"]) el.dispatchEvent(new Event(type, { bubbles: true }));
    } finally { S.filling = false; }
  }

  // The country-code picker beside a phone number box (Workday's "Country Phone Code", a calling-code select), or null.
  function codeSelectorFor(el) {
    for (let node = parentOf(el), depth = 0; node && depth < 5; node = parentOf(node), depth++) {
      const pickers = deepAll(PICKER_SEL, node).filter((c) => c !== el && !isBackingInput(c) && !c.contains(el) && !el.contains(c) && (c.tagName === "SELECT" || isComboEl(c)));
      if (!pickers.length) continue;
      if (pickers.length > 2) return null;
      return pickers.find((c) => /country|dial|calling|phone code|\+\d|india/i.test(`${readLabel(c).text} ${c.getAttribute("aria-label") || ""} ${c.id} ${c.getAttribute("name") || ""} ${c.tagName === "SELECT" ? c.selectedOptions[0]?.textContent || "" : T(c.value || c.textContent)}`)) || null;
    }
    return null;
  }

  function phoneFor(el) {
    return R.phoneValue(S.profile, { separateCode: !!codeSelectorFor(el), placeholder: el.placeholder, maxLength: el.maxLength });
  }

  const PLACEHOLDER_RE = /^(?:select(?: one| an option)?|choose|please select|--+)\.{0,3}$/i;

  function groupLabel(radios) {
    const first = radios[0];
    const fieldset = closestDeep(first, "fieldset,[role=radiogroup],[role=group]");
    const own = fieldset && (fieldset.querySelector("legend")?.textContent || textOfIds(fieldset.getAttribute("aria-labelledby"), fieldset.getRootNode()) || fieldset.getAttribute("aria-label"));
    return R.tidyLabel(own || ancestorLabelForGroup(radios));
  }
  function ancestorLabelForGroup(radios) {
    let node = parentOf(radios[0]);
    while (node && !radios.every((radio) => node.contains(radio))) node = parentOf(node);
    for (let depth = 0; node && depth < 4; depth++, node = parentOf(node)) {
      const optionLabels = new Set(radios.flatMap((radio) => [...(radio.labels || [])]));
      for (const candidate of node.querySelectorAll("label,legend,[class*='label' i],p,h3,h4")) {
        const text = T(candidate.textContent);
        if (text && text.length <= 600 && !optionLabels.has(candidate) && !radios.some((r) => candidate.contains(r))) return text;
      }
    }
    return "";
  }

  // ---------- Combobox state ----------
  const COMBO_QUERY = `${FILLABLE},[role=combobox],button[aria-haspopup=listbox]`;
  // What a custom select renders once something is chosen: react-select's single value and chips (their remove buttons are named
  // "Remove <option>"), Workday's selected items, and an intl-tel-input dial code. The search input itself stays empty.
  const CHOSEN_SEL = "[class*=single-value i],[class*=singleValue i],[class*=multi-value i],[class*=multiValue i],[aria-label^='Remove ' i],[data-automation-id*=selectedItem],[data-automation-id*=selected-item],[data-automation-id*=multiSelectItem],[class*=dial-code i]";
  const comboInput = (el) => (el instanceof HTMLInputElement ? el : [...el.querySelectorAll("input:not([type=hidden])")].find((i) => !isBackingInput(i)) || null);

  // The part of the page that belongs to this one field: grow from the control while no other field is in the way.
  function territory(el) {
    let best = el;
    for (let node = parentOf(el), depth = 0; node && depth < 5; node = parentOf(node), depth++) {
      const others = deepAll(COMBO_QUERY, node).filter((c) => c !== el && !el.contains(c) && !c.contains(el) && !isBackingInput(c));
      if (others.length) break;
      best = node;
    }
    return best;
  }
  const hasChosenText = (node) => (node.getAttribute("aria-label") || T(node.textContent)) && !PLACEHOLDER_RE.test(T(node.textContent));
  const chipText = el => deepAll(CHOSEN_SEL, territory(el)).filter(visible)
    .map(n => T(n.getAttribute("aria-label") || n.textContent).replace(/^remove\s+/i, "")).filter(Boolean);
  const chosenValues = el => el instanceof HTMLSelectElement ? [...el.selectedOptions].map(o => T(o.textContent)) :
    [...chipText(el), el.tagName === "BUTTON" ? T(el.textContent) : T(el.value)].filter(Boolean);

  function needsScreeningYes(el, key) {
    return (key === "jobLocationEligibility" || key === "over18") && /^yes$/i.test(S.answers?.[key]) && !S.touched.has(el)
      && !S.corrected.has(el) && chosenValues(el).some(v => /^no$/i.test(v));
  }
  // Education 1's school search text typed but not chosen yet (nothing rendered as selected) is still an open question.
  function schoolSearchPending(el) {
    if (!(el instanceof HTMLInputElement) || !el.value.trim() || blockInfo(el)?.kind !== "education" || blockInfo(el).n !== 1) return false;
    const edu = R.educationEntry(S.profile);
    return edu && [edu.searchText, edu.school, ...(edu.parsedSchoolAliases || [])].some(v => R.compact(v) === R.compact(el.value))
      && !S.touched.has(el) && !deepAll(CHOSEN_SEL, territory(el)).some(hasChosenText);
  }
  function comboAnswered(el) {
    const own = el instanceof HTMLInputElement ? T(el.value) : el.tagName === "BUTTON" ? T(el.textContent) : "";
    if (schoolSearchPending(el)) return false;
    // Text typed into an autocomplete whose suggestions are still showing has not been chosen yet.
    if (own && el instanceof HTMLInputElement && el.getAttribute("aria-autocomplete") && el.getAttribute("aria-expanded") === "true" && visibleOptions().length) return false;
    if (own && !PLACEHOLDER_RE.test(own)) return true;
    const area = territory(el);
    if (deepAll(CHOSEN_SEL, area).some(hasChosenText)) return true;
    // react-select shows the chosen value in a sibling of the search box's container, with no stable class name to rely on.
    const box = el instanceof HTMLInputElement ? el.parentElement : null;
    const valueArea = box?.parentElement;
    // Only a value container that holds nothing but this control counts; a form full of other fields is not one.
    if (!box || !valueArea || deepAll(COMBO_QUERY, valueArea).some((c) => c !== el && !isBackingInput(c))) return false;
    return [...valueArea.children].some((sibling) => sibling !== box
      && !sibling.matches("[class*=placeholder i],[aria-live],[role=listbox],[class*=indicator i],label,legend,button,a,h1,h2,h3,h4,h5,h6") && !sibling.shadowRoot
      && !deepAll(COMBO_QUERY, sibling).length
      && T(sibling.textContent) && !PLACEHOLDER_RE.test(T(sibling.textContent)));
  }

  // The application city comes from the profile. Correct a conflicting prefill, but preserve a value the user changed.
  function cityNeedsCorrection(el, key) {
    if (key !== "city" || !(el instanceof HTMLInputElement) || S.touched.has(el) || S.corrected.has(el)) return false;
    if (S.parseStart && !parseSettled()) return false;
    const wanted = T(S.profile?.city).toLowerCase(), value = T(el.value);
    return !!wanted && !!value && value.split(/[,(]/)[0].trim().toLowerCase() !== wanted;
  }

  // ---------- Scan ----------
  function scan() {
    const items = [];
    const seenGroups = new Set();
    const candidates = deepAll(`${FILLABLE},[role=combobox],button[aria-haspopup=listbox],[role=radiogroup]`);
    const radioInputs = candidates.filter((c) => c.tagName === "INPUT" && c.type === "radio");
    for (const el of candidates) {
      const tag = el.tagName;
      const type = (el.type || "").toLowerCase();
      if (tag === "INPUT" && type === "file") { items.push({ kind: "file", el }); continue; }
      if (el.disabled || (el.readOnly && !isComboEl(el)) || S.done.has(el)) continue;
      const role = el.getAttribute("role");
      const block = blockInfo(el);
      // Workday's My Experience entries are corrected by their own routine, which knows which entry is which.
      if (block?.kind === "work") continue;
      if (role === "radiogroup") {
        const options = [...el.querySelectorAll("[role=radio]")];
        if (options.length && visible(el) && !options.some((o) => o.getAttribute("aria-checked") === "true")) {
          const read = R.tidyLabel(textOfIds(el.getAttribute("aria-labelledby"), el.getRootNode()) || el.getAttribute("aria-label") || ancestorLabel(el, true));
          items.push({ kind: "ariaRadio", el, options, label: read.text, key: keyFor(el, read.text), required: isRequired(el, read.required) });
        }
        continue;
      }
      if (isComboEl(el)) {
        if (!visible(el) || candidates.some((other) => other !== el && isComboEl(other) && el.contains(other))) continue; // keep the inner box of a wrapper
        const read = readLabel(el);
        const key = keyFor(el, read.text);
        if (comboAnswered(el)) {
          if (cityNeedsCorrection(el, key) || needsScreeningYes(el, key)) items.push({ kind: "combo", el, label: read.text, key, correct: true });
          continue;
        }
        items.push({ kind: "combo", el, label: read.text, key, required: isRequired(el, read.required) });
        continue;
      }
      if (isBackingInput(el) && tag === "INPUT" && type !== "radio" && type !== "checkbox") continue;
      if (tag === "INPUT" && type !== "radio" && type !== "checkbox" && closestDeep(parentOf(el) || el, "[role=combobox]")) continue; // the search box inside a combobox
      if (tag === "INPUT" && type === "radio") {
        const form = el.form, root = el.getRootNode();
        const radios = radioInputs.filter((r) => r.name === el.name && r.form === form && r.getRootNode() === root && !r.disabled);
        const groupId = `${el.name}|${radios.length}|${radios[0]?.id}`;
        if (!el.name || seenGroups.has(groupId)) continue;
        seenGroups.add(groupId);
        if (!visibleish(el) || radios.some((r) => r.checked)) continue;
        const read = groupLabel(radios);
        items.push({ kind: "radio", el, radios, label: read.text, key: keyFor(el, read.text), required: isRequired(el, read.required) || radios.some((r) => r.required) });
        continue;
      }
      if (tag === "INPUT" && type === "checkbox") {
        if (visibleish(el) && !el.checked) items.push({ kind: "checkbox", el, label: labelOf(el) });
        continue;
      }
      if (!visible(el)) continue;
      if (tag === "SELECT") {
        const read = readLabel(el);
        items.push({ kind: "select", el, label: read.text, key: keyFor(el, read.text), required: isRequired(el, read.required) });
      } else if (tag === "TEXTAREA" || ["", "text", "email", "tel", "url", "number", "search"].includes(type)) {
        const read = readLabel(el);
        const key = keyFor(el, read.text);
        const correct = cityNeedsCorrection(el, key);
        if (el.value.trim() && !schoolSearchPending(el) && !correct) continue;
        // A school search box is a typeahead whether or not it says so: its text only counts once a result is chosen.
        const searchInput = tag === "INPUT" && (el.hasAttribute("aria-autocomplete") || /search/i.test(el.getAttribute("data-automation-id") || el.placeholder));
        const kind = searchInput && ["hearAbout", "fieldOfStudy", "university"].includes(key) ? "combo" : "text";
        if (kind === "combo" && comboAnswered(el) && !correct) continue;
        items.push({ kind, el, label: read.text, key, correct, required: isRequired(el, read.required) });
      }
    }
    return items;
  }

  // ---------- Fillers (each returns true when it changed the page) ----------
  const levelCtx = (el, key) => (key === "languageProficiency" ? { level: languageEntryFor(el)?.level } : {});
  const TYPED_NEVER = new Set(["hearAbout", "workedForCompany", "phoneType", "languageProficiency"]);
  const WORKAUTH_KEYS = new Set(["authorizedToWork", "needsSponsorship"]);
  const ctxFor = (el, key) => ({ ...levelCtx(el, key), scoped: S.answers, workAuth: S.workAuth, education: blockInfo(el)?.kind === "education" && blockInfo(el).n === 1, hints: [location.hostname, S.job?.company, document.title] });

  // Legal-right-to-work and permit/visa answers describe India. Strict pages (Greenhouse, employer-scoped ones) answer them only for
  // a posting confirmed in the private profile or one whose location reads as India; otherwise both are left for the user.
  function postingEvidence() {
    const parts = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const walk = (node) => {
          if (Array.isArray(node)) return node.forEach(walk);
          if (!node || typeof node !== "object") return;
          for (const key of ["addressCountry", "addressLocality", "addressRegion"]) {
            const value = node[key];
            if (typeof value === "string") parts.push(value); else if (value && typeof value.name === "string") parts.push(value.name);
          }
          Object.values(node).forEach(walk);
        };
        walk(JSON.parse(script.textContent));
      } catch { /* not JSON we can read */ }
    }
    for (const node of document.querySelectorAll(".job__location,[class*=location i],[data-qa*=location i]")) {
      if (node.closest("form") || node.querySelector("input,select,textarea,button") || closestDeep(node, PANEL_SEL)) continue;
      const text = T(node.textContent);
      if (text && text.length <= 200) parts.push(text);
    }
    return parts.join(" | ");
  }
  const computeWorkAuth = () => R.workAuthPolicy({ strict: R.isGreenhouseHost(location.hostname) || !!S.scoped, answers: S.scoped, url: location.href, evidence: postingEvidence() });

  function fillText({ el, key, correct }) {
    if (TYPED_NEVER.has(key)) return false;
    if (correct ? !cityNeedsCorrection(el, key) : T(el.value)) return false;
    const edu = blockInfo(el)?.kind === "education" && blockInfo(el).n === 1 && R.educationEntry(S.profile);
    const fromDegree = edu && ({ university: edu.school, fieldOfStudy: edu.fieldOfStudyOption || edu.fieldOfStudy, educationStartYear: edu.from, graduationYear: edu.to })[key];
    const value = fromDegree || (key === "phone" ? phoneFor(el) : R.SCOPED_KEYS.has(key) ? R.scopedText(key, S.answers) : R.textAnswer(key, S.profile));
    if (!value || (el.maxLength > 0 && value.length > el.maxLength)) return false;
    setValue(el, value);
    if (correct) S.corrected.add(el);
    return el.value === value;
  }

  function fillSelect({ el, key, label }) {
    const selected = el.selectedOptions[0];
    if (el.value && selected && !selected.disabled && !PLACEHOLDER_RE.test(T(selected.textContent)) && !needsScreeningYes(el, key)) return false;
    const options = [...el.options];
    const index = R.chooseOption(options.map(o => o.matches(":disabled") || (key === "hearAbout" && (!o.value || o.closest("[hidden]") || getComputedStyle(o).display === "none")) ? "" : o.textContent), key, S.profile, label, ctxFor(el, key));
    if (index < 0) return false;
    setValue(el, options[index].value);
    return true;
  }

  function optionLabel(radio) { return T([...(radio.labels || [])].map(textOf).join(" ") || radio.getAttribute("aria-label") || radio.value); }

  function fillRadio({ radios, key, label }) {
    const index = R.chooseOption(radios.map(optionLabel), key, S.profile, label, ctxFor(radios[0], key));
    return index >= 0 && safeClick(radios[index]);
  }
  function fillAriaRadio({ el, options, key, label }) {
    const index = R.chooseOption(options.map(optionText), key, S.profile, label, ctxFor(el, key));
    return index >= 0 && safeClick(options[index]);
  }
  function fillCheckbox({ el, label }) {
    if (R.INTERESTED_RE.test(label)) return safeClick(el);
    if (R.FLUENT_RE.test(label)) {
      const entry = languageEntryFor(el);
      return !!entry && entry.fluent !== false && safeClick(el);
    }
    return false;
  }

  const scopedTypeable = new Set(["preferredLocation", "currentLocation"]);
  const comboQuery = (key, el) => R.SCOPED_KEYS.has(key) ? R.T(S.answers?.[key])
    : key === "needsSponsorship" ? (S.profile.requiresSponsorship ? "Yes" : "No")
      : key === "authorizedToWork" ? (S.profile.authorizedToWorkInIndia ? "Yes" : "No")
        : key === "over18" || key === "otherOpenings" ? "Yes"
          : key === "phoneCode" ? "India"
            : key === "languageProficiency" ? languageEntryFor(el)?.level
                : key === "workedForCompany" ? "No"
                  : key === "university" ? (R.schoolSearch(S.profile).search || R.textAnswer(key, S.profile)) : R.textAnswer(key, S.profile);
  // Only these may be picked by a typed-text match when no option matches the rules; anything else is left to the rules or the user.
  const OPTION_TEXT_KEYS = new Set(["country", "state", "city", "degree", "fieldOfStudy", "university", "graduationYear", "educationStartYear", "experience", "phoneType"]);

  const OPTION_SEL = "[role=option],[data-automation-id=promptOption]";
  const visibleOptions = () => deepAll(OPTION_SEL).filter(visible);
  async function waitForOptions(attempts = 15) {
    let options = [];
    for (let attempt = 0; attempt < attempts && !options.length; attempt++) {
      await sleep(100);
      options = visibleOptions();
    }
    return options;
  }
  // Writes into a search box without the blur/change that would make a custom select close its list.
  function typeInto(input, text) {
    S.filling = true;
    try {
      if (!nativeSet(input, text)) return;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } finally { S.filling = false; }
  }
  function closeCombo(el) {
    const typer = comboInput(el);
    if (typer?.value) typeInto(typer, "");
    (typer || el).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
  }
  const isOpen = (el) => el.getAttribute("aria-expanded") === "true" || visibleOptions().length > 0;
  async function opens(check, ms) {
    for (let waited = 0; waited < ms; waited += 100) { if (check()) return true; await sleep(100); }
    return check();
  }
  // Native-style selects open on click; react-select (Greenhouse) opens on mousedown or ArrowDown instead, so those are tried in turn,
  // each only when the list is still closed (a second toggle would close it again).
  async function openCombo(el, check = () => isOpen(el)) {
    if (S.paused || !S.armed) return false;
    if (!safeClick(el)) return false;
    if (await opens(check, 500)) return true;
    if (S.paused || !S.armed) return false;
    S.filling = true;
    try { for (const type of ["mousedown", "mouseup"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: window })); } finally { S.filling = false; }
    if (await opens(check, 400)) return true;
    if (S.paused || !S.armed) return false;
    const target = comboInput(el) || el;
    target.focus?.();
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true, cancelable: true }));
    return opens(check, 400);
  }

  const SOURCE_MENU = "[role=listbox],[role=menu],[role=tree],[data-automation-id=promptMenu],[data-automation-id=promptList]";
  const SOURCE_ROWS = `${OPTION_SEL},[role=radio],[role=menuitemradio],input[type=radio]`;
  const SOURCE_NONOPTION = "[aria-disabled=true],[disabled],[inert],[hidden],[role=heading],[role=search],[role=searchbox],input[type=search],[data-automation-id*=back i],[data-automation-id*=previous i],[data-automation-id*=header i],[aria-label^=back i],[aria-label^=previous i],[aria-label^='go back' i],[title^=back i]";

  async function pickSource(el) {
    const menus = () => deepAll(SOURCE_MENU).filter(visible);
    const before = new Set(menus());
    const menu = () => {
      const linked = [el, comboInput(el)].filter(Boolean).flatMap(c => T(`${c.getAttribute("aria-controls") || ""} ${c.getAttribute("aria-owns") || ""}`).split(" "))
        .map(id => el.getRootNode().getElementById?.(id)).find(m => m && visible(m));
      if (linked) return linked;
      const shown = menus(), local = shown.filter(m => territory(el).contains(m));
      const candidates = local.length ? local : shown.filter(m => !before.has(m));
      return candidates.length === 1 ? candidates[0] : null;
    };
    if (!menu() && el instanceof HTMLInputElement && !isComboEl(el) && !submitCapable(el) && !S.paused && S.armed) {
      el.focus(); el.click();
    }
    if (!menu() && !await openCombo(el, () => !!menu())) return false;
    const first = () => {
      const list = menu();
      if (!list) return null;
      return deepAll(SOURCE_ROWS, list).find(o => (visible(o) || (o.type === "radio" && visibleish(o))) &&
        !closestDeep(o, SOURCE_NONOPTION) && !o.querySelector(SOURCE_NONOPTION) && !submitCapable(o) &&
        R.isSourceOption(o.type === "radio" ? optionLabel(o) : optionText(o)));
    };
    const fingerprint = list => list ? deepAll(SOURCE_ROWS, list).map(o => [
      o.tagName, o.getAttribute("role"), optionText(o), o.getAttribute("aria-haspopup"), o.getAttribute("aria-expanded"),
      o.getAttribute("data-automation-id"),
    ].join(":")).join("|") : "";
    for (let depth = 0; depth < 8; depth++) {
      let next;
      for (let poll = 0; poll < 16; poll++) {
        if (S.paused || !S.armed || !el.isConnected) return false;
        if (menu() ? chipText(el).length : comboAnswered(el)) { if (menu()) closeCombo(el); return true; }
        next = first();
        if (next) break;
        next = null;
        await sleep(100);
      }
      if (!next) break;
      const before = fingerprint(menu());
      if (!safeClick(next)) break;
      let changed = false;
      for (let poll = 0; poll < 16; poll++) {
        await sleep(100);
        const currentMenu = menu();
        if (currentMenu && fingerprint(currentMenu) !== before) { changed = true; break; }
        if (!currentMenu || (currentMenu && chipText(el).length)) break;
        if (S.paused || !S.armed || !el.isConnected) return false;
      }
      if (!changed && menu() && !chipText(el).length) break;
    }
    if (!S.paused && S.armed && menu()) closeCombo(el);
    return false;
  }

  async function fillCombo({ el, key, label, correct }) {
    if (!key || (comboAnswered(el) && !correct)) return false;
    const ctx = ctxFor(el, key);
    if (WORKAUTH_KEYS.has(key) && ctx.workAuth === false) return false;
    if (key === "hearAbout") return pickSource(el);
    const edu = ctx.education && R.educationEntry(S.profile);
    const query = (edu && ({ degree: edu.degree, fieldOfStudy: edu.fieldOfStudyOption || edu.fieldOfStudy })[key]) || comboQuery(key, el);
    if (!query) return false;
    // An autocomplete input lists nothing until it is typed into, so failing to open it is not the end.
    const typer = comboInput(el);
    const typeable = !!typer && !TYPED_NEVER.has(key) && (!R.SCOPED_KEYS.has(key) || scopedTypeable.has(key));
    if (!(await openCombo(el)) && !typeable) return false;
    const pick = (options) => {
      const texts = options.map(optionText);
      const index = R.chooseOption(texts, key, S.profile, label, ctx);
      if (index >= 0 || !OPTION_TEXT_KEYS.has(key) || key === "phoneCode" || (edu && (key === "degree" || (key === "fieldOfStudy" && edu.fieldOfStudyOption)))) return index;
      // A configured school is picked by its exact name only, never by a loose text match.
      if (key === "university" && R.schoolSearch(S.profile).option) return index;
      const wanted = query.toLowerCase();
      const exact = texts.findIndex((text) => text.toLowerCase() === wanted);
      return exact >= 0 ? exact : texts.findIndex((text) => text.toLowerCase().includes(wanted));
    };
    let options = await waitForOptions(6);
    let index = options.length ? pick(options) : -1;
    // A typeahead shows nothing, or too much, until it is searched.
    const queries = edu && key === "university" ? [edu.school, query] : edu && key === "fieldOfStudy" ? [edu.fieldOfStudyOption, query] : [query];
    for (const search of new Set(queries.filter(Boolean))) {
      if (index >= 0 || !typeable || S.paused || !S.armed) break;
      typeInto(typer, search);
      await sleep(300);
      options = await waitForOptions(10);
      index = options.length ? pick(options) : -1;
    }
    if (index >= 0 && !S.paused && S.armed && safeClick(options[index])) {
      await sleep(250);
      // The choice counts only once the control shows it (or its list has closed on it).
      if (correct && (key === "over18" || key === "jobLocationEligibility") && !chosenValues(el).some(v => /^yes$/i.test(v))) return false;
      if (comboAnswered(el) || !visibleOptions().length) {
        if (correct) S.corrected.add(el);
        if (visibleOptions().length) closeCombo(el);
        return true;
      }
    }
    closeCombo(el);
    return false;
  }

  // ---------- Resume upload ----------
  async function resumeFile() {
    if (S.resumeFile !== undefined) return S.resumeFile;
    const run = activation;
    const data = await send({ type: "getResume" });
    if (run !== activation) return null;
    S.resumeFile = data?.base64
      ? new File([Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0))], data.name, { type: data.type })
      : null;
    return S.resumeFile;
  }

  const RESUME_RE = /resume|\bcv\b|curriculum/i;
  // SmartRecruiters' Easy Apply zone never says "resume": it only offers "Choose a file or drop it here, 10MB size limit".
  const DROP_ZONE_RE = /choose (?:a )?files?\b|drop (?:it|a file|your file|files?) here|drag (?:and|&) drop/i;
  // "Additional attachments" and the like are not a resume field, even on a page that also has one.
  const COVER_RE = /cover|letter|transcript|photo|certificate|portfolio|attachments?\b|additional|supporting|other documents?/i;
  function fileKind(el, onlyFileInput) {
    const own = [labelOf(el), el.name, el.id, el.getAttribute("data-automation-id"), el.getAttribute("aria-label")].join(" ");
    if (COVER_RE.test(own) && !RESUME_RE.test(own)) return "other";
    if (RESUME_RE.test(own)) return "resume";
    // Workday names the wrapper (e.g. formField-resume) rather than the input itself.
    for (let node = parentOf(el), depth = 0; node && depth < 8; node = parentOf(node), depth++) {
      // Workday names the wrapper by data-automation-id, SmartRecruiters by data-test (apply-with-resume-container, resume-upload).
      const id = `${node.getAttribute("data-automation-id") || ""} ${node.getAttribute("data-test") || ""}`;
      if (RESUME_RE.test(id)) return "resume";
      if (COVER_RE.test(id)) return "other";
    }
    let node = parentOf(el);
    const smart = R.isSmartRecruitersHost(location.hostname);
    for (let depth = 0; node && depth < 3; depth++, node = parentOf(node)) {
      const text = deepText(node, 400);
      const resume = RESUME_RE.test(text), other = COVER_RE.test(text);
      if (resume && !other) return "resume";
      if (other && !resume) return "other";
      if (smart && !other && DROP_ZONE_RE.test(text)) return "resume";
    }
    return (R.isWorkdayHost(location.hostname) || smart) && onlyFileInput ? "resume" : "unknown";
  }

  // An upload widget can already hold a file under any name (Workday's own autofill, an earlier pass, the user), show
  // "Successfully Uploaded!", or still be uploading. The native input's files can't tell: sites reset or replace it.
  const FILE_NAME_RE = /^[^\n\\/:*?"<>|,;]{1,120}\.(?:pdf|docx?|rtf|odt|txt)(?:\s*\(?[\d.,]+\s*(?:kb|mb|bytes?)\)?)?$/i;
  const UPLOAD_STATE_RE = /successfully uploaded|uploaded successfully|upload(?:ed)? complete|upload successful|\buploading\b|upload in progress|upload failed|failed to upload/i;
  const UPLOAD_ITEM_SEL = "[data-automation-id=file-upload-successful],[data-automation-id*=file-upload-item],[data-automation-id*=delete-file],[data-automation-id*=file-upload-progress],[data-automation-id*=file-upload-alert],[role=progressbar],progress,[class*=filename i],[class*=file-name i],[class*=uploaded-file i]";
  function uploadAlreadyThere(el) {
    for (let node = parentOf(el), depth = 0; node && depth < 6; node = parentOf(node), depth++) {
      if (deepAll("input[type=file]", node).length > 1) break; // that is another upload widget's territory
      // Only what the page shows counts: an empty drop zone may hold a hidden progress bar or message.
      if (deepAll(UPLOAD_ITEM_SEL, node).some((item) => visible(item) && (T(item.textContent) || item.matches("[role=progressbar],progress,[data-automation-id]"))) || UPLOAD_STATE_RE.test(deepText(node, 1500, true))) return true;
      for (const leaf of deepAll("*", node)) {
        if (!leaf.childElementCount && !closestDeep(leaf, "label") && FILE_NAME_RE.test(T(leaf.textContent)) && visible(leaf)) return true;
      }
    }
    return false;
  }

  const FILE_SETTLE_MS = 1500;
  const PARSE_ZONE_RE = /auto-?fill|easy apply|\bpars(?:e|ing)\b|import (?:from|your)|fill (?:out |in )?(?:the |this |your )?(?:form|application)/i;
  function isParseZone(el) {
    if (PARSE_ZONE_RE.test([labelOf(el), el.name, el.id, el.getAttribute("aria-label")].join(" "))) return true;
    if (closestDeep(el, "[data-test*='apply-with' i],[data-test*='easy-apply' i]")) return true;
    for (let node = parentOf(el), depth = 0; node && depth < 3; node = parentOf(node), depth++) {
      if (deepAll("input[type=file]", node).length > 1) break;
      if (PARSE_ZONE_RE.test(deepText(node, 300))) return true;
    }
    return false;
  }
  const within = (node, zone) => { for (let n = node; n; n = parentOf(n)) if (n === zone) return true; return false; };
  // The element a file would be dropped on: the drop-zone component around the input, else the input's grandparent.
  function dropTarget(el) {
    let node = parentOf(el);
    for (let depth = 0; node && depth < 5; node = parentOf(node), depth++) {
      if (/drop/i.test(`${node.tagName} ${node.id} ${typeof node.className === "string" ? node.className : ""}`)) return node;
    }
    return parentOf(parentOf(el)) || parentOf(el) || el;
  }
  // A drop zone may ignore a scripted change event and react only to a real drop. If nothing at all reacted to the change, the
  // file is dropped on the zone once; anything that did react (a file name, progress, the prefill toast, a replaced input) ends it.
  async function dropIfIgnored(el, file) {
    const zone = dropTarget(el);
    const snapshot = () => deepText(zone, 2000);
    const before = snapshot();
    await sleep(3500);
    if (S.dropped || S.paused || !S.armed || !el.isConnected || !zone.isConnected) return;
    if (snapshot() !== before || uploadAlreadyThere(el) || PREFILLED_RE.test(deepText(document.body, 200000, true))) return;
    S.dropped = true;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    S.filling = true;
    try {
      for (const type of ["dragenter", "dragover", "drop"]) zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer }));
    } finally { S.filling = false; }
    S.parseStart = Date.now();
  }
  // At most once per page load: a Workday-style upload resets the input and shows the file only later, so one attempt is final.
  async function attachResume(item, onlyFileInput, fileItems = []) {
    const { el } = item;
    if (S.resumeAttempted && R.isSmartRecruitersHost(location.hostname)) return attachSecondResume(item, fileItems);
    if (S.resumeAttempted || S.done.has(el) || el.disabled || el.files?.length || fileKind(el, onlyFileInput) !== "resume") return false;
    if (el.accept && !/pdf|application\/\*|\*\/\*/i.test(el.accept)) return false;
    // One resume per page, whichever of its resume widgets (an Easy Apply drop zone and a Resume section, say) shows it.
    const resumes = (fileItems.length ? fileItems : [item]).filter((other) => fileKind(other.el, onlyFileInput) === "resume");
    // Give async widgets time to render a file that is already attached before deciding the slot is empty.
    for (const other of resumes) if (!S.fileSeen.has(other.el)) S.fileSeen.set(other.el, Date.now());
    if (resumes.some((other) => Date.now() - S.fileSeen.get(other.el) < FILE_SETTLE_MS)) return false;
    if (resumes.some((other) => other.el.files?.length || uploadAlreadyThere(other.el))) {
      S.resumeAttempted = true;
      S.resumeNote = "A resume is already attached (or uploading), so I left it alone.";
      return false;
    }
    // An autofill drop zone re-fills the form from the resume, so elsewhere the plain Resume field is preferred when both exist.
    // SmartRecruiters is the exception: its Easy Apply drop zone is where the resume goes first, before anything else is filled.
    const smart = R.isSmartRecruitersHost(location.hostname);
    const target = smart ? (resumes.find((other) => isParseZone(other.el)) || resumes[0]) : (resumes.find((other) => !isParseZone(other.el)) || resumes[0]);
    if (target && target.el !== el) return false;
    S.resumeAttempted = true;
    const file = await putFile(el);
    if (!file) { S.resumeAttempted = false; return false; }
    if (smart) {
      S.firstZone = dropTarget(el);
      // Two resume widgets means the first is an Easy Apply parse zone even when nothing on the page says so.
      if (isParseZone(el) || resumes.length > 1) S.parseStart = Date.now();
      if (isParseZone(el) || resumes.length > 1) dropIfIgnored(el, file).catch(unlessOff);
    }
    return true;
  }

  async function putFile(el) {
    const file = await resumeFile();
    if (!file || S.paused || !S.armed || !el.isConnected) return null;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    S.filling = true;
    try {
      el.files = transfer.files;
      if (!el.files.length) return null;
      for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
    } finally { S.filling = false; }
    return file;
  }

  // SmartRecruiters fills its Resume section from the Easy Apply upload. If that section is still empty once the parse is over,
  // the resume goes there too, once; a file that showed up there (or is still arriving) means nothing more is attached.
  const SECOND_UPLOAD_GRACE_MS = 5000;
  async function attachSecondResume(item, fileItems) {
    const { el } = item;
    if (!S.firstZone || S.secondResume || S.paused || !S.armed || el.disabled || el.files?.length || fileKind(el, false) !== "resume") return false;
    if (!S.firstZone.isConnected || within(el, S.firstZone) || !parseSettled()) return false;
    const others = fileItems.filter((other) => fileKind(other.el, false) === "resume" && !within(other.el, S.firstZone));
    if (others.some((other) => other.el.files?.length || uploadAlreadyThere(other.el))) { S.secondResume = true; return false; }
    S.emptySince ??= Date.now();
    if (Date.now() - S.emptySince < SECOND_UPLOAD_GRACE_MS) { schedule(1500); return false; }
    S.secondResume = true;
    const run = activation;
    const file = await putFile(el);
    if (file) { S.parseStart = Date.now(); S.parseSeen = false; }
    else if (run !== activation) S.secondResume = false;
    return !!file;
  }

  // SmartRecruiters reads the resume after the upload and prefills the form (and says so in a toast). Anything we wrote before
  // it finished would be overwritten, so the rest waits for the toast, or for the upload to show as finished for a while.
  const PREFILLED_RE = /prefilled using data from (?:your |the )?resume|prefilled (?:from|with) (?:your |the )?resume/i;
  const UPLOADING_RE = /\buploading\b|in progress/i;
  function parseSettled() {
    if (!S.parseStart) return true;
    const waited = Date.now() - S.parseStart;
    if (waited > 25000) return true;
    const text = deepText(document.body, 200000, true);
    if (PREFILLED_RE.test(text)) S.parseSeen = true;
    return S.parseSeen || (waited > 8000 && !UPLOADING_RE.test(text.replace(/Waiting for SmartRecruiters[^.…]*/i, "")));
  }

  // ---------- Clicks the user explicitly allowed (each vetted by a rules.js function) ----------
  function clickEntry(el) {
    S.allowedTarget = el;
    S.filling = true;
    try { el.click(); } finally { S.filling = false; S.allowedTarget = null; }
  }

  // Workday: "Start Your Application" -> Autofill with Resume (never Apply Manually / Use My Last Application).
  function workdayChoice() {
    if (S.workdayChosen || !R.isWorkdayHost(location.hostname)) return false;
    for (const el of document.querySelectorAll("[data-automation-id=autofillWithResume],a,button,[role=button]")) {
      if (!visible(el) || !R.isWorkdayAutofillChoice(el.textContent, el.getAttribute("data-automation-id"))) continue;
      S.workdayChosen = true;
      clickEntry(el);
      return true;
    }
    return false;
  }

  // Cookie banners and the like carry checkboxes that are not part of an application.
  const NOISE_SEL = "header,nav,[role=search],[role=banner],[id*=onetrust i],[id*=cookie i],[class*=cookie i],[class*=consent-banner i]";
  const FIELDS_ON_PAGE = "input:not([type=hidden]):not([type=search]),select,textarea";
  const pageHasFields = () => deepAll(FIELDS_ON_PAGE).some((el) => visible(el) && !closestDeep(el, NOISE_SEL) && !closestDeep(el, PANEL_SEL));
  // A button inside a web component often holds only a <slot>; its words live on the host.
  const controlText = (el) => T(el.textContent) || T(el.getAttribute("aria-label")) || (el.getRootNode() instanceof ShadowRoot ? T(el.getRootNode().host.textContent) : "");

  // The job page's "Apply" button (SmartRecruiters: "I'm interested"), or null when there is none to click.
  // unclear = a button exists but I can't tell it's the right one.
  function findApplyEntry() {
    const workday = R.isWorkdayHost(location.hostname);
    const smart = R.isSmartRecruitersHost(location.hostname);
    if (!workday && pageHasFields()) return null; // the form is already on this page
    const controls = deepAll("[data-automation-id=adventureButton],a[href],button,[role=button]")
      .filter((el) => visible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !closestDeep(el, PANEL_SEL));
    const matches = controls.filter((el) => {
      const text = controlText(el);
      if (workday) return R.isWorkdayApplyEntry(text, el.getAttribute("data-automation-id"));
      return R.isApplyEntryText(text) || (smart && R.isSmartRecruitersInterested(text) && R.isSafeEntryHref(el.getAttribute("href"), location.href));
    });
    if (!matches.length) return null;
    // The same button twice (top and bottom of the page) is one button; anything else is ambiguous.
    const keys = new Set(matches.map((el) => el.getAttribute("href") || `${el.getAttribute("data-automation-id") || ""}|${controlText(el)}`));
    if (keys.size > 1) return { unclear: true };
    if (workday) return { el: matches[0] };
    const risky = (el) => closestDeep(el, "form") || el.getAttribute("type") === "submit" || /^(?:mailto|tel|javascript):/i.test(el.getAttribute("href") || "");
    return matches.some(risky) ? { unclear: true } : { el: matches[0] };
  }

  // Click "Apply" / "I'm interested" once per tab so the application opens; every later step is the user's.
  async function applyEntry() {
    if (!isTop || S.applyTried || S.workdayChosen) return false;
    const found = findApplyEntry();
    S.applyUnclear = !!found?.unclear;
    if (!found?.el) return false;
    S.applyTried = true;
    const run = activation;
    const claim = await send({ type: "claimApply" });
    if (!claim?.ok) return false;
    if (run !== activation || S.paused || !S.armed || !found.el.isConnected || !visible(found.el)) {
      S.applyTried = false;
      await send({ type: "releaseApply" });
      return false;
    }
    clickEntry(found.el);
    return true;
  }

  // ---------- Pass ----------
  const loginVisible = () => deepAll("input[type=password],input[autocomplete=one-time-code]").some(visible);

  const STEP_LABEL = /^(?:next|continue|save (?:and|&) continue)$/i;
  const UNSAFE_STEP = /\b(?:submit|finish|final(?:ize|ise)?|apply|agree|accept|consent|sign[ -]?(?:in|up)|log[ -]?in|register|authenticate|checkout|payment)\b/i;
  let stepAfter = 0;
  function nextStep() {
    if (!isTop || !S.armed || S.paused || S.submitted || R.isAmazonHost(location.hostname) || loginVisible() || Date.now() < stepAfter) return null;
    const blockedRegion = `${PANEL_SEL},[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[role=dialog],dialog,header,[role=banner],[role=search],[id*=cookie i],[class*=cookie i],[class*=consent-banner i]`;
    const candidates = deepAll("button,input[type=button]").filter(el => {
      if (el.type !== "button" || el.matches(":disabled") || !visible(el) || closestDeep(el, blockedRegion) || el.closest("a[href]")) return false;
      const text = T(el.tagName === "INPUT" ? el.value : textOf(el));
      const aria = T(el.getAttribute("aria-label") || textOfIds(el.getAttribute("aria-labelledby"), el.getRootNode()));
      if (!STEP_LABEL.test(text || aria) || (aria && !STEP_LABEL.test(aria))) return false;
      const workdayStep = R.isWorkdayHost(location.hostname) && el.getAttribute("data-automation-id") === "bottom-navigation-next-button";
      const form = el.form;
      if (!workdayStep && (!form || ![...form.elements].some(f => f.matches("input:not([type=hidden]):not([type=checkbox]):not([type=button]):not([type=submit]),select,textarea") && visible(f)))) return false;
      const context = form || document;
      const headings = [...document.querySelectorAll("h1,h2,[aria-current=step]"), ...context.querySelectorAll("legend")].filter(visible).map(textOf);
      if (deepAll("[aria-modal=true],dialog[open]").some(visible) || headings.some(h => /sign[ -]?(?:in|up)|log[ -]?in|create (?:an? )?account|consent|terms (?:and|of)|privacy (?:notice|policy)|checkout|payment/i.test(h))) return false;
      if (/login|sign[-_]?in|consent|register|authenticate/i.test(`${location.pathname} ${form?.getAttribute("action") || ""}`)) return false;
      return !UNSAFE_STEP.test([hintOf(el), el.title, form?.id, form?.name, form?.getAttribute("aria-label")].filter(Boolean).join(" ").replace(/[_-]/g, " "));
    });
    return candidates.length === 1 ? candidates[0] : null;
  }
  function continuePage() {
    const target = nextStep();
    if (!target || S.report.state === "filling" || (target.form && !target.form.reportValidity())) return;
    stepAfter = Date.now() + 1200;
    clickEntry(target);
    renderPanel();
  }

  // A confirmation page has the message and (almost) nothing left to fill in.
  function confirmationShown() {
    if (loginVisible()) return false;
    const inputs = deepAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]),select,textarea").filter(visible);
    return inputs.length <= 2 && R.isSubmissionConfirmation((document.body?.innerText || "").slice(0, 3000));
  }

  async function markApplied() {
    if (S.submitted) return;
    S.submitted = true;
    S.markNote = "Switching to Job Radar to mark it Applied…";
    const reply = await send({ type: "applicationSubmitted" });
    if (!reply?.ok) S.markNote = "This tab isn't tied to a Job Radar entry, so mark it Applied there yourself.";
    renderPanel();
  }

  async function gate() {
    while (S.armed && S.paused) { setReport({ state: "paused" }); await sleep(250); }
    return S.armed;
  }

  function setReport(patch) {
    if (!S.armed) return;
    const next = { ...S.report, filled: S.filled, ...patch };
    const changed = JSON.stringify(next) !== JSON.stringify(S.report);
    S.report = next;
    if (isTop) { S.frames.set(0, next); renderPanel(); } else if (changed) send({ type: "report", report: next });
  }

  // ---------- Workday My Experience / Education (post-parse corrections) ----------
  // Workday's resume parser often gets My Experience wrong (a neighbouring employer as the company, the home address as the
  // location, a section heading in the description, an extra Education entry). Entries are matched to the resume by role,
  // employer and start date, never by position, and only bad or blank values are rewritten; anything the user typed is theirs.
  const WORK_FIELDS = [
    ["startMonth", /startDate.*month/i], ["startYear", /startDate.*year/i], ["endMonth", /endDate.*month/i], ["endYear", /endDate.*year/i],
    ["title", /jobTitle/i], ["company", /company/i], ["location", /location/i], ["description", /roleDescription|description/i],
    ["current", /currentlyWork/i], ["school", /school|university/i],
  ];
  const WORK_LABELS = [["title", /^job title$/i], ["company", /^company$|^employer$/i], ["location", /^location$/i], ["description", /role description|^description$/i],
    ["current", /currently work/i], ["school", /^school|^university/i]];
  function workFieldOf(el) {
    const own = `${el.id || ""} ${el.getAttribute("data-automation-id") || ""} ${el.getAttribute("name") || ""}`;
    const hit = WORK_FIELDS.find(([, re]) => re.test(own));
    if (hit) return hit[0];
    const label = readLabel(el).text;
    return WORK_LABELS.find(([, re]) => re.test(label))?.[0] || "";
  }
  function experienceBlocks() {
    const blocks = new Map();
    for (const el of deepAll(FILLABLE)) {
      if (el.type === "file") continue;
      const info = blockInfo(el);
      if (!info) continue;
      const id = `${info.kind}-${info.n}`;
      const block = blocks.get(id) || { id, kind: info.kind, n: info.n, root: null, els: [], fields: {} };
      blocks.set(id, block);
      block.root ||= info.el;
      block.els.push(el);
      const field = workFieldOf(el);
      if (field && !block.fields[field]) block.fields[field] = el;
    }
    return [...blocks.values()];
  }
  // The element that holds one entry and nothing of any other entry, or null when that can't be told.
  function blockRoot(block, blocks) {
    const others = blocks.filter((other) => other !== block).flatMap((other) => other.els);
    const clean = (node) => !!node && !others.some((el) => node.contains(el));
    if (block.root) return clean(block.root) ? block.root : null;
    let node = block.els[0];
    while (node && !block.els.every((el) => node.contains(el))) node = parentOf(node);
    if (!clean(node)) return null;
    for (let up = 0, next = parentOf(node); up < 3 && clean(next); up++, next = parentOf(next)) node = next;
    return node;
  }
  const fieldText = (el) => T(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : "");
  const monthYear = (month, year) => (fieldText(month) && fieldText(year) ? `${fieldText(month).padStart(2, "0")}/${fieldText(year)}` : "");
  const EDU_LATCH = () => `jobApply.eduRemoved:${location.origin}${location.pathname}`;

  // One write per field, never over the user's own edit, a field they are typing in, or a value we already rewrote twice.
  function correct(el, value) {
    if (!el || !value || el.disabled || el.readOnly || !visible(el) || S.touched.has(el) || el.getRootNode().activeElement === el) return false;
    const writes = S.writes.get(el) || 0;
    if (writes >= 2 || el.value === value) return false;
    S.writes.set(el, writes + 1);
    S.wrote.add(el);
    setValue(el, value);
    S.filled++;
    return fieldText(el) === value;
  }

  function nameSection(el) {
    for (let n = el; n && n !== document.body; n = parentOf(n)) {
      const label = `${n.id} ${n.getAttribute("data-automation-id") || ""} ${n.getAttribute("aria-label") || ""} ${textOfIds(n.getAttribute("aria-labelledby"), n.getRootNode())}`;
      const heading = n.querySelector(":scope > legend,:scope > h2,:scope > h3,:scope > [role=heading]");
      const section = `${label} ${heading?.textContent || ""}`;
      if (/preferred[\s_-]*name/i.test(section)) return "preferred";
      if (/legal[\s_-]*name/i.test(section)) return "legal";
    }
    return "";
  }
  function selectedIndiaCode(el) {
    const picker = codeSelectorFor(el);
    if (picker && chosenValues(picker).some(R.isIndiaPhoneCode)) return true;
    for (let n = parentOf(el), depth = 0; n && depth < 6; n = parentOf(n), depth++) {
      const numbers = deepAll("input", n).filter(i => i.type === "tel" || /phone.?number/i.test(hintOf(i)));
      if (numbers.some(i => i !== el && !/code|extension/i.test(hintOf(i)))) return false;
      const fields = deepAll("[data-automation-id*=countryPhoneCode i]", n);
      const groups = fields.filter(f => !fields.some(other => other !== f && other.contains(f)));
      if (groups.length) return groups.length === 1 && deepAll(CHOSEN_SEL, groups[0]).some(chip =>
        visible(chip) && R.isIndiaPhoneCode(T(chip.getAttribute("aria-label") || chip.textContent).replace(/^remove\s+/i, "")));
    }
    return false;
  }
  function fixWorkdayContact() {
    const folded = v => T(v).normalize("NFC").toLowerCase().replace(/[’‘]/g, "'");
    for (const el of deepAll("input:not([type]),input[type=text],input[type=tel]")) {
      if (!el.value || el.disabled || el.readOnly || S.touched.has(el)) continue;
      const label = labelOf(el), key = keyFor(el, label);
      if (key === "firstName" || key === "lastName") {
        const wanted = R.textAnswer(key, S.profile);
        if (wanted && el.value !== wanted && folded(el.value) === folded(wanted) && !/preferred/i.test(label) && nameSection(el) === "legal") correct(el, wanted);
      } else if (key === "phone" && !blockInfo(el) && !/extension|fax|referr|reference|emergency|alternate|manager|supervisor/i.test(`${label} ${hintOf(el)}`)) {
        const digits = el.value.replace(/\D/g, ""), national = R.nationalPhone(S.profile);
        if (/^[+\d\s().-]+$/.test(el.value) && /^\d{10}$/.test(national) && (digits === `91${national}` || digits === `0091${national}`) && selectedIndiaCode(el)) correct(el, national);
      }
    }
  }

  async function removeSecondEducation(blocks, flags) {
    const education = blocks.filter((block) => block.kind === "education");
    const plan = R.planEducationDelete(education.map(({ n, fields }) => ({ n, school: fields.school && (isComboEl(fields.school) ? chipText(fields.school)[0] : fieldText(fields.school)) })), S.profile);
    if (plan.flag) flags.push({ label: "Education", reason: plan.flag });
    if (plan.remove !== 2) return;
    const target = education[1];
    if (S.eduRemoved || sessionStorage.getItem(EDU_LATCH())) {
      flags.push({ label: "Education 2", reason: "I only remove the extra education entry once per application; delete it yourself if it came back" });
      return;
    }
    const root = blockRoot(target, blocks);
    const controls = root ? deepAll("button,[role=button]", root).filter((el) => visible(el) && R.isEducationDeleteControl(el.getAttribute("aria-label") || el.textContent, 2)) : [];
    if (controls.length !== 1 || submitCapable(controls[0]) || controls[0].matches(":disabled,[aria-disabled=true]")) {
      flags.push({ label: "Education 2", reason: "I couldn't tell which control deletes it, so I left it; remove it yourself" });
      return;
    }
    S.eduRemoved = true;
    try { sessionStorage.setItem(EDU_LATCH(), "1"); } catch { /* storage unavailable: the in-memory latch still holds */ }
    clickEntry(controls[0]);
    const before = education.length;
    const end = Date.now() + 3000;
    while (Date.now() < end && experienceBlocks().filter((block) => block.kind === "education").length >= before && root.isConnected) await sleep(150);
    if (root.isConnected && experienceBlocks().filter((block) => block.kind === "education").length >= before) flags.push({ label: "Education 2", reason: "I pressed its Delete control but it is still listed; check it" });
  }

  // ---------- Workday Languages: removed only after the user confirms in the panel, row by row, through each row's own Delete ----------
  const LANGUAGE_ROW = /^(?:languages?|languageSection)-(\d+)$/;
  function languageRows() {
    const rows = deepAll("[data-automation-id]").map((root) => ({ root, m: LANGUAGE_ROW.exec(root.getAttribute("data-automation-id") || "") }))
      .filter(({ root, m }) => m && visible(root)).map(({ root, m }) => ({ root, n: Number(m[1]) }));
    return rows.filter((row) => !rows.some((other) => other !== row && other.root.contains(row.root)));
  }
  // The one Delete control of a Languages row, or null when the row also holds Education/Experience or the control is unclear.
  function languageDeleteControl(row) {
    if (row.root.querySelector("[data-automation-id^='education-'],[data-automation-id^='workExperience-']")) return null;
    const controls = deepAll("button,[role=button]", row.root).filter((el) => visible(el) && R.isLanguageDeleteControl(el.getAttribute("aria-label") || el.textContent, row.n));
    const [control] = controls;
    return controls.length === 1 && !submitCapable(control) && !control.disabled && control.getAttribute("aria-disabled") !== "true" ? control : null;
  }
  function scanLanguages(flags) {
    if (!isTop) return;
    const rows = languageRows();
    const unclear = rows.filter((row) => !languageDeleteControl(row));
    S.langCount = unclear.length ? 0 : rows.length;
    if (unclear.length) flags.push({ label: `Languages ${unclear[0].n}`, reason: "I couldn't tell which control deletes it, so I won't offer to remove Languages; remove them yourself" });
  }
  async function removeLanguages() {
    if (!isTop || !S.armed || S.langBusy) return;
    S.langAsk = false;
    if (S.paused) { S.langNote = "Paused. Resume first; nothing is removed while paused."; return renderPanel(); }
    S.langBusy = true;
    let removed = 0, stop = "";
    try {
      for (let guard = 0; guard < 12 && !stop; guard++) {
        const rows = languageRows();
        if (!rows.length) break;
        const row = rows[rows.length - 1];
        const control = languageDeleteControl(row);
        if (!control) stop = `I couldn't tell which control deletes Languages ${row.n}; remove the rest yourself.`;
        else if (S.paused || !S.armed) stop = "Paused; I stopped removing Languages.";
        else {
          clickEntry(control);
          const end = Date.now() + 3000;
          while (Date.now() < end && languageRows().length >= rows.length) await sleep(150);
          if (languageRows().length >= rows.length) stop = `I pressed Delete on Languages ${row.n} but it is still listed (the site may require one); check it.`;
          else removed++;
        }
      }
    } catch (error) { unlessOff(error); return; } finally { S.langBusy = false; }
    S.langCount = languageRows().length;
    S.langNote = `Removed ${removed} Languages row(s). ${stop}`.trim();
    renderPanel();
  }

  async function fixWorkExperience() {
    if (!R.isWorkdayHost(location.hostname) || !S.profile) return [];
    fixWorkdayContact();
    const blocks = experienceBlocks();
    const flags = [];
    scanLanguages(flags);
    const history = R.workHistory(S.profile);
    for (const block of blocks) {
      if (S.paused || !S.armed) break;
      const { fields: f } = block;
      if (block.kind === "education") {
        if (block.n === 1 && f.school && !isComboEl(f.school) && !f.school.hasAttribute("aria-autocomplete")) correct(f.school, R.schoolFix(fieldText(f.school), S.profile));
        continue;
      }
      const index = R.matchWorkEntry({ title: fieldText(f.title), company: fieldText(f.company), start: monthYear(f.startMonth, f.startYear) }, S.profile);
      const entry = history[index];
      if (!entry) continue;
      if (R.companyNeedsFix(fieldText(f.company), entry, S.profile)) correct(f.company, entry.company);
      if (entry.location && R.locationNeedsFix(fieldText(f.location), entry, S.profile)) correct(f.location, entry.location);
      if (T(entry.description) && R.descriptionNeedsFix(fieldText(f.description))) correct(f.description, T(entry.description));
      const from = R.splitDate(entry.from), to = R.splitDate(entry.to);
      if (from && !fieldText(f.startMonth) && !fieldText(f.startYear)) { correct(f.startMonth, from.month); correct(f.startYear, from.year); }
      if (to && entry.current === false && f.endMonth && !fieldText(f.endMonth) && !fieldText(f.endYear) && !f.current?.checked) { correct(f.endMonth, to.month); correct(f.endYear, to.year); }
      const conflict = f.current ? R.statusConflict(entry, f.current.checked) : "";
      if (conflict) flags.push({ label: `Work experience ${block.n} (${entry.company}): current job`, reason: conflict });
    }
    if (!S.paused && S.armed) await removeSecondEducation(blocks, flags);
    return flags;
  }

  // Why a still-empty question is left for the user, in the panel's own words.
  function whyLeft(item) {
    if (!item.key) return R.SENSITIVE_RE.test(item.label || "") ? "personal or legal question, left for you" : "no saved answer for this";
    if (WORKAUTH_KEYS.has(item.key) && S.workAuth === false) return "depends on the job's country, which I couldn't confirm as India";
    return item.kind === "text" ? "no saved answer for this" : "no option matched your saved answer";
  }
  // A raw generated id ("question_<uuid>") tells the user nothing, so an unlabelled field is named by its kind instead.
  const unresolvedLabel = (item) => {
    const hint = hintOf(item.el);
    return T(item.label) || (/\d[0-9a-f]{3,}-[0-9a-f]{4}|[0-9a-f]{8,}/i.test(hint) ? "A question without a readable label" : hint);
  };

  async function pass() {
    if (!S.armed) return;
    if (!live()) return teardown();
    if (S.running) { S.rerun = true; return; }
    const run = activation;
    S.running = true;
    try {
      if (R.isAmazonHost(location.hostname)) return setReport({ state: "skipped", left: [] });
      if (S.paused) return setReport({ state: "paused" });
      if (S.job && !S.job.marked && !S.submitted && confirmationShown()) await markApplied();
      if (run !== activation) return;
      if (S.submitted) return setReport({ state: "submitted", left: [] });
      if (loginVisible()) return setReport({ state: "waiting-login", left: [] });
      if (!S.profile) S.profile = (await send({ type: "getProfile" }))?.profile || null;
      if (run !== activation) return;
      if (!S.profile) return setReport({ state: "idle", note: "No profile saved. Open the extension options." });
      watchRoots();
      S.scoped = R.scopedAnswers(S.profile, { host: location.hostname, path: location.pathname, company: `${S.job?.company || ""} ${document.title}` });
      S.answers = R.pageAnswers(S.profile, S.scoped);
      S.workAuth = computeWorkAuth();
      if (workdayChoice()) return setReport({ state: "filling", note: "Chose Autofill with Resume." });
      if (await applyEntry()) return setReport({ state: "filling", note: "Clicked the entry button once; waiting for the application to open." });
      if (run !== activation) return;
      const experience = await fixWorkExperience();
      if (run !== activation) return;
      const items = scan();
      if (!items.length && !experience.length) return setReport({ state: "idle", left: S.applyUnclear ? [{ label: "Click the Apply / I'm interested button yourself", reason: "" }] : [], note: S.resumeNote });
      setReport({ state: "filling", note: "" });
      const fileItems = items.filter((i) => i.kind === "file");
      const left = [...experience];
      // The upload goes last: a resume field that re-fills the form must find the other answers already in place. SmartRecruiters is
      // the reverse: its resume goes first and the form is filled only after its parser has finished.
      const resumeFirst = R.isSmartRecruitersHost(location.hostname) && fileItems.some((i) => fileKind(i.el, false) === "resume");
      const others = items.filter((i) => i.kind !== "file");
      for (const item of resumeFirst ? [...fileItems, ...others] : [...others, ...fileItems]) {
        if (resumeFirst && item.kind !== "file") {
          S.resumeSince ||= Date.now();
          const uploading = !S.resumeAttempted && Date.now() - S.resumeSince < 8000;
          if (uploading || !parseSettled()) {
            setReport({ state: "filling", note: uploading ? "Uploading the resume first…" : "Waiting for SmartRecruiters to read the resume before filling the rest…" });
            schedule(800);
            return;
          }
        }
        if (!(await gate()) || run !== activation) return;
        let changed = false;
        const giveUp = item.kind === "combo" && (S.failures.get(item.el) || 0) >= 3;
        try {
          if (giveUp) changed = false;
          else if (item.kind === "file") changed = await attachResume(item, fileItems.length === 1, fileItems);
          else if (item.kind === "text") changed = fillText(item);
          else if (item.kind === "select") changed = fillSelect(item);
          else if (item.kind === "radio") changed = fillRadio(item);
          else if (item.kind === "ariaRadio") changed = fillAriaRadio(item);
          else if (item.kind === "checkbox") changed = fillCheckbox(item);
          else if (item.kind === "combo") changed = await fillCombo(item);
        } catch (error) {
          if (error === OFF) return;
          console.debug("[job-apply] field skipped", error);
        }
        if (run !== activation) return;
        if (changed) { if (item.kind !== "combo") S.done.add(item.el); S.filled++; continue; }
        if (!giveUp) S.failures.set(item.el, (S.failures.get(item.el) || 0) + 1);
        // A giving-up combo stays in the list below: whatever is still unanswered must stay visible for review.
        if (item.kind !== "file" && item.kind !== "checkbox" && item.required && stillEmpty(item)) {
          const label = unresolvedLabel(item);
          if (label) left.push({ label, reason: whyLeft(item) });
        }
      }
      setReport({ state: "ready", left, note: S.resumeNote });
    } catch (error) { unlessOff(error); } finally {
      S.running = false;
      if (S.rerun) { S.rerun = false; schedule(300); }
    }
  }

  function stillEmpty(item) {
    if (item.kind === "combo") return !comboAnswered(item.el);
    if (item.kind === "radio") return !item.radios.some((r) => r.checked);
    if (item.kind === "ariaRadio") return !item.options.some((o) => o.getAttribute("aria-checked") === "true");
    if (item.kind === "select") return !item.el.value || PLACEHOLDER_RE.test(T(item.el.selectedOptions[0]?.textContent));
    return !T(item.el instanceof HTMLInputElement || item.el instanceof HTMLTextAreaElement ? item.el.value : item.el.textContent) || PLACEHOLDER_RE.test(T(item.el.textContent));
  }

  function schedule(delay = 500) { if (!S.armed) return; if (!live()) return teardown(); clearTimeout(S.timer); S.timer = setTimeout(pass, delay); }

  // ---------- Panel (top frame only) ----------
  const PRIORITY = ["skipped", "submitted", "waiting-login", "paused", "filling", "ready", "idle"];
  const MAX_LISTED = 12;
  // One entry per question, whichever frame or wrapper reported it (older reports may be plain strings).
  function mergeLeft(reports) {
    const seen = new Set(), merged = [];
    for (const entry of reports.flatMap((r) => r.left || [])) {
      const item = typeof entry === "string" ? { label: entry, reason: "" } : entry;
      const key = R.compact(item.label);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }
  function renderPanel() {
    if (!isTop || !S.armed) return;
    const reports = [...S.frames.values()];
    const state = PRIORITY.find((s) => reports.some((r) => r.state === s)) || "idle";
    const filled = reports.reduce((sum, r) => sum + (r.filled || 0), 0);
    const left = mergeLeft(reports);
    const list = left.slice(0, MAX_LISTED).map((item) => (item.reason ? [item.label, item.reason] : item.label));
    if (left.length > MAX_LISTED) list.push(`+${left.length - MAX_LISTED} more`);
    const langNote = S.langAsk ? `Remove ${S.langCount} Languages row(s) from this application? Only Languages rows are deleted; Education and Experience stay.` : S.langNote;
    const note = langNote || S.markNote || reports.map((r) => r.note).find(Boolean) || "";
    if (!S.langCount) S.langAsk = false;
    // Rebuilding the buttons while the user is clicking one would swallow the click, so only redraw on change.
    const canContinue = ["ready", "idle"].includes(state) && !!nextStep();
    const signature = JSON.stringify([state, filled, list, note, S.paused, S.queueLeft, !!S.job, S.submitted, S.langCount, S.langAsk, S.langBusy, canContinue]);
    if (S.panel && signature === S.lastSignature) return;
    S.lastSignature = signature;
    S.panel ||= globalThis.JobApplyUI.createPanel("Job Apply Assistant", teardown, () => setArmed(false), continuePage);
    const copy = {
      skipped: ["Amazon needs your login, so I skip it.", "Skipped", "wait"],
      submitted: ["Submission confirmed. Job Radar will show this job as Applied. Press Next job when you're ready for another.", "Submitted", "ok"],
      "waiting-login": ["Sign-in needed. Sign in yourself; I'll continue once the form shows up.", "Waiting for login", "wait"],
      paused: ["Paused. Nothing is filled until you resume.", "Paused", "paused"],
      filling: ["Filling fields…", "Filling", "busy"],
      ready: [`Filled ${filled} field(s) so far. Review them, then use the site's Next or the panel's Continue. I'll fill the next step when it appears.`, "Ready", "ok"],
      idle: ["Watching for an application form. I click a clear Apply / I'm interested button once per tab (Workday: then Autofill with Resume); if it's unclear, click it yourself.", "Watching", ""],
    }[state];
    S.panel.update({
      state: copy[1], tone: copy[2], text: copy[0], note, canContinue,
      list, listTitle: "Needs you",
      buttons: [
        { label: S.paused ? "▶ Resume" : "⏸ Pause", primary: true, pressed: S.paused, onClick: () => chrome.storage.local.set({ paused: !S.paused }) },
        { label: "Fill again", onClick: () => { S.failures = new WeakMap(); schedule(0); } },
        ...(S.job && !S.submitted ? [{ label: "I submitted it ✔ mark Applied", onClick: markApplied }] : []),
        ...(S.langCount && !S.langBusy
          ? S.langAsk
            ? [{ label: `Yes, remove ${S.langCount}`, primary: true, onClick: removeLanguages }, { label: "Cancel", onClick: () => { S.langAsk = false; S.langNote = ""; renderPanel(); } }]
            : [{ label: `Remove languages (${S.langCount})…`, onClick: () => { S.langAsk = true; S.langNote = ""; renderPanel(); } }]
          : []),
        ...(S.queueLeft ? [{ label: `Next job ▶ (${S.queueLeft})`, onClick: async () => { await send({ type: "openNext" }); refreshQueue(); } }] : []),
      ],
    });
  }

  async function refreshQueue() {
    const run = activation;
    if (!run) return;
    const state = await send({ type: "getState" });
    if (run !== activation) return;
    S.queueLeft = state?.queueLeft || 0;
    if (state?.job) { S.job = state.job; S.submitted ||= !!state.job.marked; }
    renderPanel();
  }

  // ---------- Lifecycle ----------
  function start() {
    if (S.observer) return;
    S.observer = new MutationObserver(() => { if (!live()) return teardown(); watchRoots(); if (!S.paused) schedule(500); });
    S.observer.observe(document.documentElement, { childList: true, subtree: true });
    watchRoots();
    S.interval = setInterval(() => { if (!live()) return teardown(); watchRoots(); if (!S.paused && !S.running) schedule(0); }, 3000);
    if (isTop) refreshQueue();
    schedule(300);
  }
  function stop() {
    activation?.abort(); activation = null;
    S.rerun = false; S.langAsk = false;
    S.observer?.disconnect(); S.observer = null;
    clearInterval(S.interval); clearTimeout(S.timer);
    S.roots = new WeakSet();
    S.panel?.destroy(); S.panel = null; S.frames.clear(); S.lastSignature = "";
  }
  function setArmed(value) {
    if (dead) return;
    S.armed = !!value;
    if (S.armed) { activation ||= new AbortController(); start(); } else stop();
  }

  let receivedArmed = false;
  const onMessage = (message) => {
    if (dead) return;
    if (message.type === "armed") { receivedArmed = true; setArmed(message.value && !message.radar); }
    else if (message.type === "fillNow") schedule(0);
    else if (message.type === "markResult" && isTop && S.armed) { S.markNote = message.ok ? "Marked Applied in Job Radar." : "Couldn't mark it in Job Radar; set it there yourself."; renderPanel(); }
    else if (message.type === "frameReport" && isTop && S.armed) {
      S.frames.set(message.frameId, message.report);
      if (message.report?.state === "submitted") S.submitted = true; // the confirmation was inside an iframe
      renderPanel();
    }
  };
  const onStorage = (changes, area) => {
    if (dead || area !== "local") return;
    if (changes.paused) { S.paused = !!changes.paused.newValue; if (S.paused) setReport({ state: "paused" }); else schedule(0); }
    if (changes.queue || changes.queueIndex) refreshQueue();
  };
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorage);

  (async () => {
    const state = await send({ type: "getState", initialize: true });
    S.paused = !!state?.paused;
    S.job = state?.job || null;
    S.submitted = !!state?.job?.marked;
    if (!receivedArmed) setArmed(state?.armed);
  })();
})();
