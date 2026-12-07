// End-to-end test: loads the unpacked extension into Chromium and drives fake Job Radar / employer pages.
// Usage: npm run test:e2e   (E2E_HEADED=1 to watch it run)
import { chromium } from "playwright";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import * as F from "./fixtures.mjs";

const extensionPath = resolve(fileURLToPath(new URL("../../extension", import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORKDAY_BASE = "acme.wd5.myworkdayjobs.com/en-US/Careers/job/Noida/Sr-Engineer_R1";
// What Workday's resume parser leaves behind: a neighbouring employer as the company, the home address as the location,
// a section heading in the description, a second Education entry.
const parsed = () => ({
  work: [
    { title: "Software Engineer", company: "Acme Labs", location: "Noida", current: true, sm: "04", sy: "2025", description: "Built synthetic widgets for a fictional platform." },
    { title: "Software Developer Engineer", company: "Foobank, Barfin", location: "14 Sample Residency, Block C, Testville", current: true, sm: "09", sy: "2023", description: "Maintained pipelines. PROJECTS Widget Tracker" },
    { title: "Product Validation Intern", company: "Barfin" },
  ],
  education: [{ school: "Test Universty" }, { school: "Foo Public School" }],
});
const SCHOOL_OPTION = "Q Z Example Institute of Technology";
const SCHOOL_RESULTS = ["Q. Z. Example Bihar University", SCHOOL_OPTION, "Q Z Example Law College"];
const PAGES = {
  "opening-room-om306316.web.app/": F.RADAR,
  [`${WORKDAY_BASE}/myexperience`]: F.workdayExperience(parsed()),
  [`${WORKDAY_BASE}/myexperience-paused`]: F.workdayExperience(parsed()),
  [`${WORKDAY_BASE}/myexperience-three`]: F.workdayExperience({ ...parsed(), education: [{ school: "Test Universty" }, { school: "Foo Public School" }, { school: "Bar College" }] }),
  [`${WORKDAY_BASE}/myexperience-first-wrong`]: F.workdayExperience({ ...parsed(), education: [{ school: "Somewhere Else Academy" }, { school: "Foo Public School" }] }),
  [`${WORKDAY_BASE}/languages`]: F.workdayLanguages({ count: 3 }),
  [`${WORKDAY_BASE}/languages-none`]: F.workdayLanguages({ count: 0 }),
  [`${WORKDAY_BASE}/languages-unclear`]: F.workdayLanguages({ count: 3, unclear: true }),
  [`${WORKDAY_BASE}/school-empty`]: F.workdaySchool({ results: SCHOOL_RESULTS }),
  [`${WORKDAY_BASE}/school-typed`]: F.workdaySchool({ typed: true, results: SCHOOL_RESULTS }),
  [`${WORKDAY_BASE}/school-chosen`]: F.workdaySchool({ chosen: "Other Public University", results: SCHOOL_RESULTS }),
  [`${WORKDAY_BASE}/school-unmatched`]: F.workdaySchool({ results: SCHOOL_RESULTS.filter((text) => text !== SCHOOL_OPTION) }),
  "sample.wd5.myworkdayjobs.com/en-US/Careers/questions": F.WORKDAY_SCREENING,
  "jobs.example.com/apply/1": F.GENERIC,
  "jobs.example.com/apply/1/thanks": F.THANKS,
  "jobs.example.com/apply/7": F.GENERIC,
  "login.example.com/job/2": F.LOGIN,
  "www.amazon.jobs/en/jobs/3": F.AMAZON,
  "acme.wd5.myworkdayjobs.com/en-US/Careers/job/Noida/Sr-Engineer_R1/apply": F.WORKDAY,
  "job-boards.greenhouse.io/zenithcorp/jobs/7001": F.greenhouse({ location: "Bangalore, India" }),
  "job-boards.greenhouse.io/zenithcorp/jobs/7002": F.greenhouse({ location: "Austin, United States", phoneEmpty: true }),
  "job-boards.greenhouse.io/zenithcorp/jobs/7003": F.greenhouse({}),
  "job-boards.greenhouse.io/zenithcorp/jobs/7004": F.greenhouse({ location: "Pune, India", chosen: { q_right: ["No"] } }),
  "job-boards.greenhouse.io/otherco/jobs/9001": F.greenhouse({ company: "Otherco", location: "Hyderabad, India" }),
  "jobs.smartrecruiters.com/zenithsr/743999-software-engineer": F.srPosting("standard"),
  "jobs.smartrecruiters.com/zenithsr/743001-shadow": F.srPosting("shadow"),
  "jobs.smartrecruiters.com/zenithsr/743002-two": F.srPosting("two"),
  "jobs.smartrecruiters.com/zenithsr/743003-form": F.srPosting("inForm"),
  "jobs.smartrecruiters.com/zenithsr/743004-offsite": F.srPosting("offsite"),
  [`jobs.smartrecruiters.com${F.SR_FORM_PATH}`]: F.srForm(),
  "jobs.smartrecruiters.com/oneclick-ui/company/zenithsr/publication/eeee-0001": F.srForm({ existingResume: true }),
  "jobs.smartrecruiters.com/oneclick-ui/company/paywave/publication/dz01-aaaa": F.srDropzones(),
  "jobs.smartrecruiters.com/oneclick-ui/company/paywave/publication/dz02-drop": F.srDropzones({ dropOnly: true }),
  "jobs.smartrecruiters.com/oneclick-ui/company/paywave/publication/dz03-second": F.srDropzones({ fillsSecond: false }),
  "jobs.smartrecruiters.com/oneclick-ui/company/zenithsr/publication/aaaa-bbbb/questions": F.srPrelim(),
  "jobs.smartrecruiters.com/oneclick-ui/company/zenithsr/publication/aaaa-bbbb/questions-pan": F.srPrelim({ pan: "FAKE-PAN-0000" }),
  "jobs.smartrecruiters.com/oneclick-ui/company/otherco/publication/ffff-0002/questions": F.srPrelim({ company: "Otherco" }),
  "jobs.smartrecruiters.com/oneclick-ui/company/QUOKKALIMITED/publication/qq01-aaaa/screening": F.srScreening(),
  "jobs.smartrecruiters.com/oneclick-ui/company/OTHERLIMITED/publication/qq02-bbbb/screening": F.srScreening({ company: "OTHER LIMITED" }),
};

const profile = {
  firstName: "Ada", lastName: "Tester", fullName: "Ada Tester", email: "ada@example.com", phone: "9876543210", phoneCountryCode: "+91",
  address: "Noida, Uttar Pradesh, India", addressLine1: "Noida", city: "Noida", state: "Uttar Pradesh", postalCode: "201301", country: "India",
  permanentAddress: "Bhopal, Madhya Pradesh", nationality: "Indian", citizenship: "India", linkedin: "https://www.linkedin.com/in/ada/",
  currentCompany: "Acme Labs", currentTitle: "Software Engineer", degree: "B.Tech", fieldOfStudy: "Computer Science", university: "Test University",
  graduationYear: "2023", educationStartYear: "2019", screeningAnswers: { over18: "Yes" }, employers: ["Acme Labs"], totalExperienceYears: "3",
  languageSkills: [{ name: "English", fluent: true, level: "Fluent" }, { name: "Hindi", fluent: true, level: "Fluent" }],
  authorizedToWorkInIndia: true, requiresSponsorship: false, resumeFileName: "Om Prakash.pdf",
  parserNoise: ["Foobank", "Barfin"],
  workHistory: [
    { title: "Software Engineer", company: "Acme Labs", location: "Noida", from: "04/2025", current: true, description: "Built synthetic widgets for a fictional platform." },
    { title: "Software Developer Engineer", company: "Initech", location: "Gurugram", from: "09/2023", to: "04/2025", current: false, description: "Maintained imaginary data pipelines." },
    { title: "Product Validation Intern", company: "Hooli", location: "Noida", from: "01/2023", to: "06/2023", current: false, description: "Validated pretend chips on a test bench." },
  ],
  education: [{ school: "Test University", degree: "Bachelors", fieldOfStudy: "Computer Science", from: "2019", to: "2023" }],
  // Compensation and notice period given without naming an employer: every employer gets them unless its own entry says otherwise.
  defaultAnswers: { currentSalary: "1100000", expectedSalary: "1300000", noticePeriod: "31 to 60 Days" },
  employerAnswers: [{
    match: { company: "Zenith Corp", path: "/zenithcorp" },
    answers: { gender: "Male", website: "https://github.com/ada-tester", governmentOfficial: "No", indiaPostings: ["/zenithcorp/jobs/7003"] },
  }, {
    // Synthetic stand-in for one SmartRecruiters employer: the provider's host alone must never select these.
    match: { host: "smartrecruiters.com", company: "Zenith SR", path: "/zenithsr" },
    answers: {
      preferredLocation: "Testville", qualification: "Bachelor of Technology", noticePeriod: "16 to 30 Days", experienceBand: "4-6 years",
      priorAssociation: "No", knowsAssociate: "No", otherOffer: "No", gender: "Non-binary", currentSalary: "1500000", expectedSalary: "1900000", automatedConsent: "Yes",
    },
  }, {
    // Matches by company name inside the URL's "QUOKKALIMITED" and the title's "QUOKKA LIMITED".
    match: { host: "smartrecruiters.com", company: "Quokka" },
    answers: {
      currentSalary: "1750000", currentVariable: "250000", currentUnvested: "400000", expectedSalary: "2250000", noticePeriod: "16 to 30 Days",
      currentLocation: "Testville", priorAssociation: "No", gender: "Male",
    },
  }],
};
const resume = { name: "Ada_Resume.pdf", type: "application/pdf", base64: Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64") };

// Anything matching this must never be clicked by the extension.
const FORBIDDEN = /next|continue|submit|apply manually|last application|finish|review|save/i;

async function until(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value; } catch (error) { last = error; }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${what}${last ? ` (${last.message})` : ""}`);
}
const panelText = (page) => page.evaluate(() => document.querySelector("[data-job-apply-panel]")?.shadowRoot?.textContent || "");
const value = (page, selector) => page.$eval(selector, (el) => el.value);
const clicks = (page) => page.evaluate(() => window.__clicks);
const panelButton = (page, name) => page.getByRole("button", { name });

let passed = 0;
async function step(name, fn) {
  process.stdout.write(`- ${name} ... `);
  try { await fn(); passed++; console.log("ok"); } catch (error) { console.log("FAILED"); throw error; }
}

const userDataDir = mkdtempSync(join(tmpdir(), "job-apply-e2e-"));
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
    return route.fulfill({ status: url.pathname.endsWith("favicon.ico") ? 204 : 404, body: "" });
  });
  const sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  await sw.evaluate(async ([p, r]) => chrome.storage.local.set({ profileOverride: p, resumeOverride: r, paused: false }), [profile, resume]);

  const radar = await context.newPage();
  await radar.goto("https://opening-room-om306316.web.app/");
  // Tabs the extension opens can start loading before Playwright's routing attaches, so (re)load them through the route if needed.
  const opened = async (click, url) => {
    const [tab] = await Promise.all([context.waitForEvent("page"), click()]);
    await tab.waitForLoadState("domcontentloaded").catch(() => {});
    if (tab.url() !== url) await tab.goto(url);
    return tab;
  };

  await step("radar panel appears and queues only open, non-Amazon jobs", async () => {
    await until(async () => /Start applying/.test(await panelText(radar)), "radar panel");
    assert.match(await panelText(radar), /3 opening\(s\) on screen|opening\(s\) on screen/);
  });

  const generic = await opened(() => panelButton(radar, /Start applying/).click(), "https://jobs.example.com/apply/1");

  await step("radar notes Amazon as skipped", async () => {
    await until(async () => /Skipped \(needs login\): Amazon/.test(await panelText(radar)), "Amazon skip note");
  });

  await step("generic form: fields filled from the profile, Noida only", async () => {
    await until(async () => (await value(generic, "#ct")) === "Noida" && (await value(generic, "#sp")) === "No" && (await generic.$eval("#cv", (el) => el.files.length)) === 1, "form to be filled");
    assert.equal(await value(generic, "#fn"), "Ada");
    assert.equal(await value(generic, "#ln"), "Tester");
    assert.equal(await value(generic, "#em"), "ada@example.com");
    assert.equal(await value(generic, "#ph"), "9876543210");
    assert.match(await value(generic, "#ad"), /^Noida/);
    assert.equal(await value(generic, "#li"), "https://www.linkedin.com/in/ada/");
    assert.equal(await value(generic, "#cc"), "Keep Me", "existing value must not be overwritten");
    assert.equal(await value(generic, "#gd"), "", "gender is never filled");
    assert.equal(await generic.$eval("input[name=int][value=y]", (el) => el.checked), true, "I'm interested");
    assert.equal(await generic.$eval("#cv", (el) => el.files[0]?.name), "Om Prakash.pdf");
    const everything = await generic.$$eval("input,select", (els) => els.map((el) => el.value).join("|"));
    assert.ok(!/Bhopal/i.test(everything), "Bhopal must never be used");
  });

  await step("generic form: Next/Submit/Apply are never clicked", async () => {
    await sleep(1500);
    const seen = await clicks(generic);
    assert.deepEqual(seen.filter((text) => FORBIDDEN.test(text)), [], `unexpected clicks: ${seen}`);
    assert.equal(await generic.evaluate(() => window.__submits), 0);
  });

  await step("pause stops filling, resume continues", async () => {
    await panelButton(generic, /Pause/).click();
    await until(async () => /Paused/.test(await panelText(generic)), "paused state");
    await generic.evaluate(() => { document.getElementById("late").innerHTML = '<label for="cty">Country</label><input id="cty" name="country">'; });
    await sleep(3500);
    assert.equal(await value(generic, "#cty"), "", "nothing may be filled while paused");
    await panelButton(generic, "▶ Resume").click();
    await until(async () => (await value(generic, "#cty")) === "India", "fill after resume");
  });

  await step("post-submit: Job Radar marks the job Applied", async () => {
    await generic.goto("https://jobs.example.com/apply/1/thanks"); // the user pressed Submit and the site confirmed
    await until(async () => (await radar.evaluate(() => window.__marked)).length === 1, "tracker change", 25000);
    assert.deepEqual(await radar.evaluate(() => window.__marked), [{ id: "j1", value: "applied" }]);
    await until(async () => (await radar.$$("article[data-job-id=j1]")).length === 0, "row to leave the list");
    await until(async () => /Submitted/.test(await panelText(generic)), "submitted panel");
  });

  const login = await opened(() => panelButton(generic, /Next job/).click(), "https://login.example.com/job/2");
  await step("login page: waits, does not type into the sign-in form", async () => {
    await until(async () => /Waiting for login/.test(await panelText(login)), "login wait");
    await sleep(3500);
    assert.equal(await value(login, "#u"), "");
    assert.equal(await value(login, "#p"), "");
  });
  await step("login page: continues once the form shows up", async () => {
    await login.evaluate(() => window.signIn());
    await until(async () => (await value(login, "#fn")) === "Ada" && (await login.$eval("#cv", (el) => el.files.length)) === 1, "form fill after login");
    assert.equal(await login.$eval("#cv", (el) => el.files[0]?.name), "Om Prakash.pdf");
  });

  const workday = await opened(() => panelButton(login, /Next job/).click(), "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Noida/Sr-Engineer_R1/apply");
  await step("workday: picks Autofill with Resume only, then waits for sign-in", async () => {
    await until(async () => /Waiting for login/.test(await panelText(workday)), "workday sign-in wait");
    const seen = await clicks(workday);
    assert.deepEqual(seen.filter((text) => text === "autofillWithResume"), ["autofillWithResume"]);
    assert.deepEqual(seen.filter((text) => /manual|last/i.test(text)), []);
  });
  await step("workday: review-screen fields, languages and resume are filled", async () => {
    await workday.evaluate(() => window.signIn());
    await until(async () => (await value(workday, "#e1to")) === "2023" && (await workday.$eval("#cv", (el) => el.files.length)) === 1, "workday fill", 30000);
    assert.equal(await workday.$eval("input[name=worked][value=n]", (el) => el.checked), true, "'worked for Visa' -> No");
    assert.equal(await value(workday, "#wcity"), "Noida");
    assert.equal(await value(workday, "#e1from"), "2019");
    assert.equal(await value(workday, "#e2from"), "", "later education rows are left alone");
    assert.equal(await value(workday, "#e2to"), "");
    assert.equal((await workday.$eval("#pt", (el) => el.textContent)).trim(), "Mobile");
    for (const n of [1, 2]) {
      assert.equal(await workday.$eval(`#f${n}`, (el) => el.checked), true, `language ${n} fluent checkbox`);
      assert.equal((await workday.$eval(`#o${n}`, (el) => el.textContent)).trim(), "Fluent", `language ${n} overall`);
    }
    const seen = await clicks(workday);
    assert.deepEqual(seen.filter((text) => FORBIDDEN.test(text) && text !== "autofillWithResume"), [], `unexpected clicks: ${seen}`);
  });

  await step("post-submit via the panel's confirm button also marks Applied", async () => {
    await panelButton(workday, /I submitted it/).click();
    await until(async () => (await radar.evaluate(() => window.__marked)).some((m) => m.id === "j4" && m.value === "applied"), "j4 marked", 25000);
  });

  await step("amazon: skipped even when armed", async () => {
    const amazon = await context.newPage();
    await amazon.goto("https://www.amazon.jobs/en/jobs/3");
    await amazon.bringToFront();
    await sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await setArmed(tab.id, true); });
    await until(async () => /Amazon needs your login/.test(await panelText(amazon)), "amazon skip panel");
    await sleep(2000);
    assert.equal(await value(amazon, "#fn"), "");
  });

  // ---- Job Radar noopener links ----
  await step("radar: a manual 'Apply on official site' click (noopener, noreferrer link) still arms and fills the new tab", async () => {
    await radar.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", `<article role="row" data-job-id="j7" class="job-row"><a class="job-title" href="https://jobs.example.com/apply/7" target="_blank" rel="noopener noreferrer">Platform Engineer ↗</a><div class="company-line"><span>Co</span><span>Hooli</span></div><a class="official-apply" id="manual-apply" href="https://jobs.example.com/apply/7" target="_blank" rel="noopener noreferrer">Apply on official site</a></article>`);
    });
    const manual = await opened(() => radar.click("#manual-apply"), "https://jobs.example.com/apply/7");
    await until(async () => (await value(manual, "#fn")) === "Ada" && (await manual.$eval("#cv", (el) => el.files.length)) === 1, "the manually opened tab to be armed and filled", 30000);
    const [armedIds, jobs, dump] = await sw.evaluate(async () => [(await getSet("armed")).size, Object.values(await getMap("jobs")).filter((job) => job.jobId === "j7").length,
      JSON.stringify({ radar: [...(await getSet("radar"))], noted: Object.keys(await getMap("noted")), jobs: Object.keys(await getMap("jobs")), tabs: (await chrome.tabs.query({})).map((t) => [t.id, t.openerTabId])})]);
    assert.ok(armedIds >= 1);
    assert.equal(jobs, 1, "the tab is tied back to its Job Radar row " + dump);
    assert.deepEqual((await clicks(manual)).filter((text) => FORBIDDEN.test(text)), []);
    await manual.close();
  });

  // ---- Greenhouse (react-select style) ----
  const GH = "https://job-boards.greenhouse.io";
  const needs = (page) => page.evaluate(() => [...(document.querySelector("[data-job-apply-panel]")?.shadowRoot?.querySelectorAll("[data-list]:not([hidden]) li") || [])].map((li) => li.textContent));
  const picks = (page) => page.evaluate(() => window.__picks);
  const picked = (page) => picks(page).then((list) => list.map(([id, text]) => `${id}=${text}`));
  const chosen = (page, id) => page.evaluate((key) => window.__state[key] || [], id);
  const armedTab = async (url) => {
    const tab = await context.newPage();
    await tab.goto(url);
    await tab.bringToFront();
    await sw.evaluate(async () => { const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await setArmed(active.id, true); });
    return tab;
  };
  const ready = (tab, count) => until(async () => /Ready/.test(await panelText(tab)) && (await needs(tab)).length === count, `panel ready with ${count} open question(s)`, 40000);

  const india = await armedTab(`${GH}/zenithcorp/jobs/7001`);
  await step("greenhouse (India posting): the extension picks the first source and each single-select; consents untouched", async () => {
    await ready(india, 2);
    assert.deepEqual(await picked(india), ["q_source=Company website", "q_permit=No", "q_right=Yes", "q_former=No", "q_gov=No", "q_sex=Male"]);
    assert.deepEqual(await chosen(india, "q_source"), ["Company website"], "multi-select keeps only the first source chip");
    assert.deepEqual(await chosen(india, "q_cc"), ["India +91"], "phone country was already India (+91) and is left alone");
    assert.equal(await value(india, "#fn"), "Ada");
    assert.equal(await value(india, "#ph"), "9876543210");
    assert.equal(await value(india, "#web"), "https://github.com/ada-tester", "Website is the scoped GitHub URL");
    assert.equal(await value(india, "#res"), "Noida");
    assert.equal(await value(india, "#cc"), "Acme Labs");
    assert.equal(await value(india, "#ct"), "Software Engineer");
    assert.equal(await value(india, "#why"), "", "free-text essay is never invented");
    assert.equal(await value(india, "#other"), "", "the 'Other' explanation stays blank");
    assert.equal(await india.$eval("#c_priv", (el) => el.checked), true, "an already checked agreement keeps its state");
    assert.equal(await india.$eval("#c_demo", (el) => el.checked), false, "demographic consent is never checked");
    assert.equal(await india.$eval("#resume", (el) => el.files.length), 0, "the resume that is already attached is left alone");
    assert.equal(await india.$eval("#cover", (el) => el.files.length), 0, "the empty cover letter is left alone");
  });
  await step("greenhouse: 'Needs you' lists only the two genuinely unanswered questions, once each, with whole labels", async () => {
    const list = await needs(india);
    assert.equal(list.length, 2, list.join(" | "));
    assert.ok(list.some((text) => /Which team are you applying to\?/.test(text) && /no saved answer/.test(text)), list.join(" | "));
    assert.ok(list.some((text) => /difficult technical problem/.test(text) && /approach ownership/.test(text)), "long label is shown whole");
    assert.ok(!list.some((text) => /^\s*Required field/i.test(text)), "no stray 'Required field' entry");
    assert.ok(!list.some((text) => /legal right|work permit|learn about|Sex|government|previously worked/i.test(text)), "answered questions are gone from the list");
  });
  await step("greenhouse: re-render + Fill again keeps every choice and picks nothing twice", async () => {
    const before = (await picks(india)).length;
    await india.evaluate(() => window.__remount());
    await panelButton(india, "Fill again").click();
    await sleep(3500);
    assert.equal((await picks(india)).length, before, "no option is picked a second time");
    assert.deepEqual(await chosen(india, "q_source"), ["Company website"]);
    assert.deepEqual(await chosen(india, "q_right"), ["Yes"]);
    assert.deepEqual(await chosen(india, "q_permit"), ["No"]);
    assert.equal((await needs(india)).length, 2);
  });
  await step("greenhouse: Pause blocks custom selects, Resume continues; nothing is ever clicked or submitted", async () => {
    await panelButton(india, /Pause/).click();
    await until(async () => /Paused/.test(await panelText(india)), "paused state");
    await india.evaluate(() => window.addLate());
    await sleep(3500);
    assert.deepEqual(await chosen(india, "q_late"), [], "nothing is picked while paused");
    await panelButton(india, "▶ Resume").click();
    await until(async () => (await chosen(india, "q_late")).join() === "Yes", "over-18 answer after resume");
    assert.deepEqual(await clicks(india), [], "no button or link was clicked");
    assert.equal(await india.evaluate(() => window.__submits), 0);
  });

  const abroad = await armedTab(`${GH}/zenithcorp/jobs/7002`);
  await step("greenhouse (non-India posting): right-to-work and permit/visa are left for review; empty phone Country gets India (+91)", async () => {
    await ready(abroad, 4);
    assert.deepEqual(await picked(abroad), ["q_cc=India +91", "q_source=Company website", "q_former=No", "q_gov=No", "q_sex=Male"]);
    assert.deepEqual(await chosen(abroad, "q_right"), []);
    assert.deepEqual(await chosen(abroad, "q_permit"), []);
    const list = await needs(abroad);
    for (const pattern of [/legal right to work/, /work permit, visa or additional sponsorship/]) {
      assert.ok(list.some((text) => pattern.test(text) && /country/.test(text) && /confirm as India/.test(text)), `${pattern}: ${list.join(" | ")}`);
    }
  });
  const confirmed = await armedTab(`${GH}/zenithcorp/jobs/7003`);
  await step("greenhouse (no location shown, posting confirmed as India in the private profile): Yes / No", async () => {
    await ready(confirmed, 2);
    assert.deepEqual(await chosen(confirmed, "q_right"), ["Yes"]);
    assert.deepEqual(await chosen(confirmed, "q_permit"), ["No"]);
  });
  const prior = await armedTab(`${GH}/zenithcorp/jobs/7004`);
  await step("greenhouse: an answer the user already chose (No) is never overwritten", async () => {
    await ready(prior, 2);
    assert.deepEqual(await chosen(prior, "q_right"), ["No"]);
    assert.deepEqual(await chosen(prior, "q_permit"), ["No"]);
    assert.ok(!(await picked(prior)).includes("q_right=Yes") && !(await picked(prior)).some((entry) => entry.startsWith("q_right")));
  });
  const other = await armedTab(`${GH}/otherco/jobs/9001`);
  await step("greenhouse (another employer): scoped answers are not reused; generic answers still apply", async () => {
    await ready(other, 3);
    assert.deepEqual(await picked(other), ["q_source=Company website", "q_permit=No", "q_right=Yes", "q_former=No"]);
    assert.deepEqual(await chosen(other, "q_sex"), [], "sex is never inferred for another employer");
    assert.deepEqual(await chosen(other, "q_gov"), []);
    assert.equal(await value(other, "#web"), "", "the Zenith GitHub URL is not reused");
    assert.ok((await needs(other)).some((text) => /government employee or official/.test(text)));
  });

  // ---- Workday My Experience: corrections after the resume parser ----
  const wk = (n, field) => `#workExperience-${n}--${field}`;
  const experienceFixed = (tab) => until(async () => (await value(tab, wk(3, "companyName"))) === "Hooli" && (await value(tab, wk(3, "endDate-dateSectionYear-input"))) === "2023" && (await tab.$eval("#cv", (el) => el.files.length)) === 1, "My Experience corrections and resume upload", 40000);
  const deleted = (tab) => tab.evaluate(() => window.__deleted);
  const eduCount = (tab) => tab.$$eval("[data-automation-id^='education-']", (els) => els.length);
  const experience = await armedTab(`https://${WORKDAY_BASE}/myexperience`);
  await step("workday My Experience: wrong companies, location, heading and dates are corrected by matched role, not position", async () => {
    await experienceFixed(experience);
    assert.equal(await value(experience, wk(1, "companyName")), "Acme Labs", "an already correct entry is left alone");
    assert.equal(await value(experience, wk(1, "location")), "Noida");
    assert.equal(await value(experience, wk(2, "companyName")), "Initech", "'Foobank, Barfin' parser debris replaced");
    assert.equal(await value(experience, wk(2, "location")), "Gurugram", "home address is not a work location");
    assert.equal(await value(experience, wk(2, "roleDescription")), "Maintained imaginary data pipelines.", "leaked PROJECTS heading replaced by the resume's own text");
    assert.equal(await value(experience, wk(3, "location")), "Noida");
    assert.equal(await value(experience, wk(3, "roleDescription")), "Validated pretend chips on a test bench.");
    assert.equal(await value(experience, wk(3, "startDate-dateSectionMonth-input")), "01");
    assert.equal(await value(experience, wk(3, "startDate-dateSectionYear-input")), "2023");
    assert.equal(await value(experience, wk(3, "endDate-dateSectionMonth-input")), "06");
    assert.equal(await experience.$eval(wk(3, "currentlyWorkHere"), (el) => el.checked), false, "an ended internship stays not-current");
  });
  await step("workday My Experience: the current-job box that disagrees with the resume is flagged, never changed", async () => {
    assert.equal(await experience.$eval(wk(2, "currentlyWorkHere"), (el) => el.checked), true);
    assert.equal(await value(experience, wk(2, "endDate-dateSectionMonth-input")), "", "no end date is written over a 'current' box");
    const list = await until(async () => { const items = await needs(experience); return items.some((text) => /current job/.test(text)) && items; }, "status conflict in the panel");
    assert.ok(list.some((text) => /Initech/.test(text) && /ended 04\/2025/.test(text)), list.join(" | "));
  });
  await step("workday My Experience: only Education 2 is removed, once, through its own control; Education 1 is fixed, GPA left blank", async () => {
    await until(async () => (await deleted(experience)).length === 1, "Education 2 removal");
    assert.deepEqual(await deleted(experience), ["Education 2"]);
    assert.equal(await eduCount(experience), 1);
    assert.equal(await value(experience, "#education-1--schoolName"), "Test University", "school typo corrected to the resume's");
    assert.equal(await value(experience, "#education-1--gradeAverage"), "", "GPA is never invented");
    assert.equal(await experience.$$eval("[data-automation-id^='workExperience-']", (els) => els.length), 3, "no work entry was touched by the renumbering");
    assert.equal(await experience.$eval("#cv", (el) => el.files.length), 1, "the one resume stays the only attachment");
    assert.deepEqual(await clicks(experience), ["panel-set-delete-button"], "the Education 2 Delete is the only click");
    assert.equal(await experience.evaluate(() => window.__submits), 0);
  });
  await step("workday My Experience: a value the user typed is not overwritten on rescan, and a restored Education 2 is not deleted again", async () => {
    await experience.fill(wk(3, "companyName"), "Barfin Group");
    await experience.evaluate(() => window.addEdu());
    await panelButton(experience, "Fill again").click();
    await until(async () => (await needs(experience)).some((text) => /Education 2/.test(text) && /only remove/.test(text)), "once-only flag for Education 2");
    await sleep(1500);
    assert.equal(await value(experience, wk(3, "companyName")), "Barfin Group", "the user's own edit stays");
    assert.deepEqual(await deleted(experience), ["Education 2"], "no second deletion");
    assert.equal(await eduCount(experience), 2);
    assert.deepEqual(await clicks(experience), ["panel-set-delete-button"]);
  });

  const three = await armedTab(`https://${WORKDAY_BASE}/myexperience-three`);
  await step("workday My Experience: delete the original Education 2 once, not the renumbered Education 3", async () => {
    await experienceFixed(three);
    await panelButton(three, "Fill again").click();
    await until(async () => (await needs(three)).some(text => /only remove.*once/.test(text)), "renumbered row protected");
    assert.deepEqual(await deleted(three), ["Education 2"]);
    assert.equal(await eduCount(three), 2);
    assert.equal(await value(three, "[data-automation-id=education-2] input:first-of-type"), "Bar College");
    assert.deepEqual(await clicks(three), ["panel-set-delete-button"]);
  });
  const wrongFirst = await armedTab(`https://${WORKDAY_BASE}/myexperience-first-wrong`);
  await step("workday My Experience: when Education 1 is not the degree, Education 2 is left alone", async () => {
    await experienceFixed(wrongFirst);
    await until(async () => (await needs(wrongFirst)).some((text) => /Education 1 is not the degree/.test(text)), "Education 1 mismatch flag");
    assert.deepEqual(await deleted(wrongFirst), []);
    assert.equal(await value(wrongFirst, "#education-1--schoolName"), "Somewhere Else Academy", "a different school is not rewritten");
  });
  await sw.evaluate(() => chrome.storage.local.set({ paused: true }));
  const holding = await armedTab(`https://${WORKDAY_BASE}/myexperience-paused`);
  await step("workday My Experience: Pause holds every correction and the deletion; Resume applies them", async () => {
    await until(async () => /Paused/.test(await panelText(holding)), "paused panel");
    await sleep(3500);
    assert.equal(await value(holding, wk(2, "companyName")), "Foobank, Barfin");
    assert.equal(await eduCount(holding), 2);
    assert.deepEqual(await deleted(holding), []);
    await panelButton(holding, "▶ Resume").click();
    await experienceFixed(holding);
    await until(async () => (await deleted(holding)).length === 1, "removal after resume");
    assert.deepEqual(await clicks(holding), ["panel-set-delete-button"]);
  });
  await sw.evaluate(() => chrome.storage.local.set({ paused: false }));

  // ---- Workday Languages: removed only after confirming in the panel ----
  const langRows = (tab) => tab.$$eval("[data-automation-id^='languageSection-']", (els) => els.length);
  const removeAsk = (tab, n) => panelButton(tab, new RegExp(`Remove languages \\(${n}\\)`));
  const langs = await armedTab(`https://${WORKDAY_BASE}/languages`);
  await step("workday Languages: the extension offers to remove them but deletes nothing on its own", async () => {
    await until(async () => (await removeAsk(langs, 3).count()) === 1, "the remove-languages offer");
    await sleep(2000);
    assert.equal(await langRows(langs), 3);
    assert.deepEqual(await deleted(langs), []);
    assert.deepEqual(await clicks(langs), []);
  });
  await step("workday Languages: Cancel at the confirmation removes nothing", async () => {
    await removeAsk(langs, 3).click();
    await until(async () => /Remove 3 Languages row/.test(await panelText(langs)), "the confirmation");
    assert.equal(await langRows(langs), 3);
    await panelButton(langs, "Cancel").click();
    await until(async () => (await removeAsk(langs, 3).count()) === 1, "the offer to return");
    assert.deepEqual(await deleted(langs), []);
  });
  await step("workday Languages: confirming while paused removes nothing", async () => {
    await removeAsk(langs, 3).click();
    await sw.evaluate(() => chrome.storage.local.set({ paused: true }));
    await until(async () => /Paused/.test(await panelText(langs)), "paused panel");
    await panelButton(langs, /Yes, remove 3/).click();
    await until(async () => /Resume first/.test(await panelText(langs)), "the pause note");
    assert.equal(await langRows(langs), 3);
    assert.deepEqual(await deleted(langs), []);
    await sw.evaluate(() => chrome.storage.local.set({ paused: false }));
  });
  await step("workday Languages: confirmed, each row is removed through its own Delete (last first); Education, Experience, Save are untouched", async () => {
    await until(async () => (await removeAsk(langs, 3).count()) === 1, "the offer after resuming");
    await removeAsk(langs, 3).click();
    await panelButton(langs, /Yes, remove 3/).click();
    await until(async () => (await langRows(langs)) === 0, "every Languages row removed");
    assert.deepEqual(await deleted(langs), ["Languages 3", "Languages 2", "Languages 1"]);
    assert.deepEqual(await clicks(langs), ["languages-delete", "languages-delete", "languages-delete"], "only the three Languages Deletes were pressed");
    assert.equal(await langs.$$eval("[data-automation-id='education-1'],[data-automation-id='workExperience-1']", (els) => els.length), 2, "Education and Work Experience rows are intact");
    assert.equal(await langs.evaluate(() => window.__submits), 0);
    await until(async () => /Removed 3 Languages/.test(await panelText(langs)) && (await panelButton(langs, /Remove languages/).count()) === 0, "the result note and no further offer");
  });
  const noLangs = await armedTab(`https://${WORKDAY_BASE}/languages-none`);
  await step("workday Languages: with no Languages rows nothing is offered", async () => {
    await until(async () => /Ready|Watching/.test(await panelText(noLangs)), "the panel");
    await sleep(1500);
    assert.equal(await panelButton(noLangs, /Remove languages/).count(), 0);
    assert.deepEqual(await clicks(noLangs), []);
  });
  const unclearLangs = await armedTab(`https://${WORKDAY_BASE}/languages-unclear`);
  await step("workday Languages: a row whose Delete can't be identified is never offered or pressed, and the user is told", async () => {
    await until(async () => (await needs(unclearLangs)).some((text) => /Languages 2/.test(text) && /couldn't tell/.test(text)), "the unclear-row flag");
    assert.equal(await panelButton(unclearLangs, /Remove languages/).count(), 0);
    assert.deepEqual(await clicks(unclearLangs), []);
    assert.equal(await langRows(unclearLangs), 3);
  });

  const schoolProfile = { ...profile, education: [{ ...profile.education[0], searchText: "Q Z", optionText: SCHOOL_OPTION }] };
  await sw.evaluate(async (p) => chrome.storage.local.set({ profileOverride: p }), schoolProfile);
  const schoolPicked = (tab) => tab.evaluate(() => window.__picked);
  const schoolShown = (tab) => tab.$$eval("#picked [data-automation-id=selectedItem]", (els) => els.map((el) => el.textContent));
  const schoolEmpty = await armedTab(`https://${WORKDAY_BASE}/school-empty`);
  await step("workday School: an empty search is typed, and the exact named result is chosen rather than the first", async () => {
    await until(async () => (await schoolPicked(schoolEmpty)).length === 1, "the school to be chosen");
    assert.deepEqual(await schoolPicked(schoolEmpty), [SCHOOL_OPTION]);
    assert.deepEqual(await schoolShown(schoolEmpty), [SCHOOL_OPTION]);
    assert.deepEqual(await clicks(schoolEmpty), [], "no button, Next or Save was pressed");
    await sleep(1500);
    assert.deepEqual(await schoolPicked(schoolEmpty), [SCHOOL_OPTION], "chosen once");
  });
  const schoolTyped = await armedTab(`https://${WORKDAY_BASE}/school-typed`);
  await step("workday School: search text already typed uses the results already listed", async () => {
    await until(async () => (await schoolPicked(schoolTyped)).length === 1, "the school to be chosen");
    assert.deepEqual(await schoolPicked(schoolTyped), [SCHOOL_OPTION]);
    assert.deepEqual(await clicks(schoolTyped), []);
  });
  const schoolChosen = await armedTab(`https://${WORKDAY_BASE}/school-chosen`);
  await step("workday School: an already chosen school is left alone", async () => {
    await until(async () => /Resume|Fill again/.test(await panelText(schoolChosen)), "the panel to be up");
    await sleep(2500);
    assert.deepEqual(await schoolPicked(schoolChosen), []);
    assert.deepEqual(await schoolShown(schoolChosen), ["Other Public University"]);
  });
  const schoolUnmatched = await armedTab(`https://${WORKDAY_BASE}/school-unmatched`);
  await step("workday School: with no exact result nothing is chosen and the school is left for review", async () => {
    await until(async () => (await needs(schoolUnmatched)).some((text) => /School or University/.test(text)), "school flagged for review");
    assert.deepEqual(await schoolPicked(schoolUnmatched), []);
    assert.deepEqual(await clicks(schoolUnmatched), []);
  });
  await sw.evaluate(async (p) => chrome.storage.local.set({ profileOverride: p }), profile);

  // ---- SmartRecruiters: "I'm interested" and the Easy Apply form (nested open shadow roots) ----
  const SR = "https://jobs.smartrecruiters.com";
  const srLog = async (page) => (await page.evaluate(() => JSON.parse(sessionStorage.getItem("srClicks") || "[]"))).filter((text) => !/^(▶ Resume|⏸ Pause|Fill again|Turn off)$/.test(text));
  const model = (page) => page.evaluate(() => window.__model);
  const uploads = (page) => page.evaluate(() => window.__uploads);
  const field = (page, id) => page.locator(`#${id}`).inputValue();
  const onPath = (page, path) => new URL(page.url()).pathname === path;
  const srTab = await armedTab(`${SR}/zenithsr/743999-software-engineer`);
  await step("smartrecruiters posting: the real \"I'm interested\" is clicked once, never Refer / Share / Apply With, and the form opens", async () => {
    await until(async () => onPath(srTab, F.SR_FORM_PATH), "the posting's CTA to open the application", 30000);
    await until(async () => (await field(srTab, "confirm-email-input")) === "ada@example.com", "the Easy Apply form to be filled", 40000);
    assert.deepEqual(await srLog(srTab), ["I'm interested"]);
  });
  await step("smartrecruiters Easy Apply: fields in nested open shadow roots are found (a main-document query cannot see them) and filled", async () => {
    await until(async () => (await uploads(srTab)).length === 1, "the resume upload", 30000);
    const probe = await srTab.evaluate(() => ({
      css: document.querySelectorAll("input#first-name-input").length,
      xpath: document.evaluate("/html/body//input[@id='first-name-input']", document, null, 7, null).snapshotLength,
    }));
    assert.deepEqual(probe, { css: 0, xpath: 0 }, "the input is only reachable through shadow roots");
    assert.equal(await srTab.locator("input#first-name-input").count(), 1);
    const m = await model(srTab);
    assert.equal(m["first-name-input"], "Ada", "a field with no <label for>, found by its caption / autocomplete");
    assert.equal(m["last-name-input"], "Tester");
    assert.equal(m["email-input"], "ada@example.com");
    assert.equal(m["confirm-email-input"], "ada@example.com", "confirmation email");
    assert.equal(m["phone-input"], "9876543210");
    assert.equal(m.cityPicked, "Noida, Uttar Pradesh, India", "typeahead city: Noida, not Noida Extension, Noida Sector 62 or Bhopal");
    assert.equal(await field(srTab, "dial"), "+91", "the selected +91 dial code is kept");
    assert.equal(m.dial, undefined, "...without being touched");
    assert.equal(await field(srTab, "linkedin-input"), "https://www.linkedin.com/in/someone-else/", "the user's own entry is kept");
    assert.deepEqual(await uploads(srTab), ["parse-file:Om Prakash.pdf"], "one upload, into the Easy Apply zone first; the Resume section it fills gets none");
    assert.equal(await srTab.locator("#extra-file").evaluate((el) => el.files.length), 0, "Additional attachments is not a resume field");
    assert.equal(await srTab.locator("#resume-file").evaluate((el) => el.files.length), 0);
  });
  await step("smartrecruiters Easy Apply: Fill again and re-scans upload nothing more and click nothing", async () => {
    await until(async () => /Ready/.test(await panelText(srTab)), "panel ready");
    await panelButton(srTab, "Fill again").click();
    await sleep(4000);
    assert.equal((await uploads(srTab)).length, 1);
    assert.equal(await field(srTab, "email-input"), "ada@example.com");
    assert.deepEqual(await srLog(srTab), ["I'm interested"], "no Apply With, Next or Submit; no second CTA click");
    assert.doesNotMatch(await panelText(srTab), /Waiting|Watching for an application/);
  });
  await srTab.close();

  await sw.evaluate(() => chrome.storage.local.set({ paused: true }));
  const srShadow = await armedTab(`${SR}/zenithsr/743001-shadow`);
  await step("smartrecruiters posting: Pause holds the click on a CTA inside a shadow root; Resume clicks it once", async () => {
    await until(async () => /Paused/.test(await panelText(srShadow)), "paused panel");
    await sleep(3000);
    assert.equal(onPath(srShadow, "/zenithsr/743001-shadow"), true);
    assert.deepEqual(await srLog(srShadow), []);
    await panelButton(srShadow, "▶ Resume").click();
    await until(async () => onPath(srShadow, F.SR_FORM_PATH), "the CTA to open the application after Resume", 30000);
    assert.deepEqual(await srLog(srShadow), ["I'm interested"]);
  });
  await sw.evaluate(() => chrome.storage.local.set({ paused: false }));
  await srShadow.close();

  await step("smartrecruiters posting: two different CTAs, a CTA inside a form, or one leading off-site are never clicked", async () => {
    for (const [path, unclear] of [["743002-two", true], ["743003-form", true], ["743004-offsite", false]]) {
      const tab = await armedTab(`${SR}/zenithsr/${path}`);
      await until(async () => /Watching/.test(await panelText(tab)), `${path} panel`);
      if (unclear) await until(async () => /Click the Apply \/ I'm interested button yourself/.test(await panelText(tab)), `${path} hint`);
      await sleep(3000);
      assert.equal(onPath(tab, `/zenithsr/${path}`), true, `${path} stays on the posting`);
      assert.deepEqual(await srLog(tab), [], `${path}: nothing clicked`);
      await tab.close();
    }
  });

  const srEarlier = await armedTab(`${SR}/oneclick-ui/company/zenithsr/publication/eeee-0001`);
  await step("smartrecruiters Easy Apply: a resume already shown in the Resume section is left alone (no upload into the empty inputs)", async () => {
    await until(async () => (await field(srEarlier, "confirm-email-input")) === "ada@example.com", "the form to be filled", 40000);
    await sleep(4000);
    assert.deepEqual(await uploads(srEarlier), []);
    assert.match(await panelText(srEarlier), /already attached/);
    assert.deepEqual(await srLog(srEarlier), []);
    await srEarlier.close();
  });

  // ---- SmartRecruiters: Easy Apply drop zones (spl-dropzone, hidden inputs in open shadow roots) ----
  const events = (page) => page.evaluate(() => window.__events);
  const dz = (id) => `${SR}/oneclick-ui/company/paywave/publication/${id}`;
  const cityDone = async (page) => (await model(page)).cityPicked === "Noida, Uttar Pradesh, India";
  const dz1 = await armedTab(dz("dz01-aaaa"));
  await step("smartrecruiters drop zones: the resume goes into the Easy Apply zone first (its input is hidden, nothing says 'resume'), the parse finishes, then City is corrected", async () => {
    await until(async () => (await events(dz1)).includes("parsed"), "the Easy Apply upload and its parse", 40000);
    await until(() => cityDone(dz1), "City to be Noida, Uttar Pradesh, India after the parser put Bhopal there", 40000);
    await sleep(7000);
    const order = await events(dz1);
    assert.deepEqual(await uploads(dz1), ["apply-with-resume-container:Om Prakash.pdf"], "one upload; the Resume * zone it filled gets none");
    assert.ok(order.indexOf("upload:apply-with-resume-container") < order.indexOf("parsed"), "upload before the parse");
    assert.ok(order.every((event, i) => !/^write:/.test(event) || i > order.indexOf("parsed")), "nothing is written until the parse is over: " + order.join(","));
    assert.equal(order.some((event) => /^drop:/.test(event)), false, "a zone that reacted to the file is not dropped on as well");
    assert.equal((await model(dz1))["first-name-input"], "Ada");
    assert.deepEqual(await srLog(dz1), [], "Apply With Indeed, Next and Submit are never clicked");
    await panelButton(dz1, "Fill again").click();
    await sleep(4000);
    assert.equal((await uploads(dz1)).length, 1, "Fill again uploads nothing more");
    assert.equal((await model(dz1)).cityPicked, "Noida, Uttar Pradesh, India", "a committed city is kept");
  });
  await dz1.close();
  const dz2 = await armedTab(dz("dz02-drop"));
  await step("smartrecruiters drop zones: a zone that ignores the change event gets the file dropped on it, once", async () => {
    await until(async () => (await events(dz2)).includes("parsed"), "the dropped upload and its parse", 50000);
    await until(() => cityDone(dz2), "City after the drop", 40000);
    await sleep(5000);
    assert.deepEqual(await uploads(dz2), ["apply-with-resume-container:Om Prakash.pdf"]);
    assert.deepEqual((await events(dz2)).filter((event) => /^drop:/.test(event)), ["drop:apply-with-resume-container"]);
    assert.deepEqual(await srLog(dz2), []);
  });
  await dz2.close();
  const dz3 = await armedTab(dz("dz03-second"));
  await step("smartrecruiters drop zones: a Resume * zone that stays empty after the parse gets the resume once", async () => {
    await until(async () => (await uploads(dz3)).length === 2, "the second upload", 50000);
    await sleep(6000);
    assert.deepEqual(await uploads(dz3), ["apply-with-resume-container:Om Prakash.pdf", "resume-upload:Om Prakash.pdf"]);
    assert.deepEqual(await srLog(dz3), []);
  });
  await dz3.close();

  // ---- SmartRecruiters: preliminary questions (employer-scoped answers) ----
  const prelim = await armedTab(`${SR}${F.SR_FORM_PATH}/questions`);
  const scopedKeys = ["loc", "qual", "notice", "cnotice", "exp", "assoc", "gender", "cursal", "expsal", "knows", "auto"];
  await step("smartrecruiters preliminary questions: this employer's answers fill selects, radios, custom lists and amounts; the rest is left", async () => {
    await until(async () => { const m = await model(prelim); return scopedKeys.every((key) => m[key] !== undefined); }, "every matching question to be answered", 40000);
    const m = await model(prelim);
    assert.deepEqual(Object.fromEntries(scopedKeys.map((key) => [key, m[key]])), {
      loc: "Testville", qual: "Bachelor of Technology", notice: "16 to 30 Days", cnotice: "16 to 30 Days", exp: "4-6 years", assoc: "No",
      gender: "Non-binary", cursal: "1500000", expsal: "1900000", knows: "No", auto: "Yes",
    });
    assert.equal(m.monthly, undefined, "a monthly amount is not an annual figure");
    assert.equal(m.mkt, undefined, "other consent questions are not answered");
    assert.equal(m.policy, undefined, "the policy checkbox is never ticked");
    assert.equal(await field(prelim, "offer"), "Yes", "an existing selection is kept");
    assert.equal(m.offer, undefined);
    assert.equal(await field(prelim, "pan"), "", "a blank PAN stays blank");
    assert.equal(await prelim.locator("#extra-file").evaluate((el) => el.files.length), 0);
    assert.deepEqual((await srLog(prelim)).filter((text) => FORBIDDEN.test(text)), []);
    assert.deepEqual(await uploads(prelim), []);
  });
  await prelim.close();
  const panTab = await armedTab(`${SR}${F.SR_FORM_PATH}/questions-pan`);
  await step("smartrecruiters preliminary questions: a populated PAN is untouched and never shown", async () => {
    await until(async () => (await model(panTab)).auto === "Yes", "the questions to be answered", 40000);
    assert.equal(await field(panTab, "pan"), "FAKE-PAN-0000");
    assert.equal((await model(panTab)).pan, undefined);
    assert.doesNotMatch(await panelText(panTab), /FAKE-PAN|PAN/);
    await panTab.close();
  });
  const otherSr = await armedTab(`${SR}/oneclick-ui/company/otherco/publication/ffff-0002/questions`);
  await step("smartrecruiters preliminary questions: another SmartRecruiters employer never gets these answers", async () => {
    await until(async () => /Ready|Watching/.test(await panelText(otherSr)) && (await field(otherSr, "pan")) === "", "the page to be scanned");
    await sleep(5000);
    const m = await model(otherSr);
    // Only the profile-level defaults (compensation, notice period) and the resume-derived degree level reach another employer;
    // every employer-scoped answer stays behind.
    assert.deepEqual(scopedKeys.filter((key) => !["exp", "qual", "cursal", "expsal", "cnotice"].includes(key) && m[key] !== undefined), []);
    assert.ok(m.qual === undefined || m.qual === "Bachelor of Technology", "a qualification can only be the resume's own degree level, never a different one");
    assert.deepEqual([m.cursal, m.expsal, m.cnotice], ["1100000", "1300000", "31 to 60 Days"]);
    assert.notEqual(m.exp, "4-6 years", "the other employer's experience band is not applied (only the generic, resume-derived rule may answer)");
    assert.equal(await field(otherSr, "offer"), "Yes");
    await otherSr.close();
  });

  // ---- SmartRecruiters: screening page (slotted labels and options) ----
  const shotQuestions = ["company", "fixed", "variable", "unvested", "expected", "notice", "location", "prev", "gender"];
  const screening = await armedTab(`${SR}/oneclick-ui/company/QUOKKALIMITED/publication/qq01-aaaa/screening`);
  await step("smartrecruiters screening: slotted question text and shadow option text are read, so this employer's answers fill", async () => {
    await until(async () => { const m = await model(screening); return shotQuestions.every((key) => m[key] !== undefined); }, "every matching question to be answered", 40000);
    const m = await model(screening);
    assert.deepEqual(Object.fromEntries(shotQuestions.map((key) => [key, m[key]])), {
      company: "Acme Labs", fixed: "1750000", variable: "250000", unvested: "400000", expected: "2250000", notice: "16 to 30 Days",
      location: "Testville", prev: "No", gender: "Male",
    });
    for (const key of ["office", "servers", "facing", "consent"]) assert.equal(m[key], undefined, `${key} is left for the user`);
    assert.deepEqual((await srLog(screening)).filter((text) => FORBIDDEN.test(text) || /back/i.test(text)), []);
  });
  await step("smartrecruiters screening: unanswered questions are listed by their words, never by a generated id", async () => {
    await until(async () => /servers/i.test((await needs(screening)).join(" ")), "the unanswered questions to be listed", 30000);
    const list = (await needs(screening)).join(" | ");
    assert.match(list, /5 days a week/i);
    assert.match(list, /servers/i);
    assert.match(list, /internal or public/i);
    assert.doesNotMatch(list, /question[_ ]0000|[0-9a-f]{8}-[0-9a-f]{4}/i);
    assert.equal(await screening.locator("sr-app").evaluate((host) => host.shadowRoot.querySelector("input[name=consent]").checked), false);
    await screening.close();
  });
  const otherScreen = await armedTab(`${SR}/oneclick-ui/company/OTHERLIMITED/publication/qq02-bbbb/screening`);
  await step("smartrecruiters screening: another employer gets the profile-level defaults only", async () => {
    await until(async () => (await model(otherScreen)).notice !== undefined, "the notice period to be answered", 40000);
    await sleep(3000);
    const m = await model(otherScreen);
    assert.deepEqual([m.company, m.fixed, m.expected, m.notice], ["Acme Labs", "1100000", "1300000", "31 to 60 Days"]);
    for (const key of ["variable", "unvested", "prev", "gender", "office", "servers", "facing", "consent"]) assert.equal(m[key], undefined, `${key} is not this employer's to answer`);
    assert.ok(m.location === undefined || /^Noida\b/.test(m.location), "a location can only be the generic Noida address, never this employer's scoped answer");
    await otherScreen.close();
  });

  const movablePanel = await armedTab("https://jobs.example.com/apply/1");
  await step("assistant panel can be dragged, stays in view and keeps its position after reload", async () => {
    await until(async () => /Ready/.test(await panelText(movablePanel)), "the movable panel to be ready");
    const geometry = () => movablePanel.evaluate(() => {
      const panel = document.querySelector("[data-job-apply-panel]")?.shadowRoot?.querySelector(".panel");
      const head = panel?.querySelector(".head");
      if (!panel || !head) return null;
      const rect = panel.getBoundingClientRect();
      const handle = head.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, handleX: handle.left + handle.width / 2, handleY: handle.top + handle.height / 2 };
    });
    const before = await geometry();
    const dx = 24 - before.left;
    const dy = 24 - before.top;
    await movablePanel.mouse.move(before.handleX, before.handleY);
    await movablePanel.mouse.down();
    await movablePanel.mouse.move(before.handleX + dx, before.handleY + dy, { steps: 8 });
    await movablePanel.mouse.up();
    await until(async () => { const pos = await geometry(); return pos && Math.abs(pos.left - 24) < 3 && Math.abs(pos.top - 24) < 3; }, "the panel to move to the requested position");
    const placed = await geometry();
    assert.ok(placed.left >= 0 && placed.top >= 0 && placed.left + placed.width <= movablePanel.viewportSize().width && placed.top + placed.height <= movablePanel.viewportSize().height, "the panel remains within the viewport");
    await sleep(300);
    await movablePanel.reload();
    await until(async () => { const pos = await geometry(); return pos && Math.abs(pos.left - placed.left) < 3 && Math.abs(pos.top - placed.top) < 3; }, "the panel position to restore after reload");
    await movablePanel.close();
  });

  const wrongCity = await context.newPage();
  await wrongCity.goto("https://jobs.example.com/apply/7");
  await wrongCity.evaluate(() => { document.querySelector("#ct").value = "om"; });
  await wrongCity.bringToFront();
  await sw.evaluate(async () => { const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await setArmed(active.id, true); });
  await step("a conflicting prefilled City value is corrected to Noida", async () => {
    await until(async () => (await value(wrongCity, "#ct")) === "Noida", "City to be corrected to Noida");
    await wrongCity.close();
  });

  await step("workday screening: explicit choices override employer defaults and leave manual selections and unrelated fields alone", async () => {
    const screeningProfile = {
      screeningAnswers: { employerHistory: "Yes", relativesAtEmployer: "Yes", jobLocationEligibility: "No", futureSponsorship: "Yes", applicationAccommodation: "Yes" },
      employerAnswers: [{ match: { company: "Sample" }, answers: { priorAssociation: "No", eligibleToWork: "Yes", requiresSponsorship: "No" } }],
    };
    await sw.evaluate(p => chrome.storage.local.set({ profileOverride: p }), screeningProfile);
    const tab = await armedTab("https://sample.wd5.myworkdayjobs.com/en-US/Careers/questions");
    await until(async () => /Ready/.test(await panelText(tab)), "the screening pass to finish");
    assert.deepEqual(await tab.locator("form button[aria-haspopup=listbox]").allTextContents(),
      ["Yes", "Yes", "No", "Yes", "Yes", "Yes", "Select One", "Select One", "Select One"]);
    assert.equal(await value(tab, "#details"), "");
    assert.equal(await tab.locator("#consent").isChecked(), false);
    assert.deepEqual((await clicks(tab)).filter(text => FORBIDDEN.test(text)), []);
    assert.equal(await tab.evaluate(() => window.__submits), 0);
    await tab.close();
  });

  console.log(`\nE2E passed (${passed} steps)`);
} catch (error) {
  failed = error;
  console.error(`\nE2E FAILED: ${error.stack || error}`);
} finally {
  await context.close().catch(() => {});
  rmSync(userDataDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
