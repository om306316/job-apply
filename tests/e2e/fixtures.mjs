// Fake pages served through Playwright routing, so the real hostnames (Job Radar, Workday, Amazon) hit the extension's matching rules.

// Page-level recorder: every click on a link/button, and every form submission, as seen by the page itself.
const RECORDER = `<script>
window.__clicks = []; window.__submits = 0;
document.addEventListener("click", (e) => {
  const t = e.target.closest && e.target.closest("a,button,input[type=submit]");
  if (t) window.__clicks.push((t.getAttribute("data-automation-id") || t.textContent || t.value || t.id || "").trim());
}, true);
document.addEventListener("submit", () => { window.__submits++; }, true);
</script>`;

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><title>fixture</title></head><body>${RECORDER}${body}</body></html>`;

const LISTBOX = `<script>
document.addEventListener("click", (e) => {
  const button = e.target.closest("button[aria-haspopup=listbox]");
  document.querySelectorAll("ul[role=listbox]").forEach((ul) => ul.remove());
  const option = e.target.closest("[role=option]");
  if (option) { option.__owner.textContent = option.textContent; return; }
  if (!button) return;
  const ul = document.createElement("ul");
  ul.setAttribute("role", "listbox");
  for (const text of (button.dataset.options || "").split("|")) {
    const li = document.createElement("li");
    li.setAttribute("role", "option"); li.textContent = text; li.__owner = button;
    ul.append(li);
  }
  button.after(ul);
});
</script>`;

const row = (id, { title, company, url, closed = false, applied = false }) => `
<article role="row" data-job-id="${id}" class="job-row${applied ? " applied-grid" : ""}">
  <a class="job-title" href="${url}" target="_blank" rel="noopener noreferrer">${title} ↗</a>
  <div class="company-line">${closed ? '<span class="closed">Closed</span>' : "<span>Co</span>"}<span>${company}</span></div>
  ${closed ? "" : `<a class="official-apply" href="${url}" target="_blank" rel="noopener noreferrer">Apply on official site</a>`}
  <label class="status-select"><span class="tracking-label">Mark in tracker</span>
    <select aria-label="Application status for ${id}">
      <option value="not-applied">Not applied</option><option value="applied">Applied</option>
      <option value="referral">Referral applied</option><option value="both">Both</option>
    </select></label>
</article>`;

export const RADAR = page(`
<h1>Job Radar</h1>
${row("j1", { title: "Software Engineer", company: "Acme", url: "https://jobs.example.com/apply/1" })}
${row("j2", { title: "Backend Engineer", company: "Globex", url: "https://login.example.com/job/2" })}
${row("j3", { title: "SDE II", company: "Amazon", url: "https://www.amazon.jobs/en/jobs/3" })}
${row("j4", { title: "Sr. Systems Engineer", company: "Visa", url: "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Noida/Sr-Engineer_R1/apply" })}
${row("j5", { title: "Closed role", company: "Initech", url: "https://jobs.example.com/apply/5", closed: true })}
${row("j6", { title: "Already applied", company: "Umbrella", url: "https://jobs.example.com/apply/6", applied: true })}
<script>
window.__marked = [];
document.addEventListener("change", (e) => {
  const select = e.target;
  if (!(select instanceof HTMLSelectElement)) return;
  const article = select.closest("article");
  window.__marked.push({ id: article.dataset.jobId, value: select.value });
  select.disabled = true;
  setTimeout(() => article.remove(), 400);
});
</script>`);

export const GENERIC = page(`
<h1>Software Engineer</h1>
<form id="f" onsubmit="return false">
  <label for="fn">First name *</label><input id="fn" name="first_name" required>
  <label for="ln">Last name *</label><input id="ln" name="last_name" required>
  <label for="em">Email *</label><input id="em" name="email" type="email" required>
  <label for="ph">Phone</label><input id="ph" name="phone" type="tel">
  <label for="ct">City</label><input id="ct" name="city">
  <label for="ad">Address</label><input id="ad" name="address">
  <label for="li">LinkedIn profile</label><input id="li" name="linkedin">
  <label for="cc">Current company</label><input id="cc" name="company" value="Keep Me">
  <label for="sp">Do you require visa sponsorship?</label>
  <select id="sp"><option value="">Select</option><option>Yes</option><option>No</option></select>
  <label for="gd">Gender</label>
  <select id="gd"><option value="">Select</option><option>Male</option><option>Female</option></select>
  <fieldset><legend>Are you interested in this role?</legend>
    <label><input type="radio" name="int" value="y"> Yes, I'm interested</label>
    <label><input type="radio" name="int" value="n"> Not interested</label></fieldset>
  <label for="cv">Resume</label><input id="cv" type="file" name="resume" accept=".pdf">
  <div id="late"></div>
  <button type="button" id="next">Next</button>
  <button type="submit" id="submit">Submit Application</button>
  <button type="button">Apply Manually</button>
</form>`);

export const THANKS = page(`<h1>Thank you for applying!</h1><p>Your application has been submitted.</p>`);

export const LOGIN = page(`
<h1>Sign in to apply</h1>
<div id="login">
  <label for="u">Email</label><input id="u" name="username" type="email">
  <label for="p">Password</label><input id="p" type="password">
  <button type="button">Sign in</button>
</div>
<form id="app" style="display:none" onsubmit="return false">
  <label for="fn">First name</label><input id="fn" name="first_name">
  <label for="cv">Resume</label><input id="cv" type="file" accept=".pdf">
</form>
<script>window.signIn = () => { document.getElementById("login").remove(); document.getElementById("app").style.display = "block"; };</script>`);

export const AMAZON = page(`
<h1>Amazon Jobs</h1>
<form onsubmit="return false"><label for="fn">First name</label><input id="fn" name="first_name"></form>`);

const edu = (n) => `
<div data-automation-id="educationSection-${n}"><h3>Education ${n}</h3>
  <label for="e${n}from">From</label><input id="e${n}from" placeholder="YYYY" data-automation-id="education-${n}--firstYearAttended-dateSectionYear-input">
  <label for="e${n}to">To (Actual or Expected)</label><input id="e${n}to" placeholder="YYYY" data-automation-id="education-${n}--lastYearAttended-dateSectionYear-input">
</div>`;

const lang = (n, name) => `
<div data-automation-id="languageSection-${n}"><h3>Languages ${n}</h3>
  <label for="l${n}">Language*</label><button id="l${n}" type="button" aria-haspopup="listbox"><span>${name}</span></button>
  <label><input type="checkbox" id="f${n}"> I am fluent in this language.</label>
  <label for="o${n}">Overall</label>
  <button id="o${n}" type="button" aria-haspopup="listbox" data-options="Beginner|Intermediate|Advanced|Fluent|Native">Select One</button>
</div>`;

export const WORKDAY = page(`
<div id="start" role="dialog"><h2>Start Your Application</h2>
  <a href="#autofill" role="button" data-automation-id="autofillWithResume">Autofill with Resume</a>
  <a href="#manual" role="button" data-automation-id="applyManually">Apply Manually</a>
  <a href="#last" role="button" data-automation-id="useMyLastApplication">Use My Last Application</a>
</div>
<div id="signin" style="display:none"><h2>Sign In</h2>
  <label for="se">Email Address</label><input id="se" type="email">
  <label for="sp">Password</label><input id="sp" type="password">
  <button type="button">Sign In</button></div>
<div id="form" style="display:none">
  <h2>My Information</h2>
  <fieldset><legend>Have you ever worked for Visa Inc. or any of its wholly or majority-owned subsidiaries, either as an employee or contractor?</legend>
    <label><input type="radio" name="worked" value="y"> Yes</label><label><input type="radio" name="worked" value="n"> No</label></fieldset>
  <label for="wcity">City*</label><input id="wcity" data-automation-id="addressSection_city">
  <label for="pt">Phone Device Type*</label>
  <button id="pt" type="button" aria-haspopup="listbox" data-options="Home|Mobile|Work">Select One</button>
  <h2>My Experience</h2>
  ${edu(1)}${edu(2)}
  ${lang(1, "English")}${lang(2, "Hindi")}
  <label for="cv">Resume/CV</label><input id="cv" type="file">
  <button type="button" data-automation-id="bottom-navigation-next-button">Save and Continue</button>
</div>
<script>
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-automation-id]");
  if (!a) return;
  e.preventDefault();
  if (a.dataset.automationId === "autofillWithResume") {
    document.getElementById("start").style.display = "none";
    document.getElementById("signin").style.display = "block";
  }
});
window.signIn = () => { document.getElementById("signin").remove(); document.getElementById("form").style.display = "block"; };
</script>${LISTBOX}`);

export const WORKDAY_SCREENING = page(`
<h2>Application Questions</h2><form onsubmit="return false">
${[
  ["history", "Are you now, or have you previously been employed in any capacity by Sample Corp (including a contract position)?"],
  ["relatives", "Do you have any relatives employed by Sample Corp?"],
  ["eligible", "Are you legally eligible to work in the country where this job is located?"],
  ["sponsor", "Will you now or in the future require sponsorship?"],
  ["accommodation", "Do you have the need for a special accommodation during the application process?"],
  ["preselected", "Are you legally eligible to work in the location of this job?"],
  ["workplace", "Do you require a special accommodation to perform the essential functions of the job?"],
  ["disability", "Do you have a disability?"],
  ["compound", "Are you now, or have you previously been employed by us and do you authorize a background check?"],
].map(([id, label]) => `<div><label id="label-${id}" for="${id}">${label} *</label>
  <button type="button" id="${id}" aria-haspopup="listbox" aria-labelledby="${id} label-${id}" data-options="No|Yes">${id === "preselected" ? "Yes" : "Select One"}</button></div>`).join("")}
<label for="details">Do you need a special accommodation during the application process?</label><textarea id="details"></textarea>
<label><input id="consent" type="checkbox"> I consent to the processing of medical data</label>
<button type="button">Next</button><button type="button">Continue</button><button type="submit">Submit</button>
</form>${LISTBOX}`);

// A Greenhouse job-board application as react-select renders it: the search input stays empty after a choice and the value
// shows in a sibling element (a chip with a "Remove <option>" button for multi-selects); the menu opens on mousedown or ArrowDown,
// not on click; a transparent aria-hidden input backs each required select. All names and values are fictional.
export const greenhouse = ({ company = "Zenith Corp", location = "", chosen = {}, phoneEmpty = false } = {}) => {
  const questions = [
    { id: "q_source", label: "How did you learn about this job?", required: true, multi: true, options: ["Company website", "Job board", "LinkedIn", "Referral", "Other"] },
    { id: "q_permit", label: "Will you now or in the future require a work permit, visa or additional sponsorship to work in this country?", required: true, options: ["Yes", "No"] },
    { id: "q_right", label: "Do you have the legal right to work in the country where this job is located?", required: true, options: ["Yes", "No"] },
    { id: "q_former", label: `Have you previously worked for ${company}?`, required: true, options: ["Yes", "No"] },
    { id: "q_gov", label: `Are you a government employee or official involved in procurement or contract award activities that involve ${company}?`, required: true, options: ["Yes", "No"] },
    { id: "q_sex", label: "Sex", required: false, double: true, options: ["Female", "Male", "Decline to self-identify"] },
    { id: "q_team", label: "Which team are you applying to?", required: true, options: ["Platform", "Data", "Security"] },
  ];
  const phone = { id: "q_cc", label: "Country", required: false, options: ["India +91", "United States +1"] };
  const state = { ...(phoneEmpty ? {} : { q_cc: ["India +91"] }), ...chosen };
  const long = "Describe in a few sentences a difficult technical problem you solved, the trade-offs you weighed, who you worked with and what you would do differently now, so that the hiring team can understand how you approach ownership";
  return page(`
<h1>Platform Engineer</h1>
${location ? `<div class="job__location">${location}</div>` : ""}
<form id="f" onsubmit="return false">
  <label for="fn">First Name*</label><input id="fn" name="first_name" required>
  <label for="ln">Last Name*</label><input id="ln" name="last_name" required>
  <label for="em">Email*</label><input id="em" name="email" type="email" required>
  <div class="phone"><div data-slot="q_cc"></div><label for="ph">Phone*</label><input id="ph" name="phone" type="tel" required></div>
  <label for="resume">Resume/CV*</label>
  <div class="file"><div class="filename">my_resume.pdf</div><button type="button" aria-label="Remove file">Remove</button><input id="resume" type="file" name="resume" style="position:absolute;opacity:0;width:1px;height:1px"></div>
  <div class="file"><label for="cover">Cover Letter</label><button type="button">Attach</button><input id="cover" type="file" name="cover_letter" style="position:absolute;opacity:0;width:1px;height:1px"></div>
  <label for="li">LinkedIn Profile</label><input id="li" name="linkedin">
  <label for="web">Website</label><input id="web" name="website">
  <label for="res">What is your primary residence (City, State)?*</label><input id="res" name="residence" required>
  <label for="cc">Current company</label><input id="cc" name="current_company">
  <label for="ct">Current title</label><input id="ct" name="current_title">
  <label for="why">${long}*</label><textarea id="why" required></textarea>
  <div id="qs">${questions.map((q) => `<div data-slot="${q.id}"></div>`).join("")}</div>
  <label for="other">If you selected Other, please explain</label><textarea id="other"></textarea>
  <label><input type="checkbox" id="c_priv" checked> I have read the Privacy Policy and Confidential Information terms</label>
  <label><input type="checkbox" id="c_demo"> I consent to sharing the demographic information above</label>
  <div id="late"></div>
  <button type="submit">Submit application</button>
</form>
<style>.select__control{display:flex;border:1px solid #888;min-height:30px;max-width:420px}.select__value-container{display:flex;flex:1;flex-wrap:wrap}
.select__input{width:80px}.select__menu{border:1px solid #888;max-width:420px;background:#fff}.select__option{padding:4px}.select__multi-value{border:1px solid #aaa;margin:1px}</style>
<script>
window.__picks = [];
const state = ${JSON.stringify(state)};
const Q = ${JSON.stringify([phone, ...questions])};
let openId = null;
const query = {};
const slot = (id) => document.querySelector('[data-slot="' + id + '"]');
const make = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; };
function build(q) {
  const lid = "lbl_" + q.id;
  slot(q.id).innerHTML = '<label id="' + lid + '" for="' + q.id + '"></label>'
    + '<div class="select__control"><div class="select__value-container"><div class="select__input-container">'
    + '<input id="' + q.id + '" class="select__input" role="combobox" aria-haspopup="true" aria-autocomplete="list" aria-expanded="false" aria-labelledby="' + lid + (q.double ? " " + lid : "") + '" autocomplete="off" type="text">'
    + '</div></div><div class="select__indicators">v</div></div><div data-menu></div>'
    + '<input aria-hidden="true" tabindex="-1" required style="opacity:0;height:0;width:0;position:absolute;pointer-events:none"><span data-req></span>';
  slot(q.id).querySelector("label").textContent = q.label + (q.required ? "*" : "");
}
function update(q) {
  const holder = slot(q.id), chosen = state[q.id] || [];
  const vc = holder.querySelector(".select__value-container"), box = holder.querySelector(".select__input-container");
  vc.querySelectorAll(".select__single-value,.select__multi-value,.select__placeholder").forEach((n) => n.remove());
  if (!chosen.length) vc.insertBefore(make("select__placeholder", "Select..."), box);
  else if (q.multi) for (const c of chosen) {
    const chip = make("select__multi-value", ""); chip.append(make("select__multi-value__label", c));
    const x = make("select__multi-value__remove", "x"); x.setAttribute("role", "button"); x.setAttribute("aria-label", "Remove " + c);
    chip.append(x); vc.insertBefore(chip, box);
  } else vc.insertBefore(make("select__single-value", chosen[0]), box);
  holder.querySelector("input[role=combobox]").setAttribute("aria-expanded", String(openId === q.id));
  const menu = holder.querySelector("[data-menu]");
  menu.replaceChildren();
  if (openId === q.id) {
    const needle = (query[q.id] || "").toLowerCase(), list = make("select__menu", "");
    list.setAttribute("role", "listbox");
    for (const o of q.options.filter((o) => !needle || o.toLowerCase().includes(needle))) {
      const option = make("select__option", o); option.setAttribute("role", "option"); option.dataset.q = q.id; option.dataset.v = o; list.append(option);
    }
    menu.append(list);
  }
  holder.querySelector("[data-req]").textContent = q.required && !chosen.length ? "Required field" : "";
}
const qOf = (id) => Q.find((q) => q.id === id);
function remount() { for (const q of Q) if (slot(q.id)) { build(q); update(q); } }
window.__remount = remount;
window.addLate = () => {
  const q = { id: "q_late", label: "Are you over 18 years of age?", required: true, options: ["Yes", "No"] };
  Q.push(q);
  const d = document.createElement("div"); d.dataset.slot = q.id; document.getElementById("late").append(d);
  build(q); update(q);
};
window.__state = state;
document.addEventListener("mousedown", (e) => {
  const control = e.target.closest && e.target.closest(".select__control");
  if (!control || e.target.closest(".select__multi-value__remove")) return;
  const id = control.closest("[data-slot]").dataset.slot, was = openId;
  openId = was === id ? null : id;
  if (was && was !== id) update(qOf(was));
  update(qOf(id));
}, true);
document.addEventListener("keydown", (e) => {
  const input = e.target.closest && e.target.closest("input[role=combobox]");
  if (!input) return;
  const q = qOf(input.id);
  if (e.key === "ArrowDown") { openId = q.id; update(q); } else if (e.key === "Escape") { openId = null; update(q); }
}, true);
document.addEventListener("input", (e) => {
  const input = e.target.closest && e.target.closest("input[role=combobox]");
  if (!input) return;
  query[input.id] = input.value; openId = input.id; update(qOf(input.id));
}, true);
document.addEventListener("click", (e) => {
  const remove = e.target.closest && e.target.closest(".select__multi-value__remove");
  if (remove) {
    const id = remove.closest("[data-slot]").dataset.slot;
    state[id] = (state[id] || []).filter((c) => "Remove " + c !== remove.getAttribute("aria-label")); update(qOf(id)); return;
  }
  const option = e.target.closest && e.target.closest("[role=option]");
  if (!option) return;
  const id = option.dataset.q, q = qOf(id);
  window.__picks.push([id, option.dataset.v]);
  state[id] = q.multi ? [...(state[id] || []).filter((c) => c !== option.dataset.v), option.dataset.v] : [option.dataset.v];
  openId = null; query[id] = ""; slot(id).querySelector("input[role=combobox]").value = ""; update(q);
}, true);
remount();
</script>`);
};

// Workday "My Experience" after the resume parser has run: entries are numbered, the parser left debris in some, and every
// entry has its own Delete control (work-experience ones are decoys the extension must never press). Deleting renumbers
// the rest, as Workday does. All names are fictional.
export const workdayExperience = ({ work, education }) => {
  const input = (id, automation, label, val = "") => `<label for="${id}">${label}</label><input id="${id}" data-automation-id="${automation}" value="${val}">`;
  const workBlock = (w, i) => {
    const n = i + 1, p = `workExperience-${n}--`;
    return `<div data-automation-id="workExperience-${n}"><h3>Work Experience ${n}</h3>
  <button type="button" data-delete aria-label="Delete Work Experience ${n}">Delete</button>
  ${input(`${p}jobTitle`, "jobTitle", "Job Title*", w.title)}${input(`${p}companyName`, "companyName", "Company*", w.company)}${input(`${p}location`, "location", "Location", w.location || "")}
  <label><input type="checkbox" id="${p}currentlyWorkHere" data-automation-id="currentlyWorkHere"${w.current ? " checked" : ""}> I currently work here</label>
  ${input(`${p}startDate-dateSectionMonth-input`, "dateSectionMonth-input", "From Month", w.sm || "")}${input(`${p}startDate-dateSectionYear-input`, "dateSectionYear-input", "From Year", w.sy || "")}
  ${input(`${p}endDate-dateSectionMonth-input`, "dateSectionMonth-input", "To Month", w.em || "")}${input(`${p}endDate-dateSectionYear-input`, "dateSectionYear-input", "To Year", w.ey || "")}
  <label for="${p}roleDescription">Role Description</label><textarea id="${p}roleDescription" data-automation-id="roleDescription">${w.description || ""}</textarea>
</div>`;
  };
  const eduHtml = (n, school) => {
    const p = `education-${n}--`;
    return `<div data-automation-id="education-${n}"><h3>Education ${n}</h3>
  <button type="button" data-delete aria-label="Delete Education ${n}" data-automation-id="panel-set-delete-button">Delete</button>
  ${input(`${p}schoolName`, "schoolName", "School or University*", school)}
  ${input(`${p}firstYearAttended-dateSectionYear-input`, "dateSectionYear-input", "From", "")}
  ${input(`${p}lastYearAttended-dateSectionYear-input`, "dateSectionYear-input", "To (Actual or Expected)", "")}
  ${input(`${p}gradeAverage`, "gradeAverage", "Overall Result (GPA)", "")}
</div>`;
  };
  const eduBlock = (e, i) => eduHtml(i + 1, e.school);
  const template = eduHtml("__N__", "Foo Public School");
  return page(`
<h2>My Experience</h2>
<div id="works">${work.map(workBlock).join("")}</div>
<div id="edus">${education.map(eduBlock).join("")}</div>
<label for="cv">Resume/CV</label><input id="cv" type="file">
<button type="button" data-automation-id="bottom-navigation-next-button">Save and Continue</button>
<script>
window.__deleted = [];
var kinds = [["education", "Education "], ["workExperience", "Work Experience "]];
function renumber() {
  kinds.forEach(function (k) {
    document.querySelectorAll("[data-automation-id^='" + k[0] + "-']").forEach(function (section, i) {
      var n = i + 1;
      section.setAttribute("data-automation-id", k[0] + "-" + n);
      section.querySelector("h3").textContent = k[1] + n;
      section.querySelector("button[data-delete]").setAttribute("aria-label", "Delete " + k[1] + n);
    });
  });
}
document.addEventListener("click", function (e) {
  var button = e.target.closest("button[data-delete]");
  if (!button) return;
  var section = button.closest("[data-automation-id^='education-'],[data-automation-id^='workExperience-']");
  window.__deleted.push(section.querySelector("h3").textContent);
  section.remove();
  renumber();
});
window.__eduTemplate = ${JSON.stringify(template)};
window.addEdu = function () {
  var n = document.querySelectorAll("[data-automation-id^='education-']").length + 1;
  document.getElementById("edus").insertAdjacentHTML("beforeend", window.__eduTemplate.split("__N__").join(String(n)));
};
</script>`);
};

// Workday Languages: every row has its own Delete, and Education / Work Experience rows have decoy Deletes of their own. Deleting
// renumbers the rows after it. `unclear` swaps the second row's Delete for an unlabelled icon button. All names are fictional.
export const workdayLanguages = ({ count, unclear = false }) => {
  const row = (n) => `<div data-automation-id="languageSection-${n}"><h3>Languages ${n}</h3><span>Language ${n}</span>
  ${unclear && n === 2 ? `<button type="button" aria-label="Trash" data-automation-id="languages-delete">&#128465;</button>` : `<button type="button" aria-label="Delete Languages ${n}" data-automation-id="languages-delete">Delete</button>`}
</div>`;
  return page(`
<h2>My Experience</h2>
<div data-automation-id="workExperience-1"><h3>Work Experience 1</h3><button type="button" aria-label="Delete Work Experience 1" data-automation-id="work-delete">Delete</button></div>
<div data-automation-id="education-1"><h3>Education 1</h3><button type="button" aria-label="Delete Education 1" data-automation-id="education-delete">Delete</button></div>
<h2>Languages</h2>
<div id="langs">${Array.from({ length: count }, (_, i) => row(i + 1)).join("")}</div>
<button type="button" data-automation-id="bottom-navigation-next-button">Save and Continue</button>
<script>
window.__deleted = [];
document.addEventListener("click", function (e) {
  var button = e.target.closest("button[data-automation-id$='delete'],button[data-automation-id='languages-delete']");
  if (!button) return;
  var section = button.closest("[data-automation-id]:not(button)");
  window.__deleted.push(section.querySelector("h3").textContent);
  section.remove();
  document.querySelectorAll("[data-automation-id^='languageSection-']").forEach(function (s, i) {
    s.setAttribute("data-automation-id", "languageSection-" + (i + 1));
    s.querySelector("h3").textContent = "Languages " + (i + 1);
    var b = s.querySelector("button"); if (b.getAttribute("aria-label") !== "Trash") b.setAttribute("aria-label", "Delete Languages " + (i + 1));
  });
});
</script>`);
};

// Workday Education 1 with a school search box (a typeahead): it lists results once "Q Z" is typed, and a chosen school is
// rendered as a selected item while the search box empties. All names are fictional.
export const workdaySchool = ({ typed = false, chosen = "", results }) => page(`
<h2>My Experience</h2>
<div data-automation-id="education-1"><h3>Education 1</h3>
  <label for="education-1--schoolName">School or University*</label>
  <div><input id="education-1--schoolName" data-automation-id="schoolName" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" value="${typed ? "Q Z" : ""}">
    <div id="picked">${chosen ? `<div data-automation-id="selectedItem">${chosen}</div>` : ""}</div></div>
  <ul id="results" role="listbox" hidden></ul>
</div>
<button type="button" data-automation-id="bottom-navigation-next-button">Save and Continue</button>
<script>
window.__picked = [];
var RESULTS = ${JSON.stringify(results)};
var input = document.getElementById("education-1--schoolName"), list = document.getElementById("results");
function show() {
  list.innerHTML = "";
  RESULTS.forEach(function (text) { var li = document.createElement("li"); li.setAttribute("role", "option"); li.textContent = text; list.appendChild(li); });
  list.hidden = false; input.setAttribute("aria-expanded", "true");
}
function hide() { list.hidden = true; input.setAttribute("aria-expanded", "false"); }
input.addEventListener("input", function () { if (/^q z/i.test(input.value)) show(); else hide(); });
list.addEventListener("click", function (e) {
  var li = e.target.closest("[role=option]");
  if (!li) return;
  window.__picked.push(li.textContent);
  document.getElementById("picked").innerHTML = '<div data-automation-id="selectedItem"></div>';
  document.querySelector("#picked div").textContent = li.textContent;
  input.value = ""; hide();
});
${typed ? "show();" : ""}
</script>`);

// ---------- SmartRecruiters (the real oneclick-ui keeps its fields inside open shadow roots, mounted after load) ----------
// Every click on a link/button, wherever it sits in the shadow trees, is logged in sessionStorage so it survives page navigation.
const SR_RECORDER = `<script>
(function () {
  var log = function (text) { var all = JSON.parse(sessionStorage.getItem("srClicks") || "[]"); all.push(text); sessionStorage.setItem("srClicks", JSON.stringify(all)); };
  window.__srLog = log;
  document.addEventListener("click", function (e) {
    var target = null;
    e.composedPath().forEach(function (n) {
      if (!target && n.tagName && (n.tagName === "A" || n.tagName === "BUTTON" || (n.tagName === "INPUT" && n.type === "submit"))) target = n;
    });
    if (!target) return;
    var host = target.getRootNode().host;
    log((target.textContent || target.value || "").trim() || (host && host.textContent.trim()) || "unnamed");
  }, true);
  document.addEventListener("submit", function () { log("SUBMIT-EVENT"); }, true);
})();
</script>`;
const srPage = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${SR_RECORDER}${body}</body></html>`;

export const SR_FORM_PATH = "/oneclick-ui/company/zenithsr/publication/aaaa-bbbb";

// A job posting with an "I'm interested" call to action, plus the look-alikes that must never be clicked.
export const srPosting = (variant = "standard") => {
  const cta = {
    standard: `<a class="cta" href="${SR_FORM_PATH}">I'm interested</a>`,
    shadow: `<sr-cta href="${SR_FORM_PATH}">I'm interested</sr-cta>`,
    two: `<a href="${SR_FORM_PATH}">I'm interested</a><a href="/oneclick-ui/company/zenithsr/publication/cccc-dddd">I'm interested</a>`,
    inForm: `<form action="/zenithsr/search" method="get"><a href="${SR_FORM_PATH}">I'm interested</a></form>`,
    offsite: `<a href="https://elsewhere.example.net/apply">I'm interested</a>`,
  }[variant];
  return srPage("Software Engineer (3-5 years) - Zenith SR", `
<header><nav><a href="/zenithsr">Zenith SR jobs</a></nav></header>
<main><h1>Software Engineer (3-5 years)</h1><p>Noida, India</p>
<div class="actions">${cta}<a href="/zenithsr/743999-software-engineer/refer">Refer a friend</a>
<a href="https://www.linkedin.com/sharing/share-offsite/?url=x" target="_blank" rel="noopener">Share on LinkedIn</a>
<button type="button">Apply with LinkedIn</button></div>
<h2>More jobs</h2><a href="/zenithsr/743998-platform-engineer">Platform Engineer</a></main>
<script>
customElements.define("sr-cta", class extends HTMLElement {
  connectedCallback() { var root = this.attachShadow({ mode: "open" }); root.innerHTML = '<a href="' + this.getAttribute("href") + '"><slot></slot></a>'; }
});
</script>`);
};

// Fields that live in nested open shadow roots (<sr-app> > <spl-input>), the way SmartRecruiters' components do, with a typeahead city, a
// resume widget that resets its input and shows the file later, and a recorder of what the page itself received.
const SR_APP_SCRIPT = `<script>
window.__model = {}; window.__uploads = []; window.__events = [];
(function () {
  var model = window.__model;
  var CITIES = ["Noida Extension, India", "Noida, Uttar Pradesh, India", "Noidans-le-Ferroux, France", "Noidant-Chatenoy, France", "Noida Sector 62, India", "Pune, Maharashtra, India", "Bhopal, Madhya Pradesh, India"];
  customElements.define("spl-input", class extends HTMLElement {
    connectedCallback() {
      var root = this.attachShadow({ mode: "open" });
      var id = this.getAttribute("fid") || this.id;
      var key = this.getAttribute("mk") || id;
      var input = document.createElement("input");
      input.id = id;
      input.type = this.getAttribute("type") || "text";
      input.className = "c-spl-input";
      if (this.getAttribute("ac")) input.setAttribute("autocomplete", this.getAttribute("ac"));
      // A slotted question: the shadow label holds only a <slot> and the required mark, the words live in the host's light DOM.
      var slotted = this.querySelector(":scope > [slot=label-content]");
      var caption = document.createElement(this.hasAttribute("bare") ? "span" : "label");
      if (!this.hasAttribute("bare")) caption.setAttribute("for", id);
      if (slotted) {
        caption.id = id + "-label";
        caption.innerHTML = '<slot name="label-content"></slot><span class="req" aria-hidden="true">*</span>';
      } else caption.textContent = this.getAttribute("label");
      input.value = this.getAttribute("value") || "";
      if (input.value) model[key] = input.value;
      input.addEventListener("input", function () { model[key] = input.value; window.__events.push("write:" + key); });
      root.append(caption, input);
    }
  });
  // spl-autocomplete: a combobox input whose options exist only while the menu is open; each option's words sit in its own shadow root,
  // so its textContent is empty (the accessible name is on aria-label).
  customElements.define("spl-autocomplete", class extends HTMLElement {
    connectedCallback() {
      var root = this.attachShadow({ mode: "open" });
      var id = this.id, key = this.getAttribute("mk") || id, host = this;
      root.innerHTML = '<label for="' + id + '" id="' + id + '-label"><slot name="label-content"></slot><slot name="label-suffix"></slot><span aria-hidden="true">*</span></label>'
        + '<input id="' + id + '" class="c-spl-input" role="combobox" aria-expanded="false" aria-controls="menu-' + id + '" aria-autocomplete="list" readonly placeholder="Select">';
      var input = root.getElementById(id);
      function close() { var m = root.getElementById("menu-" + id); if (m) m.remove(); input.setAttribute("aria-expanded", "false"); }
      input.addEventListener("click", function () {
        if (root.getElementById("menu-" + id)) return close();
        var menu = document.createElement("div");
        menu.id = "menu-" + id; menu.setAttribute("role", "listbox");
        host.getAttribute("options").split("|").forEach(function (text) {
          var opt = document.createElement("div");
          opt.setAttribute("role", "option"); opt.setAttribute("aria-label", text);
          opt.attachShadow({ mode: "open" }).innerHTML = "<span>" + text + "</span>";
          opt.addEventListener("click", function () { input.value = text; model[key] = text; window.__events.push("write:" + key); close(); });
          menu.append(opt);
        });
        root.append(menu);
        input.setAttribute("aria-expanded", "true");
      });
    }
  });
  function record(t) {
    var key = t && (t.name || t.id);
    if (!key || t.type === "file" || /^SPL-/.test(t.tagName)) return;
    if (t.type === "radio") { if (t.checked) model[key] = t.parentNode.textContent.trim(); }
    else if (t.type === "checkbox") model[key] = t.checked;
    else if (t.tagName === "SELECT") model[key] = t.options[t.selectedIndex].text;
    else model[key] = t.value;
  }
  function wire(root) {
    var statuses = function () { return root.querySelectorAll("[data-status]"); };
    root.addEventListener("input", function (e) {
      record(e.target);
      if (e.target.type !== "file" && e.target.tagName !== "SPL-DROPZONE") window.__events.push("write:" + (e.target.id || e.target.name));
      if (e.target.id !== "city-input") return;
      var list = root.getElementById("city-list"), q = e.target.value.trim().toLowerCase();
      list.innerHTML = "";
      CITIES.filter(function (c) { return q && c.toLowerCase().indexOf(q) === 0; }).forEach(function (c) {
        var li = document.createElement("li"); li.setAttribute("role", "option"); li.textContent = c; li.__owner = e.target; list.append(li);
      });
      list.hidden = !list.children.length;
      e.target.setAttribute("aria-expanded", String(!list.hidden));
    });
    root.addEventListener("change", function (e) {
      var t = e.target;
      if (t.type !== "file") return record(t);
      var file = t.files[0];
      if (!file) return;
      window.__uploads.push(t.id + ":" + file.name);
      window.__events.push("upload:" + t.id);
      t.replaceWith(t.cloneNode());
      statuses().forEach(function (s) { s.textContent = "Uploading..."; });
      setTimeout(function () { statuses().forEach(function (s) { s.textContent = "Successfully Uploaded! " + file.name; }); }, 800);
      // The Easy Apply zone parses the resume: it sets a city of its own (the resume's home town) and announces the prefill in a toast.
      if (t.id === "parse-file") setTimeout(function () {
        var c = root.getElementById("city-input");
        if (c) { c.value = "Bhopal, Madhya Pradesh, India"; model["city-input"] = c.value; }
        var toast = document.createElement("div");
        toast.id = "toast"; toast.textContent = "Your application has been prefilled using data from resume";
        document.body.append(toast);
        window.__events.push("parsed");
      }, 1500);
    });
    root.addEventListener("submit", function (e) { e.preventDefault(); window.__srLog("SUBMIT-EVENT"); });
    root.addEventListener("click", function (e) {
      var t = e.target;
      var option = t.closest && t.closest("[role=option]");
      var button = t.closest && t.closest("button[role=combobox]");
      root.querySelectorAll("ul.pop").forEach(function (ul) { ul.remove(); });
      if (option && option.__owner) {
        var owner = option.__owner;
        if (owner.tagName === "INPUT") owner.value = option.textContent; else owner.textContent = option.textContent;
        owner.setAttribute("aria-expanded", "false");
        model[owner.id] = option.textContent;
        if (owner.id === "city-input") { model.cityPicked = option.textContent; root.getElementById("city-list").hidden = true; }
        return;
      }
      if (!button) return;
      var ul = document.createElement("ul");
      ul.className = "pop"; ul.setAttribute("role", "listbox");
      button.dataset.options.split("|").forEach(function (text) {
        var li = document.createElement("li"); li.setAttribute("role", "option"); li.textContent = text; li.__owner = button; ul.append(li);
      });
      button.after(ul);
      button.setAttribute("aria-expanded", "true");
    });
  }
  // SmartRecruiters' drop zone: the file input lives in its own open shadow root and is hidden; "Choose a file or drop it here" is a
  // button. drop-only ignores a scripted change event and reacts to a real drop; fills-second shows the file in the other zone too.
  customElements.define("spl-dropzone", class extends HTMLElement {
    connectedCallback() {
      var self = this, key = this.getAttribute("data-test");
      var root = this.attachShadow({ mode: "open" });
      root.innerHTML = '<div class="zone"><span role="button" tabindex="0">Choose a file or drop it here</span> <small>10MB size limit</small><input type="file" accept=".pdf,.doc,.docx,.rtf" style="display:none"><progress hidden></progress><p class="state" hidden>Uploading...</p><p class="file"></p></div>';
      var input = root.querySelector("input");
      function accept(file) {
        if (self.__got) return;
        self.__got = true;
        window.__uploads.push(key + ":" + file.name);
        window.__events.push("upload:" + key);
        root.querySelector(".state").hidden = false;
        setTimeout(function () { root.querySelector(".state").hidden = true; root.querySelector(".file").textContent = file.name; }, 800);
        if (key !== "apply-with-resume-container") return;
        setTimeout(function () {
          var app = self.getRootNode(), city = app.getElementById("city-input");
          if (city) { city.value = "Bhopal, Madhya Pradesh, India"; window.__model["city-input"] = city.value; }
          if (self.hasAttribute("fills-second")) {
            var second = app.querySelector("spl-dropzone[data-test=resume-upload]");
            if (second) second.shadowRoot.querySelector(".file").textContent = file.name;
          }
          var toast = document.createElement("div");
          toast.id = "toast"; toast.textContent = "Your application has been prefilled using data from resume";
          document.body.append(toast);
          window.__events.push("parsed");
        }, 1500);
      }
      input.addEventListener("change", function () { if (!self.hasAttribute("drop-only") && input.files[0]) accept(input.files[0]); });
      self.addEventListener("dragover", function (e) { e.preventDefault(); });
      self.addEventListener("drop", function (e) {
        e.preventDefault();
        var file = e.dataTransfer && e.dataTransfer.files[0];
        if (file) { window.__events.push("drop:" + key); accept(file); }
      });
    }
  });
  customElements.define("sr-app", class extends HTMLElement {
    connectedCallback() {
      var host = this;
      setTimeout(function () {
        var root = host.attachShadow({ mode: "open" });
        root.appendChild(document.getElementById("app-tpl").content.cloneNode(true));
        wire(root);
        var city = root.getElementById("city-input");
        if (city && city.value) model["city-input"] = city.value;
        if (city && city.hasAttribute("data-typed")) city.dispatchEvent(new Event("input", { bubbles: true }));
      }, 500);
    }
  });
})();
</script>`;
const srApp = (title, template) => srPage(title, `<template id="app-tpl">${template}</template>${SR_APP_SCRIPT}<sr-app></sr-app>`);

// Easy Apply: an "Easy Apply" resume-parsing drop zone on top, a Resume section below, and a provider button next to Next/Submit.
export const srForm = ({ existingResume = false, city = "", cityTyped = false } = {}) => srApp("Software Engineer (3-5 years) - Zenith SR", `
<section id="parse"><h3>Easy Apply</h3><p>Upload your resume and we will parse it to fill in the form for you.</p>
<label>Drop your resume here <input type="file" id="parse-file" accept=".pdf,.doc,.docx"></label><p data-status></p></section>
<form id="f">
<h3>Contact info</h3>
<spl-input fid="first-name-input" ac="given-name" label="First name" bare></spl-input>
<spl-input fid="last-name-input" ac="family-name" label="Last name"></spl-input>
<spl-input fid="email-input" ac="email" type="email" label="Email"></spl-input>
<spl-input fid="confirm-email-input" type="email" label="Confirm email"></spl-input>
<div class="field"><label for="city-input">City</label>
<input id="city-input" name="city" role="combobox" autocomplete="address-level2" aria-autocomplete="list" aria-expanded="false" aria-controls="city-list"${cityTyped ? ' value="Noida" data-typed' : city ? ` value="${city}"` : ""}>
<ul id="city-list" role="listbox" hidden></ul></div>
<div class="phone"><select id="dial" name="dial" aria-label="Country calling code"><option>+1</option><option selected>+91</option><option>+44</option></select>
<spl-input fid="phone-input" ac="tel-national" type="tel" label="Phone number"></spl-input></div>
<div class="field"><label for="linkedin-input">LinkedIn profile</label><input id="linkedin-input" name="linkedin" value="https://www.linkedin.com/in/someone-else/"></div>
<section id="resume-sec"><h3>Resume</h3><label>Upload your resume <input type="file" id="resume-file" accept=".pdf"></label>
<p data-status>${existingResume ? "Successfully Uploaded! Earlier.pdf" : ""}</p></section>
<section><h3>Additional attachments</h3><label>Add files <input type="file" id="extra-file"></label></section>
<button type="button">Apply With LinkedIn</button>
<button type="button">Next</button>
<button type="submit">Submit application</button>
</form>`);

// SmartRecruiters' real shape: an Easy Apply spl-dropzone, and a "Resume *" section (oc-resume-upload) with a second one, each with
// its own hidden input in its own shadow root and the same "Choose a file or drop it here" button, plus a provider button.
export const srDropzones = ({ dropOnly = false, fillsSecond = true } = {}) => srApp("Software Engineer (3-5 years) - Zenith SR", `
<section id="easy"><h3>Easy Apply</h3>
<spl-dropzone data-test="apply-with-resume-container"${dropOnly ? " drop-only" : ""}${fillsSecond ? " fills-second" : ""}></spl-dropzone>
<button type="button">Apply With Indeed</button></section>
<form id="f">
<h3>Contact info</h3>
<spl-input fid="first-name-input" ac="given-name" label="First name"></spl-input>
<spl-input fid="email-input" ac="email" type="email" label="Email"></spl-input>
<div class="field"><label for="city-input">City</label>
<input id="city-input" name="city" role="combobox" autocomplete="address-level2" aria-autocomplete="list" aria-expanded="false" aria-controls="city-list">
<ul id="city-list" role="listbox" hidden></ul></div>
<oc-resume-upload><h4>Resume *</h4><div data-test="resume-upload-container"><spl-dropzone data-test="resume-upload"${dropOnly ? " drop-only" : ""}></spl-dropzone></div></oc-resume-upload>
<button type="button">Next</button>
<button type="submit">Submit application</button>
</form>`);

const yesNo = (name, legend) => `<fieldset><legend>${legend}</legend><label><input type="radio" name="${name}"> Yes</label><label><input type="radio" name="${name}"> No</label></fieldset>`;
const srCombo = (id, label, options) => `<div class="q"><span id="q-${id}">${label}</span> <button type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="q-${id}" id="${id}" data-options="${options}">Select</button></div>`;

// SmartRecruiters' real screening page: every question is a spl-input / spl-autocomplete host with its words in a slot="label-content"
// child, a generated id, and dropdown options that exist only while open and carry their words inside their own shadow roots.
const Q = (n) => `question_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const qText = (n, mk, label) => `<spl-input id="${Q(n)}" mk="${mk}"><span slot="label-content">${label}</span></spl-input>`;
const qMenu = (n, mk, label, options) => `<spl-autocomplete id="${Q(n)}" mk="${mk}" options="${options}"><span slot="label-content">${label}</span><span slot="label-suffix"></span></spl-autocomplete>`;
export const srScreening = ({ company = "QUOKKA LIMITED" } = {}) => srApp(`Software Engineer - ${company}`, `
<h2>Preliminary questions</h2>
<form id="f">
${qText(1, "company", "Current Company")}
${qText(2, "fixed", "Current Fixed Compensation")}
${qText(3, "variable", "Current Variable Compensation")}
${qText(4, "unvested", "Current Unvested Options/RSU value")}
${qText(5, "expected", "Expected CTC")}
${qMenu(6, "notice", "Current Notice Period", "Immediate Joiner|Serving Notice Period|Less than 15 Days|16 to 30 Days|31 to 60 Days|61 to 90 Days|More than 90 Days")}
${qText(7, "location", "Current Location")}
${qMenu(8, "prev", "Were you previously employed at Quokka Systems?", "Yes|No")}
${qMenu(9, "gender", "Gender", "Male|Female|Trans|Others|Do not wish to disclose")}
${qMenu(10, "office", "Are you comfortable working 5 days a week from the office in Bangalore?", "Yes|No")}
${qText(11, "servers", "How many servers have you managed?")}
${qMenu(12, "facing", "Was your last product internal or public facing?", "Internal|Public")}
<label><input type="checkbox" name="consent"> I have read the Privacy Policy and consent to processing</label>
<button type="button">Back</button>
<button type="submit">Submit application</button>
</form>`);
// A "Preliminary questions" page: native selects, radios and custom listboxes, one prefilled answer, a PAN field and an attachments box.
export const srPrelim = ({ company = "Zenith SR", pan = "" } = {}) => srApp(`Software Engineer - ${company}`, `
<h2>Preliminary questions</h2>
<form id="f">
<div class="q"><label for="loc">Preferred work location</label><select id="loc" name="loc"><option>Select...</option><option>Testville</option><option>Otherburg</option><option>Samplepur</option></select></div>
${srCombo("qual", "Qualification", "Diploma|Bachelor of Technology|Master of Technology")}
<fieldset><legend>Notice period</legend><label><input type="radio" name="notice"> Immediately</label><label><input type="radio" name="notice"> 16 to 30 Days</label><label><input type="radio" name="notice"> 45 to 90 days</label></fieldset>
${srCombo("cnotice", "Current Notice Period *", "Immediately|Less than 15 Days|31 to 60 Days|16 to 30 Days|More than 60 Days")}
${srCombo("exp", "General work experience", "0-3 years|4-6 years|7+ years")}
${yesNo("assoc", "Have you had an earlier association with Zenith?")}
<div class="q"><label for="gender">Gender</label><select id="gender" name="gender"><option>Select...</option><option>Male</option><option>Female</option><option>Non-binary</option><option>Prefer not to say</option></select></div>
<div class="q"><label for="cursal">Current annual salary (INR)</label><input id="cursal" name="cursal" type="text"></div>
<div class="q"><label for="expsal">Expected annual salary (INR)</label><input id="expsal" name="expsal" type="text"></div>
<div class="q"><label for="monthly">Current monthly salary (INR)</label><input id="monthly" name="monthly" type="text"></div>
<div class="q"><label for="offer">Do you have any other offer in hand?</label><select id="offer" name="offer"><option>Select...</option><option selected>Yes</option><option>No</option></select></div>
${yesNo("knows", "Are you connected to any Zenith associates?")}
${yesNo("auto", "Do you consent to TalentHub automated recruitment processing?")}
${yesNo("mkt", "Do you consent to receive marketing messages?")}
<label><input type="checkbox" name="policy"> I have read and accept the Privacy Policy</label>
<div class="q"><label for="pan">PAN</label><input id="pan" name="pan" type="text" value="${pan}"></div>
<section><h3>Additional attachments</h3><label>Add files <input type="file" id="extra-file"></label></section>
<button type="button">Continue</button>
<button type="submit">Submit application</button>
</form>`);
