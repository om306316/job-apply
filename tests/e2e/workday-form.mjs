import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const extension = fileURLToPath(new URL("../../extension", import.meta.url));
const ctx = await chromium.launchPersistentContext("", { channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
const p = {
  firstName: "Jo-Anne", lastName: "McKay", phone: "9198765401", phoneCountryCode: "+91", email: "tester@example.invalid",
  screeningAnswers: { employerHistory: "No", jobLocationEligibility: "Yes", over18: "Yes" },
  employerAnswers: [{ match: { company: "ExampleCo" }, answers: { eligibleToWork: "No", priorAssociation: "Yes" } }],
  education: [{ school: "Example Institute North", optionText: "E I Northern Campus", searchText: "E I",
    parsedSchoolAliases: ["ExampleInstitute"], degree: "Bachelors", fieldOfStudy: "Computing", fieldOfStudyOption: "Computing and Systems", from: "2011", to: "2015" }],
};
const eligible = "Are you legally eligible to work in the country where this job is located?";
const adult = "Are you at least 18 years of age?";
const input = (id, label, value = "") => `<div><label for="${id}">${label}</label><input id="${id}" value="${value}"></div>`;
const select = (id, label, values, selected) => `<div><label for="${id}">${label}</label><select id="${id}">
  <option value="">Select One</option>${values.map(v => `<option ${v === selected ? "selected" : ""}>${v}</option>`).join("")}</select></div>`;
const combo = (id, label, value = "Select One") => `<div><label for="${id}" id="l-${id}">${label} *</label>
  <button type="button" aria-labelledby="${id} l-${id}" aria-haspopup="listbox" aria-controls="menu-${id}" id="${id}">${value}</button><div role="listbox" id="menu-${id}" hidden></div></div>`;
const info = `<h2>My Information</h2><form>
  ${combo("source", "How Did You Hear About Us?")}
  ${input("referrer", "Referring employee's email")}
  <fieldset><legend>Have you been employed by ExampleCo previously?</legend>
    <label><input type="radio" name="history" value="Yes"> Yes</label><label><input type="radio" name="history" value="No"> No</label></fieldset>
  <fieldset><legend>Legal Name</legend>${input("first", "First Name", "JO-ANNE")}${input("last", "Last Name", "MCKAY")}</fieldset>
  <fieldset><legend>Preferred Name</legend>${input("preferred", "First Name", "JO-ANNE")}</fieldset>
  <div data-automation-id="phoneSection"><div data-automation-id="formField-countryPhoneCode"><span data-automation-id="selectedItem">India (+91)</span></div>
    ${input("phoneNumber", "Phone Number", "+91 91987 65401")}${input("extension", "Phone Extension", "91")}</div>
  ${select("nativeblank", adult, ["No", "Yes"])}${select("nativeprefill", eligible, ["No", "Yes"], "No")}
  ${combo("customblank", eligible)}${combo("customprefill", adult, "No")}${combo("customyes", eligible, "Yes")}
  ${select("otherAge", "Are you at least 21 years old?", ["No", "Yes"])}
  <div data-automation-id="educationSection-1"><h3>Education 1</h3>${input("school","School or University","ExampleInstitute")}
    ${select("degree","Degree",["Doctorate","Bachelors"])}${combo("major","Field of Study")}
    ${input("from","From")}${input("to","To (Actual or Expected)","2015")}${input("gpa","Overall Result (GPA)")}</div>
  <label for="required">Review code</label><input id="required" required>
  <button type="button" id="next" data-automation-id="bottom-navigation-next-button">Save and Continue</button>
  </form><script>
  window.picks=[]; window.steps=0; window.submits=0;
  document.addEventListener("submit",e=>{e.preventDefault();submits++});
  const rows=(menu,html)=>{menu.innerHTML=html;menu.hidden=false;};
  document.addEventListener("click", e=>{
    const b=e.target.closest("[aria-haspopup=listbox]");
    if(b) {
      const m=document.getElementById("menu-"+b.id);
      if(b.id==="source") rows(m,'<div role="option" aria-disabled="true">Disabled</div><div role="heading">Heading</div><div role="option">Search</div><div role="option">Apply with Indeed</div><div role="option" data-branch>Careers Website</div><div role="option">LinkedIn</div>');
      else rows(m,(b.id==="major"?["Computing Foundations","Computing and Systems"]:["No","Yes"]).map(x=>'<div role="option">'+x+'</div>').join(""));
    }
    const o=e.target.closest('[role=option],[role=radio]');
    if(o) {
      const m=o.closest('[role=listbox]'), id=m.id.slice(5); picks.push([id,o.textContent,o.getAttribute("role")]);
      if(o.hasAttribute("data-branch")) {
        rows(m,'<div role="option"><span data-automation-id="backButton"></span>Careers Website</div><div role="radio">Careers Website</div>');
      } else {document.getElementById(id).textContent=o.textContent;m.hidden=true;}
    }
    if(e.target.id==="next") steps++;
  });
  </script>`;

try {
  await ctx.route("**/*",route => route.fulfill({ contentType:"text/html", body:info }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await sw.evaluate(p => chrome.storage.local.set({ profileOverride:p, paused:false }),p);
  const page = await ctx.newPage();
  await page.goto("https://exampleco.wd5.myworkdayjobs.com/Careers/application");
  await page.bringToFront();
  await sw.evaluate(async () => { const [t] = await chrome.tabs.query({active:true,lastFocusedWindow:true}); await setArmed(t.id,true); });
  const panel = page.locator("[data-job-apply-panel]");
  const next = panel.getByRole("button",{name:"Continue",exact:true});
  const fill = panel.getByRole("button",{name:"Fill again"});
  const values = ids => Promise.all(ids.map(id => page.locator("#"+id).inputValue()));
  const picks = () => page.evaluate(() => window.picks);
  await page.waitForFunction(() => document.getElementById("major").textContent === "Computing and Systems").catch(async e => {
    console.error(await panel.evaluate(n => n.shadowRoot.querySelector(".panel").innerText), await picks(), await values(["school","from","to","degree"]));
    throw e;
  });
  await panel.getByRole("status").filter({hasText:"Ready"}).waitFor();
  assert.deepEqual((await picks()).filter(x => x[0]==="source"),[
    ["source","Careers Website","option"],["source","Careers Website","radio"],
  ]);
  assert.equal(await page.locator("input[name=history]:checked").inputValue(),"No");
  assert.deepEqual(await values(["first","last","preferred","phoneNumber","extension","referrer"]),["Jo-Anne","McKay","JO-ANNE",p.phone,"91",""]);
  assert.deepEqual(await values(["nativeblank","nativeprefill","otherAge"]),["Yes","Yes",""]);
  assert.deepEqual(await Promise.all(["customblank","customprefill","customyes"].map(id=>page.locator("#"+id).textContent())),["Yes","Yes","Yes"]);
  assert.ok(!(await picks()).some(x => x[0]==="customyes"));
  assert.deepEqual(await values(["school","degree","from","to","gpa"]),["Example Institute North","Bachelors","2011","2015",""]);
  console.log("Source: Careers Website > Careers Website. History: No. Native and custom eligibility/18+ answers: Yes (blank and prefilled No).");

  const before = await picks();
  await page.evaluate(() => {document.getElementById("last").value="MCKAY";document.getElementById("phoneNumber").value="+91 92456 00000";});
  await page.locator("#first").fill("JO-ANNE"); // deliberate human edit
  await page.locator("#customprefill").click();
  await page.locator("#menu-customprefill").getByRole("option",{name:"No",exact:true}).click();
  await fill.click();
  await page.waitForFunction(() => document.getElementById("last").value==="McKay");
  assert.deepEqual(await values(["first","phoneNumber"]),["JO-ANNE","+91 92456 00000"]);
  assert.deepEqual((await picks()).slice(before.length),[["customprefill","No","option"]]);
  assert.equal(await page.locator("#customprefill").textContent(),"No");
  console.log("Workday parser: legal capitalization, selected calling code, education options and years corrected; user edits and GPA preserved.");

  await next.evaluate(b => b.click()); // synthetic clicks can never advance
  assert.equal(await page.evaluate(()=>steps),0);
  await next.click(); // native required-field validation
  assert.equal(await page.evaluate(()=>steps),0);
  await page.locator("#required").fill("reviewed");
  const rect=await next.boundingBox();
  await page.mouse.dblclick(rect.x+rect.width/2,rect.y+rect.height/2);
  assert.equal(await page.evaluate(()=>steps),1);
  await page.evaluate(() => {document.getElementById("next").textContent="Submit Application";});
  await fill.click();
  await page.waitForFunction(()=>document.querySelector("[data-job-apply-panel]").shadowRoot.querySelector("[data-step]").disabled);
  assert.equal(await page.evaluate(()=>submits),0);
  console.log("Continue: zero automatic/synthetic advances, invalid form blocked, one human advance, final Submit unavailable.");
} finally { await ctx.close(); }
